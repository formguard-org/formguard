// Visitor messages come from open/spec/messages.json; the generated copies must be current, and
// the widget must map reasons, priorities and overrides the way every other client does.
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { messageKey, needsChunk, pickLang, resolveMessages } from '../src/i18n';
import { primaryReason } from '../src/verdict';
import { LANGUAGES, en } from '../src/generated/messages';
import { messages as nl } from '../src/generated/messages.nl';

const GEN = fileURLToPath(new URL('../../spec/gen_messages.mjs', import.meta.url));
const SPEC = JSON.parse(readFileSync(new URL('../../spec/messages.json', import.meta.url), 'utf8'));

describe('messages (open/spec/messages.json)', () => {
  it('generated files are up to date (node open/spec/gen_messages.mjs --check)', () => {
    expect(() => execFileSync(process.execPath, [GEN, '--check'], { stdio: 'pipe' })).not.toThrow();
  });
  it('English texts are the spec texts', () => {
    for (const [k, m] of Object.entries(SPEC.messages)) expect(en[k], k).toBe((m as { en: string }).en);
    expect(LANGUAGES).toEqual(SPEC.languages);
  });
  it('maps every spec reason to the spec key', () => {
    for (const [type, map] of Object.entries(SPEC.reasons)) {
      if (type === 'any' || type.startsWith('$')) continue;
      for (const [reason, key] of Object.entries(map as Record<string, string>)) {
        if (!reason.startsWith('$')) expect(messageKey(type as 'email', reason), `${type}/${reason}`).toBe(key);
      }
    }
    expect(messageKey('email', 'something_new')).toBe('generic');
    expect(messageKey('phone', 'unverified')).toBe('retry');
  });
  it('priority: typo with a suggestion first, then the spec order', () => {
    expect(primaryReason(['disposable', 'no_mx', 'typo_suspected'])).toBe('typo_suspected');
    expect(primaryReason(['disposable', 'no_mx'])).toBe('no_mx');
    expect(primaryReason(['role_account', 'disposable'])).toBe('disposable');
    expect(primaryReason(['gibberish', 'contains_url'])).toBe('contains_url');
  });
  it('languages: built-in chunk texts, per-language and flat overrides, old key names', () => {
    expect(pickLang('nl-BE')).toBe('nl');
    expect(pickLang('it')).toBe('en');
    const m = resolveMessages('nl', { nl: { email_free: 'Eigen tekst' }, phone_voip: 'Oud' }, nl);
    expect(m.email_typo).toBe('Bedoelde je {suggestion}?');
    expect(m.email_free).toBe('Eigen tekst');
    expect(m.phone_type).toBe('Oud');
    expect(resolveMessages('en', { phone_voip: 'Oud', phone_type: 'Nieuw' }).phone_type).toBe('Nieuw');
  });
  it('the language chunk is skipped when the page passes every text (WordPress)', () => {
    expect(needsChunk('en', {})).toBe(false);
    expect(needsChunk('nl', {})).toBe(true);
    expect(needsChunk('nl', { ...nl })).toBe(false);
  });
});
