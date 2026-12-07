// v0.5.22: a signed-in person links Google or Discord to their account, signs in to that same account either way, and can unlink it
// again, but never their last way in. An outside account that already belongs to another site account is refused, never merged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.js';
import { standIn, hop, cookieOf } from '../support/oauth-standin.mjs';

const PW = 'correct horse battery';
const signup = async (t, name) => { const c = t.client(); const r = await c.post('/api/auth/signup', { displayName: name, password: PW }); assert.equal(r.status, 200, r.text); c.csrf = r.body.user.csrf; c.user = r.body.user; return c; };
const state = (url) => new URL(url).searchParams.get('state');
// The browser's part of linking: ask, go to the provider, come back with the code.
const link = async (t, c, provider, { cookie } = {}) => {
  const r = await c.post(`/api/account/link/${provider}`); if (r.status !== 200) return { start: r };
  const oc = (r.setCookie.find((x) => x.startsWith('lvtt_oauth=')) || '').split(';')[0];
  const back = await hop(t.base, `/api/auth/oauth/${provider}/callback?code=c&state=${state(r.body.url)}`, `${cookie ?? c.cookie}; ${oc}`);
  return { start: r, back, to: back.headers.get('location'), oc };
};
const providersOf = async (c) => (await c.get('/api/me')).body.user.providers.map((p) => p.provider);
const signInWith = async (t, provider) => { const s = await hop(t.base, `/api/auth/oauth/${provider}/start`); const d = await hop(t.base, `/api/auth/oauth/${provider}/callback?code=c&state=${state(s.headers.get('location'))}`, cookieOf(s, 'lvtt_oauth')); const sid = cookieOf(d, 'lvtt_sid'); return sid ? (await (await fetch(t.base + '/api/me', { headers: { cookie: sid } })).json()).user : null; };

test('linking Google to a password account: the same account is then reached either way; unlinking takes it off again', async () => {
  const p = await standIn(); p.setUser({ sub: 'g-777', name: 'Some Google Name' }); const t = await startApp({ devAuth: false, samples: false, oauth: { google: p.opts() } });
  try {
    const c = await signup(t, 'Linker Lou'); assert.deepEqual(await providersOf(c), ['name']);
    assert.equal((await t.client().post('/api/account/link/google')).status, 401, 'signed-in accounts only');
    assert.equal((await c.post('/api/account/link/patreon')).status, 404); const off = await c.post('/api/account/link/discord'); assert.equal(off.status, 404); assert.equal(off.body.error.code, 'not_available');
    const r = await link(t, c, 'google');
    assert.equal(r.start.status, 200); const q = new URL(r.start.body.url).searchParams; assert.equal(r.start.body.url.split('?')[0], `${p.base}/authorize`); assert.equal(q.get('code_challenge_method'), 'S256'); assert.equal(q.get('redirect_uri'), `${t.base}/api/auth/oauth/google/callback`);
    assert.match(r.start.setCookie.join(';'), /lvtt_oauth=google\.[\w-]+\.[\w-]+\.usr_[0-9a-f]+; HttpOnly; SameSite=Lax; Path=\/api\/auth\/oauth/);
    assert.equal(r.back.status, 302); assert.equal(r.to, '/#/account?link=done'); assert.equal(cookieOf(r.back, 'lvtt_sid'), '', 'linking does not start a new sign-in');
    assert.deepEqual(await providersOf(c), ['name', 'google']); assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM users').n, 1, 'no second account was made');
    assert.equal(t.app.db.get("SELECT simulated FROM identities WHERE subject = 'g-777'").simulated, 0);
    // signing in with Google now reaches this account, with its own name kept
    const via = await signInWith(t, 'google'); assert.equal(via.id, c.user.id); assert.equal(via.displayName, 'Linker Lou');
    // linking again is refused; the same Google account again is simply already done
    const again = await c.post('/api/account/link/google'); assert.equal(again.status, 409); assert.equal(again.body.error.code, 'already_linked');
    // unlink: needs the security token like any change; afterwards Google no longer reaches this account
    assert.equal((await t.client().raw('DELETE', '/api/account/link/google')).status, 401);
    const un = await c.del('/api/account/link/google'); assert.equal(un.status, 200, un.text); assert.deepEqual(un.body.user.providers.map((x) => x.provider), ['name']);
    assert.equal((await c.del('/api/account/link/google')).status, 404); assert.equal((await c.del('/api/account/link/patreon')).status, 404);
    const stranger = await signInWith(t, 'google'); assert.notEqual(stranger.id, c.user.id, 'after unlinking, that Google account is a separate account again');
    assert.equal(t.app.db.get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND (text LIKE 'Google was linked%' OR text LIKE 'Google was unlinked%')", c.user.id).n, 2);
  } finally { await t.stop(); await p.close(); }
});

test('an outside account that already signs in to another account is refused, not merged; a reply is good only for the account and browser that asked', async () => {
  const p = await standIn(); const t = await startApp({ devAuth: false, samples: false, oauth: { google: p.opts(), discord: p.opts('disc') } });
  try {
    // Greta signs in with Google first, so that Google account is hers
    p.setUser({ sub: 'g-900', name: 'Greta' }); const greta = await signInWith(t, 'google'); assert.ok(greta);
    const lou = await signup(t, 'Linker Lou'); const before = t.app.db.get('SELECT COUNT(*) AS n FROM identities').n;
    const taken = await link(t, lou, 'google'); assert.equal(taken.to, '/#/account?link=taken'); assert.deepEqual(await providersOf(lou), ['name']); assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM identities').n, before);
    assert.equal(t.app.db.get('SELECT user_id FROM identities WHERE subject = ?', 'g-900').user_id, greta.id, 'still hers');
    // a reply used by someone else: signed out, or signed in as a different account, with Lou's cookie
    p.setUser({ sub: 'g-901', name: 'Fresh' }); const eve = await signup(t, 'Eve Other'); const asked = p.seen.filter((x) => x.url === '/token').length;
    const start = await lou.post('/api/account/link/google'); const oc = start.setCookie.find((x) => x.startsWith('lvtt_oauth=')).split(';')[0]; const st = state(start.body.url);
    for (const cookie of [oc, `${eve.cookie}; ${oc}`]) { const r = await hop(t.base, `/api/auth/oauth/google/callback?code=c&state=${st}`, cookie); assert.equal(r.headers.get('location'), '/#/account?link=problem'); }
    const wrongState = await hop(t.base, `/api/auth/oauth/google/callback?code=c&state=nope`, `${lou.cookie}; ${oc}`); assert.equal(wrongState.headers.get('location'), '/#/account?link=problem');
    assert.equal(t.app.db.get("SELECT COUNT(*) AS n FROM identities WHERE subject = 'g-901'").n, 0); const askedAfter = () => p.seen.filter((x) => x.url === '/token').length;
    // a link cookie cannot be swapped onto the other provider's address
    const cross = await hop(t.base, `/api/auth/oauth/discord/callback?code=c&state=${st}`, `${lou.cookie}; ${oc}`); assert.equal(cross.headers.get('location'), '/#/account?link=problem');
    assert.equal(askedAfter(), asked, 'the provider was not asked for any of those');
    // the honest reply still works afterwards with a fresh request
    assert.equal((await link(t, lou, 'google')).to, '/#/account?link=done'); assert.deepEqual(await providersOf(lou), ['name', 'google']);
  } finally { await t.stop(); await p.close(); }
});

test('the last way in cannot be unlinked: an account with only Google keeps it until it has a password or a second link', async () => {
  const p = await standIn(); p.setUser({ sub: 'g-1', name: 'Only Google' }); const t = await startApp({ devAuth: false, samples: false, oauth: { google: p.opts(), discord: p.opts('disc') } });
  try {
    const s = await hop(t.base, '/api/auth/oauth/google/start'); const d = await hop(t.base, `/api/auth/oauth/google/callback?code=c&state=${state(s.headers.get('location'))}`, cookieOf(s, 'lvtt_oauth'));
    const c = t.client(); c.cookie = cookieOf(d, 'lvtt_sid'); c.csrf = (await c.get('/api/me')).body.user.csrf;
    const last = await c.del('/api/account/link/google'); assert.equal(last.status, 409); assert.equal(last.body.error.code, 'last_sign_in'); assert.deepEqual(await providersOf(c), ['google']);
    // with Discord linked as well, either one may go, but not both
    p.setUser({ id: '424242', global_name: 'Disc Name' }); assert.equal((await link(t, c, 'discord')).to, '/#/account?link=done'); assert.deepEqual((await providersOf(c)).sort(), ['discord', 'google']);
    assert.equal((await c.del('/api/account/link/google')).status, 200); assert.equal((await c.del('/api/account/link/discord')).status, 409);
    // with a password, the last link may go too
    assert.equal((await c.post('/api/account/password', { next: PW })).status, 200); assert.equal((await c.del('/api/account/link/discord')).status, 200); assert.deepEqual(await providersOf(c), ['name']);
    assert.equal((await t.client().post('/api/auth/signin', { displayName: 'Only Google', password: PW })).status, 200);
  } finally { await t.stop(); await p.close(); }
});
