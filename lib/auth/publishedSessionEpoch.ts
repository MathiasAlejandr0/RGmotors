/**
 * Lee la época de sesión publicada en KV, sin APIs de Node.
 * El middleware corre en Edge y no puede abrir el archivo de credenciales.
 */
import { isProductionSessionEnv } from "@/lib/auth/session";

export const ADMIN_SESSION_EPOCH_KEY = "admin-session-epoch";

export async function readPublishedSessionEpoch(): Promise<number | "skip" | "deny"> {
  const url = process.env.KV_REST_API_URL?.replace(/\/$/, "");
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    return isProductionSessionEnv() ? "deny" : "skip";
  }

  try {
    const res = await fetch(`${url}/get/${ADMIN_SESSION_EPOCH_KEY}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return isProductionSessionEnv() ? "deny" : "skip";
    const data = (await res.json()) as { result?: unknown };
    const epoch = parseEpoch(data.result);
    if (epoch == null) return isProductionSessionEnv() ? "deny" : "skip";
    return epoch;
  } catch {
    return isProductionSessionEnv() ? "deny" : "skip";
  }
}

function parseEpoch(value: unknown): number | null {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw) as unknown;
    } catch {
      raw = value;
    }
  }
  const epoch = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(epoch) || epoch < 1) return null;
  return epoch;
}
