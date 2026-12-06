import crypto from 'node:crypto';

export const newId = (prefix, bytes = 6) => `${prefix}_${crypto.randomBytes(bytes).toString('hex')}`;
export const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());
export const parseJson = (s, fallback = null) => { if (s == null) return fallback; try { return JSON.parse(s); } catch { return fallback; } };
export const jstr = (o) => JSON.stringify(o);
export const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
export const safeEq = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
// Server clock with a dev-only offset (drives scheduled publishes, banner windows, "simulate a day").
export class Clock {
  constructor() { this.offset = 0; }
  now() { return Date.now() + this.offset; }
  advance(ms) { this.offset += ms; }
  reset() { this.offset = 0; }
}
// Display-name identity. Two names that read the same must have the same key, so "Mara", "Ｍａｒａ" and "Mаra" (Cyrillic а) collide.
const FOLD = {
  // Cyrillic look-alikes
  'а': 'a', 'в': 'b', 'е': 'e', 'ё': 'e', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c', 'т': 't', 'у': 'y', 'х': 'x', 'і': 'i', 'ї': 'i', 'ј': 'j', 'ѕ': 's', 'ԁ': 'd', 'ԛ': 'q', 'ԝ': 'w', 'һ': 'h', 'ӏ': 'l', 'ь': 'b', 'џ': 'u',
  // Greek look-alikes
  'α': 'a', 'β': 'b', 'γ': 'y', 'ε': 'e', 'η': 'n', 'ι': 'i', 'κ': 'k', 'μ': 'u', 'ν': 'v', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x', 'ω': 'w',
  // Latin look-alikes and digits that stand in for letters
  'ı': 'i', 'ɡ': 'g', 'ɑ': 'a', 'ʀ': 'r', 'ꓲ': 'l', '0': 'o', '1': 'l',
};
export const nameKey = (s) => {
  const base = String(s).normalize('NFKC').replace(/[\p{M}\u200B-\u200F\u2060\uFEFF\u00AD]/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
  let out = '';
  for (const ch of base) out += FOLD[ch] || ch;
  return out;
};
// Mixed-script names are where impersonation lives (a Latin name with one Cyrillic letter). Pure single-script names are fine.
export const nameProblem = (s) => {
  const t = String(s).normalize('NFKC');
  const latin = /\p{Script=Latin}/u.test(t); const cyr = /\p{Script=Cyrillic}/u.test(t); const grk = /\p{Script=Greek}/u.test(t);
  if ((latin && cyr) || (latin && grk) || (cyr && grk)) return 'must not mix writing systems (for example Latin and Cyrillic letters)';
  return null;
};
export const randInt = (min, max) => crypto.randomInt(min, max + 1); // inclusive
export const pick = (arr) => arr[crypto.randomInt(0, arr.length)];
export const inviteCode = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 10; i++) s += A[crypto.randomInt(0, A.length)]; return s; };
