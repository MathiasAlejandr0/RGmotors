import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { kv } from "@vercel/kv";
import { ADMIN_SESSION_EPOCH_KEY } from "@/lib/auth/publishedSessionEpoch";
import { readJsonOptional, writeJson } from "@/lib/server/db";
import { isKvReady, isVercelProduction } from "@/lib/server/storageHealth";

const FILENAME = "admin-credentials.json";

export const DEFAULT_ADMIN_USERNAME = "admin";
export const DEFAULT_ADMIN_PASSWORD = "rgmotors2026";

type StoredCredentials = {
  username: string;
  /** scrypt hash: salt:hex */
  passwordHash: string;
  mustChangePassword: boolean;
  updatedAt: string;
  /** Se incrementa al cerrar sesión o cambiar la clave. Los tokens viejos dejan de coincidir. */
  sessionEpoch?: number;
};

export type AdminCredentialRecord = StoredCredentials;

export function sessionEpochOf(creds: StoredCredentials): number {
  return creds.sessionEpoch && creds.sessionEpoch >= 1 ? creds.sessionEpoch : 1;
}

async function publishSessionEpoch(epoch: number): Promise<boolean> {
  if (!isKvReady()) return !isVercelProduction();
  try {
    await kv.set(ADMIN_SESSION_EPOCH_KEY, epoch);
    return true;
  } catch (error) {
    console.warn("[admin] No se pudo publicar la época de sesión:", error);
    return false;
  }
}
function hashPassword(password: string, salt?: string): string {
  const realSalt = salt || randomBytes(16).toString("hex");
  const derived = scryptSync(password, realSalt, 64).toString("hex");
  return `${realSalt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  if (expected.length !== derived.length) return false;
  return timingSafeEqual(expected, derived);
}

/** No siembra usuario ni contraseña. Si no hay credenciales, el login falla cerrado. */
export async function getAdminCredentials(): Promise<StoredCredentials | null> {
  const existing = await readJsonOptional<StoredCredentials>(FILENAME);
  if (existing?.username && existing?.passwordHash) return existing;
  return null;
}

/** Asegura época 1 y la publica en KV antes de emitir una cookie. */
export async function ensureSessionEpoch(): Promise<number | null> {
  const creds = await getAdminCredentials();
  if (!creds) return null;
  const epoch = sessionEpochOf(creds);
  if (creds.sessionEpoch !== epoch) {
    const saved = await writeJson(FILENAME, { ...creds, sessionEpoch: epoch });
    if (!saved) return null;
  }
  const published = await publishSessionEpoch(epoch);
  if (!published) return null;
  return epoch;
}

export async function bumpSessionEpoch(): Promise<number | null> {
  const creds = await getAdminCredentials();
  if (!creds) return null;
  const next = sessionEpochOf(creds) + 1;
  const saved = await writeJson(FILENAME, {
    ...creds,
    sessionEpoch: next,
    updatedAt: new Date().toISOString(),
  });
  if (!saved) return null;
  const published = await publishSessionEpoch(next);
  if (!published) return null;
  return next;
}

export async function validateAdminLogin(
  username: string,
  password: string,
): Promise<{ ok: true; mustChange: boolean; username: string; epoch: number } | { ok: false }> {
  try {
    const creds = await getAdminCredentials();
    if (!creds) return { ok: false };
    const userOk = username.trim().toLowerCase() === creds.username.toLowerCase();
    const passOk = verifyPassword(password, creds.passwordHash);
    if (!userOk || !passOk) return { ok: false };
    const epoch = await ensureSessionEpoch();
    if (epoch == null) return { ok: false };
    return {
      ok: true,
      mustChange: creds.mustChangePassword,
      username: creds.username,
      epoch,
    };
  } catch (err) {
    console.error("[AdminAuth] Credenciales no disponibles:", err);
    return { ok: false };
  }
}

/** Requisitos mínimos de contraseña fuerte. */
export function validateStrongPassword(password: string): string | null {
  if (password.length < 10) return "La contraseña debe tener al menos 10 caracteres.";
  if (!/[A-Z]/.test(password)) return "Debe incluir al menos una mayúscula.";
  if (!/[a-z]/.test(password)) return "Debe incluir al menos una minúscula.";
  if (!/[0-9]/.test(password)) return "Debe incluir al menos un número.";
  if (!/[^A-Za-z0-9]/.test(password)) return "Debe incluir al menos un símbolo.";
  if (password === DEFAULT_ADMIN_PASSWORD) return "No puedes reutilizar la contraseña por defecto.";
  return null;
}

export function validateStrongUsername(username: string): string | null {
  const u = username.trim();
  if (u.length < 4) return "El usuario debe tener al menos 4 caracteres.";
  if (!/^[a-zA-Z0-9._-]+$/.test(u)) return "Usuario: solo letras, números, punto, guion o guion bajo.";
  if (u.toLowerCase() === DEFAULT_ADMIN_USERNAME && process.env.ALLOW_DEFAULT_ADMIN_USER !== "1") {
    return "Elige un usuario distinto a \"admin\".";
  }
  return null;
}

export async function changeAdminCredentials(
  currentUsername: string,
  currentPassword: string,
  newUsername: string,
  newPassword: string,
): Promise<{ ok: true; epoch: number } | { ok: false; error: string }> {
  const login = await validateAdminLogin(currentUsername, currentPassword);
  if (!login.ok) return { ok: false, error: "Credenciales actuales incorrectas." };

  const userErr = validateStrongUsername(newUsername);
  if (userErr) return { ok: false, error: userErr };
  const passErr = validateStrongPassword(newPassword);
  if (passErr) return { ok: false, error: passErr };

  const creds = await getAdminCredentials();
  if (!creds) return { ok: false, error: "Credenciales actuales incorrectas." };

  const nextEpoch = sessionEpochOf(creds) + 1;
  const next: StoredCredentials = {
    username: newUsername.trim(),
    passwordHash: hashPassword(newPassword),
    mustChangePassword: false,
    sessionEpoch: nextEpoch,
    updatedAt: new Date().toISOString(),
  };
  const saved = await writeJson(FILENAME, next);
  if (!saved || !(await publishSessionEpoch(nextEpoch))) {
    return {
      ok: false,
      error: "No se pudo guardar las credenciales (revisa KV en producción).",
    };
  }
  return { ok: true, epoch: nextEpoch };
}

/** Fingerprint no reversible para logs. */
export function credentialFingerprint(username: string): string {
  return createHash("sha256").update(username.toLowerCase()).digest("hex").slice(0, 12);
}
