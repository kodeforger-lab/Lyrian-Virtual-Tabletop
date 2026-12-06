// One safe copy of the database per day while the app is running, newest 7 kept (data/backups/lyrianvtt-daily-YYYY-MM-DD.db).
// A mistake or a bad update can then be undone with at most a day lost: see docs/OPERATIONS.md. Switch off with LYRIANVTT_AUTO_BACKUP=off.
import fs from 'node:fs';
import path from 'node:path';
import { backupDirFor } from './lib/paths.js';

export const KEEP_DAILY_BACKUPS = 7;
const NAME = /^lyrianvtt-daily-(\d{4}-\d{2}-\d{2})\.db$/;

export function register(app) {
  const cfg = app.config;
  if (cfg.dbFile === ':memory:' || cfg.autoBackup === false) return;
  const dir = backupDirFor(cfg.dbFile);
  const today = () => new Date(app.clock.now()).toISOString().slice(0, 10);
  let doneFor = null;
  app.runDailyBackup = () => {
    const day = today();
    if (doneFor === day) return null;
    const dest = path.join(dir, `lyrianvtt-daily-${day}.db`);
    if (fs.existsSync(dest)) { doneFor = day; return null; }          // already taken today (an earlier run of the app)
    try { for (const f of fs.readdirSync(dir)) if (f.endsWith('.partial')) fs.rmSync(path.join(dir, f), { force: true }); } catch { /* the folder may not exist yet */ }   // leftovers of a copy that was cut short
    app.db.backupTo(dest);
    doneFor = day;
    try {
      const old = fs.readdirSync(dir).filter((f) => NAME.test(f)).sort();    // dates sort as text
      for (const f of old.slice(0, Math.max(0, old.length - KEEP_DAILY_BACKUPS))) fs.rmSync(path.join(dir, f), { force: true });
    } catch { /* pruning is best effort */ }
    app.log('Daily backup written:', dest);
    return dest;
  };
  (app.tickHandlers = app.tickHandlers || []).push(() => { try { app.runDailyBackup(); } catch (e) { app.log('Daily backup could not be written:', e.message); } });
}
