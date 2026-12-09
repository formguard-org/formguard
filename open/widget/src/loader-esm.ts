import type { ChunkLoader, ChunkName, Chunks } from './loader';

// Literal import() paths so bundlers can split each chunk. One line per language in
// open/spec/messages.json (test/messages.test.ts checks that none is missing).
const CHUNKS: Record<string, () => Promise<unknown>> = {
  debug: () => import('./lazy/debug'),
  hints: () => import('./lazy/hints'),
  labels: () => import('./lazy/labels'),
  sha256: () => import('./sha256'),
  site: () => import('./lazy/site'),
  syntax: () => import('./lazy/syntax'),
  'lang-nl': () => import('./generated/messages.nl'),
  'lang-de': () => import('./generated/messages.de'),
  'lang-fr': () => import('./generated/messages.fr'),
  'lang-es': () => import('./generated/messages.es'),
  'lang-it': () => import('./generated/messages.it'),
  'lang-pt': () => import('./generated/messages.pt'),
  'lang-pl': () => import('./generated/messages.pl'),
  'lang-sv': () => import('./generated/messages.sv'),
  'lang-da': () => import('./generated/messages.da'),
  'lang-nb': () => import('./generated/messages.nb'),
  'lang-fi': () => import('./generated/messages.fi'),
  'lang-cs': () => import('./generated/messages.cs'),
};

export const loadChunk: ChunkLoader = <K extends ChunkName>(name: K) => CHUNKS[name]() as Promise<Chunks[K]>;
