// The world map (v0.3.5, reshaped in v0.3.9): a live board kept by staff, apart from any game table. Staff keep the world map, the
// regional maps, their landmarks and the fog of unknown regions. A player shares where their own living character is from the
// character sheet and chooses who may see it (only me, friends and party, or everyone). Nothing a GM does at a table moves a marker.
// What one person may see is decided here, on the server, on every request. Positions are 0 to 1000 on both axes of a map.
import { v } from '../lib/validate.js';
import { E } from '../lib/http.js';
import { newId, iso, parseJson, jstr } from '../lib/util.js';
import crypto from 'node:crypto';
import { getUserPub, isBlocked, isFriend, audit } from '../common.js';
import { maskPng } from '../lib/pngmask.js';

export const VISIBILITY = ['private', 'friends', 'public'];
export const SHROUD = 'Shrouded Territory';
const THEMES = ['parchment', 'forest', 'marsh', 'cavern', 'coast', 'ice', 'ruins', 'desert', 'night'];
const coord = () => v.num({ min: 0, max: 1000 });
// Fog of unknown regions (v0.3.8): every map is covered by a FOG by FOG grid over its 0 to 1000 space. '1' is covered. Staff paint it.
export const FOG = 40;
// v0.5.19 sightings: a pin any signed-in player drops on a world map. It stays 48 hours, everyone sees it, and it leaves early once
// enough other players say it is no longer there. Staff set how many votes that takes.
export const SIGHT_HOURS = 48, SIGHT_MAX = 3, SIGHT_VOTES = 5;
const FOG_LEN = FOG * FOG;
const fogOf = (text) => (typeof text === 'string' && text.length === FOG_LEN ? text : '0'.repeat(FOG_LEN));
const cellOf = (n) => Math.max(0, Math.min(FOG - 1, Math.floor((Number(n) || 0) / (1000 / FOG))));
/** True when the point (0 to 1000 on both axes) is under that map's fog. */
export const fogged = (fog, x, y) => fogOf(fog)[cellOf(y) * FOG + cellOf(x)] === '1';
const slugOf = (s) => String(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export function register(app) {
  const r = app.router; const db = app.db; const now = () => app.clock.now();
  const mapAsset = (id) => { if (!id) return; const a = db.get('SELECT purpose, content_type FROM assets WHERE id = ?', id); if (!a || (a.purpose !== 'map' && a.purpose !== 'worldmap')) throw E.badRequest('Upload the map picture first (purpose "map").', [{ field: 'bgAssetId', message: 'not an uploaded map picture' }]);
    // Animated backgrounds are for table scenes only: the world map's fog is painted into a still picture.
    if (a.content_type === 'video/mp4') throw E.badRequest('The world map needs a still picture, not a video.', [{ field: 'bgAssetId', message: 'must be a picture' }]); };
  // v0.5.10: more than one world map. 'default' is the first and always exists (even before anything is saved); the others are rows
  // beside it. Every regional map belongs to one world map, and it is that world map's fog that decides whether the region is known.
  const BLANK = { id: 'default', title: 'The world', theme: 'parchment', scale_label: '', announcement: '', version: 0, bg_asset_id: null, updated_at: 0 };
  const world = (id = 'default') => db.get('SELECT * FROM world_map_config WHERE id = ?', id || 'default') || (!id || id === 'default' ? BLANK : null);
  const worlds = () => { const rows = db.all('SELECT * FROM world_map_config ORDER BY (id != \'default\'), sort_order, rowid'); return rows.some((w) => w.id === 'default') ? rows : [BLANK, ...rows]; };
  const worldOr404 = (id) => { const w = world(id); if (!w) throw E.notFound('No such world map.'); return w; };
  /** Is this regional map under its own world map's fog? */
  const regionShrouded = (reg) => fogged((world(reg.world_id) || BLANK).fog, reg.world_x, reg.world_y);
  const whichOf = (w) => (!w.id || w.id === 'default' ? 'world' : w.id);
  // ---- map pictures. A player never gets the stored picture's address: only /api/world-map/image/..., which paints the fog into the
  // picture on the server. A picture that cannot be repainted (not a plain PNG) is not sent at all while any of its map is covered.
  const hash = (...parts) => crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 16);
  // v0.5.6: one cached repaint per (map, picture, fog state). The key names the map, so a change to that map's fog or picture throws
  // its old repaints away at once (dropMasks) instead of leaving them to age out; the fog's own hash in the key means a repaint can
  // never be served for a fog it was not painted with. Newest 12 kept, most recently used last.
  const maskCache = new Map();   // "mapId|assetId|fog hash" -> Buffer | null
  const dropMasks = (mapId) => { for (const k of [...maskCache.keys()]) if (k.startsWith(`${mapId}|`)) maskCache.delete(k); };
  function playerPicture(mapId, assetId, fog) {
    const a = db.get('SELECT content_type, data FROM assets WHERE id = ?', assetId); if (!a) return null;
    if (!fog.includes('1')) return { type: a.content_type, body: Buffer.from(a.data) };
    const key = `${mapId}|${assetId}|${hash(fog)}`;
    if (maskCache.has(key)) { const hit = maskCache.get(key); maskCache.delete(key); maskCache.set(key, hit); }
    else { maskCache.set(key, a.content_type === 'image/png' ? maskPng(Buffer.from(a.data), fog, FOG) : null);
      // newest 12, and never more than 96 MB of repaints in memory (a 4K map is large): the oldest go first, the one just made stays
      const bytes = () => [...maskCache.values()].reduce((n, b) => n + (b ? b.length : 0), 0);
      while (maskCache.size > 1 && (maskCache.size > 12 || bytes() > 96 * 1024 * 1024)) maskCache.delete(maskCache.keys().next().value); }
    const body = maskCache.get(key); return body ? { type: 'image/png', body } : null;
  }
  app.worldMaskCache = { size: () => maskCache.size, keys: () => [...maskCache.keys()] };   // for the tests
  const picUrl = (which, assetId, fog, staff) => { if (!assetId) return null; if (!staff && !playerPicture(which, assetId, fogOf(fog))) return null; return `/api/world-map/image/${which}?v=${hash(assetId, staff ? 'staff' : fogOf(fog))}${staff ? '' : '&as=player'}`; };
  const worldOut = (w, staff = true) => ({ id: w.id || 'default', title: w.title, bgUrl: picUrl(whichOf(w), w.bg_asset_id, w.fog, staff), theme: w.theme, scaleLabel: w.scale_label, announcement: w.announcement, version: w.version, updatedAt: w.updated_at ? iso(w.updated_at) : null, fog: fogOf(w.fog) });
  const regionOut = (x, staff = true) => ({ id: x.id, worldId: x.world_id || 'default', slug: x.slug, name: x.name, parentRegion: x.parent_region, bgUrl: picUrl(x.id, x.bg_asset_id, x.fog, staff), theme: x.theme, worldX: x.world_x, worldY: x.world_y, description: x.description, statusUpdate: x.status_update, landmarks: parseJson(x.landmarks_json, []), sortOrder: x.sort_order, updatedAt: iso(x.updated_at), fog: fogOf(x.fog) });
  const regions = () => db.all('SELECT * FROM regional_maps ORDER BY sort_order, name');
  const regionOr404 = (id) => { const x = db.get('SELECT * FROM regional_maps WHERE id = ? OR slug = ?', id, id); if (!x) throw E.notFound('No such regional map.'); return x; };
  // Everyone with the world map open hears that something changed and asks again. The event says nothing about what changed.
  const announce = () => app.hub.publish('world', 'world_map', { at: now() });
  app.worldChanged = announce;

  // Turns "a region, and maybe a landmark or a typed label" into what is stored. A landmark gives the position; a typed label sits at the region's centre.
  function place(b, viewer) {
    if (!b.regionId) return { regionId: null, label: '', x: null, y: null };
    const reg = regionOr404(b.regionId); const staff = !!viewer && viewer.staff === 'admin';
    if (!staff && regionShrouded(reg)) throw E.notFound('No such regional map.');   // an unknown region does not exist to players
    const marks = parseJson(reg.landmarks_json, []).filter((m) => staff || (!fogged(reg.fog, m.x, m.y) && !m.hidden));
    const lm = b.landmarkId ? marks.find((m) => m.id === b.landmarkId) : null;
    if (b.landmarkId && !lm) throw E.badRequest('That landmark is not on this regional map.', [{ field: 'landmarkId', message: 'not found on that map' }]);
    // v0.4.0: staff decide which points of interest players may choose as a character's location.
    if (lm && !staff && lm.players === false) throw E.badRequest('Characters cannot be placed at that point. Choose another.', [{ field: 'landmarkId', message: 'not open to players' }]);
    const out = { regionId: reg.id, label: lm ? lm.name : (b.locationLabel || ''), x: lm ? lm.x : (b.x ?? 500), y: lm ? lm.y : (b.y ?? 500) };
    if (!staff && fogged(reg.fog, out.x, out.y)) throw E.badRequest('That part of the map is not known yet. Choose a place outside the fog.', [{ field: 'x', message: 'under the fog' }]);
    return out;
  }
  const placeFields = { regionId: v.nul(v.str({ min: 1, max: 60 })), landmarkId: v.nul(v.str({ max: 60 })), locationLabel: v.str({ max: 80 }), x: coord(), y: coord() };

  // ---------------------------------------------------------------- what each viewer may see
  // Another person's living character follows the owner's choice on the sheet: only me, friends and party (a friend, or someone at one
  // of the same tables), or everyone on the world map. A block either way always hides it.
  const sharesTable = (a, b) => !!db.get('SELECT 1 AS x FROM game_members m JOIN game_members n ON n.game_id = m.game_id AND n.user_id = ? WHERE m.user_id = ? LIMIT 1', a, b);
  const maySeeCharacter = (viewer, c) => {
    if (viewer && viewer.id === c.owner_id) return true;
    const vis = VISIBILITY.includes(c.world_visibility) ? c.world_visibility : 'private';
    if (vis === 'private') return false;
    if (viewer && isBlocked(db, viewer.id, c.owner_id)) return false;
    if (vis === 'public') return true;
    return !!viewer && (isFriend(db, viewer.id, c.owner_id) || sharesTable(viewer.id, c.owner_id));
  };
  /** How the viewer stands to a character they are allowed to see: mine, friend, party (shares a table) or public. */
  const relOf = (viewer, c, memo) => {
    if (viewer && viewer.id === c.owner_id) return 'mine';
    if (viewer) { if (!memo.has(c.owner_id)) memo.set(c.owner_id, isFriend(db, viewer.id, c.owner_id) ? 'friend' : sharesTable(viewer.id, c.owner_id) ? 'party' : ''); if (memo.get(c.owner_id)) return memo.get(c.owner_id); }
    return 'public';   // anyone else is seen only because the owner set the location to public
  };
  // ---- sightings (v0.5.19)
  const HOUR = 3600000;
  const votesNeeded = () => { const r = db.get("SELECT value FROM world_settings WHERE key = 'sighting_votes'"); const n = r ? Number(r.value) : SIGHT_VOTES; return Number.isInteger(n) && n >= 2 && n <= 50 ? n : SIGHT_VOTES; };
  const sweepSightings = () => { db.run('DELETE FROM world_sightings WHERE created_at <= ?', now() - SIGHT_HOURS * HOUR); };
  const votesOf = (id) => db.get('SELECT COUNT(*) AS n FROM world_sighting_votes WHERE sighting_id = ?', id).n;
  /** May this viewer see this sighting? The owner always; staff always; otherwise not across a block, and not under the world map's fog. */
  const maySeeSighting = (viewer, staff, s, w) => (!!viewer && viewer.id === s.owner_id) || staff || (!(viewer && isBlocked(db, viewer.id, s.owner_id)) && !fogged(w.fog, s.x, s.y));
  const sightingOut = (viewer, s, need) => { const mine = !!viewer && viewer.id === s.owner_id; const o = getUserPub(db, s.owner_id);
    return { id: s.id, x: s.x, y: s.y, text: s.text, mine, by: o ? o.displayName : '', hoursLeft: Math.max(1, Math.ceil((s.created_at + SIGHT_HOURS * HOUR - now()) / HOUR)), votes: votesOf(s.id), votesToClear: need,
      voted: !!viewer && !!db.get('SELECT 1 AS x FROM world_sighting_votes WHERE sighting_id = ? AND user_id = ?', s.id, viewer.id), canVote: !!viewer && !mine, canRemove: mine || (!!viewer && viewer.staff === 'admin') }; };
  // A game the death happened in: a public game to anyone, any other only to its members.
  const maySeeGame = (viewer, g) => g.vis === 'public' || (!!viewer && !!db.get('SELECT 1 AS x FROM game_members WHERE game_id = ? AND user_id = ?', g.id, viewer.id));
  // A memorial: the owner always. Otherwise the owner must allow it, no block either way, and the viewer must have been able to see
  // the game it happened in (its members if it was not public). A death outside any game is shown to friends only.
  function maySeeMemorial(viewer, c) {
    if (viewer && viewer.id === c.owner_id) return true;
    if (!c.show_memorial || !viewer || isBlocked(db, viewer.id, c.owner_id)) return false;
    if (c.death_game_id) { const g = db.get('SELECT id, vis FROM games WHERE id = ?', c.death_game_id); if (g) return maySeeGame(viewer, g) || isFriend(db, viewer.id, c.owner_id); }
    return isFriend(db, viewer.id, c.owner_id);
  }
  // Staff see everything. An admin may ask for the player's view (?as=player) to check their own fog.
  const isStaff = (ctx) => !!ctx.user && ctx.user.staff === 'admin' && ctx.query.as !== 'player';
  /** Where a character is, as its owner may be told: a place that has since been covered reads "Shrouded Territory" and names nothing. */
  function ownLocation(c) {
    const base = { regionId: c.world_region_id || null, locationLabel: c.world_location_label || '', x: c.world_x ?? null, y: c.world_y ?? null, note: c.world_status_note || '', sharedAt: c.world_updated_at ? iso(c.world_updated_at) : null, visibility: VISIBILITY.includes(c.world_visibility) ? c.world_visibility : 'private', shrouded: false };
    if (!c.world_region_id) return base;
    const reg = db.get('SELECT * FROM regional_maps WHERE id = ?', c.world_region_id); if (!reg) return { ...base, regionId: null, locationLabel: '', x: null, y: null };
    if (regionShrouded(reg)) return { ...base, regionId: null, locationLabel: SHROUD, x: null, y: null, shrouded: true };
    if (fogged(reg.fog, c.world_x, c.world_y)) return { ...base, locationLabel: SHROUD, shrouded: true };
    return base;
  }
  app.worldLoc = ownLocation;
  r.get('/api/world-map', { auth: 'guest' }, (ctx) => {
    const viewer = ctx.user; const staff = isStaff(ctx); const w = world(String(ctx.query.map || 'default').slice(0, 60)) || world();
    // Fog of unknown regions: to everyone but staff, a region whose marker is under the world fog does not exist, and neither does anything in it;
    // inside a known region, whatever sits under that region's fog is left out. A person's own character stays, as "Shrouded Territory".
    const allRegs = regions(); const regs = staff ? allRegs : allRegs.filter((x) => !regionShrouded(x));
    const fogBy = new Map(regs.map((x) => [x.id, x.fog])); const hid = (regionId, x, y) => !staff && fogged(fogBy.get(regionId), x, y);
    const ids = new Set(regs.map((x) => x.id)); const everyRegion = new Set(allRegs.map((x) => x.id));
    const byName = new Map(regs.flatMap((x) => [[x.name.toLowerCase(), x.id], [x.slug, x.id]]));
    const characters = []; const memo = new Map();
    for (const c of db.all("SELECT * FROM characters WHERE life_status = 'alive' AND world_region_id IS NOT NULL LIMIT 4000")) {
      if (!everyRegion.has(c.world_region_id) || !maySeeCharacter(viewer, c)) continue;
      const mine = !!viewer && c.owner_id === viewer.id; const covered = !ids.has(c.world_region_id) || hid(c.world_region_id, c.world_x, c.world_y);
      if (covered && !mine) continue;
      const loc = covered ? ownLocation(c) : null;
      characters.push({ id: c.id, name: c.name, owner: getUserPub(db, c.owner_id), mine, regionId: loc ? loc.regionId : c.world_region_id, locationLabel: loc ? loc.locationLabel : c.world_location_label, x: loc ? loc.x : c.world_x, y: loc ? loc.y : c.world_y, note: c.world_status_note, sharedAt: c.world_updated_at ? iso(c.world_updated_at) : null, visibility: mine || staff ? (VISIBILITY.includes(c.world_visibility) ? c.world_visibility : 'private') : undefined, shrouded: !!loc, rel: relOf(viewer, c, memo) });
    }
    // v0.5.19: staff give an NPC a hometown and, while the NPC is away from it, a last seen region. Without a staff setting the hometown
    // is the region named on the NPC's entry. regionId is where the NPC is now: the last seen region, else the hometown.
    const anyName = new Map(allRegs.flatMap((x) => [[x.name.toLowerCase(), x.id], [x.slug, x.id]]));
    const places = new Map(db.all('SELECT * FROM world_npc_places').map((p) => [p.entry_id, p]));
    const npcs = db.all("SELECT * FROM approved_entries WHERE kind = 'NPC' ORDER BY approved_at DESC LIMIT 500").map((e) => { const d = parseJson(e.data, {}); const p = places.get(e.id);
      const entryReg = anyName.get(String(e.region || '').toLowerCase()) || null;
      const home = p && p.home_region_id && everyRegion.has(p.home_region_id) ? p.home_region_id : p ? null : entryReg; const seen = p && p.seen_region_id && everyRegion.has(p.seen_region_id) && p.seen_region_id !== home ? p.seen_region_id : null;
      const at = seen || home;
      return { id: e.id, name: e.name, regionId: at, homeRegionId: home, seenRegionId: seen, away: !!seen, region: at && at !== entryReg ? (allRegs.find((x) => x.id === at) || {}).name || '' : e.region, locationLabel: at === entryReg ? (d.location || '') : '', status: d.locationStatus || '', note: d.locationNotes || '', entryRegion: entryReg, placed: !!p }; }).filter((n) => n.regionId || n.locationLabel);
    // An NPC whose region is unknown, or whose landmark is under the fog, is left out. A hometown the viewer may not know of is not named.
    const hiddenNames = new Set(allRegs.filter((x) => !ids.has(x.id)).flatMap((x) => [x.name.toLowerCase(), x.slug]));
    const lmFog = (n) => { if (staff || !n.regionId || !n.locationLabel) return false; const reg = regs.find((x) => x.id === n.regionId); const lm = reg && parseJson(reg.landmarks_json, []).find((l) => l.name.toLowerCase() === String(n.locationLabel).toLowerCase()); return !!lm && fogged(reg.fog, lm.x, lm.y); };
    const npcsOut = npcs.filter((n) => (n.regionId ? ids.has(n.regionId) : !hiddenNames.has(String(n.region || '').toLowerCase())) && !lmFog(n))
      .map(({ entryRegion, placed, ...n }) => ({ ...n, homeRegionId: n.homeRegionId && ids.has(n.homeRegionId) ? n.homeRegionId : null, ...(staff ? { placed } : {}) }));
    sweepSightings(); const need = votesNeeded(); const wid = w.id || 'default';
    const sightings = db.all('SELECT * FROM world_sightings WHERE world_id = ? ORDER BY created_at DESC LIMIT 400', wid).filter((s) => maySeeSighting(viewer, staff, s, w)).map((s) => sightingOut(viewer, s, need));
    const memorials = db.all("SELECT * FROM characters WHERE life_status = 'dead' AND death_region_id IS NOT NULL LIMIT 2000").filter((c) => ids.has(c.death_region_id) && maySeeMemorial(viewer, c) && ((viewer && c.owner_id === viewer.id) || !hid(c.death_region_id, c.death_x, c.death_y)))
      .map((c) => ({ id: c.id, name: c.name, owner: getUserPub(db, c.owner_id), mine: !!viewer && c.owner_id === viewer.id, regionId: c.death_region_id, locationLabel: c.death_location_label, x: c.death_x, y: c.death_y, diedAt: iso(c.died_at), cause: c.death_cause }));
    const regionsOut = regs.map((x) => regionOut(x, staff)).map((x) => (staff ? x : { ...x, landmarks: x.landmarks.filter((l) => !fogged(x.fog, l.x, l.y) && !l.hidden) }));
    return { worlds: worlds().map((x) => ({ id: x.id || 'default', title: x.title })), world: worldOut(w, staff), regions: regionsOut, characters, npcs: npcsOut, memorials, sightings, sightingRules: { hours: SIGHT_HOURS, max: SIGHT_MAX, votesToClear: need }, signedIn: !!viewer, canEdit: !!viewer && viewer.staff === 'admin', preview: !!viewer && viewer.staff === 'admin' && !staff, fogGrid: FOG };
  });
  // The picture of a map. Staff get the stored picture; everyone else gets it with the fog painted in on the server, or nothing.
  r.get('/api/world-map/image/:which', { auth: 'guest' }, (ctx) => {
    const staff = isStaff(ctx); const which = ctx.params.which;
    const w = which === 'world' ? world() : db.get('SELECT * FROM world_map_config WHERE id = ?', which) || null;   // a world map, by 'world' or its id
    const reg = w ? null : db.get('SELECT * FROM regional_maps WHERE id = ?', which);
    if (!w && (!reg || (!staff && regionShrouded(reg)))) throw E.notFound('No such picture.');
    const assetId = reg ? reg.bg_asset_id : w.bg_asset_id; const fog = fogOf(reg ? reg.fog : w.fog);
    const a = assetId ? db.get('SELECT content_type, data FROM assets WHERE id = ?', assetId) : null;
    const pic = !a ? null : staff ? { type: a.content_type, body: Buffer.from(a.data) } : playerPicture(which, assetId, fog);
    if (!pic) throw E.notFound('No such picture.');
    const current = ctx.query.v === hash(assetId, staff ? 'staff' : fog);
    ctx.res.writeHead(200, { 'Content-Type': pic.type, 'Content-Length': pic.body.length, 'Cache-Control': current ? 'private, max-age=31536000, immutable' : 'private, no-cache', Vary: 'Cookie', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff' });
    ctx.res.end(pic.body);
  });
  // The live channel of the world map page. It only ever says "something changed"; the page then asks again and gets its own view.
  r.add('GET', '/api/world-map/events', { auth: 'guest', sse: true }, (ctx) => {
    let open = 0; for (const set of app.hub.games.values()) open += set.size;
    if (open >= (app.config.maxStreams ?? 400)) throw E.conflict('The server has too many live connections right now. The map still refreshes by itself.', 'busy');
    ctx.req.socket.setTimeout(0); ctx.req.socket.setNoDelay(true);
    ctx.res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const sub = app.hub.subscribe('world', { userId: ctx.user ? ctx.user.id : null, role: 'world' }, ctx.res);
    app.hub.write(sub, 'hello', { at: now() });
  });

  // ---------------------------------------------------------------- staff: the maps themselves (reads are public above; every change is admin, like other shared content)
  r.patch('/api/staff/world-map', { auth: 'admin', schema: v.obj({ title: v.str({ min: 1, max: 80 }), bgAssetId: v.nul(v.str({ max: 60 })), theme: v.oneOf(THEMES), scaleLabel: v.str({ max: 60 }), announcement: v.str({ max: 1000, trim: false }), mapId: v.str({ min: 1, max: 60 }) }, { partial: true }) }, (ctx) => {
    const b = ctx.body; const w = worldOr404(b.mapId || 'default'); const wid = w.id || 'default'; mapAsset(b.bgAssetId);
    dropMasks(whichOf(w));
    db.run("INSERT INTO world_map_config (id, title, bg_asset_id, theme, scale_label, announcement, version, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title = excluded.title, bg_asset_id = excluded.bg_asset_id, theme = excluded.theme, scale_label = excluded.scale_label, announcement = excluded.announcement, version = excluded.version, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
      wid, b.title ?? w.title, b.bgAssetId === undefined ? w.bg_asset_id : b.bgAssetId, b.theme ?? w.theme, b.scaleLabel ?? w.scale_label, b.announcement ?? w.announcement, (w.version || 0) + 1, ctx.user.id, now());
    audit(app, ctx.user, 'Changed the world map', b.announcement ? 'with an update note' : '');
    const out = worldOut(world(wid)); announce();
    return { world: out };
  });
  // Another world map, and removing one. The first world map cannot be removed, and a world map is removed only when no regional map is on it.
  r.post('/api/staff/world-maps', { auth: 'admin', schema: v.obj({ title: v.str({ min: 1, max: 80 }) }) }, (ctx) => {
    if (db.get('SELECT COUNT(*) AS n FROM world_map_config').n >= 12) throw E.conflict('There can be up to 12 world maps.', 'limit_reached');
    const id = newId('wm'); db.run("INSERT INTO world_map_config (id, title, theme, scale_label, announcement, version, sort_order, updated_by, updated_at) VALUES (?,?,'parchment','','',1,?,?,?)", id, ctx.body.title, db.get('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM world_map_config').n, ctx.user.id, now());
    audit(app, ctx.user, 'Added a world map', ctx.body.title); announce();
    return { world: worldOut(world(id)) };
  });
  r.del('/api/staff/world-maps/:id', { auth: 'admin' }, (ctx) => {
    const w = worldOr404(ctx.params.id); if (!w.id || w.id === 'default') throw E.conflict('The first world map cannot be removed.', 'conflict');
    if (db.get('SELECT 1 AS x FROM regional_maps WHERE world_id = ?', w.id)) throw E.conflict('Move or delete the regional maps on this world map first.', 'not_empty');
    dropMasks(w.id); db.run('DELETE FROM world_sightings WHERE world_id = ?', w.id); db.run('DELETE FROM world_map_config WHERE id = ?', w.id); audit(app, ctx.user, 'Removed a world map', w.title); announce();
    return { ok: true };
  });
  // Staff paint the fog of unknown regions: on the world map, or on one regional map. Cells are [column, row] on the FOG by FOG grid.
  r.put('/api/staff/world-map/fog', { auth: 'admin', schema: v.obj({ mapId: v.opt(v.str({ min: 1, max: 60 })), regionId: v.opt(v.nul(v.str({ min: 1, max: 60 }))), op: v.oneOf(['all', 'set']), value: v.bool(), cells: v.opt(v.arr(v.tuple([v.int({ min: 0, max: FOG - 1 }), v.int({ min: 0, max: FOG - 1 })]), { max: FOG * FOG })) }) }, (ctx) => db.tx(() => {
    const b = ctx.body; const reg = b.regionId ? regionOr404(b.regionId) : null; const w = worldOr404(b.mapId || 'default'); const wid = w.id || 'default';
    let fog = fogOf(reg ? reg.fog : w.fog).split('');
    if (b.op === 'all') fog = fog.map(() => (b.value ? '1' : '0'));
    else { if (!b.cells || !b.cells.length) throw E.badRequest('Say which squares to change.', [{ field: 'cells', message: 'required' }]); for (const [cx, cy] of b.cells) fog[cy * FOG + cx] = b.value ? '1' : '0'; }
    const text = fog.join('');
    dropMasks(reg ? reg.id : whichOf(w));
    if (reg) db.run('UPDATE regional_maps SET fog = ?, updated_by = ?, updated_at = ? WHERE id = ?', text, ctx.user.id, now(), reg.id);
    else db.run("INSERT INTO world_map_config (id, fog, version, updated_by, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET fog = excluded.fog, version = excluded.version, updated_by = excluded.updated_by, updated_at = excluded.updated_at", wid, text, (w.version || 0) + 1, ctx.user.id, now());
    audit(app, ctx.user, b.value ? 'Covered part of a map with fog' : 'Revealed part of a map', reg ? reg.name : (w.title || 'World map'));
    announce();
    return { fog: text, covered: text.split('1').length - 1 };
  }));
  const landmark = v.obj({ id: v.opt(v.str({ max: 60 })), name: v.str({ min: 1, max: 60 }), kind: v.opt(v.str({ max: 30 })), x: coord(), y: coord(), note: v.opt(v.str({ max: 300 })),
    // v0.4.0: may players pick it as a character location; may GMs start an expedition there; kept hidden even where revealed.
    players: v.opt(v.bool()), expedition: v.opt(v.bool()), hidden: v.opt(v.bool()) });
  const regionFields = { name: v.str({ min: 1, max: 60 }), parentRegion: v.str({ max: 60 }), bgAssetId: v.nul(v.str({ max: 60 })), theme: v.oneOf(THEMES), worldX: coord(), worldY: coord(), description: v.str({ max: 2000, trim: false }), statusUpdate: v.str({ max: 1000, trim: false }), landmarks: v.arr(landmark, { max: 60 }), worldId: v.str({ min: 1, max: 60 }) };
  const marks = (list) => (list || []).map((m) => ({ id: m.id || newId('lm'), name: m.name, kind: m.kind || 'landmark', x: m.x, y: m.y, note: m.note || '', players: m.players !== false, expedition: !!m.expedition, hidden: !!m.hidden }));
  r.post('/api/staff/regional-maps', { auth: 'admin', schema: v.obj(Object.fromEntries(Object.entries(regionFields).map(([k, s]) => [k, k === 'name' ? s : v.opt(s)]))) }, (ctx) => {
    const b = ctx.body; mapAsset(b.bgAssetId); const wid = worldOr404(b.worldId || 'default').id || 'default';
    if (db.get('SELECT COUNT(*) AS n FROM regional_maps').n >= 60) throw E.conflict('There can be up to 60 regional maps.', 'limit_reached');
    let slug = slugOf(b.name) || 'region'; if (db.get('SELECT 1 AS x FROM regional_maps WHERE slug = ?', slug)) slug = `${slug}-${newId('r').slice(-4)}`;
    const id = newId('reg');
    db.run('INSERT INTO regional_maps (id, slug, name, parent_region, bg_asset_id, theme, world_x, world_y, description, status_update, landmarks_json, sort_order, updated_by, updated_at, world_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, slug, b.name, b.parentRegion || '', b.bgAssetId || null, b.theme || 'parchment', b.worldX ?? 500, b.worldY ?? 500, b.description || '', b.statusUpdate || '', jstr(marks(b.landmarks)), db.get('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM regional_maps').n, ctx.user.id, now(), wid);
    audit(app, ctx.user, 'Added a regional map', b.name); announce();
    return { region: regionOut(regionOr404(id)) };
  });
  r.patch('/api/staff/regional-maps/:id', { auth: 'admin', schema: v.obj(regionFields, { partial: true }) }, (ctx) => {
    const x = regionOr404(ctx.params.id); const b = ctx.body; mapAsset(b.bgAssetId);
    db.run('UPDATE regional_maps SET name = ?, parent_region = ?, bg_asset_id = ?, theme = ?, world_x = ?, world_y = ?, description = ?, status_update = ?, landmarks_json = ?, updated_by = ?, updated_at = ? WHERE id = ?',
      b.name ?? x.name, b.parentRegion ?? x.parent_region, b.bgAssetId === undefined ? x.bg_asset_id : b.bgAssetId, b.theme ?? x.theme, b.worldX ?? x.world_x, b.worldY ?? x.world_y, b.description ?? x.description, b.statusUpdate ?? x.status_update, b.landmarks ? jstr(marks(b.landmarks)) : x.landmarks_json, ctx.user.id, now(), x.id);
    if (b.worldId) db.run('UPDATE regional_maps SET world_id = ? WHERE id = ?', worldOr404(b.worldId).id || 'default', x.id);   // v0.5.10: move it to another world map
    dropMasks(x.id); audit(app, ctx.user, 'Changed a regional map', b.name ?? x.name); announce();
    return { region: regionOut(regionOr404(x.id)) };
  });
  r.post('/api/staff/regional-maps/order', { auth: 'admin', schema: v.obj({ ids: v.arr(v.str({ min: 1, max: 60 }), { max: 60 }) }) }, (ctx) => db.tx(() => {
    ctx.body.ids.forEach((id, i) => db.run('UPDATE regional_maps SET sort_order = ? WHERE id = ?', i + 1, id));
    announce();
    return { regions: regions().map(regionOut) };
  }));
  // Removing a regional map takes its pins off the map; nobody's character or game is otherwise touched. Memorials keep their words but lose their place.
  r.del('/api/staff/regional-maps/:id', { auth: 'admin' }, (ctx) => db.tx(() => {
    const x = regionOr404(ctx.params.id);
    db.run("UPDATE characters SET world_region_id = NULL, world_x = NULL, world_y = NULL WHERE world_region_id = ? AND life_status = 'alive'", x.id);
    db.run('UPDATE characters SET death_region_id = NULL WHERE death_region_id = ?', x.id);
    dropMasks(x.id);
    db.run('UPDATE world_npc_places SET home_region_id = NULL WHERE home_region_id = ?', x.id); db.run('UPDATE world_npc_places SET seen_region_id = NULL WHERE seen_region_id = ?', x.id);
    db.run('DELETE FROM regional_maps WHERE id = ?', x.id);
    audit(app, ctx.user, 'Removed a regional map', x.name); announce();
    return { ok: true };
  }));

  // ---------------------------------------------------------------- NPCs on the map (v0.5.19): staff set a hometown and, while away, where the NPC was last seen
  r.put('/api/staff/world-map/npcs/:id', { auth: 'admin', schema: v.obj({ homeRegionId: v.nul(v.str({ min: 1, max: 60 })), seenRegionId: v.nul(v.str({ min: 1, max: 60 })) }) }, (ctx) => {
    const e = db.get("SELECT id, name FROM approved_entries WHERE id = ? AND kind = 'NPC'", ctx.params.id); if (!e) throw E.notFound('No such NPC.');
    const home = ctx.body.homeRegionId ? regionOr404(ctx.body.homeRegionId).id : null; let seen = ctx.body.seenRegionId ? regionOr404(ctx.body.seenRegionId).id : null;
    if (seen && seen === home) seen = null;   // last seen in the hometown is simply "at home"
    db.run('INSERT INTO world_npc_places (entry_id, home_region_id, seen_region_id, updated_by, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(entry_id) DO UPDATE SET home_region_id = excluded.home_region_id, seen_region_id = excluded.seen_region_id, updated_by = excluded.updated_by, updated_at = excluded.updated_at', e.id, home, seen, ctx.user.id, now());
    audit(app, ctx.user, 'Placed an NPC on the world map', e.name); announce();
    return { npc: { id: e.id, homeRegionId: home, seenRegionId: seen, away: !!seen } };
  });

  // ---------------------------------------------------------------- sightings (v0.5.19)
  const sightingFor = (ctx) => { sweepSightings(); const s = db.get('SELECT * FROM world_sightings WHERE id = ?', ctx.params.id); const w = s ? world(s.world_id) || BLANK : null;
    if (!s || !maySeeSighting(ctx.user, ctx.user.staff === 'admin', s, w)) throw E.notFound('No such sighting. It may have left the map already.'); return s; };
  r.post('/api/world-map/sightings', { auth: 'user', schema: v.obj({ mapId: v.opt(v.str({ min: 1, max: 60 })), x: coord(), y: coord(), text: v.str({ min: 1, max: 80 }) }) }, (ctx) => db.tx(() => {
    const b = ctx.body; const w = worldOr404(b.mapId || 'default'); sweepSightings();
    if (ctx.user.staff !== 'admin' && fogged(w.fog, b.x, b.y)) throw E.badRequest('That part of the map is not known yet. Choose a place outside the fog.', [{ field: 'x', message: 'under the fog' }]);
    if (db.get('SELECT COUNT(*) AS n FROM world_sightings WHERE owner_id = ?', ctx.user.id).n >= SIGHT_MAX) throw E.conflict(`You have ${SIGHT_MAX} sightings out. Remove one to drop another.`, 'limit_reached');
    const id = newId('sig'); db.run('INSERT INTO world_sightings (id, world_id, x, y, text, owner_id, created_at) VALUES (?,?,?,?,?,?,?)', id, w.id || 'default', b.x, b.y, b.text, ctx.user.id, now());
    announce();
    return { sighting: sightingOut(ctx.user, db.get('SELECT * FROM world_sightings WHERE id = ?', id), votesNeeded()) };
  }));
  // "It is no longer there": one vote each, never on your own sighting, and it can be taken back. At the staff's number the sighting leaves the map.
  r.put('/api/world-map/sightings/:id/vote', { auth: 'user', schema: v.obj({ gone: v.bool() }) }, (ctx) => db.tx(() => {
    const s = sightingFor(ctx); if (s.owner_id === ctx.user.id) throw E.conflict('This is your own sighting. Remove it instead.', 'own_sighting');
    if (ctx.body.gone) db.run('INSERT OR IGNORE INTO world_sighting_votes (sighting_id, user_id, at) VALUES (?,?,?)', s.id, ctx.user.id, now());
    else db.run('DELETE FROM world_sighting_votes WHERE sighting_id = ? AND user_id = ?', s.id, ctx.user.id);
    const need = votesNeeded(), votes = votesOf(s.id), cleared = votes >= need;
    if (cleared) db.run('DELETE FROM world_sightings WHERE id = ?', s.id);
    announce();
    return { cleared, votes, votesToClear: need };
  }));
  r.del('/api/world-map/sightings/:id', { auth: 'user' }, (ctx) => {
    const s = sightingFor(ctx); const admin = ctx.user.staff === 'admin';
    if (s.owner_id !== ctx.user.id && !admin) throw E.forbidden('Only the player who left a sighting, or staff, can remove it.', 'forbidden');
    db.run('DELETE FROM world_sightings WHERE id = ?', s.id); if (s.owner_id !== ctx.user.id) audit(app, ctx.user, 'Removed a sighting from the world map', s.text);
    announce();
    return { ok: true };
  });
  // Staff: how many votes clear a sighting early. Sightings that already have that many leave at once.
  r.patch('/api/staff/world-map/sightings', { auth: 'admin', schema: v.obj({ votesToClear: v.int({ min: 2, max: 50 }) }) }, (ctx) => db.tx(() => {
    const n = ctx.body.votesToClear; db.run("INSERT INTO world_settings (key, value) VALUES ('sighting_votes', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(n));
    const gone = db.all('SELECT s.id FROM world_sightings s WHERE (SELECT COUNT(*) FROM world_sighting_votes x WHERE x.sighting_id = s.id) >= ?', n);
    for (const g of gone) db.run('DELETE FROM world_sightings WHERE id = ?', g.id);
    audit(app, ctx.user, 'Set the votes that clear a sighting', String(n)); announce();
    return { votesToClear: n, cleared: gone.length };
  }));

  // ---------------------------------------------------------------- a player's character (v0.3.9: the only thing that puts a living marker on the map)
  r.patch('/api/characters/:id/world-location', { auth: 'user', schema: v.obj({ ...placeFields, note: v.str({ max: 200 }), visibility: v.oneOf(VISIBILITY), reshare: v.bool() }, { partial: true }) }, (ctx) => {
    const c = db.get('SELECT * FROM characters WHERE id = ? AND owner_id = ?', ctx.params.id, ctx.user.id);
    if (!c) throw E.notFound('No such character.');
    if (c.life_status === 'dead') throw E.conflict('That character has fallen and can no longer be changed.', 'character_dead');
    const b = ctx.body; const p = b.regionId !== undefined ? place(b, ctx.user) : { regionId: c.world_region_id, label: c.world_location_label, x: c.world_x, y: c.world_y };
    if (b.reshare && !p.regionId) throw E.badRequest('Place the character on the world map first.', [{ field: 'reshare', message: 'the character is not on the map' }]);
    const shared = b.regionId !== undefined || b.note !== undefined || b.reshare === true;
    db.run('UPDATE characters SET world_region_id = ?, world_location_label = ?, world_x = ?, world_y = ?, world_status_note = ?, world_visibility = ?, world_updated_at = ? WHERE id = ?', p.regionId, p.label, p.x, p.y, b.note ?? c.world_status_note, b.visibility ?? (VISIBILITY.includes(c.world_visibility) ? c.world_visibility : 'private'), shared ? now() : c.world_updated_at, c.id);
    announce();
    return { location: ownLocation(db.get('SELECT * FROM characters WHERE id = ?', c.id)) };
  });
  // The owner chooses whether their fallen character's marker shows. This is the one thing about a fallen character that can still change.
  r.patch('/api/characters/:id/memorial', { auth: 'user', schema: v.obj({ show: v.bool() }) }, (ctx) => {
    const c = db.get('SELECT * FROM characters WHERE id = ? AND owner_id = ?', ctx.params.id, ctx.user.id);
    if (!c) throw E.notFound('No such character.');
    db.run('UPDATE characters SET show_memorial = ? WHERE id = ?', ctx.body.show ? 1 : 0, c.id);
    return { showMemorial: ctx.body.show };
  });

  // ---------------------------------------------------------------- permanent death
  const deathBody = v.obj({ confirmName: v.str({ min: 1, max: 80 }), cause: v.opt(v.str({ max: 200 })), gameId: v.opt(v.str({ max: 60 })) });
  // Who may confirm: the character's owner, or the GM of a game the character is seated in. Typing the character's exact name is the confirmation.
  function confirmDeath(ctx, charId, gameId) {
    return db.tx(() => {
      const c = db.get('SELECT * FROM characters WHERE id = ?', charId);
      const seats = c ? db.all('SELECT m.game_id, g.gm_id FROM game_members m JOIN games g ON g.id = m.game_id WHERE m.character_id = ?', c.id) : [];
      const owner = !!c && c.owner_id === ctx.user.id; const gmOf = seats.filter((s) => s.gm_id === ctx.user.id).map((s) => s.game_id);
      if (!c || (!owner && !gmOf.length)) throw E.notFound('No such character.');
      if (gameId && !seats.some((s) => s.game_id === gameId)) throw E.badRequest('That character is not seated in that game.', [{ field: 'gameId', message: 'character is not seated there' }]);
      if (gameId && !owner && !gmOf.includes(gameId)) throw E.forbidden('Only the GM of that game or the character\'s owner can confirm this.', 'forbidden');
      if (c.life_status === 'dead') throw E.conflict('That character has already fallen.', 'character_dead');
      if (ctx.body.confirmName.trim() !== c.name.trim()) throw E.badRequest('Type the character\'s name exactly to confirm.', [{ field: 'confirmName', message: 'does not match the character\'s name' }]);
      const gid = gameId || (seats.length === 1 ? seats[0].game_id : (gmOf[0] || null));
      // Where it happened: wherever the character last shared from its sheet.
      const at = { r: c.world_region_id, l: c.world_location_label, x: c.world_x, y: c.world_y };
      db.run("UPDATE characters SET life_status = 'dead', died_at = ?, death_cause = ?, death_game_id = ?, death_region_id = ?, death_location_label = ?, death_x = ?, death_y = ?, world_region_id = NULL, world_x = NULL, world_y = NULL WHERE id = ?",
        now(), ctx.body.cause || '', gid, at.r || null, at.l || '', at.x ?? null, at.y ?? null, c.id);
      // Out of every game it sat in: tokens off the maps, the seat freed so the player can pick someone else.
      for (const s of seats) { const game = db.get('SELECT * FROM games WHERE id = ?', s.game_id); if (app.tableDeath) app.tableDeath(game, c, ctx.body.cause || ''); db.run("UPDATE game_members SET character_id = NULL, save_mode = 'new', save_pending = 0, ready = 0 WHERE game_id = ? AND character_id = ?", s.game_id, c.id); }
      announce();
      return { character: { id: c.id, name: c.name, lifeStatus: 'dead', diedAt: iso(now()) } };
    });
  }
  r.post('/api/characters/:id/confirm-death', { auth: 'user', schema: deathBody }, (ctx) => confirmDeath(ctx, ctx.params.id, ctx.body.gameId || null));
  r.post('/api/games/:id/table/characters/:cid/confirm-death', { auth: 'user', schema: deathBody }, (ctx) => confirmDeath(ctx, ctx.params.cid, ctx.params.id));
}
