/**
 * CI: detecta drift de cuotas Trinidad vs tabla tipada y regenera si hace falta.
 *
 *   node scripts/sync-autofin-rates-ci.mjs --ci
 *
 * Flujo:
 *   1. Canarios spider/fee
 *   2. Compara vs lib/finance/autofin-rate-table.ts (±1%)
 *   3. Sin deriva → NO_DRIFT exit 0
 *   4. Con deriva → scrape matriz producto 2 → generate-autofin-rate-table
 *   5. Escribe scratch/autofin-drift-report.json
 *
 * Exit: 0 OK (con o sin regen) · 2 Cloudflare · 3 error
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "scratch");
const TABLE_TS = path.join(ROOT, "lib", "finance", "autofin-rate-table.ts");
const MATRIX_JSON = path.join(OUT_DIR, "autofin-fee-matrix.json");
const REPORT_JSON = path.join(OUT_DIR, "autofin-drift-report.json");
const DRIFT_TOL = 0.01;

fs.mkdirSync(OUT_DIR, { recursive: true });

function runNode(script, args) {
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  return r.status ?? 3;
}

/** Extrae AUTOFIN_RATE_ANCHORS del .ts generado (array JSON embebido). */
function loadStaticAnchors() {
  const src = fs.readFileSync(TABLE_TS, "utf8");
  const metaMatch = src.match(
    /export const AUTOFIN_RATE_TABLE_META = \{([\s\S]*?)\n\};/,
  );
  let scrapedAt = null;
  if (metaMatch) {
    const at = metaMatch[1].match(/scrapedAt:\s*"([^"]+)"/);
    if (at) scrapedAt = at[1];
  }
  const m = src.match(
    /export const AUTOFIN_RATE_ANCHORS: AutofinRateAnchor\[\] = (\[[\s\S]*?\]);/,
  );
  if (!m) throw new Error("No se pudo parsear AUTOFIN_RATE_ANCHORS");
  return { scrapedAt, anchors: JSON.parse(m[1]) };
}

function anchorKey(a) {
  return `${a.price}|${a.downPct}|${a.termMonths}`;
}

function compareLiveToStatic(liveRows, staticAnchors) {
  const byKey = new Map(staticAnchors.map((a) => [anchorKey(a), a]));
  const moved = [];
  let maxAbsPct = 0;

  for (const row of liveRows) {
    if (row.Producto !== 2 || row.ValorCuota == null) continue;
    const live = Number(row.ValorCuota);
    if (!(live > 0)) continue;
    const key = `${row.price}|${row.downPct}|${row.Plazo}`;
    const base = byKey.get(key);
    if (!base) {
      moved.push({
        key,
        live,
        static: null,
        absPct: null,
        note: "sin-ancla-estatica",
      });
      continue;
    }
    const absPct = Math.abs(live - base.valorCuota) / base.valorCuota;
    if (absPct > maxAbsPct) maxAbsPct = absPct;
    if (absPct >= DRIFT_TOL) {
      moved.push({
        key,
        price: row.price,
        downPct: row.downPct,
        termMonths: row.Plazo,
        live,
        static: base.valorCuota,
        absPct: Number((absPct * 100).toFixed(3)),
      });
    }
  }

  return {
    maxAbsPct,
    moved,
    hasDrift:
      maxAbsPct >= DRIFT_TOL ||
      moved.some((m) => m.note === "sin-ancla-estatica"),
  };
}

function writeReport(report) {
  fs.writeFileSync(REPORT_JSON, JSON.stringify(report, null, 2));
  console.log("Report →", REPORT_JSON);
}

function main() {
  const ciArgs = process.argv.includes("--ci") ? ["--ci"] : [];

  console.log("=== 1) Canarios Autofin ===");
  const canaryCode = runNode(
    path.join(ROOT, "scripts", "scrape-autofin-rate-matrix.mjs"),
    [...ciArgs, "--product=2", "--canary"],
  );
  if (canaryCode === 2) {
    writeReport({
      status: "cloudflare_blocked",
      phase: "canary",
      at: new Date().toISOString(),
      message:
        "Cloudflare/API bloqueó spider/fee en canarios. Regenerar localmente con scrape headed.",
    });
    process.exit(2);
  }
  if (canaryCode !== 0) {
    writeReport({
      status: "error",
      phase: "canary",
      at: new Date().toISOString(),
      exitCode: canaryCode,
    });
    process.exit(3);
  }

  const matrix = JSON.parse(fs.readFileSync(MATRIX_JSON, "utf8"));
  const { scrapedAt: tableScrapedAt, anchors: staticAnchors } = loadStaticAnchors();
  const { maxAbsPct, moved, hasDrift } = compareLiveToStatic(
    matrix.rows || [],
    staticAnchors,
  );

  console.log(
    `Drift canarios: max ${(maxAbsPct * 100).toFixed(2)}% · movidas ${moved.length}`,
  );

  if (!hasDrift) {
    const report = {
      status: "NO_DRIFT",
      at: new Date().toISOString(),
      tableScrapedAt,
      liveScrapedAt: matrix.scrapedAt,
      maxAbsPct: Number((maxAbsPct * 100).toFixed(3)),
      tolerancePct: DRIFT_TOL * 100,
      canaryCount: (matrix.rows || []).length,
      moved: [],
    };
    writeReport(report);
    console.log("NO_DRIFT");
    process.exit(0);
  }

  console.log("=== 2) Deriva detectada → matriz producto 2 ===");
  const matrixCode = runNode(
    path.join(ROOT, "scripts", "scrape-autofin-rate-matrix.mjs"),
    [...ciArgs, "--product=2"],
  );
  if (matrixCode === 2) {
    writeReport({
      status: "cloudflare_blocked",
      phase: "matrix",
      at: new Date().toISOString(),
      canaryMaxAbsPct: Number((maxAbsPct * 100).toFixed(3)),
      canaryMoved: moved,
      message:
        "Deriva en canarios pero Cloudflare bloqueó el scrape completo. Usar scrape local headed.",
    });
    process.exit(2);
  }
  if (matrixCode !== 0) {
    writeReport({
      status: "error",
      phase: "matrix",
      at: new Date().toISOString(),
      exitCode: matrixCode,
      canaryMoved: moved,
    });
    process.exit(3);
  }

  console.log("=== 3) Regenerar autofin-rate-table.ts ===");
  const genCode = runNode(
    path.join(ROOT, "scripts", "generate-autofin-rate-table.mjs"),
    [],
  );
  if (genCode !== 0) {
    writeReport({
      status: "error",
      phase: "generate",
      at: new Date().toISOString(),
      exitCode: genCode,
    });
    process.exit(3);
  }

  const fullMatrix = JSON.parse(fs.readFileSync(MATRIX_JSON, "utf8"));
  const { anchors: newAnchors } = loadStaticAnchors();
  const report = {
    status: "UPDATED",
    at: new Date().toISOString(),
    previousTableScrapedAt: tableScrapedAt,
    liveScrapedAt: fullMatrix.scrapedAt,
    canaryMaxAbsPct: Number((maxAbsPct * 100).toFixed(3)),
    tolerancePct: DRIFT_TOL * 100,
    canaryMoved: moved,
    anchorCount: newAnchors.length,
    message:
      "Tabla regenerada desde spider/fee (producto 2). Revisar PR y mergear para desplegar.",
  };
  writeReport(report);
  console.log("UPDATED — anchors", newAnchors.length);
  process.exit(0);
}

main();
