/**
 * Config de tenant para sync Sheets / Drive.
 * Misma planilla; pestaña distinta por automotora.
 */
export type TenantSheetConfig = {
  slug: string;
  sheetId: string;
  sheetTab: string;
  driveFolderId: string;
};

const SHARED_SHEET_ID =
  process.env.GOOGLE_SHEET_ID?.trim() ||
  "1BG2uR6APbXEMvVvRmdR-Nn0Vko6eobJ6Xam0XX41Ldc";

const SHARED_DRIVE_FOLDER_ID =
  process.env.DRIVE_PHOTOS_FOLDER_ID?.trim() ||
  "1etQDf-_InkLx8m4_AUMnc8xg2O_137St";

export const CATALOG_TENANT_SLUGS = ["rg-motors", "unidades-chile"] as const;

export const TENANT_SHEETS: Record<string, TenantSheetConfig> = {
  "rg-motors": {
    slug: "rg-motors",
    sheetId: SHARED_SHEET_ID,
    sheetTab: "RG MOTORS",
    driveFolderId: SHARED_DRIVE_FOLDER_ID,
  },
  "unidades-chile": {
    slug: "unidades-chile",
    sheetId: SHARED_SHEET_ID,
    sheetTab: "UNIDADES CHILE",
    driveFolderId: SHARED_DRIVE_FOLDER_ID,
  },
};

export function getTenantSheetConfig(slug: string): TenantSheetConfig {
  const cfg = TENANT_SHEETS[slug];
  if (!cfg) throw new Error(`Tenant desconocido: ${slug}`);
  return cfg;
}

export function isSheetTabForTenant(tabName: string, tenantSlug: string): boolean {
  const cfg = TENANT_SHEETS[tenantSlug];
  if (!cfg) return false;
  return tabName.trim().toUpperCase() === cfg.sheetTab.toUpperCase();
}
