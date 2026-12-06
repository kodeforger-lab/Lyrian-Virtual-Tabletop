// What happens when the feed misbehaves. The rule: the version in use is never changed unless every request succeeded and the copy verified.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp } from './helpers.js';
import { makeFeed, bump } from './feed-stub.js';
import { pullVersion } from '../../server/official-sync.js';
import { activeVersion } from '../../server/data/official.js';

const until = async (fn, ms = 20000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timed out waiting'); await new Promise((r) => setTimeout(r, 25)); } };
async function withApp(feed, fn, opts = {}) {
  const t = await startApp({ officialFetch: feed.fetch, officialWaitScale: 0, ...opts });
  const admin = t.client(); await admin.signIn('Mara');
  try { await fn({ t, admin }); } finally { await t.stop(); }
}
const roll = async (admin, version) => {
  await admin.post('/api/staff/official/check', {});
  const r = await admin.post('/api/staff/official/roll-in', { version, confirm: true });
  assert.equal(r.status, 202, JSON.stringify(r.body));
  return until(async () => { const j = (await admin.get('/api/staff/official')).body.job; return j && j.state !== 'running' ? j : null; });
};
const partials = (t) => { try { return fs.readdirSync(t.app.config.officialDir).filter((d) => d.endsWith('.partial')); } catch { return []; } };

test('a failed download changes nothing: the old version stays in use, no half copy is left, and the failure is logged', async () => {
  const feed = makeFeed({ version: '0.13.4', edit: bump, failWhen: (u) => u.includes('/item/') });
  await withApp(feed, async ({ t, admin }) => {
    const j = await roll(admin, '0.13.4');
    assert.equal(j.state, 'failed'); assert.match(j.message, /Nothing was changed/); assert.match(j.message, /0\.13\.3 is still in use|0\.13\.3/);
    assert.ok(j.failures.length > 0 && j.failures.every((f) => f.url.includes('/item/')), 'says which requests failed');
    assert.equal(activeVersion(), '0.13.3');
    assert.equal((await admin.get('/api/staff/official')).body.installed.version, '0.13.3');
    assert.deepEqual(partials(t), []);
    assert.ok(!fs.existsSync(path.join(t.app.config.officialDir, '0.13.4')), 'no new version folder');
    assert.equal(t.app.db.get("SELECT value FROM site_kv WHERE key = 'official_active'"), undefined, 'the choice of version did not change');
    assert.ok((await admin.get('/api/staff/connections')).body.log.some((l) => l.kind === 'rollin' && !l.ok));
    assert.ok(feed.asked.length < 549 + 60, 'it stopped asking once the server kept refusing');
  });
});

test('it stops by itself after 10 failures in a row instead of asking for the other 500 records', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'rollin-stop-'));
  const feed = makeFeed({ version: '0.13.4', failWhen: (u) => u.includes('/class/') });
  await assert.rejects(pullVersion({ version: '0.13.4', outRoot: out, fetchImpl: feed.fetch, waitScale: 0, sleep: async () => {} }), (e) => { assert.ok(e.failures.length >= 10); return true; });
  const classAsks = feed.asked.filter((u) => u.includes('/class/')).length;
  assert.ok(classAsks <= 10 * 4 + 4 * 4, `asked ${classAsks} times for classes, then stopped`);
  assert.deepEqual(fs.readdirSync(out), [], 'nothing left behind');
  fs.rmSync(out, { recursive: true, force: true });
});

test('a damaged reply (replacement characters) is asked for again and never saved', async () => {
  const base = makeFeed({ version: '0.13.4', edit: bump });
  const seen = new Map();
  const fetchImpl = async (url, init) => {
    const res = await base.fetch(url, init);
    if (String(url).endsWith('/0.13.4/classes')) { const n = (seen.get(url) || 0) + 1; seen.set(url, n); if (n <= 2) return new Response((await res.text()).replace('"name":"', '"name":"���'), { status: 200 }); }
    return res;
  };
  await withApp({ fetch: fetchImpl, asked: base.asked }, async ({ t, admin }) => {
    const j = await roll(admin, '0.13.4');
    assert.equal(j.state, 'done', j.message);
    assert.equal(seen.get('https://clio-proxy.angelssword.com/api/ttrpg/0.13.4/classes'), 3, 'asked three times: two damaged, one clean');
    for (const f of walk(path.join(t.app.config.officialDir, '0.13.4'))) assert.ok(!fs.readFileSync(f, 'utf8').includes('�'), `${path.basename(f)} has no replacement characters`);
  });
});
function walk(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)])); }

test('"slow down" (Retry-After) makes every worker wait, not just the one that was told', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'rollin-slow-'));
  const feed = makeFeed({ version: '0.13.4' }); let told = false;
  const fetchImpl = async (url, init) => { if (!told && String(url).includes('/0.13.4/classes')) { told = true; return new Response('slow down', { status: 429, headers: { 'retry-after': '7' } }); } return feed.fetch(url, init); };
  const waits = [];
  await pullVersion({ version: '0.13.4', outRoot: out, fetchImpl, sleep: async (ms) => { waits.push(ms); }, waitScale: 1 });
  const long = waits.filter((w) => w > 6000 && w <= 7000);
  assert.ok(long.length >= 2, `the others waited too (waits over 6 s: ${long.length})`);
  fs.rmSync(out, { recursive: true, force: true });
});

test('a feed that has changed its mind, or answers with a block page, is refused before anything is written', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'rollin-mind-'));
  const moved = makeFeed({ version: '0.13.5' });
  await assert.rejects(pullVersion({ version: '0.13.4', outRoot: out, fetchImpl: moved.fetch, waitScale: 0, sleep: async () => {} }), /now says 0\.13\.5 is the latest, not 0\.13\.4/);
  assert.equal(moved.asked.length, 1, 'only the one request that showed it');
  const page = async () => new Response('<html>Maintenance</html>', { status: 200 });
  await assert.rejects(pullVersion({ version: '0.13.4', outRoot: out, fetchImpl: page, waitScale: 0, sleep: async () => {} }), /did not say which version/);
  await assert.rejects(pullVersion({ version: '../evil', outRoot: out, fetchImpl: page }), /odd version/);
  assert.deepEqual(fs.readdirSync(out), []);
  fs.rmSync(out, { recursive: true, force: true });
});

test('check handles an unreachable feed, a block page, a nonsense version and an older one; none of them changes anything', async () => {
  for (const [feedOpts, want, msg] of [
    [{ status: 503 }, 'error', /did not answer/],
    [{ version: 'banana' }, 'error', /version the app does not understand/],
    [{ version: '0.13.2' }, 'older', null],
    [{ version: '0.13.3' }, 'up_to_date', null],
  ]) {
    const feed = makeFeed(feedOpts);
    await withApp(feed, async ({ admin }) => {
      const r = await admin.post('/api/staff/official/check', {});
      assert.equal(r.status, 200); assert.equal(r.body.check.result, want); assert.equal(r.body.check.canRollIn, false);
      if (msg) assert.match(r.body.check.message, msg);
      assert.equal(r.body.installed.version, '0.13.3');
      const before = feed.asked.length;
      await admin.post('/api/staff/official/check', {});
      assert.equal(feed.asked.length, before, 'a repeat click asks nobody (5 minutes after a failure, a day after an answer)');
      assert.equal((await admin.post('/api/staff/official/roll-in', { version: feed.version, confirm: true })).status, 409);
    });
  }
});

test('an app with no data folder (in-memory database) refuses to roll in and says why', async () => {
  const feed = makeFeed({ version: '0.13.4', edit: bump });
  await withApp(feed, async ({ admin }) => {
    await admin.post('/api/staff/official/check', {});
    const r = await admin.post('/api/staff/official/roll-in', { version: '0.13.4', confirm: true });
    assert.equal(r.status, 501); assert.equal((await admin.get('/api/staff/official')).body.canRollIn, false);
  }, { officialDir: null });
});
