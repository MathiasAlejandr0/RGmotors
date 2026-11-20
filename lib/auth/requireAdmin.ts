import { readLiveAdminSession } from "@/lib/auth/liveSession";

/**
 * Defense-in-depth: exige cookie de admin válida, época vigente y sin mustChange.
 * El middleware ya filtra, pero las mutaciones sensibles deben revalidar aquí.
 */
export async function requireAdminSession(): Promise<boolean> {
  const session = await readLiveAdminSession();
  return Boolean(session && !session.mustChange);
}
