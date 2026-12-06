// "What should I do next?" (GET /api/me/next) and the onboarding checklist. Data only: the client owns every word shown.
// The next-step state is computed from the database on each call (cheap, no caching) so it is never stale after a session starts.
import { v } from '../lib/validate.js';
import { E } from '../lib/http.js';
import { iso, parseJson, jstr } from '../lib/util.js';
import { getUserPub } from '../common.js';

const DAY = 86400000;
const ONBOARDING = [
  { key: 'disp', label: 'Choose how the site looks', href: '#/account' },
  { key: 'safe', label: 'Look over the table safety tools', href: '#/help' },
];

export function register(app) {
  const r = app.router; const db = app.db;
  const J = (user) => parseJson(db.get('SELECT onboarding FROM users WHERE id = ?', user.id).onboarding, {});

  // Called when a member opens a table (the table snapshot): the new-player checklist ends after the first time.
  app.markEntered = (userId) => {
    db.run("UPDATE users SET onboarding = json_set(onboarding, '$.entered', ?) WHERE id = ? AND json_extract(onboarding, '$.entered') IS NULL", app.clock.now(), userId);
  };

  const guestNext = () => ({
    state: 'guest', params: {}, primary: { action: 'sign_in', href: '#/signin' }, secondary: [{ action: 'find_game', href: '#/games' }],
    journey: { steps: [{ key: 'signin', done: false }, { key: 'character', done: false }, { key: 'table', done: false }, { key: 'ready', done: false }, { key: 'enter', done: false }], current: 'signin' }, waiting: 0,
  });

  function compute(user) {
    const now = app.clock.now();
    const mems = db.all("SELECT m.*, g.name AS gname, g.session AS gsession FROM game_members m JOIN games g ON g.id = m.game_id WHERE m.user_id = ? AND m.role IN ('gm','player') ORDER BY m.last_at DESC, m.joined_at DESC", user.id);
    const players = mems.filter((m) => m.role === 'player'); const gms = mems.filter((m) => m.role === 'gm');
    const chars = db.all('SELECT id, name, data FROM characters WHERE owner_id = ? ORDER BY updated_at DESC', user.id);
    const gref = (m) => ({ id: m.game_id, name: m.gname });
    const cref = (c) => (c ? { id: c.id, name: c.name } : null);
    const charOf = (m) => cref(chars.find((c) => c.id === m.character_id));
    const invites = db.all("SELECT i.id, i.game_id, i.from_id, i.at, g.name AS gname FROM invitations i JOIN games g ON g.id = i.game_id WHERE i.to_id = ? AND i.status = 'pending' AND NOT EXISTS (SELECT 1 FROM game_members x WHERE x.game_id = i.game_id AND x.user_id = i.to_id) ORDER BY i.at", user.id);
    // A level-up exists only at a table, in the lobby: the character is seated there, its save is settled, and the GM's grants cover a level (100 EXP).
    const levelUps = players.map((m) => {
      const c = chars.find((x) => x.id === m.character_id); if (!c || m.gsession !== 'off' || m.save_pending) return null;
      const d = parseJson(c.data, {}); return (d.exp || 0) >= 100 && Array.isArray(d.classes) && d.classes.length > 0 ? { c, m, d } : null;
    }).filter(Boolean);
    const pending = players.filter((m) => m.save_pending);
    const onb = J(user); const entered = !!onb.entered;
    const journey = entered ? null : (() => {
      const steps = [{ key: 'signin', done: true }, { key: 'character', done: chars.length > 0 }, { key: 'table', done: mems.length > 0 }, { key: 'ready', done: mems.some((m) => m.ready) }, { key: 'enter', done: false }];
      const cur = steps.find((s) => !s.done); return { steps, current: cur ? cur.key : null };
    })();
    const done = (state, params, primary, secondary = []) => {
      const own = { invitation: invites.length, level_up: levelUps.length, save_pending: pending.length }[state] || 0;
      const waiting = Math.max(0, invites.length + levelUps.length + pending.length - (own ? 1 : 0));
      return { state, params, primary, secondary, journey, waiting };
    };
    const room = (m) => `#/room/${m.game_id}`; const table = (m) => `#/table/${m.game_id}`;

    // 1. A session you can enter right now.
    const live = players.find((m) => m.gsession !== 'off'); // on or paused: a break is still a table you can sit at
    if (live && !live.character_id) return done('live_choose_character', { game: gref(live) }, { action: 'choose_character', href: room(live) }, [{ action: 'open_room', href: room(live) }]);
    if (live) return done('live_enter', { game: gref(live), character: charOf(live), session: live.gsession }, { action: 'enter_table', href: table(live) }, [{ action: 'change_character', href: room(live) }, { action: 'open_room', href: room(live) }]);
    const gmLive = gms.find((m) => m.gsession !== 'off');
    if (gmLive) return done('gm_live', { game: gref(gmLive), session: gmLive.gsession }, { action: 'open_table', href: table(gmLive) }, [{ action: 'open_room', href: room(gmLive) }]);

    // 2. GM duty: players are waiting, or the table has nothing prepared.
    for (const m of gms) {
      const total = db.get("SELECT COUNT(*) AS n FROM game_members WHERE game_id = ? AND role = 'player'", m.game_id).n;
      const ready = db.get("SELECT COUNT(*) AS n FROM game_members WHERE game_id = ? AND role = 'player' AND ready = 1", m.game_id).n;
      if (ready > 0) return done('gm_players_ready', { game: gref(m), n: ready, m: total }, { action: 'start_session', href: room(m) }, [{ action: 'open_room', href: room(m) }]);
    }

    // 3. Things addressed to you.
    if (invites.length) { const i = invites[0]; return done('invitation', { game: { id: i.game_id, name: i.gname }, from: getUserPub(db, i.from_id), invitation: i.id }, { action: 'view_invitation', href: `#/games?invitation=${i.id}` }); }
    const soon = db.get("SELECT e.starts_at AS at, m.game_id, g.name AS gname FROM events e JOIN game_members m ON m.game_id = e.game_id AND m.user_id = ? AND m.role = 'player' JOIN games g ON g.id = e.game_id WHERE e.starts_at BETWEEN ? AND ? AND g.session != 'on' AND m.ready = 0 ORDER BY e.starts_at LIMIT 1", user.id, now, now + DAY);
    if (soon) return done('session_soon', { game: { id: soon.game_id, name: soon.gname }, when: iso(soon.at) }, { action: 'get_ready', href: `#/room/${soon.game_id}` });
    if (pending.length) return done('save_pending', { game: gref(pending[0]), character: charOf(pending[0]) }, { action: 'review_save', href: room(pending[0]) });

    // 4. Staff with work waiting (a moderator never sees admin-only counts).
    if (user.staff) {
      const a = app.staffAttention ? app.staffAttention() : {};
      const counts = { reports: a.reports || 0, support: a.support || 0, alerts: a.alerts || 0, ...(user.staff === 'admin' ? { submissions: a.submissions || 0, rollouts: a.rollouts || 0 } : {}) };
      const first = ['reports', 'support', 'submissions', 'alerts', 'rollouts'].find((k) => counts[k] > 0);
      if (first) return done('staff_queue', { counts }, { action: 'open_queue', href: `#/staff/${first}` });
    }

    // 5. GM with an empty table, then the player's own housekeeping.
    for (const m of gms) {
      if (!db.get('SELECT 1 AS x FROM table_scenes WHERE game_id = ? LIMIT 1', m.game_id)) return done('gm_no_scene', { game: gref(m) }, { action: 'prepare_scene', href: table(m) }, [{ action: 'open_room', href: room(m) }]);
    }
    if (levelUps.length) { const { c, m, d } = levelUps[0]; return done('level_up', { character: cref(c), game: gref(m), exp: d.exp || 0, ip: d.ip || 0 }, { action: 'level_up', href: `#/levelup/${m.game_id}` }); }
    // Someone who posted "Looking for players" and has no table yet is about to run a game, not to find one.
    if (!mems.length && db.get("SELECT 1 AS x FROM lfg WHERE user_id = ? AND kind = 'Looking for players' LIMIT 1", user.id)) return done('gm_no_game', {}, { action: 'create_game', href: '#/games' });
    if (!chars.length && !gms.length) { return user.staff ? done('staff_empty', {}, { action: 'open_staff', href: '#/staff' }) : done('no_character', {}, { action: 'create_character', href: '#/create' }, [{ action: 'import_character', href: '#/characters' }]); }
    if (!mems.length) return user.staff ? done('staff_empty', {}, { action: 'open_staff', href: '#/staff' }) : done('no_game', {}, { action: 'find_game', href: '#/games' });
    const last = mems[0];
    return done('continue_game', { game: gref(last), character: charOf(last), ready: !!last.ready, session: last.gsession }, { action: 'open_room', href: room(last) }, last.role === 'player' && !last.character_id && chars.length ? [{ action: 'choose_character', href: room(last) }] : []);
  }

  r.get('/api/me/next', { auth: 'guest' }, (ctx) => (ctx.user ? compute(ctx.user) : guestNext()));

  // ---------- onboarding checklist ----------
  const items = (user) => { const o = J(user); const list = ONBOARDING.map((i) => ({ ...i, done: !!o[i.key] })); return { items: list, done: list.filter((i) => i.done).length, total: list.length }; };
  r.get('/api/me/onboarding', { auth: 'user' }, (ctx) => items(ctx.user));
  r.post('/api/me/onboarding/:key', { auth: 'user', schema: v.obj({}) }, (ctx) => {
    const key = ctx.params.key;
    if (!ONBOARDING.some((i) => i.key === key)) throw E.notFound('No such checklist item.');
    const o = J(ctx.user); o[key] = true;
    db.run('UPDATE users SET onboarding = ? WHERE id = ?', jstr(o), ctx.user.id);
    return items(ctx.user);
  });
}
