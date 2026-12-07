// Visitor-facing messages. Reason codes are never shown; they map to message keys.
// Texts, the reason -> key map and the priority order come from open/spec/messages.json
// (generated into ./generated/), shared with the WordPress plugin and the SDKs. English is
// built in; the other languages are small lazy chunks (formguard.lang-<code>.min.js).
import type { FieldType, Messages } from './types';
import { ALIASES, FALLBACK, LANGUAGES, REASONS, WITHOUT_SUGGESTION, en } from './generated/messages';

/** Message key for a (type, reason) pair; without a suggestion a typo gets a plain message. */
export function messageKey(type: FieldType, reason: string, hasSuggestion = true): string {
  const key = REASONS[type]?.[reason] ?? REASONS.any[reason] ?? FALLBACK;
  return (!hasSuggestion && WITHOUT_SUGGESTION[key]) || key;
}

/** Pick the language from config or <html lang>, falling back to English. */
export function pickLang(configured: string): string {
  const raw = (configured || document.documentElement.lang || navigator.language || 'en').toLowerCase();
  const base = raw.split(/[-_]/)[0];
  return LANGUAGES.includes(base) ? base : 'en';
}

/** Copy override texts into `out`; old key names (ALIASES) only fill keys not set explicitly. */
function apply(out: Messages, o: Record<string, unknown>): void {
  for (const k in o) if (typeof o[k] === 'string' && o[k] && !ALIASES[k]) out[k] = o[k] as string;
  for (const k in o) if (typeof o[k] === 'string' && o[k] && ALIASES[k] && !(ALIASES[k] in o)) out[ALIASES[k]] = o[k] as string;
}

/**
 * Resolve messages: English, then the language's built-in texts (`builtin`, from its chunk),
 * then overrides (flat or per-language).
 */
export function resolveMessages(lang: string, overrides: Record<string, Messages> | Messages, builtin?: Messages): Messages {
  const out = { ...en, ...builtin };
  const o = overrides as Record<string, unknown>;
  const perLang = o[lang];
  if (perLang && typeof perLang === 'object') apply(out, perLang as Record<string, unknown>);
  apply(out, o);
  return out;
}

/** Whether `lang` needs its chunk: not English, and the overrides do not already cover every key. */
export function needsChunk(lang: string, overrides: Record<string, Messages> | Messages): boolean {
  if (lang === 'en') return false;
  const have = resolveMessages(lang, overrides, {});
  return Object.keys(en).some((k) => have[k] === en[k]);
}
