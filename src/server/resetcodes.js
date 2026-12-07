// Getting back into an account without email (v0.5.21). Two kinds of code, both 20 random characters, both stored only as a hash:
//  - a recovery code, one per account, shown once to its owner when the account is made (and again when they ask for a new one);
//  - a reset code, made for one account by an Admin or by whoever runs the server, good once and for a limited time.
// Either one, with the account's name, lets its holder choose a new password. Nobody ever sees or chooses another person's password.
import { sha256, newId, inviteCode, safeEq } from './lib/util.js';

export const RESET_HOURS = 24;
const group = () => inviteCode().slice(0, 5);
export const newCode = () => `${group()}-${group()}-${group()}-${group()}`;
export const tidy = (s) => String(s || '').trim().toUpperCase().replace(/\s+/g, '');
const hashOf = (code) => sha256(`lvtt-code:${tidy(code)}`);

/** A new recovery code for the account, replacing any older one. Returns the code; only its hash is kept. */
export function setRecoveryCode(db, userId, now) {
  const code = newCode();
  db.run('INSERT INTO recovery_codes (user_id, hash, created_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET hash = excluded.hash, created_at = excluded.created_at', userId, hashOf(code), now);
  return code;
}

/** A one-time reset code for the account. Older ones for the same account stop working. */
export function makeResetCode(db, userId, madeBy, now, hours = RESET_HOURS) {
  const code = newCode(); const expiresAt = now + hours * 3600000;
  db.run('DELETE FROM reset_codes WHERE user_id = ? OR expires_at <= ?', userId, now);
  db.run('INSERT INTO reset_codes (id, user_id, hash, made_by, created_at, expires_at) VALUES (?,?,?,?,?,?)', newId('rst'), userId, hashOf(code), madeBy, now, expiresAt);
  return { code, expiresAt };
}

/** Does this code open this account right now? Every stored hash is compared, so the answer takes the same work either way. */
export function codeOpens(db, userId, code, now) {
  const h = hashOf(code); let ok = false;
  const rec = userId ? db.get('SELECT hash FROM recovery_codes WHERE user_id = ?', userId) : null;
  if (safeEq(h, rec ? rec.hash : sha256('none'))) ok = true;
  for (const r of userId ? db.all('SELECT hash FROM reset_codes WHERE user_id = ? AND expires_at > ?', userId, now) : []) if (safeEq(h, r.hash)) ok = true;
  return ok;
}

/** After a reset: every reset code for the account is spent. The caller issues a fresh recovery code. */
export const spendCodes = (db, userId) => { db.run('DELETE FROM reset_codes WHERE user_id = ?', userId); };
