"""FormGuard server-side verifier (protocol v1, open/spec/README.md).

Offline verdict-token verification (Ed25519), email canonicalisation/hash and local field
checks. See README.md.
"""
from .calling_codes import CALLING_CODES, match_calling_code, regions_for
from .checks import (CheckResult, ascii_digits, check_email, check_phone, check_url,
                     email_syntax_valid, is_private_ip, osa_distance)
from .hashing import CanonicalEmail, canonical_email, domain_to_ascii, email_hash, field_hash, value_hash
from .keystore import DEFAULT_API, KeyCache, KeyStore
from .lists import Lists, bundled_lists_dir
from .messages import (LANGUAGES, MESSAGES, PRIORITY, TRANSLATIONS, message_for, message_key,
                       order_reasons, pick_language)
from .policy import DEFAULTS as DEFAULT_RULES
from .policy import HARD, RULED, Policy
from .token import (FIELD_REASONS, MAX_TOKEN_LENGTH, TOKEN_REASONS, FieldVerdict, KeySet, Verifier,
                    VerifyResult, b64url_decode, b64url_encode)
from .verify import Decision, FieldOutcome, TokenInfo, check_fields, local_check, verify

__version__ = "0.1.0"

__all__ = [
    "CALLING_CODES", "match_calling_code", "regions_for",
    "CheckResult", "ascii_digits", "check_email", "check_phone", "check_url", "email_syntax_valid",
    "is_private_ip", "osa_distance",
    "CanonicalEmail", "canonical_email", "domain_to_ascii", "email_hash", "field_hash", "value_hash",
    "DEFAULT_API", "KeyCache", "KeyStore", "Lists", "bundled_lists_dir",
    "LANGUAGES", "MESSAGES", "PRIORITY", "TRANSLATIONS", "message_for", "message_key", "order_reasons",
    "pick_language", "DEFAULT_RULES", "HARD", "RULED", "Policy",
    "FIELD_REASONS", "MAX_TOKEN_LENGTH", "TOKEN_REASONS", "FieldVerdict", "KeySet", "Verifier",
    "VerifyResult", "b64url_decode", "b64url_encode",
    "Decision", "FieldOutcome", "TokenInfo", "check_fields", "local_check", "verify",
]
