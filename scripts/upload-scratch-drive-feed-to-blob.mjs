/**
 * Sube fotos ya descargadas en scratch/drive-feed/<PLATE>/ a Vercel Blob
 * y actualiza KV. No toca Google Drive (solo lectura local del scratch).
 *
 *   node --env-file=.env.local scripts/upload-scratch-drive-feed-to-blob.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { put } from "@vercel/blob";
import { createClient } from "@vercel/kv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const FEED = path.join(ROOT, "scratch", "drive-feed");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i <= 0) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    if (!process.env[k]) process.env[k] = v;
  }
}
loadEnvFile(path.join(ROOT, ".env.local"));

function cleanPlate(p) {
  return String(p || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();
}

async function blobPut(localFile, pathname) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token || token === "[SENSITIVE]" || token.includes("SENSITIVE")) {
    throw new Error(
      "BLOB_READ_WRITE_TOKEN inválido o placeholder. Agrégalo real a .env.local desde el dashboard de Vercel.",
    );
  }
  const bytes = fs.readFileSync(localFile);
  const blob = await put(pathname, bytes, {
    access: "public",
    contentType: "image/jpeg",
    addRandomSuffix: false,
    allowOverwrite: true,
    token,
  });
  return blob.url;
}

async function main() {
  if (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN) {
    throw new Error("Falta KV en .env.local");
  }
  const kv = createClient({
    url: process.env.KV_REST_API_URL,
    token: process.env.KV_REST_API_TOKEN,
  });
  const vehicles = await kv.get("vehicles.json");
  if (!Array.isArray(vehicles)) throw new Error("vehicles.json vacío en KV");

  const byPlate = new Map();
  for (const v of vehicles) byPlate.set(cleanPlate(v.plate), v);

  if (!fs.existsSync(FEED)) {
    throw new Error(`No existe ${FEED}`);
  }

  const plates = fs
    .readdirSync(FEED, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  let okUnits = 0;
  let okFiles = 0;

  for (const plate of plates) {
    const v = byPlate.get(cleanPlate(plate));
    if (!v) {
      console.log(`skip ${plate}: no está en stock`);
      continue;
    }
    const dir = path.join(FEED, plate);
    const files = fs
      .readdirSync(dir)
      .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (!files.length) continue;

    console.log(`\n${plate} → ${v.slug} (${files.length} archivos)`);
    const urls = [];
    for (const f of files) {
      const pathname = `cars/uploads/${v.slug}/${f.replace(/\.[^.]+$/, ".jpg")}`;
      try {
        const url = await blobPut(path.join(dir, f), pathname);
        urls.push(url);
        okFiles++;
        console.log(`  ↑ ${f}`);
      } catch (err) {
        console.warn(`  FAIL ${f}: ${String(err.message || err).slice(0, 220)}`);
      }
    }
    if (urls.length) {
      v.image = urls[0];
      v.gallery = urls;
      v.hasRealPhotos = true;
      okUnits++;
    }
  }

  await kv.set("vehicles.json", vehicles);
  fs.mkdirSync(path.join(ROOT, "data"), { recursive: true });
  fs.writeFileSync(
    path.join(ROOT, "data", "vehicles.json"),
    JSON.stringify(vehicles, null, 2),
    "utf8",
  );
  console.log(`\nListo: ${okUnits} unidades / ${okFiles} archivos en Blob+KV.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
