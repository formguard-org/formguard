import { generateKeyPairSync, sign } from 'node:crypto';

export function keypair() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return { privateKey, publicKey, x: publicKey.export({ format: 'jwk' }).x };
}

/** Sign a payload object the way the FormGuard API signs verdict tokens (spec §6). */
export function signToken(payload, privateKey) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  return body.toString('base64url') + '.' + sign(null, body, privateKey).toString('base64url');
}

export const FIXTURE_LISTS = new URL('./fixtures/lists', import.meta.url).pathname;
