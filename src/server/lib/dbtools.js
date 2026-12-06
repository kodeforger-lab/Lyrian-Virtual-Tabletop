// Backup and restore of the SQLite file, usable without starting the app (scripts/backup.mjs, scripts/restore.mjs).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { SCHEMA_VERSION } from '../db.js';
import { backupDirFor } from './paths.js';

const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, '').replace('T', '-');
export const defaultDbFile = (root) => process.env.LYRIANVTT_DB || path.join(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(root, 'data'), 'lyrianvtt.db');

function openChecked(file, { readOnly = false } = {}) {
  if (!fs.existsSync(file)) throw new Error(`There is no file at ${file}.`);
  let db;
  try { db = new DatabaseSync(file, { readOnly }); db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get(); } catch (e) {
    try { db && db.close(); } catch { /* not open */ }
    throw new Error(`${file} is not a readable SQLite database (${e.message}).`);
  }
  return db;
}

// What a database file contains, without changing it: problems found, tables' version, row counts of the main tables.
export function inspect(file) {
  const db = openChecked(file, { readOnly: true });
  try {
    const problems = db.prepare('PRAGMA quick_check').all().map((r) => String(Object.values(r)[0])).filter((x) => x !== 'ok');
    let version = 0;
    try { version = db.prepare('SELECT COALESCE(MAX(id),0) AS n FROM schema_migrations').get().n; } catch { /* no table */ }
    const counts = {};
    for (const t of ['users', 'games', 'characters', 'pages']) {
      try { counts[t] = db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n; } catch { /* table missing */ }
    }
    return { problems, version, counts, bytes: fs.statSync(file).size };
  } finally { db.close(); }
}

// Rows that point at something that is not there (a character whose game was removed by hand, say). SQLite's own quick check does
// not look for these. Reads only. Returns [{ table, parent, count }], largest first.
export function orphans(file) {
  const db = openChecked(file, { readOnly: true });
  try {
    const by = new Map();
    for (const r of db.prepare('PRAGMA foreign_key_check').all()) {
      const k = `${r.table} -> ${r.parent}`;
      by.set(k, (by.get(k) || 0) + 1);
    }
    return [...by].map(([k, count]) => { const [table, parent] = k.split(' -> '); return { table, parent, count }; }).sort((a, b) => b.count - a.count);
  } finally { db.close(); }
}

// A consistent copy, safe while the app is running. Never overwrites: an existing destination is an error.
export function backupDatabase(file, dest) {
  const db = openChecked(file);
  try {
    const out = dest || path.join(backupDirFor(file), `lyrianvtt-${stamp()}.db`);
    if (fs.existsSync(out)) throw new Error(`${out} already exists. Backups never overwrite; choose another name.`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    // Written and checked under a temporary name; it takes the real name only when complete and sound.
    const part = `${out}.partial`;
    fs.rmSync(part, { force: true });
    try {
      db.prepare('VACUUM INTO ?').run(part);
      const info = inspect(part);
      if (info.problems.length) throw new Error(`The copy failed its check (${info.problems[0]}); it was removed.`);
      fs.renameSync(part, out);
      return { dest: out, ...info };
    } catch (e) { fs.rmSync(part, { force: true }); throw e; }
  } finally { db.close(); }
}

// Put a backup in place. The app must be stopped. The file being replaced is kept beside it, never deleted.
export function restoreDatabase(backup, file) {
  const info = inspect(backup);
  if (info.problems.length) throw new Error(`The backup is damaged (${info.problems[0]}). Nothing was changed.`);
  if (info.version > SCHEMA_VERSION) throw new Error(`The backup was made by a newer LyrianVTT (tables at version ${info.version}; this copy knows up to ${SCHEMA_VERSION}). Nothing was changed.`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // The slow step comes first and goes to a temporary file beside the live one: if it fails (full disk, a cut cable), nothing has
  // been moved yet and the live database is exactly as it was. Only then are the two quick renames done.
  const incoming = `${file}.restoring`;
  fs.rmSync(incoming, { force: true });
  try {
    fs.copyFileSync(backup, incoming);
    const copy = inspect(incoming);
    if (copy.problems.length) throw new Error(`the copy did not check out: ${copy.problems[0]}`);
  } catch (e) { fs.rmSync(incoming, { force: true }); throw new Error(`Could not copy the backup into place (${e.message}). Nothing was changed.`); }
  let kept = null;
  if (fs.existsSync(file)) {
    kept = path.join(path.dirname(file), `lyrianvtt-replaced-${stamp()}.db`);
    // Fold any pending log into the file first so the kept copy is complete, then move it aside.
    try { const d = new DatabaseSync(file); d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); d.close(); } catch { /* damaged: keep it as it is */ }
    fs.renameSync(file, kept);
  }
  for (const ext of ['-wal', '-shm']) fs.rmSync(file + ext, { force: true });
  fs.renameSync(incoming, file);
  return { restored: file, kept, ...inspect(file) };
}
