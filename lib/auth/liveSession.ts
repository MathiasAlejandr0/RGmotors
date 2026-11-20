import { cookies } from "next/headers";
import { ADMIN_SESSION_COOKIE, verifyAdminSessionToken, type AdminSessionPayload } from "@/lib/auth/session";
import { getAdminCredentials, sessionEpochOf } from "@/lib/server/adminCredentials";

/** Firma HMAC y época guardada. Un token anterior al logout o al cambio de clave no pasa. */
export async function verifyLiveAdminSession(
  token: string | undefined | null,
): Promise<AdminSessionPayload | null> {
  const payload = await verifyAdminSessionToken(token);
  if (!payload) return null;
  const creds = await getAdminCredentials();
  if (!creds) return null;
  if (payload.epoch !== sessionEpochOf(creds)) return null;
  return payload;
}

export async function readLiveAdminSession(): Promise<AdminSessionPayload | null> {
  const cookieStore = await cookies();
  return verifyLiveAdminSession(cookieStore.get(ADMIN_SESSION_COOKIE)?.value);
}
