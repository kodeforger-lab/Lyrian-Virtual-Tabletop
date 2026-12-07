// SQLite access: open, pragmas, tiny helpers, migrations runner.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { backupDirFor } from './lib/paths.js';
import { MIGRATIONS } from './migrations.js';

export const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].id;
export const KEEP_PRE_MIGRATION_BACKUPS = 5;
const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '').replace('T', '-');
const fail = (code, message) => Object.assign(new Error(message), { code });

export class Db {
  constructor(file) {
    this.file = file;
    try {
      if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
      this.raw = new DatabaseSync(file);
      this.raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
    } catch (e) {
      try { this.raw && this.raw.close(); } catch { /* not open */ }
      throw fail('db_open', `Could not open the database ${file}: ${e.message}. Check that the folder exists, that you can write to it, that the file is a LyrianVTT database and that no other program has it locked. A backup can be restored with scripts/restore.mjs (see docs/OPERATIONS.md).`);
    }
    this.cache = new Map();
    this.depth = 0;
  }
  stmt(sql) {
    let s = this.cache.get(sql);
    if (!s) { s = this.raw.prepare(sql); this.cache.set(sql, s); }
    return s;
  }
  // Parameterized SQL only: values always go through ? placeholders.
  get(sql, ...p) { return this.stmt(sql).get(...p); }
  all(sql, ...p) { return this.stmt(sql).all(...p); }
  run(sql, ...p) { return this.stmt(sql).run(...p); }
  exec(sql) { this.raw.exec(sql); }
  // Synchronous transaction; nested calls join the outer one (savepoints not needed here).
  tx(fn) {
    if (this.depth > 0) return fn();
    this.raw.exec('BEGIN IMMEDIATE');
    this.depth++;
    try {
      const r = fn();
      this.raw.exec('COMMIT');
      return r;
    } catch (e) {
      try { this.raw.exec('ROLLBACK'); } catch { /* already rolled back */ }
      throw e;
    } finally { this.depth--; }
  }
  // The problems SQLite's own quick check finds in the file (empty list = fine).
  quickCheck() {
    const rows = this.all('PRAGMA quick_check');
    return rows.map((r) => String(Object.values(r)[0])).filter((x) => x !== 'ok');
  }
  schemaVersion() {
    try { return this.get('SELECT COALESCE(MAX(id), 0) AS n FROM schema_migrations').n; } catch { return 0; }
  }
  // A consistent copy of the whole database, safe while the app is running (SQLite's VACUUM INTO). dest must not exist.
  backupTo(dest) {
    if (this.depth > 0) throw new Error('A backup cannot be taken inside a transaction.');
    if (fs.existsSync(dest)) throw new Error(`${dest} already exists. Backups never overwrite.`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    // Written under a temporary name and renamed only when complete, so a copy cut short (disk full, power cut) can never sit under
    // the real name and be mistaken for a good one.
    const part = `${dest}.partial`;
    fs.rmSync(part, { force: true });
    try {
      this.raw.prepare('VACUUM INTO ?').run(part);
      fs.renameSync(part, dest);
    } catch (e) { fs.rmSync(part, { force: true }); throw e; }
    return dest;
  }
  // A named copy taken before a one-off change to what the database holds (v0.5.20: before pretend accounts are removed).
  backupBefore(label, dir) { return this.backupTo(path.join(dir || backupDirFor(this.file), `lyrianvtt-${label}-${stamp()}.db`)); }
  // Before a new version changes the tables of an existing database, keep a copy of it as it was. Only the newest few are kept.
  preMigrationBackup(nextId, dir) {
    const folder = dir || backupDirFor(this.file);
    const dest = path.join(folder, `lyrianvtt-before-schema-${nextId}-${stamp()}.db`);
    this.backupTo(dest);
    try {
      // Oldest first by the date in the name, then by schema number (so schema 10 sorts after schema 9).
      const key = (f) => { const m = /^lyrianvtt-before-schema-(\d+)-(\d{8}-\d{6})\.db$/.exec(f); return m ? { n: Number(m[1]), t: m[2] } : null; };
      const old = fs.readdirSync(folder).filter((f) => key(f)).sort((a, b) => (key(a).t < key(b).t ? -1 : key(a).t > key(b).t ? 1 : key(a).n - key(b).n));
      for (const f of old.slice(0, Math.max(0, old.length - KEEP_PRE_MIGRATION_BACKUPS))) fs.rmSync(path.join(folder, f), { force: true });
    } catch { /* pruning is best effort */ }
    return dest;
  }
  // migrations/backupDir are for tests. A database made by a newer version is refused, never half-understood.
  migrate({ migrations = MIGRATIONS, backupDir } = {}) {
    this.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)');
    const done = new Set(this.all('SELECT id FROM schema_migrations').map((r) => r.id));
    const known = migrations[migrations.length - 1].id;
    const newest = Math.max(0, ...done);
    if (newest > known) throw fail('schema_too_new', `This database was made by a newer LyrianVTT (its tables are at version ${newest}; this copy only knows up to ${known}). Run the newer copy, or restore an older backup with scripts/restore.mjs. Nothing was changed.`);
    const pending = migrations.filter((m) => !done.has(m.id));
    this.lastBackup = null;
    if (pending.length && done.size > 0 && this.file !== ':memory:') this.lastBackup = this.preMigrationBackup(pending[0].id, backupDir);
    const applied = [];
    for (const m of migrations) {
      if (done.has(m.id)) continue;
      this.tx(() => {
        m.up(this);
        this.run('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?,?,?)', m.id, m.name, Date.now());
      });
      applied.push(m.id);
    }
    return applied;
  }
  // Closing folds the write-ahead log back into the main file so the .db file alone is a complete copy.
  close() {
    // SQLite's own advice for a long-running program: let it refresh its row-count notes where they are missing or stale, so the indexes keep being chosen well as tables grow.
    try { if (this.file !== ':memory:') this.raw.exec('PRAGMA optimize'); } catch { /* busy or already closed */ }
    try { if (this.file !== ':memory:') this.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* busy or already closed */ }
    try { this.raw.close(); } catch { /* ignore */ }
  }
}
