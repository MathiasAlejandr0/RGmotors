/**
 * Lectura de planillas Excel/CSV con ExcelJS.
 * Sustituye a `xlsx` (SheetJS CE), que no tiene parche en npm.
 *
 * Expone una forma compatible con el uso previo:
 *   workbook.SheetNames
 *   workbook.Sheets[name]
 *   sheetToJson(sheet, { header: 1, defval: "" })
 */
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import ExcelJS from "exceljs";

const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30);

/**
 * @typedef {unknown[] | Record<string, unknown>} SheetJsonRow
 *
 * @typedef {object} SpreadsheetSheet
 * @property {string} name
 * @property {unknown[][]} rows
 *
 * @typedef {object} SpreadsheetWorkbook
 * @property {string[]} SheetNames
 * @property {Record<string, SpreadsheetSheet>} Sheets
 *
 * @typedef {object} SheetToJsonOptions
 * @property {1} [header]
 * @property {unknown} [defval]
 */

function isZipXlsx(buffer) {
  return buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}

function isOleXls(buffer) {
  return (
    buffer.length >= 8 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0
  );
}

function looksLikeHtml(buffer) {
  const head = buffer.slice(0, 64).toString("utf8").trim().toLowerCase();
  return head.startsWith("<!doctype") || head.startsWith("<html");
}

function dateToExcelSerial(date) {
  return (date.getTime() - EXCEL_EPOCH_UTC) / 86400000;
}

function normalizeCellValue(value) {
  if (value == null) return undefined;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) {
    return dateToExcelSerial(value);
  }
  if (typeof value === "object") {
    if (Array.isArray(value.richText)) {
      return value.richText.map((part) => part?.text ?? "").join("");
    }
    if (Object.prototype.hasOwnProperty.call(value, "result")) {
      return normalizeCellValue(value.result);
    }
    if (typeof value.text === "string") {
      return value.text;
    }
    if (typeof value.hyperlink === "string") {
      return value.hyperlink;
    }
    if (value.error != null) {
      return String(value.error);
    }
  }
  return String(value);
}

function worksheetToRows(worksheet) {
  const rowCount = worksheet.rowCount || 0;
  const columnCount = worksheet.columnCount || 0;
  const rows = [];

  for (let r = 1; r <= rowCount; r++) {
    const row = worksheet.getRow(r);
    const values = [];
    let lastUsed = 0;
    for (let c = 1; c <= columnCount; c++) {
      const normalized = normalizeCellValue(row.getCell(c).value);
      values.push(normalized);
      if (normalized !== undefined && normalized !== "") {
        lastUsed = c;
      }
    }
    rows.push(values.slice(0, Math.max(lastUsed, 0)));
  }

  return rows;
}

function workbookFromExcelJs(excelWorkbook) {
  /** @type {SpreadsheetWorkbook} */
  const workbook = { SheetNames: [], Sheets: {} };
  for (const worksheet of excelWorkbook.worksheets) {
    const name = worksheet.name;
    workbook.SheetNames.push(name);
    workbook.Sheets[name] = {
      name,
      rows: worksheetToRows(worksheet),
    };
  }
  return workbook;
}

async function readCsvBuffer(buffer) {
  const excelWorkbook = new ExcelJS.Workbook();
  const stream = Readable.from(buffer);
  await excelWorkbook.csv.read(stream, { sheetName: "Sheet1" });
  return workbookFromExcelJs(excelWorkbook);
}

async function readXlsxBuffer(buffer) {
  const excelWorkbook = new ExcelJS.Workbook();
  await excelWorkbook.xlsx.load(buffer);
  return workbookFromExcelJs(excelWorkbook);
}

/**
 * @param {Buffer | Uint8Array | ArrayBuffer} input
 * @returns {Promise<SpreadsheetWorkbook>}
 */
export async function readWorkbookFromBuffer(input) {
  const buffer = Buffer.isBuffer(input)
    ? input
    : Buffer.from(input instanceof ArrayBuffer ? new Uint8Array(input) : input);

  if (!buffer.length) {
    throw new Error("Archivo de planilla vacío");
  }
  if (looksLikeHtml(buffer)) {
    throw new Error("El archivo no es una planilla Excel/CSV válida");
  }
  if (isOleXls(buffer)) {
    throw new Error("El formato .xls no está soportado; exporta o guarda el archivo como .xlsx o .csv");
  }
  if (isZipXlsx(buffer)) {
    return readXlsxBuffer(buffer);
  }
  return readCsvBuffer(buffer);
}

/**
 * @param {string} filePath
 * @returns {Promise<SpreadsheetWorkbook>}
 */
export async function readWorkbookFromFile(filePath) {
  const buffer = await readFile(filePath);
  return readWorkbookFromBuffer(buffer);
}

function applyDefval(value, defval) {
  if (value === undefined || value === null || value === "") {
    return defval !== undefined ? defval : value;
  }
  return value;
}

function uniqueHeaderKeys(headerRow) {
  const seen = new Map();
  return headerRow.map((raw, index) => {
    let key = raw == null || raw === "" ? "" : String(raw);
    if (!key) {
      key = index === 0 || !seen.has("__EMPTY") ? "__EMPTY" : `__EMPTY_${index}`;
      if (seen.has("__EMPTY") && key === "__EMPTY") {
        let n = 1;
        while (seen.has(`__EMPTY_${n}`)) n += 1;
        key = `__EMPTY_${n}`;
      }
    }
    if (seen.has(key)) {
      let n = 1;
      while (seen.has(`${key}_${n}`)) n += 1;
      key = `${key}_${n}`;
    }
    seen.set(key, true);
    return key;
  });
}

/**
 * Equivalente acotado de XLSX.utils.sheet_to_json.
 *
 * @param {SpreadsheetSheet | undefined} sheet
 * @param {SheetToJsonOptions} [options]
 * @returns {SheetJsonRow[]}
 */
export function sheetToJson(sheet, options = {}) {
  if (!sheet || !Array.isArray(sheet.rows)) return [];
  const rows = sheet.rows;
  const defval = options.defval;

  if (options.header === 1) {
    return rows.map((row) => {
      const width = Math.max(row.length, 0);
      const out = [];
      for (let i = 0; i < width; i++) {
        const value = applyDefval(row[i], defval);
        out.push(value === undefined && defval === undefined ? undefined : value);
      }
      return out;
    });
  }

  if (rows.length === 0) return [];
  const headers = uniqueHeaderKeys(rows[0] || []);
  const objects = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const obj = {};
    let hasValue = false;
    for (let c = 0; c < headers.length; c++) {
      const value = applyDefval(row[c], defval);
      if (value !== undefined && value !== "") hasValue = true;
      if (value !== undefined) {
        obj[headers[c]] = value;
      } else if (defval !== undefined) {
        obj[headers[c]] = defval;
      }
    }
    if (hasValue || defval !== undefined) {
      objects.push(obj);
    }
  }
  return objects;
}
