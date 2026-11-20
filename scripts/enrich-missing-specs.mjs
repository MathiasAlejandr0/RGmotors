/**
 * Enriquece specs faltantes ("Por confirmar") en el stock KV.
 * Fuentes (en orden, sin inventar transmisión genérica):
 * 1) Resultados patentechile (fuel + texto de modelo)
 * 2) data/vehicles.json local si el campo ya es real
 * 3) Inferencia segura: tracción 4x4/4x2 del modelo; fuel/engine de techSpecs
 *
 * Uso:
 *   node scripts/enrich-missing-specs.mjs [--dry-run] [--push-kv]
 */
import fs from "fs";
import path from "path";
import { createClient } from "@vercel/kv";
import { fileURLToPath, pathToFileURL } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const envPath = path.join(ROOT, ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i > 0) {
      process.env[t.slice(0, i).trim()] = t
        .slice(i + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
    }
  }
}

const {
  enrichVehicleTechSpec,
  isMissingSpec,
  inferTractionFromModel,
  inferTransmissionFromModel,
} = await import(pathToFileURL(path.join(ROOT, "scripts/lib/tech-specs.mjs")).href);

const DRY = process.argv.includes("--dry-run");
const PUSH = process.argv.includes("--push-kv");

/** Resultados conocidos de patentechile.com (vía Apify scraperschile/patente-chile). Sin PII. */
const PLATE_LOOKUP = {
  PSKJ78: {
    brand: "TOYOTA",
    model: "HILUX D CAB DX 4X4 2.4",
    year: 2021,
    fuel: "DIESEL",
    bodyType: "CAMIONETA",
  },
  LXTX71: {
    brand: "NISSAN",
    model: "NP300 NAVARA DCAB 2.3",
    year: 2020,
    fuel: "DIESEL",
    bodyType: "CAMIONETA",
  },
  RLVR63: {
    brand: "PEUGEOT",
    model: "PARTNER HDI 92 L1 1.6",
    year: 2022,
    fuel: "DIESEL",
    bodyType: "FURGON",
  },
};

function loadExtraLookups() {
  const p = path.join(ROOT, "data", "_patentechile_lookups.json");
  if (!fs.existsSync(p)) return {};
  const rows = JSON.parse(fs.readFileSync(p, "utf8"));
  const map = {};
  for (const row of Array.isArray(rows) ? rows : []) {
    const key = normalizePlate(row.plate || row.term || row.patente);
    if (!key || row.found === false) continue;
    map[key] = {
      brand: row.brand || row.marca,
      model: row.model || row.modelo,
      year: row.year || row.anio,
      fuel: row.fuel || row.combustible,
      bodyType: row.bodyType || row.tipo,
      transmission: row.transmission || row.transmision || null,
      traction: row.traction || row.traccion || null,
    };
  }
  return map;
}

function normalizePlate(p) {
  return String(p || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function normFuel(f) {
  if (!f) return null;
  const s = String(f).toUpperCase();
  if (/DIESEL|DIÉSEL|DIESEL/.test(s)) return "Diésel";
  if (/BENCINA|GASOLINA|PETROL/.test(s)) return "Bencina";
  if (/ELECTR|EV\b/.test(s)) return "Eléctrico";
  if (/HIBRID|HEV|PHEV/.test(s)) return "Híbrido";
  if (/GAS|GLP|GNC/.test(s)) return "Gas";
  return null;
}

function normBody(b) {
  if (!b) return null;
  const s = String(b).toUpperCase();
  if (/CAMIONETA|PICK/.test(s)) return "Camioneta";
  if (/FURG/.test(s)) return "Furgón";
  if (/SUV|STATION|JEEP/.test(s)) return "SUV";
  if (/AUTO|SEDAN|HATCH/.test(s)) return "Automóvil";
  return null;
}

/** Parsea cilindrada / hints del texto de modelo del registro. */
function parseModelHints(modelText) {
  const m = String(modelText || "");
  const out = {};
  const cc = m.match(/\b(\d\.\d)\b/);
  if (cc) out.displacement = cc[1];
  // "HDI 92" → potencia referencial del modelo comercial
  const hdi = m.match(/\bHDI\s*(\d{2,3})\b/i);
  if (hdi) out.powerHint = `${hdi[1]} HP`;
  const trac = inferTractionFromModel(m);
  if (trac) out.traction = trac;
  const trans = inferTransmissionFromModel(m);
  if (trans) out.transmission = trans;
  return out;
}

function pick(current, ...cands) {
  if (!isMissingSpec(current)) return current;
  for (const c of cands) {
    if (!isMissingSpec(c)) return c;
  }
  return current;
}

function enrichOne(vehicle, localBySlug, plateMap) {
  const plateKey = normalizePlate(vehicle.plate);
  const plate = plateMap[plateKey] || null;
  const local = localBySlug.get(vehicle.slug) || null;
  const hints = parseModelHints(plate?.model || vehicle.model);

  let next = { ...vehicle };

  // Modelo más completo desde registro — sin borrar 4X4/4X2 del stock.
  if (plate?.model) {
    const plateModel = String(plate.model).trim();
    const cur = String(vehicle.model || "").trim();
    if (/^PARTNER$/i.test(cur)) {
      next.model = plateModel;
      next.version = plateModel;
    } else if (/\d\.\d/.test(plateModel) && !/\d\.\d/.test(cur)) {
      // Añade cilindrada del registro al modelo de stock (ej. "KATANA 4X2" + "2.2")
      const cc = plateModel.match(/\b(\d\.\d)\b/);
      if (cc && !cur.includes(cc[1])) {
        next.model = `${cur} ${cc[1]}`.replace(/\s+/g, " ").trim();
      }
    }
  }

  // 1) Placa + hints del texto de modelo (sin inventar)
  next.fuel = pick(next.fuel, normFuel(plate?.fuel));
  next.transmission = pick(
    next.transmission,
    plate?.transmission,
    hints.transmission,
  );
  next.traction = pick(
    next.traction,
    plate?.traction,
    hints.traction,
    inferTractionFromModel(next.model || vehicle.model),
  );
  next.bodyType = pick(next.bodyType, normBody(plate?.bodyType));
  if (hints.powerHint && isMissingSpec(next.power)) next.power = hints.powerHint;

  // 2) Ficha técnica referencial (Raize CVT, motor, etc.)
  next = enrichVehicleTechSpec(next);

  // 3) Local solo si aún falta (no pisa CVT/AT ya resueltos)
  next.fuel = pick(next.fuel, local?.fuel);
  next.transmission = pick(next.transmission, local?.transmission);
  next.traction = pick(next.traction, local?.traction);
  next.engine = pick(next.engine, local?.engine);
  next.power = pick(next.power, local?.power);
  next.bodyType = pick(next.bodyType, local?.bodyType);

  const enriched = next;

  const changes = {};
  for (const k of [
    "fuel",
    "transmission",
    "traction",
    "engine",
    "power",
    "bodyType",
    "model",
    "version",
  ]) {
    if (String(vehicle[k] ?? "") !== String(enriched[k] ?? "")) {
      changes[k] = { from: vehicle[k], to: enriched[k] };
    }
  }
  return { vehicle: enriched, changes };
}

async function main() {
  const kvPath = path.join(ROOT, "data", "_kv_vehicles_pull.json");
  const localPath = path.join(ROOT, "data", "vehicles.json");
  if (!fs.existsSync(kvPath)) {
    console.error("Falta data/_kv_vehicles_pull.json — corre: node scripts/pull-kv-vehicles.mjs");
    process.exit(1);
  }

  const kvList = JSON.parse(fs.readFileSync(kvPath, "utf8"));
  const localList = fs.existsSync(localPath)
    ? JSON.parse(fs.readFileSync(localPath, "utf8"))
    : [];
  const localBySlug = new Map(localList.map((v) => [v.slug, v]));

  const plateMap = { ...PLATE_LOOKUP, ...loadExtraLookups() };

  let touched = 0;
  const report = [];
  const out = kvList.map((v) => {
    const { vehicle, changes } = enrichOne(v, localBySlug, plateMap);
    if (Object.keys(changes).length) {
      touched += 1;
      report.push({ slug: v.slug, plate: v.plate, changes });
    }
    return vehicle;
  });

  console.log(`Vehículos tocados: ${touched}/${out.length}`);
  for (const r of report) {
    console.log(`\n${r.slug} (${r.plate || "sin patente"})`);
    for (const [k, { from, to }] of Object.entries(r.changes)) {
      console.log(`  ${k}: ${from} → ${to}`);
    }
  }

  const stillMiss = out.filter((v) =>
    ["fuel", "transmission", "traction", "engine", "power"].some((k) =>
      isMissingSpec(v[k]),
    ),
  );
  console.log(`\nAún con faltantes: ${stillMiss.length}`);
  stillMiss.forEach((v) =>
    console.log(
      `  ${v.slug} | T:${v.transmission} Tr:${v.traction} F:${v.fuel} E:${v.engine}`,
    ),
  );

  if (DRY) {
    console.log("\n--dry-run: no se escribió nada.");
    return;
  }

  // Actualiza local mirror (merge por slug: conservar fotos locales si existen)
  const localMerged = out.map((v) => {
    const l = localBySlug.get(v.slug);
    if (!l) return v;
    return {
      ...v,
      image: l.image || v.image,
      gallery: l.gallery?.length ? l.gallery : v.gallery,
      hasRealPhotos: l.hasRealPhotos ?? v.hasRealPhotos,
      coverLocked: l.coverLocked ?? v.coverLocked,
    };
  });
  // Mantener locales que no están en KV (no borrar)
  for (const l of localList) {
    if (!out.some((v) => v.slug === l.slug)) localMerged.push(l);
  }
  fs.writeFileSync(localPath, JSON.stringify(localMerged, null, 2), "utf8");
  fs.writeFileSync(kvPath, JSON.stringify(out, null, 2), "utf8");
  console.log("\nEscrito data/vehicles.json y data/_kv_vehicles_pull.json");

  if (PUSH) {
    if (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN) {
      console.error("Faltan credenciales KV");
      process.exit(1);
    }
    const kv = createClient({
      url: process.env.KV_REST_API_URL,
      token: process.env.KV_REST_API_TOKEN,
    });
    await kv.set("vehicles.json", out);
    console.log(`KV actualizado: ${out.length} vehículos`);
  } else {
    console.log("Sin --push-kv: KV remoto no modificado.");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
