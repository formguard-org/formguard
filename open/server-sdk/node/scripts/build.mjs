// Build: ESM + CJS via tsc.
// Usage: node scripts/build.mjs   (run from open/server-sdk/node; needs devDependencies)
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync, chmodSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
rmSync(join(root, 'dist'), { recursive: true, force: true });
execFileSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.json')], { stdio: 'inherit' });
execFileSync(process.execPath, [tsc, '-p', join(root, 'tsconfig.cjs.json')], { stdio: 'inherit' });

// CJS: mark the folder as CommonJS; import.meta is ESM-only, so here.js uses __dirname.
writeFileSync(join(root, 'dist/cjs/package.json'), '{"type": "commonjs"}\n');
writeFileSync(join(root, 'dist/cjs/here.js'),
  '"use strict";\nObject.defineProperty(exports, "__esModule", { value: true });\nexports.HERE = __dirname;\n');
chmodSync(join(root, 'dist/esm/cli.js'), 0o755);

console.log('built dist/esm, dist/cjs');
