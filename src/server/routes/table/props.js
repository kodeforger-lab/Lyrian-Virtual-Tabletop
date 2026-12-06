// table/props.js (v0.5.0, homebrew package HB-08 and HB-16): the Props layer. A prop is a thing on the map, never a token: no bars, no
// initiative, no sheet. Each placed prop is its own copy with its own contents; editing a copy never changes the entry or another copy.
// Players never receive a hidden prop, a GM note, a container's contents before it is opened, or another player's undecided loot.
import { normLight } from '../../../public/js/rules/lighting.js';
import { v } from '../../lib/validate.js';
import { E } from '../../lib/http.js';
import { newId, parseJson, jstr } from '../../lib/util.js';
import { MAX_PX, dimsOf } from './shared.js';
import { openContainer, decideLoot, lootFor, isEdited, compileAbility, resolveSheetAbility, REACH } from '../../../public/js/rules/homebrew-v2.js';
import { PROP_KINDS, PROP_REACH, SOURCES, sourceOfEntry } from '../../../public/js/rules/homebrew.js';
import { ITEMS } from '../../data/builder-data.js';
import { SKILL_NAMES } from '../../../public/js/rules/skills.js';

const LINK_DOES = ['reveal', 'hide', 'unlock', 'lock', 'trigger'];

const MAX_PROPS = 150;
export function mount(app, S) {
  const { r, db, hub, P, T, sceneOr404, fogged, addMessage, msgOut, system, saveChar, addItem } = S;
  const propOr404 = (g, id) => { const p = db.get('SELECT * FROM table_props WHERE id = ? AND game_id = ?', id, g.id); if (!p) throw E.notFound('No such prop.'); return p; };
  const dataOf = (p) => ({ contents: [], loot: [], log: [], stock: [], state: 'closed', ...parseJson(p.data, {}) });
  const copyOf = (p) => { const d = dataOf(p); return { id: p.id, hidden: !!p.hidden, locked: !!d.locked, state: d.state, contents: d.contents, loot: d.loot, log: d.log }; };
  // v0.5.3: a prop in darkness the viewer cannot see into is not sent either. `cid` is the viewer's character (null: none).
  // v0.5.4: a hidden prop one character found by a check is shown to that character only, until the GM reveals it.
  const foundBy = (p, cid) => !!cid && (parseJson(p.data, {}).foundBy || []).includes(cid);
  const visible = (p, scene, role, cid = null, lc) => role === 'gm' || ((!p.hidden || foundBy(p, cid)) && !fogged(scene, p) && !S.unseen(scene, p, cid, lc === undefined ? S.lightCtx(scene) : lc));
  const charOfUser = (g, userId) => S.charOfUser(g.id, userId);   // the one in table/shared.js
  /** What one viewer may know of a placed prop. */
  function propOut(p, role, characterId = null) {
    const d = dataOf(p); const pub = { id: p.id, sceneId: p.scene_id, name: p.name, x: p.x, y: p.y, w: p.w, h: p.h, rot: p.rot, kind: p.kind, assetUrl: p.asset_id ? `/api/assets/${p.asset_id}` : null,
      blocksMove: !!d.blocksMove, light: d.light || 0, reach: d.reach || '5ft', state: d.state, spent: !!d.spent,
      ...(p.hidden && role !== 'gm' ? { found: true } : {}), ...(d.locked && d.lock ? { lockSkill: d.lock.skill } : {}),
      loot: lootFor(copyOf(p), { role, characterId }).map((l) => ({ key: l.key, name: l.item.name, qty: l.item.qty || 1, status: l.status, mine: l.openedBy === characterId, takenBy: l.takenName || null })) };
    if (role !== 'gm') return pub;
    return { ...pub, hidden: !!p.hidden, locked: !!d.locked, blocksSight: !!d.blocksSight, ref: d.ref || null, playerText: d.playerText || '', gmNote: d.gmNote || '', contents: d.contents, stock: d.stock, clim: d.clim || 0,
      edited: isEdited({ contents: d.contents }, { contents: d.stock }), trigger: d.trigger || null, pickup: d.pickup || null, log: d.log,
      group: d.group || '', links: d.links || [], toScene: d.toScene || '', unplaced: !!d.unplaced, find: d.find ? { skill: d.find.skill, dc: d.find.dc, within: d.find.within } : null, lock: d.lock ? { skill: d.lock.skill, dc: d.lock.dc } : null,
      foundBy: (d.foundBy || []).map((id) => ({ id, name: (db.get('SELECT name FROM characters WHERE id = ?', id) || {}).name || 'Someone' })) };
  }
  function propPush(g, cur, { prev = null, removed = false } = {}) {
    const scene = db.get('SELECT * FROM table_scenes WHERE id = ?', cur.scene_id);
    hub.publish(g.id, 'prop', (sub) => {
      if (sub.role === 'gm') return removed ? { sceneId: cur.scene_id, removed: cur.id } : { sceneId: cur.scene_id, prop: propOut(cur, 'gm') };
      const cid = charOfUser(g, sub.userId);
      if (!removed && visible(cur, scene, sub.role, cid)) return { sceneId: cur.scene_id, prop: propOut(cur, sub.role, cid) };
      const before = removed ? visible(cur, scene, sub.role, cid) : (prev ? visible(prev, scene, sub.role, cid) : false);
      return before ? { sceneId: cur.scene_id, removed: cur.id } : null;
    });
  }
  // The scene snapshot (table/shared.js sceneOut) and the token routes reach the layer through these.
  S.propsOf = S.hooks.propsOf = (scene, role, characterId = null) => { const lc = S.lightCtx(scene); return db.all('SELECT * FROM table_props WHERE scene_id = ? ORDER BY rowid', scene.id).filter((p) => visible(p, scene, role, characterId, lc)).map((p) => propOut(p, role, characterId)); };
  const save = (g, p, d, cols = {}) => {
    const prev = { ...p }; const next = { ...p, ...cols, data: jstr(d) };
    db.run('UPDATE table_props SET name = ?, x = ?, y = ?, w = ?, h = ?, rot = ?, hidden = ?, data = ? WHERE id = ?', next.name, next.x, next.y, next.w, next.h, next.rot, next.hidden ? 1 : 0, next.data, p.id);
    const now = db.get('SELECT * FROM table_props WHERE id = ?', p.id); propPush(g, now, { prev }); return now;
  };
  const inBounds = (s, x, y) => { const d = dimsOf(s); return x >= 0 && y >= 0 && x <= s.cell * d.cols && y <= s.cell * d.rows; };
  const itemShape = v.obj({ source: v.oneOf(SOURCES), name: v.str({ min: 1, max: 80 }), qty: v.int({ min: 1, max: 999 }), itemId: v.opt(v.str({ max: 80 })) });

  r.get('/api/games/:id/table/scenes/:sid/props', { auth: 'user', pre: P.any }, (ctx) => { const { g, m, role } = T(ctx); const s = sceneOr404(g, ctx.params.sid); return { props: S.propsOf(s, role, m.character_id) }; });

  // Place a copy. From an entry (a Prop, or Equipment its maker allows on the map) the server copies the settings; the browser sends the id and the spot.
  r.post('/api/games/:id/table/scenes/:sid/props', { auth: 'user', pre: P.gm, schema: v.obj({ x: v.num({ min: 0, max: MAX_PX }), y: v.num({ min: 0, max: MAX_PX }), entryId: v.opt(v.str({ min: 1, max: 80 })), name: v.opt(v.str({ min: 1, max: 60 })),
    kind: v.opt(v.oneOf(PROP_KINDS)), widthFt: v.opt(v.num({ min: 1, max: 200 })), depthFt: v.opt(v.num({ min: 1, max: 200 })), hidden: v.opt(v.bool()) }) }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid); const b = ctx.body;
    if (!inBounds(s, b.x, b.y)) throw E.badRequest('That position is off the map.', [{ field: 'x', message: 'is outside the scene' }]);
    if (db.get('SELECT COUNT(*) AS n FROM table_props WHERE scene_id = ?', s.id).n >= MAX_PROPS) throw E.conflict(`A scene can hold ${MAX_PROPS} props.`, 'limit_reached');
    let name = b.name; let kind = b.kind || 'scenery'; let w = b.widthFt || 5; let h = b.depthFt || 5; let hidden = !!b.hidden; let asset = null; let d = { reach: '5ft' };
    if (b.entryId) {
      const e = S.tableEntry(g, b.entryId);
      if (!e || !(e.kind === 'Prop' || (e.kind === 'Equipment' && e.scatter))) throw E.badRequest('That entry cannot be placed on the Props layer at this table.', [{ field: 'entryId', message: 'not a prop, or equipment its maker allows on the map, that this table can use' }]);
      name = name || e.name;
      if (e.kind === 'Prop') {
        kind = e.propKind || 'scenery'; w = b.widthFt || e.widthFt || 5; h = b.depthFt || e.depthFt || 5; hidden = b.hidden ?? !!e.startsHidden;
        const stock = (e.contents || []).map((i) => ({ source: i.source, name: i.name, qty: i.qty, ...(i.itemId ? { itemId: i.itemId } : {}) }));
        d = { ref: e.id, propType: e.propType || '', blocksMove: !!e.blocksMove, blocksSight: !!e.blocksSight, locked: !!e.locked, reach: PROP_REACH.includes(e.reach) ? e.reach : '5ft', light: e.light || 0, playerText: e.playerText || '',
          gmNote: e.gmNote || '', stock, contents: JSON.parse(JSON.stringify(stock)), clim: e.clim || 0, trigger: kind === 'hazard' && e.trigger ? { on: e.trigger.on, after: e.trigger.after, spot: e.trigger.spot ?? null, action: e.trigger.action ? compileAbility(e.trigger.action, { idPrefix: 'trap' }) : null } : null };
      } else {
        kind = 'item'; w = h = b.widthFt || e.mapSizeFt || 2.5; hidden = b.hidden ?? !!e.mapHidden;
        d = { ref: e.id, reach: '5ft', pickup: e.pickup === 'gm' ? 'gm' : 'fastest', playerText: e.summary || '', stock: [{ source: sourceOfEntry(e), name: e.name, qty: 1, itemId: e.id }], contents: [{ source: sourceOfEntry(e), name: e.name, qty: 1, itemId: e.id }], burden: Number(e.burden) || 0 };
      }
      if (e.imageAssetId && db.get('SELECT 1 AS x FROM assets WHERE id = ?', e.imageAssetId)) asset = e.imageAssetId;
    }
    if (!name) throw E.badRequest('Give the prop a name.', [{ field: 'name', message: 'is required' }]);
    const id = newId('prop');
    db.run('INSERT INTO table_props (id, scene_id, game_id, name, x, y, w, h, rot, kind, hidden, asset_id, data, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)', id, s.id, g.id, name.slice(0, 60), b.x, b.y, w, h, 0, kind, hidden ? 1 : 0, asset, jstr(d), app.clock.now());
    const p = db.get('SELECT * FROM table_props WHERE id = ?', id); propPush(g, p);
    return { prop: propOut(p, 'gm') };
  }));

  // The GM edit card: move, rotate, resize, hide, lock, rename, change this copy's contents, or put the starting stock back.
  r.patch('/api/games/:id/table/props/:pid', { auth: 'user', pre: P.gm, schema: v.obj({ x: v.num({ min: 0, max: MAX_PX }), y: v.num({ min: 0, max: MAX_PX }), rot: v.int({ min: 0, max: 359 }), widthFt: v.num({ min: 1, max: 200 }), depthFt: v.num({ min: 1, max: 200 }),
    hidden: v.bool(), locked: v.bool(), blocksSight: v.bool(),
    // v0.5.4 linking: a group that moves, hides and shows together; what using it does to other props; the scene it leads to; the checks that find or unlock it
    group: v.str({ max: 40 }), alone: v.bool(), links: v.arr(v.obj({ to: v.str({ min: 1, max: 60 }), do: v.oneOf(LINK_DOES) }), { max: 8 }), toScene: v.str({ max: 60 }),
    find: v.nul(v.obj({ skill: v.oneOf(SKILL_NAMES), dc: v.int({ min: 1, max: 60 }), within: v.int({ min: 5, max: 300 }) })), lock: v.nul(v.obj({ skill: v.oneOf(SKILL_NAMES), dc: v.int({ min: 1, max: 60 }) })), retry: v.bool(), name: v.str({ min: 1, max: 60 }), contents: v.arr(itemShape, { max: 30 }), playerText: v.str({ max: 1000, trim: false }), gmNote: v.str({ max: 1000, trim: false }), reach: v.oneOf(PROP_REACH), rearm: v.bool() }, { partial: true }) }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const p = propOr404(g, ctx.params.pid); const b = ctx.body; const s = sceneOr404(g, p.scene_id); const d = dataOf(p);
    if ((b.x !== undefined || b.y !== undefined) && !inBounds(s, b.x ?? p.x, b.y ?? p.y)) throw E.badRequest('That position is off the map.', [{ field: 'x', message: 'is outside the scene' }]);
    const blocked = !!d.blocksSight;
    if (b.group !== undefined) d.group = b.group.trim();
    if (b.x !== undefined || b.y !== undefined) delete d.unplaced;   // v0.5.5: a link made on the expedition map has now been put on the map
    if (b.links !== undefined) { for (const l of b.links) { const o = db.get('SELECT id FROM table_props WHERE id = ? AND scene_id = ?', l.to, p.scene_id); if (!o || l.to === p.id) throw E.badRequest('A prop can only be linked to another prop in the same scene.', [{ field: 'links', message: 'no such prop in this scene' }]); } d.links = b.links; }
    if (b.toScene !== undefined) { if (b.toScene) { const to = sceneOr404(g, b.toScene); if (to.id === p.scene_id) throw E.badRequest('It already is in that scene.', [{ field: 'toScene', message: 'is this scene' }]); } d.toScene = b.toScene; }
    if (b.find !== undefined) { d.find = b.find ? { ...b.find, tried: (d.find && d.find.tried) || [] } : null; if (!b.find) d.foundBy = []; }
    if (b.lock !== undefined) d.lock = b.lock ? { ...b.lock, tried: (d.lock && d.lock.tried) || [] } : null;
    if (b.retry) { if (d.find) d.find.tried = []; if (d.lock) d.lock.tried = []; }
    if (b.hidden === false) d.foundBy = [];   // shown to everyone: nobody is "the finder" any more
    for (const k of ['locked', 'blocksSight', 'contents', 'playerText', 'gmNote', 'reach']) if (b[k] !== undefined) d[k] = b[k];
    if (b.rearm) { d.spent = false; }
    const now = save(g, p, d, { ...(b.x !== undefined ? { x: b.x } : {}), ...(b.y !== undefined ? { y: b.y } : {}), ...(b.rot !== undefined ? { rot: b.rot } : {}), ...(b.widthFt !== undefined ? { w: b.widthFt } : {}), ...(b.depthFt !== undefined ? { h: b.depthFt } : {}), ...(b.hidden !== undefined ? { hidden: b.hidden ? 1 : 0 } : {}), ...(b.name !== undefined ? { name: b.name } : {}) });
    // v0.5.4: the rest of its group moves, hides and shows with it (unless this change is for this prop alone)
    if (d.group && !b.alone && (b.hidden !== undefined || b.x !== undefined || b.y !== undefined)) {
      const dx = now.x - p.x, dy = now.y - p.y; const dm = dimsOf(s), W = s.cell * dm.cols, H = s.cell * dm.rows;
      for (const o of db.all('SELECT * FROM table_props WHERE scene_id = ? AND id != ?', p.scene_id, p.id)) { const od = dataOf(o); if (od.group !== d.group) continue;
        if (b.hidden === false) od.foundBy = [];
        save(g, o, od, { x: Math.max(0, Math.min(W, o.x + dx)), y: Math.max(0, Math.min(H, o.y + dy)), ...(b.hidden !== undefined ? { hidden: b.hidden ? 1 : 0 } : {}) }); }
    }
    // v0.5.3: cover or smoke moved, appeared or went: with lighting on, everyone is sent the scene as they now see it
    if ((blocked || d.blocksSight) && normLight(parseJson(s.light, null)).on) S.scenePush(g, s, 'light');
    return { prop: propOut(now, 'gm') };
  }));
  r.post('/api/games/:id/table/props/:pid/reset', { auth: 'user', pre: P.gm }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const p = propOr404(g, ctx.params.pid); const d = dataOf(p);
    const now = save(g, p, { ...d, contents: JSON.parse(JSON.stringify(d.stock || [])), loot: [], state: 'closed', spent: false, log: [...d.log, { at: app.clock.now(), did: 'reset' }] });
    return { prop: propOut(now, 'gm') };
  }));
  r.del('/api/games/:id/table/props/:pid', { auth: 'user', pre: P.gm }, (ctx) => { const { g } = T(ctx); const p = propOr404(g, ctx.params.pid); db.tx(() => { db.run('DELETE FROM table_props WHERE id = ?', p.id); S.dropPropRefs(p.scene_id, [p.id]); }); propPush(g, p, { removed: true }); return { ok: true }; });

  // ---------- players ----------
  // The member's own character and its token in the prop's scene. Reach is counted in feet from the prop's edge to the token's middle.
  function actor(g, m, p, scene) {
    if (!m.character_id) throw E.forbidden('You need a character at this table to do that.', 'forbidden');
    const c = db.get('SELECT * FROM characters WHERE id = ?', m.character_id);
    const t = db.get('SELECT * FROM table_tokens WHERE game_id = ? AND character_id = ? AND scene_id = ?', g.id, m.character_id, p.scene_id);
    const d = dataOf(p); const limit = REACH[d.reach] ?? 5; let near = limit === Infinity;
    if (!near && t) near = Math.max(Math.max(0, S.feet(scene, Math.abs(t.x - p.x)) - p.w / 2), Math.max(0, S.feet(scene, Math.abs(t.y - p.y)) - p.h / 2)) <= limit + 0.01;
    return { c, t, near };
  }
  const card = (p, d) => ({ name: p.name, kind: p.kind, text: d.playerText || '' });
  const burdenOf = (name, d) => (d.burden !== undefined ? d.burden : ((ITEMS.find((i) => i.name === name) || {}).burden || 0));
  const give = (g, c, userId, item, d) => { let data = parseJson(db.get('SELECT data FROM characters WHERE id = ?', c.id).data, {}); for (let i = 0; i < (item.qty || 1); i++) data = addItem(data, { name: item.name, burden: burdenOf(item.name, d) }); saveChar(g, c, data, userId, { inv: true }); };
  function fire(g, p, d, by) {
    const t = d.trigger || {}; const ab = t.action ? resolveSheetAbility(t.action, {}) : null; const who = { user: { id: g.gm_id, displayName: p.name } }; const msgs = [];
    msgs.push(addMessage(g, { kind: 'system', fromName: p.name, text: `${p.name} goes off${by ? ` as ${by} ${t.on === 'use' ? 'uses it' : 'steps on it'}` : ''}.${ab && ab.effect ? ' ' + String(ab.effect).slice(0, 300) : ''}`, sceneId: p.scene_id }));
    if (ab) for (let n = 1; n <= (ab.times || 1); n++) { if (ab.dice) msgs.push(S.rollMessage(g, who, { formula: ab.dice, label: ab.name, hidden: false, sceneId: p.scene_id })); if (ab.dmg) msgs.push(S.rollMessage(g, who, { formula: ab.dmg, label: `${ab.name} damage${ab.damageType ? ` (${ab.damageType})` : ''}`, hidden: false, sceneId: p.scene_id })); }
    const now = save(g, p, { ...d, spent: t.after !== 'resets', log: [...d.log, { at: app.clock.now(), did: 'triggered', by: by || 'GM' }] }, { hidden: 0 });   // a sprung trap is no longer hidden
    return { msgs, now };
  }
  // v0.5.4 linking (search, checks, travel, what a link does) lives in table/links.js and reaches the layer through these.
  S.props = { dataOf, save, propOut, visible, actor, fire, propOr404 };
  const runLinks = (...a) => S.links.runLinks(...a);
  // A player clicks a prop. Too far away, or plain scenery: only what it says. A container opens for the one who clicked; an item is picked up.
  r.post('/api/games/:id/table/props/:pid/use', { auth: 'user', pre: P.write }, (ctx) => db.tx(() => {
    const { g, m, role } = T(ctx); const p = propOr404(g, ctx.params.pid); const scene = sceneOr404(g, p.scene_id);
    if (role === 'gm') throw E.conflict('The GM edits a prop; it is used by players.', 'conflict');
    if (!visible(p, scene, role, m.character_id)) throw E.notFound('No such prop.');
    const d = dataOf(p); const { c, near } = actor(g, m, p, scene);
    if (!near) return { card: card(p, d), tooFar: true };
    if (d.locked) return { card: card(p, d), locked: true, ...(d.lock ? { lockSkill: d.lock.skill, tried: (d.lock.tried || []).includes(c.id) } : {}) };
    // v0.5.4: using it does what the GM linked it to, and a prop that leads to another scene asks the GM
    const acted = runLinks(g, p, d, c.name);
    let asked = false;
    if (d.toScene && db.get('SELECT 1 AS x FROM table_scenes WHERE id = ? AND game_id = ?', d.toScene, g.id)) { asked = true; const to = db.get('SELECT id, name FROM table_scenes WHERE id = ?', d.toScene);
      hub.publish(g.id, 'link_prompt', (sub) => (sub.role === 'gm' ? { propId: p.id, name: p.name, sceneId: p.scene_id, by: { characterId: c.id, name: c.name }, to: { id: to.id, name: to.name } } : null)); }
    const extra = { ...(acted ? { acted: true } : {}), ...(asked ? { asked: true } : {}) };
    if (acted || asked) { const r0 = useKind(); return { ...r0, ...extra }; }
    return useKind();
    function useKind() {
    if (p.kind === 'container') {
      let out;
      try { out = openContainer(copyOf(p), { characterId: c.id, at: app.clock.now() }); }
      catch (e) { const mine = d.loot.filter((l) => l.status === 'private' && l.openedBy === c.id); if (mine.length) return { card: card(p, d), prop: propOut(p, role, c.id) }; return { card: card(p, d), empty: true }; }
      const now = save(g, p, { ...d, state: 'opened', contents: [], loot: out.copy.loot, log: out.copy.log });
      system(g, `${c.name} opens ${p.name}.`, { sceneId: p.scene_id });
      return { card: card(p, d), opened: true, prop: propOut(now, role, c.id) };
    }
    if (p.kind === 'item') {
      if (d.pickup === 'gm') return { card: card(p, d) };
      for (const it of d.contents) give(g, c, ctx.user.id, it, d);
      db.run('DELETE FROM table_props WHERE id = ?', p.id); S.dropPropRefs(p.scene_id, [p.id]); propPush(g, p, { removed: true });
      system(g, `${c.name} picks up ${p.name}.`, { sceneId: p.scene_id });
      return { card: card(p, d), picked: true };
    }
    if (p.kind === 'hazard' && d.trigger && d.trigger.on === 'use' && !d.spent) { const { msgs, now } = fire(g, p, d, c.name); return { card: card(p, d), triggered: true, messages: msgs.map(msgOut), prop: propOut(now, role, c.id) }; }
    return { card: card(p, d) };
    }
  }));
  // The opener decides each item: take it, or show it to the party. A shown item goes to whoever claims it first.
  r.post('/api/games/:id/table/props/:pid/loot', { auth: 'user', pre: P.write, schema: v.obj({ key: v.str({ min: 1, max: 120 }), choice: v.oneOf(['take', 'show', 'claim']) }) }, (ctx) => db.tx(() => {
    const { g, m, role } = T(ctx); const p = propOr404(g, ctx.params.pid); const scene = sceneOr404(g, p.scene_id);
    if (role === 'gm' || !m.character_id) throw E.forbidden('Loot is decided by the players.', 'forbidden');
    if (!visible(p, scene, role, m.character_id)) throw E.notFound('No such prop.');
    const d = dataOf(p); const c = db.get('SELECT * FROM characters WHERE id = ?', m.character_id);
    const before = d.loot.find((l) => l.key === ctx.body.key);
    // An item nobody has shown is unknown to everyone but its opener: the answer is the same as for a key that does not exist.
    if (!before || (before.status === 'private' && before.openedBy !== c.id)) throw E.notFound('No such item.');
    let next;
    try { next = decideLoot(copyOf(p), ctx.body.key, { characterId: c.id, choice: ctx.body.choice }); }
    catch (e) { throw E.conflict(e.message, /already/.test(e.message) ? 'already_taken' : 'conflict'); }
    const loot = next.loot.map((l) => (l.key === ctx.body.key && l.status === 'taken' ? { ...l, takenName: c.name } : l));
    if (ctx.body.choice !== 'show') give(g, c, ctx.user.id, before.item, d);
    const now = save(g, p, { ...d, loot, log: [...d.log, { at: app.clock.now(), by: c.id, did: ctx.body.choice, item: before.item.name }] });
    if (ctx.body.choice === 'show') addMessage(g, { kind: 'system', fromName: c.name, text: `${c.name} shows the party what was in ${p.name}: ${before.item.name}${(before.item.qty || 1) > 1 ? ` x${before.item.qty}` : ''}. The first to claim it takes it.`, sceneId: p.scene_id, data: { propLoot: { propId: p.id, key: before.key, name: before.item.name } } });
    else system(g, `${c.name} takes ${before.item.name} from ${p.name}.`, { sceneId: p.scene_id });
    return { prop: propOut(now, role, c.id) };
  }));
  // The GM sets a hazard off by hand.
  r.post('/api/games/:id/table/props/:pid/trigger', { auth: 'user', pre: P.gm }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const p = propOr404(g, ctx.params.pid); const d = dataOf(p);
    if (p.kind !== 'hazard') throw E.conflict('Only a hazard can be triggered.', 'conflict');
    const { msgs, now } = fire(g, p, d, null); return { messages: msgs.map(msgOut), prop: propOut(now, 'gm') };
  }));
  // A token that ends its move on a live "step" hazard sets it off (called by table/tokens.js after a move).
  S.propsStep = (g, t) => {
    const scene = db.get('SELECT * FROM table_scenes WHERE id = ?', t.scene_id); if (!scene) return;
    const ft = (px) => (px / scene.cell) * (scene.ft || 5);
    for (const p of db.all("SELECT * FROM table_props WHERE scene_id = ? AND kind = 'hazard'", t.scene_id)) {
      const d = dataOf(p); if (!d.trigger || d.trigger.on !== 'step' || d.spent) continue;
      if (ft(Math.abs(t.x - p.x)) <= p.w / 2 && ft(Math.abs(t.y - p.y)) <= p.h / 2) fire(g, p, d, t.name);
    }
  };
}
