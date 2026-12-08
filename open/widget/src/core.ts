// Public API shared by the ESM and IIFE entries.
import { VERSION } from './api';
import { mergeConfig } from './config';
import { Controller } from './controller';
import type { ChunkLoader } from './loader';
import { canonicalEmail, emailHash, setShaFallback, valueHash } from './spec';
import type { Config, PartialConfig, ResultDetail } from './types';

export interface FormGuard {
  readonly version: string;
  readonly config: Config;
  /** Check a form (all its fields, plus the API/token) or a single field now. */
  check(target: HTMLFormElement | HTMLInputElement): Promise<ResultDetail[]>;
  /** Re-scan the document (or a subtree) for forms. Runs automatically on DOM changes. */
  scan(root?: ParentNode): void;
  /** Remove all listeners. */
  destroy(): void;
  /** Spec §2/§3 helpers, exposed for integrators and tests. */
  canonicalEmail: typeof canonicalEmail;
  emailHash: typeof emailHash;
  valueHash: typeof valueHash;
}

export function create(loader: ChunkLoader, ...configs: (PartialConfig | undefined)[]): FormGuard {
  const ctl = new Controller(mergeConfig(...configs), loader);
  setShaFallback(() => loader('sha256', ctl.cfg.chunkBase));
  const start = () => ctl.start();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  return {
    version: VERSION,
    get config() {
      return ctl.cfg;
    },
    check: (t) => ctl.check(t),
    scan: (root) => ctl.scan(root),
    destroy: () => {
      document.removeEventListener('DOMContentLoaded', start);
      ctl.stop();
    },
    canonicalEmail,
    emailHash,
    valueHash,
  };
}
