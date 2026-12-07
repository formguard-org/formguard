// Lazy chunk loading. The build swaps the implementation (see build.mjs, "#loader"):
//   ESM  build -> loader-esm.ts  (dynamic import(), bundler code splitting)
//   IIFE build -> loader-iife.ts (injects <script src="formguard.<name>.min.js">)
import type * as PhoneMod from './lazy/phone';
import type * as EmailMod from './lazy/email';

/** A language chunk: visitor messages for one non-English language (open/spec/messages.json). */
export interface LangMod {
  messages: Record<string, string>;
}

export interface Chunks {
  phone: typeof PhoneMod;
  email: typeof EmailMod;
  'lang-nl': LangMod;
  'lang-de': LangMod;
  'lang-fr': LangMod;
  'lang-es': LangMod;
}
export type ChunkName = keyof Chunks;
export type ChunkLoader = <K extends ChunkName>(name: K, base: string) => Promise<Chunks[K]>;
