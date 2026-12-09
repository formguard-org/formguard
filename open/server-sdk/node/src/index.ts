// formguard-verify — FormGuard server SDK: offline verification of the verdict token (spec §6,
// token v2 per open/spec/README.md). Its one check of its own is value syntax (§2.1, syntax.ts);
// every other verdict comes from the API.
// verifyForm(req.body, { site, fields }) is the one call per form submission (always pass `fields`).
export { canonicalEmail, emailHash, valueHash, fieldHash, pyStrip, domainToAscii, sha256Hex } from './email.js';
export type { CanonicalEmail } from './email.js';
export {
  KeySet, Verifier, VerifyResult, isProblem, b64urlDecode, b64urlEncode, MAX_TOKEN_LENGTH, TOKEN_REASONS, FIELD_REASONS,
} from './token.js';
export type { Binding, FieldVerdict, SubmittedField, TokenPayload, TokenReason, VerifierOptions } from './token.js';
export { KeyStore, DEFAULT_API } from './keystore.js';
export type { KeyCache, KeyStoreOptions } from './keystore.js';
export { Policy, DEFAULT_RULES, RULED } from './policy.js';
export type { PolicyRules } from './policy.js';
export { LANGUAGES, MESSAGES, PRIORITY, TRANSLATIONS, messageFor, messageKey, orderReasons, pickLanguage } from './messages.js';
export { normalizeSite, siteDomain } from './site.js';
export { syntaxError, fallbackError, SYNTAX_TYPES } from './syntax.js';
export type { SyntaxType } from './syntax.js';
export { verify, verifySync, verifyForm, TOKEN_FIELD } from './verify.js';
export type { Decision, FailMode, FieldOutcome, VerifyFormOptions, VerifyOptions } from './verify.js';
