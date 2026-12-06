// table/props.js (v0.5.0, homebrew package HB-16): the Props layer in the browser. A prop is a thing on the map, never a token.
// The GM clicks a prop to edit that one copy; a player clicks it to read it, open it or pick it up. The server decides what each
// person is sent and what a click does; nothing here hides anything.
import { html, dialog, confirmDialog, toast } from '../ui.js';
import { icon, named } from '../symbols.js';
import { store, activeScene, isGm, snap } from './context.js';
import { SKILLS, SKILL_NAMES, TARGETS } from '../rules/skills.js';

const LINK_DO = { reveal: 'Show it', hide: 'Hide it', unlock: 'Unlock it', lock: 'Lock it', trigger: 'Set it off' };
const skillOpts = (cur) => html`<option value="">None</option>${Object.entries(SKILLS).map(([sub, list]) => html`<optgroup label="${sub}">${list.map((k) => html`<option ${cur === k ? 'selected' : ''}>${k}</option>`)}</optgroup>`)}`;
const dcOpts = () => html`<datalist id="pp-dcs">${TARGETS.map(([n, name]) => html`<option value="${n}">${name} task</option>`)}</datalist>`;

const KIND = { scenery: 'Scenery', container: 'Container', hazard: 'Hazard', item: 'Item' };
const find = (id) => { for (const s of snap().scenes) { const p = (s.props || []).find((x) => x.id === id); if (p) return p; } return null; };
const call = async (method, path, body) => { try { return await store.call(method, path, body); } catch (e) { toast(e.message, 'error'); return null; } };

// A redraw can remove the button that had the focus; the dialog takes it back so Escape and Tab keep working.
const keep = (d) => { if (!d.closed && !d.el.contains(document.activeElement)) d.el.focus(); };

/** The layer's markup, drawn below the tokens. Sizes are in feet on the prop and become pixels here. */
export function propsLayer(sc, o) {
  const gm = o.role === 'gm', px = (ft) => (ft / (sc.ft || 5)) * sc.cell;
  return html`<div class="mprops">${(sc.props || []).map((p) => {
    const label = `${p.name}, ${KIND[p.kind] || 'prop'}${p.hidden ? ', hidden from players' : ''}${p.edited ? ', contents changed' : ''}${p.spent ? ', spent' : ''}${p.state === 'opened' ? ', opened' : ''}. ${gm ? 'Press Enter to edit it. Drag to move it.' : 'Press Enter to use it.'}`;
    return html`<button type="button" class="mprop k-${p.kind} ${p.hidden ? 'hid' : ''} ${p.found ? 'found' : ''} ${p.edited ? 'edited' : ''} ${p.spent ? 'spent' : ''} ${p.state === 'opened' ? 'opened' : ''}" data-key="prop-${p.id}" data-act="prop" data-pid="${p.id}" data-mv="${gm ? 1 : ''}" data-testid="map-prop"
      style="left:${p.x}px;top:${p.y}px;width:${px(p.w)}px;height:${px(p.h)}px;transform:translate(-50%,-50%) rotate(${p.rot || 0}deg);${p.assetUrl ? `background-image:url('${String(p.assetUrl).replace(/[^\w/.:-]/g, '')}')` : ''}" aria-label="${label}"><span>${p.assetUrl ? '' : p.name}</span></button>`;
  })}</div>`;
}

/** Applies a "prop" event from the stream to the snapshot. */
export function applyPropEvent(sn, d) {
  if (d.removed) { sn.scenes.forEach((s) => { s.props = (s.props || []).filter((p) => p.id !== d.removed); }); return; }
  if (!d.prop) return;
  const s = sn.scenes.find((x) => x.id === d.prop.sceneId); if (!s) return;
  s.props = s.props || []; const i = s.props.findIndex((p) => p.id === d.prop.id); if (i >= 0) s.props[i] = d.prop; else s.props.push(d.prop);
}
const put = (p) => { if (p) applyPropEvent(snap(), { prop: p }); };

/** The GM places a copy of an entry in the middle of the scene being looked at. */
export async function placePropFromEntry(e, render) {
  const sc = activeScene(); if (!sc) { toast('Open a scene first.', 'error'); return false; }
  const r = await call('POST', `/scenes/${encodeURIComponent(sc.id)}/props`, { x: Math.round(((sc.cols || 32) * sc.cell) / 2), y: Math.round(((sc.rows || 20) * sc.cell) / 2), entryId: e.id });
  if (!r) return false; put(r.prop); toast(`${e.name} placed on the Props layer.`); if (render) render(); return true;
}

export function openProp(id, render) { return isGm() ? gmCard(id, render) : playerCard(id, render); }

// ---------- the GM edit card: this one copy only ----------
function gmCard(id, render) {
  let p = find(id); if (!p) return; let rows = JSON.parse(JSON.stringify(p.contents || [])); let links = JSON.parse(JSON.stringify(p.links || []));
  const others = () => ((snap().scenes.find((x) => x.id === p.sceneId) || {}).props || []).filter((x) => x.id !== p.id);
  const groups = () => [...new Set(((snap().scenes.find((x) => x.id === p.sceneId) || {}).props || []).map((x) => x.group).filter(Boolean))];
  const P = `/props/${encodeURIComponent(id)}`;
  const body = () => html`<form class="f" data-form="propsave">
    <div class="row"><span class="chip">${KIND[p.kind]}</span>${p.edited ? html`<span class="chip au" data-testid="prop-edited">Contents changed from the starting stock</span>` : ''}${p.spent ? html`<span class="chip b">Spent</span>` : ''}${p.state === 'opened' ? html`<span class="chip">Opened</span>` : ''}</div>
    <div class="row"><label class="f grow" for="pp-name">Name<input id="pp-name" name="name" maxlength="60" required value="${p.name}"></label><label class="f" for="pp-w">Width (ft)<input id="pp-w" class="nin" name="widthFt" type="number" min="1" max="200" step="0.5" value="${p.w}"></label><label class="f" for="pp-h">Depth (ft)<input id="pp-h" class="nin" name="depthFt" type="number" min="1" max="200" step="0.5" value="${p.h}"></label><label class="f" for="pp-rot">Turned (degrees)<input id="pp-rot" class="nin" name="rot" type="number" min="0" max="359" step="15" value="${p.rot || 0}" data-testid="prop-rot"></label></div>
    <div class="row"><label class="opt" for="pp-hid"><input type="checkbox" id="pp-hid" name="hidden" ${p.hidden ? 'checked' : ''} data-testid="prop-hidden"><span>Hidden from players</span></label><label class="opt" for="pp-bs"><input type="checkbox" id="pp-bs" name="blocksSight" ${p.blocksSight ? 'checked' : ''} data-testid="prop-blocks-sight"><span>Blocks sight (cover or smoke)</span></label><label class="opt" for="pp-lock"><input type="checkbox" id="pp-lock" name="locked" ${p.locked ? 'checked' : ''} data-testid="prop-locked"><span>Locked</span></label><label class="f" for="pp-reach">Players can use it from<select id="pp-reach" name="reach">${['5ft', '10ft', 'anywhere'].map((r) => html`<option value="${r}" ${p.reach === r ? 'selected' : ''}>${r === 'anywhere' ? 'Anywhere' : r}</option>`)}</select></label></div>
    <fieldset class="hblist" data-testid="prop-linking"><legend>Linking</legend>
      <div class="row"><label class="f grow" for="pp-group">Group (moves, hides and shows together)<input id="pp-group" name="group" maxlength="40" value="${p.group || ''}" list="pp-groups" data-testid="prop-group"></label><datalist id="pp-groups">${groups().map((g) => html`<option value="${g}"></option>`)}</datalist>
        <label class="f grow" for="pp-to">Leads to scene (the GM is asked who goes)<select id="pp-to" name="toScene" data-testid="prop-toscene"><option value="">Nowhere</option>${snap().scenes.filter((x) => x.id !== p.sceneId).map((x) => html`<option value="${x.id}" ${p.toScene === x.id ? 'selected' : ''}>${x.name}</option>`)}<option value="__new">A new scene, made and linked</option></select></label></div>
      ${links.map((l, i) => html`<div class="row" data-link="${i}"><label class="f grow" for="pp-lt-${i}">When a player uses this<select id="pp-lt-${i}" data-lc="to">${others().map((o) => html`<option value="${o.id}" ${l.to === o.id ? 'selected' : ''}>${o.name}${o.hidden ? ' (hidden)' : ''}</option>`)}</select></label><label class="f" for="pp-ld-${i}">do this to it<select id="pp-ld-${i}" data-lc="do">${Object.entries(LINK_DO).map(([k, n]) => html`<option value="${k}" ${l.do === k ? 'selected' : ''}>${n}</option>`)}</select></label><button type="button" class="ib sm" data-act="linkdel" data-i="${i}" ${named('Remove this link')}>${icon('trash')}</button></div>`)}
      <div class="row"><button type="button" class="ib sm" data-act="linkadd" data-testid="prop-link-add" ${links.length >= 8 || !others().length ? 'disabled' : ''} ${named('Link it to another prop')}>${icon('link')}</button><span class="sub">${others().length ? 'Showing or hiding one prop of a group shows or hides the whole group.' : 'Place another prop in this scene to link to it.'}</span></div>
      <div class="row"><label class="f" for="pp-fs">Hidden: found with<select id="pp-fs" name="findSkill" data-testid="prop-find-skill">${skillOpts(p.find && p.find.skill)}</select></label><label class="f" for="pp-fd">Target number<input id="pp-fd" class="nin" name="findDc" type="number" min="1" max="60" list="pp-dcs" value="${(p.find && p.find.dc) || 15}" data-testid="prop-find-dc"></label><label class="f" for="pp-fw">From within (ft)<input id="pp-fw" class="nin" name="findWithin" type="number" min="5" max="300" step="5" value="${(p.find && p.find.within) || 10}"></label>${dcOpts()}</div>
      <div class="row"><label class="f" for="pp-ls">Locked: opened with<select id="pp-ls" name="lockSkill" data-testid="prop-lock-skill">${skillOpts(p.lock && p.lock.skill)}</select></label><label class="f" for="pp-ld">Target number<input id="pp-ld" class="nin" name="lockDc" type="number" min="1" max="60" list="pp-dcs" value="${(p.lock && p.lock.dc) || 15}" data-testid="prop-lock-dc"></label><button type="button" class="ib sm" data-act="retry" data-testid="prop-retry" ${named('Let everyone try the checks again')}>${icon('reset')}</button></div>
      <div class="sub" data-testid="prop-foundby">${(p.foundBy || []).length ? `Found by ${p.foundBy.map((x) => x.name).join(', ')}; nobody else sees it until you untick Hidden.` : 'A check is d20 + sub stat + skill + highest expertise, rolled by the server when a player searches or tries the lock. Players never see the target number.'}</div></fieldset>
    <label class="f" for="pp-text">What players read<textarea id="pp-text" name="playerText" rows="2" maxlength="1000">${p.playerText || ''}</textarea></label>
    <label class="f" for="pp-note">GM-only note<textarea id="pp-note" name="gmNote" rows="2" maxlength="1000">${p.gmNote || ''}</textarea></label>
    ${p.kind === 'container' ? html`<fieldset class="hblist" data-testid="prop-contents"><legend>Inside this copy</legend>
      ${rows.map((it, i) => html`<div class="row" data-row="${i}"><label class="f" for="pp-src-${i}">From<select id="pp-src-${i}" data-col="source"><option value="compendium" ${it.source !== 'homebrew' ? 'selected' : ''}>Compendium</option><option value="homebrew" ${it.source === 'homebrew' ? 'selected' : ''}>Homebrew</option></select></label><label class="f grow" for="pp-it-${i}">Item<input id="pp-it-${i}" data-col="name" maxlength="80" value="${it.name}"></label><label class="f" for="pp-q-${i}">How many<input id="pp-q-${i}" class="nin" data-col="qty" type="number" min="1" max="999" value="${it.qty || 1}"></label><button type="button" class="ib sm" data-act="rowdel" data-i="${i}" ${named(`Remove ${it.name || 'this item'}`)}>${icon('minus')}</button></div>`)}
      ${rows.length ? '' : html`<div class="sub">Empty.</div>`}
      <div class="row"><button type="button" class="ib sm" data-act="rowadd" data-testid="prop-item-add" ${rows.length >= 30 ? 'disabled' : ''} ${named('Add an item')}>${icon('plus')}</button><button type="button" class="ib sm" data-act="reset" data-testid="prop-reset" ${named('Back to the starting stock, closed')}>${icon('reset')}</button><span class="sub">Changing this copy never changes the entry or another copy.</span></div></fieldset>` : ''}
    ${(p.loot || []).length ? html`<fieldset class="hblist"><legend>Taken out</legend>${p.loot.map((l) => html`<div class="sub">${l.name}${l.qty > 1 ? ` x${l.qty}` : ''}: ${l.status === 'private' ? 'not yet decided by the opener' : l.status === 'shown' ? 'shown to the party' : `taken${l.takenBy ? ` by ${l.takenBy}` : ''}`}</div>`)}</fieldset>` : ''}
    ${p.kind === 'hazard' ? html`<div class="row"><span class="sub grow">${p.trigger ? `Goes off ${{ step: 'when a token steps on it', use: 'when a player uses it', gm: 'only when you trigger it' }[p.trigger.on]}${p.trigger.action ? `: ${p.trigger.action.name}` : ''}.` : 'No trigger set on the entry.'}</span>${p.spent ? html`<button type="button" class="ib" data-act="rearm" data-testid="prop-rearm" ${named('Set it again')}>${icon('reset')}</button>` : ''}<button type="button" class="ib gold" data-act="trigger" data-testid="prop-trigger" ${named('Trigger it now')}>${icon('roll')}</button></div>` : ''}
    <div class="row"><button type="button" class="ib danger" data-act="del" data-testid="prop-delete" ${named('Remove this prop from the map')}>${icon('trash')}</button><span class="grow"></span><button type="button" class="ib" data-act="close" ${named('Close')}>${icon('close')}</button><button type="submit" class="ib gold" data-testid="prop-save" ${named('Save this copy')}>${icon('save')}</button></div></form>`;
  const readRows = () => { rows = [...d.el.querySelectorAll('[data-row]')].map((el) => ({ source: el.querySelector('[data-col="source"]').value, name: el.querySelector('[data-col="name"]').value.trim(), qty: Math.max(1, Math.min(999, Math.round(+el.querySelector('[data-col="qty"]').value || 1))) })); };
  const readLinks = () => { links = [...d.el.querySelectorAll('[data-link]')].map((el) => ({ to: el.querySelector('[data-lc="to"]').value, do: el.querySelector('[data-lc="do"]').value })).filter((l) => l.to); };
  const after = (r) => { if (!r) return; put(r.prop); p = r.prop; rows = JSON.parse(JSON.stringify(p.contents || [])); links = JSON.parse(JSON.stringify(p.links || [])); d.update(body()); keep(d); render(); };
  const d = dialog({ title: `Edit ${p.name}`, testid: 'prop-card', wide: true, body: body(), events: {
    click: {
      rowadd() { readRows(); rows.push({ source: 'compendium', name: '', qty: 1 }); d.update(body()); const all = d.el.querySelectorAll('[data-col="name"]'); all[all.length - 1].focus(); },
      rowdel(el) { readRows(); rows.splice(+el.dataset.i, 1); d.update(body()); },
      linkadd() { readRows(); readLinks(); const o = others()[0]; if (o) links.push({ to: o.id, do: 'reveal' }); d.update(body()); },
      linkdel(el) { readRows(); readLinks(); links.splice(+el.dataset.i, 1); d.update(body()); },
      async retry() { const r = await call('PATCH', P, { retry: true }); if (r) { toast('Everyone may try again.'); after(r); } },
      async reset() { after(await call('POST', `${P}/reset`)); },
      async trigger() { const r = await call('POST', `${P}/trigger`); if (r) { toast('Triggered. The rolls are in chat.'); after(r); } },
      async rearm() { after(await call('PATCH', P, { rearm: true })); },
      async del() { if (!(await confirmDialog({ title: `Remove ${p.name}?`, text: 'This copy and what is inside it are removed from the map. The entry stays.', yes: 'Remove', danger: true }))) return; if (await call('DELETE', P)) { applyPropEvent(snap(), { removed: id }); d.close(); render(); } },
    },
    submit: { async propsave(f) {
      readRows(); const v = new FormData(f);
      const b = { name: String(v.get('name')).trim(), widthFt: +v.get('widthFt') || p.w, depthFt: +v.get('depthFt') || p.h, rot: ((Math.round(+v.get('rot') || 0) % 360) + 360) % 360, hidden: v.get('hidden') === 'on', reach: v.get('reach'), playerText: String(v.get('playerText') || ''), gmNote: String(v.get('gmNote') || '') };
      b.blocksSight = v.get('blocksSight') === 'on'; b.locked = v.get('locked') === 'on';
      readLinks(); b.links = links; b.group = String(v.get('group') || '').trim(); b.toScene = String(v.get('toScene') || '');
      const num = (k, lo, hi, dflt) => Math.max(lo, Math.min(hi, Math.round(+v.get(k) || dflt)));
      if (b.toScene === '__new') { const made = await call('POST', '/scenes', { name: `${b.name}: beyond`.slice(0, 60) }); if (!made) return; b.toScene = made.scene.id; await store.reload(); }
      b.find = v.get('findSkill') ? { skill: v.get('findSkill'), dc: num('findDc', 1, 60, 15), within: num('findWithin', 5, 300, 10) } : null;
      b.lock = v.get('lockSkill') ? { skill: v.get('lockSkill'), dc: num('lockDc', 1, 60, 15) } : null;
      if (p.kind === 'container') b.contents = rows.filter((x) => x.name);
      const r = await call('PATCH', P, b); if (r) { toast('Saved.'); after(r); }
    } },
  } });
}

// ---------- a player's click ----------
async function playerCard(id, render) {
  const P = `/props/${encodeURIComponent(id)}`; const r = await call('POST', `${P}/use`); if (!r) return;
  if (r.prop) put(r.prop); if (r.picked) { applyPropEvent(snap(), { removed: id }); toast('Added to your items.'); render(); return; }
  let p = r.prop || find(id) || { loot: [] };
  const note = r.tooFar ? 'You are too far away to use it.' : r.locked ? (r.lockSkill ? (r.tried ? `It is locked. You have tried ${r.lockSkill} on it already.` : `It is locked. You can try ${r.lockSkill} on it.`) : 'It is locked.') : r.asked ? 'The GM has been asked whether you go through.' : r.acted && !r.opened && !r.triggered ? 'Something happens.' : r.empty ? 'It is empty.' : r.triggered ? 'It goes off. The rolls are in chat.' : '';
  const body = () => { const mine = (p.loot || []).filter((l) => l.status === 'private' && l.mine), shown = (p.loot || []).filter((l) => l.status === 'shown');
    return html`${r.card.text ? html`<p class="wording">${r.card.text}</p>` : ''}${note ? html`<div class="note" role="status" data-testid="prop-note">${note}</div>` : ''}
    ${mine.length ? html`<fieldset class="hblist" data-testid="prop-loot"><legend>Inside (only you can see these until you decide)</legend>${mine.map((l) => html`<div class="row" data-key="pl-${l.key}"><span class="grow">${l.name}${l.qty > 1 ? ` x${l.qty}` : ''}</span><button type="button" class="ib sm gold" data-act="loot" data-c="take" data-k="${l.key}" data-testid="prop-take" ${named(`Take ${l.name}`)}>${icon('claim')}</button><button type="button" class="ib sm" data-act="loot" data-c="show" data-k="${l.key}" data-testid="prop-show" ${named(`Show ${l.name} to the party`)}>${icon('reveal')}</button></div>`)}</fieldset>` : ''}
    ${shown.length ? html`<fieldset class="hblist"><legend>Shown to the party</legend>${shown.map((l) => html`<div class="row" data-key="ps-${l.key}"><span class="grow">${l.name}${l.qty > 1 ? ` x${l.qty}` : ''}</span><button type="button" class="ib sm gold" data-act="loot" data-c="claim" data-k="${l.key}" data-testid="prop-claim" ${named(`Claim ${l.name}`)}>${icon('claim')}</button></div>`)}</fieldset>` : ''}
    <div class="row"><span class="grow"></span>${r.locked && r.lockSkill && !r.tried ? html`<button type="button" class="ib gold" data-act="trylock" data-testid="prop-try" ${named(`Try ${r.lockSkill} on it`)}>${icon('unlock')}</button>` : ''}<button type="button" class="ib" data-act="close" ${named('Close')}>${icon('close')}</button></div>`; };
  const d = dialog({ title: r.card.name, testid: 'prop-card', body: body(), events: { click: { async trylock() { const x = await call('POST', `${P}/check`); if (!x) return; d.close(); if (x.prop) put(x.prop); toast(x.tooFar ? 'You are too far away.' : x.success ? 'It opens. Use it again.' : 'It stays locked. The roll is in chat.'); render(); }, async loot(el) { const x = await call('POST', `${P}/loot`, { key: el.dataset.k, choice: el.dataset.c }); if (!x) return; put(x.prop); p = x.prop; if (el.dataset.c !== 'show') toast('Added to your items.'); d.update(body()); keep(d); render(); } } } });
  render();
}
/** The Claim button on a "shown to the party" chat line. */
export async function claimFromChat(el, render) { const x = await call('POST', `/props/${encodeURIComponent(el.dataset.p)}/loot`, { key: el.dataset.k, choice: 'claim' }); if (x) { put(x.prop); toast('Added to your items.'); render(); } }

/** v0.5.4: a player searches around their token with one skill. The server rolls; what is found shows for the finder only. */
export const searchHtml = () => html`<div class="row" data-testid="search-bar"><label class="f" for="search-skill"><span class="sr">Skill to search with</span><select id="search-skill" data-testid="search-skill">${SKILL_NAMES.map((k) => html`<option ${k === 'Perception' ? 'selected' : ''}>${k}</option>`)}</select></label><button type="button" class="ib sm" data-act="propsearch" data-testid="search-go" ${named('Search around your token with this skill')}>${icon('locate')}</button></div>`;
export async function searchAround(render) {
  const sc = activeScene(), el = document.getElementById('search-skill'); if (!sc || !el) return;
  const r = await call('POST', `/scenes/${encodeURIComponent(sc.id)}/props/search`, { skill: el.value }); if (!r) return;
  for (const p of r.found) put(p);
  toast(r.found.length ? `You find ${r.found.map((p) => p.name).join(', ')}. Only you can see ${r.found.length === 1 ? 'it' : 'them'}.` : 'You find nothing.'); render();
}
