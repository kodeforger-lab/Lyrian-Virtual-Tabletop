// table/expedition.js (v0.5.5): the expedition planner. An expedition is the table's set of prepared scenes and how they link, with a
// name. The GM saves it to their own account, can share it with friends (who save their own copy), and loads one into a table as the
// active expedition. The table's scenes stay the working copy; a saved expedition is a snapshot of them.
import { v } from '../../lib/validate.js';
import { E } from '../../lib/http.js';
import { newId, parseJson, jstr } from '../../lib/util.js';
import { isFriend } from '../../common.js';
import { normLight } from '../../../public/js/rules/lighting.js';
import { MAX, MAX_PX, dimsOf } from './shared.js';

const MAX_SAVED = 30; const MAX_BYTES = 2 * 1024 * 1024;
export function mount(app, S) {
  const { r, db, hub, P, T, sceneOr404, sceneOut, newScene, ensureState, liveIds } = S;
  const stale = (sc, st) => !!sc.exp && sc.exp !== (st.exp_id || '');
  const all = (g) => db.all('SELECT * FROM table_scenes WHERE game_id = ? ORDER BY pos', g.id);
  const current = (g, st) => all(g).filter((sc) => !stale(sc, st));
  const propsOf = (sid) => db.all('SELECT * FROM table_props WHERE scene_id = ? ORDER BY rowid', sid);
  /** Which layers a scene uses. Nothing here is progress: a scene need not use every layer. */
  function layersOf(sc) {
    const props = propsOf(sc.id).map((p) => ({ p, d: parseJson(p.data, {}) }));
    return { map: !!sc.bg_asset || parseJson(sc.zones, []).length > 0 || !!sc.spawn, light: normLight(parseJson(sc.light, null)).on,
      tokens: db.get('SELECT COUNT(*) AS n FROM table_tokens WHERE scene_id = ? AND npc = 1', sc.id).n > 0, props: props.length > 0,
      loot: props.some(({ p, d }) => p.kind === 'item' || (p.kind === 'container' && (d.contents || []).length > 0)) };
  }
  const linksOf = (sc) => [...parseJson(sc.zones, []).map((z) => ({ via: 'zone', id: z.id, to: z.to, label: z.label || 'Load zone', unplaced: !!z.unplaced })),
    ...propsOf(sc.id).map((p) => ({ p, d: parseJson(p.data, {}) })).filter(({ d }) => d.toScene).map(({ p, d }) => ({ via: 'prop', id: p.id, to: d.toScene, label: p.name, unplaced: !!d.unplaced }))];
  function view(g) {
    const st = ensureState(g); const live = liveIds(st); const saved = st.exp_id ? db.get('SELECT id, name, vis, updated_at FROM expeditions WHERE id = ?', st.exp_id) : null;
    const list = all(g).filter((sc) => !stale(sc, st) || live.includes(sc.id));
    return { expedition: { id: saved ? saved.id : null, name: st.exp_name || '', vis: saved ? saved.vis : 'private', savedAt: saved ? saved.updated_at : null },
      scenes: list.map((sc, i) => ({ id: sc.id, name: sc.name, prepared: !!sc.prepared, live: live.includes(sc.id), carried: stale(sc, st),
        mapx: sc.mapx ?? 80 + (i % 4) * 260, mapy: sc.mapy ?? 80 + Math.floor(i / 4) * 170, layers: layersOf(sc), links: linksOf(sc).filter((l) => list.some((x) => x.id === l.to)) })) };
  }
  // ---------- snapshot and restore ----------
  function snapshot(g, st) {
    const scenes = current(g, st); const key = new Map(scenes.map((sc, i) => [sc.id, `s${i}`])); const pkey = new Map();
    scenes.forEach((sc, i) => propsOf(sc.id).forEach((p, n) => pkey.set(p.id, `s${i}p${n}`)));
    return { v: 1, scenes: scenes.map((sc) => ({ key: key.get(sc.id), name: sc.name, theme: sc.theme, overlay: sc.overlay, ft: sc.ft, cell: sc.cell, cols: sc.cols, rows: sc.rows, spawn: parseJson(sc.spawn, null), bg: sc.bg_asset, fog: sc.fog,
      light: parseJson(sc.light, null), prepared: !!sc.prepared, mapx: sc.mapx, mapy: sc.mapy, zones: parseJson(sc.zones, []).filter((z) => key.has(z.to)).map((z) => ({ ...z, to: key.get(z.to) })),
      props: propsOf(sc.id).map((p) => { const d = parseJson(p.data, {}); return { key: pkey.get(p.id), name: p.name, x: p.x, y: p.y, w: p.w, h: p.h, rot: p.rot, kind: p.kind, hidden: !!p.hidden, asset: p.asset_id,
        data: { ...d, loot: [], log: [], foundBy: [], state: 'closed', spent: false, contents: JSON.parse(JSON.stringify(d.stock && d.stock.length ? d.stock : d.contents || [])), toScene: key.get(d.toScene) || '', links: (d.links || []).filter((l) => pkey.has(l.to)).map((l) => ({ ...l, to: pkey.get(l.to) })),
          ...(d.find ? { find: { ...d.find, tried: [] } } : {}), ...(d.lock ? { lock: { ...d.lock, tried: [] } } : {}) } }; }),
      tokens: db.all('SELECT * FROM table_tokens WHERE scene_id = ? AND npc = 1 ORDER BY rowid', sc.id).map((t) => ({ name: t.name, x: t.x, y: t.y, r: t.r, color: t.color, hidden: !!t.hidden, hp: t.hp, max: t.max, asset: t.asset_id, ib: t.ib, entry: t.entry, light: t.light, vis: t.vis })) })) };
  }
  function restore(g, data, expId) {
    const ids = new Map(); const pids = new Map(); const scenes = (data && data.scenes) || [];
    for (const s of scenes) ids.set(s.key, newScene(g.id, { name: s.name, theme: s.theme, overlay: s.overlay, ft: s.ft, cell: s.cell, spawn: s.spawn, bg: s.bg, cols: s.cols, rows: s.rows }));
    for (const s of scenes) for (const p of s.props || []) pids.set(p.key, newId('prop'));
    for (const s of scenes) { const id = ids.get(s.key);
      db.run('UPDATE table_scenes SET fog = COALESCE(?, fog), light = ?, zones = ?, exp = ?, prepared = ?, mapx = ?, mapy = ? WHERE id = ?', s.fog && s.fog.length === s.cols * s.rows ? s.fog : null, s.light ? jstr(s.light) : null,
        jstr((s.zones || []).filter((z) => ids.has(z.to)).map((z) => ({ ...z, id: newId('zn'), to: ids.get(z.to) }))), expId, s.prepared ? 1 : 0, s.mapx ?? null, s.mapy ?? null, id);
      for (const p of s.props || []) { const d = { ...p.data, toScene: ids.get(p.data.toScene) || '', links: (p.data.links || []).filter((l) => pids.has(l.to)).map((l) => ({ ...l, to: pids.get(l.to) })) };
        db.run('INSERT INTO table_props (id, scene_id, game_id, name, x, y, w, h, rot, kind, hidden, asset_id, data, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)', pids.get(p.key), id, g.id, p.name, p.x, p.y, p.w, p.h, p.rot || 0, p.kind, p.hidden ? 1 : 0, p.asset || null, jstr(d), app.clock.now()); }
      for (const t of s.tokens || []) db.run('INSERT INTO table_tokens (id, scene_id, game_id, name, x, y, r, color, npc, hidden, hp, max, asset_id, ib, status, entry, light, vis) VALUES (?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?)', newId('tok'), id, g.id, t.name, t.x, t.y, t.r, t.color, t.hidden ? 1 : 0, t.hp, t.max, t.asset || null, t.ib || 0, '[]', t.entry || null, t.light || null, t.vis || null);
    }
    return [...ids.values()];
  }
  function save(g, user, name) {
    // v0.5.9: the name is the save. Saving under the active expedition's own name updates it; saving under another name makes a new
    // saved expedition and leaves the old one as it was. A name already used by another of the GM's saves is refused, not overwritten.
    const st = ensureState(g); const cur = st.exp_id ? db.get('SELECT id, name FROM expeditions WHERE id = ? AND owner_id = ?', st.exp_id, user.id) : null;
    let id = cur && cur.name.trim().toLowerCase() === name.toLowerCase() ? cur.id : null;
    if (!id && db.get('SELECT 1 AS x FROM expeditions WHERE owner_id = ? AND lower(name) = ?', user.id, name.toLowerCase())) throw E.conflict(`You already have a saved expedition called ${name}. Choose another name, or load that one from table setup first.`, 'name_taken');
    const data = jstr(snapshot(g, st)); if (Buffer.byteLength(data) > MAX_BYTES) throw E.conflict('This expedition is too large to save.', 'limit_reached');
    const n = current(g, st).length; const now = app.clock.now();
    if (!id) { if (db.get('SELECT COUNT(*) AS n FROM expeditions WHERE owner_id = ?', user.id).n >= MAX_SAVED) throw E.conflict(`You can keep ${MAX_SAVED} saved expeditions.`, 'limit_reached');
      id = newId('exp'); db.run("INSERT INTO expeditions (id, owner_id, name, vis, data, scenes, created_at, updated_at) VALUES (?,?,?,'private',?,?,?,?)", id, user.id, name, data, n, now, now); }
    else db.run('UPDATE expeditions SET name = ?, data = ?, scenes = ?, updated_at = ? WHERE id = ?', name, data, n, now, id);
    for (const sc of current(g, st)) db.run('UPDATE table_scenes SET exp = ? WHERE id = ?', id, sc.id);
    db.run('UPDATE table_state SET exp_id = ?, exp_name = ? WHERE game_id = ?', id, name, g.id);
    return id;
  }
  /** Scenes of an expedition that is no longer the active one are removed once nobody is playing in them. */
  S.sweepStale = (g) => { const st = ensureState(g); const live = liveIds(st); const gone = all(g).filter((sc) => stale(sc, st) && !live.includes(sc.id)).map((sc) => sc.id); for (const id of gone) db.run('DELETE FROM table_scenes WHERE id = ?', id); S.dropSceneRefs(g, gone); };
  const row = (e, me) => ({ id: e.id, name: e.name, vis: e.vis, scenes: e.scenes, updatedAt: e.updated_at, mine: e.owner_id === me, owner: e.owner_id === me ? null : (db.get('SELECT display_name AS n FROM users WHERE id = ?', e.owner_id) || {}).n || 'A friend' });

  // ---------- at the table (GM) ----------
  r.get('/api/games/:id/table/expedition', { auth: 'user', pre: P.gm }, (ctx) => view(T(ctx).g));
  r.put('/api/games/:id/table/expedition', { auth: 'user', pre: P.gm, schema: v.obj({ name: v.str({ min: 1, max: 60 }) }) }, (ctx) => db.tx(() => { const { g } = T(ctx); save(g, ctx.user, ctx.body.name.trim()); return view(g); }));
  r.patch('/api/games/:id/table/expedition/scenes/:sid', { auth: 'user', pre: P.gm, schema: v.obj({ mapx: v.num({ min: 0, max: 4000 }), mapy: v.num({ min: 0, max: 4000 }), prepared: v.bool() }, { partial: true }) }, (ctx) => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid); const b = ctx.body;
    db.run('UPDATE table_scenes SET mapx = ?, mapy = ?, prepared = ? WHERE id = ?', b.mapx ?? s.mapx, b.mapy ?? s.mapy, b.prepared === undefined ? s.prepared : (b.prepared ? 1 : 0), s.id);
    return view(g);
  });
  // Link two scenes on the expedition map. The load zone or prop is made in the scene it leaves from, at the middle of its map, marked
  // "to place"; the GM puts it where it belongs inside that scene. `to` may be left out with `newName`: a new scene is made and linked.
  r.post('/api/games/:id/table/expedition/links', { auth: 'user', pre: P.gm, schema: v.obj({ from: v.str({ min: 1, max: 60 }), to: v.opt(v.str({ min: 1, max: 60 })), newName: v.opt(v.str({ min: 1, max: 60 })), via: v.oneOf(['zone', 'prop']), both: v.opt(v.bool()) }) }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const b = ctx.body; const from = sceneOr404(g, b.from); let to;
    if (b.to) to = sceneOr404(g, b.to);
    else { if (!b.newName) throw E.badRequest('Choose a scene, or name a new one.', [{ field: 'to', message: 'to or newName is required' }]);
      if (all(g).length >= MAX.scenes) throw E.conflict(`A table can keep ${MAX.scenes} scenes.`, 'limit_reached');
      const st = ensureState(g); to = db.get('SELECT * FROM table_scenes WHERE id = ?', newScene(g.id, { name: b.newName.trim() }));
      db.run('UPDATE table_scenes SET exp = ?, mapx = ?, mapy = ? WHERE id = ?', st.exp_id || null, Math.min(4000, (from.mapx ?? 80) + 60), Math.min(4000, (from.mapy ?? 80) + 190), to.id); }
    if (to.id === from.id) throw E.badRequest('A scene cannot be linked to itself.', [{ field: 'to', message: 'is the same scene' }]);
    const make = (a, z) => { const d = dimsOf(a); const cx = (a.cell * d.cols) / 2, cy = (a.cell * d.rows) / 2;
      if (b.via === 'zone') { const zones = parseJson(db.get('SELECT zones FROM table_scenes WHERE id = ?', a.id).zones, []); if (zones.length >= MAX.zones) throw E.conflict(`A scene can keep ${MAX.zones} zones.`, 'limit_reached');
        const next = [...zones, { id: newId('zn'), x: Math.max(0, cx - a.cell), y: Math.max(0, cy - a.cell), w: a.cell * 2, h: a.cell * 2, to: z.id, label: `To ${z.name}`.slice(0, 40), unplaced: true }];
        db.run('UPDATE table_scenes SET zones = ? WHERE id = ?', jstr(next), a.id); hub.publish(g.id, 'scene', (sub) => (sub.role === 'gm' ? { kind: 'zones', sceneId: a.id, zones: next } : null)); }
      else { const id = newId('prop'); db.run('INSERT INTO table_props (id, scene_id, game_id, name, x, y, w, h, rot, kind, hidden, asset_id, data, created_at) VALUES (?,?,?,?,?,?,?,?,0,?,0,NULL,?,?)', id, a.id, g.id, `Way to ${z.name}`.slice(0, 60), cx, cy, 5, 5, 'scenery', jstr({ toScene: z.id, unplaced: true, reach: '5ft', contents: [], loot: [], log: [], stock: [] }), app.clock.now());
        hub.publish(g.id, 'prop', (sub) => (sub.role === 'gm' ? { sceneId: a.id, prop: S.props.propOut(db.get('SELECT * FROM table_props WHERE id = ?', id), 'gm') } : null)); } };
    make(from, to); if (b.both) make(to, from);
    return { ...view(g), made: to.id };
  }));
  // Move, size, rename or re-aim a load zone. Moving it means it has been placed.
  r.patch('/api/games/:id/table/expedition/zones/:zid', { auth: 'user', pre: P.gm, schema: v.obj({ sceneId: v.str({ min: 1, max: 60 }), x: v.opt(v.num({ min: 0, max: MAX_PX })), y: v.opt(v.num({ min: 0, max: MAX_PX })), w: v.opt(v.num({ min: 1, max: MAX_PX })), h: v.opt(v.num({ min: 1, max: MAX_PX })), to: v.opt(v.str({ min: 1, max: 60 })), label: v.opt(v.str({ max: 40 })), placed: v.opt(v.bool()) }) }, (ctx) => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.body.sceneId); const zones = parseJson(s.zones, []); const z = zones.find((x) => x.id === ctx.params.zid); if (!z) throw E.notFound('No such zone.');
    const b = ctx.body; if (b.to) { if (sceneOr404(g, b.to).id === s.id) throw E.badRequest('A load zone cannot lead to its own scene.', [{ field: 'to', message: 'is this scene' }]); z.to = b.to; }
    for (const k of ['x', 'y', 'w', 'h', 'label']) if (b[k] !== undefined) z[k] = b[k];
    if (b.placed || b.x !== undefined || b.y !== undefined) delete z.unplaced;
    db.run('UPDATE table_scenes SET zones = ? WHERE id = ?', jstr(zones), s.id); hub.publish(g.id, 'scene', (sub) => (sub.role === 'gm' ? { kind: 'zones', sceneId: s.id, zones } : null));
    return { zone: z };
  });
  // The scene tester: the scene exactly as one seat would be sent it. `as` is a seated character's id, or left out for a player with no token.
  r.get('/api/games/:id/table/expedition/preview/:sid', { auth: 'user', pre: P.gm }, (ctx) => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid); let uid = null;
    if (ctx.query.as) { const seat = db.get("SELECT user_id FROM game_members WHERE game_id = ? AND character_id = ? AND role = 'player'", g.id, ctx.query.as); if (!seat) throw E.notFound('No such character at this table.'); uid = seat.user_id; }
    const out = sceneOut(s, 'player', uid); return { scene: out, as: ctx.query.as || null, hasToken: !!(ctx.query.as && out.tokens.some((t) => t.characterId === ctx.query.as)) };
  });
  // Load a saved expedition as this table's active one. What was active is saved first. Whatever scene is live stays live until the GM
  // takes a scene of the new expedition live; scenes of the old one that nobody is in are removed from the table (they are in its save).
  r.post('/api/games/:id/table/expedition/load', { auth: 'user', pre: P.gm, schema: v.obj({ expeditionId: v.str({ min: 1, max: 60 }) }) }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const e = db.get('SELECT * FROM expeditions WHERE id = ? AND owner_id = ?', ctx.body.expeditionId, ctx.user.id); if (!e) throw E.notFound('You have no saved expedition with that id.');
    const st = ensureState(g); if (st.exp_id === e.id) throw E.conflict('That expedition is already active at this table.', 'conflict');
    const data = parseJson(e.data, { scenes: [] }); const live = liveIds(st); const keep = all(g).filter((sc) => live.includes(sc.id)).length;
    if (keep + data.scenes.length > MAX.scenes) throw E.conflict(`A table can keep ${MAX.scenes} scenes.`, 'limit_reached');
    if (st.exp_id && db.get('SELECT 1 AS x FROM expeditions WHERE id = ? AND owner_id = ?', st.exp_id, ctx.user.id)) save(g, ctx.user, st.exp_name || 'Expedition');
    const gone = []; for (const sc of all(g)) { if (live.includes(sc.id)) db.run('UPDATE table_scenes SET exp = ? WHERE id = ?', sc.exp && sc.exp !== e.id ? sc.exp : 'carried', sc.id); else { db.run('DELETE FROM table_scenes WHERE id = ?', sc.id); gone.push(sc.id); } }
    S.dropSceneRefs(g, gone);
    restore(g, data, e.id); db.run('UPDATE table_state SET exp_id = ?, exp_name = ? WHERE game_id = ?', e.id, e.name, g.id);
    hub.publish(g.id, 'resync', (sub) => (sub.role === 'gm' ? {} : null));
    return view(g);
  }));

  // ---------- the GM's saved expeditions (their account) ----------
  r.get('/api/expeditions', { auth: 'user' }, (ctx) => ({ mine: db.all('SELECT * FROM expeditions WHERE owner_id = ? ORDER BY updated_at DESC', ctx.user.id).map((e) => row(e, ctx.user.id)),
    friends: db.all("SELECT e.* FROM expeditions e JOIN friends f ON f.user_id = ? AND f.friend_id = e.owner_id WHERE e.vis = 'friends' ORDER BY e.updated_at DESC LIMIT 100", ctx.user.id).map((e) => row(e, ctx.user.id)) }));
  r.patch('/api/expeditions/:id', { auth: 'user', schema: v.obj({ name: v.str({ min: 1, max: 60 }), vis: v.oneOf(['private', 'friends']) }, { partial: true }) }, (ctx) => {
    const e = db.get('SELECT * FROM expeditions WHERE id = ? AND owner_id = ?', ctx.params.id, ctx.user.id); if (!e) throw E.notFound('You have no saved expedition with that id.');
    db.run('UPDATE expeditions SET name = ?, vis = ? WHERE id = ?', ctx.body.name ?? e.name, ctx.body.vis ?? e.vis, e.id); if (ctx.body.name) db.run('UPDATE table_state SET exp_name = ? WHERE exp_id = ?', ctx.body.name, e.id);
    return { expedition: row(db.get('SELECT * FROM expeditions WHERE id = ?', e.id), ctx.user.id) };
  });
  r.del('/api/expeditions/:id', { auth: 'user' }, (ctx) => db.tx(() => {
    const e = db.get('SELECT id FROM expeditions WHERE id = ? AND owner_id = ?', ctx.params.id, ctx.user.id); if (!e) throw E.notFound('You have no saved expedition with that id.');
    db.run('DELETE FROM expeditions WHERE id = ?', e.id); db.run('UPDATE table_state SET exp_id = NULL WHERE exp_id = ?', e.id); db.run('UPDATE table_scenes SET exp = NULL WHERE exp = ?', e.id);
    return { ok: true };
  }));
  // A friend's shared expedition, or one of your own, saved as a new expedition of yours to run or change.
  r.post('/api/expeditions/:id/copy', { auth: 'user' }, (ctx) => db.tx(() => {
    const e = db.get('SELECT * FROM expeditions WHERE id = ?', ctx.params.id);
    if (!e || !(e.owner_id === ctx.user.id || (e.vis === 'friends' && isFriend(db, ctx.user.id, e.owner_id)))) throw E.notFound('There is no expedition with that id that you can save.');
    if (db.get('SELECT COUNT(*) AS n FROM expeditions WHERE owner_id = ?', ctx.user.id).n >= MAX_SAVED) throw E.conflict(`You can keep ${MAX_SAVED} saved expeditions.`, 'limit_reached');
    const id = newId('exp'); const now = app.clock.now();
    db.run("INSERT INTO expeditions (id, owner_id, name, vis, data, scenes, created_at, updated_at, from_id) VALUES (?,?,?,'private',?,?,?,?,?)", id, ctx.user.id, (e.owner_id === ctx.user.id ? `${e.name} copy` : e.name).slice(0, 60), e.data, e.scenes, now, now, e.id);
    return { expedition: row(db.get('SELECT * FROM expeditions WHERE id = ?', id), ctx.user.id) };
  }));
}
