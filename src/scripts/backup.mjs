#!/usr/bin/env node
// Make a safe copy of the LyrianVTT database. Works while the app is running.
//   node scripts/backup.mjs                 -> data/backups/lyrianvtt-<date>-<time>.db
//   node scripts/backup.mjs my-copy.db      -> that file
//   node scripts/backup.mjs --check FILE    -> only inspect a database or backup, change nothing
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireNode } from '../server/lib/nodecheck.js';
requireNode('Backup');
const { backupDatabase, inspect, defaultDbFile } = await import('../server/lib/dbtools.js');

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const say = (i) => `${(i.bytes / 1024).toFixed(0)} KB, tables at version ${i.version}, ${Object.entries(i.counts).map(([k, v]) => `${v} ${k}`).join(', ')}${i.problems.length ? `, PROBLEMS: ${i.problems.slice(0, 3).join('; ')}` : ', check passed'}`;
try {
  if (args[0] === '--check') {
    if (!args[1]) throw new Error('Give the file to check: node scripts/backup.mjs --check FILE');
    const i = inspect(path.resolve(args[1]));
    console.log(say(i));
    process.exit(i.problems.length ? 1 : 0);
  }
  const r = backupDatabase(defaultDbFile(root), args[0] ? path.resolve(args[0]) : undefined);
  console.log(`Backup written: ${r.dest}\n${say(r)}`);
} catch (e) {
  console.error(`Backup did not run: ${e.message}`);
  process.exit(1);
}
