// Staff: check whether Angel's Sword has published a newer rules version, then (after a second confirmation) roll it in.
// Admin only. Two steps on purpose:
//   1. POST /api/staff/official/check     one request to the feed's version/latest; the answer is remembered for 24 hours
//   2. POST /api/staff/official/roll-in   needs {version, confirm:true} for the version the check found; downloads it gently into a
//                                          staging folder, verifies it, switches the app over, then runs the staff roll-out on it
// The previous version is never deleted or changed. Nothing here runs on a timer. Rules: docs/OFFICIAL-DATA.md.
import fs from 'node:fs';
import path from 'node:path';
import { v } from '../lib/validate.js';
import { E } from '../lib/http.js';
import { iso, parseJson, jstr, newId } from '../lib/util.js';
import { audit } from '../common.js';
import { FEED, checkLatest, pullVersion, cleanPartials, diffVersions, semverCmp } from '../official-sync.js';
import { configureOfficial, activeVersion, versionsAvailable, official, copyDir } from '../data/official.js';

const DAY = 24 * 3600 * 1000;
const RETRY_AFTER_ERROR = 5 * 60 * 1000;

export function register(app) {
  const r = app.router; const db = app.db; const cfg = app.config;
  const now = () => app.clock.now();
  const kvGet = (k) => { const row = db.get('SELECT value FROM site_kv WHERE key = ?', k); return row ? row.value : null; };
  const kvSet = (k, val) => db.run('INSERT INTO site_kv (key, value, version, updated_at) VALUES (?,?,1,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', k, val, now());
  const root = cfg.officialDir || null;                       // where rolled-in versions live; null when there is no data folder (in-memory test database)
  const feed = cfg.officialFeed || FEED;
  const fetchImpl = cfg.officialFetch || globalThis.fetch;
  const waitScale = cfg.officialWaitScale ?? 1;
  if (root) cleanPartials(root);
  configureOfficial({ root, active: kvGet('official_active') });
  const connLog = (kind, ok, note, user) => (app.connLog ? app.connLog(kind, ok, note, user) : undefined);

  const installedInfo = () => {
    const o = official(); if (!o.version) return null;
    return { version: o.version, origin: o.status.origin, pulledAtUtc: o.status.pulledAtUtc, copiedAtUtc: o.status.copiedAtUtc, counts: o.status.counts };
  };
  const checkOut = () => {
    const c = parseJson(kvGet('official_check'), null); if (!c) return null;
    const inUse = activeVersion();
    const latest = c.ok && c.latest ? c.latest.versionNumber : null;
    const result = !c.ok ? 'error' : !inUse ? 'newer' : semverCmp(latest, inUse) > 0 ? 'newer' : semverCmp(latest, inUse) === 0 ? 'up_to_date' : 'older';
    const fresh = c.ok && now() - c.at < DAY;
    return { checkedAt: iso(c.at), ok: !!c.ok, result, latest, message: c.message || '', nextCheckAt: iso(c.at + (c.ok ? DAY : RETRY_AFTER_ERROR)), canRollIn: result === 'newer' && fresh && !!root };
  };
  const jobOut = (j) => j && ({ id: j.id, state: j.state, version: j.version, step: j.step, done: j.done, total: j.total, requests: j.requests, message: j.message || '', startedAt: j.startedAt, ...(j.failures && j.failures.length ? { failures: j.failures.slice(0, 5) } : {}) });
  const statusOut = () => ({
    installed: installedInfo(), versions: versionsAvailable(), check: checkOut(), job: jobOut(app.officialJob || null), last: parseJson(kvGet('official_last_rollin'), null),
    feed: { host: new URL(feed.api).host }, canRollIn: !!root,
  });

  r.get('/api/staff/official', { auth: 'staff' }, () => statusOut());

  // Step 1: one request. Repeat clicks inside 24 hours (or 5 minutes after a failure) are answered from the saved result without asking again.
  r.post('/api/staff/official/check', { auth: 'admin' }, async (ctx) => {
    app.rateLimit(ctx, 'official-check', 6, 60 * 1000);
    if (app.officialJob && app.officialJob.state === 'running') throw E.conflict('A roll-in is running. Wait for it to finish.', 'busy');
    const saved = parseJson(kvGet('official_check'), null);
    if (saved && now() - saved.at < (saved.ok ? DAY : RETRY_AFTER_ERROR)) return { ...statusOut(), asked: false };
    if (!app.officialCheckBusy) {
      app.officialCheckBusy = (async () => {
        try {
          const l = await checkLatest({ feed, fetchImpl, waitScale });
          kvSet('official_check', jstr({ at: now(), ok: true, latest: { versionNumber: l.versionNumber, versionId: l.versionId, name: l.name }, message: '' }));
          connLog('check', true, `Asked the official feed for the latest version: ${l.versionNumber} (in use: ${activeVersion() || 'none'}). 1 request.`, ctx.user);
        } catch (e) {
          kvSet('official_check', jstr({ at: now(), ok: false, latest: null, message: e.message }));
          connLog('check', false, e.message, ctx.user);
        }
      })().finally(() => { app.officialCheckBusy = null; });
    }
    await app.officialCheckBusy;
    audit(app, ctx.user, 'Checked for a new official data version', (checkOut() || {}).latest || 'no answer');
    return { ...statusOut(), asked: true };
  });

  // Step 2: the confirmation. Only the version the check found, only after a fresh check, only when it is newer than the one in use.
  r.post('/api/staff/official/roll-in', { auth: 'admin', schema: v.obj({ version: v.str({ min: 1, max: 20 }), confirm: v.bool() }) }, (ctx) => {
    app.rateLimit(ctx, 'official-rollin', 3, 60 * 1000);
    if (!root) throw E.notAvailable('This copy of the app has no data folder to keep a new version in.');
    if (ctx.body.confirm !== true) throw E.badRequest('Confirm the roll-in first.', { code: 'confirm_required' });
    if (app.officialJob && app.officialJob.state === 'running') throw E.conflict('A roll-in is already running.', 'busy');
    const c = parseJson(kvGet('official_check'), null);
    if (!c || !c.ok || !c.latest) throw E.conflict('Check for the new version first.', 'not_checked');
    if (now() - c.at >= DAY) throw E.conflict('That check is more than a day old. Check again first.', 'check_again');
    const version = ctx.body.version.trim();
    if (c.latest.versionNumber !== version) throw E.conflict('That is not the version the check found. Check again.', 'version_mismatch');
    const inUse = activeVersion();
    if (inUse && semverCmp(version, inUse) <= 0) throw E.conflict(`Version ${version} is not newer than the ${inUse} in use.`, 'not_newer');
    if (versionsAvailable().includes(version)) throw E.conflict(`Version ${version} is already on this computer.`, 'already_installed');

    const job = app.officialJob = { id: newId('job'), state: 'running', version, startedAt: iso(now()), step: 'starting', done: 0, total: 0, requests: 0, message: '' };
    const user = ctx.user;
    (async () => {
      try {
        const res = await pullVersion({ version, outRoot: root, feed, fetchImpl, waitScale, onProgress: (p) => Object.assign(job, p) });
        job.step = 'switching';
        const diff = inUse ? diffVersions(copyDir(inUse), copyDir(version)) : null;
        kvSet('official_active', version);
        configureOfficial({ root, active: version });
        let rollout; try { rollout = app.runRollout ? app.runRollout('official', user) : null; } catch (e) { rollout = { error: e.message }; }
        const last = { version, previous: inUse, at: iso(now()), requests: res.requests, diff: diff && { total: diff.total, textsChanged: diff.textsChanged, families: Object.values(diff.families).filter((x) => x.added || x.removed || x.changed) }, rollout };
        kvSet('official_last_rollin', jstr(last));
        connLog('rollin', true, `Rolled in official data ${version}${inUse ? ` (was ${inUse})` : ''}: ${res.requests} requests, ${diff ? diff.total : 0} records added, removed or changed.`, user);
        audit(app, user, 'Rolled in official data', `${inUse || 'none'} -> ${version}`);
        job.state = 'done'; job.step = 'done'; job.message = `Version ${version} is now in use.`;
      } catch (e) {
        connLog('rollin', false, `Roll-in of ${version} failed: ${e.message} The version in use (${inUse || 'none'}) was not changed.`, user);
        audit(app, user, 'Roll-in of official data failed', version);
        job.state = 'failed'; job.step = 'failed'; job.message = `${e.message} Nothing was changed; ${inUse || 'the previous copy'} is still in use.`; job.failures = e.failures || [];
        job.requests = e.requests || job.requests;
      }
    })();
    return { __status: 202, body: { job: jobOut(job) } };
  });
}
