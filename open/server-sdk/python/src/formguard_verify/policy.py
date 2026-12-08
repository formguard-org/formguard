"""Site rules: which of the API's reasons block a submission — the one blocking table of
open/spec/README.md §5. The SDK keeps no list of "hard" reasons of its
own; the decision is driven by the API's status, exactly as the browser script does it
(open/widget/src/verdict.ts blockingReasons()/riskyRule(), defaults from
open/widget/src/config.ts defaults()):

- ``invalid`` always blocks, for all its reasons except the informational ``free_provider`` and ``typo_confirmed``
  (no reason given: ``invalid``);
- ``risky`` blocks for the reasons whose site rule is on; a risky reason not in the table
  (added later) blocks only with ``block_risky``; ``free_provider`` and ``typo_confirmed`` never block;
- ``valid`` and ``unknown`` never block.

Unknown rule names (also the v1 ``block_role`` / ``block_gibberish``, removed with their
reasons) are accepted and ignored.
"""
from __future__ import annotations

from typing import Dict, Iterable, List, Mapping, Optional

# Risky reasons and their rules per field type (spec §5 table).
RULED: Dict[str, Dict[str, str]] = {
    "email": {"typo_suspected": "block_typos", "parked_domain": "block_parked"},
    "phone": {"premium_rate": "block_premium_rate", "voip": "block_voip"},
    "url": {"unreachable": "block_unreachable", "parked_domain": "block_parked"},
}

# Spec §5 defaults (the same as the widget's).
DEFAULTS: Dict[str, bool] = {
    "block_typos": True,
    "block_premium_rate": True,
    "block_parked": False,
    "block_voip": False,
    "block_unreachable": False,
    "block_risky": False,
}

_ALIASES = {"block_typo": "block_typos"}  # the widget's name (blockTypo)
INFORMATIONAL = ("free_provider", "typo_confirmed")


def _snake(name: str) -> str:
    return "".join("_" + c.lower() if c.isupper() else c for c in name)


class Policy:
    def __init__(self, rules: Optional[Mapping[str, object]] = None, **kw: object) -> None:
        """``rules``/keywords override DEFAULTS (snake_case, or the Node SDK's camelCase)."""
        self.rules = dict(DEFAULTS)
        for k, v in {**(rules or {}), **kw}.items():
            k = _snake(k)
            k = _ALIASES.get(k, k)
            if k in DEFAULTS and v is not None:
                self.rules[k] = bool(v)

    def rule(self, name: str) -> bool:
        return bool(self.rules.get(name))

    def blocking(self, field_type: str, reasons: Iterable[str], api_status: Optional[str] = None) -> List[str]:
        """Reasons that block (empty = accept), from the API's status and reasons for a field."""
        reasons = list(reasons)
        if api_status == "invalid":
            out = [r for r in reasons if r not in INFORMATIONAL]
            return list(dict.fromkeys(out)) if out else ["invalid"]
        if api_status == "risky":
            table = RULED.get(field_type, {})
            out = [r for r in reasons if r not in INFORMATIONAL
                   and self.rule(table[r] if r in table else "block_risky")]
            return list(dict.fromkeys(out))
        return []  # valid, unknown (§5: never blocks)
