/**
 * Auditoría: stock local (vehicles.json / vehicles.ts) vs fotos uploads / RESPALDO.
 * Uso: node scripts/audit-stock-vs-photos.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

function cleanPlate(p) {
  return String(p || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();
}
function extractPlate(text) {
  const c = String(text || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();
  const m =
    c.match(/[A-Z]{4}\d{2}/) ||
    c.match(/[A-Z]{2}\d{4}/) ||
    c.match(/[A-Z]{3}\d{3}/);
  return m ? m[0] : "";
}

function loadVehicles() {
  const jsonPath = path.join(ROOT, "data", "vehicles.json");
  if (fs.existsSync(jsonPath)) {
    return JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  }
  // Fallback: no data/vehicles.json — parse from lib/vehicles.ts is heavy; return []
  return [];
}

function listPhotoDirs(base) {
  if (!fs.existsSync(base)) return [];
  return fs
    .readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
}

function countImages(dir) {
  if (!fs.existsSync(dir)) return 0;
  return fs
    .readdirSync(dir)
    .filter((f) => /\.(jpe?g|png|webp|avif)$/i.test(f)).length;
}

const vehicles = loadVehicles();
const uploadsRoot = path.join(ROOT, "public", "cars", "uploads");
const respaldoRoot = path.join(ROOT, "RESPALDO_FOTOS_DRIVE");

const uploadDirs = listPhotoDirs(uploadsRoot);
const respaldoDirs = listPhotoDirs(respaldoRoot);

const uploadByPlate = new Map();
for (const d of uploadDirs) {
  const p = extractPlate(d);
  if (p) uploadByPlate.set(p, d);
}
const respaldoByPlate = new Map();
for (const d of respaldoDirs) {
  const p = extractPlate(d);
  if (p) respaldoByPlate.set(p, { dir: d, photos: countImages(path.join(respaldoRoot, d)) });
}

const active = vehicles.filter((v) => (v.status || "Disponible") !== "Borrador");
const report = {
  vehiclesTotal: vehicles.length,
  vehiclesActive: active.length,
  withRealPhotos: active.filter((v) => v.hasRealPhotos || (v.gallery && v.gallery.length > 0)).length,
  uploadDirs: uploadDirs.length,
  respaldoDirs: respaldoDirs.length,
  plates: [],
  missingUploads: [],
  missingRespaldo: [],
  respaldoOnly: [],
  coverIssues: [],
};

for (const v of active) {
  const plate = cleanPlate(v.plate);
  const uploadDir = uploadByPlate.get(plate) || (fs.existsSync(path.join(uploadsRoot, v.slug)) ? v.slug : null);
  const uploadPhotos = uploadDir ? countImages(path.join(uploadsRoot, uploadDir)) : 0;
  const respaldo = plate ? respaldoByPlate.get(plate) : null;
  const coverOk =
    v.image &&
    !String(v.image).includes("placeholder") &&
    Array.isArray(v.gallery) &&
    v.gallery[0] === v.image;

  report.plates.push({
    plate,
    slug: v.slug,
    brand: v.brand,
    model: v.model,
    year: v.year,
    price: v.price,
    status: v.status || "Disponible",
    uploadPhotos,
    respaldoPhotos: respaldo?.photos || 0,
    image: v.image,
    coverOk,
  });

  if (!uploadPhotos) report.missingUploads.push(plate || v.slug);
  if (!respaldo) report.missingRespaldo.push(plate || v.slug);
  if (uploadPhotos && !coverOk) report.coverIssues.push(v.slug);
}

for (const [plate, info] of respaldoByPlate) {
  if (!active.some((v) => cleanPlate(v.plate) === plate)) {
    report.respaldoOnly.push({ plate, dir: info.dir, photos: info.photos });
  }
}

fs.mkdirSync(path.join(ROOT, "scratch"), { recursive: true });
fs.writeFileSync(
  path.join(ROOT, "scratch", "stock-photo-audit.json"),
  JSON.stringify(report, null, 2),
);

console.log(
  JSON.stringify(
    {
      vehiclesTotal: report.vehiclesTotal,
      vehiclesActive: report.vehiclesActive,
      withRealPhotos: report.withRealPhotos,
      uploadDirs: report.uploadDirs,
      respaldoDirs: report.respaldoDirs,
      missingUploads: report.missingUploads,
      missingRespaldoCount: report.missingRespaldo.length,
      respaldoOnlyCount: report.respaldoOnly.length,
      respaldoOnlySample: report.respaldoOnly.slice(0, 25),
      coverIssues: report.coverIssues.slice(0, 20),
      sample: report.plates.slice(0, 8),
    },
    null,
    2,
  ),
);
