// Operations: backups, restore, downgrade guard, damaged files, tidy start and stop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { Db, SCHEMA_VERSION, KEEP_PRE_MIGRATION_BACKUPS } from '../../server/db.js';
import { MIGRATIONS } from '../../server/migrations.js';
import { createApp } from '../../server/app.js';
import { backupDatabase, restoreDatabase, inspect } from '../../server/lib/dbtools.js';
import { nameKey } from '../../server/lib/util.js';
import { startApp } from './helpers.js';
import { nodeProblem } from '../../server/lib/nodecheck.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lvtt-ops-'));
const rm = (d) => fs.rmSync(d, { recursive: true, force: true });
const NODE = ['--disable-warning=ExperimentalWarning'];

test('a copy of the database is kept before an update changes its tables, and holds the old tables', () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'a.db');
    const old = new Db(file);
    old.migrate({ migrations: MIGRATIONS.slice(0, 5) });
    old.run("INSERT INTO users (id, display_name, name_key, created_at) VALUES ('u1', 'Old Timer', 'oldtimer', 1)");
    old.close();
    const db = new Db(file);
    const backups = path.join(dir, 'bk');
    const applied = db.migrate({ backupDir: backups });
    assert.deepEqual(applied, MIGRATIONS.slice(5).map((m) => m.id));
    assert.ok(db.lastBackup && fs.existsSync(db.lastBackup), 'a backup file was written');
    assert.match(path.basename(db.lastBackup), /^lyrianvtt-before-schema-6-\d{8}-\d{6}\.db$/);
    const i = inspect(db.lastBackup);
    assert.equal(i.version, 5, 'the copy is the database as it was before');
    assert.equal(i.counts.users, 1);
    assert.deepEqual(i.problems, []);
    assert.equal(db.schemaVersion(), SCHEMA_VERSION);
    // already current: nothing to apply, nothing to copy
    const again = new Db(file);
    assert.deepEqual(again.migrate({ backupDir: path.join(dir, 'bk2') }), []);
    assert.equal(again.lastBackup, null);
    assert.equal(fs.existsSync(path.join(dir, 'bk2')), false);
    again.close(); db.close();
  } finally { rm(dir); }
});

test('a brand new database makes no backup, and neither does an in-memory one', () => {
  const dir = tmp();
  try {
    const db = new Db(path.join(dir, 'new.db'));
    db.migrate({ backupDir: path.join(dir, 'bk') });
    assert.equal(db.lastBackup, null);
    assert.equal(fs.existsSync(path.join(dir, 'bk')), false);
    db.close();
    const mem = new Db(':memory:'); mem.migrate(); assert.equal(mem.lastBackup, null); mem.close();
  } finally { rm(dir); }
});

test('only the newest few pre-update copies are kept (schema 10 counts as newer than 9)', () => {
  const dir = tmp();
  try {
    const db = new Db(path.join(dir, 'k.db')); db.migrate();
    const folder = path.join(dir, 'bk');
    fs.mkdirSync(folder);
    // Pretend earlier updates left copies from an earlier day.
    for (let n = 1; n <= 8; n++) fs.writeFileSync(path.join(folder, `lyrianvtt-before-schema-${n + 5}-20250101-0000${String(n).padStart(2, '0')}.db`), 'x');
    fs.writeFileSync(path.join(folder, 'notes.txt'), 'not ours: must survive');
    db.preMigrationBackup(99, folder);
    const left = fs.readdirSync(folder).filter((f) => f.endsWith('.db')).sort();
    assert.equal(left.length, KEEP_PRE_MIGRATION_BACKUPS);
    assert.ok(left.some((f) => f.includes('before-schema-99-')), 'the newest copy is kept');
    assert.ok(!left.some((f) => f.includes('before-schema-6-')), 'the oldest was pruned');
    assert.ok(fs.existsSync(path.join(folder, 'notes.txt')), 'files that are not ours are never touched');
    db.close();
  } finally { rm(dir); }
});

test('a database made by a newer version is refused untouched, with plain words', async () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'n.db');
    const db = new Db(file); db.migrate();
    db.run("INSERT INTO schema_migrations (id, name, applied_at) VALUES (999, 'from the future', 1)");
    db.close();
    const before = fs.readFileSync(file);
    const db2 = new Db(file);
    assert.throws(() => db2.migrate(), (e) => e.code === 'schema_too_new' && /newer LyrianVTT/.test(e.message) && /Nothing was changed/.test(e.message));
    db2.close();
    await assert.rejects(() => createApp({ devAuth: true, samples: true, dbFile: file, publicDir: dir, quiet: true, tickMs: 0 }), (e) => e.code === 'schema_too_new');
    assert.equal(new Db(file).get('SELECT COUNT(*) AS n FROM schema_migrations WHERE id = 999').n, 1, 'the future record is still there');
    assert.ok(fs.existsSync(file) && fs.readFileSync(file).length >= before.length - 4096);
  } finally { rm(dir); }
});

test('a damaged or foreign file stops the start with a restore hint', async () => {
  const dir = tmp();
  try {
    const text = path.join(dir, 'text.db');
    fs.writeFileSync(text, 'not a database '.repeat(500));
    await assert.rejects(() => createApp({ devAuth: true, samples: true, dbFile: text, publicDir: dir, quiet: true, tickMs: 0 }), (e) => /restore/i.test(e.message) || ['db_open', 'db_damaged'].includes(e.code));
    // A real database with its middle overwritten.
    const file = path.join(dir, 'real.db');
    const app = await createApp({ devAuth: true, samples: true, dbFile: file, publicDir: dir, quiet: true, tickMs: 0 });
    for (let i = 0; i < 40; i++) app.db.run("INSERT INTO meta (key, value) VALUES (?, ?)", `k${i}`, 'v'.repeat(900));
    await app.close();
    const fd = fs.openSync(file, 'r+');
    const size = fs.fstatSync(fd).size;
    fs.writeSync(fd, Buffer.alloc(8192, 0xff), 0, 8192, Math.floor(size / 2 / 4096) * 4096);
    fs.closeSync(fd);
    await assert.rejects(() => createApp({ devAuth: true, samples: true, dbFile: file, publicDir: dir, quiet: true, tickMs: 0 }), (e) => /restore|damaged|malformed|corrupt|not a database/i.test(e.message));
  } finally { rm(dir); }
});

test('backup while the app runs, then restore: the later data goes, the replaced file is kept', async () => {
  const t = await startApp();
  const dir = tmp();
  try {
    const c = t.client(); await c.signIn('Before Backup');
    const file = t.app.config.dbFile;
    const made = backupDatabase(file, path.join(dir, 'snap.db'));
    assert.deepEqual(made.problems, []);
    assert.equal(made.version, SCHEMA_VERSION);
    assert.ok(made.counts.users >= 1);
    assert.throws(() => backupDatabase(file, path.join(dir, 'snap.db')), /already exists/, 'a backup never overwrites');
    const d = t.client(); await d.signIn('After Backup');
    assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM users WHERE name_key = ?', nameKey('After Backup')).n, 1);
    await t.app.close();
    const r = restoreDatabase(path.join(dir, 'snap.db'), file);
    assert.ok(r.kept && fs.existsSync(r.kept), 'the database that was replaced is kept');
    assert.equal(inspect(r.kept).counts.users, made.counts.users + 1, 'the kept file still has the later user');
    const back = await createApp({ devAuth: true, samples: true, dbFile: file, publicDir: dir, quiet: true, tickMs: 0 });
    try {
      assert.equal(back.db.get('SELECT COUNT(*) AS n FROM users WHERE name_key = ?', nameKey('Before Backup')).n, 1);
      assert.equal(back.db.get('SELECT COUNT(*) AS n FROM users WHERE name_key = ?', nameKey('After Backup')).n, 0);
    } finally { await back.close(); }
  } finally { try { await t.app.close(); } catch { /* already closed */ } rm(t.dir); rm(dir); }
});

test('restore refuses a damaged, newer or missing backup and changes nothing', () => {
  const dir = tmp();
  try {
    const live = path.join(dir, 'live.db');
    const db = new Db(live); db.migrate(); db.close();
    const sig = fs.readFileSync(live).toString('base64');
    fs.writeFileSync(path.join(dir, 'junk.db'), 'junk '.repeat(2000));
    assert.throws(() => restoreDatabase(path.join(dir, 'junk.db'), live), /not a readable SQLite|damaged/);
    assert.throws(() => restoreDatabase(path.join(dir, 'missing.db'), live), /no file/);
    const fut = path.join(dir, 'future.db');
    const f = new Db(fut); f.migrate(); f.run("INSERT INTO schema_migrations (id, name, applied_at) VALUES (999, 'x', 1)"); f.close();
    assert.throws(() => restoreDatabase(fut, live), /newer LyrianVTT/);
    assert.equal(fs.readFileSync(live).toString('base64'), sig, 'the live database was not touched');
    assert.equal(fs.readdirSync(dir).filter((x) => x.includes('replaced')).length, 0);
  } finally { rm(dir); }
});

test('closing the app folds the write-ahead log into the database file', async () => {
  const t = await startApp();
  try {
    const c = t.client(); await c.signIn('Wal Person');
    const file = t.app.config.dbFile;
    await t.app.close();
    const wal = file + '-wal';
    assert.ok(!fs.existsSync(wal) || fs.statSync(wal).size === 0, 'no leftover log');
    assert.equal(inspect(file).counts.users >= 1, true, 'the file alone holds the data');
  } finally { rm(t.dir); }
});

test('npm start explains a busy port in plain words and exits 1', async () => {
  const dir = tmp();
  const hog = net.createServer();
  hog.listen(0, '127.0.0.1');
  await once(hog, 'listening');
  try {
    const port = hog.address().port;
    const r = spawnSync(process.execPath, [...NODE, 'server/index.js'], { env: { ...process.env, PORT: String(port), LYRIANVTT_DB: path.join(dir, 'p.db') }, encoding: 'utf8', timeout: 20000 });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /already in use/);
    assert.doesNotMatch(r.stderr, /at .*node:internal/, 'no stack trace');
  } finally { hog.close(); rm(dir); }
});

test('npm start explains a bad PORT and a newer database without a stack trace', () => {
  const dir = tmp();
  try {
    let r = spawnSync(process.execPath, [...NODE, 'server/index.js'], { env: { ...process.env, PORT: 'eighty', LYRIANVTT_DB: path.join(dir, 'p.db') }, encoding: 'utf8', timeout: 20000 });
    assert.equal(r.status, 1); assert.match(r.stderr, /PORT must be a number/);
    const file = path.join(dir, 'f.db');
    const f = new Db(file); f.migrate(); f.run("INSERT INTO schema_migrations (id, name, applied_at) VALUES (999, 'x', 1)"); f.close();
    r = spawnSync(process.execPath, [...NODE, 'server/index.js'], { env: { ...process.env, PORT: '0', LYRIANVTT_DB: file }, encoding: 'utf8', timeout: 20000 });
    assert.equal(r.status, 1); assert.match(r.stderr, /could not start/i); assert.match(r.stderr, /newer LyrianVTT/);
    assert.doesNotMatch(r.stderr, /\n\s+at /);
  } finally { rm(dir); }
});

test('SIGTERM stops the server tidily: exit 0 and the database log folded in', async () => {
  const dir = tmp();
  const file = path.join(dir, 's.db');
  const child = spawn(process.execPath, [...NODE, 'server/index.js'], { env: { ...process.env, PORT: '0', LYRIANVTT_DB: file }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (b) => { out += b; });
  try {
    const t0 = Date.now();
    while (!/listening on/.test(out)) { if (Date.now() - t0 > 20000) throw new Error('server did not start: ' + out); await new Promise((r) => setTimeout(r, 50)); }
    child.kill('SIGTERM');
    const [code] = await once(child, 'exit');
    assert.equal(code, 0);
    assert.match(out, /stopping/);
    assert.ok(!fs.existsSync(file + '-wal') || fs.statSync(file + '-wal').size === 0);
    assert.deepEqual(inspect(file).problems, []);
  } finally { child.kill('SIGKILL'); rm(dir); }
});

test('npm run doctor names what is using the port: a running LyrianVTT, or something else', async () => {
  const dir = tmp();
  const { base, stop } = await startApp();
  const port = Number(new URL(base).port);
  const blocker = net.createServer((c) => setTimeout(() => c.destroy(), 4000));
  try {
    const run = (p) => new Promise((resolve) => {
      const child = spawn(process.execPath, [...NODE, 'scripts/doctor.mjs'], { env: { ...process.env, DATA_DIR: dir, PORT: String(p), LYRIANVTT_DB: '' } });
      let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
      child.on('exit', (code) => resolve({ code, out }));
    });
    let r = await run(port);
    assert.match(r.out, /OK\s+Port \d+ is in use by a running LyrianVTT \d+\.\d+\.\d+/);
    blocker.listen(0, '127.0.0.1'); await once(blocker, 'listening');
    r = await run(blocker.address().port);
    assert.match(r.out, /WARNING\s+Port \d+ is in use by something that is not answering as LyrianVTT/);
    assert.equal(r.code, 0, 'a busy port is a warning, not a problem');
  } finally { blocker.close(); await stop(); rm(dir); }
});

test('npm run doctor: a fresh folder is healthy, a damaged or newer database is a problem, and it changes nothing', () => {
  const dir = tmp();
  try {
    const run = () => spawnSync(process.execPath, [...NODE, 'scripts/doctor.mjs'], { env: { ...process.env, DATA_DIR: dir, PORT: '0', LYRIANVTT_DB: '' }, encoding: 'utf8', timeout: 30000 });
    delete process.env.LYRIANVTT_DB;
    let r = run();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /No problems found/);
    assert.match(r.stdout, /Official wording \d+\.\d+\.\d+ is complete/);
    const file = path.join(dir, 'lyrianvtt.db');
    const db = new Db(file); db.migrate(); db.close();
    r = run();
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /passes SQLite's check/);
    assert.match(r.stdout, /up to date/);
    assert.match(r.stdout, /no backups/i);
    const f = new Db(file); f.run("INSERT INTO schema_migrations (id, name, applied_at) VALUES (999, 'x', 1)"); f.close();
    const sig = fs.readFileSync(file).length;
    r = run();
    assert.equal(r.status, 1);
    assert.match(r.stdout, /PROBLEM .*newer LyrianVTT/);
    assert.ok(fs.statSync(file).size >= sig - 1, 'doctor changed nothing');
    fs.writeFileSync(file, 'not a database '.repeat(300));
    r = run();
    assert.equal(r.status, 1);
    assert.match(r.stdout, /PROBLEM/);
  } finally { rm(dir); }
});

test('a Node that is too old gets a plain message from start, doctor, backup and restore, not a stack trace', () => {
  assert.equal(nodeProblem('22.5.0'), null);
  assert.equal(nodeProblem('22.23.4'), null);
  assert.equal(nodeProblem('24.0.0'), null);
  for (const v of ['22.4.9', '22.0.0', '20.11.0', '18.19.1', 'banana', '']) assert.match(nodeProblem(v) || '', /too old.*22\.5/, v);
  const pretend = ['--import', "data:text/javascript,Object.defineProperty(process.versions,'node',{value:'20.11.0'})"];
  for (const file of ['server/index.js', 'scripts/doctor.mjs', 'scripts/backup.mjs', 'scripts/restore.mjs']) {
    const r = spawnSync(process.execPath, [...NODE, ...pretend, file], { encoding: 'utf8', timeout: 30000, env: { ...process.env, DATA_DIR: path.join(os.tmpdir(), 'lvtt-old-node-none') } });
    assert.equal(r.status, 1, file);
    assert.match(r.stdout + r.stderr, /Node 20\.11\.0 is too old/, file);
    assert.doesNotMatch(r.stdout + r.stderr, /ERR_UNKNOWN_BUILTIN_MODULE|at .*\(node:|\n\s+at /, `${file} shows no stack trace`);
  }
  assert.ok(!fs.existsSync(path.join(os.tmpdir(), 'lvtt-old-node-none')), 'nothing was created');
});

test('the start script and the tools load the database code only after the Node version check', () => {
  // A static import of anything that reaches node:sqlite is read before any line of the file runs, so it would hide the plain message.
  for (const file of ['server/index.js', 'scripts/doctor.mjs', 'scripts/backup.mjs', 'scripts/restore.mjs']) {
    const src = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
    const statics = [...src.matchAll(/^import\s[^;]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    for (const spec of statics) assert.doesNotMatch(spec, /sqlite|\/app\.js$|\/db\.js$|dbtools|official/, `${file} must import ${spec} lazily`);
    assert.match(src, /nodecheck\.js/, `${file} checks the Node version`);
  }
});

test('the page loads the boot guard (a plain script, not a module) before the app, and the app says when it has started', () => {
  const html = fs.readFileSync('public/index.html', 'utf8');
  const guard = html.indexOf('<script src="js/boot-guard.js"></script>');
  const main = html.indexOf('<script type="module" src="js/main.js"></script>');
  assert.ok(guard > 0 && main > guard, 'boot-guard.js comes first, as a classic script');
  const src = fs.readFileSync('public/js/boot-guard.js', 'utf8');
  assert.doesNotMatch(src, /^\s*(import|export)\s/m, 'it must not depend on anything that could fail to load');
  assert.doesNotMatch(src, /innerHTML|eval\(|new Function/, 'it builds its message with plain DOM calls');
  assert.match(fs.readFileSync('public/js/main.js', 'utf8'), /window\.__lvttBooted = true/);
});

test('doctor reports rows that point at something missing, as a warning, and changes nothing', async () => {
  const { orphans } = await import('../../server/lib/dbtools.js');
  const dir = tmp();
  try {
    const file = path.join(dir, 'lyrianvtt.db');
    const db = new Db(file); db.migrate();
    assert.deepEqual(orphans(file), [], 'a fresh database has none');
    db.exec("PRAGMA foreign_keys = OFF; CREATE TABLE t_parent (id TEXT PRIMARY KEY); CREATE TABLE t_child (id TEXT, pid TEXT REFERENCES t_parent(id)); INSERT INTO t_child VALUES ('a','gone'), ('b','gone');");
    db.close();
    const before = fs.readFileSync(file);
    assert.deepEqual(orphans(file), [{ table: 't_child', parent: 't_parent', count: 2 }]);
    const r = spawnSync(process.execPath, [...NODE, 'scripts/doctor.mjs'], { env: { ...process.env, DATA_DIR: dir, PORT: '0', LYRIANVTT_DB: '' }, encoding: 'utf8', timeout: 30000 });
    assert.equal(r.status, 0, 'a warning, not a problem');
    assert.match(r.stdout, /WARNING\s+2 rows point at something that is no longer there \(2 in t_child, missing a row of t_parent\)/);
    assert.ok(fs.readFileSync(file).equals(before), 'doctor changed nothing');
    const clean = tmp();
    try { const d2 = new Db(path.join(clean, 'lyrianvtt.db')); d2.migrate(); d2.close(); const r2 = spawnSync(process.execPath, [...NODE, 'scripts/doctor.mjs'], { env: { ...process.env, DATA_DIR: clean, PORT: '0', LYRIANVTT_DB: '' }, encoding: 'utf8', timeout: 30000 }); assert.match(r2.stdout, /OK\s+Every link between records points at something that exists/); } finally { rm(clean); }
  } finally { rm(dir); }
});

// ---- one copy per data folder ----
const startCopy = async (env) => {
  const child = spawn(process.execPath, [...NODE, 'server/index.js'], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (b) => { out += b; }); child.stderr.on('data', (b) => { out += b; });
  const t0 = Date.now();
  for (;;) {
    const m = out.match(/listening on http:\/\/127\.0\.0\.1:(\d+)/);
    if (m) return { child, port: Number(m[1]), out: () => out };
    if (child.exitCode !== null) return { child, port: null, out: () => out };
    if (Date.now() - t0 > 20000) { child.kill('SIGKILL'); throw new Error('server did not start: ' + out); }
    await new Promise((r) => setTimeout(r, 40));
  }
};

test('a second copy on the same data folder is refused, restore waits for the first to stop, and a copy that was killed leaves no trap', async () => {
  const dir = tmp();
  const file = path.join(dir, 'lock.db');
  const env = { LYRIANVTT_DB: file, PORT: '0' };
  const first = await startCopy(env);
  try {
    assert.ok(first.port, first.out());
    const lock = JSON.parse(fs.readFileSync(path.join(dir, 'lyrianvtt.lock'), 'utf8'));
    assert.deepEqual([lock.pid, lock.port], [first.child.pid, first.port]);
    // a second copy, on its own port, same data
    const second = await startCopy(env);
    assert.equal(second.port, null);
    assert.equal(second.child.exitCode, 1);
    assert.match(second.out(), new RegExp(`already running on this data folder \\(open http://localhost:${first.port}, process ${first.child.pid}\\)`));
    assert.doesNotMatch(second.out(), /\n\s+at /, 'no stack trace');
    // restore waits
    const bk = path.join(dir, 'copy.db');
    assert.equal(spawnSync(process.execPath, [...NODE, 'scripts/backup.mjs', bk], { env: { ...process.env, ...env }, encoding: 'utf8' }).status, 0);
    const before = fs.statSync(file).mtimeMs;
    const r = spawnSync(process.execPath, [...NODE, 'scripts/restore.mjs', bk, '--yes'], { env: { ...process.env, ...env }, encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /is running on this data folder.*Stop it first.*Nothing was changed/s);
    assert.equal(fs.statSync(file).mtimeMs, before, 'the database was not touched');
    assert.ok(fs.readdirSync(dir).every((f) => !f.includes('replaced')), 'nothing was moved aside');
    // doctor says so
    const d = spawnSync(process.execPath, [...NODE, 'scripts/doctor.mjs'], { env: { ...process.env, ...env }, encoding: 'utf8' });
    assert.match(d.stdout, new RegExp(`running on this data folder now \\(http://localhost:${first.port}`));
    // a tidy stop removes the lock, and then a new copy may start
    first.child.kill('SIGTERM'); await once(first.child, 'exit');
    assert.ok(!fs.existsSync(path.join(dir, 'lyrianvtt.lock')), 'a tidy stop removes the lock');
    const third = await startCopy(env);
    assert.ok(third.port, third.out());
    third.child.kill('SIGKILL'); await once(third.child, 'exit');   // killed: the lock stays behind
    assert.ok(fs.existsSync(path.join(dir, 'lyrianvtt.lock')));
    const fourth = await startCopy(env);                               // ... and does not stop the next start
    assert.ok(fourth.port, 'a lock left by a killed copy is ignored: ' + fourth.out());
    fourth.child.kill('SIGTERM'); await once(fourth.child, 'exit');
  } finally { first.child.kill('SIGKILL'); rm(dir); }
});

test('a lock naming a live process that is not answering as LyrianVTT does not block a start, and another data folder is always fine', async () => {
  const dir = tmp(), other = tmp();
  try {
    const file = path.join(dir, 'x.db');
    // the test runner's parent is alive but listens on nothing we know of: the case of a reused process number
    fs.writeFileSync(path.join(dir, 'lyrianvtt.lock'), JSON.stringify({ pid: process.ppid, port: 9, started: 'x' }));
    const a = await startCopy({ LYRIANVTT_DB: file, PORT: '0' });
    assert.ok(a.port, a.out());
    const b = await startCopy({ LYRIANVTT_DB: path.join(other, 'y.db'), PORT: '0' });
    assert.ok(b.port, 'a different data folder does not care: ' + b.out());
    for (const c of [a, b]) { c.child.kill('SIGTERM'); await once(c.child, 'exit'); }
  } finally { rm(dir); rm(other); }
});

test('hints: a synced data folder and a nearly full disk are recognised from the path and the free space alone', async () => {
  const { syncedFolder, spaceLevel, freeText } = await import('../../server/lib/hints.js');
  for (const [p, name] of [
    ['C:\\Users\\Kode\\OneDrive\\Desktop\\lyrianvtt\\data', 'OneDrive'], ['C:\\Users\\Kode\\OneDrive - Acme\\Games', 'OneDrive'],
    ['/Users/k/Dropbox/vtt/data', 'Dropbox'], ['/Users/k/Library/CloudStorage/GoogleDrive-k@x.com/My Drive/vtt', 'a cloud storage folder'],
    ['/Users/k/Library/Mobile Documents/com~apple~CloudDocs/vtt', 'iCloud Drive'], ['/home/k/Google Drive/vtt', 'Google Drive'], ['D:\\Box\\vtt', 'Box'],
  ]) assert.equal(syncedFolder(p), name, p);
  for (const p of ['/home/k/lyrianvtt/data', 'C:\\LyrianVTT-data', '/tmp/lvtt', '/home/k/boxes/one', '/home/k/onedrivefan/x', '/srv/dropbox-like']) assert.equal(syncedFolder(p), p === '/srv/dropbox-like' ? 'Dropbox' : null, p);
  assert.equal(spaceLevel(10 * 1024 * 1024), 'critical');
  assert.equal(spaceLevel(300 * 1024 * 1024), 'low');
  assert.equal(spaceLevel(5 * 1024 * 1024 * 1024), null);
  assert.equal(spaceLevel(NaN), null);
  assert.equal(freeText(512 * 1024 * 1024), '512 MB'); assert.equal(freeText(3 * 1024 ** 3), '3.0 GB');
});

test('doctor and start warn when the data folder is inside a synced folder, and still work', async () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'OneDrive - Test', 'vtt');
    fs.mkdirSync(dir, { recursive: true });
    const d = spawnSync(process.execPath, [...NODE, 'scripts/doctor.mjs'], { env: { ...process.env, DATA_DIR: dir, PORT: '0', LYRIANVTT_DB: '' }, encoding: 'utf8', timeout: 30000 });
    assert.equal(d.status, 0, 'a warning, not a problem');
    assert.match(d.stdout, /WARNING\s+The data folder .* looks like it is inside OneDrive/);
    assert.match(d.stdout, /OK\s+[\d.]+ (GB|MB) free where the data is kept/);
    const run = await startCopy({ LYRIANVTT_DB: path.join(dir, 'w.db'), PORT: '0' });
    try { assert.ok(run.port, run.out()); assert.match(run.out(), /Heads-up: The data folder .* inside OneDrive/); }
    finally { run.child.kill('SIGTERM'); await once(run.child, 'exit'); }
    const plain = await startCopy({ LYRIANVTT_DB: path.join(base, 'plain', 'w.db'), PORT: '0' });
    try { assert.ok(plain.port); assert.doesNotMatch(plain.out(), /Heads-up/); }
    finally { plain.child.kill('SIGTERM'); await once(plain.child, 'exit'); }
  } finally { rm(base); }
});

test('LYRIANVTT_BACKUP_DIR sends the daily copy, the copy kept before an update, npm run backup and doctor to that folder instead', async () => {
  const base = tmp();
  try {
    const dataDir = path.join(base, 'data'), away = path.join(base, 'elsewhere', 'bk');
    fs.mkdirSync(dataDir, { recursive: true });
    const file = path.join(dataDir, 'lyrianvtt.db');
    const old = new Db(file); old.migrate({ migrations: MIGRATIONS.slice(0, 5) }); old.close();   // an older database, so the update makes its own copy
    const env = { LYRIANVTT_DB: file, LYRIANVTT_BACKUP_DIR: away, PORT: '0' };
    const run = await startCopy(env);
    try {
      assert.ok(run.port, run.out());
      assert.match(run.out(), new RegExp(`Backups: one a day while running, newest 7 kept, in ${away.replace(/[\\/.]/g, '\\$&')}`));
    } finally { run.child.kill('SIGTERM'); await once(run.child, 'exit'); }
    const names = fs.readdirSync(away);
    assert.ok(names.some((n) => /^lyrianvtt-daily-\d{4}-\d{2}-\d{2}\.db$/.test(n)), names.join());
    assert.ok(names.some((n) => /^lyrianvtt-before-schema-6-/.test(n)), names.join());
    assert.ok(!fs.existsSync(path.join(dataDir, 'backups')), 'nothing was written to the default folder');
    const b = spawnSync(process.execPath, [...NODE, 'scripts/backup.mjs'], { env: { ...process.env, ...env }, encoding: 'utf8' });
    assert.equal(b.status, 0, b.stderr);
    assert.match(b.stdout, new RegExp(`Backup written: ${away.replace(/[\\/.]/g, '\\$&')}`));
    const d = spawnSync(process.execPath, [...NODE, 'scripts/doctor.mjs'], { env: { ...process.env, ...env }, encoding: 'utf8' });
    assert.match(d.stdout, /OK\s+\d+ backups?; the newest is lyrianvtt-/);
    // unset: the folder beside the database, as before
    const run2 = await startCopy({ LYRIANVTT_DB: path.join(base, 'plain', 'p.db'), LYRIANVTT_BACKUP_DIR: '', PORT: '0' });
    try { assert.ok(run2.port); } finally { run2.child.kill('SIGTERM'); await once(run2.child, 'exit'); }
    assert.ok(fs.readdirSync(path.join(base, 'plain', 'backups')).some((n) => /daily/.test(n)));
  } finally { rm(base); }
});

test('doctor warns when the database names an official version that is not on this computer (a backup restored elsewhere), and the app still runs on the shipped one', async () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'lyrianvtt.db');
    const db = new Db(file); db.migrate();
    db.run("INSERT INTO site_kv (key, value, version, updated_at) VALUES ('official_active', '9.9.9', 1, 1)");
    db.close();
    const d = spawnSync(process.execPath, [...NODE, 'scripts/doctor.mjs'], { env: { ...process.env, DATA_DIR: dir, PORT: '0', LYRIANVTT_DB: '' }, encoding: 'utf8', timeout: 30000 });
    assert.equal(d.status, 0, 'a warning, not a problem');
    assert.match(d.stdout, /WARNING\s+The database says official wording 9\.9\.9 is in use, but that version is not in .*official, so \d+\.\d+\.\d+ is being used instead/);
    const run = await startCopy({ LYRIANVTT_DB: file, PORT: '0' });
    try {
      assert.ok(run.port, run.out());
      const st = await (await fetch(`http://127.0.0.1:${run.port}/api/official/status`)).json();
      assert.match(st.version, /^\d+\.\d+\.\d+$/);
      assert.notEqual(st.version, '9.9.9');
    } finally { run.child.kill('SIGTERM'); await once(run.child, 'exit'); }
    const ok = tmp();
    try { const d2 = new Db(path.join(ok, 'lyrianvtt.db')); d2.migrate(); d2.close(); const r = spawnSync(process.execPath, [...NODE, 'scripts/doctor.mjs'], { env: { ...process.env, DATA_DIR: ok, PORT: '0', LYRIANVTT_DB: '' }, encoding: 'utf8', timeout: 30000 }); assert.doesNotMatch(r.stdout, /database says official wording/); } finally { rm(ok); }
  } finally { rm(dir); }
});

test('closing the database lets SQLite refresh its notes about big tables (PRAGMA optimize), and the file stays sound', () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'o.db');
    const db = new Db(file); db.migrate();
    db.exec('CREATE TABLE t_big (id INTEGER PRIMARY KEY, g TEXT); CREATE INDEX t_big_g ON t_big(g);');
    db.tx(() => { for (let i = 0; i < 4000; i++) db.run('INSERT INTO t_big (g) VALUES (?)', 'g' + (i % 40)); });
    assert.equal(db.get("SELECT count(*) AS n FROM sqlite_master WHERE name = 'sqlite_stat1'").n, 0);
    db.close();
    const again = new Db(file);
    assert.equal(again.get("SELECT count(*) AS n FROM sqlite_master WHERE name = 'sqlite_stat1'").n, 1, 'statistics were gathered on close');
    assert.deepEqual(again.all('PRAGMA quick_check').map((r) => Object.values(r)[0]), ['ok']);
    again.close();
  } finally { rm(dir); }
});

test('a restore that cannot finish copying changes nothing, and a good one leaves no temporary files behind', () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'lyrianvtt.db');
    const db = new Db(file); db.migrate();
    db.run("INSERT INTO site_kv (key, value, version, updated_at) VALUES ('marker', 'live', 1, 1)");
    db.close();
    const good = backupDatabase(file, path.join(dir, 'b', 'good.db')).dest;
    // the live database moves on after the backup
    const db2 = new Db(file); db2.run("UPDATE site_kv SET value = 'changed later' WHERE key = 'marker'"); db2.close();
    const liveBefore = fs.readFileSync(file);
    // The copy fails partway (as if the disk filled up): the live file is exactly as it was, nothing was set aside, nothing is left over.
    const real = fs.copyFileSync;
    fs.copyFileSync = () => { throw new Error('disk full'); };
    try { assert.throws(() => restoreDatabase(good, file), /Could not copy the backup into place \(disk full\)\. Nothing was changed\./); } finally { fs.copyFileSync = real; }
    assert.ok(liveBefore.equals(fs.readFileSync(file)), 'the live database is untouched');
    assert.deepEqual(fs.readdirSync(dir).filter((f) => /replaced|restoring/.test(f)), []);
    // A normal restore: the backup is in place, the old file is kept, and no temporary file or stray log files remain.
    const out = restoreDatabase(good, file);
    assert.ok(out.kept && fs.existsSync(out.kept));
    assert.deepEqual(fs.readdirSync(dir).filter((f) => /restoring|-wal$|-shm$/.test(f)), []);
    const r = new Db(file); assert.equal(r.get("SELECT value FROM site_kv WHERE key = 'marker'").value, 'live'); r.close();
  } finally { rm(dir); }
});
