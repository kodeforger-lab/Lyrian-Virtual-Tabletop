// table/scenes.js: the table snapshot, the live event stream, scenes (create, resize, duplicate, delete), fog, drawings, zones, saves, and which scene is live.
// Every route keeps its address, checks and answers exactly as before the split (v0.3.7). Helpers come from table/shared.js.
import { normLight, PLACES, SKIES } from '../../../public/js/rules/lighting.js';
import { tableRules } from '../games.js';
import { v } from '../../lib/validate.js';
import { E, ApiError } from '../../lib/http.js';
import { newId, iso, parseJson, jstr } from '../../lib/util.js';
import { getUserPub, member } from '../../common.js';
import { charOut } from '../../characters.js';
import { withBasics } from '../../basics.js';
import { armorBlock } from '../../armor.js';
import { DEFAULT_COLS, DEFAULT_ROWS, MIN_DIM, MAX_DIM, MAX_PX, dimsOf, resizeFog, MAX, sid } from './shared.js';

export function mount(app, S) {
  const {
    r, db, hub, pre, P, T, live, ensureState, liveIds, newScene, relocate, sceneOr404, sceneOut, system, scenePush,
  } = S;

  const hpOf = (d) => (d.resources && d.resources.hp) || { cur: 0, max: 0 };
  // ---------- snapshot ----------
  function snapshot(g, m, user) {
    const st = ensureState(g);
    const role = m.role;
    const ids = liveIds(st);
    const scenes = (role === 'gm' ? db.all('SELECT * FROM table_scenes WHERE game_id = ? ORDER BY pos', g.id) : ids.map((i) => db.get('SELECT * FROM table_scenes WHERE id = ?', i)).filter(Boolean)).map((s) => sceneOut(s, role, user.id));
    const seats = db.all("SELECT user_id, character_id, ready FROM game_members WHERE game_id = ? AND role = 'player' AND character_id IS NOT NULL", g.id);
    const chars = seats.map((x) => ({ x, row: db.get('SELECT * FROM characters WHERE id = ?', x.character_id) })).filter((c) => c.row);
    let characters;
    const outChar = (row) => { const o = charOut(row, [], app.worldLoc); return { ...o, abilities: withBasics(o), block: armorBlock(o) }; };
    if (role === 'gm') characters = chars.map((c) => outChar(c.row));
    else if (role === 'player') characters = chars.filter((c) => c.x.user_id === user.id).map((c) => outChar(c.row));
    else characters = []; // spectators never receive sheets
    const party = chars.map((c) => ({ characterId: c.row.id, name: c.row.name, line: parseJson(c.row.data, {}).line || '', owner: getUserPub(db, c.x.user_id), hp: hpOf(parseJson(c.row.data, {})) }));
    const mine = db.get('SELECT id FROM table_tokens WHERE game_id = ? AND owner_id = ? ORDER BY rowid LIMIT 1', g.id, user.id);
    const members = db.all("SELECT * FROM game_members WHERE game_id = ? AND role != 'spectator' ORDER BY CASE role WHEN 'gm' THEN 0 ELSE 1 END, joined_at", g.id)
      .map((x) => ({ user: getUserPub(db, x.user_id), role: x.role, ready: !!x.ready, characterId: x.character_id }));
    return {
      session: g.session, live: ids, master: ids.includes(st.master) ? st.master : ids[0] || null, split: !!st.split, epoch: st.epoch, weight: tableRules(g).weight, rules: tableRules(g),
      me: { role, userId: user.id, characterId: (member(db, g.id, user.id) || {}).character_id || null, tokenId: mine ? mine.id : null },
      scenes, characters, party, members, layout: parseJson(st.layout, null),
      myLayout: (() => { const row = db.get('SELECT layout FROM table_layouts WHERE game_id = ? AND user_id = ?', g.id, user.id); return row ? parseJson(row.layout, null) : null; })(),
      seq: db.get('SELECT COALESCE(MAX(seq), 0) AS n FROM chat_messages WHERE game_id = ?', g.id).n,
    };
  }
  // ---------- table layout (GM default for everyone) ----------
  // ---------- SSE ----------
  function openStream(ctx) {
    const { g, m } = T(ctx);
    const st = ensureState(g);
    let open = 0; for (const set of hub.games.values()) open += set.size;
    if (open >= (app.config.maxStreams ?? 400)) throw new ApiError(503, 'busy', 'The server has too many live table connections right now. Try again in a moment.').withHeaders({ 'Retry-After': '10' });
    // Cap concurrent streams per user: the oldest is closed so a pop-out or a reload can always reconnect.
    const mine = [];
    for (const set of hub.games.values()) for (const e of set) if (e.userId === ctx.user.id) mine.push(e);
    while (mine.length >= MAX.streamsPerUser) { const old = mine.shift(); try { old.res.end(); } catch { /* gone */ } for (const set of hub.games.values()) set.delete(old); }
    ctx.req.socket.setTimeout(0); ctx.req.socket.setNoDelay(true);
    ctx.res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const sub = hub.subscribe(g.id, { userId: ctx.user.id, role: m.role }, ctx.res);
    ctx.res.on('close', app.presence.streamOpened(ctx.user.id, g.id));   // presence follows the live connection at once
    const seq = db.get('SELECT COALESCE(MAX(seq), 0) AS n FROM chat_messages WHERE game_id = ?', g.id).n;
    hub.write(sub, 'hello', { role: m.role, userId: ctx.user.id, session: g.session, epoch: st.epoch, seq });
    // A reconnect cannot replay what was missed, so the client is told to refetch /table and the chat after its last seq.
    if (ctx.req.headers['last-event-id']) hub.write(sub, 'resync', { reason: 'reconnect', seq });
  }
 // lighter alias for the game room

  // ---------- scenes ----------
  const sceneFields = { name: v.str({ min: 1, max: 60 }), theme: v.str({ max: 20, pattern: /^[a-z0-9_\-]*$/ }), overlay: v.str({ max: 20, pattern: /^[a-z0-9_\-]*$/ }), ft: v.int({ min: 1, max: 100 }), cell: v.int({ min: 20, max: 120 }), cols: v.int({ min: MIN_DIM, max: MAX_DIM }), rows: v.int({ min: MIN_DIM, max: MAX_DIM }) };
  const pt = v.obj({ x: v.num({ min: 0, max: MAX_PX }), y: v.num({ min: 0, max: MAX_PX }) });
  // marks (drawing board): gm or player, author may delete
  const markSchema = v.obj({
    kind: v.str({ min: 2, max: 12, pattern: /^[a-z]+$/ }), pts: v.opt(v.arr(v.tuple([v.num({ min: 0, max: MAX_PX }), v.num({ min: 0, max: MAX_PX })]), { max: 300 })),
    a: v.opt(v.tuple([v.num({ min: 0, max: MAX_PX }), v.num({ min: 0, max: MAX_PX })])), b: v.opt(v.tuple([v.num({ min: 0, max: MAX_PX }), v.num({ min: 0, max: MAX_PX })])),
    w: v.opt(v.int({ min: 1, max: 30 })), cap: v.opt(v.str({ max: 40 })), color: v.opt(v.str({ max: 9, pattern: /^#[0-9a-fA-F]{3,8}$/ })),
  });
  // scene saves (GM only): a snapshot of NPC tokens, fog and marks. Restore keeps player tokens where they are and auto-saves first.
  const snapOf = (s) => ({ ...dimsOf(s), fog: s.fog, marks: parseJson(s.marks, []), tokens: db.all('SELECT * FROM table_tokens WHERE scene_id = ? AND npc = 1', s.id).map((t) => ({ name: t.name, x: t.x, y: t.y, r: t.r, color: t.color, hidden: t.hidden, hp: t.hp, max: t.max, asset_id: t.asset_id, ib: t.ib, status: t.status })) });
  const pushSave = (s, name) => { const saves = parseJson(s.saves, []); saves.push({ id: newId('sv'), name, at: iso(app.clock.now()), snap: snapOf(s) }); return saves.slice(-MAX.saves); };
  r.get('/api/games/:id/table', { auth: 'user', pre: P.any }, (ctx) => {
    const { g, m } = T(ctx);
    if (m.role !== 'spectator' && app.markEntered) app.markEntered(ctx.user.id); // ends the new-player checklist (GET /api/me/next)
    return snapshot(g, m, ctx.user);
  });
  r.add('GET', '/api/games/:id/table/events', { auth: 'user', sse: true, pre: P.any }, openStream);
  r.add('GET', '/api/games/:id/events', { auth: 'user', sse: true, pre: P.any }, openStream);
  r.post('/api/games/:id/table/scenes', { auth: 'user', pre: P.gm, schema: v.obj({ name: sceneFields.name, theme: v.opt(sceneFields.theme), overlay: v.opt(sceneFields.overlay), ft: v.opt(sceneFields.ft), cell: v.opt(sceneFields.cell), cols: v.opt(sceneFields.cols), rows: v.opt(sceneFields.rows), spawn: v.opt(pt) }) }, (ctx) => {
    const { g } = T(ctx); ensureState(g);
    if (db.get('SELECT COUNT(*) AS n FROM table_scenes WHERE game_id = ?', g.id).n >= MAX.scenes) throw E.conflict(`A table can keep ${MAX.scenes} scenes.`, 'limit_reached');
    const id = newScene(g.id, ctx.body);
    return { scene: sceneOut(db.get('SELECT * FROM table_scenes WHERE id = ?', id), 'gm') };
  });
  r.patch('/api/games/:id/table/scenes/:sid', { auth: 'user', pre: P.gm, schema: v.obj({ ...sceneFields, spawn: v.nul(pt), bgAssetId: v.nul(v.str({ max: 60 })),
    // v0.5.3 dynamic lighting: on or off for this scene; on the surface or enclosed; the sky (surface only: Day, Night, Low Moonlight, Full Moon)
    light: v.obj({ on: v.bool(), place: v.oneOf(PLACES), sky: v.oneOf(SKIES) }, { partial: true }) }, { partial: true }) }, (ctx) => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid); const b = ctx.body;
    if (b.bgAssetId) { const a = db.get('SELECT purpose FROM assets WHERE id = ?', b.bgAssetId); if (!a || a.purpose !== 'map') throw E.badRequest('Upload the image with purpose "map" first.', [{ field: 'bgAssetId', message: 'must be a map upload' }]); }
    const was = dimsOf(s); const cols = b.cols ?? was.cols; const rows = b.rows ?? was.rows; const cell = b.cell ?? s.cell;
    const resized = cols !== was.cols || rows !== was.rows; const shrunk = resized || cell !== s.cell;
    let spawn = b.spawn === undefined ? parseJson(s.spawn, null) : b.spawn;
    const moved = [];
    db.tx(() => {
      const W = cols * cell; const H = rows * cell;
      if (spawn && shrunk) spawn = { x: Math.min(spawn.x, W), y: Math.min(spawn.y, H) };
      db.run('UPDATE table_scenes SET name = ?, theme = ?, overlay = ?, ft = ?, cell = ?, cols = ?, rows = ?, fog = ?, spawn = ?, bg_asset = ? WHERE id = ?', b.name ?? s.name, b.theme ?? s.theme, b.overlay ?? s.overlay, b.ft ?? s.ft, cell, cols, rows,
        resized ? resizeFog(s.fog, was.cols, was.rows, cols, rows) : s.fog, spawn ? jstr(spawn) : null, b.bgAssetId === undefined ? s.bg_asset : b.bgAssetId, s.id);
      if (b.light) db.run('UPDATE table_scenes SET light = ? WHERE id = ?', jstr(normLight({ ...normLight(parseJson(s.light, null)), ...b.light })), s.id);
      // A smaller map never leaves a token off its edge.
      if (shrunk) for (const t of db.all('SELECT * FROM table_tokens WHERE scene_id = ? AND (x > ? OR y > ?)', s.id, W, H)) { db.run('UPDATE table_tokens SET x = ?, y = ? WHERE id = ?', Math.min(t.x, W), Math.min(t.y, H), t.id); moved.push(t.id); }
    });
    // Fog and token places decide what each seat may see, so a resize sends everyone their own fresh view of the scene.
    scenePush(g, s);
    return { scene: sceneOut(db.get('SELECT * FROM table_scenes WHERE id = ?', s.id), 'gm') };
  });
  r.post('/api/games/:id/table/scenes/:sid/duplicate', { auth: 'user', pre: P.gm }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid);
    if (db.get('SELECT COUNT(*) AS n FROM table_scenes WHERE game_id = ?', g.id).n >= MAX.scenes) throw E.conflict(`A table can keep ${MAX.scenes} scenes.`, 'limit_reached');
    const id = newScene(g.id, { name: `${s.name} copy`.slice(0, 60), theme: s.theme, overlay: s.overlay, ft: s.ft, cell: s.cell, spawn: parseJson(s.spawn, null), bg: s.bg_asset, ...dimsOf(s) });
    db.run('UPDATE table_scenes SET fog = ? WHERE id = ?', s.fog, id);
    for (const t of db.all('SELECT * FROM table_tokens WHERE scene_id = ? AND npc = 1', s.id)) {
      db.run('INSERT INTO table_tokens (id, scene_id, game_id, name, x, y, r, color, npc, hidden, hp, max, asset_id, ib, status) VALUES (?,?,?,?,?,?,?,?,1,?,?,?,?,?,?)', newId('tok'), id, g.id, t.name, t.x, t.y, t.r, t.color, t.hidden, t.hp, t.max, t.asset_id, t.ib, t.status);
    }
    return { scene: sceneOut(db.get('SELECT * FROM table_scenes WHERE id = ?', id), 'gm') };
  }));
  r.del('/api/games/:id/table/scenes/:sid', { auth: 'user', pre: P.gm }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid);
    const live = liveIds(ensureState(g)); if (live.includes(s.id)) throw E.conflict('This scene is live. Take another scene live first.', 'conflict');
    // v0.5.6: a player's token is never deleted with a scene: it follows the party. Nothing is left leading to the scene that has gone.
    const dest = live[0] && db.get('SELECT * FROM table_scenes WHERE id = ?', live[0]);
    if (dest) for (const t of db.all('SELECT * FROM table_tokens WHERE scene_id = ? AND npc = 0 ORDER BY rowid', s.id)) relocate(g, t, dest);
    db.run('DELETE FROM table_scenes WHERE id = ?', s.id); S.dropSceneRefs(g, [s.id]);
    hub.publish(g.id, 'scene', (sub) => (sub.role === 'gm' ? { kind: 'removed', sceneId: s.id } : null));
    return { ok: true };
  }));
  // fog: {cells:[bool x640]} | {op:'all',value} | {op:'set',cells:[[x,y]...],value}
  r.put('/api/games/:id/table/scenes/:sid/fog', { auth: 'user', pre: P.gm, schema: v.obj({ cells: v.opt(v.json({ maxBytes: Math.max(12000, MAX_DIM * MAX_DIM * 12) })), op: v.opt(v.oneOf(['all', 'set'])), value: v.opt(v.bool()) }) }, (ctx) => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid); const b = ctx.body;
    const { cols: COLS, rows: ROWS } = dimsOf(s); const FOG_LEN = COLS * ROWS;
    let fog;
    if (b.op === 'all') { if (b.value === undefined) throw E.badRequest('Say whether to fog or clear.', [{ field: 'value', message: 'is required' }]); fog = (b.value ? '1' : '0').repeat(FOG_LEN); }
    else if (b.op === 'set') {
      if (!Array.isArray(b.cells) || b.value === undefined) throw E.badRequest('Give cells [[x,y],...] and a value.', [{ field: 'cells', message: 'must be a list of [x,y] pairs' }]);
      const arr = s.fog.split('');
      for (const c of b.cells) { if (!Array.isArray(c) || c.length !== 2 || !Number.isInteger(c[0]) || !Number.isInteger(c[1]) || c[0] < 0 || c[0] >= COLS || c[1] < 0 || c[1] >= ROWS) throw E.badRequest('A cell is outside the grid.', [{ field: 'cells', message: `x 0..${COLS - 1}, y 0..${ROWS - 1}` }]); arr[c[1] * COLS + c[0]] = b.value ? '1' : '0'; }
      fog = arr.join('');
    } else {
      if (!Array.isArray(b.cells) || b.cells.length !== FOG_LEN || b.cells.some((x) => typeof x !== 'boolean')) throw E.badRequest(`cells must be ${FOG_LEN} booleans.`, [{ field: 'cells', message: `must be ${FOG_LEN} booleans` }]);
      fog = b.cells.map((x) => (x ? '1' : '0')).join('');
    }
    db.run('UPDATE table_scenes SET fog = ? WHERE id = ?', fog, s.id);
    // Fog decides which NPC tokens players may know about, so everyone refetches their own filtered view.
    hub.publish(g.id, 'scene', (sub) => ({ kind: 'fog', sceneId: s.id, fog }));
    hub.publish(g.id, 'scene', (sub) => (sub.role === 'gm' ? null : { kind: 'tokens', sceneId: s.id }));
    return { ok: true };
  });
  r.post('/api/games/:id/table/scenes/:sid/marks', { auth: 'user', pre: P.write, schema: markSchema }, (ctx) => {
    const { g, role } = T(ctx); const s = sceneOr404(g, ctx.params.sid);
    if (role !== 'gm' && !tableRules(g).draw) throw E.forbidden('The GM has turned off drawing on the map for players.', 'drawing_off');
    const marks = parseJson(s.marks, []);
    const mark = { id: newId('mk'), ...ctx.body, by: ctx.user.displayName, byId: ctx.user.id };
    marks.push(mark);
    db.run('UPDATE table_scenes SET marks = ? WHERE id = ?', jstr(marks.slice(-MAX.marks)), s.id);
    hub.publish(g.id, 'scene', { kind: 'marks', sceneId: s.id, mark });
    return { mark };
  });
  r.del('/api/games/:id/table/scenes/:sid/marks/:mid', { auth: 'user', pre: P.write }, (ctx) => {
    const { g, role } = T(ctx); const s = sceneOr404(g, ctx.params.sid);
    const marks = parseJson(s.marks, []); const mk = marks.find((x) => x.id === ctx.params.mid);
    if (!mk) throw E.notFound('No such mark.');
    if (role !== 'gm' && mk.byId !== ctx.user.id) throw E.forbidden('Only the GM or the author can erase that.', 'forbidden');
    db.run('UPDATE table_scenes SET marks = ? WHERE id = ?', jstr(marks.filter((x) => x.id !== mk.id)), s.id);
    hub.publish(g.id, 'scene', { kind: 'marks', sceneId: s.id, removed: mk.id });
    return { ok: true };
  });
  r.del('/api/games/:id/table/scenes/:sid/marks', { auth: 'user', pre: P.gm }, (ctx) => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid);
    db.run("UPDATE table_scenes SET marks = '[]' WHERE id = ?", s.id);
    hub.publish(g.id, 'scene', { kind: 'marks', sceneId: s.id, cleared: true });
    return { ok: true };
  });
  // load zones: moving a token into one asks the GM whether to send it to the linked scene
  r.post('/api/games/:id/table/scenes/:sid/zones', { auth: 'user', pre: P.gm, schema: v.obj({ x: v.num({ min: 0, max: MAX_PX }), y: v.num({ min: 0, max: MAX_PX }), w: v.num({ min: 1, max: MAX_PX }), h: v.num({ min: 1, max: MAX_PX }), to: v.str({ min: 1, max: 60 }), label: v.str({ max: 40 }) }) }, (ctx) => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid); sceneOr404(g, ctx.body.to);
    const zones = parseJson(s.zones, []);
    if (zones.length >= MAX.zones) throw E.conflict(`A scene can keep ${MAX.zones} zones.`, 'limit_reached');
    const zone = { id: newId('zn'), ...ctx.body };
    db.run('UPDATE table_scenes SET zones = ? WHERE id = ?', jstr([...zones, zone]), s.id);
    hub.publish(g.id, 'scene', (sub) => (sub.role === 'gm' ? { kind: 'zones', sceneId: s.id, zones: [...zones, zone] } : null));
    return { zone };
  });
  r.del('/api/games/:id/table/scenes/:sid/zones/:zid', { auth: 'user', pre: P.gm }, (ctx) => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid); const zones = parseJson(s.zones, []);
    if (!zones.some((z) => z.id === ctx.params.zid)) throw E.notFound('No such zone.');
    db.run('UPDATE table_scenes SET zones = ? WHERE id = ?', jstr(zones.filter((z) => z.id !== ctx.params.zid)), s.id);
    return { ok: true };
  });
  r.post('/api/games/:id/table/scenes/:sid/saves', { auth: 'user', pre: P.gm, schema: v.obj({ name: v.str({ min: 1, max: 40 }) }) }, (ctx) => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid);
    const saves = pushSave(s, ctx.body.name);
    db.run('UPDATE table_scenes SET saves = ? WHERE id = ?', jstr(saves), s.id);
    const last = saves[saves.length - 1];
    return { save: { id: last.id, name: last.name, at: last.at } };
  });
  r.post('/api/games/:id/table/scenes/:sid/saves/:vid/restore', { auth: 'user', pre: P.gm }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid);
    const sv = parseJson(s.saves, []).find((x) => x.id === ctx.params.vid);
    if (!sv) throw E.notFound('No such save.');
    const saves = pushSave(s, 'Auto-save before restore');
    db.run('DELETE FROM table_tokens WHERE scene_id = ? AND npc = 1', s.id);
    for (const t of sv.snap.tokens) db.run('INSERT INTO table_tokens (id, scene_id, game_id, name, x, y, r, color, npc, hidden, hp, max, asset_id, ib, status) VALUES (?,?,?,?,?,?,?,?,1,?,?,?,?,?,?)', newId('tok'), s.id, g.id, t.name, t.x, t.y, t.r, t.color, t.hidden, t.hp, t.max, t.asset_id, t.ib, t.status);
    // A save keeps the map size it was made at (older saves are 32 by 20), so its fog always fits.
    const cols = sv.snap.cols || DEFAULT_COLS; const rows = sv.snap.rows || DEFAULT_ROWS; const W = cols * s.cell; const H = rows * s.cell;
    const fog = String(sv.snap.fog || '').length === cols * rows ? sv.snap.fog : resizeFog(sv.snap.fog, cols, rows, cols, rows);
    const sp = parseJson(s.spawn, null);
    db.run('UPDATE table_scenes SET cols = ?, rows = ?, fog = ?, marks = ?, saves = ?, spawn = ? WHERE id = ?', cols, rows, fog, jstr(sv.snap.marks), jstr(saves), sp ? jstr({ x: Math.min(sp.x, W), y: Math.min(sp.y, H) }) : null, s.id);
    db.run('UPDATE table_tokens SET x = MIN(x, ?), y = MIN(y, ?) WHERE scene_id = ?', W, H, s.id);
    scenePush(g, s, 'saves');
    return { ok: true };
  }));
  r.del('/api/games/:id/table/scenes/:sid/saves/:vid', { auth: 'user', pre: P.gm }, (ctx) => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid); const saves = parseJson(s.saves, []);
    if (!saves.some((x) => x.id === ctx.params.vid)) throw E.notFound('No such save.');
    db.run('UPDATE table_scenes SET saves = ? WHERE id = ?', jstr(saves.filter((x) => x.id !== ctx.params.vid)), s.id);
    return { ok: true };
  });
  // live / split / recombine. split and recombine bump the epoch so chat history of the old arrangement stays under History.
  r.post('/api/games/:id/table/live', { auth: 'user', pre: P.gm, schema: v.obj({ action: v.oneOf(['golive', 'split', 'recombine', 'master']), sceneId: v.opt(v.str({ max: 60 })), replace: v.opt(v.str({ max: 60 })), keep: v.opt(v.str({ max: 60 })) }) }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const st = ensureState(g); const b = ctx.body; let ids = liveIds(st); let split = !!st.split; let epoch = st.epoch; let master = st.master;
    if (b.action === 'master') {   // v0.5.4: which live scene the sub-scene belongs to
      if (!b.sceneId || !ids.includes(b.sceneId)) throw E.badRequest('The master scene must be one of the live scenes.', [{ field: 'sceneId', message: 'is not live' }]);
      master = b.sceneId;
    } else if (b.action === 'golive') {
      if (!b.sceneId) throw E.badRequest('Choose a scene.', [{ field: 'sceneId', message: 'is required' }]);
      sceneOr404(g, b.sceneId);
      if (ids.includes(b.sceneId)) throw E.conflict('That scene is already live.', 'conflict');
      if (ids.length >= 2) { if (!b.replace || !ids.includes(b.replace)) throw E.conflict('Two scenes are live. Say which one to replace.', 'conflict'); ids = ids.map((i) => (i === b.replace ? b.sceneId : i)); }
      else if (split) ids = [...ids, b.sceneId]; else ids = [b.sceneId];
      // Players standing in a scene that stops being live follow the party into the new one (a player token never sits in a scene nobody is playing).
      const left = liveIds(st).filter((i) => !ids.includes(i)); const dest = sceneOr404(g, b.sceneId);
      for (const sid of left) for (const t of db.all('SELECT * FROM table_tokens WHERE scene_id = ? AND npc = 0 ORDER BY rowid', sid)) relocate(g, t, dest);
    } else if (b.action === 'split') {
      if (split || ids.length >= 2) throw E.conflict('The table is already split.', 'conflict');
      if (!b.sceneId) throw E.badRequest('Choose the second scene.', [{ field: 'sceneId', message: 'is required' }]);
      sceneOr404(g, b.sceneId);
      if (ids.includes(b.sceneId)) throw E.conflict('That scene is already live.', 'conflict');
      ids = [...ids, b.sceneId]; split = true; epoch += 1;
    } else {
      if (!split) throw E.conflict('The table is not split.', 'conflict');
      if (!b.keep || !ids.includes(b.keep)) throw E.badRequest('Choose which live scene to keep.', [{ field: 'keep', message: 'must be one of the live scenes' }]);
      // Players in the dropped scene follow into the kept scene.
      for (const dropped of ids.filter((i) => i !== b.keep)) db.run('UPDATE table_tokens SET scene_id = ? WHERE scene_id = ? AND npc = 0', b.keep, dropped);
      ids = [b.keep]; split = false; epoch += 1;
    }
    if (!ids.includes(master)) master = ids[0] || null;
    db.run('UPDATE table_state SET live = ?, split = ?, epoch = ?, master = ? WHERE game_id = ?', jstr(ids), split ? 1 : 0, epoch, master, g.id);
    if (S.sweepStale) S.sweepStale(g);   // v0.5.5: scenes of an expedition that is no longer active go once nobody is in them
    hub.publish(g.id, 'live', { live: ids, split, epoch, master });
    return { live: ids, split, epoch, master };
  }));
  app.onSessionChange = (g, action) => {
    ensureState(g);
    if (action === 'start') system(g, 'The session has started.');
    else if (action === 'pause') system(g, 'The session is paused.');
    else if (action === 'resume') system(g, 'The session resumed.');
    else if (action === 'stop') system(g, 'The session has ended.');
  };
}
