// Site rules: which of the API's reasons block a submission — the one blocking table of
// open/spec/README.md §5. The SDK keeps no list of "hard" reasons of its
// own; the decision is driven by the API's status, exactly as the browser script does it
// (open/widget/src/verdict.ts blockingReasons()/riskyRule(), defaults from
// open/widget/src/config.ts defaults()); ported from open/server-sdk/python/src/formguard_verify/policy.py:
//
//  - `invalid` always blocks, for all its reasons except the informational `free_provider` and `typo_confirmed`
//    (no reason given: `invalid`);
//  - `risky` blocks for the reasons whose site rule is on; a risky reason not in the table
//    (added later) blocks only with blockRisky; `free_provider` and `typo_confirmed` never block;
//  - `valid` and `unknown` never block.
//
// Unknown rule names (also the v1 blockRole / blockGibberish, removed with their reasons) are
// accepted and ignored.

export interface PolicyRules {
  /** Block a suspected provider typo (default on). The browser script's name. */
  blockTypo?: boolean;
  /** Older name of blockTypo; the same rule. */
  blockTypos?: boolean;
  blockPremiumRate?: boolean;
  blockParked?: boolean;
  blockVoip?: boolean;
  blockUnreachable?: boolean;
  blockRisky?: boolean;
}

/** The rule names as stored (blockTypo is stored as blockTypos). */
export type PolicyRuleName = Exclude<keyof PolicyRules, 'blockTypo'>;

/** Risky reasons and their rules per field type (spec §5 table). */
export const RULED: Readonly<Record<string, Readonly<Record<string, PolicyRuleName>>>> = {
  email: { typo_suspected: 'blockTypos', parked_domain: 'blockParked' },
  phone: { premium_rate: 'blockPremiumRate', voip: 'blockVoip' },
  url: { unreachable: 'blockUnreachable', parked_domain: 'blockParked' },
};

/** Spec §5 defaults (the same as the widget's). */
export const DEFAULT_RULES: Readonly<Record<PolicyRuleName, boolean>> = {
  blockTypos: true,
  blockPremiumRate: true,
  blockParked: false,
  blockVoip: false,
  blockUnreachable: false,
  blockRisky: false,
};

const ALIASES: Record<string, PolicyRuleName> = { blockTypo: 'blockTypos' }; // the widget's name
const INFORMATIONAL = ['free_provider', 'typo_confirmed'];

export class Policy {
  readonly rules: Record<PolicyRuleName, boolean>;

  /** @param rules overrides of DEFAULT_RULES (camelCase, or the PHP/Python snake_case names) */
  constructor(rules: PolicyRules | Record<string, unknown> = {}) {
    const r: Record<string, boolean> = { ...DEFAULT_RULES };
    for (const [k, v] of Object.entries(rules)) {
      let key = k.includes('_') ? k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()) : k;
      key = ALIASES[key] ?? key;
      if (Object.prototype.hasOwnProperty.call(DEFAULT_RULES, key) && v !== undefined && v !== null) r[key] = Boolean(v);
    }
    this.rules = r as Record<PolicyRuleName, boolean>;
  }

  rule(name: keyof PolicyRules): boolean {
    return this.rules[ALIASES[name] ?? (name as PolicyRuleName)];
  }

  /** Reasons that block (empty = accept), from the API's status and reasons for a field. */
  blocking(type: string, reasons: string[], apiStatus: string | null = null): string[] {
    if (apiStatus === 'invalid') {
      const out = reasons.filter((r) => !INFORMATIONAL.includes(r));
      return out.length ? [...new Set(out)] : ['invalid'];
    }
    if (apiStatus === 'risky') {
      const table = Object.prototype.hasOwnProperty.call(RULED, type) ? RULED[type] : {};
      const out = reasons.filter((r) => !INFORMATIONAL.includes(r)
        && this.rule(Object.prototype.hasOwnProperty.call(table, r) ? table[r] : 'blockRisky'));
      return [...new Set(out)];
    }
    return []; // valid, unknown (§5: never blocks)
  }
}
