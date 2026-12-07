// Passwords (v0.5.20). Only a salted scrypt hash is stored, never the password. Checking takes the same time whether or not the
// account exists, so the sign-in form does not reveal which names are taken.
import crypto from 'node:crypto';

// scrypt with N=2^15, r=8, p=3: one of the settings OWASP lists for password storage. The settings are stored with each hash, so they
// can be raised later without breaking existing accounts.
const N_LOG2 = 15, R = 8, P = 3, KEY = 64;
export const PASSWORD_MIN = 10, PASSWORD_MAX = 128;

const derive = (password, salt, nLog2, r, p) => new Promise((resolve, reject) => {
  crypto.scrypt(String(password).normalize('NFKC'), salt, KEY, { N: 2 ** nLog2, r, p, maxmem: 256 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)));
});

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await derive(password, salt, N_LOG2, R, P);
  return `scrypt$${N_LOG2}$${R}$${P}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

// A stored hash to compare against when the account does not exist, so a miss costs the same as a wrong password.
let decoy = null;
const decoyHash = async () => (decoy || (decoy = await hashPassword(crypto.randomBytes(24).toString('hex'))));

export async function verifyPassword(password, stored) {
  const real = typeof stored === 'string' && stored.startsWith('scrypt$');
  const parts = (real ? stored : await decoyHash()).split('$');
  const nLog2 = Number(parts[1]), r = Number(parts[2]), p = Number(parts[3]);
  if (!(nLog2 >= 10 && nLog2 <= 20 && r >= 1 && r <= 16 && p >= 1 && p <= 8)) return false;
  const want = Buffer.from(parts[5] || '', 'base64url');
  const got = await derive(password, Buffer.from(parts[4] || '', 'base64url'), nLog2, r, p);
  return real && want.length === got.length && crypto.timingSafeEqual(want, got);
}

/** Why a password is refused, in plain words, or null when it is acceptable. Length matters most; no mix of symbols is demanded. */
export function passwordProblem(password, displayName = '') {
  const s = String(password);
  if (s.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (s.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  if (new Set(s).size < 4) return 'Use more than a few different characters.';
  const name = String(displayName).trim().toLowerCase();
  if (name.length >= 3 && s.toLowerCase().includes(name)) return 'Do not use your name in the password.';
  return null;
}
