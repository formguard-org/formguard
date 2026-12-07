"""High-level server-side decision for one form submission: local checks + verdict token
(protocol v1 §6) + site rules (Policy) + fail_mode.

Per-field logic ported from open/wordpress/formguard/includes/Engine.php check_field() and
verify() (without the WordPress-only allow/block lists and monitor mode); same API shape as the
Node SDK (open/server-sdk/node/src/verify.ts).
"""
from __future__ import annotations

import threading
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, Iterable, List, Mapping, Optional, Union

from .checks import CheckResult, check_email, check_phone, check_url
from .keystore import KeyStore
from .lists import Lists
from .messages import message_for, order_reasons
from .policy import Policy
from .token import BOUND, UNHASHABLE, KeySet, SubmittedField, Verifier, VerifyResult, normalize_field

ALL_STATUSES = ("valid", "invalid", "risky", "unknown")  # the Policy decides, not the verifier


@dataclass
class FieldOutcome:
    name: str
    type: str
    accepted: bool = True
    """False when the field blocks the submission."""
    blocking: List[str] = field(default_factory=list)
    """Blocking reasons, most helpful first (typo first). Empty when accepted."""
    status: str = "valid"
    """valid | invalid | risky | unknown — the API status when bound, else the local one."""
    reasons: List[str] = field(default_factory=list)
    """All reasons (local + API)."""
    suggestion: Optional[str] = None
    """Corrected full value for typo_suspected (e.g. john@gmail.com)."""
    source: str = "empty"
    """local | api | empty"""
    binding: Optional[str] = None
    """Token binding for this field; None when there was no usable token."""
    message: Optional[str] = None
    """Visitor message for blocking[0]; None when accepted."""


@dataclass
class TokenInfo:
    present: bool
    valid: bool
    reason: str
    """'absent', 'ok', or a token/field reason from VerifyResult."""


@dataclass
class Decision:
    accepted: bool
    reasons: List[Dict[str, str]]
    """One ``{"field": name, "reason": code}`` per blocking reason."""
    fields: List[FieldOutcome]
    token: TokenInfo
    result: Optional[VerifyResult] = None
    """Low-level token result (None without a token)."""

    def field(self, name: str) -> Optional[FieldOutcome]:
        for f in self.fields:
            if f.name == name:
                return f
        return None

    @property
    def errors(self) -> Dict[str, str]:
        """Field name -> visitor message, for the blocking fields."""
        return {f.name: f.message or "" for f in self.fields if not f.accepted}


KeysArg = Union[KeyStore, KeySet, str, Mapping[str, Any], None]

_stores: Dict[str, KeyStore] = {}
_stores_lock = threading.Lock()


def _store_for(keys: KeysArg, api_base: Optional[str]) -> KeyStore:
    if isinstance(keys, KeyStore):
        return keys
    if keys is not None:
        return KeyStore.fixed(keys)
    base = api_base or ""
    with _stores_lock:
        s = _stores.get(base)
        if s is None:
            s = KeyStore(api_base) if api_base else KeyStore()
            _stores[base] = s
        return s


def local_check(field_type: str, value: str, *, lists: Optional[Lists] = None,
                allowed_countries: Optional[Iterable[str]] = None) -> CheckResult:
    """Run the local check for a field type."""
    if field_type == "email":
        return check_email(value, lists)
    if field_type == "phone":
        return check_phone(value, allowed_countries)
    if field_type == "url":
        return check_url(value)
    return CheckResult(field_type)


def verify(token: Optional[str], fields: Iterable[SubmittedField], site_key: str, *,
           keys: KeysArg = None, api_base: Optional[str] = None, fail_mode: str = "open",
           rules: Optional[Mapping[str, object]] = None, allowed_countries: Optional[Iterable[str]] = None,
           lists: Optional[Lists] = None, messages: Optional[Mapping[str, str]] = None,
           lang: Optional[str] = "en", skew_seconds: int = 60,
           clock: Optional[Callable[[], float]] = None) -> Decision:
    """Verify a submission.

    ``token``: the ``formguard_token`` form value ('' or None when absent); ``fields``: the
    protected fields as submitted (``{"name", "type", "value"}`` dicts or ``(name, type, value)``
    tuples); ``site_key``: your public site key. ``keys``: a KeyStore (default: a shared store
    for ``api_base`` that fetches ``/v1/keys.json``, caches 24 h and refetches once on an
    unknown kid), a KeySet, or a keys.json document. ``fail_mode``: ``open`` (default: no usable
    token -> local checks decide) or ``closed`` (block with reason ``unverified``).
    Never raises for bad input or an unreachable API."""
    flist = [normalize_field(f) for f in fields]
    tok = token.strip() if isinstance(token, str) else ""
    result: Optional[VerifyResult] = None
    if tok and site_key and flist:
        store = _store_for(keys, api_base)
        result = Verifier(store.key_set(), site_key, skew_seconds, clock).verify(tok, flist, ALL_STATUSES)
        if result.reason == "unknown_kid":
            fresh = store.refresh()
            if fresh is not None:
                result = Verifier(fresh, site_key, skew_seconds, clock).verify(tok, flist, ALL_STATUSES)
    return _decide(flist, result, bool(tok), fail_mode if site_key else "open", rules,
                   allowed_countries, lists, messages, lang)


def check_fields(fields: Iterable[SubmittedField], *, rules: Optional[Mapping[str, object]] = None,
                 allowed_countries: Optional[Iterable[str]] = None, lists: Optional[Lists] = None,
                 messages: Optional[Mapping[str, str]] = None, lang: Optional[str] = "en") -> Decision:
    """Local checks only (no token, no API): what ``verify`` does with fail_mode ``open`` and
    no token."""
    return _decide([normalize_field(f) for f in fields], None, False, "open", rules,
                   allowed_countries, lists, messages, lang)


def _decide(flist: List[Any], result: Optional[VerifyResult], present: bool, fail_mode: str,
            rules: Optional[Mapping[str, object]], allowed_countries: Optional[Iterable[str]],
            lists: Optional[Lists], messages: Optional[Mapping[str, str]],
            lang: Optional[str] = "en") -> Decision:
    policy = Policy(rules)
    countries = list(allowed_countries or [])
    outcomes = [_decide_field(n, t, v, result, policy, fail_mode, countries, lists, messages, lang)
                for n, t, v in flist]
    reasons = [{"field": o.name, "reason": b} for o in outcomes for b in o.blocking]
    return Decision(
        accepted=all(o.accepted for o in outcomes),
        reasons=reasons,
        fields=outcomes,
        token=TokenInfo(present, result is not None and result.token_valid(),
                        "absent" if result is None else result.reason),
        result=result,
    )


def _decide_field(name: str, ftype: str, raw: str, result: Optional[VerifyResult], policy: Policy,
                  fail_mode: str, countries: List[str], lists: Optional[Lists],
                  messages: Optional[Mapping[str, str]], lang: Optional[str] = "en") -> FieldOutcome:
    o = FieldOutcome(name, ftype)
    value = raw.strip()
    if not value:
        return o  # required-ness is the form's job

    local = local_check(ftype, value, lists=lists, allowed_countries=countries)
    o.source, o.status, o.reasons = "local", local.status, list(local.reasons)
    blocking = policy.blocking(ftype, local.reasons, None, local.details)
    suggestion = local.suggestion

    fv = result.field(name) if result is not None else None
    o.binding = fv.binding if fv is not None else None
    if result is not None and result.token_valid() and fv is not None and fv.binding == BOUND:
        o.source = "api"
        o.status = fv.status or "unknown"
        o.reasons = list(dict.fromkeys(o.reasons + fv.reasons))
        blocking = list(dict.fromkeys(blocking + policy.blocking(ftype, fv.reasons, fv.status)))
    elif fail_mode == "closed" and not blocking and not (fv is not None and fv.binding == UNHASHABLE):
        # Fail closed: no usable verdict for this field. The visitor can resubmit once the
        # browser script has checked the field.
        blocking = ["unverified"]
        o.reasons.append("unverified")
        o.status = "unknown"

    # Message order shared by every client (open/spec/messages.json): a typo with a suggestion
    # first, because its message carries the fix.
    blocking = order_reasons(blocking, bool(suggestion))
    if suggestion and ftype == "email":
        at = value.rfind("@")
        suggestion = value[:max(at, 0)] + "@" + suggestion
    o.suggestion = suggestion
    o.blocking = blocking
    o.accepted = not blocking
    if blocking:
        o.message = message_for(ftype, blocking[0],
                                suggestion if blocking[0] == "typo_suspected" else None, messages, lang)
    return o
