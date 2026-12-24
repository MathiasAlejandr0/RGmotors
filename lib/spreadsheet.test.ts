import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  readWorkbookFromBuffer,
  sheetToJson,
} from "@/lib/spreadsheet";

const STOCK_PATH = join(process.cwd(), "STOCK RG MOTORS_UNIDADES CHILE.xlsx");

describe("spreadsheet reader", () => {
  it("lee la planilla de stock y expone pestañas de inventario", async () => {
    const workbook = await readWorkbookFromBuffer(readFileSync(STOCK_PATH));
    expect(workbook.SheetNames.some((name) => name.trim().toUpperCase() === "RG MOTORS")).toBe(true);
    expect(workbook.SheetNames.some((name) => name.trim().toUpperCase() === "UNIDADES CHILE")).toBe(true);

    const rgName = workbook.SheetNames.find((name) => name.trim().toUpperCase() === "RG MOTORS");
    expect(rgName).toBeTruthy();
    const rows = sheetToJson(workbook.Sheets[rgName!], { header: 1 }) as unknown[][];
    expect(rows.length).toBeGreaterThan(10);
    expect(String(rows[0]?.[1] || "").toUpperCase()).toContain("PATENTE");
    expect(String(rows[1]?.[1] || "")).toMatch(/[A-Z0-9]/);
  });

  it("convierte filas a objetos usando la primera fila como encabezado", async () => {
    const workbook = await readWorkbookFromBuffer(readFileSync(STOCK_PATH));
    const sheet = workbook.Sheets["UNIDADES CHILE"];
    const rows = sheetToJson(sheet, { defval: "" }) as Record<string, unknown>[];
    expect(rows.length).toBeGreaterThan(5);
    expect(rows[0]).toHaveProperty("PATENTE");
    expect(rows[0]).toHaveProperty("MARCA");
    expect(String(rows[0]?.PATENTE || "")).toMatch(/[A-Z0-9]/);
  });

  it("lee CSV como una hoja Sheet1", async () => {
    const csv = Buffer.from("PATENTE,MARCA,MODELO\nABCD12,Toyota,Hilux\n", "utf8");
    const workbook = await readWorkbookFromBuffer(csv);
    expect(workbook.SheetNames).toEqual(["Sheet1"]);
    const rows = sheetToJson(workbook.Sheets.Sheet1, { header: 1 }) as unknown[][];
    expect(rows[0]).toEqual(["PATENTE", "MARCA", "MODELO"]);
    expect(rows[1]?.[0]).toBe("ABCD12");
    expect(rows[1]?.[1]).toBe("Toyota");
  });
});
