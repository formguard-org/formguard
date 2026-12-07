#!/usr/bin/env python3
"""Build step: copy the open lists (open/lists/*.txt|json) into src/formguard_verify/lists/.

Run before building a wheel/sdist (``python scripts/sync_lists.py && python -m build``).
FORMGUARD_LISTS_DIR overrides the source directory.
"""
import os
import shutil
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
src = Path(os.environ.get("FORMGUARD_LISTS_DIR") or root.parents[1] / "lists")
dst = root / "src" / "formguard_verify" / "lists"
dst.mkdir(parents=True, exist_ok=True)
n = 0
for f in sorted(src.glob("*")):
    if f.suffix in (".txt", ".json"):
        shutil.copyfile(f, dst / f.name)
        n += 1
print(f"copied {n} list files from {src} to {dst}")
sys.exit(0 if n else 1)
