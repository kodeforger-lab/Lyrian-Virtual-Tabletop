// "Is a copy of LyrianVTT already running on this data folder?" Two copies on one database would both write to it, but the live table
// (chat, dice, tokens) only reaches people connected to the same copy, so players on the two copies would see different tables.
// A small file beside the database says who is running. A file left behind by a copy that was killed is ignored: the copy it names must
// still be alive AND answer on its port.
import fs from 'node:fs';
import path from 'node:path';

export const lockFile = (dbFile) => path.join(path.dirname(path.resolve(dbFile)), 'lyrianvtt.lock');
const isFileDb = (dbFile) => !!dbFile && dbFile !== ':memory:' && !String(dbFile).startsWith('file::memory:');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
async function answers(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) });
    const j = await r.json();
    return !!(j && j.ok && j.appVersion);
  } catch { return false; }
}

// { pid, port } of another copy using this database, or null.
export async function runningCopy(dbFile) {
  if (!isFileDb(dbFile)) return null;
  let info;
  try { info = JSON.parse(fs.readFileSync(lockFile(dbFile), 'utf8')); } catch { return null; }
  if (!info || !Number.isInteger(info.pid) || !Number.isInteger(info.port) || info.pid === process.pid || !alive(info.pid)) return null;
  return (await answers(info.port)) ? { pid: info.pid, port: info.port } : null;
}
export function writeLock(dbFile, port) {
  if (!isFileDb(dbFile)) return;
  try { fs.writeFileSync(lockFile(dbFile), JSON.stringify({ pid: process.pid, port, started: new Date().toISOString() })); } catch { /* a read-only folder: the lock is a courtesy */ }
}
// Only removes a lock this process wrote.
export function removeLock(dbFile) {
  if (!isFileDb(dbFile)) return;
  try { const info = JSON.parse(fs.readFileSync(lockFile(dbFile), 'utf8')); if (info && info.pid === process.pid) fs.rmSync(lockFile(dbFile), { force: true }); } catch { /* none, or not ours */ }
}
export const secondCopyMessage = (other) => `LyrianVTT is already running on this data folder (open http://localhost:${other.port}, process ${other.pid}).\nOpen that address, or stop that copy first (Ctrl+C in its window). A second copy on the same data would not share the live table with the first, so players on the two would see different tables.\nFor a separate second table on this computer, give it its own data folder: DATA_DIR=./data2 PORT=8788 npm start`;
