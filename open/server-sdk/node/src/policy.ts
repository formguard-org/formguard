// Site rules: which reasons block a submission.
//
// Ported from open/server-sdk/php/src/Policy.php (HARD, RULED, DEFAULTS, blocking()).
// The same rules apply to local results and to API verdicts carried in a token, so a site that
// does not block free-mail providers is not overruled by an API verdict.
//
//  - hard: the value is unusable (syntax, unparseable, domain_not_found, ...) — always blocks
//  - ruled: blocks only when the matching rule is on (disposable, role_account, ...)
//  - other API reasons: block when the API status is `invalid`, or `risky` with blockRisky

export const HARD: Readonly<Record<string, readonly string[]>> = {
  email: ['syntax', 'domain_not_found', 'no_mx', 'null_mx'],
  phone: ['unparseable', 'invalid_for_region', 'too_short', 'too_long', 'country_not_allowed'],
  url: ['syntax', 'unsupported_scheme', 'domain_not_found', 'private_address'],
};

export interface PolicyRules {
  blockDisposable?: boolean;
  blockRole?: boolean;
  blockFree?: boolean;
  blockTypos?: boolean;
  blockVoip?: boolean;
  blockPremiumRate?: boolean;
  blockParked?: boolean;
  blockGibberish?: boolean;
  blockUnreachable?: boolean;
  blockRisky?: boolean;
}

/** reason => rule name */
export const RULED: Readonly<Record<string, keyof PolicyRules>> = {
  disposable: 'blockDisposable',
  role_account: 'blockRole',
  free_provider: 'blockFree',
  typo_suspected: 'blockTypos',
  voip: 'blockVoip',
  premium_rate: 'blockPremiumRate',
  parked_domain: 'blockParked',
  gibberish: 'blockGibberish',
  unreachable: 'blockUnreachable',
};

export const DEFAULT_RULES: Readonly<Required<PolicyRules>> = {
  blockDisposable: true,
  blockRole: false,
  blockFree: false,
  blockTypos: true,
  blockVoip: false,
  blockPremiumRate: true,
  blockParked: false,
  blockGibberish: false,
  blockUnreachable: false,
  blockRisky: false,
};

export class Policy {
  readonly rules: Required<PolicyRules>;

  /** @param rules overrides of DEFAULT_RULES (camelCase, or the PHP/Python snake_case names) */
  constructor(rules: PolicyRules | Record<string, unknown> = {}) {
    const r: Record<string, boolean> = { ...DEFAULT_RULES };
    for (const [k, v] of Object.entries(rules)) {
      const key = k.includes('_') ? k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()) : k;
      if (key in DEFAULT_RULES && v !== undefined) r[key] = Boolean(v);
    }
    this.rules = r as Required<PolicyRules>;
  }

  rule(name: keyof PolicyRules): boolean {
    return this.rules[name];
  }

  /**
   * Reasons that block, given the field type, reason codes and (optional) API status.
   * @param details local check details (typo_source)
   * @returns blocking reasons, empty = accept
   */
  blocking(type: string, reasons: string[], apiStatus: string | null = null, details: Record<string, string> = {}): string[] {
    if (apiStatus === 'unknown') return []; // §5: unknown never blocks
    const hard = HARD[type] ?? [];
    let out: string[] = [];
    const unclassified: string[] = [];
    for (const reason of reasons) {
      if (hard.includes(reason)) {
        out.push(reason);
      } else if (Object.prototype.hasOwnProperty.call(RULED, reason)) {
        // Edit-distance typo guesses are suggestions only; only typo-map hits block.
        if (reason === 'typo_suspected' && (details.typo_source ?? 'map') !== 'map') continue;
        if (this.rule(RULED[reason])) out.push(reason);
      } else {
        unclassified.push(reason);
      }
    }
    if (apiStatus === 'invalid' || (apiStatus === 'risky' && this.rule('blockRisky'))) {
      out = out.concat(unclassified);
      if (!out.length && apiStatus === 'invalid' && !reasons.length) out.push('invalid');
    }
    return [...new Set(out)];
  }
}
