// One line is a complete install (no key, no backend):
//   <script src="https://formguard.org/v1/formguard.min.js" defer></script>
//
// Config sources, later wins: defaults < data- attributes on the script tag < window.formguard
// (a plain object set before the script loads) < the script URL's own query
// (`formguard.min.js?country_code=NL,BE&business_email=1&disposable_email=1`, config.ts
// simpleSettings()). window.formguard is then replaced by the API.
import { create, type FormGuard } from './core';
import { configFromAttributes, configFromUrl } from './config';
import { loadChunk } from '#loader';
import type { PartialConfig } from './types';

declare global {
  interface Window {
    formguard?: FormGuard | PartialConfig;
  }
}

/** Where the lazy chunks live when the script's own URL is unknown. */
const CDN = 'https://formguard.org/v1/';

(() => {
  const existing = window.formguard;
  if (existing && typeof (existing as FormGuard).check === 'function') return; // loaded twice
  const script = (document.currentScript as HTMLScriptElement | null) ||
    (document.querySelector('script[src*="formguard"]') as HTMLScriptElement | null);
  const attrs = configFromAttributes(script);
  // Lazy chunks live next to this file unless configured otherwise.
  const base = script && script.src ? script.src.replace(/[^/]*(?:[?#].*)?$/, '') : CDN;
  window.formguard = create(loadChunk, { chunkBase: base }, attrs, existing as PartialConfig | undefined, configFromUrl(script && script.src));
})();
