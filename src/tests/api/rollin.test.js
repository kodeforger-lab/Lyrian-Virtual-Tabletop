// "Check for new version", then a second confirmation to "Roll in". Everything runs against a stand-in feed: no test touches the real servers.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp, unique } from './helpers.js';
import { makeFeed, bump, SHIPPED, NEW_ITEM } from './feed-stub.js';
import { pullVersion, htmlToText } from '../../server/official-sync.js';
import { verifyCopy, activeVersion } from '../../server/data/official.js';

const sha = (f) => fs.readFileSync(f);
const walkFiles = (dir, base = dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walkFiles(path.join(dir, d.name), base) : [path.relative(base, path.join(dir, d.name))]));
const until = async (fn, ms = 20000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timed out waiting'); await new Promise((r) => setTimeout(r, 25)); } };

test('the download makes exactly the files the pack\'s own script made for 0.13.3 (clean, derived and extras byte for byte)', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'rollin-parity-'));
  const feed = makeFeed({ version: '0.13.3' });
  const res = await pullVersion({ version: '0.13.3', outRoot: out, fetchImpl: feed.fetch, waitScale: 0, sleep: async () => {} });
  assert.equal(res.requests, 549, 'about the 545 the pack documents');
  let same = 0;
  for (const dir of ['clean', 'derived', 'extras']) for (const f of fs.readdirSync(path.join(SHIPPED, dir))) {
    assert.ok(sha(path.join(out, '0.13.3', dir, f)).equals(sha(path.join(SHIPPED, dir, f))), `${dir}/${f} is identical to the pack's`);
    same++;
  }
  assert.ok(same >= 26, 'every shipped data file was compared');
  assert.ok(feed.maxInflight <= 4, 'never more than 4 requests at a time, saw ' + feed.maxInflight);
  assert.deepEqual([...feed.userAgents].map((u) => /lyrianvtt/.test(u)), [true], 'says who is asking');
  assert.ok(feed.asked.every((u) => u.startsWith('https://clio-proxy.angelssword.com/api/ttrpg/') || u.startsWith('https://clio.angelssword.com/characterbuilder/data/')), 'only the feed');
  assert.equal(walkFiles(out).filter((f) => f.includes('.partial')).length, 0, 'no staging folder left');
  fs.rmSync(out, { recursive: true, force: true });
});

test('htmlToText gives what the pack\'s own html_to_text gave for the same input (answers recorded from lyrian_pull.py)', () => {
  const cases = [
    ['<p>One &amp; two</p><p>Next&nbsp;line</p>', 'One & two\nNext line'], ['<ul><li>a</li><li>b</li></ul>', '- a\n\n- b'], ['x<br>y', 'x\ny'], ['x<br/>y', 'x\n\ny'],
    ['a  <b>bold</b>   c &lt;tag&gt; <!-- note -->', 'a bold c <tag>'], ['<p>Fire &amp;amp; ice</p>', 'Fire & ice'], ['1 < 2 and <i>3</i> > 2', '1 < 2 and 3 > 2'],
    ['<h2>Title</h2><p>Body</p>', 'Title\nBody'], ['<div>a</div><div>b</div>', 'a\nb'], ['Tom &amp Jerry<br>x', 'Tom & Jerry\nx'], ['<p class="x y">q</p>', 'q'], ['<p>&#8217;s &#x41;</p>', '’s A'],
  ];
  for (const [html, want] of cases) assert.equal(htmlToText(html), want, html);
});

let t; let feed; let admin; let mod; let guest;
const NEWER = '0.13.4';
before(async () => {
  feed = makeFeed({ version: NEWER, edit: bump });
  t = await startApp({ officialFetch: feed.fetch, officialWaitScale: 0 });
  admin = t.client(); await admin.signIn('Mara'); mod = t.client(); await mod.signIn('Dev'); guest = t.client();
});
after(async () => { await t.stop(); });

test('check and roll-in belong to admins; moderators may look; guests may not', async () => {
  assert.equal((await guest.get('/api/staff/official')).status, 401);
  assert.equal((await mod.get('/api/staff/official')).status, 200);
  assert.equal((await mod.post('/api/staff/official/check', {})).status, 403);
  assert.equal((await mod.post('/api/staff/official/roll-in', { version: NEWER, confirm: true })).status, 403);
  const s = (await admin.get('/api/staff/official')).body;
  assert.match(s.installed.version, /^0\.13\.3$/); assert.equal(s.installed.origin, 'pack'); assert.equal(s.check, null); assert.equal(s.job, null); assert.equal(s.canRollIn, true);
  assert.equal(feed.asked.length, 0, 'looking at the screen asks nobody');
});

test('roll-in is refused before a check, without the confirmation, for another version, or for an old one', async () => {
  const go = (body) => admin.post('/api/staff/official/roll-in', body);
  assert.equal((await go({ version: NEWER, confirm: true })).body.error.code, 'not_checked');
  assert.equal((await go({ version: NEWER })).status, 400);
  assert.equal((await go({ version: NEWER, confirm: 'yes' })).status, 400);
  assert.equal((await go({ version: '../../x', confirm: true })).status, 409, 'odd versions never reach the downloader');
  assert.equal(feed.asked.length, 0, 'none of that asked the feed anything');
});

test('check: one request, the answer is remembered, repeat clicks ask nobody', async () => {
  const r = await admin.post('/api/staff/official/check', {});
  assert.equal(r.status, 200); assert.equal(r.body.asked, true);
  assert.equal(feed.asked.length, 1); assert.ok(feed.asked[0].endsWith('/version/latest'));
  assert.equal(r.body.check.result, 'newer'); assert.equal(r.body.check.latest, NEWER); assert.equal(r.body.check.canRollIn, true);
  assert.ok(Date.parse(r.body.check.nextCheckAt) - Date.parse(r.body.check.checkedAt) >= 24 * 3600 * 1000 - 1000, 'next check allowed after a day');
  for (let i = 0; i < 3; i++) { const again = await admin.post('/api/staff/official/check', {}); assert.equal(again.body.asked, false); }
  assert.equal(feed.asked.length, 1, 'still one request');
  assert.equal(activeVersion(), '0.13.3', 'checking changes nothing');
  assert.ok((await admin.get('/api/staff/connections')).body.log.some((l) => l.kind === 'check' && /0\.13\.4/.test(l.message)), 'written to the connection log');
});

test('roll-in refuses a version the check did not find, and one that is not newer', async () => {
  const go = (body) => admin.post('/api/staff/official/roll-in', body);
  assert.equal((await go({ version: '0.13.5', confirm: true })).body.error.code, 'version_mismatch');
  assert.equal((await go({ version: NEWER, confirm: false })).status, 400);
  assert.equal(feed.asked.length, 1, 'still only the check');
});

test('roll-in: downloads gently, verifies, switches over, keeps the old copy, and shows what changed', async () => {
  // a staff record that disagrees with the new official wording, to see the roll-out use it
  const ab = 'Warning Shot';
  const rec = (await admin.post('/api/staff/content', { kind: 'Ability', name: ab, text: 'Staff wording that differs.' })).body.item;
  const before = fs.readdirSync(path.join(SHIPPED, 'clean')).map((f) => sha(path.join(SHIPPED, 'clean', f)).toString('base64'));
  const start = await admin.post('/api/staff/official/roll-in', { version: NEWER, confirm: true });
  assert.equal(start.status, 202); assert.equal(start.body.job.state, 'running');
  assert.equal((await admin.post('/api/staff/official/roll-in', { version: NEWER, confirm: true })).status, 409, 'a second one is refused while it runs');
  const done = await until(async () => { const j = (await admin.get('/api/staff/official')).body.job; return j && j.state !== 'running' ? j : null; });
  assert.equal(done.state, 'done', done.message);
  assert.equal(done.requests, feed.asked.length - 1, 'the job counts every request it made');
  assert.ok(done.requests >= 540 && done.requests <= 560, 'about 545 requests, saw ' + done.requests);
  assert.ok(feed.maxInflight <= 4, 'never more than 4 at a time');

  const s = (await admin.get('/api/staff/official')).body;
  assert.equal(s.installed.version, NEWER); assert.equal(s.installed.origin, 'feed'); assert.ok(s.versions.includes('0.13.3') && s.versions.includes(NEWER), 'the old copy is kept');
  assert.equal(s.check.result, 'up_to_date', 'the check now reads up to date');
  assert.equal(s.last.version, NEWER); assert.equal(s.last.previous, '0.13.3');
  const fam = Object.fromEntries(s.last.diff.families.map((x) => [x.label, x]));
  assert.equal(fam.Abilities.changed, 1); assert.deepEqual(fam.Abilities.names.changed, [ab]);
  assert.equal(fam.Items.added, 1); assert.deepEqual(fam.Items.names.added, [NEW_ITEM]);
  assert.equal(s.last.diff.total, 2);
  assert.equal(s.last.rollout.decision_needed, 1, 'the staff edit that differs is sent for a decision');

  // the app now shows the new version's wording, from the copy in the data folder
  const st = (await guest.get('/api/official/status')).body; assert.equal(st.version, NEWER);
  const items = (await guest.get('/api/official/items')).body; assert.ok(JSON.stringify(items).includes(NEW_ITEM));
  // the shipped copy was not touched
  assert.deepEqual(fs.readdirSync(path.join(SHIPPED, 'clean')).map((f) => sha(path.join(SHIPPED, 'clean', f)).toString('base64')), before);
  assert.deepEqual(verifyCopy('0.13.3').bad, []); assert.deepEqual(verifyCopy(NEWER).bad, []);
  assert.equal(fs.readdirSync(path.join(t.app.config.officialDir)).filter((d) => d.endsWith('.partial')).length, 0);
  // the Roll-outs page has the decision, with the real new wording
  const ro = (await admin.get('/api/staff/rollouts')).body.rollouts.find((x) => x.recordId === rec.id);
  assert.equal(ro.outcome, 'decision_needed'); assert.match(ro.officialText, /Updated wording for the stand-in feed\./); assert.equal(ro.staffText, 'Staff wording that differs.');
  // audit and connection log
  assert.ok((await admin.get('/api/staff/audit')).body.entries.some((e) => /Rolled in official data/.test(e.action || e.what || JSON.stringify(e))));
  assert.ok((await admin.get('/api/staff/connections')).body.log.some((l) => l.kind === 'rollin' && l.ok && /0\.13\.4/.test(l.message)));
  // and it is not offered again
  assert.equal((await admin.post('/api/staff/official/roll-in', { version: NEWER, confirm: true })).status, 409);
});

test('the chosen version survives a restart of the app', async () => {
  await t.app.close();
  const again = await startApp({ dbFile: t.app.config.dbFile, officialDir: t.app.config.officialDir, officialFetch: feed.fetch, officialWaitScale: 0 });
  try { assert.equal(activeVersion(), NEWER); } finally { await again.app.close(); }
  t.stop = async () => {};   // the first helper's folder is removed below
  fs.rmSync(path.dirname(t.app.config.dbFile), { recursive: true, force: true });
});
