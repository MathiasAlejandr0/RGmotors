# -*- coding: utf-8 -*-
"""Dispara sync manual de producción y reporta resultado (sin imprimir secretos)."""
from __future__ import annotations

import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENV = ROOT / ".env.local"


def load_env() -> dict[str, str]:
    vals: dict[str, str] = {}
    for line in ENV.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        vals[k.strip()] = v.strip().strip('"').strip("'")
    return vals


def main() -> None:
    env = load_env()
    secret = env.get("CRON_SECRET", "").strip()
    if len(secret) < 16:
        raise SystemExit("CRON_SECRET ausente o corto en .env.local")

    url = "https://www.rgmotorschile.cl/api/cron/sync"
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Bearer {secret}",
            "User-Agent": "rgmotors-manual-sync/1.0",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            body = resp.read().decode("utf-8")
            code = resp.status
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        code = e.code

    out = {
        "httpStatus": code,
        "bodyPreview": body[:4000],
    }
    try:
        parsed = json.loads(body)
        out["success"] = parsed.get("success")
        out["partial"] = parsed.get("partial")
        out["timestamp"] = parsed.get("timestamp")
        sheet = parsed.get("sheetSync") or {}
        drive = parsed.get("driveSync") or {}
        out["sheet"] = {
            "success": sheet.get("success"),
            "message": (sheet.get("message") or "")[:300],
            "synced": sheet.get("syncedVehicles") or sheet.get("count") or sheet.get("vehiclesCount"),
            "keys": list(sheet.keys())[:20],
        }
        out["drive"] = {
            "success": drive.get("success"),
            "message": (drive.get("message") or "")[:300],
            "keys": list(drive.keys())[:20] if isinstance(drive, dict) else [],
        }
        if parsed.get("error"):
            out["error"] = parsed.get("error")
    except Exception:
        pass

    report = ROOT / "_sync_manual_report.json"
    report.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print("HTTP", code)
    print("success", out.get("success"), "partial", out.get("partial"))
    print("sheet", out.get("sheet"))
    print("drive", out.get("drive"))
    if out.get("error"):
        print("error", out["error"])


if __name__ == "__main__":
    import urllib.error

    main()
