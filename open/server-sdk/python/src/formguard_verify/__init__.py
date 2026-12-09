"""FormGuard server SDK: offline verification of the verdict token (spec §6, token v2 per
open/spec/README.md). Its one check of its own is value syntax (§2.1, ``syntax_error``); every
other verdict comes from the API.

``verify_form(request.POST, "example.com", fields={"email": "email"})`` is the one call per form
submission (always pass ``fields``); see README.md.
"""
from .hashing import CanonicalEmail, canonical_email, domain_to_ascii, email_hash, field_hash, value_hash
from .keystore import DEFAULT_API, KeyCache, KeyStore
from .messages import (LANGUAGES, MESSAGES, PRIORITY, TRANSLATIONS, message_for, message_key,
                       order_reasons, pick_language)
from .policy import DEFAULTS as DEFAULT_RULES
from .policy import RULED, Policy
from .site import normalize_site, site_domain
from .syntax import check as syntax_error
from .syntax import fallback as fallback_error
from .token import (FIELD_REASONS, MAX_TOKEN_LENGTH, TOKEN_REASONS, FieldVerdict, KeySet, Verifier,
                    VerifyResult, b64url_decode, b64url_encode)
from .verify import TOKEN_FIELD, Decision, FieldOutcome, TokenInfo, verify, verify_form

__version__ = "0.1.1"

__all__ = [
    "CanonicalEmail", "canonical_email", "domain_to_ascii", "email_hash", "field_hash", "value_hash",
    "DEFAULT_API", "KeyCache", "KeyStore",
    "LANGUAGES", "MESSAGES", "PRIORITY", "TRANSLATIONS", "message_for", "message_key", "order_reasons",
    "pick_language", "DEFAULT_RULES", "RULED", "Policy", "normalize_site", "site_domain",
    "syntax_error", "fallback_error",
    "FIELD_REASONS", "MAX_TOKEN_LENGTH", "TOKEN_REASONS", "FieldVerdict", "KeySet", "Verifier",
    "VerifyResult", "b64url_decode", "b64url_encode",
    "TOKEN_FIELD", "Decision", "FieldOutcome", "TokenInfo", "verify", "verify_form",
]
