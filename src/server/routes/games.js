// Games lobby: listing with visibility rules, create/update, join/leave, spectate, invitations, roster, character pick, ready, session control.
import { v } from '../lib/validate.js';
import { resolvePresence } from '../presence.js';
import { E } from '../lib/http.js';
import { newId, iso, parseJson, jstr, inviteCode } from '../lib/util.js';
import { userPub, getUserPub, notify, isFriend, isBlocked, member, seatsUsed, loadGameVisible, requireMember, requireGm, likeEscape } from '../common.js';
import { PRESET_BANNERS } from '../defaults.js';
import { ensureLedger, reportOver } from '../leveling.js';

// Table rules (0.4.0, Table settings > Table rules): draw and trade are what players may do; monsterHp is how much of a monster's
// health players see; rollsHidden is the GM's own default for monster and dice rolls.
export const DEFAULT_SETTINGS = { weight: true, approve: true, homebrew: false, draw: true, trade: true, monsterHp: 'hidden', rollsHidden: true };
export const tableRules = (g) => { const s = { ...DEFAULT_SETTINGS, ...parseJson(g.settings, {}) }; return { weight: s.weight !== false, draw: s.draw !== false, trade: s.trade !== false, monsterHp: ['hidden', 'bar', 'numbers'].includes(s.monsterHp) ? s.monsterHp : 'hidden', rollsHidden: s.rollsHidden !== false }; };

import { spamGuard, screenPublicText, pictureHold } from '../moderation.js';
export function register(app) {
  const r = app.router;
  const db = app.db;
  const emit = (gameId, event, payload) => app.hub.publish(gameId, event, payload);
  // Route `pre` hooks: authorization/lookup runs before body validation (an outsider gets 403/404, never schema feedback).
  const gmPre = (ctx) => { requireGm(db, ctx.params.id, ctx.user); };
  const memberPre = (ctx) => { requireMember(db, ctx.params.id, ctx.user); };
  const playerPre = (ctx) => { requireMember(db, ctx.params.id, ctx.user, { allowSpectator: false }); };

  const settingsOf = (g) => ({ ...DEFAULT_SETTINGS, ...parseJson(g.settings, {}) });
  const bannerOut = (g, user) => {
    const st = settingsOf(g);
    if (st.bannerRemoved) return { kind: 'removed' };
    // v0.4.0 picture check: a new account's uploaded banner waits for staff. Everyone else sees the generic banner meanwhile.
    if (st.bannerHeld && !(user && (user.id === g.gm_id || user.staff))) return { kind: 'removed' };
    const b = parseJson(g.banner, { kind: 'preset', preset: 'forest' });
    return b.kind === 'asset' ? { ...b, url: `/api/assets/${b.assetId}`, held: !!st.bannerHeld } : b;
  };
  const gmRow = (id) => db.get('SELECT id, display_name, restricted FROM users WHERE id = ?', id);

  // Whether the caller can see this listing at all (private is handled separately; restricted GMs' tables show to friends only).
  const listingVisible = (g, user, gm) => {
    if (g.vis === 'private') return !!(user && member(db, g.id, user.id));
    // v0.4.0 word filter: a listing whose name or description is held stays out of public lists until staff allow it.
    if (settingsOf(g).filterHeld && !(user && (g.gm_id === user.id || user.staff || member(db, g.id, user.id)))) return false;
    if (gm && gm.restricted) return !!(user && (g.gm_id === user.id || isFriend(db, user.id, g.gm_id) || member(db, g.id, user.id)));
    return true;
  };

  app.listingVisible = (g, user) => listingVisible(g, user, gmRow(g.gm_id));

  function joinCheck(g, gm, user, { invited = false } = {}) {
    if (!user) return 'signin';
    if (member(db, g.id, user.id)) return null;
    if (isBlocked(db, user.id, g.gm_id)) return 'blocked';
    if (!g.open) return 'closed';
    if (seatsUsed(db, g.id) >= g.max) return 'full';
    if (invited) return null;
    if (g.vis === 'private') return 'private';
    if (user.restricted && g.vis === 'public') return 'restricted';
    if ((g.vis === 'friends' || (gm && gm.restricted)) && !isFriend(db, user.id, g.gm_id)) return 'friends_only';
    return null;
  }

  // The table this user used most recently (not as spectator): lets Home mark "continue" without a second call.
  const lastGameId = (user) => { if (!user) return null; const row = db.get("SELECT game_id FROM game_members WHERE user_id = ? AND role != 'spectator' ORDER BY last_at DESC, rowid DESC LIMIT 1", user.id); return row ? row.game_id : null; };
  function gameOut(g, user, detail = false) {
    const gm = gmRow(g.gm_id);
    const m = user ? member(db, g.id, user.id) : null;
    const reason = joinCheck(g, gm, user);
    const players = seatsUsed(db, g.id);
    const st = settingsOf(g);
    let spectateStatus = null;
    if (user) {
      if (m && m.role === 'spectator') spectateStatus = 'approved';
      else { const sr = db.get('SELECT status FROM spectate_requests WHERE game_id = ? AND user_id = ?', g.id, user.id); if (sr) spectateStatus = sr.status; }
    }
    const isGm = !!(user && g.gm_id === user.id);
    const out = {
      id: g.id, name: g.name, gm: userPub(gm), vis: g.vis, description: g.description, players, max: g.max, open: !!g.open, banner: bannerOut(g, user),
      spectate: g.spectate, session: g.session, me: m ? { role: m.role, ready: !!m.ready } : null,
      readyCount: db.get("SELECT COUNT(*) AS n FROM game_members WHERE game_id = ? AND role = 'player' AND ready = 1", g.id).n,
      last: lastGameId(user) === g.id,
      canJoin: !m && reason === null, joinBlockedReason: m ? null : reason, spectateStatus, createdAt: iso(g.created_at),
    };
    if (detail) {
      out.settings = { approve: !!st.approve, homebrew: !!st.homebrew, ...tableRules(g) };
      if (isGm) { out.plan = g.plan; out.inviteCode = g.invite_code; }
    }
    return out;
  }
  app.gameOut = gameOut;

  // ---------- list / create / read / update ----------
  r.get('/api/games', { auth: 'guest' }, (ctx) => {
    const q = ctx.query;
    if (q.mine === '1' && !ctx.user) throw E.unauth();
    const where = []; const args = [];
    if (q.q) { where.push("(g.name LIKE ? ESCAPE '\\' OR u.display_name LIKE ? ESCAPE '\\' OR g.description LIKE ? ESCAPE '\\')"); const like = `%${likeEscape(q.q.slice(0, 60))}%`; args.push(like, like, like); }
    if (q.vis === 'public' || q.vis === 'friends') { where.push('g.vis = ?'); args.push(q.vis); }
    if (q.mine === '1') { where.push('EXISTS (SELECT 1 FROM game_members m WHERE m.game_id = g.id AND m.user_id = ?)'); args.push(ctx.user.id); }
    const rows = db.all(`SELECT g.*, u.restricted AS gm_restricted FROM games g JOIN users u ON u.id = g.gm_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY g.created_at DESC, g.name LIMIT 300`, ...args);
    let games = rows.filter((g) => listingVisible(g, ctx.user, { restricted: g.gm_restricted }));
    let out = games.map((g) => gameOut(g, ctx.user));
    if (q.open === '1') out = out.filter((g) => g.open && g.players < g.max);
    return { games: out };
  });

  r.post('/api/games', { auth: 'user', schema: v.obj({ name: v.str({ min: 1, max: 60 }) }) }, (ctx) => {
    if (ctx.user.restricted) { /* restricted accounts can still host private/friends games */ }
    const held = screenPublicText(app, ctx.user, 'game', null, ctx.body.name) === 'hold';
    const id = newId('gam');
    const now = app.clock.now();
    db.tx(() => {
      db.run('INSERT INTO games (id, name, gm_id, vis, description, max, open, banner, spectate, session, settings, plan, invite_code, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id, ctx.body.name, ctx.user.id, 'private', 'A new campaign.', 5, 1, jstr({ kind: 'preset', preset: 'forest' }), 'request', 'off', jstr({ ...DEFAULT_SETTINGS, ...(held ? { filterHeld: true } : {}) }), '', uniqueCode(), now);
      db.run("INSERT INTO game_members (game_id, user_id, role, ready, joined_at, last_at) VALUES (?,?,'gm',0,?,?)", id, ctx.user.id, now, now);
    });
    return { game: gameOut(db.get('SELECT * FROM games WHERE id = ?', id), ctx.user, true) };
  });
  const uniqueCode = () => { for (let i = 0; i < 20; i++) { const c = inviteCode(); if (!db.get('SELECT 1 AS x FROM games WHERE invite_code = ?', c)) return c; } throw new Error('code space exhausted'); };

  r.get('/api/games/:id', { auth: 'guest' }, (ctx) => {
    const g = loadGameVisible(db, ctx.params.id, ctx.user);
    const gm = gmRow(g.gm_id);
    if (!listingVisible(g, ctx.user, gm)) throw E.notFound('That game does not exist.');
    if (ctx.user && member(db, g.id, ctx.user.id)) db.run('UPDATE game_members SET last_at = ? WHERE game_id = ? AND user_id = ?', app.clock.now(), g.id, ctx.user.id);
    return { game: gameOut(g, ctx.user, true) };
  });

  const bannerSchema = v.obj({
    kind: v.oneOf(['preset', 'asset']), preset: v.opt(v.oneOf(PRESET_BANNERS)),
    assetId: v.opt(v.str({ max: 60 })), x: v.opt(v.num({ min: 0, max: 100 })), y: v.opt(v.num({ min: 0, max: 100 })), z: v.opt(v.num({ min: 100, max: 1000 })),
    nw: v.opt(v.int({ min: 1, max: 20000 })), nh: v.opt(v.int({ min: 1, max: 20000 })), alt: v.opt(v.str({ max: 120 })),
  });
  r.patch('/api/games/:id', {
    auth: 'user', pre: gmPre,
    schema: v.obj({
      name: v.str({ min: 1, max: 60 }), description: v.str({ max: 200 }), max: v.int({ min: 1, max: 12 }), open: v.bool(),
      vis: v.oneOf(['public', 'friends', 'private']), spectate: v.oneOf(['off', 'request', 'open']), banner: bannerSchema,
      settings: v.obj({ weight: v.bool(), approve: v.bool(), homebrew: v.bool(), draw: v.bool(), trade: v.bool(), monsterHp: v.oneOf(['hidden', 'bar', 'numbers']), rollsHidden: v.bool() }, { partial: true }), plan: v.str({ max: 4000, trim: false }),
    }, { partial: true }),
  }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    const b = ctx.body;
    const sets = []; const args = [];
    const set = (col, val) => { sets.push(`${col} = ?`); args.push(val); };
    if (b.name !== undefined) set('name', b.name);
    if (b.description !== undefined) set('description', b.description);
    if (b.max !== undefined) {
      if (b.max < seatsUsed(db, g.id)) throw E.badRequest('There are more people seated than that.', [{ field: 'max', message: `must be at least ${seatsUsed(db, g.id)}` }]);
      set('max', b.max);
    }
    if (b.open !== undefined) set('open', b.open ? 1 : 0);
    if (b.vis !== undefined) {
      if (b.vis === 'public' && ctx.user.restricted) throw E.forbidden('Your account is restricted from public games.', 'restricted');
      set('vis', b.vis);
    }
    if (b.spectate !== undefined) set('spectate', b.spectate);
    if (b.plan !== undefined) set('plan', b.plan);
    if (b.settings !== undefined) set('settings', jstr({ ...parseJson(g.settings, {}), ...b.settings }));
    if (b.banner !== undefined) {
      if (b.banner.kind === 'preset') {
        if (!b.banner.preset) throw E.badRequest('Choose a preset.', [{ field: 'banner.preset', message: 'is required' }]);
        set('banner', jstr({ kind: 'preset', preset: b.banner.preset }));
      } else {
        const a = b.banner.assetId && db.get('SELECT purpose FROM assets WHERE id = ?', b.banner.assetId);
        if (!a || a.purpose !== 'banner') throw E.badRequest('Upload the image with purpose "banner" first.', [{ field: 'banner.assetId', message: 'must be a banner upload' }]);
        const { kind, assetId, x = 50, y = 50, z = 100, nw, nh, alt = '' } = b.banner;
        set('banner', jstr({ kind, assetId, x, y, z, nw, nh, alt }));
      }
    }
    if (sets.length) db.run(`UPDATE games SET ${sets.join(', ')} WHERE id = ?`, ...args, g.id);
    // v0.4.0 moderation: the word filter reads public listing text; the picture check holds a new account's uploaded banner.
    const words = [b.name, b.description].filter((x) => x !== undefined).join('\n');
    const flags = {};
    // A clean edit clears an earlier hold; staff asked the GM to change it, and they did.
    if (words) flags.filterHeld = screenPublicText(app, ctx.user, 'game', g.id, words) === 'hold';
    if (b.banner !== undefined) flags.bannerHeld = b.banner.kind !== 'preset' && pictureHold(app, ctx.user, 'banner', g.id, g.name);
    if (Object.keys(flags).length) db.run('UPDATE games SET settings = ? WHERE id = ?', jstr({ ...parseJson(db.get('SELECT settings FROM games WHERE id = ?', g.id).settings, {}), ...flags }), g.id);
    emit(g.id, 'game', { gameId: g.id });
    return { game: gameOut(db.get('SELECT * FROM games WHERE id = ?', g.id), ctx.user, true) };
  });

  // ---------- invite code ----------
  r.get('/api/games/:id/invite', { auth: 'user' }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    return { code: g.invite_code, link: `lyrianvtt/invite/${g.invite_code}` };
  });
  r.post('/api/games/:id/invite/rotate', { auth: 'user' }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    const code = uniqueCode();
    db.run('UPDATE games SET invite_code = ? WHERE id = ?', code, g.id);
    return { code };
  });

  function addPlayer(g, user) {
    const now = app.clock.now();
    db.run("INSERT INTO game_members (game_id, user_id, role, ready, joined_at, last_at) VALUES (?,?,'player',0,?,?)", g.id, user.id, now, now);
    notify(app, g.gm_id, 'game', `${user.displayName} joined "${g.name}".`, { gameId: g.id, pref: 'sessions' });
    emit(g.id, 'member', { gameId: g.id });
  }
  const joinError = (reason) => {
    switch (reason) {
      case 'closed': return E.conflict('This table is not accepting players.', 'game_closed');
      case 'full': return E.conflict('This table is full.', 'game_full');
      case 'friends_only': return E.forbidden('Only the GM\'s friends can join this table.', 'friends_only');
      case 'restricted': return E.forbidden('Your account is restricted from public games.', 'restricted');
      case 'blocked': return E.forbidden('You cannot join this table.', 'blocked');
      default: return E.notFound('That game does not exist.');
    }
  };
  const doJoin = (g, user, opts) => {
    const gm = gmRow(g.gm_id);
    if (member(db, g.id, user.id)) throw E.conflict('You are already at this table.', 'already_member');
    const reason = joinCheck(g, gm, user, opts);
    if (reason) throw joinError(reason);
    db.tx(() => { addPlayer(g, user); db.run("DELETE FROM spectate_requests WHERE game_id = ? AND user_id = ?", g.id, user.id); });
    return { game: gameOut(db.get('SELECT * FROM games WHERE id = ?', g.id), user, true) };
  };

  r.post('/api/games/join-by-code', { auth: 'user', schema: v.obj({ code: v.str({ min: 4, max: 80 }) }) }, (ctx) => {
    // Guessing limit: per user and per address (full limiter policy is a v0.3 item).
    app.rateLimit(ctx, `join-code-u:${ctx.user.id}`, 15, 10 * 60 * 1000, { force: true });
    app.rateLimit(ctx, 'join-code', 200, 10 * 60 * 1000, { force: true });
    const m = /([A-Za-z0-9]{4,12})\s*$/.exec(ctx.body.code);
    const g = m && db.get('SELECT * FROM games WHERE invite_code = ?', m[1].toUpperCase());
    if (!g) throw E.notFound('That link is not valid or was cancelled by the GM. Ask them for a new one.');
    return db.tx(() => doJoin(g, ctx.user, { invited: true }));
  });

  r.post('/api/games/:id/join', { auth: 'user' }, (ctx) => db.tx(() => {
    const g = loadGameVisibleForJoin(ctx);
    const invited = !!db.get("SELECT 1 AS x FROM invitations WHERE game_id = ? AND to_id = ? AND status = 'pending'", g.id, ctx.user.id);
    return doJoin(g, ctx.user, { invited });
  }));
  // Private games answer 404 unless the caller holds a pending invitation.
  function loadGameVisibleForJoin(ctx) {
    const g = db.get('SELECT * FROM games WHERE id = ?', ctx.params.id);
    if (!g) throw E.notFound('That game does not exist.');
    if (g.vis === 'private' && !member(db, g.id, ctx.user.id) && !db.get("SELECT 1 AS x FROM invitations WHERE game_id = ? AND to_id = ? AND status = 'pending'", g.id, ctx.user.id)) throw E.notFound('That game does not exist.');
    return g;
  }

  r.post('/api/games/:id/leave', { auth: 'user', pre: memberPre, schema: v.obj({ characterSave: v.opt(v.oneOf(['keep', 'sync_master', 'discard'])) }) }, (ctx) => {
    const { g, m } = requireMember(db, ctx.params.id, ctx.user);
    if (m.role === 'gm') throw E.conflict('The GM cannot leave their own game. Close it or hand it off instead.', 'gm_cannot_leave');
    db.tx(() => {
      db.run('DELETE FROM game_members WHERE game_id = ? AND user_id = ?', g.id, ctx.user.id);
      if (app.onMemberLeft) app.onMemberLeft(g, ctx.user, m);
    });
    app.hub.kick(g.id, ctx.user.id);
    emit(g.id, 'member', { gameId: g.id });
    return { ok: true };
  });

  // ---------- spectating ----------
  r.post('/api/games/:id/spectate', { auth: 'user' }, (ctx) => db.tx(() => {
    const g = loadGameVisible(db, ctx.params.id, ctx.user);
    if (!listingVisible(g, ctx.user, gmRow(g.gm_id))) throw E.notFound('That game does not exist.');
    if (member(db, g.id, ctx.user.id)) throw E.conflict('You are already at this table.', 'already_member');
    if (g.spectate === 'off') throw E.forbidden('This table does not allow spectators.', 'spectate_off');
    if (isBlocked(db, ctx.user.id, g.gm_id)) throw E.forbidden('You cannot spectate this table.', 'blocked');
    const now = app.clock.now();
    const ex = db.get('SELECT * FROM spectate_requests WHERE game_id = ? AND user_id = ?', g.id, ctx.user.id);
    if (g.spectate === 'open') {
      if (ex) db.run("UPDATE spectate_requests SET status = 'approved', at = ? WHERE id = ?", now, ex.id);
      else db.run("INSERT INTO spectate_requests (id, game_id, user_id, status, at) VALUES (?,?,?,'approved',?)", newId('spq'), g.id, ctx.user.id, now);
      db.run("INSERT INTO game_members (game_id, user_id, role, ready, joined_at, last_at) VALUES (?,?,'spectator',0,?,?)", g.id, ctx.user.id, now, now);
      return { status: 'approved' };
    }
    if (ex && ex.status === 'pending') return { status: 'pending' };
    if (ex) db.run("UPDATE spectate_requests SET status = 'pending', at = ? WHERE id = ?", now, ex.id);
    else db.run("INSERT INTO spectate_requests (id, game_id, user_id, status, at) VALUES (?,?,?,'pending',?)", newId('spq'), g.id, ctx.user.id, now);
    notify(app, g.gm_id, 'game', `${ctx.user.displayName} asks to watch "${g.name}".`, { gameId: g.id, pref: 'sessions' });
    return { status: 'pending' };
  }));
  r.get('/api/games/:id/spectate-requests', { auth: 'user' }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    const rows = db.all('SELECT s.id, s.status, s.at, u.id AS uid, u.display_name FROM spectate_requests s JOIN users u ON u.id = s.user_id WHERE s.game_id = ? ORDER BY s.at DESC', g.id);
    return { requests: rows.map((x) => ({ id: x.id, user: { id: x.uid, displayName: x.display_name }, status: x.status, at: iso(x.at) })) };
  });
  r.post('/api/games/:id/spectate-requests/:rid', { auth: 'user', pre: gmPre, schema: v.obj({ decision: v.oneOf(['accept', 'decline']) }) }, (ctx) => db.tx(() => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    const sr = db.get('SELECT * FROM spectate_requests WHERE id = ? AND game_id = ?', ctx.params.rid, g.id);
    if (!sr) throw E.notFound('No such request.');
    if (sr.status !== 'pending') throw E.conflict('That request was already answered.', 'not_pending');
    const accept = ctx.body.decision === 'accept';
    db.run('UPDATE spectate_requests SET status = ? WHERE id = ?', accept ? 'approved' : 'declined', sr.id);
    if (accept && !member(db, g.id, sr.user_id)) {
      db.run("INSERT INTO game_members (game_id, user_id, role, ready, joined_at, last_at) VALUES (?,?,'spectator',0,?,?)", g.id, sr.user_id, app.clock.now(), app.clock.now());
    }
    notify(app, sr.user_id, 'game', accept ? `The GM of "${g.name}" accepted your request to watch.` : `The GM of "${g.name}" declined your request to watch.`, { gameId: g.id });
    return { request: { id: sr.id, user: getUserPub(db, sr.user_id), status: accept ? 'approved' : 'declined', at: iso(sr.at) } };
  }));

  // ---------- roster, character pick, ready ----------
  const memberOut = (m, viewerIsGm) => {
    const u = getUserPub(db, m.user_id);
    let character = null;
    if (m.character_id) { const c = db.get('SELECT id, name, data FROM characters WHERE id = ?', m.character_id); if (c) character = { id: c.id, name: c.name, line: parseJson(c.data, {}).line || '' }; }
    return { user: u, role: m.role, ready: !!m.ready, character, saveMode: m.save_mode, savePending: !!m.save_pending, ...(viewerIsGm ? {} : {}) };
  };
  r.get('/api/games/:id/members', { auth: 'user' }, (ctx) => {
    const { g, m } = requireMember(db, ctx.params.id, ctx.user);
    const rows = db.all("SELECT * FROM game_members WHERE game_id = ? ORDER BY CASE role WHEN 'gm' THEN 0 WHEN 'player' THEN 1 ELSE 2 END, joined_at", g.id);
    const visible = m.role === 'gm' ? rows : rows.filter((x) => x.role !== 'spectator');
    return { members: visible.map((x) => ({ ...memberOut(x, m.role === 'gm'), presence: resolvePresence(app, ctx.user.id, x.user_id) })) };
  });

  r.put('/api/games/:id/me/character', { auth: 'user', pre: playerPre, schema: v.obj({ characterId: v.nul(v.str({ max: 60 })), saveMode: v.oneOf(['new', 'shared', 'master']) }) }, (ctx) => db.tx(() => {
    const { g, m } = requireMember(db, ctx.params.id, ctx.user, { allowSpectator: false });
    if (m.role !== 'player') throw E.forbidden('Only players choose a character.', 'forbidden');
    const { characterId, saveMode } = ctx.body;
    // While a session runs the character is locked, with one exception so nobody is stuck outside: a player who has none yet may pick one (a plain "new" save, no approval needed).
    if (g.session !== 'off' && (m.character_id || !characterId || saveMode !== 'new')) throw E.conflict('The session is running. Characters change through the table controls.', 'locked_in_session');
    if (characterId) {
      const c = db.get('SELECT id, life_status FROM characters WHERE id = ? AND owner_id = ?', characterId, ctx.user.id);
      if (c && c.life_status === 'dead') throw E.conflict('That character has fallen. Choose a living character.', 'character_dead');
      if (!c) throw E.badRequest('You do not have that character.', [{ field: 'characterId', message: 'not found among your characters' }]);
    }
    const pending = characterId && saveMode !== 'new' && settingsOf(g).approve !== false ? 1 : 0;
    db.run('UPDATE game_members SET character_id = ?, save_mode = ?, save_pending = ?, ready = 0 WHERE game_id = ? AND user_id = ?', characterId, characterId ? saveMode : 'new', pending, g.id, ctx.user.id);
    if (characterId) {
      // A character the server has not tracked yet is trusted as it arrives; from here its levels, EXP and IP are checked against the ledger.
      const row = db.get('SELECT * FROM characters WHERE id = ?', characterId); const dd = parseJson(row.data, {});
      if (!dd.lv) { ensureLedger(dd); db.run('UPDATE characters SET data = ? WHERE id = ?', JSON.stringify(dd), row.id); }
      reportOver(app, characterId);
    }
    if (pending) notify(app, g.gm_id, 'game', `${ctx.user.displayName} wants to bring a ${saveMode === 'master' ? 'master-synced' : 'shared'} character into "${g.name}".`, { gameId: g.id, pref: 'sessions' });
    return { member: memberOut(member(db, g.id, ctx.user.id), false) };
  }));
  r.post('/api/games/:id/members/:userId/save-decision', { auth: 'user', pre: gmPre, schema: v.obj({ decision: v.oneOf(['approve', 'deny']) }) }, (ctx) => db.tx(() => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    const m = member(db, g.id, ctx.params.userId);
    if (!m) throw E.notFound('No such player.');
    if (!m.save_pending) throw E.conflict('There is no pending save request for that player.', 'not_pending');
    if (ctx.body.decision === 'approve') db.run('UPDATE game_members SET save_pending = 0 WHERE game_id = ? AND user_id = ?', g.id, m.user_id);
    else db.run("UPDATE game_members SET save_pending = 0, save_mode = 'new' WHERE game_id = ? AND user_id = ?", g.id, m.user_id);
    notify(app, m.user_id, 'game', ctx.body.decision === 'approve' ? `The GM of "${g.name}" approved your character save.` : `The GM of "${g.name}" declined the shared save. Your character joins with a new separate save.`, { gameId: g.id });
    return { member: memberOut(member(db, g.id, m.user_id), true) };
  }));
  r.put('/api/games/:id/me/ready', { auth: 'user', pre: playerPre, schema: v.obj({ ready: v.bool() }) }, (ctx) => {
    const { g, m } = requireMember(db, ctx.params.id, ctx.user, { allowSpectator: false });
    if (m.role !== 'player') throw E.forbidden('Only players mark themselves ready.', 'forbidden');
    if (ctx.body.ready && !m.character_id) throw E.conflict('Choose a character first.', 'no_character');
    if (ctx.body.ready && m.save_pending) throw E.conflict('Waiting for the GM to approve the save.', 'save_pending');
    db.run('UPDATE game_members SET ready = ? WHERE game_id = ? AND user_id = ?', ctx.body.ready ? 1 : 0, g.id, ctx.user.id);
    emit(g.id, 'member', { gameId: g.id });
    return { member: memberOut(member(db, g.id, ctx.user.id), false) };
  });
  r.post('/api/games/:id/members/:userId/remove-character', { auth: 'user' }, (ctx) => db.tx(() => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    const m = member(db, g.id, ctx.params.userId);
    if (!m || m.role !== 'player') throw E.notFound('No such player.');
    db.run("UPDATE game_members SET character_id = NULL, save_mode = 'new', save_pending = 0, ready = 0 WHERE game_id = ? AND user_id = ?", g.id, m.user_id);
    if (app.onCharacterRemoved) app.onCharacterRemoved(g, m);
    notify(app, m.user_id, 'game', `Your character was removed from the active roster of "${g.name}". Please save it to your account.`, { gameId: g.id });
    return { ok: true };
  }));

  // ---------- session control ----------
  const TRANSITIONS = { start: ['off', 'on'], pause: ['on', 'paused'], resume: ['paused', 'on'], stop: [['on', 'paused'], 'off'] };
  r.post('/api/games/:id/session', { auth: 'user', pre: gmPre, schema: v.obj({ action: v.oneOf(['start', 'pause', 'resume', 'stop']) }) }, (ctx) => db.tx(() => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    const [from, to] = TRANSITIONS[ctx.body.action];
    const ok = Array.isArray(from) ? from.includes(g.session) : from === g.session;
    if (!ok) throw E.conflict(`The session is ${g.session}; you cannot ${ctx.body.action} it now.`, 'bad_transition');
    db.run('UPDATE games SET session = ? WHERE id = ?', to, g.id);
    if (ctx.body.action === 'stop') db.run("UPDATE game_members SET ready = 0 WHERE game_id = ?", g.id);
    if (ctx.body.action === 'start' || ctx.body.action === 'stop') {
      for (const p of db.all("SELECT user_id FROM game_members WHERE game_id = ? AND role != 'gm'", g.id)) notify(app, p.user_id, 'game', ctx.body.action === 'start' ? `The GM started the session of "${g.name}".` : `The GM ended the session of "${g.name}".`, { gameId: g.id, pref: 'sessions' });
    }
    if (app.onSessionChange) app.onSessionChange(g, ctx.body.action, to, ctx.user);
    emit(g.id, 'session', { session: to });
    return { session: to };
  }));

  // ---------- invitations ----------
  r.get('/api/invitations', { auth: 'user' }, (ctx) => {
    const rows = db.all("SELECT i.id, i.at, i.game_id, g.name, i.from_id FROM invitations i JOIN games g ON g.id = i.game_id WHERE i.to_id = ? AND i.status = 'pending' ORDER BY i.at DESC", ctx.user.id);
    return { invitations: rows.map((i) => ({ id: i.id, game: { id: i.game_id, name: i.name }, from: getUserPub(db, i.from_id), at: iso(i.at) })) };
  });
  r.post('/api/invitations', { auth: 'user', schema: v.obj({ gameId: v.str({ min: 1, max: 60 }), toUserId: v.str({ min: 1, max: 60 }) }) }, (ctx) => db.tx(() => {
    const { g } = requireMember(db, ctx.body.gameId, ctx.user, { allowSpectator: false });
    const to = db.get('SELECT id FROM users WHERE id = ? AND deleted_at IS NULL', ctx.body.toUserId);
    if (!to) throw E.notFound('No such user.');
    if (to.id === ctx.user.id) throw E.badRequest('You cannot invite yourself.');
    if (isBlocked(db, ctx.user.id, to.id)) throw E.forbidden('You cannot invite that person.', 'blocked');
    if (member(db, g.id, to.id)) throw E.conflict('They are already at this table.', 'already_member');
    if (db.get("SELECT 1 AS x FROM invitations WHERE game_id = ? AND to_id = ? AND status = 'pending'", g.id, to.id)) throw E.conflict('They already have a pending invitation.', 'conflict');
    const id = newId('inv');
    spamGuard(app, ctx.user, 'invite');
    db.run('INSERT INTO invitations (id, game_id, from_id, to_id, status, at) VALUES (?,?,?,?,?,?)', id, g.id, ctx.user.id, to.id, 'pending', app.clock.now());
    notify(app, to.id, 'social', `${ctx.user.displayName} invited you to "${g.name}".`, { gameId: g.id, pref: 'invites', ref: { type: 'invitation', id }, href: '#/games' });
    return { invitation: { id, game: { id: g.id, name: g.name }, from: userPub({ id: ctx.user.id, display_name: ctx.user.displayName }), at: iso(app.clock.now()) } };
  }));
  r.post('/api/invitations/:id/accept', { auth: 'user' }, (ctx) => db.tx(() => {
    const inv = db.get("SELECT * FROM invitations WHERE id = ? AND to_id = ? AND status = 'pending'", ctx.params.id, ctx.user.id);
    if (!inv) throw E.notFound('No such invitation.');
    const g = db.get('SELECT * FROM games WHERE id = ?', inv.game_id);
    const res = doJoin(g, ctx.user, { invited: true });
    db.run("UPDATE invitations SET status = 'accepted' WHERE id = ?", inv.id);
    return res;
  }));
  r.post('/api/invitations/:id/decline', { auth: 'user' }, (ctx) => {
    const res = db.run("UPDATE invitations SET status = 'declined' WHERE id = ? AND to_id = ? AND status = 'pending'", ctx.params.id, ctx.user.id);
    if (!res.changes) throw E.notFound('No such invitation.');
    return { ok: true };
  });
}
