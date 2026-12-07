// GENERATED — edit open/spec/messages.json, then run `node open/spec/gen_messages.mjs`.
// English visitor messages plus the shared reason -> key map and priority order; used by
// open/widget/src/i18n.ts and verdict.ts. Other languages: ./messages.<lang>.ts (lazy chunks).

export type MessageSet = Record<string, string>;

export const en: MessageSet = {
  email_typo: 'Did you mean {suggestion}?',
  email_syntax: 'Please enter an email address like name@example.com.',
  email_disposable: 'This looks like a temporary inbox. Please use an address you’ll keep, so our reply reaches you.',
  email_role: 'Please use your own email address, not a shared one like info@.',
  email_free: 'This form needs a work email address. Please use the one from your company.',
  email_gibberish: 'Please double-check this email address.',
  email_domain: 'This address can’t receive email. Please check the part after the @.',
  email_blocked: 'Sorry, this form doesn’t accept addresses from this email provider. Please use another address.',
  phone_invalid: 'Please check this phone number. From abroad? Start with your country code, e.g. +44.',
  phone_country: 'Sorry, this form doesn’t accept phone numbers from this country.',
  phone_type: 'Please enter a mobile or landline number.',
  url_invalid: 'Please enter a web address like example.com.',
  url_unreachable: 'This website could not be reached. Please check the address.',
  url_parked: 'This website doesn’t seem to be in use. Please check the address.',
  url_private: 'Please enter a public web address.',
  name_invalid: 'Please enter your full name.',
  name_url: 'Please leave links out of the name field.',
  retry: 'We couldn’t check this field yet. Please wait a moment and submit again.',
  generic: 'Please check this field.',
};

/** Built-in languages; all but English load as a chunk (formguard.lang-<code>.min.js). */
export const LANGUAGES = ['en', 'nl', 'de', 'fr', 'es'];

/** reason code -> message key, per field type (`any`: every type). */
export const REASONS: Record<string, Record<string, string>> = {
  email: {
    syntax: 'email_syntax',
    typo_suspected: 'email_typo',
    domain_not_found: 'email_domain',
    no_mx: 'email_domain',
    null_mx: 'email_domain',
    parked_domain: 'email_domain',
    disposable: 'email_disposable',
    role_account: 'email_role',
    free_provider: 'email_free',
    gibberish: 'email_gibberish',
    blocklisted: 'email_blocked',
  },
  phone: {
    unparseable: 'phone_invalid',
    invalid_for_region: 'phone_invalid',
    too_short: 'phone_invalid',
    too_long: 'phone_invalid',
    country_not_allowed: 'phone_country',
    voip: 'phone_type',
    premium_rate: 'phone_type',
  },
  url: {
    syntax: 'url_invalid',
    unsupported_scheme: 'url_invalid',
    domain_not_found: 'url_unreachable',
    unreachable: 'url_unreachable',
    parked_domain: 'url_parked',
    private_address: 'url_private',
  },
  name: {
    gibberish: 'name_invalid',
    profanity: 'name_invalid',
    too_short: 'name_invalid',
    contains_url: 'name_url',
  },
  any: {
    unverified: 'retry',
  },
};

export const FALLBACK = 'generic';

/** Key used instead when the message's placeholder value (the suggestion) is missing. */
export const WITHOUT_SUGGESTION: Record<string, string> = {
  email_typo: 'email_gibberish',
};

/** Order in which a blocking reason is chosen for the message (see open/spec/messages.json). */
export const PRIORITY: string[] = [
  'typo_suspected', 'blocklisted', 'syntax', 'unsupported_scheme', 'unparseable', 'too_short',
  'too_long', 'invalid_for_region', 'domain_not_found', 'no_mx', 'null_mx', 'parked_domain',
  'disposable', 'country_not_allowed', 'private_address', 'unreachable', 'voip', 'premium_rate',
  'contains_url', 'role_account', 'free_provider', 'gibberish', 'profanity', 'unverified',
];

/** Old override keys still accepted: old -> current. */
export const ALIASES: Record<string, string> = {
  phone_voip: 'phone_type',
};
