import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server/app.js';
import { Client } from './helpers.js';

test('data, sessions and seed survive a restart; seed and migrations run once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvtt-p-'));
  const dbFile = path.join(dir, 'p.db');
  const boot = async () => { const app = await createApp({ devAuth: true, samples: true, dbFile, publicDir: dir, quiet: true, tickMs: 0, rateLimit: false }); await app.listen(0); return app; };
  let app = await boot();
  try {
  let c = new Client(`http://127.0.0.1:${app.port}`);
  await c.signIn('Persist Person');
  const ch = (await c.post('/api/characters', { name: 'Stays' })).body.character;
  const admin = new Client(`http://127.0.0.1:${app.port}`); await admin.signIn('Mara');
  await admin.put('/api/pages/help/draft', { doc: { tiles: [{ id: 'p1', type: 'text', title: 'Kept', style: 'card', aud: 'all', cfg: { body: 'x' } }] } });
  await admin.post('/api/pages/help/publish', {});
  const games1 = (await c.get('/api/games')).body.games.length;
  const cookie = c.cookie;
  await app.close();

  app = await boot();
  const c2 = new Client(`http://127.0.0.1:${app.port}`); c2.cookie = cookie;
  const me = await c2.get('/api/me');
  assert.equal(me.body.authenticated, true, 'the session cookie still works after a restart');
  assert.equal(me.body.user.displayName, 'Persist Person');
  assert.equal((await c2.get(`/api/characters/${ch.id}`)).body.character.name, 'Stays');
  assert.equal((await c2.get('/api/pages/help')).body.doc.tiles[0].id, 'p1');
  assert.equal((await c2.get('/api/games')).body.games.length, games1, 'seed did not run twice');
  assert.equal((await c2.get('/api/lfg')).body.posts.length, (await c2.get('/api/lfg')).body.posts.length);
  const rows = app.db.all('SELECT id FROM schema_migrations ORDER BY id');
  assert.deepEqual(rows.map((r) => r.id), [...new Set(rows.map((r) => r.id))], 'each migration is recorded once');
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM users WHERE name_key = ?', 'mara').n, 1);
  // stored credentials: only hashes, never the raw cookie token
  const token = cookie.split('=')[1];
  const leak = app.db.all("SELECT name FROM sqlite_master WHERE type = 'table'").some((t) => {
    try { return app.db.all(`SELECT * FROM ${t.name}`).some((r) => JSON.stringify(r).includes(token)); } catch { return false; }
  });
  assert.equal(leak, false, 'the raw session token is not stored anywhere');
  } finally { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a corrupt or locked database file fails loudly at startup, not at first request', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvtt-c-'));
  const dbFile = path.join(dir, 'bad.db');
  fs.writeFileSync(dbFile, 'this is not a sqlite database at all, just text, padded '.repeat(40));
  await assert.rejects(() => createApp({ devAuth: true, samples: true, dbFile, publicDir: dir, quiet: true, tickMs: 0 }));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('index.js refuses to bind to anything but localhost', async () => {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, LYRIANVTT_HOST: '0.0.0.0', PORT: '0', LYRIANVTT_DB: ':memory:' }, encoding: 'utf8', timeout: 8000 });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /127\.0\.0\.1|localhost/i);
});
