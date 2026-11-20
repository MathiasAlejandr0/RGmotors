# -*- coding: utf-8 -*-
import json
import re
import urllib.request
from pathlib import Path

URL = "https://drive.google.com/drive/folders/1VQ6IHTjk5sJYjJckZY1kzeRJAI5d09Od?usp=sharing"
OUT = Path(__file__).resolve().parents[1] / "_drive_probe.json"


def main() -> None:
    req = urllib.request.Request(
        URL,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        },
    )
    html = urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "replace")
    report = {
        "html_len": len(html),
        "looks_login": ("accounts.google.com" in html[:3000]) or ("Sign in" in html[:3000]),
    }

    folder_re = re.compile(
        r'aria-label="([^"]+?)\s+(?:Shared folder|Google Drive Folder|folder)"[^>]*ssk=\'5:[^:]*:([a-zA-Z0-9_-]+)',
        re.I,
    )
    folders = folder_re.findall(html)
    report["folders_old_regex"] = len(folders)
    report["folders_sample"] = folders[:15]

    # Newer Drive embeds JSON blobs
    id_name_pairs = []
    for m in re.finditer(r'"([A-Za-z0-9_-]{25,})"\s*,\s*null\s*,\s*"([^"]{3,80})"', html):
        fid, name = m.group(1), m.group(2)
        if re.search(r"[A-Za-z]{2,4}\s?[0-9]{2,4}", name):
            id_name_pairs.append((name, fid))
    report["jsonish_plate_folders"] = len(id_name_pairs)
    report["jsonish_sample"] = id_name_pairs[:20]

    # Generic folder ids
    folder_ids = set(re.findall(r"/drive/folders/([a-zA-Z0-9_-]{20,})", html))
    report["folder_id_links"] = len(folder_ids)

    # aria-label any
    aria = re.findall(r'aria-label="([^"]{2,80})"', html)
    plate_aria = [a for a in aria if re.search(r"[A-Z]{2,4}\s?[0-9]{2,4}", a, re.I)]
    report["aria_plate_like"] = len(plate_aria)
    report["aria_sample"] = plate_aria[:30]

    Path(OUT).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
