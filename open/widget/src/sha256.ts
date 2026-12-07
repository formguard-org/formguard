// Synchronous SHA-256 (FIPS 180-4), used only where Web Crypto is unavailable: browsers expose
// crypto.subtle in secure contexts (HTTPS, localhost) only, and many small sites still serve
// forms over plain HTTP. Written from the FIPS 180-4 specification; verified against the spec
// vectors and Node's crypto in test/spec.test.ts.

const K = new Uint32Array(64);
// K[i] = first 32 bits of the fractional parts of the cube roots of the first 64 primes.
(() => {
  let n = 2;
  for (let i = 0; i < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (prime) K[i++] = (Math.cbrt(n) % 1) * 2 ** 32;
  }
})();

export function sha256HexSync(bytes: Uint8Array): string {
  const len = bytes.length;
  const words = ((len + 9 + 63) >> 6) << 4;
  const w = new Uint32Array(words);
  for (let i = 0; i < len; i++) w[i >> 2] |= bytes[i] << (24 - (i & 3) * 8);
  w[len >> 2] |= 0x80 << (24 - (len & 3) * 8);
  w[words - 1] = len * 8; // messages < 512 MB
  w[words - 2] = Math.floor((len * 8) / 2 ** 32);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const m = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < words; off += 16) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) m[i] = w[off + i];
      else {
        const a = m[i - 15], b = m[i - 2];
        m[i] = (rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)) + m[i - 7] + (rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10)) + m[i - 16];
      }
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + m[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  return Array.from(h, (x) => x.toString(16).padStart(8, '0')).join('');
}
