// Starts the server. server/index.js is the only normal start and passes nothing. tests/support/server.mjs is the test start: it alone
// asks for the developer sign-in and the sample accounts. No environment setting turns either of them on.
import { requireNode } from './lib/nodecheck.js';

export async function start(appOpts = {}) {
requireNode('LyrianVTT');
// Loaded only now: on a Node without the built-in SQLite, importing the app would fail with a stack trace before the line above could explain.
const path = await import('node:path');
const { fileURLToPath } = await import('node:url');
const { runningCopy, writeLock, removeLock, secondCopyMessage } = await import('./lib/runlock.js');
const { defaultDbFile } = await import('./lib/dbtools.js');
const { createApp } = await import('./app.js');
const { official } = await import('./data/official.js');

const port = Number(process.env.PORT || 8787);
const host = process.env.LYRIANVTT_HOST || '127.0.0.1';
if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
  console.error('LyrianVTT is localhost-only for now (hosting is not approved). Refusing to bind to', host);
  process.exit(1);
}
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`PORT must be a number from 0 to 65535 (got "${process.env.PORT}").`);
  process.exit(1);
}

// A plain-words message for the problems a person can fix, instead of a stack trace.
function explain(e) {
  if (e && e.code === 'EADDRINUSE') return `Port ${port} is already in use. Another copy of LyrianVTT may be running: look for its window and press Ctrl+C there, or open http://localhost:${port}. For a separate second table on this computer, give it its own data folder and port, for example: DATA_DIR=./data2 PORT=8788 npm start`;
  if (e && e.code === 'EACCES') return `Not allowed to use port ${port}. Try a port above 1024, for example: PORT=8787 npm start`;
  if (e && ['db_open', 'db_damaged', 'schema_too_new'].includes(e.code)) return e.message;
  return null;
}
const dbFile = defaultDbFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const other = await runningCopy(dbFile);
if (other) { console.error(`LyrianVTT could not start.\n${secondCopyMessage(other)}`); process.exit(1); }
let app;
try {
  app = await createApp(appOpts);
  await app.listen(port, host);
} catch (e) {
  const plain = explain(e);
  if (plain) { console.error(`LyrianVTT could not start.\n${plain}`); process.exit(1); }
  throw e;
}
writeLock(app.config.dbFile, app.port);
{ const { syncedFolder, syncedFolderMessage } = await import('./lib/hints.js'); const dd = path.dirname(app.config.dbFile); const sy = app.config.dbFile !== ':memory:' && syncedFolder(dd); if (sy) console.warn(`Heads-up: ${syncedFolderMessage(sy, dd)}`); }
process.on('exit', () => removeLock(app.config.dbFile));
// Load the official wording now, so the first visitor does not wait for it.
try { official(); } catch (e) { console.error('Could not preload the official wording (it will load on first use):', e.message); }
// Today's backup, if there is not one yet (the 30-second tick would otherwise make it half a minute after start).
try { if (app.runDailyBackup) app.runDailyBackup(); } catch (e) { console.error('Daily backup could not be written:', e.message); }
console.log(`LyrianVTT listening on http://${host}:${app.port}  (db: ${app.config.dbFile})`);
if (app.config.devAuth) console.warn('TEST START: the developer sign-in and the sample accounts are ON. Anyone who can open this page can sign in as any name. Never use this start for a real site.');
if (app.adminSetupCode) console.log(`\nNo Admin account exists yet. To make yours the Admin: create your account on the site, open Account, and enter this one-time setup code:\n\n    ${app.adminSetupCode}\n\nIt works once, for one account, and a new code is made at each start until an Admin exists.\n`);

if (app.runDailyBackup) { const { backupDirFor } = await import('./lib/paths.js'); console.log(`Backups: one a day while running, newest 7 kept, in ${backupDirFor(app.config.dbFile)} (npm run backup for one now; docs/OPERATIONS.md).`); }

// One tidy stop: finish, fold the database log into the file, exit. A second signal, or 8 seconds, forces it.
let stopping = false;
const stop = async (why) => {
  if (stopping) { console.error('Stopping now.'); process.exit(1); }
  stopping = true;
  console.log(`${why} received: stopping.`);
  setTimeout(() => { console.error('Took too long to stop; exiting.'); process.exit(1); }, 8000).unref();
  try { await app.close(); } catch (e) { console.error('Problem while stopping:', e.message); process.exit(1); }
  process.exit(0);
};
process.on('SIGINT', () => stop('Ctrl+C'));
process.on('SIGTERM', () => stop('SIGTERM'));
// A bug in one request must not leave the server half-alive and silent.
process.on('unhandledRejection', (e) => console.error('Unhandled error (the server keeps running):', e && e.stack ? e.stack : e));
}
