// Rolls a new version of the official rules data into the app. Started only by a site admin, in two steps: check (one request), then confirm.
//
// This is a port of lyrian_pull.py from the Lyrian data pack (VerboseBard, unofficial fan tool; game content (c) Angel's Sword Studios),
// so what it writes has the same layout as the pack: raw/ clean/ derived/ extras/ manifest.json. tests/api/rollin.test.js proves that for
// 0.13.3 it produces the same clean/ and derived/ files as the pack's own script.
//
// Rules for the servers it talks to (docs/OFFICIAL-DATA.md, "Checking the site without scraping or overloading it"):
//   - only the open feed, never their web pages; no sign-in, key or cookie
//   - 4 requests at a time (never above 6), 30 second timeout, 3 retries with back-off
//   - "slow down" replies (Retry-After) are honoured by every worker, not just the one that got it
//   - stops by itself after 10 failures in a row; nothing is activated unless every request succeeded and the copy verifies
//   - the previous version is never touched; the new one is built in a ".partial" folder and moved into place only when complete
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const FEED = { api: 'https://clio-proxy.angelssword.com/api/ttrpg', clio: 'https://clio.angelssword.com/characterbuilder/data' };
export const USER_AGENT = 'lyrianvtt-staff-rollin/1.0 (started by a site admin; read-only; owner-approved reuse)';
export const MAX_CONSECUTIVE_FAILURES = 10;
export const VERSION_RE = /^\d+\.\d+\.\d+$/;
export const MAX_RETRY_AFTER_S = 120;
// Limits against a feed that misbehaves or is not who it says it is. The real pull is about 550 requests and 6 MB in all.
export const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;      // one reply
export const MAX_TOTAL_BYTES = 256 * 1024 * 1024;        // everything in one roll-in
export const MAX_DETAIL_REQUESTS = 2000;                 // records a list may ask us to fetch one by one

// A test-only way to point the app at a stand-in feed. Only a loopback address is accepted, so a typo can never send requests elsewhere.
export function feedFromBase(value) {
  if (!value) return FEED;
  let u; try { u = new URL(String(value)); } catch { return FEED; }
  if (!['http:', 'https:'].includes(u.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return FEED;
  const base = u.origin;
  return { api: base + '/api/ttrpg', clio: base + '/characterbuilder/data' };
}

// list endpoint -> output file name
const LISTS = {
  classes: 'classes', 'key-abilities': 'key_abilities', 'true-abilities': 'true_abilities', items: 'items', monsters: 'monsters',
  'monsters-abilities': 'monster_abilities', 'monsters-abilities-lists': 'monster_ability_lists', 'monsters-active-actions': 'monster_active_actions',
  'monsters-active-actions-lists': 'monster_active_action_lists', 'primary-races': 'primary_races', ancestries: 'ancestries', breakthroughs: 'breakthroughs',
  keywords: 'keywords', rulebook: 'rulebook', 'settings-guide': 'settings_guide', 'patch-notes': 'patch_notes',
};
// detail endpoint, the list it comes from, the id field to use, output file
const DETAILS = [
  ['class', 'classes', 'classId', 'class_details'], ['item', 'items', 'itemId', 'item_details'], ['monster', 'monsters', 'monsterId', 'monster_details'],
  ['primary-race', 'primary_races', 'primaryRaceId', 'primary_race_details'], ['ancestry', 'ancestries', 'ancestryId', 'ancestry_details'],
];
const EXTRAS = ['items-mods.json', 'mod-descriptions.json'];
// Class detail slots in purchase order (the pack's AI-NOTES.md): the fields carry no numbers, the order gives levels 1 to 8.
const LEVEL_SLOTS = [[1, 'keyAbility', 'key ability'], [2, 'ability1', 'ability'], [3, 'skills', 'skills'], [4, 'ability2', 'ability'], [5, 'heart', 'heart'], [6, 'ability3', 'ability'], [7, 'soul', 'soul'], [8, 'ultimateAbility', 'ultimate']];
// What the app needs to be able to read from a copy (see server/data/official.js).
export const REQUIRED = ['classes', 'class_details', 'key_abilities', 'true_abilities', 'items', 'item_details', 'breakthroughs', 'keywords', 'primary_races', 'primary_race_details',
  'ancestries', 'ancestry_details', 'monsters', 'monster_details', 'monster_abilities', 'monster_ability_lists', 'monster_active_actions', 'monster_active_action_lists', 'rulebook', 'settings_guide', 'patch_notes'];

export const semverCmp = (a, b) => { const x = String(a).split('.').map(Number); const y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };

// ------------------------------------------------------------------ HTML to plain text (port of the pack's html_to_text)
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', times: '×', divide: '÷', deg: '°', plusmn: '±', frac12: '½', frac14: '¼', frac34: '¾', rarr: '→', larr: '←', ensp: ' ', emsp: ' ', thinsp: ' ', shy: '­', laquo: '«', raquo: '»', cent: '¢', pound: '£', yen: '¥', sect: '§', para: '¶', le: '≤', ge: '≥', ne: '≠', minus: '−', infin: '∞' };
const LEGACY = new Set(['amp', 'lt', 'gt', 'quot', 'nbsp', 'copy', 'reg']); // these decode even without the closing semicolon, as in HTML
function unescapeHtml(s) {
  if (!s.includes('&')) return s;
  return s.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*)(;?)/g, (m, g, semi) => {
    if (g[0] === '#') {
      const cp = g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      if (!Number.isFinite(cp) || cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return '�';
      return String.fromCodePoint(cp);
    }
    if (Object.prototype.hasOwnProperty.call(NAMED, g) && (semi || LEGACY.has(g))) return NAMED[g];
    return m;
  });
}
const BLOCK = new Set(['p', 'li', 'br', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr']);
export function htmlToText(value) {
  const s = String(value); const n = s.length; const parts = []; let i = 0; let buf = '';
  const flush = () => { if (buf) { parts.push(unescapeHtml(buf)); buf = ''; } };
  const start = (name) => { if (name === 'li') parts.push('\n- '); else if (name === 'br') parts.push('\n'); };
  const end = (name) => { if (BLOCK.has(name)) parts.push('\n'); };
  while (i < n) {
    const c = s[i];
    if (c === '<') {
      if (s.startsWith('<!--', i)) { flush(); const e = s.indexOf('-->', i + 4); i = e < 0 ? n : e + 3; continue; }
      if (s[i + 1] === '!' || s[i + 1] === '?') { flush(); const e = s.indexOf('>', i); i = e < 0 ? n : e + 1; continue; }
      const m = /^<(\/?)([A-Za-z][^\s/>]*)/.exec(s.slice(i, i + 64));
      if (m) {
        // find the closing ">" outside quotes
        let j = i + m[0].length; let q = '';
        while (j < n) { const ch = s[j]; if (q) { if (ch === q) q = ''; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '>') break; j++; }
        if (j >= n) { buf += s.slice(i); i = n; break; }       // an unfinished tag at the very end is just text
        const name = m[2].toLowerCase(); const selfClosing = s[j - 1] === '/';
        flush();
        if (m[1]) end(name); else { start(name); if (selfClosing) end(name); }
        i = j + 1; continue;
      }
    }
    // plain text up to the next "<" that starts a tag, comment or declaration
    let j = i + 1;
    while (j < n) { j = s.indexOf('<', j); if (j < 0) { j = n; break; } if (/[A-Za-z/!?]/.test(s[j + 1] || '')) break; j++; }
    buf += s.slice(i, j); i = j;
  }
  flush();
  let text = unescapeHtml(parts.join('')).replace(/ /g, ' ');
  text = text.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n');
  return text.trim();
}

// ------------------------------------------------------------------ clean/ and derived/ (ports of clean_record and build_derived)
const TAG_RE = /<[a-zA-Z/][^>]*>/;
export function cleanValue(v) { if (Array.isArray(v)) return v.map(cleanValue); if (v && typeof v === 'object') return cleanRecord(v); return v; }
export function cleanRecord(rec) {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return rec;
  const out = {};
  for (const [key, value0] of Object.entries(rec)) {
    let value = value0;
    if (value && typeof value === 'object') { out[key] = cleanValue(value); continue; }
    if (key === 'name' && typeof value === 'string' && value !== value.trim()) { out.nameOriginal = value; value = value.trim(); }
    out[key] = value;
    if (typeof value === 'string' && TAG_RE.test(value)) out[key + 'Text'] = htmlToText(value);
  }
  return out;
}
const strip = (s) => String(s).trim();
export function buildDerived(data) {
  const byIndex = new Map();
  for (const fam of ['true_abilities', 'key_abilities']) for (const rec of data[fam] || []) byIndex.set(rec.indexId, [fam, rec]);
  const ref = (indexId) => {
    const hit = byIndex.get(indexId); if (!hit) return { indexId, unresolved: true };
    const [fam, rec] = hit; const slug = rec.trueAbilityId || rec.abilityId;
    return { indexId, id: slug === undefined ? null : slug, name: strip(rec.name), family: fam };
  };
  const progression = []; const sources = new Map();
  const addSource = (indexId, entry) => { if (indexId) { if (!sources.has(indexId)) sources.set(indexId, []); sources.get(indexId).push(entry); } };
  for (const c of data.class_details || []) {
    const levels = [];
    for (const [level, slot, kind] of LEVEL_SLOTS) {
      const value = c[slot] || '';
      if (['skills', 'heart', 'soul'].includes(kind)) levels.push({ level, kind, text: value });
      else {
        levels.push(value ? { level, kind, ...ref(value) } : { level, kind });
        addSource(value, { type: 'class', class: strip(c.name), classId: c.classId, level, slot });
      }
    }
    progression.push({ class: strip(c.name), classId: c.classId, indexId: c.indexId, tier: c.tier ?? null, roles: [c.role1, c.role2].filter((x) => x), requirements: c.requirements === undefined ? '' : c.requirements, levels });
  }
  for (const a of data.ancestry_details || []) for (const slot of ['trait1', 'trait2', 'trait3']) addSource(a[slot], { type: 'ancestry', ancestry: strip(a.name), primaryRace: a.primaryRace ?? null, slot });
  for (const r of data.primary_race_details || []) {
    for (const slot of ['ability1', 'ability2']) addSource(r[slot], { type: 'primaryRace', race: strip(r.name), slot });
    for (const [key, value] of Object.entries(r)) if (value && typeof value === 'object' && !Array.isArray(value) && value.ability) addSource(value.ability, { type: 'primaryRaceOption', race: strip(r.name), option: key });
  }
  for (const b of data.breakthroughs || []) addSource(b.ability, { type: 'breakthrough', breakthrough: strip(b.name) });
  for (const k of data.key_abilities || []) { const assoc = k.associatedAbility; if (assoc && assoc !== 'None') addSource(assoc, { type: 'keyAbilityGrant', keyAbility: strip(k.name) }); }
  const abilitySources = [];
  for (const t of data.true_abilities || []) {
    const entries = sources.get(t.indexId) || [];
    const levels = new Set(entries.filter((e) => e.type === 'class').map((e) => e.level));
    abilitySources.push({ name: strip(t.name), id: t.trueAbilityId ?? null, indexId: t.indexId, sources: entries, differentLevelsByClass: levels.size > 1 });
  }
  return { progression, abilitySources };
}

// ------------------------------------------------------------------ files
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
// Python's json.dumps defaults (", " and ": "), so the joined detail files match the pack byte for byte.
export const pyJson = (v) => (Array.isArray(v) ? '[' + v.map(pyJson).join(', ') + ']' : v && typeof v === 'object' ? '{' + Object.entries(v).map(([k, x]) => JSON.stringify(k) + ': ' + pyJson(x)).join(', ') + '}' : JSON.stringify(v));
const writeBytes = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); };
const writeJson = (file, obj) => writeBytes(file, Buffer.from(JSON.stringify(obj, null, 1), 'utf8'));
const walk = (dir, base = dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name), base) : [path.relative(base, path.join(dir, d.name)).split(path.sep).join('/')]));
// Python's urllib.parse.quote(x, safe=''): everything except letters, digits and _.-~ is percent-encoded
const quote = (s) => encodeURIComponent(String(s)).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));

// Reads a reply without ever holding more than `max` bytes: a feed that keeps sending is cut off, not stored.
async function readCapped(res, max) {
  const tooBig = () => Object.assign(new Error('response too large'), { fatal: true });
  if (Number(res.headers.get('content-length') || 0) > max) throw tooBig();
  if (!res.body || typeof res.body.getReader !== 'function') { const b = Buffer.from(await res.arrayBuffer()); if (b.length > max) throw tooBig(); return b; }
  const reader = res.body.getReader(); const chunks = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) { try { await reader.cancel(); } catch { /* already closed */ } throw tooBig(); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

// ------------------------------------------------------------------ polite fetcher
export class Fetcher {
  constructor({ fetchImpl = globalThis.fetch, timeoutMs = 30000, retries = 3, damagedRetries = 5, waitScale = 1, sleep = sleepReal, onRequest = () => {}, maxBytes = MAX_RESPONSE_BYTES, maxTotalBytes = MAX_TOTAL_BYTES } = {}) {
    Object.assign(this, { fetchImpl, timeoutMs, retries, damagedRetries, waitScale, sleep, onRequest, maxBytes, maxTotalBytes });
    this.bytes = 0; this.requests = 0; this.failures = []; this.consecutive = 0; this.stopped = false; this.coolUntil = 0;
  }
  _fail(url, error) {
    this.failures.push({ url, error });
    this.consecutive += 1;
    if (this.consecutive >= MAX_CONSECUTIVE_FAILURES) this.stopped = true;
  }
  // Returns the body (Buffer) or null. A reply that contains U+FFFD is a damaged copy (seen on the live feed on 2026-11-23): it is asked for again.
  async get(url) {
    if (this.stopped) { this._fail(url, 'skipped after repeated failures'); return null; }
    let last = 'unknown error'; let errors = 0; let damaged = 0;
    for (;;) {
      const hold = this.coolUntil - Date.now(); if (hold > 0) await this.sleep(hold);   // somebody was told to slow down: everybody waits
      this.requests += 1; this.onRequest(this.requests);
      let wait = 0; let retry = true;
      try {
        // redirect: 'manual' because this feed answers on its own address; being sent somewhere else is a refusal, never followed
        const res = await this.fetchImpl(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(this.timeoutMs), redirect: 'manual' });
        if (res.ok) {
          const body = await readCapped(res, this.maxBytes);
          this.bytes += body.length;
          if (this.bytes > this.maxTotalBytes) { this.stopped = true; throw Object.assign(new Error('the feed has sent more than a roll-in should need'), { fatal: true }); }
          if (!body.toString('utf8').includes('\ufffd')) { this.consecutive = 0; return body; }
          damaged += 1; last = 'damaged response (replacement characters)'; wait = 500 * damaged * this.waitScale; retry = damaged <= this.damagedRetries;
        } else {
          errors += 1; last = 'HTTP ' + res.status; wait = 2 ** errors * 1000 * this.waitScale;
          if ([400, 401, 403, 404].includes(res.status) || (res.status >= 300 && res.status < 400)) retry = false;      // not something a retry will fix (a redirect is never followed)
          const ra = res.headers.get('retry-after');
          if (ra && /^\d+$/.test(ra.trim())) { wait = Math.min(Number(ra), MAX_RETRY_AFTER_S) * 1000 * this.waitScale; this.coolUntil = Math.max(this.coolUntil, Date.now() + wait); }
          if (errors > this.retries) retry = false;
        }
      } catch (e) {
        errors += 1; last = (e && e.name === 'TimeoutError') ? 'timed out' : String((e && e.message) || e); wait = 2 ** errors * 1000 * this.waitScale;
        if (errors > this.retries || (e && e.fatal)) retry = false;
      }
      if (!retry || this.stopped) break;
      await this.sleep(wait);
    }
    this._fail(url, last);
    return null;
  }
}

async function poolMap(items, size, fn) {
  const out = new Array(items.length); let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(size, items.length)) }, worker));
  return out;
}

// ------------------------------------------------------------------ check: one request
// Returns {versionNumber, versionId, name}. Throws with a plain message when the feed does not answer sensibly.
export async function checkLatest({ feed = FEED, fetchImpl = globalThis.fetch, timeoutMs = 30000, waitScale = 1, sleep } = {}) {
  const f = new Fetcher({ fetchImpl, timeoutMs, retries: 1, waitScale, sleep });
  const url = `${feed.api}/version/latest`;
  const blob = await f.get(url);
  if (!blob) throw Object.assign(new Error(`The official feed did not answer (${(f.failures.at(-1) || {}).error || 'no reply'}).`), { requests: f.requests });
  let j; try { j = JSON.parse(blob.toString('utf8')); } catch { throw Object.assign(new Error('The official feed answered with something that is not data (a maintenance or block page?).'), { requests: f.requests }); }
  const v = j && j.versionNumber != null ? String(j.versionNumber).trim() : '';
  if (!VERSION_RE.test(v)) throw Object.assign(new Error(`The official feed reported a version the app does not understand (${v ? JSON.stringify(v).slice(0, 40) : 'none'}).`), { requests: f.requests });
  return { versionNumber: v, versionId: j.versionId ?? null, name: typeof j.name === 'string' ? j.name.slice(0, 80) : null, requests: f.requests };
}

// ------------------------------------------------------------------ pull: the roll-in download
// Builds <outRoot>/<version>.partial/, verifies it, then moves it to <outRoot>/<version>/. The previous version is never touched.
// Throws an Error (with .failures) when anything fails; then nothing is left behind except the previous copy.
export async function pullVersion({ version, outRoot, feed = FEED, fetchImpl = globalThis.fetch, parallel = 4, timeoutMs = 30000, retries = 3, extras = true, waitScale = 1, sleep, onProgress = () => {}, now = () => new Date(), maxBytes, maxTotalBytes, maxDetailRequests = MAX_DETAIL_REQUESTS }) {
  if (!VERSION_RE.test(String(version))) throw new Error('Refusing an odd version string.');
  parallel = Math.max(1, Math.min(6, parallel));
  const finalDir = path.join(outRoot, version);
  if (fs.existsSync(path.join(finalDir, 'manifest.json'))) throw Object.assign(new Error(`Version ${version} is already installed.`), { code: 'already_installed' });
  const work = finalDir + '.partial';
  fs.rmSync(work, { recursive: true, force: true });
  const started = now().toISOString().replace(/\.\d+Z$/, '+00:00');
  const prog = { step: 'starting', done: 0, total: 0 };
  const f = new Fetcher({ fetchImpl, timeoutMs, retries, waitScale, sleep, maxBytes, maxTotalBytes, onRequest: (n) => onProgress({ ...prog, requests: n }) });
  const tick = (step, total) => { if (step) prog.step = step; if (total !== undefined) prog.total = total; onProgress({ ...prog, requests: f.requests }); };
  const data = {}; let latestRaw = null;
  const fail = (message) => { fs.rmSync(work, { recursive: true, force: true }); throw Object.assign(new Error(message), { failures: f.failures.slice(0, 20), requests: f.requests }); };
  const parseJson = (url, blob) => { if (!blob) return null; try { return JSON.parse(blob.toString('utf8')); } catch { f._fail(url, 'response was not JSON (maintenance or block page?)'); return null; } };
  const saveRaw = (name, url, blob) => { const obj = parseJson(url, blob); if (obj !== null) { writeBytes(path.join(work, 'raw', name + '.json'), blob); data[name] = obj; } };

  try {
    // the version the feed says is latest (also checked here so a pull never runs against a feed that has changed its mind)
    const latestUrl = `${feed.api}/version/latest`;
    latestRaw = await f.get(latestUrl);
    const latestObj = parseJson(latestUrl, latestRaw);
    if (!latestObj || !latestObj.versionNumber) fail('The official feed did not say which version is latest.');
    if (String(latestObj.versionNumber).trim() !== version) fail(`The official feed now says ${latestObj.versionNumber} is the latest, not ${version}. Check for the new version again.`);
    prog.done = 1; tick('lists', Object.keys(LISTS).length + 2);
    const versionsUrl = `${feed.api}/version/list`;
    saveRaw('versions', versionsUrl, await f.get(versionsUrl));
    writeBytes(path.join(work, 'raw', 'version_latest.json'), latestRaw);
    prog.done += 1; tick();
    await poolMap(Object.entries(LISTS), parallel, async ([ep, name]) => { const url = `${feed.api}/${version}/${ep}`; saveRaw(name, url, await f.get(url)); prog.done += 1; tick(); });
    if (f.stopped) fail('The official feed kept refusing requests, so the roll-in stopped. Nothing was changed.');
    const jobs = DETAILS.map(([ep, list, idField, out]) => ({ ep, out, ids: (data[list] || []).map((r) => r[idField]).filter(Boolean) }));
    const detailTotal = jobs.reduce((n, j) => n + j.ids.length, 0);
    if (detailTotal > maxDetailRequests) fail(`The official feed lists ${detailTotal} records to fetch one by one, far more than the roughly 530 expected, so the roll-in stopped before asking for them. Nothing was changed.`);
    tick('records', prog.total + detailTotal + (extras ? EXTRAS.length : 0));
    for (const j of jobs) {
      const urls = j.ids.map((id) => `${feed.api}/${version}/${j.ep}/${quote(id)}`);
      const got = await poolMap(urls, parallel, async (url) => { const obj = parseJson(url, await f.get(url)); prog.done += 1; tick(); return obj; });
      const records = got.filter((x) => x !== null);
      writeBytes(path.join(work, 'raw', j.out + '.json'), Buffer.from(pyJson(records), 'utf8'));
      data[j.out] = records;
    }
    if (extras) {
      tick('mod files');
      for (const fn of EXTRAS) { const url = `${feed.clio}/${fn}`; const blob = await f.get(url); if (parseJson(url, blob) !== null) writeBytes(path.join(work, 'extras', fn), blob); prog.done += 1; tick(); }
    }
    if (f.failures.length) fail(`${f.failures.length} request(s) failed (first: ${f.failures[0].url} -> ${f.failures[0].error}). Nothing was changed.`);

    tick('building');
    for (const [name, obj] of Object.entries(data)) writeJson(path.join(work, 'clean', name + '.json'), cleanValue(obj));
    const { progression, abilitySources } = buildDerived(data);
    writeJson(path.join(work, 'derived', 'class_progression.json'), progression);
    writeJson(path.join(work, 'derived', 'ability_sources.json'), abilitySources);

    const files = {};
    for (const rel of walk(work).sort()) { const buf = fs.readFileSync(path.join(work, rel)); files[rel] = { bytes: buf.length, sha256: sha256(buf) }; }
    const manifest = {
      source: feed.api, rulesVersion: version, latest: latestObj, pulledAtUtc: started, finishedAtUtc: now().toISOString().replace(/\.\d+Z$/, '+00:00'),
      requests: f.requests, failures: f.failures,
      recordCounts: Object.fromEntries(Object.entries(data).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, Array.isArray(v) ? v.length : 1])), files,
    };
    writeJson(path.join(work, 'manifest.json'), manifest);
    // same bookkeeping file the pack importer writes, so the app reads and verifies both kinds of copy the same way
    writeJson(path.join(work, 'COPIED.json'), { rulesVersion: version, source: feed.api, pulledAtUtc: started, copiedAtUtc: now().toISOString().replace(/\.\d+Z$/, '+00:00'), origin: 'feed', files: Object.entries(files).map(([p, x]) => ({ path: p, bytes: x.bytes, sha256: x.sha256 })) });

    tick('verifying');
    const problems = verifyFolder(work, version);
    if (problems.length) fail('The new copy did not pass its checks (' + problems.slice(0, 3).join('; ') + '). Nothing was changed.');
    fs.mkdirSync(outRoot, { recursive: true });
    fs.renameSync(work, finalDir);
    tick('done');
    return { version, requests: f.requests, counts: manifest.recordCounts, dir: finalDir };
  } catch (e) {
    fs.rmSync(work, { recursive: true, force: true });
    if (!e.failures) { e.failures = f.failures.slice(0, 20); e.requests = f.requests; }
    throw e;
  }
}

// Checks a copy on disk: every file in COPIED.json matches its hash and the manifest, and everything the app reads is present.
export function verifyFolder(dir, version) {
  const bad = [];
  let copied, manifest;
  try { copied = JSON.parse(fs.readFileSync(path.join(dir, 'COPIED.json'), 'utf8')); manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); } catch { return ['manifest missing or unreadable']; }
  if (manifest.rulesVersion !== version) bad.push(`the data says it is version ${manifest.rulesVersion}, not ${version}`);
  for (const f of copied.files) {
    const file = path.join(dir, f.path);
    if (!fs.existsSync(file)) { bad.push(`${f.path} is missing`); continue; }
    const h = sha256(fs.readFileSync(file));
    if (h !== f.sha256 || h !== (manifest.files[f.path] || {}).sha256) bad.push(`${f.path} does not match its hash`);
  }
  for (const name of REQUIRED) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, 'clean', name + '.json'), 'utf8'));
      if (Array.isArray(j) ? j.length === 0 : !j || typeof j !== 'object') bad.push(`${name} is empty`);
    } catch { bad.push(`${name} is missing or not readable`); }
  }
  return bad;
}

// Removes half-finished downloads left by a crash or a restart.
export function cleanPartials(outRoot) {
  try { for (const d of fs.readdirSync(outRoot)) if (d.endsWith('.partial')) fs.rmSync(path.join(outRoot, d), { recursive: true, force: true }); } catch { /* nothing there */ }
}

// ------------------------------------------------------------------ what changed between two copies, by indexId (the pack's AI-NOTES.md rule 3)
const IGNORE = new Set(['id']);   // a database id that changes with every version
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).filter((k) => !IGNORE.has(k)).sort().map((k) => [k, canon(v[k])])) : v);
const NICE = { class_details: 'Classes', key_abilities: 'Key abilities', true_abilities: 'Abilities', item_details: 'Items', breakthroughs: 'Breakthroughs', keywords: 'Keywords', primary_race_details: 'Races', ancestry_details: 'Ancestries', monster_details: 'Monsters', monster_abilities: 'Monster abilities', monster_active_actions: 'Monster actions' };
export function diffVersions(oldDir, newDir, { limit = 12 } = {}) {
  const rd = (dir, n) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'clean', n + '.json'), 'utf8')); } catch { return []; } };
  const out = {};
  for (const fam of Object.keys(NICE)) {
    const a = new Map(rd(oldDir, fam).filter((r) => r && r.indexId).map((r) => [r.indexId, r])); const b = new Map(rd(newDir, fam).filter((r) => r && r.indexId).map((r) => [r.indexId, r]));
    const nm = (r) => String((r && r.name) || '').trim() || '(unnamed)';
    const added = [...b].filter(([k]) => !a.has(k)).map(([, r]) => nm(r));
    const removed = [...a].filter(([k]) => !b.has(k)).map(([, r]) => nm(r));
    const changed = [...b].filter(([k, r]) => a.has(k) && JSON.stringify(canon(a.get(k))) !== JSON.stringify(canon(r))).map(([, r]) => nm(r));
    out[fam] = { label: NICE[fam], added: added.length, removed: removed.length, changed: changed.length, names: { added: added.slice(0, limit), removed: removed.slice(0, limit), changed: changed.slice(0, limit) } };
  }
  const ruleChanged = ['rulebook', 'settings_guide', 'patch_notes'].filter((n) => { const x = rd(oldDir, n); const y = rd(newDir, n); return JSON.stringify(x) !== JSON.stringify(y); });
  return { families: out, textsChanged: ruleChanged, total: Object.values(out).reduce((n, x) => n + x.added + x.removed + x.changed, 0) };
}
