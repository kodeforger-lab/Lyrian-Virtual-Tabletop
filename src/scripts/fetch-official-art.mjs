#!/usr/bin/env node
// Downloads the official art named in the copied data pack into public/art/official/, so the app can show it from its own origin
// (the app's Content-Security-Policy allows images from itself only, and the app makes no outside requests at runtime).
// Owner decision 2026-11-23: the site owner allows the art to be reused. The art stays Angel's Sword Studios' property.
//
// Usage: node scripts/fetch-official-art.mjs [--sizes sm,lg] [--dry-run] [--force]
//   --sizes    which sizes to fetch (default sm,lg; sm is about 10 KB and lg about 30 KB per picture, 1,058 files in all)
//   --dry-run  list what would be fetched, download nothing
//   --force    fetch again even when the file is already there
// Needs network access, so run it on a computer that has it. It is safe to run again: files already there are kept.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..');
export const ART_HOST_PREFIX = 'https://cdn.angelssword.com/ttrpg/assets/';
const KINDS = [['class', 'class_details'], ['item', 'item_details'], ['monster', 'monster_details'], ['race', 'primary_race_details'], ['ancestry', 'ancestry_details']];
const MAX_BYTES = 2_000_000;

export const nameKey = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
export const artRel = (kind, indexId, size) => `${kind}/${indexId}-${size}.webp`;
export const isWebp = (buf) => buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP';
export const alignOf = (a) => (a === 'top' || a === 'bottom' ? a : 'center');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Reads the copied data and lists every picture: {kind, indexId, name, key, align, sm, lg} where sm and lg are the file names on the official CDN.
export function collectArt(dataDir) {
  const out = []; const skipped = [];
  for (const [kind, file] of KINDS) {
    const rows = JSON.parse(fs.readFileSync(path.join(dataDir, 'clean', file + '.json'), 'utf8'));
    for (const r of rows) {
      const rec = { kind, indexId: String(r.indexId), name: String(r.name ?? '').trim(), align: alignOf(r.imageAlignment) };
      rec.key = nameKey(rec.name);
      if (!UUID.test(rec.indexId)) { skipped.push(`${kind} ${rec.name}: bad indexId`); continue; }
      for (const size of ['sm', 'lg']) {
        const u = String(r[size === 'sm' ? 'imageSmUrl' : 'imageLgUrl'] || '').trim();
        if (!u) continue;
        // Only files on the official CDN's asset folder, and only a plain file name: nothing else is ever requested.
        if (!u.startsWith(ART_HOST_PREFIX) || u.slice(ART_HOST_PREFIX.length).includes('/') || u.includes('..')) { skipped.push(`${kind} ${rec.name}: ${size} is not on the official asset folder`); continue; }
        rec[size] = u.slice(ART_HOST_PREFIX.length);
      }
      if (rec.sm || rec.lg) out.push(rec);
    }
  }
  return { art: out, skipped };
}

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
let PAUSE = 400;
let coolUntil = 0;            // when the server says "slow down", every worker waits until this time before asking again
const MAX_WAIT_MS = 60_000;
// "Retry-After" is a number of seconds or a date. Returns how long to wait in ms (at most a minute), or undefined when the header is missing or unreadable.
export function retryAfterMs(h, now = Date.now()) {
  const v = String(h ?? '').trim(); if (!v) return undefined;
  if (/^\d+$/.test(v)) return Math.min(MAX_WAIT_MS, Number(v) * 1000);
  const t = Date.parse(v); return Number.isNaN(t) ? undefined : Math.max(0, Math.min(MAX_WAIT_MS, t - now));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function download(fileName, fetchImpl) {
  const url = ART_HOST_PREFIX + encodeURIComponent(fileName);
  let last = '';
  for (let i = 0; i < 3; i++) {
    try {
      const hold = coolUntil - Date.now(); if (hold > 0) await sleep(hold);
      const res = await fetchImpl(url, { headers: { 'User-Agent': 'lyrianvtt-local-art-fetch/1.0 (owner-approved reuse)' } });
      if (!res.ok) { const e = new Error('HTTP ' + res.status); e.retryAfterMs = retryAfterMs(res.headers.get('retry-after')); throw e; }
      if (!/^image\/webp/i.test(res.headers.get('content-type') || '')) throw new Error('not an image/webp response');
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_BYTES) throw new Error('larger than ' + MAX_BYTES + ' bytes');
      if (!isWebp(buf)) throw new Error('not a webp file');
      return buf;
    } catch (e) {
      last = e.message;
      if (e.retryAfterMs !== undefined) coolUntil = Math.max(coolUntil, Date.now() + e.retryAfterMs);   // the server asked us to slow down: everyone waits
      await sleep(e.retryAfterMs ?? PAUSE * (i + 1));
    }
  }
  throw new Error(last);
}

// opts is for the tests: {root: a folder laid out like the app, fetch: a stand-in for the network, quiet: true, pause: 0}.
export async function main(argv = process.argv.slice(2), opts = {}) {
  PAUSE = opts.pause ?? 400; coolUntil = 0;
  const root = opts.root || ROOT; const fetchImpl = opts.fetch || fetch; const log = opts.quiet ? () => {} : console.log; const logErr = opts.quiet ? () => {} : console.error;
  const sizes = (argv.includes('--sizes') ? argv[argv.indexOf('--sizes') + 1] : 'sm,lg').split(',').filter((s) => s === 'sm' || s === 'lg');
  const dry = argv.includes('--dry-run'); const force = argv.includes('--force');
  const dataRoot = path.join(root, 'server', 'data', 'official');
  const versions = fs.existsSync(dataRoot) ? fs.readdirSync(dataRoot).filter((d) => /^\d+\.\d+\.\d+$/.test(d)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) : [];
  if (!versions.length) { logErr('No official data copy found. Run scripts/import-official.mjs first.'); return 1; }
  const version = versions.pop();
  const { art, skipped } = collectArt(path.join(dataRoot, version));
  const outDir = path.join(root, 'public', 'art', 'official');
  const jobs = [];
  for (const rec of art) for (const size of sizes) if (rec[size]) jobs.push({ rec, size, rel: artRel(rec.kind, rec.indexId, size), file: rec[size] });
  const have = (j) => fs.existsSync(path.join(outDir, j.rel));
  const todo = force ? jobs : jobs.filter((j) => !have(j));
  log(`Rules ${version}: ${art.length} pictures, ${jobs.length} files wanted, ${jobs.length - todo.length} already there, ${todo.length} to fetch.` + (skipped.length ? ` ${skipped.length} skipped (not on the official asset folder).` : ''));
  if (dry) return 0;

  let done = 0, failed = 0, streak = 0; const failures = [];
  const queue = todo.slice();
  const worker = async () => {
    while (queue.length) {
      const j = queue.shift();
      if (streak >= 10) return;
      try {
        const buf = await download(j.file, fetchImpl);
        const to = path.join(outDir, j.rel); fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(to + '.part', buf); fs.renameSync(to + '.part', to);
        done++; streak = 0;
      } catch (e) { failed++; streak++; failures.push(`${j.rel} (${j.file}): ${e.message}`); }
      if ((done + failed) % 50 === 0) log(`  ${done + failed} of ${todo.length}`);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));

  // The index lists only files that are really on disk, with their size and hash, keyed by the picture's name.
  const index = {};
  for (const rec of art) {
    const entry = { indexId: rec.indexId, name: rec.name, align: rec.align, bytes: {}, sha256: {} };
    for (const size of ['sm', 'lg']) {
      const rel = artRel(rec.kind, rec.indexId, size); const f = path.join(outDir, rel);
      if (!rec[size] || !fs.existsSync(f)) continue;
      const buf = fs.readFileSync(f);
      if (!isWebp(buf)) continue;
      entry[size] = rel; entry.bytes[size] = buf.length; entry.sha256[size] = sha(buf);
    }
    if (entry.sm || entry.lg) (index[rec.kind] ||= {})[rec.key] = entry;
  }
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify({
    rulesVersion: version, fetchedAtUtc: new Date().toISOString(), source: ART_HOST_PREFIX,
    credit: "Art belongs to Angel's Sword Studios and is reused with the site owner's permission.", art: index,
  }, null, 1) + '\n');
  const total = Object.values(index).reduce((n, k) => n + Object.keys(k).length, 0);
  log(`Fetched ${done}, failed ${failed}. Index lists ${total} pictures.`);
  if (failures.length) logErr('Failed:\n  ' + failures.slice(0, 20).join('\n  ') + (failures.length > 20 ? `\n  and ${failures.length - 20} more` : '') + '\nRun the script again to retry them.');
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then((c) => process.exit(c));
