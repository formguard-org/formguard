// Local-only name heuristics (spec §5 "name"): contains_url, profanity, gibberish, too_short.
// Names are never sent to the API.
import { pyTrim } from '../spec';
import { isGibberish } from './gibberish';

// Deliberately small and whole-word only, to avoid the Scunthorpe problem. Words that are
// also ordinary words or surnames in some language are left out.
const PROFANITY = new Set(
  ('fuck fucker fucking motherfucker shit bullshit cunt asshole bitch dickhead wanker twat ' +
    'arschloch wichser fotze hurensohn klootzak kutwijf connard salope encule enculé pendejo ' +
    'gilipollas hijoputa cabron cabrón puta').split(' '),
);

const URLISH = /(?:https?:\/\/|www\.|\b[\p{L}\p{N}-]+\.(?:com|net|org|info|biz|ru|xyz|top|io|co|online|site|shop|club|link|click)\b)/iu;

export function checkNameLocal(raw: string): string[] {
  const s = pyTrim(raw);
  if (!s) return [];
  if (URLISH.test(s)) return ['contains_url'];
  const reasons: string[] = [];
  const letters = s.replace(/[^\p{L}]/gu, '');
  // One letter is not a name. Two letters can be (Li, Ng, Bo).
  if ([...letters].length < 2) reasons.push('too_short');
  const words = s.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  if (words.some((w) => PROFANITY.has(w))) reasons.push('profanity');
  // Digits in a name are almost always junk; three or more are treated as gibberish.
  if ((s.match(/\p{N}/gu) || []).length >= 3 || words.some(isGibberish)) reasons.push('gibberish');
  return reasons;
}
