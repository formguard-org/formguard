// IIFE chunk entry: registers the module for loader-iife.ts.
import * as mod from './hints';

const w = window as unknown as { __formguardChunks?: Record<string, unknown> };
(w.__formguardChunks ||= {}).hints = mod;
