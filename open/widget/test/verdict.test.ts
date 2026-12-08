// @vitest-environment happy-dom
// The blocking decision (open/spec/README.md §5, the one blocking table): driven by the API's
// status; `risky` blocks only for reasons whose site rule is on; no widget list of "hard" reasons.
import { describe, it, expect } from 'vitest';
import { blockingReasons, makeVerdict } from '../src/verdict';
import { configFromAttributes, mergeConfig } from '../src/config';
import type { FieldType, PartialConfig, Status } from '../src/types';

const verdict = (type: FieldType, status: Status, reasons: string[], cfg: PartialConfig = {}, details = {}) =>
  makeVerdict(type, { name: 'f', type, status, reasons, suggestion: null, details }, mergeConfig(cfg));

describe('blocking table (spec §5)', () => {
  it('invalid always blocks, whatever the reason and the rules', () => {
    for (const [type, reasons] of [
      ['email', ['no_mx']], ['email', ['disposable']], ['email', ['domain_not_found', 'free_provider']],
      ['phone', ['too_short']], ['url', ['domain_not_found']], ['url', ['private_address']],
      ['url', ['syntax']], ['email', []], ['email', ['some_new_reason']],
    ] as [FieldType, string[]][]) {
      const off = { rules: { url: { blockUnreachable: false }, email: { blockTypo: false } } };
      expect(verdict(type, 'invalid', reasons, off).blocking, `${type} ${reasons}`).toBe(true);
    }
  });

  it('invalid: free_provider is never the reason shown; no reason at all gives the generic message', () => {
    const cfg = mergeConfig({});
    expect(blockingReasons(verdict('email', 'invalid', ['free_provider', 'no_mx']), 'email', cfg)).toEqual(['no_mx']);
    expect(blockingReasons(verdict('email', 'invalid', []), 'email', cfg)).toEqual(['invalid']);
  });

  it('valid and unknown never block (free_provider is information)', () => {
    expect(verdict('email', 'valid', ['free_provider']).blocking).toBe(false);
    expect(verdict('email', 'unknown', ['no_mx']).blocking).toBe(false);
    expect(verdict('url', 'unknown', []).blocking).toBe(false);
  });

  it('risky defaults: typo and premium rate block; parked, VoIP, unreachable do not', () => {
    expect(verdict('email', 'risky', ['typo_suspected']).blocking).toBe(true);
    expect(verdict('phone', 'risky', ['premium_rate']).blocking).toBe(true);
    for (const [type, r] of [
      ['email', 'parked_domain'],
      ['phone', 'voip'], ['url', 'unreachable'], ['url', 'parked_domain'], ['email', 'free_provider'],
      ['email', 'some_new_reason'],
    ] as [FieldType, string][]) {
      expect(verdict(type, 'risky', [r]).blocking, `${type} ${r}`).toBe(false);
    }
  });

  it('risky: each rule switches its own reason on or off', () => {
    expect(verdict('email', 'risky', ['typo_suspected'], { rules: { email: { blockTypo: false } } }).blocking).toBe(false);
    expect(verdict('phone', 'risky', ['premium_rate'], { rules: { phone: { blockPremiumRate: false } } }).blocking).toBe(false);
    expect(verdict('email', 'risky', ['parked_domain'], { rules: { email: { blockParked: true } } }).blocking).toBe(true);
    expect(verdict('url', 'risky', ['parked_domain'], { rules: { url: { blockParked: true } } }).blocking).toBe(true);
    expect(verdict('phone', 'risky', ['voip'], { rules: { phone: { blockVoip: true } } }).blocking).toBe(true);
    expect(verdict('url', 'risky', ['unreachable'], { rules: { url: { blockUnreachable: true } } }).blocking).toBe(true);
    expect(verdict('email', 'risky', ['some_new_reason'], { rules: { blockRisky: true } }).blocking).toBe(true);
    // blockRisky does not switch on the reasons that have their own rule.
    expect(verdict('email', 'risky', ['parked_domain'], { rules: { blockRisky: true } }).blocking).toBe(false);
    // role / gibberish rules no longer exist (the API never inspects the part before the @):
    // such a reason would be an unknown risky reason, blocked only with blockRisky.
    expect(verdict('email', 'risky', ['role_account'], { rules: { email: { blockRole: true } } as never }).blocking).toBe(false);
    expect(verdict('email', 'risky', ['free_provider'], { rules: { blockRisky: true } }).blocking).toBe(false);
  });

  it('the deprecated blockDisposable / blockFree are ignored: the API status decides', () => {
    const cfg = { rules: { email: { blockDisposable: false, blockFree: true } } };
    expect(verdict('email', 'invalid', ['disposable'], cfg).blocking).toBe(true);
    expect(verdict('email', 'valid', ['free_provider'], cfg).blocking).toBe(false);
  });

  it('URL domain_not_found and email typos follow the API status, not a widget list', () => {
    expect(verdict('url', 'invalid', ['domain_not_found']).blocking).toBe(true);
    expect(verdict('url', 'risky', ['domain_not_found']).blocking).toBe(false); // risky, no rule for it
    expect(verdict('email', 'invalid', ['typo_suspected', 'no_mx'], { rules: { email: { blockTypo: false } } }).blocking).toBe(true);
  });

  it('allowedCountries (a site rule on the API region) makes the field invalid', () => {
    const v = verdict('phone', 'valid', [], { rules: { phone: { allowedCountries: ['nl'] } } }, { region: 'BE' });
    expect(v.status).toBe('invalid');
    expect(v.reasons).toEqual(['country_not_allowed']);
    expect(v.blocking).toBe(true);
  });

  it('monitor mode never blocks', () => {
    expect(verdict('email', 'invalid', ['no_mx'], { mode: 'monitor' }).blocking).toBe(false);
  });
});

describe('data-block', () => {
  it('lists the risky rules that block; every one not listed is off', () => {
    const s = document.createElement('script');
    s.setAttribute('data-block', 'role parked voip disposable free gibberish');
    s.setAttribute('data-allowed-countries', 'nl be');
    const r = mergeConfig(configFromAttributes(s)).rules;
    expect(r.email).toEqual({ blockTypo: false, blockParked: true });
    expect(r.phone).toEqual({ allowedCountries: ['NL', 'BE'], blockVoip: true, blockPremiumRate: false });
    expect(r.url).toEqual({ blockUnreachable: false, blockParked: true });
    expect(r.blockRisky).toBe(false);
  });
  it('without data-block the spec defaults apply', () => {
    const r = mergeConfig(configFromAttributes(document.createElement('script'))).rules;
    expect(r).toEqual({
      email: { blockTypo: true, blockParked: false },
      phone: { allowedCountries: [], blockVoip: false, blockPremiumRate: true },
      url: { blockUnreachable: false, blockParked: false },
      blockRisky: false,
    });
  });
});
