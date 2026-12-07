// Visitor messages come from open/spec/messages.json: the generated module must be current and
// behave like every other client (same keys, priority, overrides, languages).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MESSAGES, TRANSLATIONS, messageFor, messageKey, orderReasons, checkFields } from '../dist/esm/index.js';

const GEN = fileURLToPath(new URL('../../../spec/gen_messages.mjs', import.meta.url));
const SPEC_PATH = new URL('../../../spec/messages.json', import.meta.url);

test('generated messages are up to date (node open/spec/gen_messages.mjs --check)', { skip: !existsSync(GEN) && 'outside the monorepo' }, () => {
  execFileSync(process.execPath, [GEN, '--check'], { stdio: 'pipe' });
});

test('texts and reason map match the spec', { skip: !existsSync(SPEC_PATH) && 'outside the monorepo' }, () => {
  const spec = JSON.parse(readFileSync(SPEC_PATH, 'utf8'));
  for (const [k, m] of Object.entries(spec.messages)) for (const l of spec.languages) assert.equal(TRANSLATIONS[l][k], m[l], `${l}.${k}`);
  for (const [type, map] of Object.entries(spec.reasons)) {
    if (type.startsWith('$') || type === 'any') continue;
    for (const [reason, key] of Object.entries(map)) if (!reason.startsWith('$')) assert.equal(messageKey(type, reason), key, `${type}/${reason}`);
  }
});

test('priority: typo with a suggestion first, without one last; unknown codes keep their order', () => {
  assert.deepEqual(orderReasons(['disposable', 'no_mx', 'typo_suspected'], true), ['typo_suspected', 'no_mx', 'disposable']);
  assert.deepEqual(orderReasons(['typo_suspected', 'disposable'], false), ['disposable', 'typo_suspected']);
  assert.deepEqual(orderReasons(['zz', 'role_account', 'yy', 'blocklisted'], true), ['blocklisted', 'role_account', 'zz', 'yy']);
});

test('messageFor: fallbacks, overrides, old keys, languages', () => {
  assert.equal(messageFor('email', 'typo_suspected', 'a@gmail.com'), 'Did you mean a@gmail.com?');
  assert.equal(messageFor('email', 'typo_suspected'), MESSAGES.email_gibberish);
  assert.equal(messageFor('email', 'new_code'), MESSAGES.generic);
  assert.equal(messageFor('phone', 'unverified'), MESSAGES.retry);
  assert.equal(messageFor('phone', 'voip', null, { phone_voip: 'Old key' }), 'Old key');
  assert.equal(messageFor('phone', 'voip', null, { phone_voip: 'Old', phone_type: 'New' }), 'New');
  assert.equal(messageFor('email', 'typo_suspected', 'a@gmail.com', {}, 'nl-BE'), 'Bedoelde je a@gmail.com?');
  assert.equal(messageFor('email', 'no_mx', null, {}, 'it'), MESSAGES.email_domain);
});

test('verify/checkFields: lang option', () => {
  const d = checkFields([{ name: 'email', type: 'email', value: 'x@mailinator.com' }], { lang: 'de' });
  assert.equal(d.field('email').message, TRANSLATIONS.de.email_disposable);
});
