"""Visitor messages per (type, reason) in en, nl, de, fr, es, it, pt, pl, sv, da, nb, fi, cs.

GENERATED — edit open/spec/messages.json, then run `node open/spec/gen_messages.mjs`.
The same texts, keys and priority as the widget and the WordPress plugin.
"""
from __future__ import annotations

from typing import Dict, Iterable, List, Mapping, Optional

#: Visitor messages by language, then by message key.
TRANSLATIONS: Dict[str, Dict[str, str]] = {
    "en": {
        "email_typo": "Did you mean {suggestion}?",
        "email_keep": "Use my address anyway",
        "email_syntax": "Please enter an email address like name@example.com.",
        "email_disposable": "This looks like a temporary inbox. Please use an address you’ll keep, so our reply reaches you.",
        "email_free": "This form needs a work email address. Please use the one from your company.",
        "email_gibberish": "Please double-check this email address.",
        "email_domain": "This address can’t receive email. Please check the part after the @.",
        "phone_invalid": "Please check this phone number. From abroad? Start with + and your country code.",
        "phone_country": "Sorry, this form doesn’t accept phone numbers from this country.",
        "phone_type": "Please enter a mobile or landline number.",
        "url_invalid": "Please enter a web address like example.com.",
        "url_unreachable": "This website could not be reached. Please check the address.",
        "url_parked": "This website doesn’t seem to be in use. Please check the address.",
        "url_private": "Please enter a public web address.",
        "retry": "We couldn’t check this field yet. Please wait a moment and submit again.",
        "generic": "Please check this field.",
    },
    "nl": {
        "email_typo": "Bedoelde je {suggestion}?",
        "email_keep": "Toch mijn adres gebruiken",
        "email_syntax": "Vul een e-mailadres in zoals naam@voorbeeld.nl.",
        "email_disposable": "Dit lijkt een tijdelijk e-mailadres. Gebruik een adres dat je houdt, zodat ons antwoord aankomt.",
        "email_free": "Dit formulier vraagt om een zakelijk e-mailadres. Gebruik dat van je bedrijf.",
        "email_gibberish": "Controleer dit e-mailadres nog even.",
        "email_domain": "Op dit adres kan geen e-mail aankomen. Controleer het deel na de @.",
        "phone_invalid": "Controleer dit telefoonnummer. Uit het buitenland? Begin met + en je landcode.",
        "phone_country": "Sorry, dit formulier accepteert geen telefoonnummers uit dit land.",
        "phone_type": "Vul een mobiel of vast nummer in.",
        "url_invalid": "Vul een webadres in zoals voorbeeld.nl.",
        "url_unreachable": "Deze website is niet bereikbaar. Controleer het adres.",
        "url_parked": "Deze website lijkt niet in gebruik. Controleer het adres.",
        "url_private": "Vul een openbaar webadres in.",
        "retry": "We konden dit veld nog niet controleren. Wacht even en verstuur het formulier opnieuw.",
        "generic": "Controleer dit veld.",
    },
    "de": {
        "email_typo": "Meintest du {suggestion}?",
        "email_keep": "Meine Adresse trotzdem verwenden",
        "email_syntax": "Bitte gib eine E-Mail-Adresse wie name@beispiel.de ein.",
        "email_disposable": "Das sieht nach einem Wegwerf-Postfach aus. Bitte verwende eine Adresse, die du behältst, damit unsere Antwort ankommt.",
        "email_free": "Dieses Formular braucht eine geschäftliche E-Mail-Adresse. Bitte verwende die deiner Firma.",
        "email_gibberish": "Bitte überprüfe diese E-Mail-Adresse noch einmal.",
        "email_domain": "Diese Adresse kann keine E-Mails empfangen. Bitte überprüfe den Teil nach dem @.",
        "phone_invalid": "Bitte überprüfe diese Telefonnummer. Aus dem Ausland? Beginne mit + und deiner Ländervorwahl.",
        "phone_country": "Dieses Formular akzeptiert leider keine Telefonnummern aus diesem Land.",
        "phone_type": "Bitte gib eine Handy- oder Festnetznummer ein.",
        "url_invalid": "Bitte gib eine Webadresse wie beispiel.de ein.",
        "url_unreachable": "Diese Website ist nicht erreichbar. Bitte überprüfe die Adresse.",
        "url_parked": "Diese Website scheint nicht genutzt zu werden. Bitte überprüfe die Adresse.",
        "url_private": "Bitte gib eine öffentliche Webadresse ein.",
        "retry": "Wir konnten dieses Feld noch nicht prüfen. Bitte warte kurz und sende das Formular erneut ab.",
        "generic": "Bitte überprüfe dieses Feld.",
    },
    "fr": {
        "email_typo": "Vouliez-vous dire {suggestion} ?",
        "email_keep": "Utiliser quand même mon adresse",
        "email_syntax": "Veuillez saisir une adresse e-mail comme nom@exemple.fr.",
        "email_disposable": "Cette adresse semble temporaire. Veuillez utiliser une adresse que vous garderez, pour que notre réponse vous parvienne.",
        "email_free": "Ce formulaire demande une adresse e-mail professionnelle. Veuillez utiliser celle de votre entreprise.",
        "email_gibberish": "Veuillez vérifier à nouveau cette adresse e-mail.",
        "email_domain": "Cette adresse ne peut pas recevoir d’e-mails. Veuillez vérifier la partie après le @.",
        "phone_invalid": "Veuillez vérifier ce numéro de téléphone. Depuis l’étranger ? Commencez par + et l’indicatif de votre pays.",
        "phone_country": "Désolé, ce formulaire n’accepte pas les numéros de téléphone de ce pays.",
        "phone_type": "Veuillez saisir un numéro de mobile ou de ligne fixe.",
        "url_invalid": "Veuillez saisir une adresse web comme exemple.fr.",
        "url_unreachable": "Ce site est injoignable. Veuillez vérifier l’adresse.",
        "url_parked": "Ce site ne semble pas utilisé. Veuillez vérifier l’adresse.",
        "url_private": "Veuillez saisir une adresse web publique.",
        "retry": "Nous n’avons pas encore pu vérifier ce champ. Veuillez patienter un instant et renvoyer le formulaire.",
        "generic": "Veuillez vérifier ce champ.",
    },
    "es": {
        "email_typo": "¿Quisiste decir {suggestion}?",
        "email_keep": "Usar mi dirección de todos modos",
        "email_syntax": "Introduce una dirección de correo como nombre@ejemplo.com.",
        "email_disposable": "Parece un buzón temporal. Usa una dirección que vayas a conservar para que te llegue nuestra respuesta.",
        "email_free": "Este formulario necesita una dirección de correo del trabajo. Usa la de tu empresa.",
        "email_gibberish": "Revisa de nuevo esta dirección de correo.",
        "email_domain": "Esta dirección no puede recibir correo. Revisa la parte después de la @.",
        "phone_invalid": "Revisa este número de teléfono. ¿Desde el extranjero? Empieza con + y el prefijo de tu país.",
        "phone_country": "Lo sentimos, este formulario no acepta números de teléfono de este país.",
        "phone_type": "Introduce un número móvil o fijo.",
        "url_invalid": "Introduce una dirección web como ejemplo.com.",
        "url_unreachable": "No se puede acceder a este sitio web. Revisa la dirección.",
        "url_parked": "Este sitio web no parece estar en uso. Revisa la dirección.",
        "url_private": "Introduce una dirección web pública.",
        "retry": "Aún no hemos podido comprobar este campo. Espera un momento y vuelve a enviar el formulario.",
        "generic": "Revisa este campo.",
    },
    "it": {
        "email_typo": "Intendevi {suggestion}?",
        "email_keep": "Usa comunque il mio indirizzo",
        "email_syntax": "Inserisci un indirizzo email come nome@esempio.it.",
        "email_disposable": "Sembra una casella email temporanea. Usa un indirizzo che conserverai, così la nostra risposta ti arriverà.",
        "email_free": "Questo modulo richiede un indirizzo email di lavoro. Usa quello della tua azienda.",
        "email_gibberish": "Ricontrolla questo indirizzo email.",
        "email_domain": "Questo indirizzo non può ricevere email. Controlla la parte dopo la @.",
        "phone_invalid": "Controlla questo numero di telefono. Dall’estero? Inizia con + e il prefisso del tuo paese.",
        "phone_country": "Spiacenti, questo modulo non accetta numeri di telefono di questo paese.",
        "phone_type": "Inserisci un numero di cellulare o di rete fissa.",
        "url_invalid": "Inserisci un indirizzo web come esempio.it.",
        "url_unreachable": "Questo sito web non è raggiungibile. Controlla l’indirizzo.",
        "url_parked": "Questo sito web non sembra in uso. Controlla l’indirizzo.",
        "url_private": "Inserisci un indirizzo web pubblico.",
        "retry": "Non siamo ancora riusciti a controllare questo campo. Attendi un momento e invia di nuovo il modulo.",
        "generic": "Controlla questo campo.",
    },
    "pt": {
        "email_typo": "Você quis dizer {suggestion}?",
        "email_keep": "Usar o meu endereço mesmo assim",
        "email_syntax": "Insira um endereço de e-mail como nome@exemplo.com.",
        "email_disposable": "Isto parece uma caixa de e-mail temporária. Use um endereço que vá manter, para receber a nossa resposta.",
        "email_free": "Este formulário requer um endereço de e-mail profissional. Use o da sua empresa.",
        "email_gibberish": "Verifique novamente este endereço de e-mail.",
        "email_domain": "Este endereço não pode receber e-mails. Verifique a parte depois do @.",
        "phone_invalid": "Verifique este número de telefone. Fora do país? Comece com + e o código do seu país.",
        "phone_country": "Lamentamos, este formulário não aceita números de telefone deste país.",
        "phone_type": "Insira um número móvel ou fixo.",
        "url_invalid": "Insira um endereço web como exemplo.com.",
        "url_unreachable": "Este site não está acessível. Verifique o endereço.",
        "url_parked": "Este site não parece estar em uso. Verifique o endereço.",
        "url_private": "Insira um endereço web público.",
        "retry": "Ainda não conseguimos verificar este campo. Aguarde um momento e envie novamente.",
        "generic": "Verifique este campo.",
    },
    "pl": {
        "email_typo": "Czy chodziło Ci o {suggestion}?",
        "email_keep": "Mimo to użyj mojego adresu",
        "email_syntax": "Wpisz adres e-mail, np. imie@przyklad.pl.",
        "email_disposable": "To wygląda na tymczasową skrzynkę. Użyj adresu, który zachowasz, aby dotarła do Ciebie nasza odpowiedź.",
        "email_free": "Ten formularz wymaga służbowego adresu e-mail. Użyj adresu swojej firmy.",
        "email_gibberish": "Sprawdź jeszcze raz ten adres e-mail.",
        "email_domain": "Ten adres nie może odbierać e-maili. Sprawdź część po znaku @.",
        "phone_invalid": "Sprawdź ten numer telefonu. Numer z zagranicy? Zacznij od + i numeru kierunkowego kraju.",
        "phone_country": "Niestety ten formularz nie akceptuje numerów telefonów z tego kraju.",
        "phone_type": "Wpisz numer komórkowy lub stacjonarny.",
        "url_invalid": "Wpisz adres strony, np. przyklad.pl.",
        "url_unreachable": "Nie udało się połączyć z tą stroną. Sprawdź adres.",
        "url_parked": "Wygląda na to, że ta strona nie jest używana. Sprawdź adres.",
        "url_private": "Wpisz publiczny adres strony.",
        "retry": "Nie udało się jeszcze sprawdzić tego pola. Poczekaj chwilę i wyślij formularz ponownie.",
        "generic": "Sprawdź to pole.",
    },
    "sv": {
        "email_typo": "Menade du {suggestion}?",
        "email_keep": "Använd min adress ändå",
        "email_syntax": "Ange en e-postadress som namn@exempel.se.",
        "email_disposable": "Det här ser ut som en tillfällig inkorg. Använd en adress du behåller, så att vårt svar når dig.",
        "email_free": "Det här formuläret kräver en e-postadress från jobbet. Använd den från ditt företag.",
        "email_gibberish": "Kontrollera den här e-postadressen en gång till.",
        "email_domain": "Den här adressen kan inte ta emot e-post. Kontrollera delen efter @.",
        "phone_invalid": "Kontrollera telefonnumret. Från utlandet? Börja med + och landsnumret.",
        "phone_country": "Tyvärr tar det här formuläret inte emot telefonnummer från det här landet.",
        "phone_type": "Ange ett mobil- eller fastnätsnummer.",
        "url_invalid": "Ange en webbadress som exempel.se.",
        "url_unreachable": "Det gick inte att nå den här webbplatsen. Kontrollera adressen.",
        "url_parked": "Den här webbplatsen verkar inte användas. Kontrollera adressen.",
        "url_private": "Ange en offentlig webbadress.",
        "retry": "Vi kunde inte kontrollera fältet ännu. Vänta en stund och skicka igen.",
        "generic": "Kontrollera det här fältet.",
    },
    "da": {
        "email_typo": "Mente du {suggestion}?",
        "email_keep": "Brug min adresse alligevel",
        "email_syntax": "Indtast en e-mailadresse som navn@eksempel.dk.",
        "email_disposable": "Det ligner en midlertidig indbakke. Brug en adresse, du beholder, så vores svar når frem til dig.",
        "email_free": "Denne formular kræver en arbejdsmail. Brug den fra din virksomhed.",
        "email_gibberish": "Tjek venligst denne e-mailadresse igen.",
        "email_domain": "Denne adresse kan ikke modtage e-mails. Tjek delen efter @.",
        "phone_invalid": "Tjek venligst telefonnummeret. Fra udlandet? Start med + og din landekode.",
        "phone_country": "Desværre accepterer denne formular ikke telefonnumre fra dette land.",
        "phone_type": "Indtast et mobil- eller fastnetnummer.",
        "url_invalid": "Indtast en webadresse som eksempel.dk.",
        "url_unreachable": "Hjemmesiden kunne ikke nås. Tjek adressen.",
        "url_parked": "Hjemmesiden ser ikke ud til at være i brug. Tjek adressen.",
        "url_private": "Indtast en offentlig webadresse.",
        "retry": "Vi kunne ikke tjekke feltet endnu. Vent et øjeblik, og send igen.",
        "generic": "Tjek venligst dette felt.",
    },
    "nb": {
        "email_typo": "Mente du {suggestion}?",
        "email_keep": "Bruk adressen min likevel",
        "email_syntax": "Skriv inn en e-postadresse som navn@eksempel.no.",
        "email_disposable": "Dette ser ut som en midlertidig innboks. Bruk en adresse du beholder, så svaret vårt når frem til deg.",
        "email_free": "Dette skjemaet krever en jobb-e-postadresse. Bruk den fra bedriften din.",
        "email_gibberish": "Sjekk denne e-postadressen en gang til.",
        "email_domain": "Denne adressen kan ikke motta e-post. Sjekk delen etter @.",
        "phone_invalid": "Sjekk telefonnummeret. Fra utlandet? Begynn med + og landskoden.",
        "phone_country": "Beklager, dette skjemaet godtar ikke telefonnumre fra dette landet.",
        "phone_type": "Skriv inn et mobil- eller fasttelefonnummer.",
        "url_invalid": "Skriv inn en nettadresse som eksempel.no.",
        "url_unreachable": "Nettstedet kunne ikke nås. Sjekk adressen.",
        "url_parked": "Nettstedet ser ikke ut til å være i bruk. Sjekk adressen.",
        "url_private": "Skriv inn en offentlig nettadresse.",
        "retry": "Vi kunne ikke sjekke feltet ennå. Vent litt og send inn på nytt.",
        "generic": "Sjekk dette feltet.",
    },
    "fi": {
        "email_typo": "Tarkoititko {suggestion}?",
        "email_keep": "Käytä silti osoitettani",
        "email_syntax": "Anna sähköpostiosoite muodossa nimi@esimerkki.fi.",
        "email_disposable": "Tämä näyttää tilapäiseltä sähköpostilta. Käytä osoitetta, joka pysyy käytössäsi, jotta vastauksemme tavoittaa sinut.",
        "email_free": "Tämä lomake vaatii työsähköpostiosoitteen. Käytä yrityksesi osoitetta.",
        "email_gibberish": "Tarkista tämä sähköpostiosoite vielä kerran.",
        "email_domain": "Tähän osoitteeseen ei voi lähettää sähköpostia. Tarkista @-merkin jälkeinen osa.",
        "phone_invalid": "Tarkista puhelinnumero. Ulkomailta? Aloita merkillä + ja maatunnuksella.",
        "phone_country": "Valitettavasti tämä lomake ei hyväksy tämän maan puhelinnumeroita.",
        "phone_type": "Anna matkapuhelin- tai lankapuhelinnumero.",
        "url_invalid": "Anna verkko-osoite muodossa esimerkki.fi.",
        "url_unreachable": "Sivustoon ei saatu yhteyttä. Tarkista osoite.",
        "url_parked": "Sivusto ei näytä olevan käytössä. Tarkista osoite.",
        "url_private": "Anna julkinen verkko-osoite.",
        "retry": "Emme voineet vielä tarkistaa tätä kenttää. Odota hetki ja lähetä lomake uudelleen.",
        "generic": "Tarkista tämä kenttä.",
    },
    "cs": {
        "email_typo": "Měli jste na mysli {suggestion}?",
        "email_keep": "Přesto použít mou adresu",
        "email_syntax": "Zadejte e-mailovou adresu ve tvaru jmeno@priklad.cz.",
        "email_disposable": "Vypadá to na dočasnou schránku. Použijte adresu, kterou si ponecháte, aby vás naše odpověď zastihla.",
        "email_free": "Tento formulář vyžaduje pracovní e-mailovou adresu. Použijte prosím adresu vaší firmy.",
        "email_gibberish": "Zkontrolujte prosím tuto e-mailovou adresu ještě jednou.",
        "email_domain": "Na tuto adresu nelze doručit e-mail. Zkontrolujte část za znakem @.",
        "phone_invalid": "Zkontrolujte prosím toto telefonní číslo. Ze zahraničí? Začněte znakem + a předvolbou země.",
        "phone_country": "Tento formulář bohužel nepřijímá telefonní čísla z této země.",
        "phone_type": "Zadejte číslo mobilu nebo pevné linky.",
        "url_invalid": "Zadejte webovou adresu ve tvaru priklad.cz.",
        "url_unreachable": "Tento web není dostupný. Zkontrolujte adresu.",
        "url_parked": "Tento web se zdá být nepoužívaný. Zkontrolujte adresu.",
        "url_private": "Zadejte veřejnou webovou adresu.",
        "retry": "Toto pole se nám zatím nepodařilo zkontrolovat. Chvíli počkejte a odešlete formulář znovu.",
        "generic": "Zkontrolujte prosím toto pole.",
    },
}

#: English messages by key (the default).
MESSAGES: Dict[str, str] = TRANSLATIONS["en"]

LANGUAGES: List[str] = ["en", "nl", "de", "fr", "es", "it", "pt", "pl", "sv", "da", "nb", "fi", "cs"]

_REASONS: Dict[str, Dict[str, str]] = {
    "email": {
        "syntax": "email_syntax",
        "typo_suspected": "email_typo",
        "domain_not_found": "email_domain",
        "no_mx": "email_domain",
        "null_mx": "email_domain",
        "parked_domain": "email_domain",
        "disposable": "email_disposable",
        "free_provider": "email_free",
        "typo_confirmed": "generic",
    },
    "phone": {
        "syntax": "phone_invalid",
        "unparseable": "phone_invalid",
        "invalid_for_region": "phone_invalid",
        "too_short": "phone_invalid",
        "too_long": "phone_invalid",
        "country_not_allowed": "phone_country",
        "voip": "phone_type",
        "premium_rate": "phone_type",
        "country_unknown": "phone_invalid",
    },
    "url": {
        "syntax": "url_invalid",
        "unsupported_scheme": "url_invalid",
        "domain_not_found": "url_unreachable",
        "unreachable": "url_unreachable",
        "parked_domain": "url_parked",
        "private_address": "url_private",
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
    "typo_suspected", "syntax", "unsupported_scheme", "unparseable", "too_short", "too_long",
    "invalid_for_region", "domain_not_found", "no_mx", "null_mx", "parked_domain", "disposable",
    "country_not_allowed", "private_address", "unreachable", "voip", "premium_rate",
    "country_unknown", "free_provider", "typo_confirmed", "unverified",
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
