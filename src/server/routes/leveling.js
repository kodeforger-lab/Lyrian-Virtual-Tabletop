// Leveling at a table. The level-up builder lives in the game lobby and spends only what the GM granted (the character's saved EXP and IP).
// Per table, the GM chooses free leveling (a level-up just happens, within the grants) or approval (it waits for the GM): `settings.approve`.
// The browser sends choices only; this module re-checks them with the same rules the browser uses (public/js/rules/levelup.js).
import { v } from '../lib/validate.js';
import { E, ApiError } from '../lib/http.js';
import { newId, iso, parseJson, jstr } from '../lib/util.js';
import { getUserPub, notify, requireMember, requireGm } from '../common.js';
import { charData } from '../characters.js';
import { cleanBuild } from '../../public/js/rules/build.js';
import { checkLevelUp, checkSheetLevelUp, planLines, audit, ledgerFrom, canon } from '../../public/js/rules/levelup.js';
import { dataset, ensureLedger, applyBuild, applySheet, reportOver } from '../leveling.js';
import { toDetails } from './builder.js';

const levelSchema = v.obj({ name: v.str({ min: 1, max: 40 }), to: v.int({ min: 1, max: 20 }), soul: v.opt(v.str({ max: 20 })) });
const submitSchema = v.obj({
  build: v.opt(v.json({ maxBytes: 60000 })),
  levels: v.opt(v.arr(levelSchema, { max: 12 })),
  skills: v.opt(v.map(v.int({ min: 1, max: 50 }), { maxKeys: 30, keyMax: 30 })),
});

export function register(app) {
  const r = app.router; const db = app.db; const D = dataset();
  const gmPre = (ctx) => { requireGm(db, ctx.params.id, ctx.user); };
  const playerPre = (ctx) => { requireMember(db, ctx.params.id, ctx.user, { allowSpectator: false }); };
  const approvalOn = (g) => parseJson(g.settings, {}).approve !== false;
  const caps = { perClass: D.rules.maxLevel, total: D.rules.totalLevels };

  // ---- level requests: one JSON list per game, newest last ----
  const getReqs = (gameId) => { const row = db.get("SELECT data FROM game_docs WHERE game_id = ? AND kind = 'levelreqs'", gameId); return row ? parseJson(row.data, []) : []; };
  const putReqs = (gameId, list) => {
    const pending = list.filter((q) => q.status === 'pending'); const done = list.filter((q) => q.status !== 'pending').slice(-10);
    db.run("INSERT INTO game_docs (game_id, kind, data, updated_at) VALUES (?,'levelreqs',?,?) ON CONFLICT(game_id, kind) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at", gameId, jstr([...done, ...pending].slice(-60)), app.clock.now());
  };
  const reqOut = (q) => ({ id: q.id, characterId: q.characterId, characterName: q.characterName, summary: q.summary, expCost: q.expCost, ipCost: q.ipCost, at: q.at });
  const emit = (gameId, charId, userId, extra) => app.hub.publish(gameId, 'character', (sub) => (sub.role === 'gm' || sub.userId === userId ? { characterId: charId, ...extra } : null));
  const inSession = (g) => g.session !== 'off';

  const seat = (ctx) => {
    const { g, m } = requireMember(db, ctx.params.id, ctx.user, { allowSpectator: false });
    if (m.role !== 'player') throw E.forbidden('Only players level a character.', 'forbidden');
    if (!m.character_id) throw E.conflict('Choose a character for this table first.', 'no_character');
    if (m.save_pending) throw E.conflict('Waiting for the GM to approve the character save.', 'save_pending');
    const row = db.get('SELECT * FROM characters WHERE id = ? AND owner_id = ?', m.character_id, ctx.user.id);
    if (!row) throw E.conflict('That character is no longer yours to level.', 'no_character');
    return { g, m, row };
  };
  const sameClasses = (a, b) => canon([...a.map((c) => [c.name, c.level])].sort()) === canon([...b].sort());
  /** The saved data, the build to level from (null when the sheet has none or has drifted from it), and why. */
  const stateOf = (row) => {
    const d = parseJson(row.data, {}); const base = d.build ? cleanBuild(d.build, D) : null;
    const fresh = !!base && sameClasses(base.classes, d.classes || []);
    return { d, base: fresh ? base : null, why: !d.build ? 'no_build' : fresh ? '' : 'sheet_edited' };
  };
  const save = (row, data) => db.run('UPDATE characters SET data = ?, updated_at = ? WHERE id = ?', charData({ name: row.name, ...data }), app.clock.now(), row.id);

  r.get('/api/games/:id/me/level-up', { auth: 'user', pre: playerPre }, (ctx) => db.tx(() => {
    const { g, row } = seat(ctx);
    let { d, base, why } = stateOf(row);
    if (!d.lv) { ensureLedger(d); save(row, d); }
    const pending = getReqs(g.id).find((q) => q.characterId === row.id && q.status === 'pending');
    const a = audit(d, D);
    return {
      mode: base ? 'build' : 'sheet', why, caps, session: g.session,
      game: { id: g.id, name: g.name, approve: approvalOn(g) },
      character: { id: row.id, name: row.name, line: d.line || '', classes: d.classes || [] },
      wallet: { exp: d.exp || 0, ip: d.ip || 0 }, granted: { exp: d.expG || 0, ip: d.ipG || 0 },
      base, sheet: { classes: d.classes || [], skills: d.skills || {}, main: d.main || {} },
      pending: pending ? reqOut(pending) : null,
      ahead: a.over ? { exp: a.exp, ip: a.ip, caps: a.caps } : null,
    };
  }));

  /** Re-check against the character as it is right now, then apply. Returns the updated data. */
  const checkAndApply = (row, kind, payload) => {
    const { d, base } = stateOf(row); const pts = { exp: d.exp || 0, ip: d.ip || 0 };
    if (kind === 'build') {
      if (!base) throw E.conflict('This character has no saved build to level from. Use the sheet level-up.', 'stale');
      const next = cleanBuild(payload.build, D); const { errs, plan } = checkLevelUp(base, next, D, pts);
      if (errs.length) throw new ApiError(400, 'validation_failed', 'This level-up breaks a rule: ' + errs[0].msg, toDetails(errs));
      return { data: applyBuild(d, base, next, plan), plan, lines: planLines(plan) };
    }
    const { errs, plan } = checkSheetLevelUp(d, payload, D, pts);
    if (errs.length) throw new ApiError(400, 'validation_failed', 'This level-up breaks a rule: ' + errs[0].msg, toDetails(errs));
    return { data: applySheet(d, payload, plan), plan, lines: plan.gains.map((x) => x.name + ' Lv ' + x.from + ' to Lv ' + x.to) };
  };
  const finish = (g, row, userId) => { reportOver(app, row.id); emit(g.id, row.id, userId, { levelup: true }); };

  r.post('/api/games/:id/me/level-up', { auth: 'user', pre: playerPre, limit: 80 * 1024, schema: submitSchema }, (ctx) => db.tx(() => {
    const { g, row } = seat(ctx);
    if (inSession(g)) throw E.conflict('A session is running. Level up in the lobby before it starts.', 'locked_in_session');
    const { base } = stateOf(row); const b = ctx.body;
    const kind = base ? 'build' : 'sheet';
    if (kind === 'build' && (b.levels || b.skills || !b.build)) throw E.badRequest('Send the build for this level-up.', [{ field: 'build', message: 'required, with no levels or skills' }]);
    if (kind === 'sheet' && (b.build || !b.levels)) throw E.badRequest('Send the levels for this level-up.', [{ field: 'levels', message: 'required, with no build' }]);
    const payload = kind === 'build' ? { build: b.build } : { levels: b.levels, skills: b.skills || {} };
    const pending = getReqs(g.id).some((q) => q.characterId === row.id && q.status === 'pending');
    if (pending) throw E.conflict('A level-up for this character is already waiting for your GM.', 'conflict');
    const res = checkAndApply(row, kind, payload);
    if (approvalOn(g)) {
      const list = getReqs(g.id);
      const q = { id: newId('lvq'), characterId: row.id, characterName: row.name, userId: ctx.user.id, kind, payload: kind === 'build' ? { build: cleanBuild(b.build, D) } : payload, summary: res.lines, expCost: res.plan.expCost, ipCost: res.plan.ipCost, status: 'pending', at: iso(app.clock.now()) };
      list.push(q); putReqs(g.id, list);
      notify(app, g.gm_id, 'game', `${ctx.user.displayName} asks to level ${row.name}: ${res.lines.join(', ')}.`, { gameId: g.id, pref: 'sessions', ref: { type: 'levelup', id: q.id } });
      emit(g.id, row.id, ctx.user.id, { levelup: 'requested' });
      return { request: reqOut(q), approved: false };
    }
    save(row, res.data); finish(g, row, ctx.user.id);
    return { approved: true, applied: res.lines, character: { id: row.id, name: row.name } };
  }));

  r.del('/api/games/:id/me/level-up', { auth: 'user', pre: playerPre }, (ctx) => db.tx(() => {
    const { g, row } = seat(ctx);
    const list = getReqs(g.id); const q = list.find((x) => x.characterId === row.id && x.status === 'pending');
    if (!q) throw E.notFound('You have no level-up waiting.');
    q.status = 'withdrawn'; putReqs(g.id, list);
    return { ok: true };
  }));

  // ---- the GM's side ----
  r.get('/api/games/:id/level-requests', { auth: 'user', pre: gmPre }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    return { requests: getReqs(g.id).filter((q) => q.status === 'pending').map(reqOut) };
  });

  r.post('/api/games/:id/level-requests/:rid/decision', { auth: 'user', pre: gmPre, schema: v.obj({ decision: v.oneOf(['approve', 'decline']) }) }, (ctx) => db.tx(() => {
    const g = requireGm(db, ctx.params.id, ctx.user); const list = getReqs(g.id); const q = list.find((x) => x.id === ctx.params.rid && x.status === 'pending');
    if (!q) throw E.notFound('No such request.');
    if (ctx.body.decision === 'approve') {
      const row = db.get('SELECT * FROM characters WHERE id = ?', q.characterId);
      if (!row) throw E.conflict('That character no longer exists.', 'conflict');
      if (inSession(g)) throw E.conflict('A session is running. Approve between sessions.', 'locked_in_session');
      const res = checkAndApply(row, q.kind, q.payload);
      save(row, res.data); finish(g, row, q.userId);
    }
    q.status = ctx.body.decision === 'approve' ? 'approved' : 'declined'; putReqs(g.id, list);
    notify(app, q.userId, 'game', `Your GM ${q.status} the level-up for ${q.characterName}.`, { gameId: g.id, pref: 'sessions', ref: { type: 'character', id: q.characterId }, href: `#/sheet/${q.characterId}` });
    return { ok: true, status: q.status };
  }));

  r.get('/api/games/:id/leveling', { auth: 'user', pre: gmPre }, (ctx) => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    const pend = getReqs(g.id).filter((q) => q.status === 'pending');
    const seats = db.all("SELECT * FROM game_members WHERE game_id = ? AND role = 'player' AND character_id IS NOT NULL ORDER BY joined_at", g.id);
    const players = [];
    for (const m of seats) {
      const c = db.get('SELECT * FROM characters WHERE id = ?', m.character_id); if (!c) continue;
      const d = parseJson(c.data, {}); const a = audit(d, D); const q = pend.find((x) => x.characterId === c.id);
      players.push({
        user: getUserPub(db, m.user_id), character: { id: c.id, name: c.name, line: d.line || '', classes: d.classes || [] },
        saved: { exp: d.exp || 0, ip: d.ip || 0 }, granted: { exp: d.expG || 0, ip: d.ipG || 0 },
        tracked: a.tracked, ahead: a.over ? { exp: a.exp, ip: a.ip, caps: a.caps, unpaid: a.unpaid } : null, pending: q ? reqOut(q) : null,
      });
    }
    return { approve: approvalOn(g), caps, players, requests: pend.map(reqOut) };
  });

  // The GM agrees to what a player did on the sheet: the points count as granted from now on.
  r.post('/api/games/:id/leveling/:characterId/accept', { auth: 'user', pre: gmPre, schema: v.obj({}) }, (ctx) => db.tx(() => {
    const g = requireGm(db, ctx.params.id, ctx.user);
    const m = db.get("SELECT * FROM game_members WHERE game_id = ? AND role = 'player' AND character_id = ?", g.id, ctx.params.characterId);
    const row = m && db.get('SELECT * FROM characters WHERE id = ?', m.character_id);
    if (!row) throw E.notFound('That character is not at this table.');
    const d = parseJson(row.data, {}); const a = audit(d, D);
    if (!a.over) throw E.conflict('That sheet is not ahead of what you granted.', 'nothing_to_accept');
    const when = `Session ${db.get('SELECT COUNT(*) AS n FROM recaps WHERE game_id = ?', g.id).n || ''}`.trim() || 'Session';
    d.expG = (d.expG || 0) + a.exp; d.ipG = (d.ipG || 0) + a.ip;
    d.awards = [...(d.awards || []), { exp: a.exp, ip: a.ip, note: 'GM accepted changes made on the sheet', by: ctx.user.displayName, at: when }].slice(-200);
    d.lv = { ...ledgerFrom(d), ...(d.lv && d.lv.capsOk ? { capsOk: true } : {}), ...(a.caps.length ? { capsOk: true } : {}) };
    save(row, d);
    db.run('INSERT INTO awards (id, game_id, character_id, exp, ip, note, by_id, at) VALUES (?,?,?,?,?,?,?,?)', newId('awd'), g.id, row.id, a.exp, a.ip, 'GM accepted changes made on the sheet', ctx.user.id, app.clock.now());
    notify(app, m.user_id, 'game', `Your GM accepted the changes you made to ${row.name} at "${g.name}".`, { gameId: g.id, pref: 'awards', ref: { type: 'character', id: row.id }, href: `#/sheet/${row.id}` });
    reportOver(app, row.id); emit(g.id, row.id, m.user_id, { levelup: 'accepted' });
    return { ok: true, accepted: { exp: a.exp, ip: a.ip, caps: a.caps } };
  }));
}
