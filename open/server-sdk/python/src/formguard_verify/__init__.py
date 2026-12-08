"""FormGuard server SDK: offline verification of the verdict token (spec §6, token v2 per
open/spec/README.md). The SDK does no checking of its own; every verdict comes from the API.

``verify_form(request.POST, "example.com")`` is the one call per form submission; see README.md.
"""
from .hashing import CanonicalEmail, canonical_email, domain_to_ascii, email_hash, field_hash, value_hash
from .keystore import DEFAULT_API, KeyCache, KeyStore
from .messages import (LANGUAGES, MESSAGES, PRIORITY, TRANSLATIONS, message_for, message_key,
                       order_reasons, pick_language)
from .policy import DEFAULTS as DEFAULT_RULES
from .policy import RULED, Policy
from .site import normalize_site, site_domain
from .token import (FIELD_REASONS, MAX_TOKEN_LENGTH, TOKEN_REASONS, FieldVerdict, KeySet, Verifier,
                    VerifyResult, b64url_decode, b64url_encode)
from .verify import TOKEN_FIELD, Decision, FieldOutcome, TokenInfo, verify, verify_form

__version__ = "0.1.0"

__all__ = [
    "CanonicalEmail", "canonical_email", "domain_to_ascii", "email_hash", "field_hash", "value_hash",
    "DEFAULT_API", "KeyCache", "KeyStore",
    "LANGUAGES", "MESSAGES", "PRIORITY", "TRANSLATIONS", "message_for", "message_key", "order_reasons",
    "pick_language", "DEFAULT_RULES", "RULED", "Policy", "normalize_site", "site_domain",
    "FIELD_REASONS", "MAX_TOKEN_LENGTH", "TOKEN_REASONS", "FieldVerdict", "KeySet", "Verifier",
    "VerifyResult", "b64url_decode", "b64url_encode",
    "TOKEN_FIELD", "Decision", "FieldOutcome", "TokenInfo", "verify", "verify_form",
]
