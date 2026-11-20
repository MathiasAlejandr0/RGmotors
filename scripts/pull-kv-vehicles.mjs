/**
 * Pull vehicles.json from Vercel KV → data/_kv_vehicles_pull.json
 */
import fs from "fs";
import path from "path";
import { createClient } from "@vercel/kv";
import { fileURLToPath } from "url";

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

const kv = createClient({
  url: process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

const list = await kv.get("vehicles.json");
const out = path.join(ROOT, "data", "_kv_vehicles_pull.json");
fs.writeFileSync(out, JSON.stringify(list, null, 2), "utf8");

const isMiss = (f) =>
  !f || /por confirmar|consultar|^—$|^-$/i.test(String(f));
const miss = (Array.isArray(list) ? list : []).filter((x) =>
  ["fuel", "transmission", "traction", "engine", "power"].some((k) =>
    isMiss(x[k]),
  ),
);

console.log("kv", Array.isArray(list) ? list.length : typeof list, "missing", miss.length);
for (const x of miss) {
  console.log(x.slug, x.plate || "-", x.transmission, x.traction, x.fuel);
}
