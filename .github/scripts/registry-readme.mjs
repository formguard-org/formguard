#!/usr/bin/env node
// Turns a package README into its registry page (npm / PyPI). Run by the release workflows on
// the runner's checkout only, right before packing: the repository keeps the install-from-source
// text, because the registry command only works once the package is published.
//
//   node .github/scripts/registry-readme.mjs README INSTALL_FILE [REPO_DIR]
//
//   README        the package README, rewritten in place
//   INSTALL_FILE  Markdown that replaces the block between `<!-- install:… -->` and
//                 `<!-- /install -->` (inclusive). The block must exist exactly once.
//   REPO_DIR      the package's directory in the repository (e.g. open/server-sdk/node); relative
//                 links and images are made absolute GitHub URLs at the released commit, because
//                 npm and PyPI cannot resolve them. Default: the README's own directory.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, posix, relative } from 'node:path';

const [readme, installFile, repoDirArg] = process.argv.slice(2);
if (!readme || !installFile) {
  console.error('usage: registry-readme.mjs README INSTALL_FILE [REPO_DIR]');
  process.exit(2);
}
const repoDir = (repoDirArg || relative(process.cwd(), dirname(readme)) || '.').split('\\').join('/');
const server = process.env.GITHUB_SERVER_URL || 'https://github.com';
const repo = process.env.GITHUB_REPOSITORY || 'formguard-org/formguard';
const rev = process.env.GITHUB_SHA || 'main';

let text = readFileSync(readme, 'utf8');
const BLOCK = /<!-- install:[a-z-]+ -->\n[\s\S]*?<!-- \/install -->\n?/g;
const found = text.match(BLOCK) || [];
if (found.length !== 1) {
  console.error(`${readme}: expected exactly one <!-- install:… --> block, found ${found.length}`);
  process.exit(1);
}
const install = readFileSync(installFile, 'utf8').replace(/\s*$/, '\n');
text = text.replace(BLOCK, () => install);

// [text](target) and ![alt](target) with a relative target; absolute URLs, anchors, mailto stay.
let n = 0;
text = text.replace(/(!?)\[([^\]\n]*)\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g, (all, bang, label, target, title) => {
  if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(target)) return all;
  const [path, hash = ''] = target.split(/(?=#)/);
  const full = posix.normalize(posix.join(repoDir, path));
  if (full.startsWith('..')) return all;
  n++;
  const kind = bang ? 'raw' : (path.endsWith('/') ? 'tree' : 'blob');
  return `${bang}[${label}](${server}/${repo}/${kind}/${rev}/${full}${hash}${title})`;
});

writeFileSync(readme, text);
console.log(`${readme}: install block replaced, ${n} relative link(s) made absolute (${repo}@${rev})`);
