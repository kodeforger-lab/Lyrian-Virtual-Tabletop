// table/planner.js (v0.5.5): the expedition planner, built to the owner's boards 11a and 11b. Opened from table setup
// (table.html?game=...&prep=1), GM only. Two views: the expedition map, where scenes are laid out and linked, and the table for one
// scene with the Inspector, which does every part of setting the scene up. No step is required and nothing counts progress: each layer
// only says whether the scene uses it. The server decides everything; this file draws and asks.
import { html, dialog, toast } from '../ui.js';
import { icon, named } from '../symbols.js';
import { store, ui, snap, activeScene } from './context.js';
import { sceneNameHtml, lightHtml, sceneGridHtml, scenePath } from './panels.js';
import { openProp } from './props.js';

const PREP = new URLSearchParams(location.search).has('prep');
export const STEPS = ['Map size and layout', 'Dynamic lighting', 'Token placement', 'Prop placement', 'Loot building', 'Review', 'Scene tester'];
const LAYER = ['map', 'light', 'tokens', 'props', 'loot'], LAYER_NAME = { map: 'Map layout', light: 'Lighting', tokens: 'Tokens', props: 'Props', loot: 'Loot' };
const NW = 210, NH = 104;
export const planning = () => PREP && !!snap() && snap().me.role === 'gm';
export const plan = () => (ui.plan || (ui.plan = { view: 'map', sel: '', step: 0, link: null, exp: null, test: null }));
export const testing = () => (planning() && plan().view === 'scene' ? plan().test : null);
const call = async (m, p, b) => { try { return await store.call(m, p, b); } catch (e) { toast(e.message, 'error'); return null; } };
const E = encodeURIComponent;
export async function loadExpedition(render) { const r = await call('GET', '/expedition'); if (r) { plan().exp = r; if (!r.scenes.some((s) => s.id === plan().sel)) plan().sel = (r.scenes.find((s) => s.live) || r.scenes[0] || {}).id || ''; } if (render) render(); }
const scenes = () => (plan().exp ? plan().exp.scenes : []);
const sceneOf = (id) => scenes().find((s) => s.id === id);
const inUse = (L) => LAYER.filter((k) => L[k]).map((k) => LAYER_NAME[k]);

// ---------------------------------------------------------------- 11a: the expedition map
export function expBoard() {
  const P = plan(), list = scenes(), W = Math.max(1200, ...list.map((s) => s.mapx + NW + 200)), H = Math.max(700, ...list.map((s) => s.mapy + NH + 200));
  const mid = (s) => ({ x: s.mapx + NW / 2, y: s.mapy + NH / 2 });
  const lines = list.flatMap((s) => s.links.map((l) => { const t = sceneOf(l.to); return t ? { a: mid(s), b: mid(t), l, from: s.id } : null; }).filter(Boolean));
  // labels of links between the same two scenes are stacked, not laid on top of each other
  const seen = new Map(); for (const x of lines) { const k = [x.from, x.l.to].sort().join('|'); x.n = seen.get(k) || 0; seen.set(k, x.n + 1); }
  return html`<div class="expboard" data-testid="exp-board" style="width:${W}px;height:${H}px" aria-label="Expedition map">
    <svg class="explines" width="${W}" height="${H}" aria-hidden="true">${lines.map((x) => html`<line x1="${x.a.x}" y1="${x.a.y}" x2="${x.b.x}" y2="${x.b.y}"></line>`)}</svg>
    ${lines.map((x) => html`<button type="button" class="chip au explabel" data-act="elsel" data-from="${x.from}" data-id="${x.l.id}" data-testid="exp-line-label" style="left:${(x.a.x + x.b.x) / 2}px;top:${(x.a.y + x.b.y) / 2 + x.n * 26}px" ${named(`Edit the link ${x.l.label}`)}>${x.l.label}${x.l.unplaced ? ' (to place)' : ''}</button>`)}
    ${list.map((s) => html`<button type="button" class="expnode ${P.sel === s.id ? 'on' : ''} ${P.link && P.link.from === s.id ? 'from' : ''}" data-act="expsel" data-ptr="expnode" data-id="${s.id}" data-key="en-${s.id}" data-testid="exp-node" style="left:${s.mapx}px;top:${s.mapy}px;width:${NW}px;min-height:${NH}px">
      <b>${s.name}</b><span class="row">${s.live ? html`<span class="chip g">Live</span>` : ''}${s.prepared ? html`<span class="chip t">Saved</span>` : ''}${s.carried ? html`<span class="chip">From the last expedition</span>` : ''}</span>
      <span class="sub">${inUse(s.layers).length ? `In use: ${inUse(s.layers).join(', ')}` : 'Nothing set up yet'}</span></button>`)}
    ${list.length ? '' : html`<div class="sub pad">No scenes yet. Add one from the Expedition window.</div>`}</div>`;
}
/** The Expedition window on the expedition map: the name and save, adding and linking scenes, and the scene that is picked. */
export function expBody() {
  const P = plan(), x = P.exp; if (!x) return html`<div class="sub">Loading the expedition.</div>`;
  const s = sceneOf(P.sel);
  return html`<form class="f" data-form="expsave"><label class="f" for="exp-name">Expedition name<input id="exp-name" name="name" maxlength="60" required value="${x.expedition.name}" placeholder="Name this expedition" data-testid="exp-name"></label>
      <div class="row"><span class="sub grow" data-testid="exp-saved">${x.expedition.id ? 'Saved to your expeditions. Save again after changes; a different name saves a separate expedition and keeps this one.' : 'Not saved yet. Saved expeditions are loaded from table setup.'}</span><button type="submit" class="ib gold" data-testid="exp-save" ${named('Save this expedition')}>${icon('save')}</button></div></form>
    <div class="row"><button type="button" class="ib" data-act="expadd" data-testid="exp-add" ${named('Add a scene')}>${icon('plus')}</button><button type="button" class="ib ${P.link ? 'gold' : ''}" data-act="explink" aria-pressed="${String(!!P.link)}" data-testid="exp-link" ${named('Link scenes: pick the scene it leaves from, then the scene it leads to')}>${icon('link')}</button>
      <span class="sub grow">${P.link ? (P.link.from ? `Now pick the scene ${sceneOf(P.link.from) ? sceneOf(P.link.from).name : ''} leads to.` : 'Pick the scene the link leaves from.') : 'Drag a scene to arrange the map.'}</span></div>
    ${s ? html`<fieldset class="hblist" data-testid="exp-picked"><legend>${s.name}</legend>
      <div class="sub">${inUse(s.layers).length ? `In use: ${inUse(s.layers).join(', ')}.` : 'Nothing set up yet.'}</div>
      ${s.links.length ? html`<div class="sub">Links from this scene. Change what one is called or where it leads, add the way back, or remove it.</div>` : ''}
      ${s.links.map((l) => { const back = (sceneOf(l.to) || { links: [] }).links.some((b) => b.to === s.id); return html`<div class="elink" data-key="el-${l.id}" data-testid="exp-link-row">
        <div class="row"><span class="chip">${l.via === 'zone' ? 'Load zone' : 'Prop'}</span>${l.unplaced ? html`<span class="chip au">To place</span>` : ''}<span class="grow"></span>
          ${back ? html`<span class="chip g">Both ways</span>` : html`<button type="button" class="ib sm" data-act="eback" data-to="${l.to}" data-via="${l.via}" data-testid="exp-link-back" ${named(`Add the way back from ${(sceneOf(l.to) || {}).name || 'that scene'}`)}>${icon('reply')}</button>`}
          <button type="button" class="ib sm danger" data-act="edel" data-id="${l.id}" data-via="${l.via}" data-testid="exp-link-del" ${named(l.via === 'zone' ? `Remove the load zone ${l.label}` : `Stop ${l.label} leading anywhere (the prop stays)`)}>${icon('trash')}</button></div>
        <div class="row"><label class="f grow" for="el-n-${l.id}">Called<input id="el-n-${l.id}" maxlength="${l.via === 'zone' ? 40 : 60}" value="${l.label}" data-change="elabel" data-id="${l.id}" data-via="${l.via}" data-testid="exp-link-name"></label>
          <label class="f grow" for="el-t-${l.id}">Leads to<select id="el-t-${l.id}" data-change="eto" data-id="${l.id}" data-via="${l.via}" data-testid="exp-link-to">${scenes().filter((o) => o.id !== s.id).map((o) => html`<option value="${o.id}" ${l.to === o.id ? 'selected' : ''}>${o.name}</option>`)}</select></label></div></div>`; })}
      <div class="row"><span class="grow"></span><button type="button" class="ib gold" data-act="expopen" data-id="${s.id}" data-testid="exp-open" ${named(`Open ${s.name} to set it up`)}>${icon('enter')}</button></div></fieldset>` : ''}`;
}
function linkDialog(from, to, render) {
  const a = sceneOf(from), b = to ? sceneOf(to) : null;
  const d = dialog({ title: b ? `Link ${a.name} to ${b.name}` : `Link ${a.name} to a new scene`, testid: 'exp-link-dialog', body: html`<form class="f" data-form="mklink">
    ${b ? '' : html`<label class="f" for="lk-n">Name of the new scene<input id="lk-n" name="newName" maxlength="60" required></label>`}
    <fieldset class="hblist"><legend>The party goes through</legend><label class="opt" for="lk-z"><input type="radio" id="lk-z" name="via" value="zone" checked><span>A load zone</span></label><label class="opt" for="lk-p"><input type="radio" id="lk-p" name="via" value="prop"><span>A prop that leads there</span></label></fieldset>
    <label class="opt" for="lk-b"><input type="checkbox" id="lk-b" name="both" checked><span>Both ways</span></label>
    <div class="sub">It is put in the middle of the scene's map, marked "to place". Move it to where it belongs inside the scene.</div>
    <div class="row"><span class="grow"></span><button type="button" class="ib" data-act="close" ${named('Cancel')}>${icon('close')}</button><button type="submit" class="ib gold" data-testid="exp-link-save" ${named('Save the link')}>${icon('save')}</button></div></form>`,
  events: { submit: { async mklink(f) { const v = new FormData(f); const r = await call('POST', '/expedition/links', { from, ...(to ? { to } : { newName: String(v.get('newName')).trim() }), via: v.get('via'), both: v.get('both') === 'on' }); if (!r) return; plan().exp = r; plan().link = null; d.close(); await store.reload(); toast('Linked.'); render(); } } } });
}

// ---------------------------------------------------------------- 11b: the Inspector on the scene's table
const step = (i, sc, body, used) => { const P = plan(), open = P.step === i;
  return html`<section class="pstep ${open ? 'on' : ''}" data-key="ps-${i}"><button type="button" class="psh" data-act="pstep" data-i="${i}" aria-expanded="${String(open)}" data-testid="pstep-${i}"><span class="pn">${i + 1}</span><span class="grow">${STEPS[i]}</span>${used === undefined ? '' : html`<span class="chip ${used ? 'g' : ''}" data-testid="puse-${i}">${used ? 'In use' : 'Not used'}</span>`}</button>${open ? html`<div class="psb">${body()}</div>` : ''}</section>`; };
const propChips = (p, all) => html`${p.hidden ? html`<span class="chip">Hidden</span>` : ''}${p.blocksSight ? html`<span class="chip">Blocks sight</span>` : ''}${p.toScene ? html`<span class="chip au">To ${(all.find((x) => x.id === p.toScene) || {}).name || 'a scene'}</span>` : ''}${(p.links || []).length ? html`<span class="chip">Linked</span>` : ''}${p.find || p.lock ? html`<span class="chip">Check</span>` : ''}${p.unplaced ? html`<span class="chip au">To place</span>` : ''}`;
export function inspBody() {
  const P = plan(), sc = activeScene(), s = snap(); if (!sc) return html`<div class="sub">No scene is open.</div>`;
  const others = s.scenes.filter((x) => x.id !== sc.id), props = sc.props || [], npcs = sc.tokens.filter((t) => t.npc), zones = sc.zones || [];
  const loot = props.filter((p) => p.kind === 'item' || p.kind === 'container');
  const L = { map: !!sc.bgUrl || zones.length > 0 || !!sc.spawn, light: !!(sc.light && sc.light.on), tokens: npcs.length > 0, props: props.length > 0, loot: loot.some((p) => p.kind === 'item' || (p.contents || []).length > 0) };
  const dest = (z) => html`<select data-change="pzto" data-z="${z.id}" aria-label="Where ${z.label || 'this load zone'} leads" data-testid="pz-to">${others.map((x) => html`<option value="${x.id}" ${z.to === x.id ? 'selected' : ''}>${x.name}</option>`)}<option value="__new">A new scene, made and linked</option></select>`;
  const T = P.test;
  return html`<div class="pinsp" data-testid="inspector">
    ${step(0, sc, () => html`${sceneNameHtml(sc)}${sceneGridHtml(sc)}
      <fieldset class="hblist" data-testid="pzones"><legend>Load zones and arrival</legend>
        ${zones.map((z) => html`<div class="row" data-key="pz-${z.id}"><span class="grow">${z.label || 'Load zone'}${z.unplaced ? html` <span class="chip au">To place</span>` : ''}</span>${dest(z)}<button type="button" class="ib sm ${P.placing === z.id ? 'gold' : ''}" data-act="pzplace" data-z="${z.id}" data-testid="pz-place" ${named(`Put ${z.label || 'this load zone'} on the map: draw its rectangle`)}>${icon('locate')}</button><button type="button" class="ib sm" data-act="pzdel" data-z="${z.id}" ${named(`Remove ${z.label || 'this load zone'}`)}>${icon('trash')}</button></div>`)}
        <div class="row"><button type="button" class="ib sm ${ui.tool === 'zone' ? 'gold' : ''}" data-act="tool" data-t="zone" aria-label="Zone" data-testid="pz-draw" ${named('Draw a load zone on the map')}>${icon('zone')}</button><span class="sub grow">${P.placing ? 'Draw the rectangle on the map where this load zone belongs.' : 'Draw a rectangle on the map, then choose the scene it leads to or make a new one.'}</span></div>
        <div class="sub">The party arrives ${sc.spawn ? 'where you set it' : 'in the middle of the map'}.</div></fieldset>`, L.map)}
    ${step(1, sc, () => lightHtml(sc), L.light)}
    ${step(2, sc, () => html`<div class="row"><button type="button" class="ib sm" data-act="win" data-w="comp" data-testid="pstep-comp" ${named('Open the compendium to place monsters and NPCs')}>${icon('compendium')}</button><span class="sub grow">Every monster and NPC in the compendium has a place button beside it. The Compendium list and the Homebrew list are kept apart.</span></div>
      ${npcs.map((t) => html`<div class="brow" data-key="pt-${t.id}"><b class="grow">${t.name}</b>${t.hidden ? html`<span class="chip">Hidden</span>` : ''}${t.light && t.light.ft ? html`<span class="chip">Light ${t.light.ft} ft</span>` : ''}<button type="button" class="ib sm" data-act="seltok" data-id="${t.id}" ${named(`Open ${t.name}`)}>${icon('edit')}</button></div>`)}${npcs.length ? '' : html`<div class="sub">No monsters or NPCs in this scene.</div>`}`, L.tokens)}
    ${step(3, sc, () => html`<div class="row"><button type="button" class="ib sm" data-act="win" data-w="comp" ${named('Open the compendium to place props')}>${icon('compendium')}</button><span class="sub grow">Open a prop to link it, group it, make it lead to a scene, or set a check to find or unlock it.</span></div>
      ${props.map((p) => html`<div class="brow" data-key="pp-${p.id}"><b class="grow">${p.name}</b>${propChips(p, s.scenes)}<button type="button" class="ib sm" data-act="pprop" data-id="${p.id}" data-testid="pprop" ${named(`Open ${p.name}`)}>${icon('edit')}</button></div>`)}${props.length ? '' : html`<div class="sub">No props in this scene.</div>`}`, L.props)}
    ${step(4, sc, () => html`${loot.map((p) => html`<div class="brow" data-key="pl-${p.id}"><b class="grow">${p.name}</b><span class="chip">${p.kind === 'item' ? 'Item on the map' : `${(p.contents || []).length} inside`}</span><button type="button" class="ib sm" data-act="pprop" data-id="${p.id}" ${named(`Open ${p.name}`)}>${icon('edit')}</button></div>`)}
      <div class="sub">${loot.length ? 'Open a container to change what is inside it. Each item comes from the Compendium list or the Homebrew list.' : 'Place a container or an item from the compendium in Prop placement; what it holds is set here.'}</div>`, L.loot)}
    ${step(5, sc, () => html`<dl class="kv" data-testid="preview-list">${LAYER.map((k) => html`<dt>${LAYER_NAME[k]}</dt><dd>${L[k] ? 'In use' : 'Not used'}${k === 'map' ? `: ${sc.cols} by ${sc.rows}, ${zones.length} load zone${zones.length === 1 ? '' : 's'}` : k === 'light' && L.light ? `: ${sc.light.place === 'enclosed' ? 'inside' : sc.light.sky}` : k === 'tokens' ? `: ${npcs.length}` : k === 'props' ? `: ${props.length}` : ''}</dd>`)}</dl>`)}
    ${step(6, sc, () => html`<label class="f" for="pt-as">See the scene as<select id="pt-as" data-testid="ptest-as">${[['', 'A player with no token here'], ...s.party.map((c) => [c.characterId, c.name])].map(([v, n]) => html`<option value="${v}" ${T && T.as === v ? 'selected' : ''}>${n}</option>`)}</select></label>
      <div class="row"><button type="button" class="ib ${T ? '' : 'gold'}" data-act="ptest" data-testid="ptest-go" ${named('Show the scene as that player is sent it')}>${icon('play')}</button>${T ? html`<button type="button" class="ib" data-act="ptestoff" data-testid="ptest-stop" ${named('Stop testing')}>${icon('stop')}</button>` : ''}<span class="sub grow" data-testid="ptest-note">${T ? `Testing: ${T.count} token${T.count === 1 ? '' : 's'} and ${T.props} prop${T.props === 1 ? '' : 's'} are sent to this player.${T.as && !T.hasToken ? ' Their token is not in this scene, so they see only what is lit.' : ''}` : 'The map shows exactly what the server would send that player: fog, darkness, hidden things and cover applied.'}</span></div>`)}
    <div class="row"><span class="sub grow" data-testid="psaved">${(sceneOf(sc.id) || {}).prepared ? 'Saved as prepared.' : 'Changes are kept as you make them.'}</span><button type="button" class="pill gold" data-act="psave" data-testid="psave">Save scene</button></div></div>`;
}
/** The bar over the map in a scene: back to the expedition map. */
export const planBar = () => html`<div class="planbar" data-testid="planbar"><button type="button" class="ib" data-act="expback" data-testid="exp-back" ${named('Return to the expedition map')}>${icon('back')}</button><b>Return to the expedition map</b>${testing() ? html`<span class="chip au">Scene tester</span>` : ''}</div>`;

export function plannerActions(ctx, hooks) {
  const render = hooks.render, sc = () => activeScene();
  let drag = null;
  // While a scene card is dragged only that card is moved, by hand; the page is drawn again once, when it is let go.
  const move = (e) => { if (!drag) return; const s = sceneOf(drag.id); if (!s) return; s.mapx = Math.max(0, Math.min(4000, drag.x0 + (e.clientX - drag.cx))); s.mapy = Math.max(0, Math.min(4000, drag.y0 + (e.clientY - drag.cy))); drag.moved = drag.moved || Math.abs(e.clientX - drag.cx) + Math.abs(e.clientY - drag.cy) > 4; if (drag.moved) { ui.busy = true; drag.el.style.left = `${s.mapx}px`; drag.el.style.top = `${s.mapy}px`; } };
  const up = async () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); const d = drag; drag = null; ui.busy = false; if (d && d.moved) { const s = sceneOf(d.id); ui.planDragged = Date.now(); render(); await call('PATCH', `/expedition/scenes/${E(d.id)}`, { mapx: Math.round(s.mapx), mapy: Math.round(s.mapy) }); } };
  return {
    pointerdown: { expnode(el, e) { const s = sceneOf(el.dataset.id); if (!s || plan().link) return; drag = { id: s.id, el, x0: s.mapx, y0: s.mapy, cx: e.clientX, cy: e.clientY, moved: false }; addEventListener('pointermove', move); addEventListener('pointerup', up); } },
    click: {
      expsel(el) { const P = plan(); if (Date.now() - (ui.planDragged || 0) < 250) return; const id = el.dataset.id;
        if (P.link) { if (!P.link.from) { P.link.from = id; render(); return; } if (P.link.from === id) return; linkDialog(P.link.from, id, render); return; }
        P.sel = id; render(); },
      // v0.5.9: links are edited where they are drawn. A link is a load zone (in the scene's own data) or a prop that leads to a scene.
      elsel(el) { const P = plan(); P.sel = el.dataset.from; P.link = null; render(); const f = document.getElementById(`el-n-${el.dataset.id}`); if (f) f.focus(); },
      async edel(el) { const P = plan(), sid = P.sel; const ok = el.dataset.via === 'zone' ? await call('DELETE', `/scenes/${E(sid)}/zones/${E(el.dataset.id)}`) : await call('PATCH', `/props/${E(el.dataset.id)}`, { toScene: '' }); if (ok) { await store.reload(); await loadExpedition(); toast('Link removed.'); render(); } },
      async eback(el) { const P = plan(); const r = await call('POST', '/expedition/links', { from: el.dataset.to, to: P.sel, via: el.dataset.via }); if (r) { P.exp = r; await store.reload(); toast('Way back added. Place it inside that scene.'); render(); } },
      explink() { const P = plan(); P.link = P.link ? null : { from: '' }; render(); },
      async expadd() { const P = plan(); if (P.link && P.link.from) { linkDialog(P.link.from, '', render); return; } const r = await call('POST', '/scenes', { name: `Scene ${scenes().length + 1}` }); if (!r) return; await store.reload(); await loadExpedition(); plan().sel = r.scene.id; render(); },
      expopen(el) { const P = plan(); ui.sceneId = el.dataset.id; P.view = 'scene'; P.step = 0; P.test = null; ui.wins.insp.open = true; ui.wins.insp.min = false; render(); },
      async expback() { const P = plan(); P.view = 'map'; P.test = null; ui.tool = 'select'; ui.wins.exp.open = true; ui.wins.exp.min = false; await loadExpedition(render); },
      pstep(el) { const P = plan(), i = +el.dataset.i; P.step = P.step === i ? -1 : i; if (i !== 6) P.test = null; render(); },
      pprop(el) { openProp(el.dataset.id, render); },
      pzplace(el) { const P = plan(); P.placing = P.placing === el.dataset.z ? '' : el.dataset.z; ui.tool = P.placing ? 'zone' : 'select'; render(); },
      async pzdel(el) { const s = sc(); if (await call('DELETE', `${scenePath(s)}/zones/${E(el.dataset.z)}`)) { await store.reload(); render(); } },
      async psave() { const s = sc(); const r = await call('PATCH', `/expedition/scenes/${E(s.id)}`, { prepared: true }); if (r) { plan().exp = r; toast('Scene saved.'); render(); } },
      async ptest() { const s = sc(), as = document.getElementById('pt-as').value; const r = await call('GET', `/expedition/preview/${E(s.id)}${as ? `?as=${E(as)}` : ''}`); if (!r) return; plan().test = { as, scene: r.scene, hasToken: r.hasToken, count: r.scene.tokens.length, props: (r.scene.props || []).length }; render(); },
      ptestoff() { plan().test = null; render(); },
    },
    change: {
      async elabel(el) { const P = plan(), name = el.value.trim(); if (!name) { render(); return; } const ok = el.dataset.via === 'zone' ? await call('PATCH', `/expedition/zones/${E(el.dataset.id)}`, { sceneId: P.sel, label: name.slice(0, 40) }) : await call('PATCH', `/props/${E(el.dataset.id)}`, { name: name.slice(0, 60) }); if (ok) { await store.reload(); await loadExpedition(); render(); } },
      async eto(el) { const P = plan(); const ok = el.dataset.via === 'zone' ? await call('PATCH', `/expedition/zones/${E(el.dataset.id)}`, { sceneId: P.sel, to: el.value }) : await call('PATCH', `/props/${E(el.dataset.id)}`, { toScene: el.value }); if (ok) { await store.reload(); await loadExpedition(); toast('Link changed.'); render(); } },
      async pzto(el) { const s = sc(); let to = el.value;
        if (to === '__new') { const r = await call('POST', '/scenes', { name: `${s.name}: next`.slice(0, 60) }); if (!r) return; to = r.scene.id; toast(`Made ${r.scene.name} and linked it. Rename it from the expedition map.`); }
        if (await call('PATCH', `/expedition/zones/${E(el.dataset.z)}`, { sceneId: s.id, to })) { await store.reload(); render(); } },
    },
    submit: { async expsave(f) { const r = await call('PUT', '/expedition', { name: String(new FormData(f).get('name')).trim() }); if (r) { plan().exp = r; toast('Expedition saved.'); render(); } } },
  };
}
