// <script src=".../formguard.min.js" data-site-key="fg_pub_…" async></script>
//
// Config sources, later wins: defaults < data- attributes on the script tag < window.formguard
// (a plain object set before the script loads). window.formguard is then replaced by the API.
import { create, type FormGuard } from './core';
import { configFromAttributes } from './config';
import { loadChunk } from '#loader';
import type { PartialConfig } from './types';

declare global {
  interface Window {
    formguard?: FormGuard | PartialConfig;
  }
}

(() => {
  const existing = window.formguard;
  if (existing && typeof (existing as FormGuard).check === 'function') return; // loaded twice
  const script = (document.currentScript as HTMLScriptElement | null) ||
    (document.querySelector('script[src*="formguard"][data-site-key]') as HTMLScriptElement | null);
  const attrs = configFromAttributes(script);
  // Lazy chunks live next to this file unless configured otherwise.
  const base = script && script.src ? script.src.replace(/[^/]*(?:[?#].*)?$/, '') : '';
  window.formguard = create(loadChunk, { chunkBase: base }, attrs, existing as PartialConfig | undefined);
})();
