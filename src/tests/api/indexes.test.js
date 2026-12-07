// Lookup indexes (migration 7): nothing visible changes, but deleting a game or an account and the per-visit lookups no longer read whole tables.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Db } from '../../server/db.js';
import { MIGRATIONS } from '../../server/migrations.js';
import { createApp } from '../../server/app.js';

const q = (n) => `"${n}"`;
const usingIndex = (db, sql) => db.raw.prepare('EXPLAIN QUERY PLAN ' + sql).all().map((r) => r.detail);

test('every foreign key has an index that starts with its column (so a delete never reads the whole child table)', async () => {
  const app = await createApp({ devAuth: true, samples: true, dbFile: ':memory:', quiet: true, tickMs: 0 });
  try {
    const missing = [];
    const tables = app.db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map((r) => r.name);
    for (const t of tables) {
      const ixs = app.db.all(`PRAGMA index_list(${q(t)})`).map((ix) => app.db.all(`PRAGMA index_info(${q(ix.name)})`).map((c) => c.name));
      const fks = new Map();
      for (const fk of app.db.all(`PRAGMA foreign_key_list(${q(t)})`)) { if (!fks.has(fk.id)) fks.set(fk.id, []); fks.get(fk.id)[fk.seq] = fk.from; }
      for (const cols of fks.values()) if (!ixs.some((ix) => cols.every((c, i) => ix[i] === c))) missing.push(`${t}(${cols.join(', ')})`);
    }
    assert.deepEqual(missing, [], 'a new foreign key needs an index in the same migration');
  } finally { await app.close(); }
});

test('the per-visit lookups use an index', async () => {
  const app = await createApp({ devAuth: true, samples: true, dbFile: ':memory:', quiet: true, tickMs: 0 });
  try {
    const cases = {
      'a token owned by a player at a table': 'SELECT * FROM table_tokens WHERE game_id = ? AND owner_id = ?',
      'the table a character sits at': 'SELECT 1 FROM game_members WHERE character_id = ?',
      'a game master’s games': 'SELECT * FROM games WHERE gm_id = ?',
      'a player’s invitations': "SELECT * FROM invitations WHERE to_id = ? AND status = 'pending'",
      'the moderator queue by status': "SELECT * FROM reports WHERE status = 'Received' AND type = 'x' ORDER BY n DESC",
      'the recaps of a game': 'SELECT * FROM recaps WHERE game_id = ? ORDER BY n DESC, at DESC LIMIT 100',
      'safety notes of a game': 'SELECT * FROM safety_notes WHERE game_id = ? ORDER BY at DESC LIMIT 100',
      'sign-in records of an account': 'SELECT provider FROM identities WHERE user_id = ?',
    };
    for (const [what, sql] of Object.entries(cases)) {
      const plan = usingIndex(app.db, sql).join(' | ');
      assert.match(plan, /USING (COVERING )?INDEX/, `${what}: ${plan}`);
      assert.doesNotMatch(plan, /^SCAN /, `${what}: ${plan}`);
    }
  } finally { await app.close(); }
});

test('an existing database gets the indexes on update, keeps every row, and the update can be repeated safely', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvtt-ix-'));
  try {
    const file = path.join(dir, 'old.db');
    const old = new Db(file);
    old.migrate({ migrations: MIGRATIONS.slice(0, 6) });
    old.run("INSERT INTO users (id, display_name, name_key, created_at) VALUES ('u1', 'Old', 'old', 1)");
    const before = old.get('SELECT COUNT(*) AS n FROM sqlite_master WHERE type = ?', 'index').n;
    old.close();
    const db = new Db(file);
    const applied = db.migrate({ backupDir: path.join(dir, 'bk') });
    assert.deepEqual(applied, [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28]);   // 8 test mode, 9 map size, 10 homebrew and social, 11 world maps and permanent death, 14 table layouts (0.4.0), 15 web editor pages, menu and site polls (0.4.2), 16 staff roles and moderation (0.4.3)
    const after = db.get('SELECT COUNT(*) AS n FROM sqlite_master WHERE type = ?', 'index').n;
    assert.ok(after > before + 20, `${before} -> ${after} indexes`);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM users').n, 1, 'rows are untouched');
    assert.equal(db.quickCheck().length, 0);
    // running the body of the update a second time changes nothing and does not fail
    assert.doesNotThrow(() => MIGRATIONS[6].up(db));
    assert.equal(db.get('SELECT COUNT(*) AS n FROM sqlite_master WHERE type = ?', 'index').n, after);
    db.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
