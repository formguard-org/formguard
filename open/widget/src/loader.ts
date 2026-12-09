// Lazy chunk loading. The build swaps the implementation (see build.mjs, "#loader"):
//   ESM  build -> loader-esm.ts  (dynamic import(), bundler code splitting)
//   IIFE build -> loader-iife.ts (injects <script src="formguard.<name>.min.js">)
import type * as DebugMod from './lazy/debug';
import type * as HintsMod from './lazy/hints';
import type * as LabelsMod from './lazy/labels';
import type * as ShaMod from './sha256';
import type * as SiteMod from './lazy/site';
import type * as SyntaxMod from './lazy/syntax';

/** A language chunk: visitor messages for one non-English language (open/spec/messages.json). */
export interface LangMod {
  messages: Record<string, string>;
}

export interface Chunks {
  debug: typeof DebugMod;
  hints: typeof HintsMod;
  labels: typeof LabelsMod;
  sha256: typeof ShaMod;
  site: typeof SiteMod;
  syntax: typeof SyntaxMod;
  [lang: `lang-${string}`]: LangMod;
}
export type ChunkName = keyof Chunks & string;
export type ChunkLoader = <K extends ChunkName>(name: K, base: string) => Promise<Chunks[K]>;
