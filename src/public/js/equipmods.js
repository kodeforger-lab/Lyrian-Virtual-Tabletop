// equipmods.js: the official equipment and the mods the rulebook lists for it, shared by the compendium Equipment tab, the GM's shop and the sheet.
// The wording is the official wording: nothing here rewrites it. Mods are only ever chosen by the GM (the server refuses anyone else).
import { html } from './ui.js';
import { api } from './api.js';

let cache = null, pending = null;
/** Fetches the official equipment once. Resolves to { version, items, universal, by } or null when the official wording is not installed. */
export function loadEquipment() {
  if (cache) return Promise.resolve(cache);
  if (!pending) pending = api.get('/api/official/equipment').then((r) => { cache = { ...r, by: new Map((r.items || []).map((i) => [i.name, i])) }; return cache; }).catch(() => { pending = null; return null; });
  return pending;
}
export const equipmentNow = () => cache;

/** Every mod that fits an official item: its own first, then the universal ones that fit. Each carries `from` (where the rulebook lists it). */
export function modsFor(eq, name) {
  const it = eq && eq.by.get(name); if (!it) return [];
  const u = it.universal && eq.universal[it.universal];
  return [...it.mods.map((m) => ({ ...m, from: it.name })), ...(u ? u.mods.map((m) => ({ ...m, from: u.title })) : [])];
}
export const fxText = (fx) => (fx && fx.zero ? 'no Block bonus' : fx && fx.delta ? `${fx.delta > 0 ? '+' : ''}${fx.delta} Block` : fx && fx.manual ? 'changes Block: read it' : '');

const modLine = (m) => html`<span class="mn"><b>${m.name}</b> <span class="chip">${m.slot ? m.slot + ' · ' : ''}${m.points} pts</span>${m.needs ? html` <span class="chip t">needs ${m.needs}</span>` : ''}${fxText(m.fx) ? html` <span class="chip g">${fxText(m.fx)}</span>` : ''}</span><span class="sub">${m.text}</span>`;

/**
 * The mods dropdown. `chosen` are the active mod names; each checkbox fires data-change="${act}" (with data-c / data-i when given).
 * Open/closed state is kept by the page's morph, so it stays open while the GM ticks several.
 */
export function modPicker({ mods, chosen, act, c = '', i = '', key, label = 'Mods' }) {
  const on = new Set(chosen || []), groups = [];
  for (const m of mods) { let g = groups.find((x) => x.from === m.from); if (!g) groups.push(g = { from: m.from, list: [] }); g.list.push(m); }
  if (!mods.length) return html`<div class="sub">The rulebook lists no mods for this item.</div>`;
  return html`<details class="modpick" data-key="${key}" data-testid="${key}"><summary>${label}${on.size ? html` <span class="chip g">${on.size} active</span>` : ''}</summary><div class="modlist">${groups.map((g) => html`<div class="mgrp"><div class="sub mh">${g.from}</div>${g.list.map((m) => html`<label class="opt mod" data-key="${key}-${g.from}-${m.name}"><input type="checkbox" value="${m.name}" data-change="${act}" data-c="${c}" data-i="${i}" data-testid="mod-opt-${m.name}" ${on.has(m.name) ? 'checked' : ''}><span class="mt">${modLine(m)}</span></label>`)}</div>`)}</div></details>`;
}

/** One official item for the compendium: its official wording as it is, then the universal mods that fit it. Read-only. */
export function equipCard(it, eq) {
  const u = it.universal && eq.universal[it.universal];
  return html`<div class="card eqcard" data-key="eq-${it.name}" data-testid="equip-card"><h2>${it.name}</h2><div class="row"><span class="chip">${it.type}${it.subType ? ' · ' + it.subType : ''}</span>${it.cost ? html`<span class="chip au">${it.cost}</span>` : ''}${it.burden && it.burden !== '--' ? html`<span class="chip">Burden ${it.burden}</span>` : ''}${it.mods.length ? html`<span class="chip g">${it.mods.length} own mods</span>` : ''}</div>
    <div class="wording">${it.text}</div>
    ${u && u.mods.length ? html`<details class="modpick" data-key="eqm-${it.name}"><summary>${u.title} that fit (${u.mods.length})</summary><div class="modlist">${u.mods.map((m) => html`<div class="mod ro" data-key="eqm-${it.name}-${m.name}"><span class="mt">${modLine(m)}</span></div>`)}</div></details>` : ''}</div>`;
}
