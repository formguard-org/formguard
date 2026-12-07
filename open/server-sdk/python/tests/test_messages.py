"""Visitor messages come from open/spec/messages.json: the generated module must be current and
behave like every other client (same keys, priority, overrides, languages)."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from formguard_verify import MESSAGES, TRANSLATIONS, check_fields, message_for, message_key, order_reasons

SPEC_DIR = Path(__file__).resolve().parents[3] / "spec"
in_repo = pytest.mark.skipif(not (SPEC_DIR / "messages.json").exists(), reason="outside the monorepo")


@in_repo
@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_generated_files_are_up_to_date():
    r = subprocess.run(["node", str(SPEC_DIR / "gen_messages.mjs"), "--check"], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr


@in_repo
def test_texts_and_reason_map_match_the_spec():
    spec = json.loads((SPEC_DIR / "messages.json").read_text(encoding="utf-8"))
    for key, m in spec["messages"].items():
        for lang in spec["languages"]:
            assert TRANSLATIONS[lang][key] == m[lang], (lang, key)
    for ftype, mapping in spec["reasons"].items():
        if ftype.startswith("$") or ftype == "any":
            continue
        for reason, key in mapping.items():
            if not reason.startswith("$"):
                assert message_key(ftype, reason) == key, (ftype, reason)


def test_priority():
    assert order_reasons(["disposable", "no_mx", "typo_suspected"], True) == ["typo_suspected", "no_mx", "disposable"]
    assert order_reasons(["typo_suspected", "disposable"], False) == ["disposable", "typo_suspected"]
    assert order_reasons(["zz", "role_account", "yy", "blocklisted"], True) == ["blocklisted", "role_account", "zz", "yy"]


def test_message_for():
    assert message_for("email", "typo_suspected", "a@gmail.com") == "Did you mean a@gmail.com?"
    assert message_for("email", "typo_suspected") == MESSAGES["email_gibberish"]
    assert message_for("email", "new_code") == MESSAGES["generic"]
    assert message_for("phone", "unverified") == MESSAGES["retry"]
    assert message_for("phone", "voip", None, {"phone_voip": "Old key"}) == "Old key"
    assert message_for("phone", "voip", None, {"phone_voip": "Old", "phone_type": "New"}) == "New"
    assert message_for("email", "typo_suspected", "a@gmail.com", {}, "nl-BE") == "Bedoelde je a@gmail.com?"
    assert message_for("email", "no_mx", None, {}, "it") == MESSAGES["email_domain"]


def test_lang_option():
    d = check_fields([{"name": "email", "type": "email", "value": "x@mailinator.com"}], lang="de")
    assert d.field("email").message == TRANSLATIONS["de"]["email_disposable"]
