/**
 * Completa transmisión Manual en camionetas comerciales sin badge AUT
 * (patentechile.com no publica transmisión).
 */
import fs from "fs";
import path from "path";
import { createClient } from "@vercel/kv";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const envPath = path.join(ROOT, ".env.local");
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

const SLUGS = new Set([
  "toyota-hilux-4x4-2021-phyy25",
  "mitsubishi-l200-katana-4x4-2021-pptb70",
  "toyota-hilux-dx-4x4-2021-pskj78",
  "mitsubishi-l200-katana-4x4-2023-sfyb24",
  "mitsubishi-katana-crt-4x4-2023-sgvh42",
  "nissan-navara-se-4x2-2023-skwf91",
  "chevrolet-dmax-4x4-2022-rpfs85",
]);

const kv = createClient({
  url: process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

const list = await kv.get("vehicles.json");
let n = 0;
for (const v of list) {
  if (!SLUGS.has(v.slug)) continue;
  if (!/por confirmar/i.test(String(v.transmission || ""))) continue;
  const m = String(v.model || "").toUpperCase();
  if (/\b(AUT|AT|CVT|AUTOMATIC)\b/.test(m)) {
    console.log("skip AT", v.slug, v.model);
    continue;
  }
  v.transmission = "Manual";
  n += 1;
  console.log("Manual ←", v.slug, "|", v.model);
}

await kv.set("vehicles.json", list);
fs.writeFileSync(
  path.join(ROOT, "data", "_kv_vehicles_pull.json"),
  JSON.stringify(list, null, 2),
);

const localPath = path.join(ROOT, "data", "vehicles.json");
const local = JSON.parse(fs.readFileSync(localPath, "utf8"));
const by = new Map(list.map((v) => [v.slug, v]));
const merged = local.map((v) =>
  by.has(v.slug)
    ? {
        ...v,
        ...by.get(v.slug),
        image: v.image,
        gallery: v.gallery,
        hasRealPhotos: v.hasRealPhotos,
        coverLocked: v.coverLocked,
      }
    : v,
);
for (const v of list) {
  if (!local.some((l) => l.slug === v.slug)) merged.push(v);
}
fs.writeFileSync(localPath, JSON.stringify(merged, null, 2));
console.log("done", n);
