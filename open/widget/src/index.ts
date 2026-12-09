// ESM / npm entry:  import { init } from '@formguard-org/formguard';  init();  (no key needed)
import { create, type FormGuard } from './core';
import { configFromUrl } from './config';
import { loadChunk } from '#loader';
import type { PartialConfig } from './types';

import { setShaFallback } from './spec';

// The standalone hash helpers below also work on plain-HTTP pages (no Web Crypto) before init().
setShaFallback(() => loadChunk('sha256', ''));

export type { FormGuard } from './core';
export type * from './types';
export { canonicalEmail, emailHash, sendableValue, valueHash } from './spec';
export { TOKEN_NAME } from './controller';

/**
 * Start FormGuard on the current document. Call once. A module loaded straight from a URL with
 * the simple settings in its query (`…/esm/index.js?country_code=NL`) applies them on top.
 */
export function init(config: PartialConfig = {}): FormGuard {
  return create(loadChunk, config, configFromUrl(import.meta.url));
}
