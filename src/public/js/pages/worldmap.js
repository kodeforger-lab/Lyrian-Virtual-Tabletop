// pages/worldmap.js: the world map and the regional maps inside it (v0.3.5). Staff keep the maps; the server decides which pins each
// person may see. Everything on the map is also in the list beside it, so nothing depends on finding a small marker.
// Positions run from 0 to 1000 on both axes of whichever map is showing.
// v0.3.8: staff cover unknown regions with fog. The server leaves out whatever is under it; this page only draws the cover.
// v0.3.9: the map plots only what players share from their character sheets. The page listens on a live channel and asks again when
// told something changed (and once a minute as a fallback); both stop while the browser tab is hidden. Staff paint fog by dragging.
import { html, toast, confirmDialog, dialog, imgStyle, announce, GRADIENTS } from '../ui.js';
import { api } from '../api.js';
import { pageTitle } from '../components.js';
import { icon, named } from '../symbols.js';
import { cropUpload } from '../crop.js';

const LAYERS = [['regions', 'Regions and landmarks'], ['characters', 'Active characters'], ['npcs', 'NPC last known locations'], ['memorials', 'Fallen memorials']];
// v0.5.19: what the world map itself can show. Other players are never pins here: a town carries a count, and a mark when a friend is in it.
const WLAYERS = [['regions', 'Regions', 'Regions and landmarks'], ['mine', 'Mine', 'Your characters'], ['friends', 'Friends and party', 'Friends and party in a town'], ['npcs', 'NPCs', 'NPC last known locations'], ['memorials', 'Fallen', 'Fallen memorials'], ['sightings', 'Sightings', 'Sightings (kept 48 hours)']];
const infoOpen = { world: null, region: null };   // null: not chosen yet
const MARK = '/img/friend-mark.png';
const mark = (px) => html`<img class="wm-mark" src="${MARK}" alt="" width="${px}" height="${px}">`;
const clampN = (n) => Math.max(0, Math.min(1000, n));
const THEMES = ['parchment', 'forest', 'marsh', 'cavern', 'coast', 'ice', 'ruins', 'desert', 'night'];
const BRUSH = [[1, 'One square'], [3, '3 squares across'], [5, '5 squares across'], [7, '7 squares across'], [9, '9 squares across']];
const SHAPES = [['square', 'Square'], ['round', 'Round']];   // v0.4.0
const LMFLAGS = [['players', 'Players may pick it', true], ['expedition', 'Expedition point', false], ['hidden', 'Hidden from players', false]];
const ago = (isoTime) => { if (!isoTime) return ''; const m = Math.max(0, Math.round((Date.now() - Date.parse(isoTime)) / 60000)); return m < 1 ? 'shared just now' : m < 60 ? `shared ${m} min ago` : m < 1440 ? `shared ${Math.round(m / 60)} h ago` : `shared ${Math.round(m / 1440)} d ago`; };
/** The fog as one SVG path of row runs, so a fully covered map is 40 short segments and not 1,600 squares. */
function fogPath(fog, n) { let p = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (fog[y * n + x] !== '1') continue; let e = x; while (e + 1 < n && fog[y * n + e + 1] === '1') e++; p += `M${x} ${y}h${e - x + 1}v1h-${e - x + 1}z`; x = e; } return p; }
// One page instance is live at a time. The pointer and visibility listeners are added to the document once and hand over to it.
let live = null, wired = false;
function wire() {
  if (wired) return; wired = true;
  const on = (type, fn, opt) => document.addEventListener(type, (e) => { if (live) fn(e); }, opt);
  on('pointerdown', (e) => live.down(e)); on('pointermove', (e) => live.move(e)); on('pointerup', (e) => live.up(e)); on('pointercancel', () => live.cancel());
  on('visibilitychange', () => live.visible());
  on('keydown', (e) => live.key(e));
  addEventListener('hashchange', () => { if (live && !location.hash.startsWith('#/worldmap')) live.stop(); });
}
const pct = (n) => `${Math.max(0, Math.min(1000, Number(n) || 0)) / 10}%`;

export default function worldmap(ctx) {
  let pan = null;   // a drag in progress that moves the map
  // v0.5.18: the "On this map" panel over the map. v0.5.19: on the world map it starts closed (the map is the page); on a regional map it
  // still starts open on a wide screen.
  // The choice is kept while the page stays open (infoOpen, above), so flipping between maps does not undo it. While a player is choosing
  // where their character is, the list is what they need, so it starts open then.
  const scope = () => (slug() ? 'region' : 'world');
  // v0.5.19 world map: what is shown, what is picked (a town, an NPC or a sighting), the search words, placing a sighting, the phone's layer sheet
  let won = Object.fromEntries(WLAYERS.map(([k]) => [k, true])), sel = null, q = '', placing = false, sheet = false, panned = 0;
  let d = null, zoom = 1, on = Object.fromEntries(LAYERS.map(([k]) => [k, true])), edit = false, point = null, fogTool = 'off', brush = 3, shape = 'square', timer = 0, busy = false, asPlayer = false, es = null, deb = 0, stroke = null, kb = null;
  const slug = () => ctx.route.params.region || '';
  const info = () => infoOpen[scope()] ?? (scope() === 'region' ? window.innerWidth >= 900 : !!pick());
  const pick = () => { const m = /^character:(.+)$/.exec(ctx.route.query.pick || ''); return m ? { kind: 'character', id: m[1] } : null; };
  const staffView = () => !!d && d.canEdit && !d.preview;
  // v0.5.10: several world maps. Which one is open is in the address (?map=<id>), so Back and a shared link keep it.
  const mapId = () => String(ctx.route.query.map || 'default');
  const qsFor = (m) => { const q = [m && m !== 'default' ? `map=${encodeURIComponent(m)}` : '', ctx.route.query.pick ? `pick=${encodeURIComponent(ctx.route.query.pick)}` : ''].filter(Boolean).join('&'); return q ? `?${q}` : ''; };
  const qs = () => qsFor(mapId());
  const onWorld = (r) => (r.worldId || 'default') === d.world.id;
  // A map picture keeps its own shape. Its size is read once in the browser; until then the stage is 16 by 10.
  const shapes = new Map();
  const shapeOf = (url) => { if (!url) return 1.6; if (shapes.has(url)) return shapes.get(url) || 1.6; shapes.set(url, 0); const im = new Image(); im.onload = () => { if (im.naturalWidth && im.naturalHeight) { shapes.set(url, im.naturalWidth / im.naturalHeight); ctx.update(); } }; im.src = url; return 1.6; };
  const reg = () => (d && slug() ? d.regions.find((r) => r.slug === slug() || r.id === slug()) || null : null);
  const inReg = (list, r) => list.filter((x) => x.regionId === r.id);
  const refresh = async () => { const q = [mapId() !== 'default' ? `map=${encodeURIComponent(mapId())}` : '', asPlayer ? 'as=player' : ''].filter(Boolean).join('&'); d = await api.get('/api/world-map' + (q ? `?${q}` : '')); };
  const save = async (fn, ok) => { try { await fn(); await refresh(); if (ok) toast(ok); } catch (e) { toast(e.message, 'error'); } ctx.update(); };
  const pin = (cls, x, y, label, o = {}) => (o.mine ? html`<button type="button" class="wm-pin ${cls} mine" data-act="wmmine" data-id="${o.mine}" style="left:${pct(x)};top:${pct(y)}" data-testid="wm-pin-mine" title="${label}: re-share or move"><i aria-hidden="true"></i><b>${label}</b></button>` : html`<${o.href ? 'a' : 'span'} class="wm-pin ${cls}" ${o.href ? html`href="${o.href}"` : ''} style="left:${pct(x)};top:${pct(y)}" data-testid="wm-pin-${cls}" title="${label}"><i aria-hidden="true"></i><b>${label}</b></${o.href ? 'a' : 'span'}>`);
  const fogLayer = (fog) => { const n = d.fogGrid || 40, p = fogPath(fog || '', n); return p ? html`<svg class="wm-fog ${staffView() ? 'staff' : ''}" viewBox="0 0 ${n} ${n}" preserveAspectRatio="none" aria-hidden="true" data-testid="wm-fog"><path d="${p}"/></svg>` : ''; };
  const covered = (fog) => (fog || '').split('1').length - 1;
  const fogNote = (fog) => (covered(fog) ? html`<div class="sub" data-testid="wm-fog-note">Part of this map is not known yet. It is covered, and nothing under the cover is listed.</div>` : '');
  const fogTools = (fog) => html`<h3>Fog of unknown regions</h3><div class="sub">Choose Cover or Reveal, then click or drag across the map. The outline shows what the brush will change. Players are never sent what is under the fog. ${covered(fog)} of ${(d.fogGrid || 40) ** 2} squares are covered.</div>
    <div class="row"><label class="f" for="wm-fogtool">Clicking the map<select id="wm-fogtool" data-change="wmfogtool" data-testid="wm-fogtool">${[['off', 'Picks a position'], ['cover', 'Covers with fog'], ['reveal', 'Reveals']].map(([k, l]) => html`<option value="${k}" ${fogTool === k ? 'selected' : ''}>${l}</option>`)}</select></label>
    <label class="f" for="wm-brush">Brush<select id="wm-brush" data-change="wmbrush" data-testid="wm-brush">${BRUSH.map(([k, l]) => html`<option value="${k}" ${brush === k ? 'selected' : ''}>${l}</option>`)}</select></label>
    <label class="f" for="wm-shape">Brush shape<select id="wm-shape" data-change="wmshape" data-testid="wm-shape">${SHAPES.map(([k, l]) => html`<option value="${k}" ${shape === k ? 'selected' : ''}>${l}</option>`)}</select></label>
    <button type="button" class="pill sm" data-act="wmfogall" data-v="1" data-testid="wm-fog-all">Cover the whole map</button><button type="button" class="pill sm" data-act="wmfogall" data-v="0" data-testid="wm-fog-none">Reveal the whole map</button></div>`;
  const stage = (bgUrl, theme, pins, label, fog) => html`<div class="wm-scroll" tabindex="0" role="group" aria-label="${label}. Scroll to move around; everything shown is also listed beside the map." data-testid="wm-scroll"><div class="wm-stage" data-shape="${shapeOf(bgUrl).toFixed(3)}" style="aspect-ratio:${shapeOf(bgUrl)};width:calc(min(100cqw - 28px, (100cqh - 28px) * ${shapeOf(bgUrl)}) * ${zoom});${bgUrl ? imgStyle({ url: bgUrl }) : 'background-image:' + (GRADIENTS[theme] || GRADIENTS.forest)}" ${edit ? html`data-act="wmpoint"` : placing && !slug() ? html`data-act="wmdrop" data-placing="1"` : ''} ${edit && fogTool !== 'off' ? html`data-fog="${fogTool}" tabindex="0" aria-label="Map, ${fogTool === 'cover' ? 'covering with fog' : 'revealing'}. Arrow keys move the brush, Enter or Space ${fogTool === 'cover' ? 'covers' : 'reveals'} under it."` : ''} data-testid="wm-stage">${fogLayer(fog)}${pins}${edit && point ? html`<span class="wm-pin point" style="left:${pct(point.x)};top:${pct(point.y)}"><i aria-hidden="true"></i><b>New position</b></span>` : ''}</div></div>`;
  // v0.5.18: the map fills the page and its tools float over it, as on other live maps. zoomer: the zoom buttons, in a column at the right
  // edge. menu: the panel switch, and for staff Edit maps and Preview as Player, at the top right.
  const zoomer = () => html`<div class="wm-ov wm-zoomer" role="group" aria-label="Map zoom" data-testid="wm-zoomer"><button type="button" class="ib sm" data-act="wmzoom" data-v="1" ${zoom >= 4 ? 'disabled' : ''} ${named('Zoom in')}>${icon('zoomin')}</button><span class="sub" aria-live="polite" data-testid="wm-zoom">${Math.round(zoom * 100)}%</span><button type="button" class="ib sm" data-act="wmzoom" data-v="-1" ${zoom <= 1 ? 'disabled' : ''} ${named('Zoom out')}>${icon('zoomout')}</button><button type="button" class="ib sm" data-act="wmzoom" data-v="0" ${named('Fit the map')}>${icon('fit')}</button>${!slug() && d.signedIn ? html`<button type="button" class="ib sm" data-act="wmfindme" data-testid="wm-findme" ${named('Find my character')}>${icon('locate')}</button>` : ''}</div>`;
  const menu = () => html`<div class="wm-ov wm-menu row" data-testid="wm-menu"><button type="button" class="ib sm ${info() ? 'gold' : ''}" data-act="wminfo" aria-pressed="${info() ? 'true' : 'false'}" aria-expanded="${info() ? 'true' : 'false'}" data-testid="wm-info-toggle" ${named(info() ? 'Hide what is on this map' : 'Show what is on this map')}>${icon('layers')}</button>${staffView() ? html`<button type="button" class="pill sm ${edit ? 'gold' : ''}" data-act="wmedit" aria-pressed="${edit ? 'true' : 'false'}" data-testid="wm-edit">Edit maps</button>` : ''}${d.canEdit ? html`<label class="chk" for="wm-preview"><input type="checkbox" id="wm-preview" data-change="wmpreview" ${asPlayer ? 'checked' : ''} data-testid="wm-preview"> Preview as Player</label>` : ''}</div>`;
  /** The whole page: the map, and everything else floating over it. head: title and map picker; side: what is on the map; editCard: staff tools. */
  const full = (testid, head, stageHtml, fog, side, editCard, extra = '') => html`<div class="wm-full ${info() ? 'with-info' : ''} ${editCard ? 'editing' : ''} ${extra ? 'has-bar' : ''}" data-testid="${testid}">${stageHtml}
    <div class="wm-ov wm-head" data-testid="wm-head">${head}</div>${zoomer()}${menu()}
    ${info() ? html`<aside class="wm-ov wm-panel wm-infop" aria-label="On this map" data-testid="wm-info"><div class="row wm-panel-bar"><b class="grow">On this map</b><button type="button" class="ib sm" data-act="wminfo" data-testid="wm-info-close" ${named('Close this panel')}>${icon('close')}</button></div>${side}</aside>` : ''}
    ${editCard ? html`<aside class="wm-ov wm-panel wm-editp" aria-label="Edit maps" data-testid="wm-editp">${editCard}</aside>` : ''}
    ${covered(fog) ? html`<div class="wm-ov wm-note">${fogNote(fog)}</div>` : ''}${extra}</div>`;
  const layers = () => html`<fieldset class="hblist" data-testid="wm-layers"><legend>Show on the map</legend>${LAYERS.map(([k, label]) => html`<label class="chk" for="wm-l-${k}"><input type="checkbox" id="wm-l-${k}" data-change="wmlayer" data-k="${k}" ${on[k] ? 'checked' : ''}> ${label}</label>`)}</fieldset>`;
  const listOf = (title, rows, testid) => (rows.length ? html`<h3>${title}</h3><ul class="wm-list" data-testid="${testid}">${rows}</ul>` : '');
  const where = (x, r) => `${x.locationLabel || 'Somewhere'}${r ? '' : (() => { const rr = d.regions.find((q) => q.id === x.regionId); return rr ? `, ${rr.name}` : ''; })()}`;
  const pickBar = (p) => html`<div class="note" role="status" data-testid="wm-pick">Choosing where your character is. Open a regional map, then choose the region or one of its landmarks. <a href="#/sheet/${encodeURIComponent(p.id)}">Cancel</a></div>`;
  const mineBtn = (c) => (c.mine ? html` <button type="button" class="pill sm" data-act="wmmine" data-id="${c.id}" data-testid="wm-mine">Re-share / Move Here</button>` : '');
  const charRow = (c, r) => html`<li data-key="wc-${c.id}"><b>${c.name}</b> <span class="sub">${c.shrouded ? 'Shrouded Territory' : where(c, r)}${!c.shrouded && c.note ? `. ${c.note}` : ''}${c.mine ? ' · yours' : c.owner ? ` · ${c.owner.displayName}` : ''}${c.sharedAt ? ` · ${ago(c.sharedAt)}` : ''}</span>${mineBtn(c)}</li>`;
  const xy = (prefix, x, y) => html`<label class="f" for="${prefix}-x">Across (0 to 1000)<input id="${prefix}-x" name="x" type="number" min="0" max="1000" step="1" value="${x}" class="short"></label><label class="f" for="${prefix}-y">Down (0 to 1000)<input id="${prefix}-y" name="y" type="number" min="0" max="1000" step="1" value="${y}" class="short"></label>`;
  const themePick = (id, cur) => html`<label class="f" for="${id}">Colours when there is no picture<select id="${id}" name="theme">${THEMES.map((t) => html`<option ${t === cur ? 'selected' : ''}>${t}</option>`)}</select></label>`;
  const upload = (id, what) => html`<label class="pill sm" for="${id}">Upload ${what} picture<input id="${id}" type="file" accept="image/png,image/jpeg,image/webp" class="vh" data-change="wmart" data-testid="${id}"></label>`;

  // Flip through the world maps: back, forward, or pick one by name. Shown when there is more than one.
  const flip = () => { const W = d.worlds || [], i = Math.max(0, W.findIndex((x) => x.id === d.world.id)); if (W.length < 2) return '';
    const at = (n) => W[(n + W.length) % W.length];
    return html`<div class="row wm-flip" role="group" aria-label="World maps" data-testid="wm-flip"><a class="ib sm" href="#/worldmap${qsFor(at(i - 1).id)}" data-testid="wm-prev" ${named(`Previous world map: ${at(i - 1).title}`)}>${icon('prev')}</a>
      <label class="f" for="wm-pick-map"><span class="sr">World map</span><select id="wm-pick-map" data-change="wmpickmap" data-testid="wm-pick-map">${W.map((x) => html`<option value="${x.id}" ${x.id === d.world.id ? 'selected' : ''}>${x.title}</option>`)}</select></label>
      <a class="ib sm" href="#/worldmap${qsFor(at(i + 1).id)}" data-testid="wm-next" ${named(`Next world map: ${at(i + 1).title}`)}>${icon('next')}</a><span class="sub" data-testid="wm-flip-count">${i + 1} of ${W.length}</span></div>`; };
  // ---- v0.5.19 the world map as a live map (design draft C). Towns carry a count of the adventurers in them and, when a friend or party
  // member is there, the friend mark; nobody but the viewer is a named pin. Opening a town lists who is in it: friends and party, then the
  // known NPCs, then everyone who set their location to public. An NPC at home has no pin; away from home it has a last seen pin.
  const regName = (id) => (d.regions.find((x) => x.id === id) || {}).name || '';
  const near = (c) => c.rel === 'friend' || c.rel === 'party';
  const pickBtn = (kind, id, cls, x, y, label, testid, inner, aria) => html`<button type="button" class="wm-pin ${cls} ${sel && sel.kind === kind && sel.id === id ? 'picked' : ''}" data-act="wmsel" data-kind="${kind}" data-id="${id}" data-pin="${kind}:${id}" style="left:${pct(x)};top:${pct(y)}" data-testid="${testid}" aria-label="${aria || label}" title="${aria || label}">${inner}</button>`;
  const choose = (kind, id) => { sel = { kind, id }; sheet = false; if (window.innerWidth < 900) infoOpen.world = false; };
  const showPin = (kind, id) => requestAnimationFrame(() => { const el = document.querySelector(`[data-pin="${kind}:${CSS.escape(id)}"]`); if (el) el.scrollIntoView({ block: 'center', inline: 'center' }); });
  const chip = (k, label, row) => html`<button type="button" class="wm-chip ${row ? 'row' : ''} ${won[k] ? 'on' : ''}" data-act="wmchip" data-k="${k}" aria-pressed="${won[k] ? 'true' : 'false'}" data-testid="${row ? 'wm-sheet' : 'wm-chip'}-${k}">${label}</button>`;
  function worldTiles() {
    const w = d.world, p = pick(), staff = staffView();
    const mine = d.regions.filter(onWorld), here = new Set(mine.map((r) => r.id)), onMap = (list) => list.filter((x) => !x.regionId || here.has(x.regionId));   // a person's own stranded character has no region to show: it is listed on every world map
    const inTown = (r) => inReg(d.characters, r), fallen = (r) => inReg(d.memorials, r);
    const myChars = onMap(d.characters).filter((c) => c.mine), npcsHere = d.npcs.filter((n) => n.regionId && here.has(n.regionId));
    const npcAt = (r) => npcsHere.filter((n) => n.regionId === r.id);
    // ---- pins
    const townPin = (r) => { const n = inTown(r).length, f = inTown(r).filter(near).length;
      return pickBtn('region', r.id, 'region town', r.worldX, r.worldY, r.name, 'wm-pin-region', html`<i aria-hidden="true"></i><b>${r.name}</b>${n ? html`<span class="wm-count" data-testid="wm-count">${n}</span>` : ''}${f && won.friends ? html`<span class="wm-friend" data-testid="wm-friend-mark">${mark(18)}</span>` : ''}`,
        `${r.name}, ${n} adventurer${n === 1 ? '' : 's'} here${f ? `, ${f} of your friends or party among them` : ''}`); };
    const minePins = mine.flatMap((r) => inTown(r).filter((c) => c.mine).map((c, i) => pin('character', clampN(r.worldX + 26), clampN(r.worldY + 44 + i * 34), `You: ${c.name}`, { mine: c.id })));
    const npcPins = npcsHere.filter((n) => n.away).map((n) => { const r = mine.find((x) => x.id === n.regionId); return pickBtn('npc', n.id, 'npc', clampN(r.worldX - 30), clampN(r.worldY - 46), `${n.name}, last seen`, 'wm-pin-npc', html`<i aria-hidden="true"></i><b>${n.name}, last seen</b>`); });
    const fallenPins = mine.filter((r) => fallen(r).length).map((r) => pickBtn('region', r.id, 'memorial', clampN(r.worldX - 34), clampN(r.worldY + 46), `${fallen(r).length} fallen`, 'wm-pin-fallen', html`<i aria-hidden="true"></i><b>${fallen(r).length} fallen</b>`, `${fallen(r).length} fallen in ${r.name}`));
    const sightPins = d.sightings.map((s) => pickBtn('sighting', s.id, 'sighting', s.x, s.y, `Sighting: ${s.text}`, 'wm-pin-sighting', html`<i aria-hidden="true"></i><b>${s.text}</b>`));
    const pins = html`${won.regions ? mine.map(townPin) : ''}${won.memorials ? fallenPins : ''}${won.npcs ? npcPins : ''}${won.sightings ? sightPins : ''}${won.mine ? minePins : ''}`;
    // ---- the panel that lists what is on the map (closed until asked for). It names the viewer's own characters only.
    const side = html`<div class="card" data-testid="wm-side">
        ${listOf('Regions', mine.map((r) => html`<li><a href="#/worldmap/${r.slug}${qs()}" data-testid="wm-region-link">${r.name}</a>${inTown(r).length ? html` <span class="sub">${inTown(r).length} here</span>` : ''}${r.statusUpdate ? html`<div class="sub">${r.statusUpdate}</div>` : ''}</li>`), 'wm-regions')}
        ${mine.length ? '' : html`<div class="sub">No regional maps have been added to this world map yet.</div>`}
        ${listOf('Your characters', myChars.map((c) => charRow(c)), 'wm-characters')}
        ${listOf('NPCs away from home', npcsHere.filter((n) => n.away).map((n) => html`<li><b>${n.name}</b> <span class="sub">last seen in ${regName(n.regionId)}</span></li>`), 'wm-npcs')}
        ${listOf('Sightings', d.sightings.map((s) => html`<li><b>${s.text}</b> <span class="sub">${s.mine ? 'yours' : s.by} · ${s.hoursLeft} h left</span></li>`), 'wm-sightings')}
        ${listOf('Fallen memorials', onMap(d.memorials).map((m) => html`<li><b>${m.name}</b> <span class="sub">fell at ${where(m)}${m.cause ? `. ${m.cause}` : ''}</span></li>`), 'wm-memorials')}</div>`;
    const editCard = edit && staffView() ? html`<div class="card" data-testid="wm-edit-world"><h2>Edit ${w.title}</h2><div class="sub">Staff only. Click the map to pick a position for a new regional map.</div>${fogTools(w.fog)}
      <form class="f" data-form="wmworld"><div class="row"><label class="f grow" for="ww-title">Title<input id="ww-title" name="title" value="${w.title}" maxlength="80" required></label><label class="f" for="ww-scale">Scale label<input id="ww-scale" name="scaleLabel" value="${w.scaleLabel}" maxlength="60"></label>${themePick('ww-theme', w.theme)}</div>
        <label class="f" for="ww-ann">World map update (shown to everyone)<textarea id="ww-ann" name="announcement" rows="2" maxlength="1000" data-testid="ww-ann">${w.announcement}</textarea></label>
        <div class="row"><button type="submit" class="ib gold" data-testid="ww-save" ${named('Save the world map')}>${icon('save')}</button>${upload('ww-art', 'the world map')}${w.bgUrl ? html`<button type="button" class="pill sm" data-act="wmnoart">Remove the picture</button>` : ''}</div></form>
      <h3>World maps</h3><form class="f" data-form="wmaddworld"><div class="row"><label class="f grow" for="wa-title">Add another world map<input id="wa-title" name="title" maxlength="80" required placeholder="Its name" data-testid="wa-title"></label><button type="submit" class="ib gold" data-testid="wa-add" ${named('Add this world map')}>${icon('plus')}</button>${w.id !== 'default' ? html`<button type="button" class="ib danger" data-act="wmdelworld" data-testid="wa-del" ${named(`Remove the world map ${w.title}`)}>${icon('trash')}</button>` : ''}</div><div class="sub">Each world map has its own picture, fog and regional maps. A picture keeps its own shape.</div></form>
      <h3>Add a regional map to ${w.title}</h3><form class="f" data-form="wmaddregion"><div class="row"><label class="f grow" for="wr-name">Name<input id="wr-name" name="name" maxlength="60" required data-testid="wr-name"></label>${xy('wr', point ? point.x : 500, point ? point.y : 500)}<button type="submit" class="ib gold" data-testid="wr-add" ${named('Add this regional map')}>${icon('plus')}</button></div></form>
      <h3>Sightings</h3><form class="f" data-form="wmsightrule"><div class="row"><label class="f grow" for="ws-need">Votes needed to clear a sighting early (2 to 50)<input id="ws-need" name="votes" type="number" min="2" max="50" step="1" value="${d.sightingRules.votesToClear}" class="short" required data-testid="ws-need"></label><button type="submit" class="ib gold" data-testid="ws-save" ${named('Save the votes needed')}>${icon('save')}</button></div><div class="sub">A sighting stays ${d.sightingRules.hours} hours. It leaves sooner when this many other players say it is no longer there. Lowering the number clears any sighting that already has that many votes.</div></form></div>` : '';
    // ---- search: towns, your own characters, friends (they open the town they are in), NPCs and sightings
    const words = q.trim().toLowerCase(), hit = (s) => String(s || '').toLowerCase().includes(words);
    const found = !words ? [] : [
      ...mine.filter((r) => hit(r.name)).map((r) => ['region', r.id, r.name, 'region']),
      ...onMap(d.characters).filter((c) => c.regionId && (c.mine || near(c)) && hit(c.name)).map((c) => ['region', c.regionId, c.name, `${c.mine ? 'yours' : c.rel}, in ${regName(c.regionId)}`]),
      ...npcsHere.filter((n) => hit(n.name)).map((n) => ['npc', n.id, n.name, n.away ? `NPC, last seen in ${regName(n.regionId)}` : `NPC, at home in ${regName(n.regionId)}`]),
      ...d.sightings.filter((s) => hit(s.text)).map((s) => ['sighting', s.id, s.text, 'sighting'])].slice(0, 12);
    const search = edit ? '' : html`<div class="wm-ov wm-search" role="search" data-testid="wm-search"><label class="sr" for="wm-q">Search this map</label><input id="wm-q" type="search" value="${q}" placeholder="Search this map: a region or a character" autocomplete="off" data-input="wmq" data-testid="wm-q">
      ${words ? html`<div class="wm-found" data-testid="wm-found">${found.map(([k, id, name, what]) => html`<button type="button" class="wm-rowbtn" data-act="wmfind" data-kind="${k}" data-id="${id}" data-testid="wm-found-row"><span>${name}</span><span class="sub">${what}</span></button>`)}${found.length ? '' : html`<div class="sub" data-testid="wm-found-none">Nothing on this map by that name.</div>`}</div>` : ''}</div>`;
    // ---- the card of whatever is picked
    const cardBar = (kind, name) => html`<div class="row wm-card-bar"><span class="grow"><span class="wm-kind">${kind}</span><h2 data-testid="wm-card-name">${name}</h2></span><button type="button" class="ib sm" data-act="wmunsel" data-testid="wm-card-close" ${named('Close this card')}>${icon('close')}</button></div>`;
    const rowsOf = (title, rows, testid) => (rows.length ? html`<h3>${title}</h3><ul class="wm-list wm-who" data-testid="${testid}">${rows}</ul>` : '');
    const townCard = (r) => { const all = inTown(r), me = all.filter((c) => c.mine), pals = all.filter(near), pub = all.filter((c) => c.rel === 'public');
      const elsewhere = myChars.filter((c) => c.regionId !== r.id && !c.shrouded);
      const who = (c) => html`<li data-key="tc-${c.id}"><span class="grow"><b>${c.name}</b>${c.owner && !c.mine ? html` <span class="sub">${c.owner.displayName}</span>` : ''}</span><span class="sub">${c.mine ? 'you' : c.rel === 'public' ? '' : c.rel}</span></li>`;
      return html`${cardBar('Region', r.name)}${r.statusUpdate ? html`<p class="wording">${r.statusUpdate}</p>` : ''}${r.description ? html`<p class="wording">${r.description}</p>` : ''}
        <p data-testid="wm-town-count">${all.length ? html`<b class="wm-big">${all.length}</b> adventurer${all.length === 1 ? '' : 's'} here` : 'No adventurers are here right now.'}</p>
        ${pals.length ? html`<p class="wm-palline" data-testid="wm-town-friends">${mark(18)} ${pals.length === 1 ? '1 of your friends or party is here' : `${pals.length} of your friends or party are here`}</p>` : ''}
        <div class="wm-wholist" data-testid="wm-town-list">${rowsOf('Friends and party', [...me.map((c) => html`<li data-key="tc-${c.id}"><span class="grow"><b>${c.name}</b></span><span class="sub">you</span>${mineBtn(c)}</li>`), ...pals.map((c) => html`<li data-key="tc-${c.id}"><span class="grow wm-pal">${mark(16)}<b>${c.name}</b> <span class="sub">${c.owner ? c.owner.displayName : ''}</span></span><span class="sub">${c.rel}</span></li>`)], 'wm-town-near')}
          ${rowsOf('Known NPCs', npcAt(r).map((n) => html`<li data-key="tn-${n.id}"><button type="button" class="wm-rowbtn" data-act="wmsel" data-kind="npc" data-id="${n.id}" data-testid="wm-town-npc"><span>${n.name}</span><span class="sub">${n.away ? 'visiting, last seen here' : 'lives here'}</span></button></li>`), 'wm-town-npcs')}
          ${rowsOf('Everyone else (location set to public)', pub.map(who), 'wm-town-public')}
          ${rowsOf('Fallen here', fallen(r).map((m) => html`<li><span class="grow"><b>${m.name}</b></span><span class="sub">${m.cause || ''}</span></li>`), 'wm-town-fallen')}</div>
        <a class="pill gold" href="#/worldmap/${r.slug}${qs()}" data-testid="wm-open-region">Open the map of ${r.name}</a>
        ${elsewhere.map((c) => html`<button type="button" class="pill" data-act="wmmovehere" data-id="${c.id}" data-region="${r.id}" data-testid="wm-move-here">Move ${c.name} here</button>`)}`; };
    const npcCard = (n) => { const home = regName(n.homeRegionId), at = regName(n.regionId);
      return html`${cardBar(n.away ? 'NPC, last seen' : 'NPC, at home', n.name)}
        <p data-testid="wm-npc-line">${n.away ? `${home ? `Hometown: ${home}. ` : ''}Away from home: last seen in ${at}.${home ? ` Left off the ${home} list until they are back.` : ''}` : `Hometown: ${at}. At home, so there is no pin on the world map. Listed with the known NPCs of ${at}.`}</p>
        ${[n.status, n.note].filter(Boolean).map((x) => html`<p class="sub">${x}</p>`)}
        <button type="button" class="pill" data-act="wmsel" data-kind="region" data-id="${n.regionId}" data-testid="wm-npc-town">Open ${at}</button>
        ${staff ? html`<div class="wm-staffbox" data-testid="wm-npc-staff"><b class="wm-kind">Staff setting (players do not see this)</b>
          <label class="f" for="wm-npc-home">Hometown<select id="wm-npc-home" data-change="wmnpcplace" data-id="${n.id}" data-testid="wm-npc-home"><option value="">No hometown</option>${d.regions.map((r) => html`<option value="${r.id}" ${r.id === n.homeRegionId ? 'selected' : ''}>${r.name}</option>`)}</select></label>
          <label class="f" for="wm-npc-seen">Where they are now<select id="wm-npc-seen" data-change="wmnpcplace" data-id="${n.id}" data-testid="wm-npc-seen"><option value="">At home</option>${d.regions.filter((r) => r.id !== n.homeRegionId).map((r) => html`<option value="${r.id}" ${r.id === n.seenRegionId ? 'selected' : ''}>Last seen in ${r.name}</option>`)}</select></label></div>` : ''}`; };
    const sightCard = (s) => html`${cardBar('Sighting', s.text)}
        <p class="wm-pink" data-testid="wm-sight-left">Gone from the map in ${s.hoursLeft} hour${s.hoursLeft === 1 ? '' : 's'}</p>
        <p class="sub" data-testid="wm-sight-votes">${s.votes} of ${s.votesToClear} votes that it is no longer there. At ${s.votesToClear} it leaves the map early.</p>
        ${s.mine ? html`<p>This sighting is yours.</p>` : html`<p>Left by ${s.by || 'another player'}.</p>`}
        ${s.canVote ? html`<button type="button" class="pill ${s.voted ? 'gold' : ''}" data-act="wmsightvote" data-id="${s.id}" data-v="${s.voted ? '0' : '1'}" aria-pressed="${s.voted ? 'true' : 'false'}" data-testid="wm-sight-vote">${s.voted ? 'Take back my vote' : 'It is no longer there'}</button>` : ''}
        ${!d.signedIn ? html`<p class="sub">Sign in to vote or to drop a sighting of your own.</p>` : ''}
        ${s.canRemove ? html`<button type="button" class="pill danger" data-act="wmsightdel" data-id="${s.id}" data-testid="wm-sight-remove">${s.mine ? 'Remove my sighting' : 'Remove this sighting'}</button>` : ''}`;
    const picked = !sel || edit ? null : sel.kind === 'region' ? mine.find((r) => r.id === sel.id) : sel.kind === 'npc' ? npcsHere.find((n) => n.id === sel.id) : d.sightings.find((s) => s.id === sel.id);
    const card = picked ? html`<aside class="wm-ov wm-panel wm-card" aria-label="${sel.kind === 'region' ? 'Region' : sel.kind === 'npc' ? 'NPC' : 'Sighting'}" data-testid="wm-card" data-kind="${sel.kind}">${sel.kind === 'region' ? townCard(picked) : sel.kind === 'npc' ? npcCard(picked) : sightCard(picked)}</aside>` : '';
    // ---- the bar under the map: drop a sighting, and what to show. On a phone the chips fold into a Layers sheet.
    const out = d.sightings.filter((s) => s.mine).length;
    const bar = edit ? '' : html`<div class="wm-ov wm-bar" data-testid="wm-bar">${d.signedIn ? html`<button type="button" class="pill wm-dropbtn ${placing ? 'on' : ''}" data-act="wmplace" aria-pressed="${placing ? 'true' : 'false'}" data-testid="wm-drop">${placing ? 'Cancel' : 'Drop a sighting'}</button>` : ''}<button type="button" class="pill wm-layersbtn" data-act="wmsheet" aria-expanded="${sheet ? 'true' : 'false'}" data-testid="wm-layers-btn">Layers</button><div class="wm-chips" role="group" aria-label="Show on the map" data-testid="wm-chips">${WLAYERS.map(([k, label]) => chip(k, label, false))}</div></div>
      ${placing ? html`<div class="wm-ov wm-placing" role="status" data-testid="wm-placing">Click the map where you saw it.</div>` : d.signedIn ? html`<div class="wm-ov wm-barnote sub" data-testid="wm-sight-note">${out} of ${d.sightingRules.max} of your sightings are out. Each stays ${d.sightingRules.hours} hours.</div>` : ''}
      ${sheet ? html`<aside class="wm-ov wm-panel wm-sheet" aria-label="Show on the map" data-testid="wm-sheet"><div class="row wm-panel-bar"><b class="grow">Show on the map</b><button type="button" class="ib sm" data-act="wmsheet" data-testid="wm-sheet-close" ${named('Close the layers')}>${icon('close')}</button></div>${WLAYERS.map(([k, , label]) => chip(k, label, true))}</aside>` : ''}`;
    const head = html`${pageTitle('World map', w.title, w.scaleLabel || 'Choose a region to see who is there.')}${w.announcement ? html`<p class="wording wm-ann" data-testid="wm-announcement">${w.announcement}</p>` : ''}${flip()}${p ? pickBar(p) : ''}`;
    const T = [{ id: 'worldmap:map', req: true, span: 12, html: html`<div data-testid="wm-world">${full('wm-full', head, stage(w.bgUrl, w.theme, pins, `Map of ${w.title}`, w.fog), w.fog, side, editCard, html`${search}${card}${bar}`)}</div>` }];
    return T;
  }

  function regionTiles(r) {
    const p = pick(), here = (list) => inReg(list, r);
    const npcsHere = here(d.npcs).map((n) => ({ ...n, at: r.landmarks.find((l) => l.name.toLowerCase() === String(n.locationLabel).toLowerCase()) || null }));
    const pins = html`${on.regions ? r.landmarks.map((l) => pin('landmark', l.x, l.y, l.name)) : ''}${on.characters ? here(d.characters).map((c) => pin('character', c.x, c.y, c.shrouded ? `${c.name} (Shrouded Territory)` : c.name, { mine: c.mine ? c.id : '' })) : ''}${on.npcs ? npcsHere.filter((n) => n.at).map((n) => pin('npc', n.at.x, n.at.y - 30, n.name)) : ''}${on.memorials ? here(d.memorials).map((m) => pin('memorial', m.x, m.y, m.name)) : ''}`;
    const choose = (lm) => html`<button type="button" class="ib sm gold" data-act="wmchoose" data-lm="${lm ? lm.id : ''}" data-testid="wm-choose" ${named(lm ? `Choose ${lm.name}` : `Choose ${r.name}, no landmark`)}>${icon('check')}</button>`;
    const side = html`<div class="card" data-testid="wm-side">${r.statusUpdate ? html`<h2>Regional update</h2><p class="wording" data-testid="wm-status">${r.statusUpdate}</p>` : ''}${r.description ? html`<p class="wording">${r.description}</p>` : ''}
        ${p ? html`<div class="row"><span class="grow">Use ${r.name} with no landmark</span>${choose(null)}</div>` : ''}${layers()}
        ${on.regions ? listOf('Landmarks', r.landmarks.map((l) => html`<li><div class="row"><span class="grow"><b>${l.name}</b> <span class="chip">${l.kind}</span>${l.note ? html`<div class="sub">${l.note}</div>` : ''}</span>${p && l.players !== false ? choose(l) : ''}</div></li>`), 'wm-landmarks') : ''}
        ${on.characters ? listOf('Active characters here', here(d.characters).map((c) => charRow(c, r)), 'wm-characters') : ''}
        ${on.npcs ? listOf('NPCs here', npcsHere.map((n) => html`<li><b>${n.name}</b> <span class="sub">${[n.away ? 'visiting, last seen here' : 'lives here', n.locationLabel, n.status, n.note].filter(Boolean).join(' · ')}</span></li>`), 'wm-npcs') : ''}
        ${on.memorials ? listOf('Fallen here', here(d.memorials).map((m) => html`<li><b>${m.name}</b> <span class="sub">fell at ${where(m, r)}${m.cause ? `. ${m.cause}` : ''}</span></li>`), 'wm-memorials') : ''}</div>`;
    const editCard = edit && staffView() ? html`<div class="card" data-testid="wm-edit-region"><h2>Edit ${r.name}</h2><div class="sub">Staff only. Click the map to pick a position for a new landmark.</div>${fogTools(r.fog)}
      <form class="f" data-form="wmregion"><div class="row"><label class="f grow" for="re-name">Name<input id="re-name" name="name" value="${r.name}" maxlength="60" required></label><label class="f" for="re-parent">Part of<input id="re-parent" name="parentRegion" value="${r.parentRegion}" maxlength="60"></label>${themePick('re-theme', r.theme)}</div>
        <div class="row"><span class="sub">Its marker on the world map:</span><label class="f" for="re-wx">Across<input id="re-wx" name="worldX" type="number" min="0" max="1000" value="${r.worldX}" class="short"></label><label class="f" for="re-wy">Down<input id="re-wy" name="worldY" type="number" min="0" max="1000" value="${r.worldY}" class="short"></label></div>
        <label class="f" for="re-desc">Description<textarea id="re-desc" name="description" rows="2" maxlength="2000">${r.description}</textarea></label>
        <label class="f" for="re-status">Regional map update (shown to everyone)<textarea id="re-status" name="statusUpdate" rows="2" maxlength="1000" data-testid="re-status">${r.statusUpdate}</textarea></label>
        <div class="row"><button type="submit" class="ib gold" data-testid="re-save" ${named('Save this regional map')}>${icon('save')}</button>${upload('re-art', 'this regional map')}${r.bgUrl ? html`<button type="button" class="pill sm" data-act="wmnoart">Remove the picture</button>` : ''}<button type="button" class="ib danger" data-act="wmdelregion" ${named(`Delete the ${r.name} map`)}>${icon('trash')}</button></div></form>
      <h3>Landmarks</h3>${r.landmarks.map((l) => html`<div class="row" data-key="lm-${l.id}"><span class="grow"><b>${l.name}</b> <span class="sub">${l.kind} at ${Math.round(l.x)}, ${Math.round(l.y)}</span></span>${LMFLAGS.map(([f, lab, def]) => html`<label class="chk" title="${lab}"><input type="checkbox" data-change="wmlmflag" data-id="${l.id}" data-f="${f}" ${(l[f] ?? def) ? 'checked' : ''} data-testid="lm-${f}-${l.id}"> ${lab}</label>`)}<button type="button" class="ib sm danger" data-act="wmdellm" data-id="${l.id}" ${named(`Remove ${l.name}`)}>${icon('minus')}</button></div>`)}
      <form class="f" data-form="wmaddlm"><div class="row"><label class="f grow" for="lm-name">New landmark<input id="lm-name" name="name" maxlength="60" required data-testid="lm-name"></label><label class="f" for="lm-kind">Kind<input id="lm-kind" name="kind" maxlength="30" value="landmark"></label>${xy('lm', point ? point.x : 500, point ? point.y : 500)}</div><div class="row"><label class="f grow" for="lm-note">Note<input id="lm-note" name="note" maxlength="300"></label><button type="submit" class="ib gold" data-testid="lm-add" ${named('Add this landmark')}>${icon('plus')}</button></div><div class="row">${LMFLAGS.map(([f, lab, def]) => html`<label class="chk"><input type="checkbox" name="${f}" ${def ? 'checked' : ''} data-testid="lm-new-${f}"> ${lab}</label>`)}</div></form></div>` : '';
    const head = html`${pageTitle('World map', r.name, r.parentRegion ? `In ${r.parentRegion}` : '', html`<a class="pill sm" href="#/worldmap${qsFor(r.worldId)}" data-testid="wm-back">Back to World Map</a>`)}${p ? pickBar(p) : ''}`;
    const T = [{ id: 'worldmap:map', req: true, span: 12, html: html`<div data-testid="wm-region">${full('wm-full', head, stage(r.bgUrl, r.theme, pins, `Map of ${r.name}`, r.fog), r.fog, side, editCard)}</div>` }];
    return T;
  }
  // ---- live updates: the channel says "changed", the page asks again. A slow poll covers a dropped channel. Both rest while the tab is hidden.
  const typing = () => { const a = document.activeElement; return !!(a && a.closest && a.closest('[data-testid^="wm-edit"]') && a.matches('input,textarea,select')); };
  const pull = async () => {
    if (!location.hash.startsWith('#/worldmap')) { painter.stop(); return; }
    if (busy || stroke || document.hidden || typing() || document.querySelector('.veil')) return;
    busy = true; try { await refresh(); ctx.update(); } catch { /* the next round tries again */ } busy = false;
  };
  const soon = () => { clearTimeout(deb); deb = setTimeout(pull, 300); };
  // ---- staff fog painting: press and drag across the map; one request when the pointer lifts.
  const fogStage = () => document.querySelector('[data-testid="wm-stage"][data-fog]');
  const cellsAt = (st, e) => {
    const b = st.getBoundingClientRect(), n = d.fogGrid || 40, h = (brush - 1) / 2, out = [];
    if (e.clientX < b.left || e.clientY < b.top || e.clientX > b.right || e.clientY > b.bottom) return { out, cx: -1, cy: -1, n };
    const cx = Math.min(n - 1, Math.floor(((e.clientX - b.left) / b.width) * n)), cy = Math.min(n - 1, Math.floor(((e.clientY - b.top) / b.height) * n));
    const rr = (h + 0.5) ** 2;
    for (let y = cy - h; y <= cy + h; y++) for (let x = cx - h; x <= cx + h; x++) if (x >= 0 && y >= 0 && x < n && y < n && (shape !== 'round' || (x - cx) ** 2 + (y - cy) ** 2 <= rr)) out.push([x, y]);
    return { out, cx, cy, n };
  };
  const NS = 'http://www.w3.org/2000/svg';
  function drawDraft(st) {
    const n = d.fogGrid || 40; let svg = st.querySelector('.wm-fogdraft');
    if (!svg) { svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'wm-fogdraft ' + fogTool); svg.setAttribute('viewBox', `0 0 ${n} ${n}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true'); svg.appendChild(document.createElementNS(NS, 'path')); st.appendChild(svg); }
    const grid = Array(n * n).fill('0'); for (const k of stroke.cells.keys()) grid[k] = '1';
    svg.firstChild.setAttribute('d', fogPath(grid.join(''), n));
  }
  function cursor(st, e) {
    let c = st.querySelector('.wm-brushcur'); const { cx, cy, n } = cellsAt(st, e);
    if (cx < 0) { if (c) c.remove(); return; }
    if (!c) { c = document.createElement('span'); c.className = 'wm-brushcur'; c.setAttribute('aria-hidden', 'true'); c.dataset.testid = 'wm-brushcur'; st.appendChild(c); }
    const h = (brush - 1) / 2, x0 = Math.max(0, cx - h), y0 = Math.max(0, cy - h), x1 = Math.min(n, cx + h + 1), y1 = Math.min(n, cy + h + 1);
    c.style.cssText = `left:${(x0 / n) * 100}%;top:${(y0 / n) * 100}%;width:${((x1 - x0) / n) * 100}%;height:${((y1 - y0) / n) * 100}%;border-radius:${shape === 'round' && brush > 1 ? '50%' : '0'}`; c.dataset.tool = fogTool;
  }
  const painter = {
    start() { painter.stop(); if (document.hidden) return; try { es = new EventSource('/api/world-map/events'); es.addEventListener('world_map', soon); } catch { es = null; } timer = setInterval(pull, 60000); },
    stop() { clearInterval(timer); clearTimeout(deb); timer = 0; if (es) { es.close(); es = null; } stroke = null; if (live === painter && !location.hash.startsWith('#/worldmap')) live = null; },
    visible() { if (document.hidden) { clearInterval(timer); timer = 0; if (es) { es.close(); es = null; } } else if (location.hash.startsWith('#/worldmap')) { painter.start(); pull(); } },
    down(e) {
      // v0.5.18: press and drag the map to move around it, when it is larger than the screen (not while staff are placing or painting)
      const sc = e.target.closest && !edit && e.button === 0 && !e.target.closest('a,button,input,select,textarea,label,.wm-ov') ? e.target.closest('.wm-scroll') : null;
      if (sc && (sc.scrollWidth > sc.clientWidth || sc.scrollHeight > sc.clientHeight)) { pan = { sc, x: e.clientX, y: e.clientY, l: sc.scrollLeft, t: sc.scrollTop, moved: false }; sc.classList.add('panning'); return; }
      const st = e.target.closest && e.target.closest('[data-testid="wm-stage"][data-fog]'); if (!st || e.button !== 0 || !staffView()) return; e.preventDefault(); stroke = { st, cells: new Map() }; painter.move(e); },
    move(e) { if (pan) { if (Math.hypot(e.clientX - pan.x, e.clientY - pan.y) > 4) pan.moved = true; pan.sc.scrollLeft = pan.l - (e.clientX - pan.x); pan.sc.scrollTop = pan.t - (e.clientY - pan.y); return; } const st = stroke ? stroke.st : fogStage(); if (!st || !st.isConnected) { stroke = null; return; } cursor(st, e); if (!stroke) return; const n = d.fogGrid || 40; for (const [x, y] of cellsAt(st, e).out) stroke.cells.set(y * n + x, [x, y]); drawDraft(st); },
    up() {
      if (pan) { pan.sc.classList.remove('panning'); if (pan.moved) panned = Date.now(); pan = null; return; }
      if (!stroke) return; const cells = [...stroke.cells.values()], st = stroke.st, r = reg(), value = fogTool === 'cover';
      if (!cells.length) { stroke = null; return; }
      save(() => api.put('/api/staff/world-map/fog', { mapId: d.world.id, regionId: r ? r.id : null, op: 'set', value, cells })).then(() => { stroke = null; const dr = st.querySelector('.wm-fogdraft'); if (dr) dr.remove(); });
    },
    // Keyboard painting (v0.4.1): with a fog tool on and the map focused, the arrow keys move the brush outline one square
    // (Shift: five) and Enter or Space covers or reveals what is under it.
    key(e) {
      const st = e.target && e.target.matches && e.target.matches('[data-testid="wm-stage"][data-fog]') ? e.target : null; if (!st || !staffView()) return;
      const n = d.fogGrid || 40, step = e.shiftKey ? 5 : 1, move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!kb) kb = { x: Math.floor(n / 2), y: Math.floor(n / 2) };
      const b = st.getBoundingClientRect(), at = () => ({ clientX: b.left + ((kb.x + 0.5) / n) * b.width, clientY: b.top + ((kb.y + 0.5) / n) * b.height });
      if (move) { e.preventDefault(); kb = { x: Math.max(0, Math.min(n - 1, kb.x + move[0] * step)), y: Math.max(0, Math.min(n - 1, kb.y + move[1] * step)) }; cursor(st, at()); announce(`Column ${kb.x + 1}, row ${kb.y + 1}`); return; }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault(); const cells = cellsAt(st, at()).out, r = reg(), value = fogTool === 'cover';
      save(() => api.put('/api/staff/world-map/fog', { mapId: d.world.id, regionId: r ? r.id : null, op: 'set', value, cells })).then(() => { const again = fogStage(); if (again) { again.focus({ preventScroll: true }); cursor(again, at()); } });
    },
    cancel() { if (stroke) { const dr = stroke.st.querySelector('.wm-fogdraft'); if (dr) dr.remove(); } stroke = null; },
  };
  // ---- a player's own marker: share the same place again (a fresh "last shared" time), or move to the map being looked at.
  function mineDialog(c) {
    const r = reg(), path = `/api/characters/${encodeURIComponent(c.id)}/world-location`;
    const done = async (fn, ok, dlg) => { try { await fn(); toast(ok); dlg.close(); await refresh(); ctx.update(); } catch (e) { toast(e.message, 'error'); } };
    const dlg = dialog({ title: c.name, testid: 'wm-mine-dialog', body: html`<p data-testid="wm-mine-where">${c.shrouded ? 'Shrouded Territory. Staff have covered this place; you can move to any revealed region.' : where(c)}${c.sharedAt ? `. Last ${ago(c.sharedAt)}.` : ''}</p>
      <div class="row"><button type="button" class="pill gold" data-act="reshare" data-testid="wm-reshare">Re-share</button><span class="sub grow">Shares the same place again, with the time as now.</span></div>
      ${r ? html`<form class="f" data-form="movehere"><div class="row"><label class="f grow" for="wm-move-lm">Move to ${r.name}<select id="wm-move-lm" name="lm" data-testid="wm-move-lm"><option value="">No landmark</option>${r.landmarks.map((l) => html`<option value="${l.id}">${l.name}</option>`)}</select></label><button type="submit" class="pill" data-testid="wm-movehere">Move Here</button></div></form>` : html`<p class="sub">To move, open a regional map and choose this again.</p>`}
      <div class="row"><button type="button" class="pill" data-act="close">Close</button></div>`,
      events: { click: { reshare() { done(() => api.patch(path, { reshare: true }), 'Position shared again.', dlg); } },
        submit: { movehere(f) { const lm = String(new FormData(f).get('lm') || ''); done(() => api.patch(path, { regionId: r.id, ...(lm ? { landmarkId: lm } : { locationLabel: '' }) }), `Moved to ${r.name}.`, dlg); } } } });
  }
  // ---- v0.5.19 a sighting: the place is the click, the words are asked for here
  function sightDialog(x, y) {
    const dlg = dialog({ title: 'Drop a sighting', testid: 'wm-sight-dialog', body: html`<form class="f" data-form="sight"><label class="f" for="wm-sight-text">What did you see? (up to 80 letters)<input id="wm-sight-text" name="text" maxlength="80" required placeholder="A caravan heading north" data-testid="wm-sight-text"></label>
      <p class="sub">Everyone with the map open sees it for ${d.sightingRules.hours} hours. Other players can vote that it is no longer there.</p>
      <div class="row"><button type="submit" class="pill gold" data-testid="wm-sight-save">Drop it here</button><button type="button" class="pill" data-act="close">Close</button></div></form>`,
      events: { submit: { async sight(f) { const text = String(new FormData(f).get('text') || '').trim(); if (!text) return;
        try { const r = await api.post('/api/world-map/sightings', { mapId: d.world.id, x, y, text }); placing = false; sel = { kind: 'sighting', id: r.sighting.id }; dlg.close(); toast('Sighting dropped.'); await refresh(); ctx.update(); } catch (e) { toast(e.message, 'error'); } } } } });
  }
  const num = (fd, k, def) => { const n = Number(fd.get(k)); return Number.isFinite(n) ? Math.max(0, Math.min(1000, n)) : def; };
  return {
    title: 'World map',
    async load() {
      await refresh(); point = null;
      wire(); if (live && live !== painter) live.stop();
      live = painter; painter.start();
    },
    // v0.5.18: after each paint the map is stretched over everything under the top bar, edge to edge, whatever the page's own margins are.
    after(root) {
      const el = root.querySelector('.wm-full'); if (!el) return;
      const fit = () => {
        if (!el.isConnected) { removeEventListener('resize', fit); return; }
        el.style.marginLeft = '0px'; el.style.marginTop = '0px'; el.style.width = 'auto';
        const m = (el.closest('main') || document.body).getBoundingClientRect(), b = el.getBoundingClientRect();
        // a bar fixed to the bottom of the window (the phone's menu) is left clear
        const low = [...document.querySelectorAll('nav,footer')].filter((n) => { const c = getComputedStyle(n), r = n.getBoundingClientRect(); return c.position === 'fixed' && c.display !== 'none' && r.height && Math.abs(r.bottom - innerHeight) < 2 && r.top > innerHeight / 2; }).reduce((h, n) => Math.max(h, n.getBoundingClientRect().height), 0);
        const top = Math.max(0, Math.round(m.top + scrollY));
        el.style.marginLeft = Math.round(m.left - b.left) + 'px'; el.style.marginTop = Math.round(m.top - b.top) + 'px'; el.style.width = Math.round(m.width) + 'px';
        el.style.setProperty('--wm-top', top + Math.round(low) + 'px');
        const h = el.querySelector('.wm-head'); if (h) el.style.setProperty('--wm-head-h', Math.round(h.offsetTop + h.offsetHeight + 10) + 'px'); };
      fit(); if (!el.dataset.fit) { el.dataset.fit = '1'; addEventListener('resize', fit); }
    },
    tiles() {
      if (!d) return [{ id: 'worldmap:title', req: true, span: 12, html: pageTitle('World map', 'World map') }];
      const r = reg();
      if (slug() && !r) return [{ id: 'worldmap:title', req: true, span: 12, html: pageTitle('World map', 'No such regional map', '', html`<a class="pill sm" href="#/worldmap" data-testid="wm-back">Back to World Map</a>`) }];
      return r ? regionTiles(r) : worldTiles();
    },
    events: {
      click: {
        async wmdelworld() { const w = d.world; if (await confirmDialog({ title: `Remove the world map ${w.title}?`, text: 'Its picture and fog go with it. It can only be removed once no regional map is on it.', yes: 'Remove', danger: true })) { try { await api.del('/api/staff/world-maps/' + encodeURIComponent(w.id)); toast('World map removed.'); location.hash = '#/worldmap'; } catch (e) { toast(e.message, 'error'); } } },
        wmzoom(el) { const v = Number(el.dataset.v); zoom = v === 0 ? 1 : Math.max(1, Math.min(4, +(zoom + v * 0.5).toFixed(1))); ctx.update(); },
        wmedit() { edit = !edit; point = null; sel = null; placing = false; sheet = false; if (edit) infoOpen[scope()] = window.innerWidth >= 900 ? (scope() === 'world' ? true : infoOpen.region) : false; ctx.update(); },   // on a phone there is room for one panel
        wminfo() { infoOpen[scope()] = !info(); if (info() && window.innerWidth < 900) { sel = null; sheet = false; } ctx.update(); },
        // Staff, while editing: a click on the map picks the position used by the "add" form below it.
        wmpoint(el, e) {
          const b = el.getBoundingClientRect();
          // While a fog tool is on, pressing and dragging paints (see painter); a click on a marker must not open that map.
          if (fogTool !== 'off') { e.preventDefault(); return; }
          if (e.target.closest('.wm-pin')) return;
          point = { x: Math.round(((e.clientX - b.left) / b.width) * 1000), y: Math.round(((e.clientY - b.top) / b.height) * 1000) }; ctx.update(); },
        // ---- v0.5.19 the live world map
        wmsel(el) { choose(el.dataset.kind, el.dataset.id); ctx.update(); },
        wmunsel() { sel = null; ctx.update(); },
        wmfind(el) { choose(el.dataset.kind, el.dataset.id); q = ''; ctx.update(); showPin(el.dataset.kind, el.dataset.id); },
        wmfindme() { const here = new Set(d.regions.filter(onWorld).map((r) => r.id)); const c = d.characters.find((x) => x.mine && x.regionId && here.has(x.regionId));
          if (!c) { toast('None of your characters is on this map. Share a location from a character sheet first.'); return; } won.mine = true; choose('region', c.regionId); ctx.update(); showPin('region', c.regionId); },
        wmchip(el) { const k = el.dataset.k; won[k] = !won[k]; ctx.update(); const again = document.querySelector(`[data-testid="${el.dataset.testid}"]`); if (again) again.focus(); },
        wmsheet() { sheet = !sheet; if (sheet) { sel = null; infoOpen.world = false; } ctx.update(); },
        wmplace() { if (!placing && d.sightings.filter((s) => s.mine).length >= d.sightingRules.max) { toast(`You have ${d.sightingRules.max} sightings out. Remove one to drop another.`, 'error'); return; } placing = !placing; if (placing) { won.sightings = true; sel = null; sheet = false; } ctx.update(); },
        wmdrop(el, e) { if (e.target.closest('.wm-pin') || Date.now() - panned < 350) return; const b = el.getBoundingClientRect(); sightDialog(clampN(Math.round(((e.clientX - b.left) / b.width) * 1000)), clampN(Math.round(((e.clientY - b.top) / b.height) * 1000))); },
        async wmsightvote(el) { try { const r = await api.put(`/api/world-map/sightings/${encodeURIComponent(el.dataset.id)}/vote`, { gone: el.dataset.v === '1' }); if (r.cleared) { sel = null; toast('That sighting was cleared by votes.'); } await refresh(); } catch (e) { toast(e.message, 'error'); await refresh().catch(() => {}); } ctx.update(); const again = document.querySelector('[data-testid="wm-sight-vote"]'); if (again) again.focus(); },
        async wmsightdel(el) { const s = d.sightings.find((x) => x.id === el.dataset.id); if (!s || !await confirmDialog({ title: 'Remove this sighting?', text: s.mine ? 'It comes off the map for everyone.' : 'It comes off the map for everyone. The player who left it is not told.', yes: 'Remove', danger: true })) return; sel = null; save(() => api.del(`/api/world-map/sightings/${encodeURIComponent(s.id)}`), 'Sighting removed.'); },
        wmmovehere(el) { const c = d.characters.find((x) => x.id === el.dataset.id && x.mine); if (c) save(() => api.patch(`/api/characters/${encodeURIComponent(c.id)}/world-location`, { regionId: el.dataset.region, locationLabel: '' }), `${c.name} is now shown here.`); },
        wmmine(el) { const c = d.characters.find((x) => x.id === el.dataset.id && x.mine); if (c) mineDialog(c); },
        async wmchoose(el) {
          const p = pick(), r = reg(); if (!p || !r) return;
          const body = { regionId: r.id, ...(el.dataset.lm ? { landmarkId: el.dataset.lm } : { locationLabel: '' }) };
          try { await api.patch(`/api/characters/${encodeURIComponent(p.id)}/world-location`, body); toast('Location set.'); ctx.navigate(`/sheet/${p.id}`); } catch (e) { toast(e.message, 'error'); }
        },
        async wmfogall(el) {
          const r = reg(), on1 = el.dataset.v === '1', what = r ? r.name : 'the world map';
          const ok = await confirmDialog(on1
            ? { title: `Cover all of ${what}?`, text: r ? 'Every landmark and marker on this regional map is hidden from players until you reveal it again.' : 'Every region is hidden from players until you reveal it again.', yes: 'Cover the map' }
            : { title: `Reveal all of ${what}?`, text: r ? 'Every landmark and marker on this regional map is shown to players at once.' : 'Every region is shown to players at once, including any you were keeping unknown.', yes: 'Reveal the map' });
          if (ok) save(() => api.put('/api/staff/world-map/fog', { mapId: d.world.id, regionId: r ? r.id : null, op: 'all', value: on1 }), on1 ? 'The whole map is covered.' : 'The whole map is revealed.');
        },
        wmnoart() { const r = reg(); save(() => (r ? api.patch(`/api/staff/regional-maps/${r.id}`, { bgAssetId: null }) : api.patch('/api/staff/world-map', { mapId: d.world.id, bgAssetId: null })), 'Picture removed.'); },
        async wmdelregion() { const r = reg(); if (r && await confirmDialog({ title: `Delete the ${r.name} map?`, text: 'Its landmarks go with it, and every session, character and memorial placed on it comes off the map. Nobody\'s character or game is otherwise changed.', yes: 'Delete map', danger: true })) { try { await api.del(`/api/staff/regional-maps/${r.id}`); toast('Regional map deleted.'); ctx.navigate('/worldmap'); } catch (e) { toast(e.message, 'error'); } } },
        wmdellm(el) { const r = reg(); save(() => api.patch(`/api/staff/regional-maps/${r.id}`, { landmarks: r.landmarks.filter((l) => l.id !== el.dataset.id) }), 'Landmark removed.'); },
      },
      input: {
        wmq(el) { q = el.value; const at = el.selectionStart; ctx.update(); const again = document.getElementById('wm-q'); if (again && document.activeElement !== again) { again.focus(); try { again.setSelectionRange(at, at); } catch { /* not a text box */ } } },
      },
      change: {
        wmnpcplace(el) { const n = d.npcs.find((x) => x.id === el.dataset.id); if (!n) return; const home = document.getElementById('wm-npc-home').value || null; let seen = document.getElementById('wm-npc-seen').value || null; if (seen === home) seen = null;
          const id = el.id; save(() => api.put(`/api/staff/world-map/npcs/${encodeURIComponent(n.id)}`, { homeRegionId: home, seenRegionId: seen }), 'Saved.').then(() => { const again = document.getElementById(id); if (again) again.focus(); }); },
        wmpickmap(el) { location.hash = `#/worldmap${qsFor(el.value)}`; },
        async wmpreview(el) { asPlayer = el.checked; if (asPlayer) { edit = false; point = null; } try { await refresh(); } catch (e) { toast(e.message, 'error'); } ctx.update(); const again = document.getElementById('wm-preview'); if (again) again.focus(); },
        wmfogtool(el) { fogTool = el.value; point = null; ctx.update(); const again = document.getElementById('wm-fogtool'); if (again) again.focus(); },
        wmbrush(el) { brush = Number(el.value) || 1; },
        wmshape(el) { shape = el.value === 'round' ? 'round' : 'square'; },
        wmlmflag(el) { const r = reg(); const f = el.dataset.f; save(() => api.patch(`/api/staff/regional-maps/${r.id}`, { landmarks: r.landmarks.map((l) => (l.id === el.dataset.id ? { ...l, [f]: el.checked } : l)) }), 'Saved.'); },
        wmlayer(el) { on[el.dataset.k] = el.checked; ctx.update(); const again = document.getElementById(el.id); if (again) again.focus(); },
        async wmart(el) { const f = el.files[0]; el.value = ''; if (!f) return; const r = reg(); const dims = await new Promise((res) => { const im = new Image(), u = URL.createObjectURL(f); im.onload = () => { URL.revokeObjectURL(u); res([im.naturalWidth, im.naturalHeight]); }; im.onerror = () => { URL.revokeObjectURL(u); res([1600, 1000]); }; im.src = u; });
          const up = await cropUpload(f, { title: 'Frame the map', ratio: Math.max(0.4, Math.min(2.5, dims[0] / dims[1])),  purpose: 'worldmap', type: 'image/png', alt: r ? r.name : d.world.title }); if (up) save(() => (r ? api.patch(`/api/staff/regional-maps/${r.id}`, { bgAssetId: up.assetId }) : api.patch('/api/staff/world-map', { mapId: d.world.id, bgAssetId: up.assetId })), 'Map picture set.'); },
      },
      submit: {
        wmsightrule(f) { const n = Math.round(Number(new FormData(f).get('votes'))); save(() => api.patch('/api/staff/world-map/sightings', { votesToClear: n }), 'Saved.'); },
        wmworld(f) { const fd = new FormData(f); save(() => api.patch('/api/staff/world-map', { mapId: d.world.id, title: String(fd.get('title')).trim(), scaleLabel: String(fd.get('scaleLabel')).trim(), theme: String(fd.get('theme')), announcement: String(fd.get('announcement')) }), 'World map saved.'); },
        wmaddregion(f) { const fd = new FormData(f); point = null; save(() => api.post('/api/staff/regional-maps', { name: String(fd.get('name')).trim(), worldX: num(fd, 'x', 500), worldY: num(fd, 'y', 500), worldId: d.world.id }), 'Regional map added.'); },
        async wmaddworld(f) { const title = String(new FormData(f).get('title')).trim(); try { const r = await api.post('/api/staff/world-maps', { title }); toast('World map added.'); location.hash = `#/worldmap${qsFor(r.world.id)}`; } catch (e) { toast(e.message, 'error'); } },
        wmregion(f) { const fd = new FormData(f), r = reg(); save(() => api.patch(`/api/staff/regional-maps/${r.id}`, { name: String(fd.get('name')).trim(), parentRegion: String(fd.get('parentRegion')).trim(), theme: String(fd.get('theme')), worldX: num(fd, 'worldX', r.worldX), worldY: num(fd, 'worldY', r.worldY), description: String(fd.get('description')), statusUpdate: String(fd.get('statusUpdate')) }), 'Regional map saved.'); },
        wmaddlm(f) { const fd = new FormData(f), r = reg(); point = null; save(() => api.patch(`/api/staff/regional-maps/${r.id}`, { landmarks: [...r.landmarks, { name: String(fd.get('name')).trim(), kind: String(fd.get('kind')).trim() || 'landmark', x: num(fd, 'x', 500), y: num(fd, 'y', 500), note: String(fd.get('note')).trim(), players: fd.get('players') === 'on', expedition: fd.get('expedition') === 'on', hidden: fd.get('hidden') === 'on' }] }), 'Landmark added.'); },
      },
    },
  };
}
