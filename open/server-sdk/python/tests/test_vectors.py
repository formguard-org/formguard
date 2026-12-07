"""Every vector in open/spec/vectors.json (protocol v1 §2–3), the PHP SDK's extra cases
(open/server-sdk/php/tests/VectorsTest.php) and the widget's IDNA differential corpus."""
import json
import os
from pathlib import Path

import pytest

from formguard_verify import canonical_email, email_hash, field_hash, value_hash

OPEN = Path(__file__).resolve().parents[3]
VECTORS = json.loads(Path(os.environ.get("FORMGUARD_VECTORS", OPEN / "spec" / "vectors.json")).read_text("utf-8"))
CORPUS = OPEN / "widget" / "test" / "fixtures" / "idna_cases.json"


def test_has_28_email_vectors():
    assert len(VECTORS["emails"]) == 28


@pytest.mark.parametrize("v", VECTORS["emails"], ids=lambda v: repr(v["input"]))
def test_email_vector(v):
    c = canonical_email(v["input"])
    assert (c is not None) == v["hashable"]
    assert (c.domain if c else None) == v["domain"]
    assert (c.canonical if c else None) == v["canonical"]
    assert email_hash(v["input"]) == v["hash"]
    assert field_hash("email", v["input"]) == v["hash"]


@pytest.mark.parametrize("v", VECTORS["values"], ids=lambda v: repr(v["input"]))
def test_value_vector(v):
    assert value_hash(v["input"]) == v["hash"]
    assert field_hash("url", v["input"]) == v["hash"]


def test_unicode_whitespace():
    assert email_hash(" 　user@example.com \n") == email_hash("user@example.com")
    assert email_hash("\u001fa@x.com\u0085") == email_hash("a@x.com")
    assert email_hash("﻿a@x.com") != email_hash("a@x.com")


def test_lone_surrogate_not_hashable():
    assert email_hash("us\ud800er@example.com") is None


@pytest.mark.parametrize("e", ["a@my_host.com", "a@☃.com", "a@\U0001F600.com", "a@-abc.com", "a@abc-.com",
                               "a@ab--cd.com", "a@a..b.com", "a@xn--.com"])
def test_reference_rejects(e):
    assert canonical_email(e) is None


@pytest.mark.skipif(not CORPUS.is_file(), reason="corpus not found")
def test_idna_corpus():
    cases = json.loads(CORPUS.read_text("utf-8"))
    diffs = []
    for c in cases:
        g = canonical_email(c["input"])
        if (g.domain if g else None) != c["domain"] or (
                "canonical" in c and (g.canonical if g else None) != c["canonical"]):
            diffs.append(c["input"])
    assert len(cases) > 1000
    assert diffs == []
