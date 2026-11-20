# -*- coding: utf-8 -*-
"""Comparar scrape público vs patrones en HTML de carpeta Drive."""
import json
import re
import urllib.request
from pathlib import Path

URLS = [
    "https://drive.google.com/drive/folders/1VQ6IHTjk5sJYjJckZY1kzeRJAI5d09Od?usp=sharing",
    "https://drive.google.com/drive/u/0/folders/1VQ6IHTjk5sJYjJckZY1kzeRJAI5d09Od",
    "https://drive.google.com/embeddedfolderview?id=1VQ6IHTjk5sJYjJckZY1kzeRJAI5d09Od#list",
]
OUT = Path(__file__).resolve().parents[1] / "_drive_probe2.json"


def fetch(url: str) -> str:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        },
    )
    return urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "replace")


def analyze(url: str, html: str) -> dict:
    return {
        "url": url,
        "len": len(html),
        "login": "accounts.google.com" in html[:4000] or "Sign in" in html[:4000],
        "folder_word": html.lower().count("folder"),
        "entry_count": html.count("entry-"),
        "has_viewer": "folderview" in html.lower() or "EmbeddedFolderView" in html,
        "aria_folder": len(
            re.findall(
                r'aria-label="([^"]+?)\s+(?:Shared folder|Google Drive Folder|folder)"',
                html,
                re.I,
            )
        ),
        "plate_like": len(
            set(re.findall(r"\b([A-Z]{2,4}\s?[0-9]{2,4})\b", html))
        ),
        "title_snip": re.search(r"<title>([^<]+)</title>", html, re.I).group(1)
        if re.search(r"<title>([^<]+)</title>", html, re.I)
        else None,
    }


def main() -> None:
    report = []
    for url in URLS:
        try:
            html = fetch(url)
            report.append(analyze(url, html))
        except Exception as e:
            report.append({"url": url, "error": f"{type(e).__name__}: {e}"})
    OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
