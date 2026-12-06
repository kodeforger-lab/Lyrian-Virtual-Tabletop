// Game-room content: message board, journals, polls, events + RSVP, recaps, handouts with reveal, campaign page, session zero,
// safety signals and notes, prep checklist, awards, and the small reference lists the pages use.
// Privacy rules live here, not in the client: GM journal is GM-only (not even staff), hidden handouts and anonymous safety signals
// never leave the server in a form that identifies them to the wrong reader.
import { v } from '../lib/validate.js';
import { E, ApiError } from '../lib/http.js';
import { newId, iso, parseJson, jstr } from '../lib/util.js';
import { getUserPub, notify, member, requireMember, requireGm, loadGameVisible, seatsUsed } from '../common.js';
import * as D from '../defaults.js';
import { ledgerGrant, ledgerClearIp, reportOver } from '../leveling.js';

const text = (max, min = 1) => v.str({ min, max, trim: true });
const longText = (max) => v.str({ min: 0, max, trim: false });
const ACTS = ['', ...D.INTERLUDE_ACTIONS.map((a) => a.name)];

export function register(app) {
  const r = app.router;
  const db = app.db;
  const gmPre = (ctx) => { requireGm(db, ctx.params.id, ctx.user); };
  const memberPre = (ctx) => { requireMember(db, ctx.params.id, ctx.user); };
  const playerPre = (ctx) => { requireMember(db, ctx.params.id, ctx.user, { allowSpectator: false }); };
  const emit = (gameId, event, payload) => app.hub.publish(gameId, event, payload);
  const doc = (gameId, kind, def) => { const row = db.get('SELECT data FROM game_docs WHERE game_id = ? AND kind = ?', gameId, kind); return row ? parseJson(row.data, def) : def; };
  const setDoc = (gameId, kind, data) => db.run('INSERT INTO game_docs (game_id, kind, data, updated_at) VALUES (?,?,?,?) ON CONFLICT(game_id, kind) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at', gameId, kind, jstr(data), app.clock.now());
  const lim = (ctx, key, max, ms) => app.rateLimit(ctx, `${key}:${ctx.user.id}`, max, ms);

  // ---------- message board ----------
  const postOut = (p, gmId) => ({ id: p.id, by: getUserPub(db, p.user_id), gm: p.user_id === gmId, text: p.text, act: p.act, pinned: !!p.pinned, at: iso(p.at) });
  r.get('/api/games/:id/board', { auth: 'user', pre: memberPre }, (ctx) => {
    const { g } = requireMember(db, ctx.params.id, ctx.user);
    const rows = db.all('SELECT * FROM board_posts WHERE game_id = ? ORDER BY pinned DESC, at DESC, rowid DESC LIMIT 200', g.id);
    return { posts: rows.map((p) => postOut(p, g.gm_id)) };
  });
  r.post('/api/games/:id/board', { auth: 'user', pre: playerPre, schema: v.obj({ text: text(2000), act: v.opt(v.oneOf(ACTS)) }) }, (ctx) => {
    const { g } = requireMember(db, ctx.params.id, ctx.user, { allowSpectator: false });
    lim(ctx, 'board', 30, 60 * 1000);
    const id = newId('bp');
    db.run('INSERT INTO board_posts (id, game_id, user_id, text, act, pinned, at) VALUES (?,?,?,?,?,0,?)', id, g.id, ctx.user.id, ctx.body.text, ctx.body.act || '', app.clock.now());
    emit(g.id, 'board', { gameId: g.id });
    return { post: postOut(db.get('SELECT * FROM board_posts WHERE id = ?', id), g.gm_id) };
  });
  r.post('/api/games/:id/board/:postId/pin', { auth: 'user', pre: gmPre, schema: v.obj({ pinned: v.bool() }) }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    const res = db.run('UPDATE board_posts SET pinned = ? WHERE id = ? AND game_id = ?', ctx.body.pinned ? 1 : 0, ctx.params.postId, g.id);
    if (!res.changes) throw E.notFound('No such post.');
    emit(g.id, 'board', { gameId: g.id });
    return { post: postOut(db.get('SELECT * FROM board_posts WHERE id = ?', ctx.params.postId), g.gm_id) };
  });
  r.del('/api/games/:id/board/:postId', { auth: 'user', pre: memberPre }, (ctx) => {
    const { g, m } = requireMember(db, ctx.params.id, ctx.user);
    const p = db.get('SELECT * FROM board_posts WHERE id = ? AND game_id = ?', ctx.params.postId, g.id);
    if (!p) throw E.notFound('No such post.');
    if (p.user_id !== ctx.user.id && m.role !== 'gm') throw E.forbidden('Only the GM or the author can remove a post.', 'forbidden');
    db.run('DELETE FROM board_posts WHERE id = ?', p.id);
    emit(g.id, 'board', { gameId: g.id });
    return { ok: true };
  });

  // ---------- journals ----------
  const J_MAX = 20000;
  const jGet = (gameId, kind, userId = '') => db.get('SELECT * FROM journals WHERE game_id = ? AND kind = ? AND user_id = ?', gameId, kind, userId);
  const jOut = (j) => ({ text: j ? j.text : '', rev: j ? j.rev : 0, updatedAt: j ? iso(j.updated_at) : null });
  const jPut = (gameId, kind, userId, body, baseRev) => db.tx(() => {
    const cur = jGet(gameId, kind, userId);
    if (baseRev !== undefined && baseRev !== (cur ? cur.rev : 0)) throw E.conflict('Someone else changed this. Reload before saving.', 'conflict');
    const rev = (cur ? cur.rev : 0) + 1;
    db.run('INSERT INTO journals (game_id, kind, user_id, text, rev, updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(game_id, kind, user_id) DO UPDATE SET text = excluded.text, rev = excluded.rev, updated_at = excluded.updated_at', gameId, kind, userId, body, rev, app.clock.now());
    return jOut(jGet(gameId, kind, userId));
  });
  // GM journal: the GM only. Never returned to players, never to staff (API.md section 6).
  r.get('/api/games/:id/journal/gm', { auth: 'user', pre: gmPre }, (ctx) => { const g = requireGm(db, ctx.params.id, ctx.user); return jOut(jGet(g.id, 'gm', g.gm_id)); });
  r.put('/api/games/:id/journal/gm', { auth: 'user', pre: gmPre, schema: v.obj({ text: longText(J_MAX) }) }, (ctx) => { const g = requireGm(db, ctx.params.id, ctx.user); return jPut(g.id, 'gm', g.gm_id, ctx.body.text); });
  const playerOnly = (m) => { if (m.role !== 'player') throw E.forbidden('Players keep this journal. The GM has a GM journal.', 'forbidden'); };
  r.get('/api/games/:id/journal/me', { auth: 'user', pre: playerPre }, (ctx) => { const { g, m } = requireMember(db, ctx.params.id, ctx.user, { allowSpectator: false }); playerOnly(m); return jOut(jGet(g.id, 'me', ctx.user.id)); });
  r.put('/api/games/:id/journal/me', { auth: 'user', pre: playerPre, schema: v.obj({ text: longText(J_MAX) }) }, (ctx) => { const { g, m } = requireMember(db, ctx.params.id, ctx.user, { allowSpectator: false }); playerOnly(m); return jPut(g.id, 'me', ctx.user.id, ctx.body.text); });
  r.get('/api/games/:id/journal/party', { auth: 'user', pre: playerPre }, (ctx) => { const { g } = requireMember(db, ctx.params.id, ctx.user, { allowSpectator: false }); return jOut(jGet(g.id, 'party')); });
  r.put('/api/games/:id/journal/party', { auth: 'user', pre: playerPre, schema: v.obj({ text: longText(J_MAX), baseRev: v.int({ min: 0, max: 1e9 }) }) }, (ctx) => {
    const { g } = requireMember(db, ctx.params.id, ctx.user, { allowSpectator: false });
    const out = jPut(g.id, 'party', '', ctx.body.text, ctx.body.baseRev);
    emit(g.id, 'journal', { kind: 'party', rev: out.rev });
    return out;
  });
  r.get('/api/games/:id/journals', { auth: 'user', pre: gmPre }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    const rows = db.all("SELECT * FROM journals WHERE game_id = ? AND kind = 'me' ORDER BY updated_at DESC", g.id);
    return { journals: rows.map((j) => ({ user: getUserPub(db, j.user_id), text: j.text, updatedAt: iso(j.updated_at) })) };
  });

  // ---------- polls ----------
  const pollOut = (p, user) => {
    const opts = parseJson(p.options, []);
    const votes = db.all('SELECT user_id, opt, answer FROM poll_votes WHERE poll_id = ?', p.id);
    return {
      id: p.id, title: p.title, picked: p.picked, at: iso(p.created_at), by: getUserPub(db, p.created_by),
      options: opts.map((label, i) => ({ label, y: votes.filter((x) => x.opt === i && x.answer === 'y').length, m: votes.filter((x) => x.opt === i && x.answer === 'm').length, n: votes.filter((x) => x.opt === i && x.answer === 'n').length, mine: (votes.find((x) => x.opt === i && x.user_id === user.id) || {}).answer || '' })),
    };
  };
  r.get('/api/games/:id/polls', { auth: 'user', pre: playerPre }, (ctx) => {
    const { g } = requireMember(db, ctx.params.id, ctx.user, { allowSpectator: false });
    return { polls: db.all('SELECT * FROM polls WHERE game_id = ? ORDER BY created_at DESC LIMIT 50', g.id).map((p) => pollOut(p, ctx.user)) };
  });
  r.post('/api/games/:id/polls', { auth: 'user', pre: gmPre, schema: v.obj({ title: text(120), options: v.arr(text(80), { min: 2, max: 8 }) }) }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    if (new Set(ctx.body.options.map((o) => o.toLowerCase())).size !== ctx.body.options.length) throw E.badRequest('Options must be different.', [{ field: 'options', message: 'must be unique' }]);
    const id = newId('pol');
    db.run('INSERT INTO polls (id, game_id, title, options, created_by, created_at) VALUES (?,?,?,?,?,?)', id, g.id, ctx.body.title, jstr(ctx.body.options), ctx.user.id, app.clock.now());
    for (const p of db.all("SELECT user_id FROM game_members WHERE game_id = ? AND role = 'player'", g.id)) notify(app, p.user_id, 'game', `New poll in "${g.name}": ${ctx.body.title}`, { gameId: g.id, pref: 'sessions', ref: { type: 'poll', id } });
    return { poll: pollOut(db.get('SELECT * FROM polls WHERE id = ?', id), ctx.user) };
  });
  const pollGame = (ctx, { gmOnly = false } = {}) => {
    const p = db.get('SELECT * FROM polls WHERE id = ?', ctx.params.id);
    if (!p) throw E.notFound('No such poll.');
    const { g, m } = requireMember(db, p.game_id, ctx.user, { allowSpectator: false });
    if (gmOnly && m.role !== 'gm') throw E.forbidden('Only the GM can do that.', 'not_gm');
    return { p, g, m };
  };
  r.post('/api/polls/:id/vote', { auth: 'user', pre: (ctx) => { pollGame(ctx); }, schema: v.obj({ option: v.int({ min: 0, max: 7 }), answer: v.oneOf(['y', 'm', 'n']) }) }, (ctx) => {
    const { p } = pollGame(ctx);
    if (p.picked !== null) throw E.conflict('This poll is closed.', 'poll_closed');
    if (ctx.body.option >= parseJson(p.options, []).length) throw E.badRequest('No such option.', [{ field: 'option', message: 'out of range' }]);
    db.run('INSERT INTO poll_votes (poll_id, user_id, opt, answer) VALUES (?,?,?,?) ON CONFLICT(poll_id, user_id, opt) DO UPDATE SET answer = excluded.answer', p.id, ctx.user.id, ctx.body.option, ctx.body.answer);
    return { poll: pollOut(p, ctx.user) };
  });
  r.post('/api/polls/:id/pick', { auth: 'user', pre: (ctx) => { pollGame(ctx, { gmOnly: true }); }, schema: v.obj({ option: v.int({ min: 0, max: 7 }) }) }, (ctx) => db.tx(() => {
    const { p, g } = pollGame(ctx, { gmOnly: true });
    const opts = parseJson(p.options, []);
    if (p.picked !== null) throw E.conflict('This poll is closed.', 'poll_closed');
    if (ctx.body.option >= opts.length) throw E.badRequest('No such option.', [{ field: 'option', message: 'out of range' }]);
    db.run('UPDATE polls SET picked = ? WHERE id = ?', ctx.body.option, p.id);
    const eid = newId('evt');
    db.run('INSERT INTO events (id, game_id, title, label, starts_at, created_by, created_at) VALUES (?,?,?,?,?,?,?)', eid, g.id, p.title, opts[ctx.body.option], null, ctx.user.id, app.clock.now());
    for (const m of db.all("SELECT user_id FROM game_members WHERE game_id = ? AND role != 'spectator' AND user_id != ?", g.id, ctx.user.id)) notify(app, m.user_id, 'game', `"${g.name}" is set for ${opts[ctx.body.option]}.`, { gameId: g.id, pref: 'sessions', ref: { type: 'event', id: eid } });
    return { poll: pollOut(db.get('SELECT * FROM polls WHERE id = ?', p.id), ctx.user), event: eventOut(db.get('SELECT * FROM events WHERE id = ?', eid), ctx.user) };
  }));

  // ---------- events and RSVP ----------
  const ANSWERS = { Yes: 'yes', Maybe: 'maybe', No: 'no' };
  const eventOut = (e, user) => {
    const g = db.get('SELECT id, name FROM games WHERE id = ?', e.game_id);
    const rs = db.all('SELECT user_id, answer FROM event_rsvps WHERE event_id = ?', e.id);
    const mine = (rs.find((x) => x.user_id === user.id) || {}).answer || '';
    return { id: e.id, game: { id: g.id, name: g.name }, title: e.title, label: e.label, startsAt: e.starts_at ? iso(e.starts_at) : null, rsvp: { yes: rs.filter((x) => x.answer === 'Yes').length, maybe: rs.filter((x) => x.answer === 'Maybe').length, no: rs.filter((x) => x.answer === 'No').length }, mine };
  };
  void ANSWERS;
  r.get('/api/events', { auth: 'user' }, (ctx) => {
    const rows = db.all(`SELECT e.* FROM events e JOIN game_members m ON m.game_id = e.game_id AND m.user_id = ?
      WHERE (e.starts_at IS NULL OR e.starts_at >= ?) ORDER BY e.starts_at IS NULL, e.starts_at, e.created_at DESC LIMIT 50`, ctx.user.id, app.clock.now() - 3 * 3600 * 1000);
    return { events: rows.map((e) => eventOut(e, ctx.user)) };
  });
  r.get('/api/games/:id/calendar', { auth: 'user', pre: memberPre }, (ctx) => {
    const { g } = requireMember(db, ctx.params.id, ctx.user);
    return { events: db.all('SELECT * FROM events WHERE game_id = ? ORDER BY starts_at IS NULL, starts_at, created_at DESC LIMIT 50', g.id).map((e) => eventOut(e, ctx.user)) };
  });
  r.post('/api/games/:id/events', {
    auth: 'user',
    pre: (ctx) => { const g = db.get('SELECT * FROM games WHERE id = ?', ctx.params.id); if (!g) throw E.notFound('That game does not exist.'); if (!ctx.user.staff) requireGm(db, ctx.params.id, ctx.user); },
    schema: v.obj({ title: text(120), label: v.opt(v.str({ max: 80 })), startsAt: v.opt(v.nul(v.iso())) }),
  }, (ctx) => db.tx(() => {
    const g = db.get('SELECT * FROM games WHERE id = ?', ctx.params.id);
    const startsAt = ctx.body.startsAt ? Date.parse(ctx.body.startsAt) : null;
    const id = newId('evt');
    db.run('INSERT INTO events (id, game_id, title, label, starts_at, created_by, created_at) VALUES (?,?,?,?,?,?,?)', id, g.id, ctx.body.title, ctx.body.label || '', startsAt, ctx.user.id, app.clock.now());
    for (const m of db.all("SELECT user_id FROM game_members WHERE game_id = ? AND role != 'spectator' AND user_id != ?", g.id, ctx.user.id)) notify(app, m.user_id, 'game', `New session on the calendar for "${g.name}": ${ctx.body.title}.`, { gameId: g.id, pref: 'sessions', ref: { type: 'event', id } });
    return { event: eventOut(db.get('SELECT * FROM events WHERE id = ?', id), ctx.user) };
  }));
  r.post('/api/events/:id/rsvp', {
    auth: 'user',
    pre: (ctx) => { const e = db.get('SELECT game_id FROM events WHERE id = ?', ctx.params.id); if (!e) throw E.notFound('No such event.'); requireMember(db, e.game_id, ctx.user, { allowSpectator: false }); },
    schema: v.obj({ answer: v.oneOf(['Yes', 'Maybe', 'No', '']) }),
  }, (ctx) => {
    const e = db.get('SELECT * FROM events WHERE id = ?', ctx.params.id);
    if (ctx.body.answer === '') db.run('DELETE FROM event_rsvps WHERE event_id = ? AND user_id = ?', e.id, ctx.user.id);
    else db.run('INSERT INTO event_rsvps (event_id, user_id, answer) VALUES (?,?,?) ON CONFLICT(event_id, user_id) DO UPDATE SET answer = excluded.answer', e.id, ctx.user.id, ctx.body.answer);
    return { event: eventOut(e, ctx.user) };
  });

  // ---------- recaps ----------
  const recapOut = (x) => ({ id: x.id, n: x.n, text: x.text, by: getUserPub(db, x.by_id), at: iso(x.at) });
  r.get('/api/games/:id/recaps', { auth: 'user', pre: memberPre }, (ctx) => {
    const { g } = requireMember(db, ctx.params.id, ctx.user);
    return { recaps: db.all('SELECT * FROM recaps WHERE game_id = ? ORDER BY n DESC, at DESC LIMIT 100', g.id).map(recapOut) };
  });
  r.post('/api/games/:id/recaps', { auth: 'user', pre: gmPre, schema: v.obj({ n: v.int({ min: 1, max: 9999 }), text: text(800) }) }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    const id = newId('rcp');
    db.run('INSERT INTO recaps (id, game_id, n, text, by_id, at) VALUES (?,?,?,?,?,?)', id, g.id, ctx.body.n, ctx.body.text, ctx.user.id, app.clock.now());
    for (const m of db.all("SELECT user_id FROM game_members WHERE game_id = ? AND role = 'player'", g.id)) notify(app, m.user_id, 'game', `Session ${ctx.body.n} recap posted for "${g.name}".`, { gameId: g.id, pref: 'sessions', ref: { type: 'recap', id } });
    return { recap: recapOut(db.get('SELECT * FROM recaps WHERE id = ?', id)) };
  });

  // ---------- handouts (hidden by default; players never receive a hidden one) ----------
  const handoutOut = (h, isGm) => {
    const shown = h.reveal === 'party';
    const o = { id: h.id, title: h.title, text: h.text, reveal: h.reveal, at: iso(h.created_at) };
    if (h.asset_id && (isGm || shown)) { o.assetId = h.asset_id; o.url = `/api/assets/${h.asset_id}`; }
    return o;
  };
  const checkHandoutAsset = (assetId, user) => {
    if (!assetId) return;
    const a = db.get('SELECT purpose, owner_id FROM assets WHERE id = ?', assetId);
    if (!a || a.purpose !== 'handout' || a.owner_id !== user.id) throw E.badRequest('Upload the image with purpose "handout" first.', [{ field: 'assetId', message: 'must be one of your handout uploads' }]);
  };
  r.get('/api/games/:id/handouts', { auth: 'user', pre: memberPre }, (ctx) => {
    const { g, m } = requireMember(db, ctx.params.id, ctx.user);
    const isGm = m.role === 'gm';
    const rows = db.all(isGm ? 'SELECT * FROM handouts WHERE game_id = ? ORDER BY created_at DESC' : "SELECT * FROM handouts WHERE game_id = ? AND reveal = 'party' ORDER BY created_at DESC", g.id);
    return { handouts: rows.map((h) => handoutOut(h, isGm)) };
  });
  r.post('/api/games/:id/handouts', { auth: 'user', pre: gmPre, schema: v.obj({ title: text(80), text: longText(4000), assetId: v.opt(v.str({ max: 60 })) }) }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    checkHandoutAsset(ctx.body.assetId, ctx.user);
    if (db.get('SELECT COUNT(*) AS n FROM handouts WHERE game_id = ?', g.id).n >= 100) throw E.conflict('A table can keep up to 100 handouts.', 'limit_reached');
    const id = newId('hnd');
    db.run("INSERT INTO handouts (id, game_id, title, text, asset_id, reveal, created_at) VALUES (?,?,?,?,?,'hidden',?)", id, g.id, ctx.body.title, ctx.body.text, ctx.body.assetId || null, app.clock.now());
    return { handout: handoutOut(db.get('SELECT * FROM handouts WHERE id = ?', id), true) };
  });
  const handoutGm = (ctx) => {
    const h = db.get('SELECT * FROM handouts WHERE id = ?', ctx.params.id);
    if (!h) throw E.notFound('No such handout.');
    const g = requireGm(db, h.game_id, ctx.user);
    return { h, g };
  };
  r.patch('/api/handouts/:id', { auth: 'user', pre: (ctx) => { handoutGm(ctx); }, schema: v.obj({ title: text(80), text: longText(4000), assetId: v.nul(v.str({ max: 60 })) }, { partial: true }) }, (ctx) => {
    const { h } = handoutGm(ctx);
    const b = ctx.body;
    if (b.assetId) checkHandoutAsset(b.assetId, ctx.user);
    db.run('UPDATE handouts SET title = ?, text = ?, asset_id = ? WHERE id = ?', b.title ?? h.title, b.text ?? h.text, b.assetId === undefined ? h.asset_id : b.assetId, h.id);
    return { handout: handoutOut(db.get('SELECT * FROM handouts WHERE id = ?', h.id), true) };
  });
  r.del('/api/handouts/:id', { auth: 'user', pre: (ctx) => { handoutGm(ctx); } }, (ctx) => { const { h } = handoutGm(ctx); db.run('DELETE FROM handouts WHERE id = ?', h.id); return { ok: true }; });
  r.post('/api/handouts/:id/reveal', { auth: 'user', pre: (ctx) => { handoutGm(ctx); }, schema: v.obj({ reveal: v.oneOf(['hidden', 'party']) }) }, (ctx) => {
    const { h, g } = handoutGm(ctx);
    db.run('UPDATE handouts SET reveal = ? WHERE id = ?', ctx.body.reveal, h.id);
    const now = db.get('SELECT * FROM handouts WHERE id = ?', h.id);
    // Per-subscriber fan-out: players hear about a handout only once it is revealed to the party.
    emit(g.id, 'handout', (sub) => (sub.role === 'gm' || ctx.body.reveal === 'party' ? { id: h.id, reveal: ctx.body.reveal, handout: handoutOut(now, sub.role === 'gm') } : { id: h.id, reveal: 'hidden', removed: true }));
    return { handout: handoutOut(now, true) };
  });

  // ---------- campaign page and session zero ----------
  const CAMP = v.obj({ tone: v.str({ max: 120 }), rules: v.str({ max: 600, trim: false }), schedule: v.str({ max: 200 }), pinned: v.str({ max: 400, trim: false }) });
  const campDefault = { tone: '', rules: '', schedule: '', pinned: '' };
  r.get('/api/games/:id/campaign', { auth: 'guest' }, (ctx) => {
    const g = loadGameVisible(db, ctx.params.id, ctx.user);
    if (!app.listingVisible(g, ctx.user)) throw E.notFound('That game does not exist.');
    return { game: { id: g.id, name: g.name }, description: g.description, ...campDefault, ...doc(g.id, 'campaign', {}) };
  });
  r.put('/api/games/:id/campaign', { auth: 'user', pre: gmPre, schema: CAMP }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    setDoc(g.id, 'campaign', ctx.body);
    return { description: g.description, ...ctx.body };
  });
  const topicNames = D.SAFETY_TOPICS;
  const szOut = (gameId) => ({ topics: Object.fromEntries(topicNames.map((t) => [t, (doc(gameId, 'session_zero', {}).topics || {})[t] || 'ok'])), set: !!db.get("SELECT 1 AS x FROM game_docs WHERE game_id = ? AND kind = 'session_zero'", gameId) });
  r.get('/api/games/:id/session-zero', { auth: 'user', pre: memberPre }, (ctx) => { const { g } = requireMember(db, ctx.params.id, ctx.user); return szOut(g.id); });
  r.put('/api/games/:id/session-zero', { auth: 'user', pre: gmPre, schema: v.obj({ topics: v.map(v.oneOf(['ok', 'ask', 'off']), { maxKeys: 20, keyMax: 60 }) }) }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    for (const k of Object.keys(ctx.body.topics)) if (!topicNames.includes(k)) throw E.badRequest('Unknown topic.', [{ field: `topics.${k}`, message: 'must be one of the listed safety topics' }]);
    setDoc(g.id, 'session_zero', { topics: ctx.body.topics });
    emit(g.id, 'member', { kind: 'session_zero' });
    return szOut(g.id);
  });

  // ---------- safety: signal (optionally anonymous) and private notes ----------
  r.post('/api/games/:id/safety-signal', { auth: 'user', pre: memberPre, schema: v.obj({ anonymous: v.bool(), kind: v.opt(v.oneOf(['pause', 'change', 'skip'])) }) }, (ctx) => {
    const { g, m } = requireMember(db, ctx.params.id, ctx.user);
    if (m.role === 'spectator') throw E.forbidden('Spectators do not use the table safety signal.', 'forbidden');
    lim(ctx, 'safety', 6, 10 * 60 * 1000);
    const id = newId('sig');
    // An anonymous signal stores no user id at all, so nothing (not even a database read) can unmask it.
    const kind = ctx.body.kind || 'pause';
    db.run('INSERT INTO safety_signals (id, game_id, user_id, anonymous, kind, at) VALUES (?,?,?,?,?,?)', id, g.id, ctx.body.anonymous ? '' : ctx.user.id, ctx.body.anonymous ? 1 : 0, kind, app.clock.now());
    notify(app, g.gm_id, 'game', ctx.body.anonymous ? `Someone used the safety signal at "${g.name}".` : `${ctx.user.displayName} used the safety signal at "${g.name}".`, { gameId: g.id, ref: { type: 'safety', id } });
    emit(g.id, 'safety', (sub) => (sub.role === 'gm' ? { id, anonymous: !!ctx.body.anonymous, kind } : null));
    return { ok: true };
  });
  r.get('/api/games/:id/safety-signals', { auth: 'user', pre: gmPre }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    return { signals: db.all('SELECT * FROM safety_signals WHERE game_id = ? ORDER BY at DESC LIMIT 100', g.id).map((s) => ({ id: s.id, kind: s.kind, at: iso(s.at), anonymous: !!s.anonymous, by: s.anonymous ? null : getUserPub(db, s.user_id) })) };
  });
  r.del('/api/games/:id/safety-signals', { auth: 'user', pre: gmPre }, (ctx) => { const g = requireGm(db, ctx.params.id, ctx.user); db.run('DELETE FROM safety_signals WHERE game_id = ?', g.id); return { ok: true }; });
  r.post('/api/games/:id/safety-note', { auth: 'user', pre: memberPre, schema: v.obj({ text: text(2000), alsoReportToStaff: v.opt(v.bool()) }) }, (ctx) => db.tx(() => {
    const { g, m } = requireMember(db, ctx.params.id, ctx.user);
    if (m.role === 'gm') throw E.forbidden('Players write safety notes to the GM.', 'forbidden');
    lim(ctx, 'safetynote', 10, 10 * 60 * 1000);
    const id = newId('snt');
    db.run('INSERT INTO safety_notes (id, game_id, user_id, text, reported, at) VALUES (?,?,?,?,?,?)', id, g.id, ctx.user.id, ctx.body.text, ctx.body.alsoReportToStaff ? 1 : 0, app.clock.now());
    if (ctx.body.alsoReportToStaff) db.run("INSERT INTO reports (type, by_id, by_name, about, text, status, game_id, at) VALUES ('Player or GM',?,?,?,?,'Received',?,?)", ctx.user.id, ctx.user.displayName, `Table: ${g.name}`.slice(0, 120), ctx.body.text, g.id, app.clock.now());
    notify(app, g.gm_id, 'game', `A player left you a private safety note at "${g.name}".`, { gameId: g.id, ref: { type: 'safety_note', id } });
    return { ok: true, reported: !!ctx.body.alsoReportToStaff };
  }));
  r.get('/api/games/:id/safety-notes', { auth: 'user', pre: gmPre }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    return { notes: db.all('SELECT * FROM safety_notes WHERE game_id = ? ORDER BY at DESC LIMIT 100', g.id).map((n) => ({ id: n.id, by: getUserPub(db, n.user_id), text: n.text, reported: !!n.reported, at: iso(n.at) })) };
  });

  // ---------- prep checklist (GM) ----------
  const prepOut = (g) => {
    const flags = { scenes: false, loot: false, ...doc(g.id, 'prep', {}) };
    const sceneCount = db.get('SELECT COUNT(*) AS n FROM table_scenes WHERE game_id = ?', g.id).n;
    const players = db.get("SELECT COUNT(*) AS n FROM game_members WHERE game_id = ? AND role = 'player'", g.id).n;
    const ready = db.get("SELECT COUNT(*) AS n FROM game_members WHERE game_id = ? AND role = 'player' AND ready = 1", g.id).n;
    return { scenes: flags.scenes || sceneCount > 0, loot: flags.loot, sceneCount, handouts: db.get('SELECT COUNT(*) AS n FROM handouts WHERE game_id = ?', g.id).n, sessionZero: szOut(g.id).set, playersReady: { ready, players } };
  };
  r.get('/api/games/:id/prep', { auth: 'user', pre: gmPre }, (ctx) => prepOut(requireGm(db, ctx.params.id, ctx.user)));
  r.put('/api/games/:id/prep', { auth: 'user', pre: gmPre, schema: v.obj({ scenes: v.bool(), loot: v.bool() }, { partial: true }) }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    setDoc(g.id, 'prep', { scenes: false, loot: false, ...doc(g.id, 'prep', {}), ...ctx.body });
    return prepOut(g);
  });
  app.prepOut = prepOut;

  // ---------- awards (experience and improvement points) ----------
  r.get('/api/games/:id/awards', { auth: 'user', pre: memberPre }, (ctx) => {
    const { g, m } = requireMember(db, ctx.params.id, ctx.user);
    const rows = m.role === 'gm'
      ? db.all('SELECT a.*, c.name AS cname FROM awards a LEFT JOIN characters c ON c.id = a.character_id WHERE a.game_id = ? ORDER BY a.at DESC LIMIT 200', g.id)
      : m.character_id ? db.all('SELECT a.*, c.name AS cname FROM awards a LEFT JOIN characters c ON c.id = a.character_id WHERE a.game_id = ? AND a.character_id = ? ORDER BY a.at DESC LIMIT 200', g.id, m.character_id) : [];
    return { awards: rows.map((a) => ({ exp: a.exp, ip: a.ip, note: a.note, at: iso(a.at), ...(m.role === 'gm' ? { character: { id: a.character_id, name: a.cname } } : {}) })) };
  });
  // Grants go to every player's chosen character, or to one character when characterId is given.
  const grant = (g, m, c, exp, ip, note, by) => {
    const d = parseJson(c.data, {});
    const when = `Session ${db.get('SELECT COUNT(*) AS n FROM recaps WHERE game_id = ?', g.id).n || ''}`.trim();
    ledgerGrant(d, exp, ip); // the ledger moves with the grant, so a grant never looks like an edit
    d.exp = (d.exp || 0) + exp; d.expG = (d.expG || 0) + exp; d.ip = (d.ip || 0) + ip; d.ipG = (d.ipG || 0) + ip;
    d.awards = [...(d.awards || []), { exp, ip, note, by: by.displayName, at: when || 'Session' }].slice(-200);
    db.run('UPDATE characters SET data = ?, updated_at = ? WHERE id = ?', jstr(d), app.clock.now(), c.id);
    reportOver(app, c.id); // a grant can bring a sheet back in line
    db.run('INSERT INTO awards (id, game_id, character_id, exp, ip, note, by_id, at) VALUES (?,?,?,?,?,?,?,?)', newId('awd'), g.id, c.id, exp, ip, note, by.id, app.clock.now());
    notify(app, m.user_id, 'game', `${c.name} received ${[exp ? `${exp} EXP` : '', ip ? `${ip} IP` : ''].filter(Boolean).join(' and ')} at "${g.name}".`, { gameId: g.id, pref: 'awards', ref: { type: 'character', id: c.id }, href: '#/characters' });
    emit(g.id, 'character', (sub) => (sub.role === 'gm' || sub.userId === m.user_id ? { characterId: c.id, award: { exp, ip } } : null));
    return d;
  };
  r.post('/api/games/:id/awards', { auth: 'user', pre: gmPre, schema: v.obj({ characterId: v.opt(v.str({ min: 1, max: 60 })), exp: v.opt(v.int({ min: 0, max: 100000 })), ip: v.opt(v.int({ min: 0, max: 100000 })), note: v.opt(v.str({ max: 120 })) }) }, (ctx) => db.tx(() => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    const exp = ctx.body.exp || 0; const ip = ctx.body.ip || 0; const note = ctx.body.note || '';
    if (!exp && !ip) throw E.badRequest('Award some experience or improvement points.', [{ field: 'exp', message: 'exp or ip must be above 0' }]);
    const seats = db.all("SELECT user_id, character_id FROM game_members WHERE game_id = ? AND role = 'player' AND character_id IS NOT NULL" + (ctx.body.characterId ? ' AND character_id = ?' : ''), ...(ctx.body.characterId ? [g.id, ctx.body.characterId] : [g.id]));
    if (!seats.length) { if (ctx.body.characterId) throw E.notFound('That character is not at this table.'); throw E.conflict('No player has chosen a character yet.', 'no_character'); }
    let last = null;
    for (const m of seats) last = grant(g, m, db.get('SELECT * FROM characters WHERE id = ?', m.character_id), exp, ip, note, ctx.user);
    return { ok: true, awarded: seats.length, ...(ctx.body.characterId ? { exp: last.exp, ip: last.ip } : {}) };
  }));
  // A new arc clears every player's SAVED IP (the rulebook's interlude rule). Granted totals and saved EXP stay.
  r.post('/api/games/:id/arc', { auth: 'user', pre: gmPre, schema: v.obj({}) }, (ctx) => db.tx(() => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    if (g.session !== 'off') throw E.conflict('End the session before starting a new arc.', 'locked_in_session');
    let cleared = 0;
    for (const m of db.all("SELECT user_id, character_id FROM game_members WHERE game_id = ? AND role = 'player' AND character_id IS NOT NULL", g.id)) {
      const c = db.get('SELECT * FROM characters WHERE id = ?', m.character_id); const d = parseJson(c.data, {});
      if (d.ip) { ledgerClearIp(d); d.ip = 0; db.run('UPDATE characters SET data = ?, updated_at = ? WHERE id = ?', jstr(d), app.clock.now(), c.id); cleared += 1; }
      notify(app, m.user_id, 'game', `A new arc began at "${g.name}". Saved IP were cleared.`, { gameId: g.id, pref: 'awards', ref: { type: 'character', id: c.id }, href: `#/sheet/${c.id}` });
      emit(g.id, 'character', (sub) => (sub.role === 'gm' || sub.userId === m.user_id ? { characterId: c.id, arc: true } : null));
    }
    return { ok: true, cleared };
  }));

  // ---------- reference lists ----------
  r.get('/api/reference/interlude-actions', { auth: 'guest' }, () => ({ actions: D.INTERLUDE_ACTIONS }));
  r.get('/api/reference/safety-topics', { auth: 'guest' }, () => ({ sample: true, topics: D.SAFETY_TOPICS }));
  r.get('/api/reference/create-options', { auth: 'guest' }, () => D.CREATE_OPTIONS);
  void seatsUsed; void member; void ApiError;
}
