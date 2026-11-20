# -*- coding: utf-8 -*-
"""
Vacía leads/CRM de prueba en Vercel KV (Upstash), sin tocar inventario ni settings.
"""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENV = ROOT / ".env.local"

LEAD_KEYS = [
    "leads.json",
    "contact-messages.json",
    "test-drives.json",
    "reservations.json",
    "credits.json",
    "simulations.json",
    "trade-ins.json",
    "price_alerts.json",
    "car_requests.json",
]


def load_env() -> dict[str, str]:
    vals: dict[str, str] = {}
    if not ENV.exists():
        raise SystemExit(f"No existe {ENV}")
    for line in ENV.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        vals[k.strip()] = v.strip().strip('"').strip("'")
    return vals


def kv_command(url: str, token: str, command: list):
    body = json.dumps(command).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def kv_get(url: str, token: str, key: str):
    return kv_command(url, token, ["GET", key])


def kv_set_json(url: str, token: str, key: str, value):
    # Mismo formato que @vercel/kv: valor JSON serializado
    return kv_command(url, token, ["SET", key, json.dumps(value)])


def count_from_get(resp) -> int:
    raw = resp.get("result") if isinstance(resp, dict) else resp
    if raw is None:
        return 0
    if isinstance(raw, list):
        return len(raw)
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
            return len(parsed) if isinstance(parsed, list) else 1
        except Exception:
            return 1
    return 1


def main() -> None:
    env = load_env()
    url = (env.get("KV_REST_API_URL") or "").rstrip("/")
    token = env.get("KV_REST_API_TOKEN") or ""
    if not url or not token:
        raise SystemExit("Faltan KV_REST_API_URL / KV_REST_API_TOKEN en .env.local")

    report = []
    for key in LEAD_KEYS:
        try:
            before = kv_get(url, token, key)
            n_before = count_from_get(before)
        except Exception as e:
            n_before = f"err:{type(e).__name__}"

        try:
            kv_set_json(url, token, key, [])
            after = kv_get(url, token, key)
            n_after = count_from_get(after)
            report.append(f"{key}: {n_before} -> {n_after}")
        except Exception as e:
            report.append(f"{key}: FAIL {e}")

    data_dir = ROOT / "data"
    if data_dir.is_dir():
        for key in LEAD_KEYS:
            p = data_dir / key
            if p.exists():
                before_n = "?"
                try:
                    before_n = len(json.loads(p.read_text(encoding="utf-8")))
                except Exception:
                    pass
                p.write_text("[]\n", encoding="utf-8")
                report.append(f"local {key}: {before_n} -> 0")

    out = ROOT / "_clear_leads_report.txt"
    out.write_text("\n".join(report), encoding="utf-8")
    print("DONE")
    for line in report:
        print(line)


if __name__ == "__main__":
    main()
