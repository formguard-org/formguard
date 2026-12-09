"""Django integration: a form mixin that enforces FormGuard in ``clean()``.

Django is not a dependency of this package; this module only touches the form API
(``self.data``, ``add_prefix()``, ``add_error()``) and ``django.conf.settings`` lazily.

    from django import forms
    from formguard_verify.django import FormGuardMixin

    class ContactForm(FormGuardMixin, forms.Form):
        formguard_fields = {"email": "email", "phone": "phone"}
        email = forms.EmailField()
        phone = forms.CharField(required=False)

Settings (all optional except the site)::

    FORMGUARD = {
        "SITE": "example.com",         # your domain
        "SITE_KEY": None,              # only if you use one
        "FAIL_MODE": "open",           # or "closed"
        "RULES": {"block_parked": True},
        "API_BASE": "https://api.formguard.org",
    }
"""
from __future__ import annotations

from typing import Any, Dict, Optional

from .keystore import KeyCache, KeyStore
from .verify import Decision, verify

TOKEN_FIELD = "formguard_token"
_store: Optional[KeyStore] = None


class DjangoKeyCache:
    """KeyCache backed by Django's cache framework, so all workers share one keys.json."""

    key = "formguard:keys.json"

    def get(self) -> Optional[str]:
        from django.core.cache import cache

        return cache.get(self.key)

    def set(self, json_text: str, ttl_seconds: int) -> None:
        from django.core.cache import cache

        cache.set(self.key, json_text, ttl_seconds)


def _settings() -> Dict[str, Any]:
    try:
        from django.conf import settings

        return dict(getattr(settings, "FORMGUARD", {}) or {})
    except Exception:  # noqa: BLE001 — used outside a configured Django project (tests)
        return {}


def default_store() -> KeyStore:
    global _store
    if _store is None:
        cfg = _settings()
        cache: Optional[KeyCache]
        try:
            import django.core.cache  # noqa: F401

            cache = DjangoKeyCache()
        except ImportError:
            cache = None
        _store = KeyStore(cfg.get("API_BASE") or "https://api.formguard.org", cache=cache)
    return _store


def _active_language() -> str:
    """The request's active Django language (visitor messages in en, nl, de, fr, es)."""
    try:
        from django.utils import translation
        return translation.get_language() or "en"
    except Exception:  # Django missing or not configured
        return "en"


class FormGuardMixin:
    """Adds FormGuard checks to a Django ``Form``/``ModelForm``.

    ``formguard_fields`` maps form field names to ``email`` | ``phone`` | ``url``. The raw
    submitted values (``self.data``) are verified — first for §2.1 value syntax (every declared
    field, also without a token), then against the token, which binds what the browser checked.
    Blocking fields get a visitor message (in the active language) via ``add_error``; the full
    decision is kept on ``self.formguard_decision``."""

    formguard_fields: Dict[str, str] = {}
    formguard_site: Optional[str] = None
    formguard_site_key: Optional[str] = None
    formguard_options: Dict[str, Any] = {}
    formguard_decision: Optional[Decision] = None

    def clean(self) -> Any:  # type: ignore[override]
        cleaned = super().clean()  # type: ignore[misc]
        cfg = _settings()
        site = self.formguard_site or cfg.get("SITE") or ""
        site_key = self.formguard_site_key or cfg.get("SITE_KEY") or None
        data = self.data  # type: ignore[attr-defined]
        fields = []
        for name, ftype in self.formguard_fields.items():
            raw = data.get(self.add_prefix(name), "")  # type: ignore[attr-defined]
            fields.append({"name": name, "type": ftype, "value": "" if raw is None else str(raw)})
        options: Dict[str, Any] = {
            "site_key": site_key,
            "api_base": cfg.get("API_BASE"),
            "keys": default_store(),
            "fail_mode": cfg.get("FAIL_MODE", "open"),
            "rules": cfg.get("RULES"),
            "lang": _active_language(),
        }
        options.update(self.formguard_options)
        decision = verify(str(data.get(TOKEN_FIELD, "") or ""), fields, site, **options)
        self.formguard_decision = decision
        for f in decision.fields:
            if not f.accepted:
                self.add_error(f.name, f.message)  # type: ignore[attr-defined]
        if decision.message:
            self.add_error(None, decision.message)  # type: ignore[attr-defined]
        return cleaned
