// Search (command palette), "what next" card (GET /api/me/next) and the onboarding checklist.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique } from './helpers.js';

let t; let guest; let admin;
before(async () => { t = await startApp(); guest = t.client(); admin = t.client(); await admin.signIn('Mara'); });
after(async () => { await t.stop(); });
const mk = async (p = 'U') => { const c = t.client(); await c.signIn(unique(p)); return c; };
const mkChar = async (c, extra = {}) => (await c.post('/api/characters', { name: unique('Hero'), ...extra })).body.character;
const group = (body, name) => (body.groups.find((g) => g.group === name) || { results: [] }).results;

test('search: short or odd queries are an empty answer, never an error; control characters are stripped', async () => {
  for (const q of ['', 'a', ' x ', '%00', '\u0001\u0002']) { const r = await guest.get(`/api/search?q=${encodeURIComponent(q)}`); assert.equal(r.status, 200, JSON.stringify(q)); assert.deepEqual(r.body.groups, []); }
  const long = await guest.get(`/api/search?q=${'wolf'.repeat(100)}`); assert.equal(long.status, 200); assert.ok(long.body.q.length <= 60);
  const r = await guest.get('/api/search?q=%3Cscript%3E'); assert.equal(r.status, 200); assert.equal(r.body.q, '<script>', 'echoed as data, never interpreted');
  assert.equal((await guest.get('/api/search?q=wolf&x=1')).status, 200);
});

test('search: guests get open pages, public games, rulebook link-outs, compendium and help; never private games', async () => {
  const wolf = (await guest.get('/api/search?q=wolf')).body;
  const comp = group(wolf, 'Compendium'); assert.ok(comp.length > 0 && comp.every((x) => x.href.startsWith('#/compendium?q=')), 'compendium hits open the compendium filtered');
  const rule = (await guest.get('/api/search?q=combat')).body;
  for (const x of group(rule, 'Rulebook')) { assert.match(x.href, /^https:\/\//); assert.equal(x.note, 'Official rulebook'); }
  const pages = (await guest.get('/api/search?q=comp')).body;
  assert.ok(group(pages, 'Page').some((x) => x.title === 'Compendium' && x.href === '#/compendium'));
  assert.ok(!group((await guest.get('/api/search?q=account')).body, 'Page').some((x) => x.title === 'Account'), 'signed-in pages are not offered to guests');
  assert.ok(!group((await guest.get('/api/search?q=staff')).body, 'Page').length, 'the staff page is not offered to guests');
  const games = (await guest.get('/api/search?q=marsh')).body;
  assert.ok(group(games, 'Game').some((x) => x.title === 'Marsh Crossing One-Shot' && x.href === '#/room/gam_marsh'));
  assert.deepEqual(group((await guest.get('/api/search?q=ashes')).body, 'Game'), [], 'a private game is not found by a guest');
  const help = (await guest.get('/api/search?q=rulebook')).body;
  assert.ok(group(help, 'Help').length >= 1, 'FAQ tiles are searched');
  assert.ok(!('Character' in Object.fromEntries(help.groups.map((g) => [g.group, 1]))), 'guests have no Character group');
  assert.ok((await guest.get('/api/search?q=tiles')).body.groups.some((g) => g.group === 'News'), 'news tiles are searched');
  for (const g of (await guest.get('/api/search?q=an')).body.groups) assert.ok(g.results.length <= 8, 'at most 8 per group');
});

test('search: signed-in users find their own characters and games they may see; private games stay private', async () => {
  const a = await mk('Seek'); const b = await mk('Other');
  const mine = await mkChar(a); const theirs = await mkChar(b, { name: 'Zzyzx Nobody' });
  const r = (await a.get(`/api/search?q=${mine.name.slice(0, 8)}`)).body;
  assert.deepEqual(group(r, 'Character').map((x) => [x.title, x.href]), [[mine.name, `#/sheet/${mine.id}`]]);
  assert.deepEqual(group((await a.get('/api/search?q=zzyzx')).body, 'Character'), [], 'never someone else’s character');
  assert.ok(group((await a.get('/api/search?q=account')).body, 'Page').some((x) => x.href === '#/account'));
  const secret = unique('Hushed');
  const g = (await b.post('/api/games', { name: secret })).body.game; // private by default
  assert.equal(group((await a.get(`/api/search?q=${secret}`)).body, 'Game').length, 0, 'not listed for an outsider');
  assert.equal(group((await b.get(`/api/search?q=${secret}`)).body, 'Game').length, 1, 'listed for the GM');
  assert.equal(group((await guest.get(`/api/search?q=${secret}`)).body, 'Game').length, 0);
  void theirs; void g;
  assert.deepEqual(group((await admin.get('/api/search?q=staff')).body, 'Page').map((x) => x.href), ['#/staff'], 'staff get the staff page');
});

test('search: tiles follow audience and hide rules (a tile nobody can see is not searchable)', async () => {
  const tile = (id, aud, q, extra = {}) => ({ id, type: 'faq', title: 'Q ' + id, style: 'card', aud, cfg: { items: `${q} | answer for ${id}` }, ...extra });
  const lay = (hide) => ({ order: ['t_all', 't_in', 't_gone'], hide });
  const put = await admin.put('/api/pages/help/draft', { doc: { tiles: [tile('t_all', 'all', 'Zebrafish open'), tile('t_in', 'in', 'Zebrafish members'), tile('t_gone', 'all', 'Zebrafish hidden')], layout: { desktop: lay(['t_gone']), tablet: lay(['t_gone']), phone: lay(['t_gone']) } } });
  assert.equal(put.status, 200); assert.equal((await admin.post('/api/pages/help/publish', {})).status, 200);
  const user = await mk('Reader');
  assert.deepEqual(group((await guest.get('/api/search?q=zebrafish')).body, 'Help').map((x) => x.title), ['Zebrafish open']);
  assert.deepEqual(group((await user.get('/api/search?q=zebrafish')).body, 'Help').map((x) => x.title).sort(), ['Zebrafish members', 'Zebrafish open']);
  assert.ok(!JSON.stringify((await admin.get('/api/search?q=zebrafish')).body).includes('hidden'), 'hidden everywhere means not delivered, and not searchable');
});

test('search: rate limited per address even for guests', async () => {
  const t2 = await startApp({ rateLimit: true }); const g = t2.client();
  try {
    let limited = 0; for (let i = 0; i < 260; i++) { const r = await g.get('/api/search?q=wolf'); if (r.status === 429) { limited++; assert.ok(r.headers.get('retry-after')); break; } }
    assert.equal(limited, 1, 'the 241st search in a minute is refused with Retry-After');
  } finally { await t2.stop(); }
});

// ---------------------------------------------------------------- /api/me/next
const next = async (c) => { const r = await c.get('/api/me/next'); assert.equal(r.status, 200); return r.body; };
const shape = (n) => { assert.deepEqual(Object.keys(n).sort(), ['journey', 'params', 'primary', 'secondary', 'state', 'waiting']); assert.ok(n.primary && n.primary.action && n.primary.href.startsWith('#/')); assert.ok(Array.isArray(n.secondary) && n.secondary.length <= 2); assert.ok(Number.isInteger(n.waiting) && n.waiting >= 0); return n; };

test('next: guest', async () => {
  const n = shape(await next(guest));
  assert.equal(n.state, 'guest'); assert.equal(n.primary.href, '#/signin'); assert.equal(n.journey.current, 'signin'); assert.equal(n.waiting, 0);
  assert.deepEqual(n.journey.steps.map((s) => s.key), ['signin', 'character', 'table', 'ready', 'enter']);
});

test('next: new player walks no_character -> no_game -> continue_game and the journey tracks it', async () => {
  const u = await mk('New');
  let n = shape(await next(u));
  assert.equal(n.state, 'no_character'); assert.equal(n.primary.href, '#/create'); assert.equal(n.journey.current, 'character');
  assert.deepEqual(n.journey.steps.map((s) => s.done), [true, false, false, false, false]);
  const ch = await mkChar(u);
  n = shape(await next(u)); assert.equal(n.state, 'no_game'); assert.equal(n.primary.href, '#/games'); assert.equal(n.journey.current, 'table');
  await u.post('/api/games/gam_marsh/join', {});
  n = shape(await next(u)); assert.equal(n.state, 'continue_game'); assert.deepEqual(n.params.game, { id: 'gam_marsh', name: 'Marsh Crossing One-Shot' });
  assert.equal(n.primary.href, '#/room/gam_marsh'); assert.equal(n.journey.current, 'ready');
  assert.equal(n.params.character, null); assert.deepEqual(n.secondary, [{ action: 'choose_character', href: '#/room/gam_marsh' }], 'has characters but none chosen: offer to choose');
  await u.put('/api/games/gam_marsh/me/character', { characterId: ch.id, saveMode: 'new' });
  await u.put('/api/games/gam_marsh/me/ready', { ready: true });
  n = shape(await next(u)); assert.equal(n.state, 'continue_game'); assert.deepEqual(n.params.character, { id: ch.id, name: ch.name }); assert.equal(n.params.ready, true); assert.equal(n.journey.current, 'enter');
});

test('next: player of a live session: choose a character, then enter the table; the journey ends after the first visit', async () => {
  const T = await (async () => { const gm = await mk('Gm'); const g = (await gm.post('/api/games', { name: unique('Live') })).body.game; await gm.patch(`/api/games/${g.id}`, { vis: 'public', open: true }); return { gm, id: g.id }; })();
  const p = await mk('Pl'); await p.post(`/api/games/${T.id}/join`, {});
  const q = await mk('Ready'); await q.post(`/api/games/${T.id}/join`, {}); const qc = await mkChar(q);
  await q.put(`/api/games/${T.id}/me/character`, { characterId: qc.id, saveMode: 'new' }); await q.put(`/api/games/${T.id}/me/ready`, { ready: true });
  assert.equal((await next(T.gm)).state, 'gm_players_ready', 'the GM is told players are ready');
  assert.equal((await T.gm.post(`/api/games/${T.id}/session`, { action: 'start' })).status, 200);
  const gmN = shape(await next(T.gm)); assert.equal(gmN.state, 'gm_live'); assert.equal(gmN.primary.href, `#/table/${T.id}`);
  let n = shape(await next(p)); assert.equal(n.state, 'live_choose_character'); assert.equal(n.primary.href, `#/room/${T.id}`);
  const pc = await mkChar(p);
  assert.equal((await p.put(`/api/games/${T.id}/me/character`, { characterId: pc.id, saveMode: 'shared' })).status, 409, 'live: only a plain new save');
  assert.equal((await p.put(`/api/games/${T.id}/me/character`, { characterId: pc.id, saveMode: 'new' })).status, 200, 'but nobody is stuck outside a live session');
  assert.equal((await p.put(`/api/games/${T.id}/me/character`, { characterId: null, saveMode: 'new' })).status, 409, 'once chosen it is locked');
  n = shape(await next(p)); assert.equal(n.state, 'live_enter'); assert.equal(n.primary.href, `#/table/${T.id}`); assert.deepEqual(n.params.character, { id: pc.id, name: pc.name });
  assert.deepEqual(n.secondary.map((s) => s.action), ['change_character', 'open_room']);
  assert.ok(n.journey && n.journey.steps.find((s) => s.key === 'enter').done === false);
  assert.equal((await p.get(`/api/games/${T.id}/table`)).status, 200);
  n = await next(p); assert.equal(n.journey, null, 'omitted once the user has entered a table');
  const spec = await mk('Watch'); await spec.post(`/api/games/${T.id}/spectate`, {});
  assert.notEqual((await next(spec)).state, 'live_enter', 'spectators are not players');
  assert.ok((await next(spec)).journey, 'and watching a table does not end the checklist');
});

test('next: GM states gm_players_ready, gm_no_scene, gm_live (also paused)', async () => {
  const gm = await mk('Gm2'); const g = (await gm.post('/api/games', { name: unique('Prep') })).body.game;
  let n = shape(await next(gm)); assert.equal(n.state, 'gm_no_scene'); assert.equal(n.primary.href, `#/table/${g.id}`); assert.deepEqual(n.params.game, { id: g.id, name: g.name });
  assert.notEqual(n.state, 'no_character', 'a GM is not asked for a character');
  assert.equal((await gm.get(`/api/games/${g.id}/table`)).status, 200, 'opening the table prepares scene 1');
  n = shape(await next(gm)); assert.equal(n.state, 'continue_game');
  await gm.patch(`/api/games/${g.id}`, { vis: 'public', open: true });
  const p = await mk('P'); await p.post(`/api/games/${g.id}/join`, {}); const c = await mkChar(p);
  await p.put(`/api/games/${g.id}/me/character`, { characterId: c.id, saveMode: 'new' }); await p.put(`/api/games/${g.id}/me/ready`, { ready: true });
  n = shape(await next(gm)); assert.equal(n.state, 'gm_players_ready'); assert.deepEqual([n.params.n, n.params.m], [1, 1]);
  await gm.post(`/api/games/${g.id}/session`, { action: 'start' }); await gm.post(`/api/games/${g.id}/session`, { action: 'pause' });
  n = await next(gm); assert.equal(n.state, 'gm_live'); assert.equal(n.params.session, 'paused');
  assert.equal((await next(p)).state, 'live_enter', 'the player of a paused session can still enter');
});

test('next: invitation, session_soon, save_pending, level_up, gm_no_game, with `waiting` counting the others', async () => {
  const gm = await mk('Gm3'); const g = (await gm.post('/api/games', { name: unique('Inv') })).body.game;
  const u = await mk('Inv'); await mkChar(u);
  await gm.post('/api/friends/requests', { userId: u.user.id }); // friendship is required to invite
  const reqs = (await u.get('/api/friends')).body; const rq = (reqs.requests || reqs.incoming || [])[0];
  if (rq) await u.post(`/api/friends/requests/${rq.id}/accept`, {});
  const inv = await gm.post('/api/invitations', { gameId: g.id, toUserId: u.user.id });
  assert.equal(inv.status, 200, inv.text);
  let n = shape(await next(u)); assert.equal(n.state, 'invitation'); assert.equal(n.params.game.id, g.id); assert.equal(n.params.from.id, gm.user.id); assert.equal(n.params.invitation, inv.body.invitation.id); assert.equal(n.waiting, 0);
  // a level-up exists only at a table: a character holding EXP that is not seated anywhere does not count
  const lvlChar = await mkChar(u, { classes: [['Fighter', 1]], exp: 150 });
  n = await next(u); assert.equal(n.state, 'invitation'); assert.equal(n.waiting, 0, 'EXP on a character that sits at no table is not a level-up');
  await u.post(`/api/invitations/${inv.body.invitation.id}/accept`, {});
  assert.equal((await u.put(`/api/games/${g.id}/me/character`, { characterId: lvlChar.id, saveMode: 'new' })).status, 200);
  n = shape(await next(u)); assert.equal(n.state, 'level_up'); assert.equal(n.params.exp, 150); assert.equal(n.params.ip, 0); assert.equal(n.params.game.id, g.id); assert.equal(n.primary.href, `#/levelup/${g.id}`); assert.equal(n.waiting, 0);
  // session soon: an event in 3 hours and I am not ready
  await gm.patch(`/api/games/${g.id}`, { vis: 'public' });
  const when = new Date(Date.now() + 3 * 3600 * 1000).toISOString();
  assert.equal((await gm.post(`/api/games/${g.id}/events`, { title: 'Session two', startsAt: when })).status, 200);
  n = shape(await next(u)); assert.equal(n.state, 'session_soon'); assert.equal(n.params.when, when); assert.equal(n.params.game.id, g.id);
  const far = new Date(Date.now() + 3 * 86400000).toISOString();
  const v = await mk('Far'); await v.post(`/api/games/${g.id}/join`, {}); await gm.post(`/api/games/${g.id}/events`, { title: 'Later', startsAt: far });
  // save_pending: a shared save needs the GM's approval
  const chars = (await u.get('/api/characters')).body.characters; const pick = chars[0];
  await u.put(`/api/games/${g.id}/me/character`, { characterId: pick.id, saveMode: 'shared' });
  n = shape(await next(u)); assert.equal(n.state, 'session_soon', 'session_soon outranks a pending save');
  await gm.del(`/api/games/${g.id}/events/${(await gm.get(`/api/games/${g.id}/calendar`)).body.events.find((e) => e.title === 'Session two').id}`).catch(() => {});
});

test('next: save_pending, level_up and gm_no_game each lead when nothing outranks them', async () => {
  const gm = await mk('Gm4'); const g = (await gm.post('/api/games', { name: unique('Sv') })).body.game; await gm.patch(`/api/games/${g.id}`, { vis: 'public', open: true }); await gm.get(`/api/games/${g.id}/table`);
  const u = await mk('Sv'); const c = await mkChar(u); await u.post(`/api/games/${g.id}/join`, {});
  await u.put(`/api/games/${g.id}/me/character`, { characterId: c.id, saveMode: 'master' });
  let n = shape(await next(u)); assert.equal(n.state, 'save_pending'); assert.equal(n.params.game.id, g.id); assert.equal(n.primary.href, `#/room/${g.id}`); assert.equal(n.waiting, 0);
  await gm.post(`/api/games/${g.id}/members/${u.user.id}/save`, { decision: 'approve' }).catch(() => {});
  const lf = await mk('Lfg'); assert.equal((await lf.post('/api/lfg', { kind: 'Looking for players', text: 'Two seats open on Saturday.' })).status, 200);
  n = shape(await next(lf)); assert.equal(n.state, 'gm_no_game'); assert.equal(n.primary.href, '#/games');
  const seeker = await mk('Seek'); await seeker.post('/api/lfg', { kind: 'Looking for a game', text: 'Evenings, new to the system.' });
  assert.equal((await next(seeker)).state, 'no_character', 'looking for a game is not the same as running one');
});

test('next: staff_queue, then staff_empty when the queue is clear; moderators never see admin-only counts', async () => {
  const mod = t.client(); await mod.signIn('Dev');
  let n = shape(await next(admin)); assert.equal(n.state, 'staff_queue'); assert.match(n.primary.href, /^#\/staff\/(reports|support|submissions|alerts|rollouts)$/);
  assert.ok(n.params.counts.reports > 0 && 'submissions' in n.params.counts);
  n = await next(mod); assert.equal(n.state, 'staff_queue'); assert.ok(!('submissions' in n.params.counts) && !('rollouts' in n.params.counts), 'a moderator is not shown admin-only counts');
  t.app.db.run("UPDATE reports SET status = 'Resolved'"); t.app.db.run("UPDATE tickets SET status = 'Resolved'");
  assert.equal((await admin.put('/api/staff/alerts/threshold', { threshold: 999 })).status, 200);
  n = shape(await next(admin)); assert.equal(n.state, 'staff_empty'); assert.equal(n.primary.href, '#/staff');
  const mgm = await (async () => { const c = t.client(); await c.signIn('Rook'); return c; })();
  assert.notEqual((await next(mgm)).state, 'staff_empty', 'only staff get staff states');
});

test('onboarding checklist: two items, idempotent, owner only, never leaks internal keys', async () => {
  const u = await mk('Onb');
  assert.equal((await guest.get('/api/me/onboarding')).status, 401);
  let r = (await u.get('/api/me/onboarding')).body;
  assert.deepEqual(r.items.map((i) => [i.key, i.done]), [['disp', false], ['safe', false]]); assert.deepEqual([r.done, r.total], [0, 2]);
  assert.ok(r.items.every((i) => i.label && i.href.startsWith('#/')));
  r = (await u.post('/api/me/onboarding/disp', {})).body; assert.deepEqual([r.done, r.total], [1, 2]);
  r = (await u.post('/api/me/onboarding/disp', {})).body; assert.equal(r.done, 1, 'idempotent');
  assert.equal((await u.post('/api/me/onboarding/entered', {})).status, 404, 'internal keys cannot be set by a client');
  assert.equal((await u.post('/api/me/onboarding/nope', {})).status, 404);
  assert.equal((await u.post('/api/me/onboarding/safe', { extra: 1 })).status, 400);
  assert.deepEqual((await u.get('/api/me')).body.user.onboarding, { disp: true, safe: false });
});
