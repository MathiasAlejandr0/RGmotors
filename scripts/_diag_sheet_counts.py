# -*- coding: utf-8 -*-
"""Diagnóstico: pestañas y conteos sellable vs omitidos (solo RG MOTORS)."""
from __future__ import annotations

import json
import re
import urllib.request
from io import BytesIO
from pathlib import Path

try:
    import openpyxl
except ImportError:
    import subprocess, sys

    subprocess.check_call([sys.executable, "-m", "pip", "install", "openpyxl", "-q"])
    import openpyxl

SHEET_ID = "1BG2uR6APbXEMvVvRmdR-Nn0Vko6eobJ6Xam0XX41Ldc"
URL = f"https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=xlsx"
OUT = Path(__file__).resolve().parents[1] / "_sheet_diag.json"

BLOCKED = re.compile(
    r"falta\s+fotos|falta\s+precio|sin\s+precio|sin\s+km|reservado|en\s+preparaci[oó]n|preparando|consignado|\brq\b|vendido|entregado",
    re.I,
)


def get_num(s) -> int:
    if s is None:
        return 0
    strv = str(s)
    if re.search(
        r"falta|reservado|preparacion|terminar|taller|casa|consignado|rq|fotos|vendido|entregado",
        strv,
        re.I,
    ):
        return 0
    clean = re.sub(r"[^0-9]", "", strv)
    if not clean:
        return 0
    n = int(clean)
    if n > 100_000_000:
        n = round(n / 100)
    return n


def parse_km(raw) -> int:
    if raw is None:
        return 0
    strv = str(raw)
    if re.search(r"falta|consignado|ald|c\.poder|rq|fotos|en revision", strv, re.I):
        return 0
    part = re.split(r"km", strv, flags=re.I)[0]
    clean = re.sub(r"[^0-9]", "", part or strv)
    return int(clean) if clean else 0


def clean_plate(p) -> str:
    if not p:
        return ""
    return re.sub(r"[^a-zA-Z0-9]", "", str(p)).upper()


def main() -> None:
    data = urllib.request.urlopen(URL, timeout=60).read()
    wb = openpyxl.load_workbook(BytesIO(data), data_only=True)
    report = {"tabs": [], "rgMotors": None}

    for name in wb.sheetnames:
        ws = wb[name]
        rows = list(ws.iter_rows(values_only=True))
        report["tabs"].append({"name": name, "rows": len(rows)})

        if name.strip().upper() != "RG MOTORS":
            continue

        sellable = 0
        skipped = 0
        sold = 0
        no_plate = 0
        reasons = {"no_price": 0, "no_km": 0, "blocked_cell": 0, "bad_year": 0, "bad_meta": 0}
        samples_skip = []

        for i, r in enumerate(rows[1:], start=2):
            if not r or len(r) < 3:
                continue
            plate = clean_plate(r[1] if len(r) > 1 else "")
            if len(plate) != 6 or not re.search(r"[A-Z]{2,4}[0-9]{2,4}", plate):
                no_plate += 1
                continue
            joined = " ".join("" if c is None else str(c) for c in r).upper()
            if any(x in joined for x in ("VENDIDO", "ENTREGADO", "VTA")):
                sold += 1
                continue
            lista = r[6] if len(r) > 6 else None
            oferta = r[7] if len(r) > 7 else None
            km_raw = r[8] if len(r) > 8 else None
            offer = get_num(oferta)
            lista_n = get_num(lista)
            price = offer if offer > 0 else lista_n
            km = parse_km(km_raw)
            brand = str(r[2] or "").strip()
            model = str(r[3] or "").strip()
            try:
                year = int(str(r[5]))
            except Exception:
                year = 0

            blocked = any(BLOCKED.search(str(x)) for x in (lista, oferta, km_raw) if x is not None)
            ok = price > 0 and km > 0 and brand and model and 1990 <= year <= 2027 and not blocked
            if ok:
                sellable += 1
            else:
                skipped += 1
                if price <= 0:
                    reasons["no_price"] += 1
                elif km <= 0:
                    reasons["no_km"] += 1
                elif blocked:
                    reasons["blocked_cell"] += 1
                elif not (1990 <= year <= 2027):
                    reasons["bad_year"] += 1
                else:
                    reasons["bad_meta"] += 1
                if len(samples_skip) < 12:
                    samples_skip.append(
                        {
                            "row": i,
                            "plate": plate,
                            "price": price,
                            "km": km,
                            "lista": str(lista)[:40] if lista is not None else None,
                            "oferta": str(oferta)[:40] if oferta is not None else None,
                            "note": str(r[13])[:40] if len(r) > 13 and r[13] else None,
                        }
                    )

        report["rgMotors"] = {
            "sellable": sellable,
            "skipped": skipped,
            "sold": sold,
            "no_plate": no_plate,
            "reasons": reasons,
            "samples_skip": samples_skip,
        }

    OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
