/**
 * Abre Sheet + Drive RG Motors (con login Edge si hace falta),
 * exporta filas del Excel y lista carpetas por patente.
 *
 * node scripts/audit-sheet-and-drive.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { chromium } from "@playwright/test";
import { readWorkbookFromBuffer, sheetToJson } from "../lib/spreadsheet.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const SHEET_ID = "1BG2uR6APbXEMvVvRmdR-Nn0Vko6eobJ6Xam0XX41Ldc";
const DRIVE_FOLDER_ID = "1etQDf-_InkLx8m4_AUMnc8xg2O_137St";
const LOGIN_WAIT_MS = 180_000;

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

async function waitForGoogle(page, url, readyTest) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 90000 });
  const start = Date.now();
  while (Date.now() - start < LOGIN_WAIT_MS) {
    const u = page.url();
    if (/accounts\.google\.com|signin/i.test(u)) {
      console.log("Esperando login de Google en Edge…");
      await page.waitForTimeout(4000);
      continue;
    }
    try {
      if (await readyTest()) return true;
    } catch {}
    await page.waitForTimeout(2000);
  }
  return false;
}

async function collectDriveItems(page) {
  const found = new Map();
  let stagnant = 0;
  for (let step = 0; step < 100 && stagnant < 15; step++) {
    const items = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll("[data-id]").forEach((el) => {
        const id = el.getAttribute("data-id");
        const text = (el.innerText || el.getAttribute("aria-label") || "").trim();
        if (id && text && id.length > 10) out.push({ id, text: text.split("\n")[0] });
      });
      return out;
    });
    const before = found.size;
    for (const it of items) {
      const plate = extractPlate(it.text);
      found.set(it.id, { id: it.id, text: it.text, plate });
    }
    if (found.size === before) stagnant++;
    else stagnant = 0;
    await page.mouse.wheel(0, 1400);
    await page.waitForTimeout(700);
  }
  return [...found.values()];
}

async function main() {
  fs.mkdirSync(path.join(ROOT, "scratch"), { recursive: true });
  const browser = await chromium.launch({ channel: "msedge", headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();

  // --- Sheet export via browser cookies ---
  console.log("Abriendo Google Sheet…");
  const sheetOk = await waitForGoogle(
    page,
    `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`,
    async () => /docs\.google\.com\/spreadsheets/i.test(page.url()),
  );
  if (!sheetOk) {
    console.error("No se pudo abrir el Sheet (login/timeout).");
  } else {
    const exportUrl = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=xlsx`;
    const res = await page.request.get(exportUrl);
    const buf = Buffer.from(await res.body());
    const outXlsx = path.join(ROOT, "scratch", "live-stock.xlsx");
    fs.writeFileSync(outXlsx, buf);
    console.log("Sheet guardado:", outXlsx, "bytes", buf.length, "status", res.status());

    if (buf.length > 1000 && !buf.slice(0, 50).toString().includes("<!DOCTYPE")) {
      const wb = await readWorkbookFromBuffer(buf);
      console.log("Hojas:", wb.SheetNames);
      const rows = [];
      for (const name of wb.SheetNames) {
        if (!/rg\s*motors|unidades\s*chile|tiempo\s*real|inventario/i.test(name) && wb.SheetNames.length > 1) {
          // keep RG-related; if unsure include all
        }
        const sheet = wb.Sheets[name];
        const json = sheetToJson(sheet, { header: 1, defval: "" });
        rows.push({ name, rowCount: json.length, preview: json.slice(0, 3) });
      }
      // Prefer sheets with RG MOTORS in name
      const preferred =
        wb.SheetNames.find((n) => /rg\s*motors/i.test(n)) ||
        wb.SheetNames.find((n) => /tiempo\s*real|inventario/i.test(n)) ||
        wb.SheetNames[0];
      const data = sheetToJson(wb.Sheets[preferred], { defval: "" });
      const plates = data
        .map((r) => {
          const keys = Object.keys(r);
          const plateKey =
            keys.find((k) => /patente|placa|ppu/i.test(k)) ||
            keys[0];
          return {
            sheet: preferred,
            plate: cleanPlate(r[plateKey] || r.Patente || r.PATENTE || r.patente),
            raw: r,
          };
        })
        .filter((x) => x.plate);
      fs.writeFileSync(
        path.join(ROOT, "scratch", "live-sheet-plates.json"),
        JSON.stringify(
          {
            preferred,
            sheetNames: wb.SheetNames,
            plateCount: plates.length,
            plates: plates.map((p) => p.plate),
            sample: plates.slice(0, 5),
          },
          null,
          2,
        ),
      );
      console.log("Placas en sheet preferido", preferred, ":", plates.length);
    } else {
      console.warn("Export del Sheet no parece XLSX válido (¿permisos?).");
    }
  }

  // --- Drive folders ---
  console.log("Abriendo Drive de fotos…");
  const driveOk = await waitForGoogle(
    page,
    `https://drive.google.com/drive/folders/${DRIVE_FOLDER_ID}`,
    async () => /drive\.google\.com\/drive/i.test(page.url()),
  );
  if (!driveOk) {
    console.error("No se pudo abrir Drive.");
    await browser.close();
    process.exit(1);
  }
  await page.waitForTimeout(2500);
  const items = await collectDriveItems(page);
  const withPlate = items.filter((i) => i.plate);
  fs.writeFileSync(
    path.join(ROOT, "scratch", "drive-plate-folders.json"),
    JSON.stringify(items, null, 2),
  );
  console.log("Ítems Drive:", items.length, "con patente:", withPlate.length);

  // Compare vs local
  const local = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "vehicles.json"), "utf8"));
  const localPlates = new Set(local.map((v) => cleanPlate(v.plate)).filter(Boolean));
  const drivePlates = new Set(withPlate.map((i) => i.plate));
  const sheetPlatesPath = path.join(ROOT, "scratch", "live-sheet-plates.json");
  let sheetPlates = [];
  if (fs.existsSync(sheetPlatesPath)) {
    sheetPlates = JSON.parse(fs.readFileSync(sheetPlatesPath, "utf8")).plates || [];
  }
  const sheetSet = new Set(sheetPlates);

  const summary = {
    localCount: localPlates.size,
    driveFoldersWithPlate: drivePlates.size,
    sheetPlateCount: sheetSet.size,
    inSheetNotLocal: [...sheetSet].filter((p) => !localPlates.has(p)).slice(0, 50),
    inLocalNotSheet: [...localPlates].filter((p) => sheetSet.size && !sheetSet.has(p)).slice(0, 50),
    inDriveNotLocal: [...drivePlates].filter((p) => !localPlates.has(p)).slice(0, 50),
    inLocalMissingDriveFolder: [...localPlates].filter((p) => !drivePlates.has(p)).slice(0, 50),
    inSheetMissingDrive: [...sheetSet].filter((p) => !drivePlates.has(p)).slice(0, 50),
  };
  fs.writeFileSync(
    path.join(ROOT, "scratch", "sync-gap-summary.json"),
    JSON.stringify(summary, null, 2),
  );
  console.log(JSON.stringify(summary, null, 2));

  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
