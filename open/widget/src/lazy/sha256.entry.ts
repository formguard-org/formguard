// IIFE chunk entry: registers the SHA-256 fallback for loader-iife.ts (pages without Web Crypto).
import * as mod from '../sha256';

const w = window as unknown as { __formguardChunks?: Record<string, unknown> };
(w.__formguardChunks ||= {}).sha256 = mod;
