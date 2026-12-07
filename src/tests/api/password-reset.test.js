// v0.5.21: getting back into an account without email. A recovery code shown once to its owner, a one-time reset code an Admin makes,
// and a command-line code for whoever runs the server. Only hashes are stored, and nobody sees or sets another person's password.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { startApp } from './helpers.js';
import { createApp } from '../../server/app.js';

const normal = (opts = {}) => startApp({ devAuth: false, samples: false, ...opts });
const PW = 'correct horse battery', NEW = 'a brand new phrase', CODE = /^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/;
const signup = async (t, name, password = PW) => { const c = t.client(); const r = await c.post('/api/auth/signup', { displayName: name, password }); assert.equal(r.status, 200, r.text); c.csrf = r.body.user.csrf; c.user = r.body.user; return { c, code: r.body.recoveryCode }; };
const reset = (t, displayName, code, password = NEW) => t.client().post('/api/auth/reset', { displayName, code, password });
const admin = async (t) => { const { c } = await signup(t, 'Site Owner'); assert.equal((await c.post('/api/auth/claim-admin', { code: t.app.adminSetupCode })).status, 200); return c; };

test('a new account is shown a recovery code once; with the name it sets a new password, ends every sign-in and is replaced', async () => {
  const t = await normal();
  try {
    const { c, code } = await signup(t, 'Forgetful Fern'); assert.match(code, CODE);
    assert.equal(c.user.recoveryCode, true); const stored = t.app.db.get('SELECT hash FROM recovery_codes').hash; assert.match(stored, /^[0-9a-f]{64}$/); assert.ok(!JSON.stringify(t.app.db.all('SELECT * FROM recovery_codes')).includes(code), 'only a hash is kept');
    assert.doesNotMatch(JSON.stringify((await c.get('/api/me')).body), new RegExp(code), 'never sent again');
    // refused: wrong code, unknown name (the same answer), another account's code, a weak new password (which does not spend the code)
    const other = await signup(t, 'Other Olive');
    const wrong = await reset(t, 'Forgetful Fern', 'AAAAA-BBBBB-CCCCC-DDDDD'), nobody = await reset(t, 'Nobody Here', code);
    assert.equal(wrong.status, 401); assert.equal(wrong.body.error.code, 'bad_code'); assert.deepEqual(wrong.body, nobody.body); assert.equal(wrong.setCookie.length, 0);
    assert.equal((await reset(t, 'Forgetful Fern', other.code)).status, 401); assert.equal((await reset(t, 'Forgetful Fern', code, 'short')).status, 400);
    assert.equal((await t.client().post('/api/auth/reset', { displayName: 'Forgetful Fern', code, password: NEW, staff: 'admin' })).status, 400);
    assert.equal((await c.get('/api/me')).body.authenticated, true, 'nothing changed yet');
    // the reset: typed loosely, any case
    const done = await t.client().post('/api/auth/reset', { displayName: 'forgetful fern', code: ` ${code.toLowerCase()} `, password: NEW });
    assert.equal(done.status, 200, done.text); assert.equal(done.body.user.id, c.user.id); assert.match(done.body.recoveryCode, CODE); assert.notEqual(done.body.recoveryCode, code); assert.match(done.setCookie.join(';'), /lvtt_sid=/);
    assert.equal((await c.get('/api/me')).body.authenticated, false, 'the old sign-in is ended');
    assert.equal((await t.client().post('/api/auth/signin', { displayName: 'Forgetful Fern', password: PW })).status, 401); assert.equal((await t.client().post('/api/auth/signin', { displayName: 'Forgetful Fern', password: NEW })).status, 200);
    assert.equal((await reset(t, 'Forgetful Fern', code, 'yet another phrase')).status, 401, 'the used code is dead'); assert.equal((await reset(t, 'Forgetful Fern', done.body.recoveryCode, 'yet another phrase')).status, 200, 'the new one works');
    assert.equal(t.app.db.get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND text LIKE 'Your password was reset%'", c.user.id).n, 2, 'the account is told');
  } finally { await t.stop(); }
});

test('wrong codes count against the name like wrong passwords: ten, and the name is locked for the right code too', async () => {
  const t = await normal();
  try {
    const { code } = await signup(t, 'Guessed Gus');
    for (let i = 0; i < 10; i++) assert.equal((await reset(t, 'Guessed Gus', `WRONG-WRONG-WRONG-WRON${i}`)).status, 401);
    assert.equal((await reset(t, 'Guessed Gus', code)).status, 429); assert.equal((await t.client().post('/api/auth/signin', { displayName: 'Guessed Gus', password: PW })).status, 429, 'one count for the name');
  } finally { await t.stop(); }
});

test('a new recovery code needs the current password and replaces the old one', async () => {
  const t = await normal();
  try {
    const { c, code } = await signup(t, 'Renewing Ren');
    assert.equal((await t.client().post('/api/account/recovery-code', { current: PW })).status, 401);
    assert.equal((await c.post('/api/account/recovery-code', {})).status, 403); assert.equal((await c.post('/api/account/recovery-code', { current: 'not it at all' })).status, 403);
    const r = await c.post('/api/account/recovery-code', { current: PW }); assert.equal(r.status, 200, r.text); assert.match(r.body.recoveryCode, CODE);
    assert.equal((await reset(t, 'Renewing Ren', code)).status, 401); assert.equal((await reset(t, 'Renewing Ren', r.body.recoveryCode)).status, 200);
    // deleting the account takes its codes with it
    const again = t.client(); const s = await again.post('/api/auth/signin', { displayName: 'Renewing Ren', password: NEW }); again.csrf = s.body.user.csrf;
    assert.equal((await again.raw('DELETE', '/api/account', { body: { confirm: true } })).status, 200); assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM recovery_codes').n, 0);
  } finally { await t.stop(); }
});

test('an Admin makes a one-time reset code for an account: once, for 24 hours, audited, and the account is told; nobody else can', async () => {
  const t = await normal();
  try {
    const owner = await admin(t); const { c: lost } = await signup(t, 'Lost Lena'); const { c: plain } = await signup(t, 'Plain Pat');
    for (const c of [plain, t.client()]) assert.ok([401, 403].includes((await c.post('/api/staff/reset-code', { name: 'Lost Lena' })).status));
    assert.equal((await owner.post('/api/staff/reset-code', { name: 'Nobody Here' })).status, 404); assert.equal((await owner.post('/api/staff/reset-code', { name: 'Lost Lena', password: NEW })).status, 400, 'an Admin cannot send a password');
    const first = await owner.post('/api/staff/reset-code', { name: 'lost lena' }); assert.equal(first.status, 200, first.text);
    assert.equal(first.body.name, 'Lost Lena'); assert.match(first.body.code, CODE); assert.equal(first.body.hours, 24); assert.ok(Math.abs(Date.parse(first.body.expiresAt) - t.app.clock.now() - 24 * 3600000) < 5000);
    assert.ok(!JSON.stringify(t.app.db.all('SELECT * FROM reset_codes')).includes(first.body.code));
    assert.equal(t.app.db.get("SELECT COUNT(*) AS n FROM audit WHERE action = 'Made a password reset code' AND detail = 'Lost Lena'").n, 1);
    assert.equal(t.app.db.get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND text LIKE 'Staff made a password reset code%'", lost.user.id).n, 1);
    // a second code replaces the first; a code for one account does not open another
    const second = await owner.post('/api/staff/reset-code', { name: 'Lost Lena' });
    assert.equal((await reset(t, 'Lost Lena', first.body.code)).status, 401); assert.equal((await reset(t, 'Plain Pat', second.body.code)).status, 401);
    const ok = await reset(t, 'Lost Lena', second.body.code); assert.equal(ok.status, 200); assert.match(ok.body.recoveryCode, CODE);
    assert.equal((await reset(t, 'Lost Lena', second.body.code, 'yet another phrase')).status, 401, 'once only'); assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM reset_codes').n, 0);
    assert.equal((await lost.get('/api/me')).body.authenticated, false);
    // after 24 hours a code has run out
    const late = await owner.post('/api/staff/reset-code', { name: 'Plain Pat' }); t.app.clock.advance(24 * 3600000 + 1000);
    assert.equal((await reset(t, 'Plain Pat', late.body.code)).status, 401);
  } finally { await t.stop(); }
});

test('whoever runs the server makes a reset code from the command line, for when the Admin is locked out', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvtt-rc-')); const file = path.join(dir, 'lyrianvtt.db'); const pub = path.join(dir, 'p'); fs.mkdirSync(pub); fs.writeFileSync(path.join(pub, 'index.html'), 'x');
  const run = (...args) => spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/reset-code.mjs', ...args], { env: { ...process.env, LYRIANVTT_DB: file }, encoding: 'utf8', timeout: 20000 });
  try {
    assert.match(run('Anyone').stderr, /There is no database/);
    const app = await createApp({ dbFile: file, publicDir: pub, quiet: true, tickMs: 0, rateLimit: false, autoBackup: false }); await app.listen(0); const base = `http://127.0.0.1:${app.port}`;
    const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
    assert.equal((await post('/api/auth/signup', { displayName: 'Locked Admin', password: PW })).status, 200);
    try {
      assert.equal(run().status, 2); const none = run('Nobody', 'Here'); assert.equal(none.status, 1); assert.match(none.stderr, /No account is named "Nobody Here"/);
      const r = run('locked', 'admin'); assert.equal(r.status, 0, r.stderr); const m = /\n {4}([A-Z2-9]{5}(?:-[A-Z2-9]{5}){3})\n/.exec(r.stdout); assert.ok(m, r.stdout); assert.match(r.stdout, /A one-time reset code for Locked Admin/);
      // the running site accepts it
      const ok = await post('/api/auth/reset', { displayName: 'Locked Admin', code: m[1], password: NEW }); assert.equal(ok.status, 200); assert.equal((await post('/api/auth/signin', { displayName: 'Locked Admin', password: NEW })).status, 200);
      assert.equal(app.db.get("SELECT who_name FROM audit WHERE action = 'Made a password reset code from the command line'").who_name, 'Server operator');
    } finally { await app.close(); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
