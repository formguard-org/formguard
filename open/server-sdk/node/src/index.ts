// formguard-verify — server-side verifier for FormGuard protocol v1 (open/spec/README.md).
export { canonicalEmail, emailHash, valueHash, fieldHash, pyStrip, domainToAscii, sha256Hex } from './email.js';
export type { CanonicalEmail } from './email.js';
export {
  KeySet, Verifier, VerifyResult, isProblem, b64urlDecode, b64urlEncode, MAX_TOKEN_LENGTH, TOKEN_REASONS, FIELD_REASONS,
} from './token.js';
export type { Binding, FieldVerdict, SubmittedField, TokenPayload, TokenReason, VerifierOptions } from './token.js';
export { KeyStore, DEFAULT_API } from './keystore.js';
export type { KeyCache, KeyStoreOptions } from './keystore.js';
export { Lists, bundledListsDir } from './lists.js';
export {
  CheckResult, checkEmail, checkPhone, checkUrl, emailSyntaxValid, osaDistance, asciiDigits, isPrivateIp,
} from './checks.js';
export type { LocalStatus } from './checks.js';
export { Policy, DEFAULT_RULES, HARD, RULED } from './policy.js';
export type { PolicyRules } from './policy.js';
export { LANGUAGES, MESSAGES, PRIORITY, TRANSLATIONS, messageFor, messageKey, orderReasons, pickLanguage } from './messages.js';
export { verify, verifySync, checkFields, localCheck } from './verify.js';
export type { Decision, FailMode, FieldOutcome, VerifyOptions } from './verify.js';
