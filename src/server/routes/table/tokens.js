// table/tokens.js: tokens (place, move, remove, send to another scene), token groups, and what happens to tokens when a member leaves or a character dies.
// Every route keeps its address, checks and answers exactly as before the split (v0.3.7). Helpers come from table/shared.js.
import { v } from '../../lib/validate.js';
import { E } from '../../lib/http.js';
import { newId, parseJson, jstr } from '../../lib/util.js';
import { MAX_PX, dimsOf, MAX, sid } from './shared.js';
import { compileAbility, TOKEN_KINDS } from '../../../public/js/rules/homebrew-v2.js';

export function mount(app, S) {
  const {
    r, db, hub, pre, P, T, live, ensureState, liveIds, relocate, sceneOr404, tokenOut, system, seated, scenePush, tokenPush,
  } = S;

  const needLive = (g) => { if (!live(g)) throw E.conflict('The session is not running.', 'session_not_live'); };
  const tokenOr404 = (g, id) => { const t = db.get('SELECT * FROM table_tokens WHERE id = ? AND game_id = ?', id, g.id); if (!t) throw E.notFound('No such token.'); return t; };
  // ---------- tokens ----------
  const tokenFields = {
    name: v.str({ min: 1, max: 40 }), x: v.num({ min: 0, max: MAX_PX }), y: v.num({ min: 0, max: MAX_PX }), r: v.int({ min: 8, max: 120 }), color: v.str({ max: 9, pattern: /^#[0-9a-fA-F]{3,8}$/ }),
    npc: v.bool(), hidden: v.bool(), hp: v.nul(v.int({ min: 0, max: 99999 })), max: v.nul(v.int({ min: 0, max: 99999 })), characterId: v.str({ max: 60 }), assetId: v.str({ max: 60 }), group: v.nul(v.str({ max: 60 })),
    init: v.nul(v.int({ min: -99, max: 9999 })), ib: v.int({ min: -99, max: 99 }), status: v.arr(v.str({ min: 1, max: 20 }), { max: 8 }),
    // v0.5.3 dynamic lighting, GM only: a light set by hand (null: use what the character has equipped), lit or doused, and the token's own sight in the dark
    lightFt: v.nul(v.int({ min: 0, max: 600 })), lightOn: v.bool(), darkvision: v.int({ min: 0, max: 600 }), nightvision: v.int({ min: 0, max: 600 }),
  };
  const lightCols = (b, t) => { const l = { ...(parseJson(t && t.light, null) || {}) }; if (b.lightFt !== undefined) l.ft = b.lightFt; if (b.lightOn !== undefined) l.on = b.lightOn; const vv = { ...(parseJson(t && t.vis, null) || {}) }; if (b.darkvision !== undefined) vv.dark = b.darkvision; if (b.nightvision !== undefined) vv.night = b.nightvision; return { light: Object.keys(l).length ? jstr(l) : null, vis: Object.keys(vv).length ? jstr(vv) : null }; };
  // v0.5.0 (HB-04): placing from an entry. The browser sends only the entry's id; the stats, pools and actions are copied here.
  const TOKEN_R = { Small: 0.3, Medium: 0.45, Large: 0.9, Huge: 1.35, Gargantuan: 1.8 };
  const copyEntry = (g, id) => {
    const e = S.tableEntry(g, id); if (!e || !TOKEN_KINDS.includes(e.kind)) throw E.badRequest('That entry cannot be placed as a token at this table.', [{ field: 'entryId', message: 'not a monster or NPC this table can use' }]);
    const pool = {}; for (const [k, label] of [['mana', 'Mana'], ['ap', 'AP'], ['rp', 'RP']]) { const n = Number((e.derived || {})[label]); if (Number.isFinite(n) && n > 0) pool[k] = { cur: n, max: n }; }
    const seen = new Set(); const actions = (e.actions || []).map((a) => compileAbility(a, { group: 'Homebrew', idPrefix: 'act' })).filter((a) => !seen.has(a.id) && seen.add(a.id));
    return { e, copy: { ref: e.id, kind: e.kind, name: e.name, main: e.main || {}, pool, actions } };
  };
  const inBounds = (s, x, y) => { const d = dimsOf(s); return x >= 0 && y >= 0 && x <= s.cell * d.cols && y <= s.cell * d.rows; };
  const PLAYER_TOKEN_KEYS = ['x', 'y'];
  // ---------- lifecycle hooks used by the lobby routes ----------
  const dropTokens = (g, where, ...args) => {
    for (const t of db.all(`SELECT * FROM table_tokens WHERE game_id = ? AND ${where}`, g.id, ...args)) { db.run('DELETE FROM table_tokens WHERE id = ?', t.id); tokenPush(g, t, { removed: true }); }
  };
  r.post('/api/games/:id/table/scenes/:sid/tokens', { auth: 'user', pre: P.write, schema: v.obj({ ...Object.fromEntries(Object.entries(tokenFields).map(([k, sch]) => [k, k === 'x' || k === 'y' ? sch : v.opt(sch)])), entryId: v.opt(v.str({ min: 1, max: 80 })) }) }, (ctx) => db.tx(() => {
    const { g, m, role } = T(ctx); const s = sceneOr404(g, ctx.params.sid); const b = ctx.body;
    if (!inBounds(s, b.x, b.y)) throw E.badRequest('That position is off the map.', [{ field: 'x', message: 'is outside the scene' }]);
    if (db.get('SELECT COUNT(*) AS n FROM table_tokens WHERE scene_id = ?', s.id).n >= MAX.tokens) throw E.conflict(`A scene can hold ${MAX.tokens} tokens.`, 'limit_reached');
    let ownerId = null; let name = b.name; let characterId = null; let npc = !!b.npc; let hidden = !!b.hidden;
    if (role !== 'gm') {
      // A player places their OWN character token, once, in a live scene. Everything else about it is decided here, not by the client.
      if (!b.characterId || b.characterId !== m.character_id) throw E.forbidden('You can only place your own character.', 'forbidden');
      if (!liveIds(ensureState(g)).includes(s.id)) throw E.forbidden('That scene is not live.', 'forbidden');
      if (db.get('SELECT 1 AS x FROM table_tokens WHERE game_id = ? AND character_id = ?', g.id, b.characterId)) throw E.conflict('Your character is already on the table.', 'conflict');
      if (b.entryId) throw E.forbidden('Only the GM can place from the compendium.', 'not_gm');
      if (['lightFt', 'lightOn', 'darkvision', 'nightvision'].some((k) => b[k] !== undefined)) throw E.forbidden('Only the GM sets a token\'s light and sight by hand.', 'not_gm');
      if (b.npc || b.hidden || b.hp !== undefined || b.max !== undefined || b.group || b.init !== undefined) throw E.forbidden('Players cannot set that.', 'forbidden');
      ownerId = ctx.user.id; characterId = b.characterId; npc = false; hidden = false;
      name = db.get('SELECT name FROM characters WHERE id = ?', characterId).name;
    } else {
      if (!name) throw E.badRequest('Give the token a name.', [{ field: 'name', message: 'is required' }]);
      if (b.characterId) { const seat = seated(g, b.characterId); if (!seat) throw E.badRequest('That character is not at this table.', [{ field: 'characterId', message: 'not seated here' }]); characterId = b.characterId; ownerId = seat.user_id; npc = false; name = name || db.get('SELECT name FROM characters WHERE id = ?', characterId).name; }
    }
    if (b.assetId) { const a = db.get('SELECT purpose FROM assets WHERE id = ?', b.assetId); if (!a || a.purpose !== 'token') throw E.badRequest('Upload the image with purpose "token" first.', [{ field: 'assetId', message: 'must be a token upload' }]); }
    let entry = null; let radius = b.r;
    if (b.entryId) { const c = copyEntry(g, b.entryId); entry = c.copy; npc = true; characterId = null; ownerId = null; const hp = Number((c.e.derived || {}).HP); if (b.hp === undefined && b.max === undefined && hp > 0) { b.hp = hp; b.max = hp; } if (!radius && TOKEN_R[c.e.tokenSize]) radius = Math.round(s.cell * TOKEN_R[c.e.tokenSize]); if (!b.assetId && c.e.tokenAssetId && db.get("SELECT 1 AS x FROM assets WHERE id = ? AND purpose = 'token'", c.e.tokenAssetId)) b.assetId = c.e.tokenAssetId; }
    const id = newId('tok');
    db.run('INSERT INTO table_tokens (id, scene_id, game_id, name, x, y, r, color, npc, hidden, hp, max, character_id, owner_id, asset_id, grp, init, ib, status, entry, light, vis) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, s.id, g.id, name, b.x, b.y, radius || 20, b.color || (npc ? '#b5564a' : '#c9a24b'), npc ? 1 : 0, hidden ? 1 : 0, b.hp ?? null, b.max ?? null, characterId, ownerId, b.assetId || null, b.group || null, b.init ?? null, b.ib || 0, jstr(b.status || []), entry ? jstr(entry) : null, lightCols(b, null).light, lightCols(b, null).vis);
    const t = db.get('SELECT * FROM table_tokens WHERE id = ?', id);
    tokenPush(g, t);
    return { token: tokenOut(t, 'gm') };
  }));
  r.patch('/api/games/:id/table/tokens/:tid', { auth: 'user', pre: P.write, schema: v.obj(tokenFields, { partial: true }) }, (ctx) => db.tx(() => {
    const { g, role } = T(ctx); const t = tokenOr404(g, ctx.params.tid); const b = ctx.body;
    const s = db.get('SELECT * FROM table_scenes WHERE id = ?', t.scene_id);
    if (role !== 'gm') {
      if (t.owner_id !== ctx.user.id) throw E.forbidden('That is not your token.', 'forbidden');
      if (Object.keys(b).some((k) => !PLAYER_TOKEN_KEYS.includes(k))) throw E.forbidden('Players can only move their own token.', 'forbidden');
      needLive(g);
    }
    if ((b.x !== undefined || b.y !== undefined) && !inBounds(s, b.x ?? t.x, b.y ?? t.y)) throw E.badRequest('That position is off the map.', [{ field: 'x', message: 'is outside the scene' }]);
    const next = { ...t };
    for (const [k, col] of Object.entries({ name: 'name', x: 'x', y: 'y', r: 'r', color: 'color', npc: 'npc', hidden: 'hidden', hp: 'hp', max: 'max', init: 'init', ib: 'ib', group: 'grp' })) if (b[k] !== undefined) next[col] = typeof b[k] === 'boolean' ? (b[k] ? 1 : 0) : b[k];
    if (b.status !== undefined) next.status = jstr(b.status);
    if (t.character_id && (b.npc === true)) throw E.badRequest('A character token cannot be an NPC.', [{ field: 'npc', message: 'is not allowed here' }]);
    const lc2 = lightCols(b, t);
    db.run('UPDATE table_tokens SET name = ?, x = ?, y = ?, r = ?, color = ?, npc = ?, hidden = ?, hp = ?, max = ?, init = ?, ib = ?, grp = ?, status = ?, light = ?, vis = ? WHERE id = ?', next.name, next.x, next.y, next.r, next.color, next.npc, next.hidden, next.hp, next.max, next.init, next.ib, next.grp, next.status, lc2.light, lc2.vis, t.id);
    const now = db.get('SELECT * FROM table_tokens WHERE id = ?', t.id);
    tokenPush(g, now, { prev: t });
    if ((b.x !== undefined || b.y !== undefined) && S.propsStep) S.propsStep(g, now);   // a move that ends on a live hazard sets it off
    if ((b.x !== undefined || b.y !== undefined)) {
      const zone = parseJson(s.zones, []).find((z) => now.x >= z.x && now.x <= z.x + z.w && now.y >= z.y && now.y <= z.y + z.h);
      if (zone && !(t.x >= zone.x && t.x <= zone.x + zone.w && t.y >= zone.y && t.y <= zone.y + zone.h)) hub.publish(g.id, 'zone_prompt', (sub) => (sub.role === 'gm' ? { tokenId: now.id, name: now.name, zone: { id: zone.id, label: zone.label, to: zone.to } } : null));
    }
    return { token: tokenOut(now, role) };
  }));
  // Called when a character's death is confirmed (routes/world.js): its tokens leave every scene of this table and the table is told.
  app.tableDeath = (g, c, cause) => {
    for (const t of db.all('SELECT * FROM table_tokens WHERE game_id = ? AND character_id = ?', g.id, c.id)) { db.run('DELETE FROM table_tokens WHERE id = ?', t.id); tokenPush(g, t, { removed: true }); }
    S.forgetCharacter(g, c.id);   // v0.5.6: props no longer remember what the fallen found or tried
    if (db.get('SELECT 1 AS x FROM table_state WHERE game_id = ?', g.id)) system(g, `${c.name} has fallen.${cause ? ` ${cause}` : ''} They will be remembered.`, { data: { memorial: { characterId: c.id, name: c.name } } });
    hub.publish(g.id, 'character_death', { characterId: c.id, name: c.name });
  };
  r.del('/api/games/:id/table/tokens/:tid', { auth: 'user', pre: P.gm }, (ctx) => {
    const { g } = T(ctx); const t = tokenOr404(g, ctx.params.tid);
    if (!t.npc) throw E.conflict('Character tokens are removed with their character.', 'conflict');
    db.run('DELETE FROM table_tokens WHERE id = ?', t.id);
    tokenPush(g, t, { removed: true });
    return { ok: true };
  });
  r.post('/api/games/:id/table/tokens/:tid/send', { auth: 'user', pre: P.gm, schema: v.obj({ sceneId: v.str({ min: 1, max: 60 }) }) }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const t = tokenOr404(g, ctx.params.tid); const to = sceneOr404(g, ctx.body.sceneId);
    if (!t.npc && !liveIds(ensureState(g)).includes(to.id)) throw E.conflict('Players can only be sent to a live scene.', 'conflict');
    return { token: tokenOut(relocate(g, t, to), 'gm') };
  }));
  // groups: linked tokens share one initiative
  r.post('/api/games/:id/table/scenes/:sid/groups', { auth: 'user', pre: P.gm, schema: v.obj({ name: v.str({ min: 1, max: 40 }), tokenIds: v.arr(v.str({ min: 1, max: 60 }), { min: 2, max: 40 }) }) }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid);
    const groups = parseJson(s.groups, []);
    if (groups.length >= MAX.groups) throw E.conflict(`A scene can keep ${MAX.groups} groups.`, 'limit_reached');
    for (const id of ctx.body.tokenIds) { const t = tokenOr404(g, id); if (t.scene_id !== s.id) throw E.badRequest('Tokens must be in this scene.', [{ field: 'tokenIds', message: `${id} is in another scene` }]); }
    const gid = newId('grp');
    for (const id of ctx.body.tokenIds) db.run('UPDATE table_tokens SET grp = ? WHERE id = ?', gid, id);
    db.run('UPDATE table_scenes SET groups = ? WHERE id = ?', jstr([...groups, { id: gid, name: ctx.body.name }]), s.id);
    scenePush(g, s, 'tokens');
    return { group: { id: gid, name: ctx.body.name, tokenIds: ctx.body.tokenIds } };
  }));
  r.del('/api/games/:id/table/scenes/:sid/groups/:gid', { auth: 'user', pre: P.gm }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid); const groups = parseJson(s.groups, []);
    if (!groups.some((x) => x.id === ctx.params.gid)) throw E.notFound('No such group.');
    db.run('UPDATE table_tokens SET grp = NULL WHERE grp = ?', ctx.params.gid);
    db.run('UPDATE table_scenes SET groups = ? WHERE id = ?', jstr(groups.filter((x) => x.id !== ctx.params.gid)), s.id);
    scenePush(g, s, 'tokens');
    return { ok: true };
  }));
  app.onMemberLeft = (g, user) => dropTokens(g, 'owner_id = ?', user.id);
  app.onCharacterRemoved = (g, m) => dropTokens(g, 'owner_id = ?', m.user_id);
}
