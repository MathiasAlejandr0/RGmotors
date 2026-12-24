export type SheetJsonRow = unknown[] | Record<string, unknown>;

export type SpreadsheetSheet = {
  name: string;
  rows: unknown[][];
};

export type SpreadsheetWorkbook = {
  SheetNames: string[];
  Sheets: Record<string, SpreadsheetSheet>;
};

export type SheetToJsonOptions = {
  header?: 1;
  defval?: unknown;
};

export function readWorkbookFromBuffer(
  input: Buffer | Uint8Array | ArrayBuffer,
): Promise<SpreadsheetWorkbook>;

export function readWorkbookFromFile(filePath: string): Promise<SpreadsheetWorkbook>;

export function sheetToJson(
  sheet: SpreadsheetSheet | undefined,
  options?: SheetToJsonOptions,
): SheetJsonRow[];
