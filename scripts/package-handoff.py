#!/usr/bin/env python3
"""
Builds clean, downloadable source-code handoff archives inside public/downloads/
for continuing Sunrise Business OS development in ChatGPT / local IDEs.

Produces:
  1. public/downloads/sunrise-business-os-code-only.zip
     Lightweight bundle (source, config, Firestore schema/rules, docs, PWA icons,
     logo, CHATGPT_HANDOFF.md) — ideal for direct upload to ChatGPT.
  2. public/downloads/sunrise-business-os-full-source.zip
     Full runnable source including src/assets/images/ and referenced files in
     public/assets/aistudio/.

Never includes node_modules, dist, .git, .aistudio, real .env secrets,
public/downloads (recursive), or unreferenced media recordings.
"""

from __future__ import annotations

import os
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "downloads"

EXCLUDE_DIRS = {
    "node_modules",
    "dist",
    "build",
    "coverage",
    ".git",
    ".aistudio",
    "__pycache__",
}

REFERENCED_AISTUDIO_FILES = {
    "public/assets/aistudio/Add_a_Heading_-_1_a08f5e16.png",
    "public/assets/aistudio/07102026_KC_HA_TINH_HP-_ONAHAMA.pdf_48d5a785.png",
}

EXCLUDE_FILE_NAMES = {
    ".DS_Store",
}


def is_secret_env(rel_posix: str) -> bool:
    name = os.path.basename(rel_posix)
    if name == ".env.example":
        return False
    return name == ".env" or name.startswith(".env.")


def should_include(rel_posix: str, code_only: bool) -> bool:
    parts = rel_posix.split("/")
    if any(p in EXCLUDE_DIRS for p in parts):
        return False
    if parts[-1] in EXCLUDE_FILE_NAMES or parts[-1].endswith(".log"):
        return False
    if is_secret_env(rel_posix):
        return False
    if rel_posix.startswith("public/downloads/"):
        return False
    if rel_posix.startswith("public/assets/aistudio/"):
        if rel_posix not in REFERENCED_AISTUDIO_FILES:
            return False
        if code_only and rel_posix != "public/assets/aistudio/Add_a_Heading_-_1_a08f5e16.png":
            return False
    if code_only and rel_posix.startswith("src/assets/images/"):
        return False
    return True


def build_zip(filename: str, code_only: bool) -> tuple[Path, int, float]:
    out_path = OUT_DIR / filename
    count = 0
    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for dirpath, dirnames, filenames in os.walk(ROOT):
            dirnames[:] = [d for d in sorted(dirnames) if d not in EXCLUDE_DIRS]
            for fname in sorted(filenames):
                full_path = Path(dirpath) / fname
                rel_posix = full_path.relative_to(ROOT).as_posix()
                if not should_include(rel_posix, code_only=code_only):
                    continue
                zf.write(full_path, arcname=f"sunrise-business-os/{rel_posix}")
                count += 1
    size_mb = out_path.stat().st_size / (1024 * 1024)
    return out_path, count, size_mb


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    # Also copy CHATGPT_HANDOFF.md into public/downloads for 1-click download
    handoff_src = ROOT / "CHATGPT_HANDOFF.md"
    if handoff_src.exists():
        (OUT_DIR / "CHATGPT_HANDOFF.md").write_bytes(handoff_src.read_bytes())

    for fname, code_only in [
        ("sunrise-business-os-code-only.zip", True),
        ("sunrise-business-os-full-source.zip", False),
    ]:
        out_path, count, size_mb = build_zip(fname, code_only=code_only)
        print(f"Created {out_path.relative_to(ROOT)} | files={count} | size={size_mb:.2f} MB")


if __name__ == "__main__":
    main()
