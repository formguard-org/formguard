// Build: ESM + CJS via tsc, then copy the open lists (open/lists/*.txt|json) into dist/lists.
// Usage: node scripts/build.mjs   (run from open/server-sdk/node; needs devDependencies)
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync, chmodSync, existsSync } from 'node:fs';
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

// Lists: FORMGUARD_LISTS_DIR overrides the source (default: the repository's open/lists).
const src = process.env.FORMGUARD_LISTS_DIR || join(root, '..', '..', 'lists');
const dst = join(root, 'dist', 'lists');
mkdirSync(dst, { recursive: true });
let n = 0;
if (existsSync(src)) {
  for (const f of readdirSync(src)) {
    if (/\.(txt|json)$/.test(f)) {
      copyFileSync(join(src, f), join(dst, f));
      n++;
    }
  }
}
console.log(`built dist/esm, dist/cjs; copied ${n} list files from ${src}`);
if (n === 0) console.warn('warning: no lists copied — local list checks will be empty');
