"""Offline verification of FormGuard verdict tokens (protocol v1 §6).

    token = base64url(payload_json) "." base64url(ed25519_signature(payload_json))

Ported from open/server-sdk/php/src/Token/Verifier.php (decode(), verify(), bindField()),
KeySet.php, FieldVerdict.php, VerifyResult.php and Base64Url.php. Same reasons, same order.
"""
from __future__ import annotations

import base64
import binascii
import hmac
import json
import re
import time
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple, Union

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

from .hashing import email_hash, value_hash

MAX_TOKEN_LENGTH = 16384

TOKEN_REASONS = ("malformed", "unknown_kid", "bad_signature", "bad_version", "not_yet_valid",
                 "expired", "site_key_mismatch")
"""Token-level reasons: the token is unusable, the caller falls back to its fail_mode."""
FIELD_REASONS = ("field_missing", "hash_mismatch", "status_rejected")
"""Field-level reasons: token authentic, but a field is not covered or not accepted."""

BOUND = "bound"                  # entry found, hash matches
MISSING = "missing"              # no entry with this name
HASH_MISMATCH = "hash_mismatch"  # entry found, value changed after the check
UNHASHABLE = "unhashable"        # email cannot be hashed: binding skipped, local checks decide
EMPTY = "empty"                  # nothing submitted: nothing to bind

_B64URL = re.compile(r"[A-Za-z0-9_-]+")


def b64url_decode(s: str) -> Optional[bytes]:
    """Strict decode of unpadded base64url; None on any invalid character."""
    if not isinstance(s, str) or not s or not _B64URL.fullmatch(s) or len(s) % 4 == 1:
        return None
    try:
        return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
    except (binascii.Error, ValueError):
        return None


def b64url_encode(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode("ascii")


class KeySet:
    """Public Ed25519 keys by kid, as published at {api}/v1/keys.json."""

    def __init__(self, keys: Optional[Mapping[str, str]] = None) -> None:
        self._keys: Dict[str, Tuple[bytes, Ed25519PublicKey]] = {}
        for kid, b64 in (keys or {}).items():
            self.add(str(kid), str(b64))

    @classmethod
    def from_json(cls, doc: Union[str, bytes, Mapping[str, Any]]) -> "KeySet":
        """Parse the key document (protocol v1 §6):
        ``{"v": 1, "alg": "Ed25519", "keys": {"<kid>": "<base64url raw 32-byte key>"}}``.
        Anything else (other version/algorithm, invalid keys) yields an empty or partial set."""
        out = cls()
        try:
            data = json.loads(doc) if isinstance(doc, (str, bytes)) else doc
        except ValueError:
            return out
        if (not isinstance(data, Mapping) or not _is_int(data.get("v"), 1)
                or data.get("alg") != "Ed25519" or not isinstance(data.get("keys"), Mapping)):
            return out
        for kid, b64 in data["keys"].items():
            if isinstance(b64, str):
                out.add(str(kid), b64)
        return out

    def add(self, kid: str, b64url: str) -> bool:
        """False when the key is not a valid base64url 32-byte key."""
        raw = b64url_decode(b64url)
        if not kid or raw is None or len(raw) != 32:
            return False
        try:
            key = Ed25519PublicKey.from_public_bytes(raw)
        except ValueError:
            return False
        self._keys[kid] = (raw, key)
        return True

    def get(self, kid: str) -> Optional[bytes]:
        """Raw 32-byte public key, or None."""
        k = self._keys.get(kid)
        return None if k is None else k[0]

    def _key(self, kid: str) -> Optional[Ed25519PublicKey]:
        k = self._keys.get(kid)
        return None if k is None else k[1]

    def is_empty(self) -> bool:
        return not self._keys

    def to_dict(self) -> Dict[str, str]:
        """kid => base64url (for caching)."""
        return {kid: b64url_encode(raw) for kid, (raw, _) in self._keys.items()}

    def to_document(self) -> Dict[str, Any]:
        return {"v": 1, "alg": "Ed25519", "keys": self.to_dict()}


@dataclass
class FieldVerdict:
    """Outcome of binding one submitted field to the token."""

    name: str
    type: str
    binding: str
    """bound | missing | hash_mismatch | unhashable | empty"""
    status: Optional[str] = None
    """API status from the token (valid|invalid|risky|unknown) when bound."""
    reasons: List[str] = field(default_factory=list)
    """API reason codes from the token when bound."""
    status_accepted: bool = True

    def is_problem(self) -> bool:
        """True when this field blocks acceptance of the token."""
        if self.binding in (MISSING, HASH_MISMATCH):
            return True
        return self.binding == BOUND and not self.status_accepted


@dataclass
class VerifyResult:
    accepted: bool
    reason: str
    """'ok', or one of TOKEN_REASONS / FIELD_REASONS."""
    payload: Optional[Dict[str, Any]] = None
    """Decoded payload once the signature was valid."""
    fields: Dict[str, FieldVerdict] = field(default_factory=dict)

    def token_valid(self) -> bool:
        """The token itself is authentic, current and for this site (fields may still fail)."""
        return self.payload is not None and self.reason not in TOKEN_REASONS

    def field(self, name: str) -> Optional[FieldVerdict]:
        return self.fields.get(name)


SubmittedField = Union[Mapping[str, Any], Sequence[Any]]
"""``{"name": ..., "type": "email"|"phone"|"url", "value": ...}`` or ``(name, type, value)``."""


def normalize_field(f: SubmittedField) -> Tuple[str, str, str]:
    if isinstance(f, Mapping):
        name, ftype, value = f.get("name"), f.get("type"), f.get("value")
    else:
        name, ftype, value = f[0], f[1], f[2]
    return str(name), str(ftype), "" if value is None else str(value)


def _is_int(x: Any, expect: Optional[int] = None) -> bool:
    ok = type(x) is int  # noqa: E721 — bool and float are not accepted (PHP is_int semantics)
    return ok and (expect is None or x == expect)


def _no_constants(name: str) -> Any:
    raise ValueError(name)


def _safe_equal(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8", "surrogatepass"), b.encode("utf-8", "surrogatepass"))


class Verifier:
    def __init__(self, keys: KeySet, site_key: str, skew_seconds: int = 60,
                 clock: Optional[Callable[[], float]] = None) -> None:
        self._keys = keys
        self._site_key = site_key
        self._skew = skew_seconds
        self._clock = clock or time.time

    def decode(self, token: str) -> VerifyResult:
        """Check signature, version, time window and site key. Does not look at fields."""
        if not isinstance(token, str) or len(token) > MAX_TOKEN_LENGTH or token.count(".") != 1:
            return VerifyResult(False, "malformed")
        p64, s64 = token.split(".")
        body = b64url_decode(p64)
        sig = b64url_decode(s64)
        if body is None or sig is None or len(sig) != 64:
            return VerifyResult(False, "malformed")
        try:
            payload = json.loads(body.decode("utf-8"), parse_constant=_no_constants)
        except ValueError:
            return VerifyResult(False, "malformed")
        if not isinstance(payload, dict) or not isinstance(payload.get("kid"), str):
            return VerifyResult(False, "malformed")
        key = self._keys._key(payload["kid"])
        if key is None:
            return VerifyResult(False, "unknown_kid")
        try:
            key.verify(sig, body)
        except InvalidSignature:
            return VerifyResult(False, "bad_signature")
        # From here on the payload is authentic.
        if not _is_int(payload.get("v"), 1):
            return VerifyResult(False, "bad_version", payload)
        iat, exp = payload.get("iat"), payload.get("exp")
        if not _is_int(iat) or not _is_int(exp):
            return VerifyResult(False, "malformed", payload)
        now = int(self._clock())
        if iat > now + self._skew:
            return VerifyResult(False, "not_yet_valid", payload)
        if now >= exp + self._skew:
            return VerifyResult(False, "expired", payload)
        sk = payload.get("sk")
        if not isinstance(sk, str) or not _safe_equal(self._site_key, sk):
            return VerifyResult(False, "site_key_mismatch", payload)
        if not isinstance(payload.get("f"), list):
            return VerifyResult(False, "malformed", payload)
        return VerifyResult(True, "ok", payload)

    def verify(self, token: str, fields: Iterable[SubmittedField],
               accept_statuses: Iterable[str] = ("valid", "unknown")) -> VerifyResult:
        """Full §6 verification.

        ``fields``: the protected fields of the submission (type email|phone|url, value as
        submitted). ``accept_statuses``: API statuses the site accepts (``unknown`` never blocks
        per §5, so it is always accepted)."""
        base = self.decode(token)
        if not base.accepted or base.payload is None:
            return base
        accept = set(accept_statuses) | {"unknown"}
        entries = base.payload["f"]
        verdicts: Dict[str, FieldVerdict] = {}
        reason = "ok"
        for f in fields:
            name, ftype, value = normalize_field(f)
            fv = _bind_field(entries, name, ftype, value, accept)
            verdicts[name] = fv
            if reason == "ok" and fv.is_problem():
                reason = ("status_rejected" if fv.binding == BOUND
                          else "field_missing" if fv.binding == MISSING else "hash_mismatch")
        return VerifyResult(reason == "ok", reason, base.payload, verdicts)


def _bind_field(entries: List[Any], name: str, ftype: str, value: str, accept: set) -> FieldVerdict:
    if value.strip() == "":
        return FieldVerdict(name, ftype, EMPTY)
    h = email_hash(value) if ftype == "email" else value_hash(value)
    if h is None:
        # Email not hashable: a syntax error (local checks reject it) — binding skipped.
        return FieldVerdict(name, ftype, UNHASHABLE)
    same_name = False
    for e in entries:
        if not isinstance(e, dict) or e.get("n") != name:
            continue
        same_name = True
        eh = e.get("h")
        if not isinstance(eh, str) or not _safe_equal(eh.lower(), h):
            continue
        status = e.get("s") if isinstance(e.get("s"), str) else "unknown"
        r = e.get("r")
        reasons = [x for x in r if isinstance(x, str)] if isinstance(r, list) else []
        return FieldVerdict(name, ftype, BOUND, status, reasons, status in accept)
    return FieldVerdict(name, ftype, HASH_MISMATCH if same_name else MISSING)
