// Directory of this compiled module. The CJS build replaces this file with
// `exports.HERE = __dirname` (scripts/postbuild.mjs), since import.meta is ESM-only.
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// @ts-ignore -- import.meta is valid in the ESM build; the CJS output of this file is replaced.
export const HERE: string = dirname(fileURLToPath(import.meta.url));
