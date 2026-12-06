// Leveling on the server: the ledger of what has been paid for, applying a level-up to a saved character, and telling a GM when a sheet runs ahead of its grants.
//
// The ledger (`lv`, inside the character data) is only ever moved by server code: creation, grants, level-ups, IP spending, a new arc, and a GM accepting edits.
// A player's direct sheet edits (PATCH, a re-import) never touch it, which is exactly how `audit` notices EXP, IP or class levels nobody granted.
import { parseJson, jstr, iso } from './lib/util.js';
import { notify } from './common.js';
import { builderDataset } from './routes/builder.js';
import * as LU from '../public/js/rules/levelup.js';
import { audit, auditText } from '../public/js/rules/levelup.js';

export const dataset = () => builderDataset();

export const ensureLedger = LU.ensureLedger;
/** Move the ledger with a grant. Call BEFORE changing the sheet so a first-time baseline is the pre-grant state. */
export function ledgerGrant(d, exp, ip) { ensureLedger(d); d.lv.exp += exp; d.lv.ip += ip; return d; }
export function ledgerSpendIp(d, n) { ensureLedger(d); d.lv.ip -= n; return d; }
export function ledgerClearIp(d) { ensureLedger(d); d.lv.ip = 0; return d; }

// Applying a checked level-up is shared code (public/js/rules/levelup.js) so the single-file prototype runs exactly the same thing.
export const applyBuild = (d, base, next, p) => LU.applyBuild(dataset(), d, base, next, p);
export const applySheet = (d, req, p) => LU.applySheet(dataset(), d, req, p);

/** The game tables a character sits at as a player. */
export const seatsOf = (db, charId) => db.all("SELECT m.game_id, m.user_id, g.gm_id, g.name AS gname FROM game_members m JOIN games g ON g.id = m.game_id WHERE m.character_id = ? AND m.role = 'player'", charId);

const overKey = (a) => (a.over ? `${a.exp}/${a.ip}/${a.caps.join('|')}` : '');
/**
 * Tell the GM of every table this character sits at when its sheet is ahead of what was granted. A notice is sent when the amount changes,
 * not on every save, and the memory clears when the sheet is back in line. Returns the audit result.
 */
export function reportOver(app, charId) {
  const db = app.db; const D = dataset();
  const row = db.get('SELECT * FROM characters WHERE id = ?', charId); if (!row) return null;
  const d = parseJson(row.data, {}); const a = audit(d, D);
  for (const s of seatsOf(db, charId)) {
    const doc = db.get("SELECT data FROM game_docs WHERE game_id = ? AND kind = 'leveling'", s.game_id); const seen = doc ? parseJson(doc.data, {}) : {};
    const key = overKey(a);
    if ((seen[charId] || '') === key) continue;
    if (key) seen[charId] = key; else delete seen[charId];
    db.run("INSERT INTO game_docs (game_id, kind, data, updated_at) VALUES (?,'leveling',?,?) ON CONFLICT(game_id, kind) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at", s.game_id, jstr(seen), app.clock.now());
    if (key) {
      const who = db.get('SELECT display_name FROM users WHERE id = ?', s.user_id);
      notify(app, s.gm_id, 'game', `${row.name}${who ? ` (${who.display_name})` : ''} is ahead of what you granted at "${s.gname}": ${auditText(a)}.`, { gameId: s.game_id, pref: 'awards', ref: { type: 'character', id: charId }, href: `#/room/${s.game_id}` });
    }
  }
  void iso;
  return a;
}
