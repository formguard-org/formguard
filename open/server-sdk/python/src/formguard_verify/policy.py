"""Site rules: which reasons block a submission.

Ported from open/server-sdk/php/src/Policy.php (HARD, RULED, DEFAULTS, blocking()). The same
rules apply to local results and to API verdicts carried in a token, so a site that does not
block free-mail providers is not overruled by an API verdict.

- hard: the value is unusable (syntax, unparseable, domain_not_found, ...) — always blocks
- ruled: blocks only when the matching rule is on (disposable, role_account, ...)
- other API reasons: block when the API status is ``invalid``, or ``risky`` with block_risky
"""
from __future__ import annotations

from typing import Dict, Iterable, List, Mapping, Optional

HARD: Dict[str, List[str]] = {
    "email": ["syntax", "domain_not_found", "no_mx", "null_mx"],
    "phone": ["unparseable", "invalid_for_region", "too_short", "too_long", "country_not_allowed"],
    "url": ["syntax", "unsupported_scheme", "domain_not_found", "private_address"],
}

RULED: Dict[str, str] = {
    "disposable": "block_disposable",
    "role_account": "block_role",
    "free_provider": "block_free",
    "typo_suspected": "block_typos",
    "voip": "block_voip",
    "premium_rate": "block_premium_rate",
    "parked_domain": "block_parked",
    "gibberish": "block_gibberish",
    "unreachable": "block_unreachable",
}

DEFAULTS: Dict[str, bool] = {
    "block_disposable": True,
    "block_role": False,
    "block_free": False,
    "block_typos": True,
    "block_voip": False,
    "block_premium_rate": True,
    "block_parked": False,
    "block_gibberish": False,
    "block_unreachable": False,
    "block_risky": False,
}


def _snake(name: str) -> str:
    return "".join("_" + c.lower() if c.isupper() else c for c in name)


class Policy:
    def __init__(self, rules: Optional[Mapping[str, object]] = None, **kw: object) -> None:
        """``rules``/keywords override DEFAULTS (snake_case, or the Node SDK's camelCase)."""
        self.rules = dict(DEFAULTS)
        for k, v in {**(rules or {}), **kw}.items():
            k = _snake(k)
            if k in DEFAULTS and v is not None:
                self.rules[k] = bool(v)

    def rule(self, name: str) -> bool:
        return bool(self.rules.get(name))

    def blocking(self, field_type: str, reasons: Iterable[str], api_status: Optional[str] = None,
                 details: Optional[Mapping[str, str]] = None) -> List[str]:
        """Reasons that block (empty = accept), given type, reason codes and optional API status."""
        if api_status == "unknown":
            return []  # §5: unknown never blocks
        reasons = list(reasons)
        details = details or {}
        hard = HARD.get(field_type, [])
        out: List[str] = []
        unclassified: List[str] = []
        for reason in reasons:
            if reason in hard:
                out.append(reason)
            elif reason in RULED:
                # Edit-distance typo guesses are suggestions only; only typo-map hits block.
                if reason == "typo_suspected" and details.get("typo_source", "map") != "map":
                    continue
                if self.rule(RULED[reason]):
                    out.append(reason)
            else:
                unclassified.append(reason)
        if api_status == "invalid" or (api_status == "risky" and self.rule("block_risky")):
            out += unclassified
            if not out and api_status == "invalid" and not reasons:
                out.append("invalid")
        return list(dict.fromkeys(out))
