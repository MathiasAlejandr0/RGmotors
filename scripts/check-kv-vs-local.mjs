import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createClient } from "@vercel/kv";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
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

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
console.log("kv configured", Boolean(url && token));
if (!url || !token) process.exit(0);

const kv = createClient({ url, token });
const local = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "vehicles.json"), "utf8"));
const localPlates = new Set(
  local.map((v) => String(v.plate || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase()),
);

for (const k of ["vehicles", "rgmotors:vehicles", "inventory", "rg:vehicles"]) {
  try {
    const v = await kv.get(k);
    if (!v) {
      console.log(k, "empty");
      continue;
    }
    const arr = Array.isArray(v) ? v : v.vehicles || v.items || null;
    if (!Array.isArray(arr)) {
      console.log(k, typeof v, Object.keys(v || {}).slice(0, 8));
      continue;
    }
    const active = arr.filter(
      (x) => (x.status || "Disponible") !== "Vendido" && (x.status || "") !== "Borrador",
    );
    const ph = active.filter((x) => String(x.image || "").includes("placeholder")).length;
    const kvPlates = new Set(
      active.map((x) => String(x.plate || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase()),
    );
    const onlyLocal = [...localPlates].filter((p) => !kvPlates.has(p));
    const onlyKv = [...kvPlates].filter((p) => !localPlates.has(p));
    console.log(
      JSON.stringify(
        {
          key: k,
          total: arr.length,
          active: active.length,
          placeholder: ph,
          onlyLocal: onlyLocal.slice(0, 20),
          onlyKv: onlyKv.slice(0, 20),
        },
        null,
        2,
      ),
    );
  } catch (e) {
    console.log(k, "err", e.message);
  }
}
