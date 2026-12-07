// One automatic backup a day, newest 7 kept, never in the way of the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startApp } from './helpers.js';
import { inspect } from '../../server/lib/dbtools.js';
import { KEEP_DAILY_BACKUPS } from '../../server/autobackup.js';

const DAY = 24 * 3600 * 1000;
const backups = (t) => { const d = path.join(t.dir, 'backups'); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.startsWith('lyrianvtt-daily-')).sort() : []; };

test('the tick writes one checked copy per day, and a second tick the same day writes nothing more', async () => {
  const t = await startApp();
  try {
    const c = t.client(); await c.signIn('Daily Person');
    assert.deepEqual(backups(t), [], 'nothing before the first tick');
    t.app.tick();
    const [name] = backups(t);
    assert.match(name, /^lyrianvtt-daily-\d{4}-\d{2}-\d{2}\.db$/);
    const info = inspect(path.join(t.dir, 'backups', name));
    assert.deepEqual(info.problems, []);
    assert.ok(info.counts.users >= 1, 'it holds the data');
    t.app.tick(); t.app.tick();
    assert.equal(backups(t).length, 1);
    assert.equal(t.app.runDailyBackup(), null);
  } finally { await t.stop(); }
});

test('each new day adds one, and only the newest 7 are kept; other files in the folder are left alone', async () => {
  const t = await startApp();
  try {
    fs.mkdirSync(path.join(t.dir, 'backups'), { recursive: true });
    fs.writeFileSync(path.join(t.dir, 'backups', 'my-own-copy.db'), 'mine');
    for (let i = 0; i < 10; i++) { t.app.tick(); t.app.clock.advance(DAY); }
    const left = backups(t);
    assert.equal(left.length, KEEP_DAILY_BACKUPS);
    const days = left.map((f) => f.slice(16, 26));
    assert.deepEqual(days, [...days].sort());
    assert.ok(new Date(days[days.length - 1]) > new Date(days[0]));
    assert.equal(fs.readFileSync(path.join(t.dir, 'backups', 'my-own-copy.db'), 'utf8'), 'mine');
  } finally { await t.stop(); }
});

test('a copy already taken today (an earlier run of the app) is not overwritten', async () => {
  const t = await startApp();
  try {
    const day = new Date(t.app.clock.now()).toISOString().slice(0, 10);
    const dest = path.join(t.dir, 'backups', `lyrianvtt-daily-${day}.db`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, 'earlier copy');
    t.app.tick();
    assert.equal(fs.readFileSync(dest, 'utf8'), 'earlier copy');
  } finally { await t.stop(); }
});

test('it can be switched off, and an in-memory database has none', async () => {
  const off = await startApp({ autoBackup: false });
  try { off.app.tick(); assert.deepEqual(backups(off), []); assert.equal(off.app.runDailyBackup, undefined); } finally { await off.stop(); }
  const { createApp } = await import('../../server/app.js');
  const mem = await createApp({ devAuth: true, samples: true, dbFile: ':memory:', quiet: true, tickMs: 0 });
  try { assert.equal(mem.runDailyBackup, undefined); mem.tick(); } finally { await mem.close(); }
});

test('a failing backup never breaks the tick or the app', async () => {
  const t = await startApp();
  try {
    fs.mkdirSync(path.join(t.dir, 'backups'), { recursive: true });
    const real = t.app.db.backupTo.bind(t.app.db);
    t.app.db.backupTo = () => { throw new Error('disk full'); };
    assert.doesNotThrow(() => t.app.tick());
    assert.equal((await fetch(t.base + '/api/health')).status, 200);
    t.app.db.backupTo = real;
    t.app.tick();
    assert.equal(backups(t).length, 1, 'and it tries again on the next tick');
  } finally { await t.stop(); }
});

test('a copy cut short never sits under the real name: it is written under a temporary name, and leftovers are cleared before the next one', async () => {
  const t = await startApp();
  try {
    const dir = path.join(t.dir, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    // 1. The rename that would complete the copy fails (as if the disk filled up): nothing is left under the real name, and no temporary file either.
    const real = fs.renameSync;
    const target = path.join(dir, 'cut-short.db');
    fs.renameSync = () => { throw new Error('disk full'); };
    try { assert.throws(() => t.app.db.backupTo(target), /disk full/); } finally { fs.renameSync = real; }
    assert.equal(fs.existsSync(target), false);
    assert.equal(fs.existsSync(target + '.partial'), false);
    // 2. A leftover from a run that was killed midway (a stale temporary file, even for another day) is cleared by the next daily copy,
    //    which is then complete and sound.
    fs.writeFileSync(path.join(dir, 'lyrianvtt-daily-2020-01-01.db.partial'), 'half a database');
    t.app.tick();
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.partial')), []);
    const [name] = backups(t);
    assert.deepEqual(inspect(path.join(dir, name)).problems, []);
    // 3. Backups never overwrite: asking for an existing name fails and leaves that file as it was.
    const before = fs.readFileSync(path.join(dir, name));
    assert.throws(() => t.app.db.backupTo(path.join(dir, name)), /already exists/);
    assert.ok(before.equals(fs.readFileSync(path.join(dir, name))));
  } finally { await t.stop(); }
});
