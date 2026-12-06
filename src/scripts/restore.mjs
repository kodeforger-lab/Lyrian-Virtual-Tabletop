#!/usr/bin/env node
// Put a backup back in place of the live database. STOP THE APP FIRST.
//   node scripts/restore.mjs data/backups/lyrianvtt-20261124-020000.db --yes
// Without --yes it only checks the backup and says what it would do. The database being replaced is kept beside it
// as lyrianvtt-replaced-<date>.db, so a restore can itself be undone.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireNode } from '../server/lib/nodecheck.js';
requireNode('Restore');
const { restoreDatabase, inspect, defaultDbFile } = await import('../server/lib/dbtools.js');
const { runningCopy, secondCopyMessage } = await import('../server/lib/runlock.js');

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [src, flag] = process.argv.slice(2);
try {
  if (!src) throw new Error('Give the backup file: node scripts/restore.mjs BACKUP.db --yes');
  const backup = path.resolve(src);
  const live = defaultDbFile(root);
  const i = inspect(backup);
  console.log(`Backup: ${backup}\n  ${(i.bytes / 1024).toFixed(0)} KB, tables at version ${i.version}, ${Object.entries(i.counts).map(([k, v]) => `${v} ${k}`).join(', ')}, ${i.problems.length ? 'PROBLEMS: ' + i.problems[0] : 'check passed'}`);
  console.log(`Would replace: ${live}`);
  if (flag !== '--yes') { console.log('Nothing changed. Stop the app, then run again with --yes to restore.'); process.exit(0); }
  const other = await runningCopy(live);
  if (other) throw new Error(`LyrianVTT is running on this data folder (http://localhost:${other.port}, process ${other.pid}). Stop it first (Ctrl+C in its window), then run this again. Nothing was changed.`);
  const r = restoreDatabase(backup, live);
  console.log(`Restored. ${r.kept ? `The previous database was kept as ${r.kept}.` : 'There was no previous database.'}\nStart the app again with: npm start`);
} catch (e) {
  console.error(`Restore did not run: ${e.message}`);
  process.exit(1);
}
