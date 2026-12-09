"""Value syntax (open/spec/README.md §2.1): every vector in open/spec/syntax-vectors.json (read from
open/spec, not a copy), ``syntax`` and ``fallback``, through the exported ``syntax_error`` and
``fallback_error``; and the vendored ``formguard_verify/syntax.py`` is the spec's ``syntax.py``.
The one-call helper's use of it is in test_verify.py."""
import json
from pathlib import Path

import pytest

import formguard_verify
from formguard_verify import fallback_error, syntax_error

OPEN = Path(__file__).resolve().parents[3]
SV = json.loads((OPEN / "spec" / "syntax-vectors.json").read_text("utf-8"))
HEADER_END = "# END VENDOR HEADER\n"


def test_vendored_module_is_the_spec_reference():
    vendored = (Path(formguard_verify.__file__).parent / "syntax.py").read_text("utf-8")
    assert HEADER_END in vendored
    assert vendored.split(HEADER_END, 1)[1] == (OPEN / "spec" / "syntax.py").read_text("utf-8"), \
        "copy open/spec/syntax.py below the header of src/formguard_verify/syntax.py"


def test_vectors_file():
    assert len(SV["vectors"]) > 100
    assert SV["max_length"] == {"email": 254, "phone": 64, "url": 2048}


@pytest.mark.parametrize("v", SV["vectors"], ids=lambda v: f'{v["type"]}:{v["input"]!r}'[:80])
def test_syntax_vector(v):
    assert syntax_error(v["type"], v["input"]) == v["syntax"], v.get("note")
    assert fallback_error(v["type"], v["input"]) == v["fallback"], v.get("note")


def test_extension_words():
    for w in SV["phone_extension_words"]:
        assert syntax_error("phone", f"+31 20 123 4567 {w} 12") is None, w
        assert syntax_error("phone", f"+31 20 123 4567 {w.upper()} 12") is None, w


def test_trim_and_unknown_type():
    assert syntax_error("email", " 　jan@example.com\u0085 ") is None
    assert syntax_error("email", "﻿jan@example.com") == "syntax"
    with pytest.raises(KeyError):
        syntax_error("text", "x")
