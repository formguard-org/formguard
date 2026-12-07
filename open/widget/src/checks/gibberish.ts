// Cheap, conservative "keyboard mash" heuristic for email local parts and names.
//
// It only ever judges Latin-script letters: strings containing any other script (Cyrillic,
// CJK, Arabic, …) are never flagged, and anything shorter than 6 letters is never flagged,
// so real short names ("Li", "Ng", "Ota") pass. The result is "risky", never "invalid".

const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'azertyuiop', 'qwertzuiop', '1234567890'];
const VOWELS = /[aeiouy]/;

function hasKeyboardRun(s: string, len: number): boolean {
  for (const row of KEYBOARD_ROWS) {
    for (let i = 0; i + len <= row.length; i++) {
      const run = row.slice(i, i + len);
      if (s.includes(run) || s.includes([...run].reverse().join(''))) return true;
    }
  }
  return false;
}

/** True when `s` looks like random typing. */
export function isGibberish(input: string): boolean {
  const lower = input.toLowerCase();
  // Any non-Latin letter: do not judge.
  if (/(?!\p{Script=Latin})\p{L}/u.test(lower)) return false;
  // Strip accents so "é" counts as a vowel, then keep letters only.
  const letters = lower.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}]/gu, '');
  if (letters.length < 6) return false;
  // Same character 4+ times in a row ("aaaa").
  if (/(\p{L})\1{3,}/u.test(letters)) return true;
  // A 5-key run on a keyboard row ("asdfg", "qwert").
  if (hasKeyboardRun(letters, 5)) return true;
  const vowels = [...letters].filter((c) => VOWELS.test(c)).length;
  // Long strings with no or almost no vowels: "xkqzvbnrt". Initials glued to a surname
  // ("mrschmidt", 1 vowel in 9) must pass, hence the high length floor for the ratio rule.
  if ((letters.length >= 8 && vowels === 0) || (letters.length >= 12 && vowels / letters.length < 0.1)) return true;
  // 9+ consonants in a row (German "angstschweiss" has 8: n-g-s-t-s-c-h-w).
  if (/[^aeiouy]{9,}/.test(letters)) return true;
  // The same 2–3 letter chunk repeated 3+ times: "dfgdfgdfg", "asasas".
  if (/(\p{L}{2,3})\1{2,}/u.test(letters)) return true;
  return false;
}
