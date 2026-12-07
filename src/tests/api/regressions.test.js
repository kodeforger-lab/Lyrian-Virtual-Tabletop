// One test per QA bug filed against the backend (BUGS.md), so a regression names the bug it reopens.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server/app.js';
import { startApp, unique } from './helpers.js';

let t; let admin; let guest; let user;
before(async () => { t = await startApp(); admin = t.client(); await admin.signIn('Mara'); guest = t.client(); user = t.client(); await user.signIn(unique('Reg')); });
after(async () => { await t.stop(); });
const tile = (id, extra = {}) => ({ id, type: 'text', title: 'T ' + id, style: 'card', aud: 'all', cfg: { body: 'secret ' + id }, ...extra });

test('BUG-013: inherited property names are not known fields', async () => {
  for (const key of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', '__defineGetter__', 'propertyIsEnumerable', 'toLocaleString', '__lookupGetter__']) {
    const a = await user.patch('/api/account', { displayName: unique('Ok'), [key]: 'y' });
    assert.equal(a.status, 400, key); assert.equal(a.body.error.code, 'validation_failed');
    assert.equal((await user.post('/api/games', { name: 'k', [key]: 1 })).status, 400, key);
  }
  const raw = await admin.raw('PUT', '/api/pages/setup/draft', { rawBody: '{"doc":{"__proto__":{"polluted":1},"tiles":[]}}', headers: { 'content-type': 'application/json' } });
  assert.equal(raw.status, 400);
  assert.equal({}.polluted, undefined);
});

test('BUG-014: a tile hidden on every device is not delivered; hidden on some devices still is', async () => {
  const lay = (hide) => ({ order: ['gone', 'part'], hide });
  const put = await admin.put('/api/pages/help/draft', { doc: { tiles: [tile('gone'), tile('part')], layout: { desktop: lay(['gone', 'part']), tablet: lay(['gone']), phone: lay(['gone']) } } });
  assert.equal(put.status, 200);
  await admin.post('/api/pages/help/publish', {});
  for (const c of [guest, user, admin]) {
    const body = (await c.get('/api/pages/help')).text;
    assert.ok(!body.includes('secret gone'), 'content of the fully hidden tile is not in the payload');
    assert.ok(body.includes('secret part'), 'a tile visible on at least one device is still delivered');
  }
  const preview = await admin.put('/api/pages/help/draft', { doc: { tiles: [tile('gone'), tile('part')] } });
  assert.equal(preview.status, 200);
  assert.ok((await admin.get('/api/pages/help?preview=1')).text.includes('secret gone'), 'staff preview shows everything');
  await admin.del('/api/pages/help/draft');
});

test('BUG-015: executable or protocol-relative links are refused in tile lines and footer lines', async () => {
  const bad = ['Evil | javascript:alert(1) | n', 'Evil | data:text/html,<script>alert(1)</script>', 'Evil | //evil.example', 'x | JaVa\tScRiPt:alert(1)', 'x | vbscript:x', 'x | file:///etc/passwd', '  javascript:alert(1)'];
  for (const items of bad) {
    const r = await admin.put('/api/pages/help/draft', { doc: { tiles: [{ ...tile('l1'), type: 'links', cfg: { items } }] } });
    assert.equal(r.status, 400, items); assert.equal(r.body.error.details[0].field, 'tiles.l1.cfg.items');
  }
  const fine = await admin.put('/api/pages/help/draft', { doc: { tiles: [{ ...tile('l2'), type: 'links', cfg: { items: 'Rulebook | #rulebook | note\nSite | https://example.test/x\n@k-help\nNote: opens at 8 | plain text' } }] } });
  assert.equal(fine.status, 200, JSON.stringify(fine.body));
  await admin.del('/api/pages/help/draft');
  const live = (await guest.get('/api/footer')).body.footer;
  for (const [field, val] of [['legal', 'x javascript:alert(1)'.replace('x ', '')], ['contact', 'data:text/html,hi'], ['about', '//evil.example']]) {
    assert.equal((await admin.put('/api/footer/draft', { footer: { ...live, [field]: val } })).status, 400, field);
  }
  const cols = live.cols.map((c, i) => (i === 0 ? { ...c, items: 'Evil | javascript:alert(1)' } : c));
  assert.equal((await admin.put('/api/footer/draft', { footer: { ...live, cols } })).status, 400);
  assert.equal((await admin.put('/api/footer/draft', { footer: live })).status, 200);
  await admin.del('/api/footer/draft');
});

test('BUG-016: look-alike names collide with the real name or are refused', async () => {
  for (const name of ['Ｍａｒａ', 'ᴹᵃʳᵃ', 'Mara ', 'MARA']) {
    const r = await user.patch('/api/account', { displayName: name });
    assert.equal(r.status, 409, name); assert.equal(r.body.error.code, 'name_taken');
  }
  for (const name of ['Mаra', 'Rооk', 'Mαra']) {
    const r = await user.patch('/api/account', { displayName: name });
    assert.equal(r.status, 400, name + ' mixes scripts'); assert.match(JSON.stringify(r.body.error.details), /writing systems/);
  }
  // v0.5.20: a new account cannot take a look-alike of an existing name either.
  for (const name of ['Ｍａｒａ', 'MARA', 'ᴹᵃʳᵃ']) { const s = await t.client().post('/api/auth/signup', { displayName: name, password: 'a long enough phrase' }); assert.equal(s.status, 409, name); assert.equal(s.body.error.code, 'name_taken'); }
  assert.equal((await t.client().post('/api/auth/signup', { displayName: 'Mаra', password: 'a long enough phrase' })).status, 400, 'mixed writing systems');
  assert.equal((await t.client().post('/api/auth/dev-signin', { displayName: 'Мара Д' })).status, 200, 'a pure single-script name is still fine');
  assert.equal((await t.client().post('/api/auth/dev-signin', { displayName: 'José Ñandú' })).status, 200, 'accented Latin is still fine');
  assert.equal((await admin.post('/api/staff/roster', { name: 'Rооk', level: 'moderator' })).status, 400);
});

test('BUG-017: tile span is 3..12, or 0 for automatic', async () => {
  for (const [span, status] of [[0, 200], [3, 200], [12, 200], [1, 400], [2, 400], [13, 400], [-1, 400]]) {
    assert.equal((await admin.put('/api/pages/help/draft', { doc: { tiles: [tile('sp', { span })] } })).status, status, 'span ' + span);
  }
  assert.equal((await admin.put('/api/pages/help/draft', { doc: { tiles: [tile('sp', { span: '4' })] } })).status, 400);
  await admin.del('/api/pages/help/draft');
});

test('BUG-018: outsiders get 403/404 before any schema feedback on game-scoped writes', async () => {
  const outsider = t.client(); await outsider.signIn(unique('Out'));
  const rows = [['POST', '/api/games/gam_marsh/session'], ['PUT', '/api/games/gam_marsh/me/character'], ['PUT', '/api/games/gam_marsh/me/ready'], ['POST', '/api/games/gam_marsh/members/usr_marn/save-decision'], ['POST', '/api/games/gam_marsh/spectate-requests/spq_x'], ['PATCH', '/api/games/gam_marsh'], ['POST', '/api/games/gam_marsh/leave']];
  for (const [m, p] of rows) {
    const r = await outsider.raw(m, p, { body: { bogus: 1 } });
    assert.ok([403, 404].includes(r.status), `${m} ${p} -> ${r.status}`);
  }
  for (const [m, p] of rows) assert.equal((await outsider.raw(m, p.replace('gam_marsh', 'gam_ashes'), { body: { bogus: 1 } })).status, 404, 'private game: ' + p);
  const velka = t.client(); await velka.signIn('Velka');
  assert.equal((await velka.post('/api/games/gam_marsh/session', { action: 'nope' })).status, 400, 'the GM still gets validation feedback');
});

test('BUG-019: invite codes are 10 characters and guessing is limited', async () => {
  const lim = await startApp({ rateLimit: true });
  try {
    const c = lim.client(); await c.signIn(unique('Guess'));
    let last;
    for (let i = 0; i < 16; i++) last = await c.post('/api/games/join-by-code', { code: 'ZZZZZZZZZ' + (i % 10) });
    assert.equal(last.status, 429); assert.equal(last.body.error.code, 'rate_limited');
    const other = lim.client(); await other.signIn(unique('Guess'));
    assert.equal((await other.post('/api/games/join-by-code', { code: 'ZZZZZZZZZZ' })).status, 404, 'another user is not locked out by one user guessing');
  } finally { await lim.stop(); }
});

test('BUG-011: DATA_DIR is honoured and created; LYRIANVTT_DB overrides it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvtt-dd-'));
  const target = path.join(dir, 'nested', 'data');
  const saved = { d: process.env.DATA_DIR, b: process.env.LYRIANVTT_DB };
  try {
    process.env.DATA_DIR = target; delete process.env.LYRIANVTT_DB;
    const app = await createApp({ devAuth: true, samples: true, publicDir: dir, quiet: true, tickMs: 0 });
    assert.equal(app.config.dbFile, path.join(target, 'lyrianvtt.db'));
    assert.ok(fs.existsSync(path.join(target, 'lyrianvtt.db')));
    await app.close();
    process.env.LYRIANVTT_DB = path.join(dir, 'exact.db');
    const app2 = await createApp({ devAuth: true, samples: true, publicDir: dir, quiet: true, tickMs: 0 });
    assert.equal(app2.config.dbFile, path.join(dir, 'exact.db'));
    await app2.close();
  } finally { for (const [k, v] of [['DATA_DIR', saved.d], ['LYRIANVTT_DB', saved.b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } fs.rmSync(dir, { recursive: true, force: true }); }
});

test('BUG-012 (v0.5.20 rule): the developer sign-in is off unless the code building the app asks for it; the environment cannot ask', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvtt-da-'));
  const saved = { n: process.env.NODE_ENV, d: process.env.LYRIANVTT_DEV_AUTH };
  const make = async (opts) => { const a = await createApp({ dbFile: path.join(dir, Math.random() + '.db'), publicDir: dir, quiet: true, tickMs: 0, ...opts }); const on = a.config.devAuth; await a.close(); return on; };
  try {
    delete process.env.NODE_ENV; delete process.env.LYRIANVTT_DEV_AUTH;
    assert.equal(await make({}), false, 'off by default');
    process.env.LYRIANVTT_DEV_AUTH = '1'; assert.equal(await make({}), false, 'the old setting does nothing');
    assert.equal(await make({ devAuth: true }), true, 'the test suites ask in code');
    process.env.NODE_ENV = 'production'; assert.equal(await make({ devAuth: true }), false, 'never in production');
  } finally { for (const [k, v] of [['NODE_ENV', saved.n], ['LYRIANVTT_DEV_AUTH', saved.d]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } fs.rmSync(dir, { recursive: true, force: true }); }
  const off = await startApp({ devAuth: false });
  try { assert.equal((await off.client().post('/api/auth/dev-signin', { displayName: 'Mara' })).status, 404); assert.equal((await off.client().get('/api/health')).body.devAuth, false); } finally { await off.stop(); }
});
