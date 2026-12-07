"""Visitor messages per (type, reason) in en, nl, de, fr, es.

GENERATED — edit open/spec/messages.json, then run `node open/spec/gen_messages.mjs`.
The same texts, keys and priority as the widget and the WordPress plugin.
"""
from __future__ import annotations

from typing import Dict, Iterable, List, Mapping, Optional

#: Visitor messages by language, then by message key.
TRANSLATIONS: Dict[str, Dict[str, str]] = {
    "en": {
        "email_typo": "Did you mean {suggestion}?",
        "email_syntax": "Please enter an email address like name@example.com.",
        "email_disposable": "This looks like a temporary inbox. Please use an address you’ll keep, so our reply reaches you.",
        "email_role": "Please use your own email address, not a shared one like info@.",
        "email_free": "This form needs a work email address. Please use the one from your company.",
        "email_gibberish": "Please double-check this email address.",
        "email_domain": "This address can’t receive email. Please check the part after the @.",
        "email_blocked": "Sorry, this form doesn’t accept addresses from this email provider. Please use another address.",
        "phone_invalid": "Please check this phone number. From abroad? Start with your country code, e.g. +44.",
        "phone_country": "Sorry, this form doesn’t accept phone numbers from this country.",
        "phone_type": "Please enter a mobile or landline number.",
        "url_invalid": "Please enter a web address like example.com.",
        "url_unreachable": "This website could not be reached. Please check the address.",
        "url_parked": "This website doesn’t seem to be in use. Please check the address.",
        "url_private": "Please enter a public web address.",
        "name_invalid": "Please enter your full name.",
        "name_url": "Please leave links out of the name field.",
        "retry": "We couldn’t check this field yet. Please wait a moment and submit again.",
        "generic": "Please check this field.",
    },
    "nl": {
        "email_typo": "Bedoelde je {suggestion}?",
        "email_syntax": "Vul een e-mailadres in zoals naam@voorbeeld.nl.",
        "email_disposable": "Dit lijkt een tijdelijk e-mailadres. Gebruik een adres dat je houdt, zodat ons antwoord aankomt.",
        "email_role": "Gebruik je eigen e-mailadres, geen gedeeld adres zoals info@.",
        "email_free": "Dit formulier vraagt om een zakelijk e-mailadres. Gebruik dat van je bedrijf.",
        "email_gibberish": "Controleer dit e-mailadres nog even.",
        "email_domain": "Op dit adres kan geen e-mail aankomen. Controleer het deel na de @.",
        "email_blocked": "Sorry, dit formulier accepteert geen adressen van deze e-mailprovider. Gebruik een ander adres.",
        "phone_invalid": "Controleer dit telefoonnummer. Uit het buitenland? Begin met je landcode, bijv. +32.",
        "phone_country": "Sorry, dit formulier accepteert geen telefoonnummers uit dit land.",
        "phone_type": "Vul een mobiel of vast nummer in.",
        "url_invalid": "Vul een webadres in zoals voorbeeld.nl.",
        "url_unreachable": "Deze website is niet bereikbaar. Controleer het adres.",
        "url_parked": "Deze website lijkt niet in gebruik. Controleer het adres.",
        "url_private": "Vul een openbaar webadres in.",
        "name_invalid": "Vul je volledige naam in.",
        "name_url": "Laat links weg uit het naamveld.",
        "retry": "We konden dit veld nog niet controleren. Wacht even en verstuur het formulier opnieuw.",
        "generic": "Controleer dit veld.",
    },
    "de": {
        "email_typo": "Meintest du {suggestion}?",
        "email_syntax": "Bitte gib eine E-Mail-Adresse wie name@beispiel.de ein.",
        "email_disposable": "Das sieht nach einem Wegwerf-Postfach aus. Bitte verwende eine Adresse, die du behältst, damit unsere Antwort ankommt.",
        "email_role": "Bitte verwende deine eigene E-Mail-Adresse, keine gemeinsame wie info@.",
        "email_free": "Dieses Formular braucht eine geschäftliche E-Mail-Adresse. Bitte verwende die deiner Firma.",
        "email_gibberish": "Bitte überprüfe diese E-Mail-Adresse noch einmal.",
        "email_domain": "Diese Adresse kann keine E-Mails empfangen. Bitte überprüfe den Teil nach dem @.",
        "email_blocked": "Dieses Formular akzeptiert leider keine Adressen dieses E-Mail-Anbieters. Bitte verwende eine andere Adresse.",
        "phone_invalid": "Bitte überprüfe diese Telefonnummer. Aus dem Ausland? Beginne mit deiner Ländervorwahl, z. B. +43.",
        "phone_country": "Dieses Formular akzeptiert leider keine Telefonnummern aus diesem Land.",
        "phone_type": "Bitte gib eine Handy- oder Festnetznummer ein.",
        "url_invalid": "Bitte gib eine Webadresse wie beispiel.de ein.",
        "url_unreachable": "Diese Website ist nicht erreichbar. Bitte überprüfe die Adresse.",
        "url_parked": "Diese Website scheint nicht genutzt zu werden. Bitte überprüfe die Adresse.",
        "url_private": "Bitte gib eine öffentliche Webadresse ein.",
        "name_invalid": "Bitte gib deinen vollständigen Namen ein.",
        "name_url": "Bitte lass Links aus dem Namensfeld weg.",
        "retry": "Wir konnten dieses Feld noch nicht prüfen. Bitte warte kurz und sende das Formular erneut ab.",
        "generic": "Bitte überprüfe dieses Feld.",
    },
    "fr": {
        "email_typo": "Vouliez-vous dire {suggestion} ?",
        "email_syntax": "Veuillez saisir une adresse e-mail comme nom@exemple.fr.",
        "email_disposable": "Cette adresse semble temporaire. Veuillez utiliser une adresse que vous garderez, pour que notre réponse vous parvienne.",
        "email_role": "Veuillez utiliser votre propre adresse e-mail, pas une adresse partagée comme info@.",
        "email_free": "Ce formulaire demande une adresse e-mail professionnelle. Veuillez utiliser celle de votre entreprise.",
        "email_gibberish": "Veuillez vérifier à nouveau cette adresse e-mail.",
        "email_domain": "Cette adresse ne peut pas recevoir d’e-mails. Veuillez vérifier la partie après le @.",
        "email_blocked": "Désolé, ce formulaire n’accepte pas les adresses de ce fournisseur e-mail. Veuillez utiliser une autre adresse.",
        "phone_invalid": "Veuillez vérifier ce numéro de téléphone. Depuis l’étranger ? Commencez par l’indicatif de votre pays, par ex. +32.",
        "phone_country": "Désolé, ce formulaire n’accepte pas les numéros de téléphone de ce pays.",
        "phone_type": "Veuillez saisir un numéro de mobile ou de ligne fixe.",
        "url_invalid": "Veuillez saisir une adresse web comme exemple.fr.",
        "url_unreachable": "Ce site est injoignable. Veuillez vérifier l’adresse.",
        "url_parked": "Ce site ne semble pas utilisé. Veuillez vérifier l’adresse.",
        "url_private": "Veuillez saisir une adresse web publique.",
        "name_invalid": "Veuillez saisir votre nom complet.",
        "name_url": "Veuillez ne pas mettre de lien dans le champ du nom.",
        "retry": "Nous n’avons pas encore pu vérifier ce champ. Veuillez patienter un instant et renvoyer le formulaire.",
        "generic": "Veuillez vérifier ce champ.",
    },
    "es": {
        "email_typo": "¿Quisiste decir {suggestion}?",
        "email_syntax": "Introduce una dirección de correo como nombre@ejemplo.com.",
        "email_disposable": "Parece un buzón temporal. Usa una dirección que vayas a conservar para que te llegue nuestra respuesta.",
        "email_role": "Usa tu propia dirección de correo, no una compartida como info@.",
        "email_free": "Este formulario necesita una dirección de correo del trabajo. Usa la de tu empresa.",
        "email_gibberish": "Revisa de nuevo esta dirección de correo.",
        "email_domain": "Esta dirección no puede recibir correo. Revisa la parte después de la @.",
        "email_blocked": "Lo sentimos, este formulario no acepta direcciones de este proveedor de correo. Usa otra dirección.",
        "phone_invalid": "Revisa este número de teléfono. ¿Desde el extranjero? Empieza con el prefijo de tu país, p. ej. +52.",
        "phone_country": "Lo sentimos, este formulario no acepta números de teléfono de este país.",
        "phone_type": "Introduce un número móvil o fijo.",
        "url_invalid": "Introduce una dirección web como ejemplo.com.",
        "url_unreachable": "No se puede acceder a este sitio web. Revisa la dirección.",
        "url_parked": "Este sitio web no parece estar en uso. Revisa la dirección.",
        "url_private": "Introduce una dirección web pública.",
        "name_invalid": "Introduce tu nombre completo.",
        "name_url": "No incluyas enlaces en el campo del nombre.",
        "retry": "Aún no hemos podido comprobar este campo. Espera un momento y vuelve a enviar el formulario.",
        "generic": "Revisa este campo.",
    },
}

#: English messages by key (the default).
MESSAGES: Dict[str, str] = TRANSLATIONS["en"]

LANGUAGES: List[str] = ["en", "nl", "de", "fr", "es"]

_REASONS: Dict[str, Dict[str, str]] = {
    "email": {
        "syntax": "email_syntax",
        "typo_suspected": "email_typo",
        "domain_not_found": "email_domain",
        "no_mx": "email_domain",
        "null_mx": "email_domain",
        "parked_domain": "email_domain",
        "disposable": "email_disposable",
        "role_account": "email_role",
        "free_provider": "email_free",
        "gibberish": "email_gibberish",
        "blocklisted": "email_blocked",
    },
    "phone": {
        "unparseable": "phone_invalid",
        "invalid_for_region": "phone_invalid",
        "too_short": "phone_invalid",
        "too_long": "phone_invalid",
        "country_not_allowed": "phone_country",
        "voip": "phone_type",
        "premium_rate": "phone_type",
    },
    "url": {
        "syntax": "url_invalid",
        "unsupported_scheme": "url_invalid",
        "domain_not_found": "url_unreachable",
        "unreachable": "url_unreachable",
        "parked_domain": "url_parked",
        "private_address": "url_private",
    },
    "name": {
        "gibberish": "name_invalid",
        "profanity": "name_invalid",
        "too_short": "name_invalid",
        "contains_url": "name_url",
    },
    "any": {
        "unverified": "retry",
    },
}

_FALLBACK = "generic"

_WITHOUT_SUGGESTION: Dict[str, str] = {
    "email_typo": "email_gibberish",
}

#: Old override keys still accepted: old -> current.
_ALIASES: Dict[str, str] = {
    "phone_voip": "phone_type",
}

#: Order in which a blocking reason is chosen for the visitor message.
PRIORITY: List[str] = [
    "typo_suspected", "blocklisted", "syntax", "unsupported_scheme", "unparseable", "too_short",
    "too_long", "invalid_for_region", "domain_not_found", "no_mx", "null_mx", "parked_domain",
    "disposable", "country_not_allowed", "private_address", "unreachable", "voip", "premium_rate",
    "contains_url", "role_account", "free_provider", "gibberish", "profanity", "unverified",
]


def message_key(field_type: str, reason: str, has_suggestion: bool = True) -> str:
    """Message key for a blocking reason. Without a suggestion, a typo maps to a plain
    "please double-check" message (its text needs the corrected address)."""
    key = _REASONS.get(field_type, {}).get(reason) or _REASONS["any"].get(reason) or _FALLBACK
    if not has_suggestion and key in _WITHOUT_SUGGESTION:
        return _WITHOUT_SUGGESTION[key]
    return key


def order_reasons(reasons: Iterable[str], has_suggestion: bool) -> List[str]:
    """Blocking reasons in message order (stable): typo_suspected first when there is a
    suggestion, last when there is none; codes not in PRIORITY after the listed ones."""
    def rank(r: str) -> int:
        if r == "typo_suspected" and not has_suggestion:
            return len(PRIORITY) + 1
        return PRIORITY.index(r) if r in PRIORITY else len(PRIORITY)
    return sorted(reasons, key=rank)  # sorted() is stable


def pick_language(lang: Optional[str]) -> str:
    """Language base code (``nl-BE`` -> ``nl``), ``en`` when there is no translation."""
    base = (lang or "en").lower().replace("_", "-").split("-")[0]
    return base if base in TRANSLATIONS else "en"


def message_for(field_type: str, reason: str, suggestion: Optional[str] = None,
                messages: Optional[Mapping[str, str]] = None, lang: Optional[str] = "en") -> str:
    """Visitor message; ``suggestion`` is the full corrected value (e.g. john@gmail.com),
    ``messages`` overrides texts by key, ``lang`` picks a built-in language."""
    key = message_key(field_type, reason, bool(suggestion))
    custom: Dict[str, str] = {}
    for k, v in (messages or {}).items():
        if not isinstance(v, str) or not v:
            continue
        if k in _ALIASES:
            custom.setdefault(_ALIASES[k], v)
        else:
            custom[k] = v
    own = TRANSLATIONS[pick_language(lang)]
    text = custom.get(key) or own.get(key) or MESSAGES.get(key) or MESSAGES[_FALLBACK]
    return text.replace("{suggestion}", suggestion) if suggestion else text
