import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: { alias: { '#loader': fileURLToPath(new URL('./src/loader-esm.ts', import.meta.url)) } },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Shared server: keep it to a couple of workers.
    maxWorkers: 2,
    testTimeout: 30000,
  },
});
