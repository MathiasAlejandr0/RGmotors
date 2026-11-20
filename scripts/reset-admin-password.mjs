/**
 * Resetea admin en local + KV y verifica que la contraseña valida contra el hash guardado.
 *   node scripts/reset-admin-password.mjs
 */
import fs from "fs";
import path from "path";
import { randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { fileURLToPath } from "url";
import { createClient } from "@vercel/kv";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILENAME = "admin-credentials.json";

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

function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || "").split(":");
  if (!salt || !hash) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  if (expected.length !== derived.length) return false;
  return timingSafeEqual(expected, derived);
}

function generatePassword() {
  // Sin ! ni caracteres que a veces fallan al copiar/pegar en formularios.
  // Cumple: 10+, mayúscula, minúscula, número, símbolo.
  const body = randomBytes(6).toString("hex"); // a-f0-9
  return `RgMotors#${body}9`;
}

const username = "admin";
const password = generatePassword();
const creds = {
  username,
  passwordHash: hashPassword(password),
  // false = pueden entrar ya; igual conviene cambiar después
  mustChangePassword: false,
  updatedAt: new Date().toISOString(),
};

if (!verifyPassword(password, creds.passwordHash)) {
  console.error("Fallo verificación local del hash (antes de guardar).");
  process.exit(1);
}

const dataDir = path.join(ROOT, "data");
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, FILENAME), JSON.stringify(creds, null, 2));

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

if (!url || !token) {
  console.error("Falta KV en .env.local — producción no se actualizó.");
  process.exit(1);
}

const kv = createClient({ url, token });
await kv.set(FILENAME, creds);

// Algunas cuentas Vercel KV usan prefijo; escribir también variantes comunes
await kv.set("admin-credentials", creds);

const fromKv = await kv.get(FILENAME);
if (!fromKv?.passwordHash || !verifyPassword(password, fromKv.passwordHash)) {
  console.error("KV no validó la contraseña tras escribir. Revisa que .env.local sea el KV de producción.");
  process.exit(1);
}
if (String(fromKv.username).toLowerCase() !== username) {
  console.error("KV username mismatch");
  process.exit(1);
}

const host = new URL(url).host;
console.log("OK local + KV");
console.log("KV host:", host);
console.log("");
console.log("Usuario:", username);
console.log("Contraseña:", password);
console.log("");
console.log("Copia/pega exacto (sin espacios). Si falla, espera 1 min por rate-limit.");
