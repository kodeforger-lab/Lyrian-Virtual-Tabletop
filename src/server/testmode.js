// Dev Tools test mode (build brief, ticket 14): one authorised developer account opens disposable GM, Player A, Player B, Moderator and
// Admin seats without signing out. Each browser tab names its seat with an X-Test-Seat header, and the server swaps the acting user for
// that request only. Seats are real user rows, so every normal permission check and redaction runs unchanged under the seat's identity.
//
// Safety rules, all enforced here on the server:
//  - Off unless the server is started with test mode on, with dev sign-in on, and never in production.
//  - Only the configured operator identity (provider + subject, default the simulated dev sign-in "Kode") can see or activate it.
//    Eligibility is never read from a display name, a role, a client flag or the address.
//  - A seat works only alongside the operator's own live session. Sign out, or Exit Test Mode, and every seat stops at once.
//  - A seat can never reach these Dev Tools routes, change live staff or site data, or touch a game outside its own fixtures.
import crypto from 'node:crypto';
import { E } from './lib/http.js';
import { newId, nameKey, parseJson, jstr, iso } from './lib/util.js';
import { userFromRow } from './auth.js';

export const SEATS = [
  { seat: 'gm', label: 'GM', name: 'Test GM', staff: null },
  { seat: 'a', label: 'Player A', name: 'Test Player A', staff: null },
  { seat: 'b', label: 'Player B', name: 'Test Player B', staff: null },
  { seat: 'mod', label: 'Moderator', name: 'Test Moderator', staff: 'moderator' },
  { seat: 'admin', label: 'Admin', name: 'Test Admin', staff: 'admin' },
];
const PREFIX = '/api/dev/test-mode';

export function testModeConfig(opts = {}, env = process.env) {
  const production = env.NODE_ENV === 'production';
  const on = opts.testMode ?? env.LYRIANVTT_TEST_MODE === '1';
  const name = String(opts.testOperator ?? env.LYRIANVTT_TEST_OPERATOR ?? 'Kode').trim();
  return { testMode: !!on && !production, testOperator: name ? { provider: 'dev', subject: nameKey(name) } : null };
}

const enabled = (app) => !!(app.config.testMode && app.config.devAuth && app.config.testOperator);
// The operator is matched on the stored identity (provider and subject), never on the display name.
export const eligible = (app, user) => !!(user && enabled(app) && app.db.get('SELECT 1 AS x FROM identities WHERE user_id = ? AND provider = ? AND subject = ?', user.id, app.config.testOperator.provider, app.config.testOperator.subject));
const workspaceOf = (app, ownerId) => app.db.get('SELECT * FROM test_workspaces WHERE owner_id = ?', ownerId);

// Called for every API request. Returns null (no seat named), or { user, seat, ws } to act as, or throws 401 for a seat that is not valid.
export function resolveSeat(app, sess, token, pathname) {
  if (pathname.startsWith(PREFIX)) return null;           // Dev Tools always answers the real signed-in account
  if (!token) return null;
  if (!enabled(app) || !sess || typeof token !== 'string' || token.length !== 48) throw E.unauth();
  const row = app.db.get('SELECT s.seat, s.user_id, w.id AS ws_id, w.owner_id, w.seeding, w.games FROM test_seats s JOIN test_workspaces w ON w.id = s.ws_id WHERE s.token = ?', token);
  if (!row || row.owner_id !== sess.user.id || !eligible(app, sess.user)) throw E.unauth();
  const user = userFromRow(app.db.get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', row.user_id));
  if (!user) throw E.unauth();
  return { user, seat: row.seat, ws: { id: row.ws_id, seeding: !!row.seeding, games: parseJson(row.games, []) } };
}

// What a seat may never do, whatever its simulated role says.
export function guardSeat(seat, method, pathname, route, params) {
  if (method === 'GET' || method === 'HEAD' || seat.ws.seeding) return;
  const no = (m) => { throw E.forbidden(m, 'test_seat'); };
  if (['staff', 'mod', 'admin'].includes(route.opts.auth)) no('Test seats can look at staff pages but cannot change live site or staff data.');
  if (pathname.startsWith('/api/auth/') || pathname.startsWith('/api/account') || pathname.startsWith('/api/patreon')) no('Test seats cannot change sign-in or account settings.');
  if (pathname.startsWith('/api/community') || pathname.startsWith('/api/invitations')) no('Test seats cannot post to or invite people on the live site.');
  if (pathname === '/api/games' || pathname === '/api/games/join-by-code') no('Test seats stay inside their own test table.');
  if (pathname.startsWith('/api/games/') && !seat.ws.games.includes(params.id)) no('Test seats stay inside their own test table.');
}

function removeWorkspace(app, ws) {
  const db = app.db;
  const users = db.all('SELECT user_id FROM test_seats WHERE ws_id = ?', ws.id).map((x) => x.user_id);
  db.tx(() => {
    for (const gid of parseJson(ws.games, [])) db.run('DELETE FROM games WHERE id = ?', gid);
    for (const uid of users) {
      for (const g of db.all('SELECT id FROM games WHERE gm_id = ?', uid)) db.run('DELETE FROM games WHERE id = ?', g.id);
      db.run('DELETE FROM characters WHERE owner_id = ?', uid);
      db.run('DELETE FROM notifications WHERE user_id = ?', uid);
    }
    db.run('DELETE FROM test_workspaces WHERE id = ?', ws.id);   // seats go with it
    // Seat accounts are retired the same way a deleted account is, so nothing else that points at them breaks.
    for (const uid of users) db.run("UPDATE users SET deleted_at = ?, display_name = 'Deleted user', name_key = ?, email = NULL, staff_level = NULL WHERE id = ?", app.clock.now(), `deleted-${uid}`, uid);
  });
}

function createWorkspace(app, owner) {
  const db = app.db; const now = app.clock.now(); const id = newId('tws');
  return db.tx(() => {
    db.run("INSERT INTO test_workspaces (id, owner_id, seeding, games, created_at) VALUES (?,?,1,'[]',?)", id, owner.id, now);
    const seats = {};
    for (const s of SEATS) {
      if (db.get('SELECT 1 AS x FROM users WHERE name_key = ? AND deleted_at IS NULL', nameKey(s.name))) throw E.conflict(`An account called "${s.name}" already exists. Rename or remove it, then activate again.`, 'conflict');
      const uid = newId('usr'); const token = crypto.randomBytes(24).toString('hex');
      db.run('INSERT INTO users (id, display_name, name_key, staff_level, staff_since, created_at, test_ws) VALUES (?,?,?,?,?,?,?)', uid, s.name, nameKey(s.name), s.staff, s.staff ? now : null, now, id);
      db.run('INSERT INTO test_seats (token, ws_id, user_id, seat) VALUES (?,?,?,?)', token, id, uid, s.seat);
      seats[s.seat] = { token, userId: uid };
    }
    return { id, seats };
  });
}

// Fixtures are made through the app's own routes, as each seat, so they are exactly what real play would create.
async function seed(app, ctx, made) {
  const call = async (seat, method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${app.port}${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { cookie: ctx.req.headers.cookie || '', 'x-csrf-token': ctx.sess.csrf, 'x-test-seat': made.seats[seat].token, 'content-type': 'application/json' },
    });
    const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    if (res.status >= 300) throw new Error(`${method} ${path} as ${seat} answered ${res.status}: ${text.slice(0, 200)}`);
    return json;
  };
  const game = (await call('gm', 'POST', '/api/games', { name: 'Test table' })).game;
  app.db.run('UPDATE test_workspaces SET games = ? WHERE id = ?', jstr([game.id]), made.id);
  const code = (await call('gm', 'GET', `/api/games/${game.id}/invite`)).code;
  const chars = {};
  for (const [seat, name] of [['a', 'Test Hero A'], ['b', 'Test Hero B']]) {
    chars[seat] = (await call(seat, 'POST', '/api/characters', { name, main: { Power: 3, Focus: 3, Agility: 3, Toughness: 3 } })).character;
    await call(seat, 'POST', '/api/games/join-by-code', { code });
    await call(seat, 'PUT', `/api/games/${game.id}/me/character`, { characterId: chars[seat].id, saveMode: 'new' });
    await call(seat, 'PUT', `/api/games/${game.id}/me/ready`, { ready: true });
  }
  await call('gm', 'POST', `/api/games/${game.id}/session`, { action: 'start' });
  const base = `/api/games/${game.id}/table`;
  const sid = (await call('gm', 'GET', base)).live[0];
  await call('a', 'POST', `${base}/scenes/${sid}/tokens`, { characterId: chars.a.id, x: 120, y: 120 });
  await call('b', 'POST', `${base}/scenes/${sid}/tokens`, { characterId: chars.b.id, x: 180, y: 120 });
  const cells = []; for (let x = 12; x < 20; x++) for (let y = 6; y < 12; y++) cells.push([x, y]);
  await call('gm', 'PUT', `${base}/scenes/${sid}/fog`, { op: 'set', cells, value: true });      // an unrevealed area
  await call('gm', 'POST', `${base}/scenes/${sid}/tokens`, { name: 'Test guard', npc: true, x: 300, y: 140, hp: 20, max: 20 });
  await call('gm', 'POST', `${base}/scenes/${sid}/tokens`, { name: 'Hidden ambusher', npc: true, hidden: true, x: 620, y: 340, hp: 20, max: 20 });
  await call('gm', 'POST', `${base}/roll`, { formula: '1d20+2', label: 'Hidden test save', hidden: true });
  await call('gm', 'PUT', `/api/games/${game.id}/journal/gm`, { text: 'GM-only test note: the ambusher waits in the fogged room.' });
  await call('a', 'PUT', `/api/games/${game.id}/journal/me`, { text: 'Player A private test note.' });
  await call('b', 'PUT', `/api/games/${game.id}/journal/me`, { text: 'Player B private test note.' });
  await call('a', 'PUT', `/api/games/${game.id}/journal/party`, { text: 'Shared party test note.', baseRev: 0 });
  return { gameId: game.id, sceneId: sid };
}

const statusOut = (app, user) => {
  const ws = workspaceOf(app, user.id);
  if (!ws) return { enabled: true, eligible: true, active: false, seats: [] };
  const rows = app.db.all('SELECT seat, token, user_id FROM test_seats WHERE ws_id = ?', ws.id);
  const games = parseJson(ws.games, []);
  return {
    enabled: true, eligible: true, active: true, since: iso(ws.created_at), gameId: games[0] || null,
    seats: SEATS.map((s) => { const r = rows.find((x) => x.seat === s.seat); return { seat: s.seat, label: s.label, name: s.name, token: r.token, userId: r.user_id }; }),
    // What each surface in the brief can be tested with today. Anything not built yet says so instead of pretending.
    surfaces: [
      { name: 'Lobby, map, fog, tokens, sheets, dice, initiative, chat, whispers, journals, loot drops', state: 'ready' },
      { name: 'Moderator and Admin staff pages', state: 'read-only', reason: 'Test seats can open staff pages but cannot change live site or staff data.' },
      { name: 'Ethereal combat flow, skill encounters, party ledger, table audio, campaign export, Server Operations window, right-click menus', state: 'blocked', reason: 'Not built yet (tickets 07, 08, 11, 12, 13, 15).' },
    ],
  };
};

export function registerTestMode(app) {
  const r = app.router;
  // Every route answers "no such endpoint" unless test mode is on and the caller is the operator, so nobody else can tell it exists.
  const gate = (ctx) => { if (!eligible(app, ctx.user)) throw E.notFound('No such endpoint.'); };
  r.get(PREFIX, { auth: 'guest' }, (ctx) => { gate(ctx); return statusOut(app, ctx.user); });
  r.post(`${PREFIX}/activate`, { auth: 'user' }, async (ctx) => {
    gate(ctx);
    if (workspaceOf(app, ctx.user.id)) return statusOut(app, ctx.user);
    const made = createWorkspace(app, ctx.user);
    try { await seed(app, ctx, made); } catch (e) {
      removeWorkspace(app, workspaceOf(app, ctx.user.id));
      app.log('test mode: fixtures failed:', e.message);
      throw E.conflict('The test fixtures could not be made, so test mode was not started. The server log has the reason.', 'seed_failed');
    }
    app.db.run('UPDATE test_workspaces SET seeding = 0 WHERE id = ?', made.id);
    return statusOut(app, ctx.user);
  });
  r.post(`${PREFIX}/exit`, { auth: 'user' }, (ctx) => {
    gate(ctx);
    const ws = workspaceOf(app, ctx.user.id);
    if (ws) removeWorkspace(app, ws);
    return statusOut(app, ctx.user);
  });
}
