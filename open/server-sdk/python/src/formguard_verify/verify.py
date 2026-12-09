"""High-level decision for one form submission from the verdict token (spec §6, token v2,
open/spec/README.md §6 and §7). The SDK's one check of its own is value syntax (§2.1, the vendored
``syntax.py``), first, for every non-empty field, in every fail_mode. Every other verdict comes
from the API via the token; site rules (Policy) and fail_mode decide what blocks.

Same API shape as the Node SDK (open/server-sdk/node/src/verify.ts) and the PHP SDK
(open/server-sdk/php/src/FormGuard.php).
"""
from __future__ import annotations

import threading
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, Iterable, List, Mapping, Optional, Union

from .hashing import email_hash
from .keystore import KeyStore
from .messages import message_for, order_reasons
from .policy import Policy
from . import syntax
from .site import normalize_site
from .token import BOUND, KeySet, SubmittedField, Verifier, VerifyResult, normalize_field

ALL_STATUSES = ("valid", "invalid", "risky", "unknown")  # the Policy decides, not the verifier
TOKEN_FIELD = "formguard_token"
TYPES = ("email", "phone", "url")


@dataclass
class FieldOutcome:
    name: str
    type: str
    accepted: bool = True
    """False when the field blocks the submission."""
    blocking: List[str] = field(default_factory=list)
    """Blocking reasons in message order. Empty when accepted."""
    status: str = "unknown"
    """valid | invalid | risky | unknown — the API status from the token (unknown without one);
    invalid when the value fails §2.1."""
    reasons: List[str] = field(default_factory=list)
    """The API's reason codes for this field, or the §2.1 reason (source ``local``)."""
    source: str = "none"
    """api (verdict from the token) | local (the value fails §2.1 syntax, checked here whatever
    the token says) | none (no usable verdict) | empty (nothing submitted)"""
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
    """One ``{"field": name, "reason": code}`` per blocking reason (field '' = the whole form)."""
    fields: List[FieldOutcome]
    token: TokenInfo
    result: Optional[VerifyResult] = None
    """Low-level token result (None without a token)."""
    message: Optional[str] = None
    """Form-level visitor message when the form is blocked without a field to show it on
    (fail_mode closed and no usable token)."""

    def field(self, name: str) -> Optional[FieldOutcome]:
        for f in self.fields:
            if f.name == name:
                return f
        return None

    @property
    def blocked(self) -> bool:
        return not self.accepted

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


def _verify_token(tok: str, flist: List[Any], site: str, store: KeyStore, site_key: Optional[str],
                  skew_seconds: int, clock: Optional[Callable[[], float]]) -> VerifyResult:
    vargs: Dict[str, Any] = {"site_key": site_key, "skew_seconds": skew_seconds, "clock": clock}
    result = Verifier(store.key_set(), site, **vargs).verify(tok, flist, ALL_STATUSES)
    if result.reason == "unknown_kid":
        fresh = store.refresh()
        if fresh is not None:
            result = Verifier(fresh, site, **vargs).verify(tok, flist, ALL_STATUSES)
    return result


def verify(token: Optional[str], fields: Iterable[SubmittedField], site: str, *, site_key: Optional[str] = None,
           keys: KeysArg = None, api_base: Optional[str] = None, fail_mode: str = "open",
           rules: Optional[Mapping[str, object]] = None, messages: Optional[Mapping[str, str]] = None,
           lang: Optional[str] = "en", skew_seconds: int = 60,
           clock: Optional[Callable[[], float]] = None) -> Decision:
    """Verify a submission against its verdict token.

    ``token``: the ``formguard_token`` form value ('' or None when absent); ``fields``: the
    protected fields as submitted (``{"name", "type", "value"}`` dicts or ``(name, type, value)``
    tuples, type email|phone|url); ``site``: your site's domain (``example.com``); ``site_key``:
    optional, only if you use one. ``keys``: a KeyStore (default: a shared store for ``api_base``
    that fetches ``/v1/keys.json``, caches 24 h and refetches once on an unknown kid), a KeySet,
    or a keys.json document. ``fail_mode``: ``open`` (default: a field without a verdict passes)
    or ``closed`` (it blocks with reason ``unverified``). Each non-empty field is first checked for
    §2.1 value syntax (with the fallback phone digit bounds unless the token binds an API answer
    for it), in every
    fail_mode: a failure blocks the field with that reason. Never raises for bad input or an
    unreachable API."""
    flist = [normalize_field(f) for f in fields]
    tok = token.strip() if isinstance(token, str) else ""
    has_site = bool(normalize_site(site))
    result: Optional[VerifyResult] = None
    if tok and has_site:
        result = _verify_token(tok, flist, site, _store_for(keys, api_base), site_key, skew_seconds, clock)
    return _decide(flist, result, bool(tok), fail_mode, rules, messages, lang)


def verify_form(form: Mapping[str, Any], site: str, *, fields: Optional[Mapping[str, str]] = None,
                token: Optional[str] = None, accept_language: Optional[str] = None, lang: Optional[str] = None,
                **options: Any) -> Decision:
    """One call per form submission: ``verify_form(request.POST, "example.com", fields={...})``.

    ``form``: the submitted form (``request.POST``, ``request.form``, a dict); the token is read
    from its ``formguard_token`` key. ``fields``: ``{field name: "email"|"phone"|"url"}`` — the
    fields that must carry a verdict. PASS IT: without it, only the fields named in the
    (authentic) token are verified, so a field the browser never sent (script blocked, direct
    POST, no token) is never examined, not even for §2.1 syntax. List your fields to make sure
    none can be left out and each is bound to your type (spec §6 ``type_mismatch``).
    ``accept_language``: the
    visitor's Accept-Language header, for the message language (or pass ``lang``). Other keyword
    arguments go to verify()."""
    if not normalize_site(site):
        raise ValueError("formguard: verify_form() needs your site's domain, e.g. 'example.com'")
    if token is None:
        raw = form.get(TOKEN_FIELD)
        token = raw if isinstance(raw, str) else ""
    if fields is None:
        fields = _token_fields(token, site, options)
    flist = []
    for name, ftype in fields.items():
        if ftype not in TYPES:
            continue
        v = form.get(name)
        flist.append({"name": name, "type": ftype, "value": v if isinstance(v, str) else ""})
    if lang is None:
        lang = (accept_language or "en").split(",")[0].split(";")[0].strip() or "en"
    return verify(token, flist, site, lang=lang, **options)


def _token_fields(token: str, site: str, options: Mapping[str, Any]) -> Dict[str, str]:
    """name -> type of the entries in an authentic, current token for this site."""
    tok = token.strip()
    if not tok:
        return {}
    store = _store_for(options.get("keys"), options.get("api_base"))
    r = _verify_token(tok, [], site, store, options.get("site_key"), options.get("skew_seconds", 60),
                      options.get("clock"))
    if not r.token_valid() or r.payload is None:
        return {}
    out: Dict[str, str] = {}
    for e in r.payload.get("f") or []:
        if isinstance(e, dict) and isinstance(e.get("n"), str) and e.get("t") in TYPES:
            out.setdefault(e["n"], e["t"])
    return out


def _decide(flist: List[Any], result: Optional[VerifyResult], present: bool, fail_mode: str,
            rules: Optional[Mapping[str, object]], messages: Optional[Mapping[str, str]],
            lang: Optional[str] = "en") -> Decision:
    policy = Policy(rules)
    outcomes = [_decide_field(n, t, v, result, policy, fail_mode, messages, lang) for n, t, v in flist]
    reasons = [{"field": o.name, "reason": b} for o in outcomes for b in o.blocking]
    token_valid = result is not None and result.token_valid()
    message = None
    if fail_mode == "closed" and not token_valid and not any(v.strip() for _, _, v in flist):
        # Nothing to show a message on, but the form has no usable token: block it as a whole.
        reasons.append({"field": "", "reason": "unverified"})
        message = message_for("email", "unverified", None, messages, lang)
    return Decision(
        accepted=not reasons,
        reasons=reasons,
        fields=outcomes,
        token=TokenInfo(present, token_valid, "absent" if result is None else result.reason),
        result=result,
        message=message,
    )


def _decide_field(name: str, ftype: str, raw: str, result: Optional[VerifyResult], policy: Policy,
                  fail_mode: str, messages: Optional[Mapping[str, str]], lang: Optional[str] = "en") -> FieldOutcome:
    o = FieldOutcome(name, ftype)
    value = raw.strip()
    if not value:
        o.source, o.status = "empty", "valid"
        return o  # required-ness is the form's job

    fv = result.field(name) if result is not None else None
    o.binding = fv.binding if fv is not None else None
    blocking: List[str] = []
    token_valid = result is not None and result.token_valid()
    # Spec §6 step 3, first: value syntax (§2.1) before any token step, in every fail_mode,
    # whatever the token says. Decided per field: only a value the API answered for (a valid
    # token with a bound entry for it) gets the plain check; every other field (no valid token, a
    # token that does not list it or does not bind its value) also gets the fallback digit bounds.
    answered = token_valid and fv is not None and fv.binding == BOUND
    bad = None
    if ftype in TYPES:
        bad = syntax.check(ftype, value) if answered else syntax.fallback(ftype, value)
    # An address that passes §2.1 but cannot be hashed (§2: IDNA fails) was never sent to the API:
    # no verdict (binding ``unhashable``), so fail_mode decides — never ``syntax``.
    unhashable = not bad and ftype == "email" and email_hash(value) is None
    if bad:
        o.source, o.status = "local", "invalid"
        blocking = [bad]
        o.reasons = [bad]
    elif not unhashable and token_valid and fv is not None and fv.binding == BOUND:
        o.source = "api"
        o.status = fv.status or "unknown"
        o.reasons = list(fv.reasons)
        blocking = policy.blocking(ftype, fv.reasons, fv.status)
    elif fail_mode == "closed":
        # No usable verdict for this field (also an unhashable address): the visitor can resubmit
        # once the browser script has checked it.
        blocking = ["unverified"]
        o.reasons = list(blocking)

    blocking = order_reasons(blocking, False)
    o.blocking = blocking
    o.accepted = not blocking
    if blocking:
        o.message = message_for(ftype, blocking[0], None, messages, lang)
    return o
