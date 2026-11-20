/**
 * Lee carpetas de Google Drive por patente (solo descarga; no borra ni modifica Drive)
 * y sube las fotos a Vercel Blob + actualiza vehicles.json en KV.
 *
 * Usa Brave. Si pide login, iniciá sesión en la ventana que se abre.
 *
 *   node --env-file=.env.local scripts/feed-drive-photos-to-blob.mjs
 *   node --env-file=.env.local scripts/feed-drive-photos-to-blob.mjs --only=PSKJ78,PKGF78
 */
import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import { fileURLToPath } from "node:url";
import { put } from "@vercel/blob";
import { chromium } from "@playwright/test";
import { createClient } from "@vercel/kv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const FOLDER_ID = "1etQDf-_InkLx8m4_AUMnc8xg2O_137St";
const MAX_PHOTOS = 12;
const LOGIN_WAIT_MS = 600_000; // 10 min para iniciar sesión en Brave
const TMP = path.join(ROOT, "scratch", "drive-feed");
/** Perfil persistente: si ya iniciaste sesión, no vuelve a pedirla. */
const BRAVE_PROFILE = path.join(ROOT, "scratch", "brave-drive-profile");

const BRAVE =
  process.env.BRAVE_PATH ||
  [
    path.join(
      process.env.LOCALAPPDATA || "",
      "BraveSoftware",
      "Brave-Browser",
      "Application",
      "brave.exe",
    ),
    "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  ].find((p) => fs.existsSync(p));

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i <= 0) continue;
    const k = t.slice(0, i).trim();
    const v = t
      .slice(i + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    if (!process.env[k]) process.env[k] = v;
  }
}

loadEnvFile(path.join(ROOT, ".env.local"));

function cleanPlate(p) {
  return String(p || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();
}

function extractPlate(text) {
  const compact = String(text || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();
  const m =
    compact.match(/[A-Z]{4}\d{2}/) ||
    compact.match(/[A-Z]{2}\d{4}/) ||
    compact.match(/[A-Z]{3}\d{3}/);
  return m ? m[0] : "";
}

function parseOnlyArg() {
  const arg = process.argv.find((a) => a.startsWith("--only="));
  if (!arg) return null;
  return new Set(
    arg
      .slice("--only=".length)
      .split(",")
      .map((s) => cleanPlate(s))
      .filter(Boolean),
  );
}

function downloadImage(fileId, destPath) {
  const url = `https://drive.google.com/thumbnail?id=${fileId}&sz=w2000`;
  return new Promise((resolve) => {
    function fetchWithRedirect(u, redirectCount = 0) {
      if (redirectCount > 6) return resolve(false);
      https
        .get(
          u,
          {
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            },
          },
          (res) => {
            if (
              res.statusCode >= 300 &&
              res.statusCode < 400 &&
              res.headers.location
            ) {
              return fetchWithRedirect(res.headers.location, redirectCount + 1);
            }
            if (res.statusCode !== 200) return resolve(false);
            const stream = fs.createWriteStream(destPath);
            res.pipe(stream);
            stream.on("finish", () => {
              stream.close();
              try {
                if (fs.statSync(destPath).size > 8000) resolve(true);
                else {
                  fs.unlinkSync(destPath);
                  resolve(false);
                }
              } catch {
                resolve(false);
              }
            });
            stream.on("error", () => {
              try {
                fs.unlinkSync(destPath);
              } catch {
                /* noop */
              }
              resolve(false);
            });
          },
        )
        .on("error", () => resolve(false));
    }
    fetchWithRedirect(url);
  });
}

async function blobPut(localFile, pathname) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token || token === "[SENSITIVE]" || token.includes("SENSITIVE")) {
    throw new Error(
      "BLOB_READ_WRITE_TOKEN inválido. Agrégalo a .env.local desde Vercel.",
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

async function collectFolderItems(page) {
  const found = new Map();
  let stagnant = 0;
  for (let step = 0; step < 140 && stagnant < 25; step++) {
    const items = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll("[data-id]").forEach((el) => {
        const id = el.getAttribute("data-id");
        const text = (el.innerText || el.getAttribute("aria-label") || "").trim();
        if (id && text && id.length > 10) out.push({ id, text });
      });
      return out;
    });
    let added = 0;
    for (const it of items) {
      if (!found.has(it.id)) {
        found.set(it.id, it.text);
        added++;
      }
    }
    stagnant = added === 0 ? stagnant + 1 : 0;
    await page.keyboard.press("PageDown");
    await page.waitForTimeout(250);
  }
  return [...found.entries()].map(([id, rawText]) => {
    const name = rawText.split("\n")[0].trim();
    return {
      id,
      name,
      plate: extractPlate(name) || extractPlate(rawText),
      rawText,
    };
  });
}

async function waitForDriveAccess(page) {
  const target = `https://drive.google.com/drive/folders/${FOLDER_ID}`;
  await page.goto(target, { waitUntil: "domcontentloaded", timeout: 90000 });
  const start = Date.now();
  while (Date.now() - start < LOGIN_WAIT_MS) {
    const url = page.url();
    const title = await page.title();
    const signedIn =
      url.includes("drive.google.com/drive") &&
      !/signin|accounts\.google/i.test(url) &&
      !/inicio de sesi[oó]n|sign-?in/i.test(title);
    if (signedIn) {
      await page.waitForTimeout(2000);
      return true;
    }
    console.log(
      "Iniciá sesión en Google Drive en la ventana de Brave (si hace falta)…",
    );
    await page.waitForTimeout(4000);
  }
  return false;
}

function needsPhotos(v) {
  const img = String(v.image || "");
  const gallery = Array.isArray(v.gallery) ? v.gallery : [];
  if (!v.hasRealPhotos) return true;
  if (!img || img.includes("placeholder")) return true;
  if (gallery.length < 2) return true;
  return false;
}

async function main() {
  if (!BRAVE) {
    console.error("No se encontró Brave. Definí BRAVE_PATH.");
    process.exit(1);
  }
  if (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN) {
    console.error("Faltan credenciales KV en .env.local");
    process.exit(1);
  }

  const only = parseOnlyArg();
  const kv = createClient({
    url: process.env.KV_REST_API_URL,
    token: process.env.KV_REST_API_TOKEN,
  });
  const vehicles = await kv.get("vehicles.json");
  if (!Array.isArray(vehicles) || !vehicles.length) {
    console.error("KV vehicles.json vacío");
    process.exit(1);
  }

  const byPlate = new Map();
  for (const v of vehicles) {
    const p = cleanPlate(v.plate);
    if (p) byPlate.set(p, v);
  }

  const targets = vehicles.filter((v) => {
    const p = cleanPlate(v.plate);
    if (only && !only.has(p)) return false;
    return needsPhotos(v);
  });

  console.log(`Stock KV: ${vehicles.length}`);
  console.log(`Objetivo (faltan fotos / pocas): ${targets.length}`);
  console.log(`Brave: ${BRAVE}`);
  console.log("Drive: solo lectura — no se borran ni renombran carpetas.");

  fs.mkdirSync(TMP, { recursive: true });
  fs.mkdirSync(BRAVE_PROFILE, { recursive: true });
  console.log(`Perfil Brave: ${BRAVE_PROFILE}`);
  console.log("Si pide login: iniciá sesión en la ventana (tenés hasta 10 min).");

  const context = await chromium.launchPersistentContext(BRAVE_PROFILE, {
    executablePath: BRAVE,
    headless: false,
    viewport: { width: 1400, height: 900 },
    args: ["--disable-blink-features=AutomationControlled"],
  });
  const page = context.pages()[0] || (await context.newPage());

  const ok = await waitForDriveAccess(page);
  if (!ok) {
    await context.close();
    console.error("No se pudo acceder a Drive con Brave.");
    process.exit(1);
  }

  console.log("Listando carpetas por patente en Drive…");
  const items = await collectFolderItems(page);
  fs.writeFileSync(
    path.join(ROOT, "scratch", "drive-plate-folders.json"),
    JSON.stringify(items, null, 2),
  );
  console.log(`Ítems listados: ${items.length}`);

  const plateFolders = items.filter(
    (it) => it.plate && byPlate.has(it.plate) && (!only || only.has(it.plate)),
  );
  console.log(`Carpetas que matchean stock objetivo: ${plateFolders.length}`);

  let fed = 0;
  let failed = 0;

  for (let i = 0; i < plateFolders.length; i++) {
    const folder = plateFolders[i];
    const vehicle = byPlate.get(folder.plate);
    if (!vehicle) continue;
    if (!needsPhotos(vehicle) && !only) continue;

    console.log(
      `\n[${i + 1}/${plateFolders.length}] ${folder.plate} · ${vehicle.brand} ${vehicle.model}`,
    );

    try {
      await page.goto(`https://drive.google.com/drive/folders/${folder.id}`, {
        waitUntil: "domcontentloaded",
        timeout: 45000,
      });
      await page.waitForTimeout(1600);
    } catch (err) {
      console.warn("  No se abrió carpeta:", err.message);
      failed++;
      continue;
    }

    const photos = await page.evaluate(() => {
      const list = [];
      const seen = new Set();
      document.querySelectorAll("[data-id]").forEach((el) => {
        const id = el.getAttribute("data-id");
        const text = (el.innerText || el.getAttribute("aria-label") || "").trim();
        if (!id || seen.has(id) || id.length < 20) return;
        if (/\.(heic|jpg|jpeg|png|webp|avif)/i.test(text) || /image/i.test(text)) {
          seen.add(id);
          list.push({ id, name: text.split("\n")[0] });
        }
      });
      return list;
    });

    if (!photos.length) {
      console.log("  Sin fotos visibles en la carpeta");
      failed++;
      continue;
    }

    const workDir = path.join(TMP, folder.plate);
    fs.mkdirSync(workDir, { recursive: true });
    const urls = [];
    const toGet = photos.slice(0, MAX_PHOTOS);

    for (let pIdx = 0; pIdx < toGet.length; pIdx++) {
      const localName = `photo-${String(pIdx + 1).padStart(2, "0")}.jpg`;
      const dest = path.join(workDir, localName);
      const okDl = await downloadImage(toGet[pIdx].id, dest);
      if (!okDl) {
        console.warn(`  Falló descarga ${localName}`);
        continue;
      }
      const pathname = `cars/uploads/${vehicle.slug}/${localName}`;
      try {
        const url = await blobPut(dest, pathname);
        urls.push(url);
        console.log(`  ↑ ${localName}`);
      } catch (err) {
        console.warn(`  Blob: ${err.message}`);
      }
    }

    if (!urls.length) {
      failed++;
      continue;
    }

    vehicle.image = urls[0];
    vehicle.gallery = urls;
    vehicle.hasRealPhotos = true;
    fed++;
    console.log(`  OK ${urls.length} fotos en Blob`);
  }

  await context.close();

  await kv.set("vehicles.json", vehicles);
  fs.mkdirSync(path.join(ROOT, "data"), { recursive: true });
  fs.writeFileSync(
    path.join(ROOT, "data", "vehicles.json"),
    JSON.stringify(vehicles, null, 2),
    "utf8",
  );

  console.log("\n=== Resumen ===");
  console.log(`Unidades alimentadas desde Drive → Blob: ${fed}`);
  console.log(`Fallidas / sin fotos: ${failed}`);
  console.log(
    `Con fotos reales en KV: ${vehicles.filter((v) => v.hasRealPhotos).length}/${vehicles.length}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
