import type { ChunkLoader, ChunkName, Chunks } from './loader';

// Literal import() paths so bundlers can split each chunk.
const CHUNKS: Record<ChunkName, () => Promise<unknown>> = {
  phone: () => import('./lazy/phone'),
  email: () => import('./lazy/email'),
  'lang-nl': () => import('./generated/messages.nl'),
  'lang-de': () => import('./generated/messages.de'),
  'lang-fr': () => import('./generated/messages.fr'),
  'lang-es': () => import('./generated/messages.es'),
};

export const loadChunk: ChunkLoader = (name) => CHUNKS[name]() as Promise<Chunks[typeof name]>;
