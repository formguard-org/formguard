"""Cross-check helper.

    python -m formguard_verify vectors [path/to/vectors.json]
        Run every protocol v1 vector (§2–3), one line per vector; exit 1 on a mismatch.
    python -m formguard_verify token --keys keys.json --site example.com [--site-key K] --token T
                              [--now unix] [--field name:type:value ...]
        Verify a token offline and print the low-level result as JSON.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import List, Optional

from .hashing import canonical_email, email_hash, value_hash
from .token import KeySet, Verifier

_REPO_VECTORS = Path(__file__).resolve().parents[4] / "spec" / "vectors.json"


def _vectors(path: Path) -> int:
    d = json.loads(path.read_text(encoding="utf-8"))
    fail = 0
    for v in d["emails"]:
        c = canonical_email(v["input"])
        got = (c is not None, c.domain if c else None, c.canonical if c else None, email_hash(v["input"]))
        ok = got == (v["hashable"], v["domain"], v["canonical"], v["hash"])
        fail += not ok
        print(f"{'OK  ' if ok else 'FAIL'} email {json.dumps(v['input'], ensure_ascii=False)} -> {got[3] or 'not hashable'}")
    for v in d["values"]:
        h = value_hash(v["input"])
        fail += h != v["hash"]
        print(f"{'OK  ' if h == v['hash'] else 'FAIL'} value {json.dumps(v['input'], ensure_ascii=False)} -> {h}")
    total = len(d["emails"]) + len(d["values"])
    print(f"{total - fail}/{total} vectors match")
    return 1 if fail else 0


def _token(a: argparse.Namespace) -> int:
    keys = KeySet.from_json(Path(a.keys).read_text(encoding="utf-8"))
    clock = (lambda: a.now) if a.now is not None else None
    fields = []
    for spec in a.field or []:
        name, ftype, value = spec.split(":", 2)
        fields.append({"name": name, "type": ftype, "value": value})
    r = Verifier(keys, a.site, site_key=a.site_key, clock=clock).verify(a.token, fields)
    print(json.dumps({"accepted": r.accepted, "reason": r.reason,
                      "fields": {k: f.binding for k, f in r.fields.items()}}))
    return 0


def main(argv: Optional[List[str]] = None) -> int:
    p = argparse.ArgumentParser(prog="python -m formguard_verify")
    sub = p.add_subparsers(dest="cmd", required=True)
    pv = sub.add_parser("vectors")
    pv.add_argument("path", nargs="?", default=str(_REPO_VECTORS))
    pt = sub.add_parser("token")
    pt.add_argument("--keys", required=True)
    pt.add_argument("--site", required=True)
    pt.add_argument("--site-key")
    pt.add_argument("--token", required=True)
    pt.add_argument("--now", type=int)
    pt.add_argument("--field", action="append")
    a = p.parse_args(argv)
    return _vectors(Path(a.path)) if a.cmd == "vectors" else _token(a)


if __name__ == "__main__":
    sys.exit(main())
