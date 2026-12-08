import type { ChunkLoader, Chunks } from './loader';

type Registry = Partial<Chunks>;
const w = window as unknown as { __formguardChunks?: Registry };

export const loadChunk: ChunkLoader = (name, base) =>
  new Promise((resolve, reject) => {
    const have = w.__formguardChunks && w.__formguardChunks[name];
    if (have) return resolve(have as Chunks[typeof name]);
    const s = document.createElement('script');
    s.src = base + 'formguard.' + name + '.min.js';
    s.async = true;
    s.referrerPolicy = 'origin'; // never the full page address (its query may hold personal data)
    const cur = document.querySelector('script[src*="formguard"][nonce]') as HTMLScriptElement | null;
    if (cur && cur.nonce) s.nonce = cur.nonce;
    s.onload = () => {
      const mod = w.__formguardChunks && w.__formguardChunks[name];
      if (mod) resolve(mod as Chunks[typeof name]);
      else reject(new Error('formguard: chunk ' + name + ' did not register'));
    };
    s.onerror = () => reject(new Error('formguard: could not load chunk ' + name));
    document.head.appendChild(s);
  });
