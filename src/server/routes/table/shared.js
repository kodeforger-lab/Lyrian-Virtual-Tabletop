// Game table: snapshot, scenes (fog, marks, zones, saves), live/split, tokens, groups, initiative, chat, server-side dice, abilities,
// resources, loot, and the SSE stream.
//
// Rules that make BUG-007/008/009 impossible by construction:
//  * Authority is the session. The role (gm/player/spectator) comes from game_members for the signed-in user, never from a body field.
//    Bodies are strict: a `total`, `from`, `role` or `userId` key is a 400. Totals only come from server/dice.js.
//  * Privacy is applied in ONE place per kind of data (canSee for messages, tokenVisible for tokens, snapshot for sheets) and that
//    place is used both for REST bodies and for SSE fan-out, so the two can never disagree.
// table/shared.js: what every table module uses. The constants and pure helpers at the top are plain exports; shared(app) builds the
// helpers that need the database, the hub and the clock, once, and hands them to each topic module. Moved verbatim from the old
// single file in v0.3.7; no behaviour changed.
import { normLight, isDark, seen, carriedLight, carriedVision, abilityVision, sheetNames } from '../../../public/js/rules/lighting.js';
import { resolveSheetAbility } from '../../../public/js/rules/homebrew-v2.js';
import { tableRules } from '../games.js';
import { v } from '../../lib/validate.js';
import { E } from '../../lib/http.js';
import { newId, iso, parseJson, jstr } from '../../lib/util.js';
import { getUserPub, member, notify } from '../../common.js';
import { charData } from '../../characters.js';
import { itemMods } from '../../mods.js';

// Map size is per scene (v0.3.2): from a 6 by 6 room to a 160 by 160 battlemap. Older scenes are 32 by 20.
export const DEFAULT_COLS = 32;
export const DEFAULT_ROWS = 20;
export const MIN_DIM = 6;
export const MAX_DIM = 160;
export const MAX_PX = 30000;   // 160 cells of 120 px is 19,200 px, so this never gets in the way
export const dimsOf = (s) => ({ cols: s.cols || DEFAULT_COLS, rows: s.rows || DEFAULT_ROWS });
export const fogLen = (s) => { const d = dimsOf(s); return d.cols * d.rows; };
// Fog is one character per cell, row by row. Resizing keeps what the old and new maps share (the top-left) and fills the new cells.
export function resizeFog(oldFog, oldCols, oldRows, newCols, newRows, fill = '0') {
  let out = '';
  for (let y = 0; y < newRows; y++) {
    const row = y < oldRows ? String(oldFog || '').slice(y * oldCols, y * oldCols + Math.min(oldCols, newCols)) : '';
    out += row.padEnd(newCols, fill).slice(0, newCols);
  }
  return out;
}
export const MAX = { scenes: 30, tokens: 200, marks: 500, zones: 50, saves: 20, groups: 30, streamsPerUser: 8 };
export const SAMPLE_LOOT = ['Torch', 'Rope (50 ft)', 'Healing Potion', 'Rations (3 days)', 'Lantern', 'Bedroll', 'Waterskin', 'Chalk'];
export const sid = (s) => v.str({ min: 1, max: 60, pattern: /^[A-Za-z0-9_\-]+$/ });
void sid;

export function shared(app) {
  const r = app.router;
  const db = app.db;
  const hub = app.hub;
  // ---------- access ----------
  // Non-members (including everyone on a private table) get 404, exactly like a table that does not exist.
  function access(ctx, { write = false, gm = false } = {}) {
    const g = db.get('SELECT * FROM games WHERE id = ?', ctx.params.id);
    const m = g && member(db, g.id, ctx.user.id);
    if (!g || !m) throw E.notFound('That game does not exist.');
    if (gm && m.role !== 'gm') throw E.forbidden('Only the GM can do that.', 'not_gm');
    if (write && m.role === 'spectator') throw E.forbidden('Spectators can only watch.', 'spectator_read_only');
    return { g, m, role: m.role };
  }
  const pre = (o) => (ctx) => { ctx.t = access(ctx, o); };
  const P = { any: pre({}), write: pre({ write: true }), gm: pre({ gm: true }) };
  const T = (ctx) => ctx.t;
  const live = (g) => g.session === 'on';
  // ---------- state ----------
  function ensureState(g) {
    let s = db.get('SELECT * FROM table_state WHERE game_id = ?', g.id);
    if (s) return s;
    db.tx(() => {
      db.run("INSERT OR IGNORE INTO table_state (game_id, live, split, epoch) VALUES (?, '[]', 0, 1)", g.id);
      if (!db.get('SELECT 1 AS x FROM table_scenes WHERE game_id = ?', g.id)) {
        const id = newScene(g.id, { name: 'Scene 1' });
        db.run('UPDATE table_state SET live = ? WHERE game_id = ?', jstr([id]), g.id);
      }
    });
    return db.get('SELECT * FROM table_state WHERE game_id = ?', g.id);
  }
  const liveIds = (s) => parseJson(s.live, []);
  function newScene(gameId, o = {}) {
    const id = newId('scn'); const cols = o.cols || DEFAULT_COLS; const rows = o.rows || DEFAULT_ROWS;
    const pos = db.get('SELECT COALESCE(MAX(pos), 0) + 1 AS n FROM table_scenes WHERE game_id = ?', gameId).n;
    db.run('INSERT INTO table_scenes (id, game_id, name, theme, overlay, ft, cell, spawn, bg_asset, fog, marks, zones, saves, groups, pos, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, gameId, o.name, o.theme || 'forest', o.overlay || 'none', o.ft || 5, o.cell || 40, o.spawn ? jstr(o.spawn) : null, o.bg || null, '0'.repeat(cols * rows), '[]', '[]', '[]', '[]', pos, app.clock.now());
    db.run('UPDATE table_scenes SET cols = ?, rows = ? WHERE id = ?', cols, rows, id);
    return id;
  }
  // Moves a token into another scene at its spawn point (fanned out a little so tokens do not stack), telling each recipient what they may see.
  function relocate(g, t, to) {
    const n = db.get('SELECT COUNT(*) AS n FROM table_tokens WHERE scene_id = ?', to.id).n;
    const { cols: COLS, rows: ROWS } = dimsOf(to);
    const sp = parseJson(to.spawn, null) || { x: to.cell * COLS / 2, y: to.cell * ROWS / 2 };
    const old = { ...t };
    db.run('UPDATE table_tokens SET scene_id = ?, x = ?, y = ?, grp = NULL WHERE id = ?', to.id, Math.min(sp.x + (n % 6) * 14, to.cell * COLS), Math.min(sp.y + Math.floor(n / 6) * 14, to.cell * ROWS), t.id);
    tokenPush(g, old, { removed: true });
    const now = db.get('SELECT * FROM table_tokens WHERE id = ?', t.id);
    tokenPush(g, now);
    return now;
  }
  const sceneOr404 = (g, id) => { const s = db.get('SELECT * FROM table_scenes WHERE id = ? AND game_id = ?', id, g.id); if (!s) throw E.notFound('No such scene.'); return s; };
  // ---------- visibility (the single source of truth for what a recipient may see) ----------
  const fogged = (scene, t) => {
    const { cols: COLS, rows: ROWS } = dimsOf(scene);
    const cx = Math.min(COLS - 1, Math.max(0, Math.floor(t.x / scene.cell))); const cy = Math.min(ROWS - 1, Math.max(0, Math.floor(t.y / scene.cell)));
    return scene.fog[cy * COLS + cx] === '1';
  };
  // ---------- dynamic lighting (v0.5.3, rules/lighting.js) ----------
  // A token's light: what the GM set on it by hand, else the furthest-reaching light source its character has equipped.
  const sheetOf = (t) => (t.character_id ? parseJson((db.get('SELECT data FROM characters WHERE id = ?', t.character_id) || {}).data, {}) : {});
  const invOf = (t) => sheetOf(t).inv || [];
  const lightOf = (t, inv) => { const o = parseJson(t.light, null); if (o && o.ft !== null && o.ft !== undefined) return { ft: o.on === false ? 0 : o.ft, set: o.ft, on: o.on !== false, from: 'GM' }; const c = carriedLight(inv || invOf(t)); return { ft: o && o.on === false ? 0 : c.ft, set: null, on: !(o && o.on === false), from: c.name }; };
  const visOf = (t, inv, sheet) => { const o = parseJson(t.vis, null) || {}; const sh = sheet || sheetOf(t); const c = abilityVision(sheetNames(sh), carriedVision(inv || sh.inv || [])); return { dark: Math.max(o.dark || 0, c.dark), night: Math.max(o.night || 0, c.night), set: { dark: o.dark || 0, night: o.night || 0 } }; };
  const feet = (scene, px) => (px / scene.cell) * (scene.ft || 5);
  /** Feet from a token's middle to the nearest edge of a prop (0 when it stands on it). The one measure for reach and for searching. */
  const edgeFt = (scene, t, p) => Math.hypot(Math.max(0, feet(scene, Math.abs(t.x - p.x)) - p.w / 2), Math.max(0, feet(scene, Math.abs(t.y - p.y)) - p.h / 2));
  // ---------- clean-up (v0.5.6): nothing is left pointing at a thing that has gone. Call these inside the caller's transaction. ----------
  /** Scenes have gone: load zones and props elsewhere in the game that led to them lead nowhere now. */
  function dropSceneRefs(g, gone) {
    if (!gone.length) return;
    for (const sc of db.all('SELECT id, zones FROM table_scenes WHERE game_id = ?', g.id)) { const z = parseJson(sc.zones, []); const keep = z.filter((x) => !gone.includes(x.to)); if (keep.length !== z.length) db.run('UPDATE table_scenes SET zones = ? WHERE id = ?', jstr(keep), sc.id); }
    for (const p of db.all('SELECT id, data FROM table_props WHERE game_id = ?', g.id)) { const d = parseJson(p.data, {}); if (d.toScene && gone.includes(d.toScene)) db.run('UPDATE table_props SET data = ? WHERE id = ?', jstr({ ...d, toScene: '', unplaced: false }), p.id); }
  }
  /** Props have gone: links from other props in that scene to them are removed. */
  function dropPropRefs(sceneId, gone) {
    for (const p of db.all('SELECT id, data FROM table_props WHERE scene_id = ?', sceneId)) { const d = parseJson(p.data, {}); const keep = (d.links || []).filter((l) => !gone.includes(l.to)); if (keep.length !== (d.links || []).length) db.run('UPDATE table_props SET data = ? WHERE id = ?', jstr({ ...d, links: keep }), p.id); }
  }
  /** A character has left the table for good (died, was deleted, changed seat): props forget that they found or tried anything. */
  function forgetCharacter(g, cid) {
    for (const p of db.all('SELECT id, data FROM table_props WHERE game_id = ?', g.id)) { const d = parseJson(p.data, {}); const has = (a) => (a || []).includes(cid);
      if (!has(d.foundBy) && !has(d.find && d.find.tried) && !has(d.lock && d.lock.tried)) continue; const cut = (a) => (a || []).filter((x) => x !== cid);
      db.run('UPDATE table_props SET data = ? WHERE id = ?', jstr({ ...d, foundBy: cut(d.foundBy), ...(d.find ? { find: { ...d.find, tried: cut(d.find.tried) } } : {}), ...(d.lock ? { lock: { ...d.lock, tried: cut(d.lock.tried) } } : {}) }), p.id); }
  }
  // Everything needed to decide what one viewer sees in a dark scene: the lights burning, and where each character stands.
  function lightCtx(scene) {
    const light = normLight(parseJson(scene.light, null)); if (!light.on) return null;
    // cover and smoke: props marked "blocks sight" (hidden ones do not count), in feet
    const props = db.all('SELECT * FROM table_props WHERE scene_id = ? AND hidden = 0', scene.id); const blockers = [];
    for (const p of props) if (parseJson(p.data, {}).blocksSight) blockers.push({ id: p.id, x: feet(scene, p.x), y: feet(scene, p.y), w: p.w, h: p.h, rot: p.rot || 0 });
    if (!isDark(light) && !blockers.length) return null;
    const toks = db.all('SELECT * FROM table_tokens WHERE scene_id = ?', scene.id); const sources = []; const viewers = new Map();
    for (const t of toks) {
      const sheet = sheetOf(t); const inv = sheet.inv || []; const l = lightOf(t, inv);
      if (l.ft > 0 && !t.hidden) sources.push({ x: feet(scene, t.x), y: feet(scene, t.y), ft: l.ft });   // a hidden token's light would give it away: it is not counted
      if (t.character_id) { const v = visOf(t, inv, sheet); viewers.set(t.character_id, { x: feet(scene, t.x), y: feet(scene, t.y), dark: v.dark, night: v.night }); }
    }
    for (const p of props) { const ft = Number(parseJson(p.data, {}).light) || 0; if (ft > 0) sources.push({ x: feet(scene, p.x), y: feet(scene, p.y), ft }); }
    return { light, sources, viewers, blockers };
  }
  /** Is this spot in darkness the viewer cannot see into? `ctx` is lightCtx(scene) (null: the scene is not dark). */
  const unseen = (scene, at, characterId, ctx) => !!ctx && !seen(ctx.light, ctx.sources, characterId ? ctx.viewers.get(characterId) || null : null, { x: feet(scene, at.x), y: feet(scene, at.y) }, ctx.blockers, at.id);
  // Players and spectators never receive hidden tokens, nor NPC tokens standing in fog or in darkness they cannot see into.
  // `lc` is lightCtx(scene) when the caller already has it (undefined: worked out here).
  const tokenVisible = (t, scene, role, characterId = null, lc) => role === 'gm' || (!t.hidden && !(t.npc && (fogged(scene, t) || unseen(scene, t, characterId, lc === undefined ? lightCtx(scene) : lc))));
  const npcHp = (t) => {
    if (t.hp == null || !t.max) return {};
    const g = db.get('SELECT settings FROM games WHERE id = ?', t.game_id), rule = g ? tableRules(g).monsterHp : 'hidden';
    if (rule === 'numbers') return { hp: t.hp, max: t.max };
    if (rule === 'bar') return { hpPct: Math.max(0, Math.min(100, Math.round((t.hp / t.max) * 10) * 10)) };
    return {};
  };
  const tokenOut = (t, role, viewerChar = null) => ({
    id: t.id, sceneId: t.scene_id, name: t.name, x: t.x, y: t.y, r: t.r, color: t.color, npc: !!t.npc, hidden: role === 'gm' ? !!t.hidden : false,
    characterId: t.character_id, ownerId: t.owner_id, assetUrl: t.asset_id ? `/api/assets/${t.asset_id}` : null, group: t.grp, init: t.init, ib: t.ib, status: parseJson(t.status, []),
    // NPC hit points are the GM's information, unless the GM's Table rules show players a bar (a rounded share, never the numbers) or the numbers.
    ...(!t.npc || role === 'gm' ? { hp: t.hp, max: t.max } : npcHp(t)),
    // v0.5.0: a token placed from a compendium or homebrew entry keeps a copy of its actions and pools. That copy is the GM's alone.
    ...(role === 'gm' && t.entry ? { entry: entryOut(parseJson(t.entry, null)) } : {}),
    // v0.5.3: the light a token carries is there for all to see; its darkvision and nightvision go to the GM and to its own player.
    ...lightFields(t, role, viewerChar),
  });
  const lightFields = (t, role, viewerChar) => { const inv = invOf(t); const l = lightOf(t, inv); const out = l.ft > 0 || role === 'gm' ? { light: role === 'gm' ? l : { ft: l.ft } } : {}; if (role === 'gm' || (t.character_id && t.character_id === viewerChar)) out.vis = visOf(t, inv); return out; };
  const entryOut = (e) => (e ? { ref: e.ref, kind: e.kind, name: e.name, pool: e.pool || {}, actions: (e.actions || []).map((a) => { const x = resolveSheetAbility(a, e.main || {}); return { id: x.id, name: x.name, costs: x.costs, choice: !!x.choice, range: x.range, keywords: x.keywords, effect: x.effect, damageType: x.damageType, dice: x.dice || '', dmg: x.dmg || '', dmg2: x.dmg2 || '', times: x.times || 1, say: x.say || '' }; }) } : null);
  // 'video' (MP4, played muted on a loop), 'gif' (animated or not) or 'image', so the table knows how to draw the background layer.
  const bgTypeOf = (id) => { if (!id) return null; const a = db.get('SELECT content_type FROM assets WHERE id = ?', id); return !a ? null : a.content_type === 'video/mp4' ? 'video' : a.content_type === 'image/gif' ? 'gif' : 'image'; };
  // Filled in by table/props.js when it mounts: the Props layer of a scene, as one viewer may see it.
  const hooks = { propsOf: () => [] };
  const charOfUser = (gameId, userId) => (userId ? (db.get('SELECT character_id FROM game_members WHERE game_id = ? AND user_id = ?', gameId, userId) || {}).character_id || null : null);
  const sceneOut = (s, role, userId = null) => {
    const lc = lightCtx(s), cid = charOfUser(s.game_id, userId);
    const base = {
      light: normLight(parseJson(s.light, null)),
      id: s.id, name: s.name, theme: s.theme, overlay: s.overlay, ft: s.ft, cell: s.cell, ...dimsOf(s), spawn: parseJson(s.spawn, null),
      bgUrl: s.bg_asset ? `/api/assets/${s.bg_asset}` : null, bgType: bgTypeOf(s.bg_asset), fog: s.fog, marks: parseJson(s.marks, []),
      initiative: { on: !!s.init_on, round: s.init_round, turn: s.init_turn },
      tokens: db.all('SELECT * FROM table_tokens WHERE scene_id = ? ORDER BY rowid', s.id).filter((t) => tokenVisible(t, s, role, cid, lc)).map((t) => tokenOut(t, role, cid)),
      props: hooks.propsOf(s, role, charOfUser(s.game_id, userId)),
    };
    if (role === 'gm') { base.zones = parseJson(s.zones, []); base.saves = parseJson(s.saves, []).map((x) => ({ id: x.id, name: x.name, at: x.at })); base.groups = parseJson(s.groups, []); }
    return base;
  };
  const sceneOfUser = (g, userId) => {
    const t = db.get('SELECT scene_id FROM table_tokens WHERE game_id = ? AND owner_id = ? ORDER BY rowid LIMIT 1', g.id, userId);
    return t ? t.scene_id : null;
  };
  // Message visibility. viewer = { userId, role }.
  function canSee(msg, viewer, st, g) {
    if (msg.kind === 'whisper' || msg.kind === 'ping') return viewer.userId === msg.from_id || viewer.userId === msg.to_id; // the GM does not see player-to-player whispers
    if (msg.hidden) return viewer.role === 'gm';
    if (viewer.role === 'gm') return true;
    if (msg.scene_id && st.split && msg.epoch === st.epoch) {
      if (viewer.role !== 'player') return false;
      const mine = sceneOfUser(g, viewer.userId) || liveIds(st)[0];
      return mine === msg.scene_id;
    }
    return true;
  }
  const msgOut = (m) => ({
    id: m.id, seq: m.seq, kind: m.kind, hidden: !!m.hidden, text: m.text, epoch: m.epoch, scene: m.scene_id, at: iso(m.at),
    from: m.from_id ? { id: m.from_id, name: m.from_name, gm: !!parseJson(m.data, {}).fromGm } : { id: null, name: m.from_name, gm: false },
    to: m.to_id ? getUserPub(db, m.to_id) : null,
    ...Object.fromEntries(Object.entries(parseJson(m.data, {})).filter(([k]) => k !== 'fromGm')),
  });
  const getMsg = (id) => db.get('SELECT * FROM chat_messages WHERE id = ?', id);
  function addMessage(g, o) {
    const st = ensureState(g);
    const id = newId('msg');
    const scene = o.sceneId || null;
    db.run('INSERT INTO chat_messages (id, game_id, epoch, scene_id, kind, from_id, from_name, to_id, hidden, text, data, at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      id, g.id, st.epoch, st.split ? scene : null, o.kind, o.from ? o.from.id : null, o.from ? o.from.displayName : (o.fromName || 'Table'), o.to || null, o.hidden ? 1 : 0, o.text || '', jstr({ ...(o.data || {}), fromGm: !!(o.from && o.from.id === g.gm_id) }), app.clock.now());
    const row = getMsg(id);
    broadcastMessage(g, row, st);
    return row;
  }
  function broadcastMessage(g, row, st = ensureState(g)) {
    hub.publish(g.id, 'message', (sub) => (canSee(row, sub, st, g) ? msgOut(row) : null));
  }
  const system = (g, text, extra = {}) => addMessage(g, { kind: 'system', fromName: 'Table', text, ...extra });
  // ---------- characters at this table ----------
  const seated = (g, cid) => db.get("SELECT m.user_id FROM game_members m WHERE m.game_id = ? AND m.character_id = ? AND m.role = 'player'", g.id, cid);
  function charAt(g, m, cid, { ownerOrGm = true } = {}) {
    const s = seated(g, cid);
    if (!s) throw E.notFound('That character is not at this table.');
    if (ownerOrGm && m.role !== 'gm' && s.user_id !== m.user_id) throw E.forbidden('That is not your character.', 'forbidden');
    const row = db.get('SELECT * FROM characters WHERE id = ?', cid);
    return { row, data: parseJson(row.data, {}), ownerId: s.user_id };
  }
  function saveChar(g, row, data, ownerId, patch) {
    db.run('UPDATE characters SET data = ?, updated_at = ? WHERE id = ?', charData({ ...data, name: row.name }), app.clock.now(), row.id);
    hub.publish(g.id, 'character', (sub) => (sub.role === 'gm' || sub.userId === ownerId ? { characterId: row.id, ...patch } : (patch.public ? { characterId: row.id, ...patch.public } : null)));
    // v0.5.3: what a character has equipped may be their light. In a dark scene everyone is sent the scene as they now see it.
    if (patch && patch.inv) for (const t of db.all('SELECT DISTINCT scene_id FROM table_tokens WHERE game_id = ? AND character_id = ?', g.id, row.id)) { const sc = db.get('SELECT * FROM table_scenes WHERE id = ?', t.scene_id); if (sc && lightCtx(sc)) scenePush(g, sc, 'light'); }
  }
  const scenePush = (g, s, kind = 'meta') => hub.publish(g.id, 'scene', (sub) => ({ kind, sceneId: s.id, scene: sceneOut(db.get('SELECT * FROM table_scenes WHERE id = ?', s.id), sub.role, sub.userId) }));
  // A token event goes to each recipient in the form THEY may see. The GM gets everything. Everyone else gets the token only if they may
  // see it now, and a removal only if they could see it before (so a hidden token's id and existence are never sent to a player).
  function tokenPush(g, cur, { prev = null, removed = false } = {}) {
    const scene = db.get('SELECT * FROM table_scenes WHERE id = ?', cur.scene_id); const lc = scene ? lightCtx(scene) : null;
    // In a dark scene a move or a light changes what everyone sees, not just this token: each person is sent the scene as they now see it.
    if (lc) { scenePush(g, scene, 'light'); return; }
    hub.publish(g.id, 'token', (sub) => {
      if (sub.role === 'gm') return removed ? { sceneId: cur.scene_id, removed: cur.id } : { sceneId: cur.scene_id, token: tokenOut(cur, 'gm') };
      const cid = charOfUser(g.id, sub.userId);
      const visibleNow = !removed && tokenVisible(cur, scene, sub.role, cid, lc);
      if (visibleNow) return { sceneId: cur.scene_id, token: tokenOut(cur, sub.role, cid) };
      const visibleBefore = removed ? tokenVisible(cur, scene, sub.role, cid, lc) : (prev ? tokenVisible(prev, scene, sub.role, cid, lc) : false);
      return visibleBefore ? { sceneId: cur.scene_id, removed: cur.id } : null;
    });
  }
  const announce = (g, row, text) => system(g, text, { fromName: row.name });
  const addItem = (data, item) => {
    const inv = [...(data.inv || [])];
    const mods = itemMods(item), plain = !item.as && !mods.length;
    const ex = plain ? inv.find((i) => i.name === item.name && i.burden === item.burden && !i.as && !itemMods(i).length) : null;   // only plain items stack
    const kept = { ...(item.as ? { as: item.as } : {}), ...(mods.length ? { mods } : {}) };   // what the item counts as and its mods travel with it; Equipped never does
    if (ex) ex.qty += 1; else inv.push({ name: item.name, qty: 1, burden: item.burden, ...kept });
    return { ...data, inv };
  };
  void notify;
  return {
    r, db, hub, hooks, lightCtx, unseen, charOfUser, feet, edgeFt, dropSceneRefs, dropPropRefs, forgetCharacter, access, pre, P, T, live, ensureState, liveIds, newScene, relocate, sceneOr404, fogged, tokenVisible, tokenOut, sceneOut, sceneOfUser,
    canSee, msgOut, getMsg, addMessage, broadcastMessage, system, seated, charAt, saveChar, scenePush, tokenPush, announce, addItem,
  };
}
