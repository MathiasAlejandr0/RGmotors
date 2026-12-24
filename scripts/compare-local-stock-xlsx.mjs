/**
 * Compara STOCK RG MOTORS_UNIDADES CHILE.xlsx vs data/vehicles.json + fotos locales.
 * node scripts/compare-local-stock-xlsx.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { readWorkbookFromBuffer, sheetToJson } from "../lib/spreadsheet.mjs";
import { pickFrontCoverFile } from "./lib/front-cover-map.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const XLSX_PATH = path.join(ROOT, "STOCK RG MOTORS_UNIDADES CHILE.xlsx");
const VEHICLES = path.join(ROOT, "data", "vehicles.json");
const UPLOADS = path.join(ROOT, "public", "cars", "uploads");
const RESPALDO = path.join(ROOT, "RESPALDO_FOTOS_DRIVE");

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

function listPhotoDirs(base) {
  if (!fs.existsSync(base)) return new Map();
  const map = new Map();
  for (const d of fs.readdirSync(base, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const plate = extractPlate(d.name);
    if (!plate) continue;
    const dir = path.join(base, d.name);
    const files = fs
      .readdirSync(dir)
      .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
      .sort();
    map.set(plate, { dirName: d.name, count: files.length, files });
  }
  return map;
}

function parseSheetVehicles(wb) {
  const out = [];
  for (const name of wb.SheetNames) {
    const norm = name.trim().toUpperCase();
    if (norm !== "RG MOTORS" && norm !== "UNIDADES CHILE") continue;
    const rows = sheetToJson(wb.Sheets[name], { header: 1, defval: "" });
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.length < 3) continue;
      const plate = cleanPlate(r[1]);
      if (plate.length !== 6 || !/[A-Z]{2,4}[0-9]{2,4}/.test(plate)) continue;
      const rawText = r.join(" ").toUpperCase();
      const isSold =
        rawText.includes("VENDIDO") ||
        rawText.includes("ENTREGADO") ||
        /\bVTA\b/.test(rawText);
      const priceRaw = String(r[7] || r[6] || "").replace(/[^0-9]/g, "");
      let price = priceRaw ? parseInt(priceRaw, 10) : 0;
      if (price > 100000000) price = Math.round(price / 100);
      out.push({
        sheet: name,
        plate,
        brand: String(r[2] || "").trim(),
        model: String(r[3] || "").trim(),
        color: String(r[4] || "").trim(),
        year: parseInt(String(r[5]), 10) || 0,
        price,
        km: String(r[8] || "").trim(),
        supplier: String(r[9] || "").trim(),
        isSold,
        row: i + 1,
      });
    }
  }
  return out;
}

const wb = await readWorkbookFromBuffer(fs.readFileSync(XLSX_PATH));
const sheetAll = parseSheetVehicles(wb);
const sheetActive = sheetAll.filter((v) => !v.isSold);
const vehicles = JSON.parse(fs.readFileSync(VEHICLES, "utf8"));
const localActive = vehicles.filter(
  (v) => (v.status || "Disponible") !== "Vendido" && (v.status || "") !== "Borrador",
);
const localByPlate = new Map(
  localActive.map((v) => [cleanPlate(v.plate), v]),
);
const sheetByPlate = new Map(sheetActive.map((v) => [v.plate, v]));
const uploads = listPhotoDirs(UPLOADS);
const respaldo = listPhotoDirs(RESPALDO);

const inSheetNotLocal = sheetActive.filter((s) => !localByPlate.has(s.plate));
const inLocalNotSheet = localActive.filter((v) => !sheetByPlate.has(cleanPlate(v.plate)));
const priceDiffs = [];
const kmDiffs = [];
for (const s of sheetActive) {
  const loc = localByPlate.get(s.plate);
  if (!loc) continue;
  if (s.price > 0 && loc.price > 0 && s.price !== loc.price) {
    priceDiffs.push({ plate: s.plate, sheet: s.price, local: loc.price, brand: s.brand, model: s.model });
  }
}

const missingPhotos = sheetActive
  .map((s) => {
    const u = uploads.get(s.plate);
    const r = respaldo.get(s.plate);
    const loc = localByPlate.get(s.plate);
    return {
      plate: s.plate,
      brand: s.brand,
      model: s.model,
      year: s.year,
      inLocal: Boolean(loc),
      uploads: u?.count || 0,
      respaldo: r?.count || 0,
      image: loc?.image || null,
    };
  })
  .filter((x) => x.uploads === 0);

const coverCheck = [];
for (const [plate, info] of uploads) {
  const loc = localByPlate.get(plate);
  if (!loc) continue;
  const coverName = pickFrontCoverFile(loc.slug, info.files);
  const imageBase = path.basename(String(loc.image || ""));
  const coverOk = Boolean(coverName) && imageBase === coverName;
  if (!coverOk && info.count > 0) {
    coverCheck.push({
      plate,
      slug: loc.slug,
      image: loc.image,
      expectedCover: coverName,
      photoCount: info.count,
    });
  }
}

const driveOnly = [...respaldo.keys()].filter((p) => !sheetByPlate.has(p) && !localByPlate.has(p));

const summary = {
  xlsxPath: XLSX_PATH,
  xlsxSheets: wb.SheetNames,
  sheetTotalRows: sheetAll.length,
  sheetActive: sheetActive.length,
  sheetSoldMarked: sheetAll.filter((v) => v.isSold).length,
  localActive: localActive.length,
  uploadDirs: uploads.size,
  respaldoDirs: respaldo.size,
  inSheetNotLocal: inSheetNotLocal.map((s) => ({
    plate: s.plate,
    brand: s.brand,
    model: s.model,
    year: s.year,
    price: s.price,
    sheet: s.sheet,
  })),
  inLocalNotSheet: inLocalNotSheet.map((v) => ({
    plate: cleanPlate(v.plate),
    brand: v.brand,
    model: v.model,
    year: v.year,
    price: v.price,
    status: v.status,
  })),
  priceDiffs,
  priceDiffCount: priceDiffs.length,
  missingPhotosCount: missingPhotos.length,
  missingPhotos,
  coverIssues: coverCheck,
  driveFoldersNotInSheetOrLocal: driveOnly.slice(0, 30),
  sampleSheet: sheetActive.slice(0, 5),
};

fs.mkdirSync(path.join(ROOT, "scratch"), { recursive: true });
fs.writeFileSync(
  path.join(ROOT, "scratch", "local-stock-compare.json"),
  JSON.stringify(summary, null, 2),
);
console.log(JSON.stringify(summary, null, 2));
