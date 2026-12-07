#!/usr/bin/env node
// "Is my install healthy?" in plain words. Changes nothing, needs no network, and works while the app is running.
//   npm run doctor
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nodeProblem } from '../server/lib/nodecheck.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
let problems = 0, warnings = 0;
const say = (level, text) => { if (level === 'PROBLEM') problems++; if (level === 'WARNING') warnings++; console.log(`${level.padEnd(8)} ${text}`); };
const ok = (t) => say('OK', t);

console.log(`LyrianVTT ${pkg.version} on ${process.platform}, Node ${process.versions.node}\n`);

// 1. Node
const tooOld = nodeProblem();
if (tooOld) {
  say('PROBLEM', tooOld);
  console.log('\nThe other checks need a newer Node (they read the database), so they were skipped.\n1 problem to fix.');
  process.exit(1);
}
ok(`Node ${process.versions.node} is new enough (22.5 or later is needed).`);
// Loaded only now, so that an old Node gets the plain message above instead of a stack trace about a missing module.
const { DatabaseSync } = await import('node:sqlite');
const { defaultDbFile, inspect, orphans } = await import('../server/lib/dbtools.js');
const { SCHEMA_VERSION } = await import('../server/db.js');
const { configureOfficial, activeVersion, verifyCopy, versionsAvailable } = await import('../server/data/official.js');
const { runningCopy } = await import('../server/lib/runlock.js');
const { backupDirFor } = await import('../server/lib/paths.js');
const { syncedFolder, syncedFolderMessage, spaceLevel, freeText } = await import('../server/lib/hints.js');

// 2. data folder
const dbFile = defaultDbFile(root);
const dataDir = path.dirname(dbFile);
try {
  fs.mkdirSync(dataDir, { recursive: true });
  const probe = path.join(dataDir, `.doctor-${process.pid}`);
  fs.writeFileSync(probe, 'x'); fs.rmSync(probe);
  ok(`The data folder ${dataDir} can be written to.`);
} catch (e) { say('PROBLEM', `Cannot write to the data folder ${dataDir}: ${e.message}`); }

// 2b. a synced folder, and room on the disk
const synced = syncedFolder(dataDir);
if (synced) say('WARNING', syncedFolderMessage(synced, dataDir));
try {
  const fs2 = fs.statfsSync(dataDir); const free = Number(fs2.bavail) * Number(fs2.bsize);
  const lvl = spaceLevel(free);
  if (lvl === 'critical') say('PROBLEM', `Only ${freeText(free)} is free where the data is kept. The database and its backups need room; free some space before playing.`);
  else if (lvl === 'low') say('WARNING', `Only ${freeText(free)} is free where the data is kept. That is enough for now, but backups and the database grow.`);
  else ok(`${freeText(free)} free where the data is kept.`);
} catch { /* the disk could not be asked; not worth a line */ }

// 3. database
let activeKv = null;
if (!fs.existsSync(dbFile)) say('OK', `There is no database yet at ${dbFile}; one is created on first start.`);
else {
  try {
    const i = inspect(dbFile);
    const kb = (i.bytes / 1024).toFixed(0);
    if (i.problems.length) say('PROBLEM', `The database ${dbFile} is damaged (${i.problems.slice(0, 2).join('; ')}). Restore a backup: docs/OPERATIONS.md.`);
    else ok(`The database passes SQLite's check (${kb} KB; ${Object.entries(i.counts).map(([k, v]) => `${v} ${k}`).join(', ')}).`);
    if (i.version > SCHEMA_VERSION) say('PROBLEM', `The database was made by a newer LyrianVTT (tables at version ${i.version}; this copy knows ${SCHEMA_VERSION}). This copy will refuse to start on it.`);
    else if (i.version < SCHEMA_VERSION) say('OK', `The database tables are at version ${i.version}; starting this copy updates them to ${SCHEMA_VERSION} (a copy is kept first).`);
    else ok(`The database tables are up to date (version ${i.version}).`);
    try {
      const lost = orphans(dbFile);
      if (lost.length) say('WARNING', `${lost.reduce((n, o) => n + o.count, 0)} rows point at something that is no longer there (${lost.slice(0, 3).map((o) => `${o.count} in ${o.table}, missing a row of ${o.parent}`).join('; ')}). The app still runs. Nothing was changed; a backup from before it happened can be restored (docs/OPERATIONS.md).`);
      else ok('Every link between records points at something that exists.');
    } catch (e) { say('WARNING', `Could not check the links between records: ${e.message}`); }
    try { const d = new DatabaseSync(dbFile, { readOnly: true }); const r = d.prepare("SELECT value FROM site_kv WHERE key = 'official_active'").get(); activeKv = r ? r.value : null; d.close(); } catch { /* no table yet */ }
  } catch (e) { say('PROBLEM', e.message); }
}

// 3b. is a copy running on it?
try {
  const other = await runningCopy(dbFile);
  if (other) ok(`LyrianVTT is running on this data folder now (http://localhost:${other.port}, process ${other.pid}). Do not start a second copy on it; restore needs it stopped first.`);
} catch { /* nothing to say */ }

// 4. backups
const bdir = backupDirFor(dbFile);
const files = fs.existsSync(bdir) ? fs.readdirSync(bdir).filter((f) => f.endsWith('.db')) : [];
if (!files.length) say(fs.existsSync(dbFile) ? 'WARNING' : 'OK', `There are no backups in ${bdir}. Run: npm run backup (the app also makes one a day while it runs).`);
else {
  const newest = files.map((f) => ({ f, t: fs.statSync(path.join(bdir, f)).mtimeMs })).sort((a, b) => b.t - a.t)[0];
  const days = Math.floor((Date.now() - newest.t) / 86400000);
  if (days > 7) say('WARNING', `${files.length} backups, but the newest (${newest.f}) is ${days} days old. Run: npm run backup`);
  else ok(`${files.length} backup${files.length === 1 ? '' : 's'}; the newest is ${newest.f} (${days === 0 ? 'today' : days + ' day' + (days === 1 ? '' : 's') + ' ago'}).`);
}

// 5. official wording
try {
  configureOfficial({ root: path.join(dataDir, 'official'), active: activeKv });
  const v = activeVersion();
  if (activeKv && v && String(activeKv) !== String(v)) say('WARNING', `The database says official wording ${activeKv} is in use, but that version is not in ${path.join(dataDir, 'official')}, so ${v} is being used instead. This happens when a backup is restored onto another computer or folder: copy the whole data folder across, or roll ${activeKv} in again from the staff area (Connections).`);
  if (!v) say('WARNING', 'No official wording copy is installed, so the official lists show nothing.');
  else {
    const r = verifyCopy(v);
    if (r.bad.length) say('PROBLEM', `Official wording ${v}: ${r.bad.length} of ${r.checked} files differ from their recorded checksums (${r.bad.slice(0, 3).join(', ')}). The copy may be damaged; roll in or copy it again.`);
    else ok(`Official wording ${v} is complete: all ${r.checked} files match their checksums (${versionsAvailable().length} version${versionsAvailable().length === 1 ? '' : 's'} on this computer).`);
  }
} catch (e) { say('PROBLEM', `Could not read the official wording: ${e.message}`); }

// 6. official art
try {
  const idx = JSON.parse(fs.readFileSync(path.join(root, 'public', 'art', 'official', 'index.json'), 'utf8'));
  const n = Object.values(idx.art || {}).reduce((a, g) => a + Object.keys(g || {}).length, 0);
  ok(`Official art is installed (${n} pictures).`);
} catch { say('OK', 'Official art is not downloaded (placeholders show). To get it, run once on a computer with internet: node scripts/fetch-official-art.mjs'); }

// 7. settings that matter
const port = Number(process.env.PORT || 8787);
const host = process.env.LYRIANVTT_HOST || '127.0.0.1';
if (!['127.0.0.1', 'localhost', '::1'].includes(host)) say('PROBLEM', `LYRIANVTT_HOST is ${host}. LyrianVTT only runs on this computer for now and will refuse to start.`);
else ok(`It listens on ${host} only, so nothing else on the network can reach it.`);
ok('npm start has no developer sign-in and no sample accounts. People sign in with a name and password (docs/SIGN-IN.md).');
for (const [name, key] of [['Google', 'GOOGLE'], ['Discord', 'DISCORD']]) { const id = process.env[`LYRIANVTT_${key}_CLIENT_ID`], secret = process.env[`LYRIANVTT_${key}_CLIENT_SECRET`]; if (!!id !== !!secret) say('WARNING', `${name} sign-in has one of its two keys set but not the other, so it stays off.`); else ok(`${name} sign-in is ${id ? 'set up' : 'not set up (no keys)'}.`); }

// 8. port
const free = await new Promise((resolve) => {
  const s = net.createServer();
  s.once('error', (e) => resolve(e.code === 'EADDRINUSE' ? false : null));
  s.once('listening', () => s.close(() => resolve(true)));
  s.listen(port, '127.0.0.1');
});
if (free === true) ok(`Port ${port} is free.`);
else if (free === false) {
  // Ask whoever is there who it is (this computer only, 1.5 seconds at most).
  let who = null;
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) });
    const h = await r.json();
    if (h && h.ok && h.appVersion) who = { version: String(h.appVersion) };
  } catch { /* not ours, or not answering */ }
  if (who) say(who.version === pkg.version ? 'OK' : 'WARNING', `Port ${port} is in use by a running LyrianVTT ${who.version}${who.version !== pkg.version ? `, but these files are ${pkg.version}: restart it to run these files` : ''}. A second copy needs its own data folder and port, for example DATA_DIR=./data2 PORT=8788 npm start.`);
  else say('WARNING', `Port ${port} is in use by something that is not answering as LyrianVTT. Close it, or start LyrianVTT on another port, for example PORT=8788 npm start.`);
}
else say('WARNING', `Could not test port ${port}.`);

console.log(`\n${problems ? `${problems} problem${problems === 1 ? '' : 's'} to fix` : 'No problems found'}${warnings ? `, ${warnings} thing${warnings === 1 ? '' : 's'} worth a look` : ''}.`);
process.exit(problems ? 1 : 0);
