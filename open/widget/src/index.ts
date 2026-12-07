// ESM / npm entry:  import { init } from 'formguard';  init({ siteKey: 'fg_pub_…' });
import { create, type FormGuard } from './core';
import { loadChunk } from '#loader';
import type { PartialConfig } from './types';

export type { FormGuard } from './core';
export type * from './types';
export { canonicalEmail, emailHash, valueHash } from './spec';
export { TOKEN_NAME } from './controller';

/** Start FormGuard on the current document. Call once. */
export function init(config: PartialConfig = {}): FormGuard {
  return create(loadChunk, config);
}
