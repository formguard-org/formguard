// Lazy chunk loading. The build swaps the implementation (see build.mjs, "#loader"):
//   ESM  build -> loader-esm.ts  (dynamic import(), bundler code splitting)
//   IIFE build -> loader-iife.ts (injects <script src="formguard.<name>.min.js">)
import type * as DebugMod from './lazy/debug';

/** A language chunk: visitor messages for one non-English language (open/spec/messages.json). */
export interface LangMod {
  messages: Record<string, string>;
}

export interface Chunks {
  debug: typeof DebugMod;
  [lang: `lang-${string}`]: LangMod;
}
export type ChunkName = keyof Chunks & string;
export type ChunkLoader = <K extends ChunkName>(name: K, base: string) => Promise<Chunks[K]>;
