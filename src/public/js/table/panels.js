// table/panels.js: the three windows (character sheet, GM controls, turn order) and the actions they share. The same functions run
// in the table page and in a pop-out window, because each window document has its own store and talks to the server directly.
import { QUOTES, SKY_SIGHT, normLight, isDark, PLACES, PLACE_LABEL, SKIES, SKY_LABEL } from '../rules/lighting.js';
import { html, raw, toast, dialog, confirmDialog, empty } from '../ui.js';
import { api } from '../api.js';
import { cropUpload } from '../crop.js';
import { dimsOf, MIN_DIM, MAX_DIM } from './map.js';
import { GRADIENTS } from '../ui.js';

import { icon, named, fileBtn } from '../symbols.js';
const ANIM_MAX = 20 * 1024 * 1024; // matches ANIM_MAP_MAX on the server
import { contentBadge } from '../components.js';
import { loadEquipment, equipmentNow, modsFor, modPicker } from '../equipmods.js';
export const WINS = { sheet: { title: 'Character sheet', w: 380, h: 560 }, gm: { title: 'GM controls', w: 380, h: 560 }, order: { title: 'Turn order', w: 300, h: 380 } };
const RES = [['hp', 'HP'], ['mana', 'Mana'], ['rp', 'RP'], ['ap', 'AP'], ['shield', 'Shield']];
const THEMES = Object.keys(GRADIENTS);

export const myChar = (st) => { const s = st.snap; return s.characters.find((c) => c.id === s.me.characterId) || null; };
const pct = (cur, max) => (max ? Math.max(0, Math.min(100, (cur / max) * 100)) : 0);
/**
 * One resource bar: the name, a thick fill with the numbers typed in place ("12 / 20": the first is what you have now, the second the total),
 * and a step down and a step up. Used for the five resources on the sheet and in the quick bar. Low (a quarter or less) and empty look different
 * and the meter says "12 of 20" to a screen reader.
 */
export const bar = (k, label, r, canEdit, cid) => {
  const p = pct(r.cur, r.max), low = r.max > 0 && r.cur > 0 && p <= 25, out = r.max > 0 && r.cur === 0;
  return html`<div class="rbar ${low ? 'low' : ''} ${out ? 'out' : ''}" data-key="bar-${k}"><div class="rtop"><span class="rname">${label}</span>${canEdit ? html`<span class="rpm"><button type="button" class="pm" data-act="res" data-c="${cid}" data-k="${k}" data-d="-1" aria-label="${label} down one">${icon("minus")}</button><button type="button" class="pm" data-act="res" data-c="${cid}" data-k="${k}" data-d="1" aria-label="${label} up one">${icon("plus")}</button></span>` : ''}</div>
    <div class="meter" role="meter" aria-label="${label}" aria-valuemin="0" aria-valuemax="${r.max}" aria-valuenow="${r.cur}" aria-valuetext="${r.cur} of ${r.max}"><i style="width:${p}%"></i><span class="mval">${canEdit ? html`<input class="nin" type="number" value="${r.cur}" min="0" max="${r.max}" data-change="resset" data-c="${cid}" data-k="${k}" aria-label="${label} now"><span aria-hidden="true">/</span><input class="nin" type="number" value="${r.max}" min="0" max="9999" data-change="ressetmax" data-c="${cid}" data-k="${k}" aria-label="${label} total">` : html`<b>${r.cur}</b><span aria-hidden="true">/</span><span>${r.max}</span>`}</span></div></div>`;
};
/** The same bar for a token (a monster or an NPC). Only the GM is sent a monster's numbers, so only the GM ever sees or edits this one. */
export const tokenBar = (t, canEdit) => {
  if (t.hp == null || !t.max) return '';
  const p = pct(t.hp, t.max), low = t.hp > 0 && p <= 25, out = t.hp === 0;
  return html`<div class="rbar tbar ${low ? 'low' : ''} ${out ? 'out' : ''}" data-key="tbar-${t.id}"><div class="meter" role="meter" aria-label="${t.name} HP" aria-valuemin="0" aria-valuemax="${t.max}" aria-valuenow="${t.hp}" aria-valuetext="${t.hp} of ${t.max}"><i style="width:${p}%"></i><span class="mval">${canEdit ? html`<input class="nin" type="number" value="${t.hp}" min="0" max="${t.max}" data-change="tokhp" data-id="${t.id}" aria-label="${t.name} HP now"><span aria-hidden="true">/</span><input class="nin" type="number" value="${t.max}" min="1" max="99999" data-change="tokmax" data-id="${t.id}" aria-label="${t.name} HP total">` : html`<b>${t.hp}</b><span aria-hidden="true">/</span><span>${t.max}</span>`}</span></div>${canEdit ? html`<span class="rpm"><button type="button" class="pm" data-act="tokhpd" data-id="${t.id}" data-d="-1" aria-label="${t.name} HP down one">${icon("minus")}</button><button type="button" class="pm" data-act="tokhpd" data-id="${t.id}" data-d="1" aria-label="${t.name} HP up one">${icon("plus")}</button></span>` : ''}</div>`;
};

// The Two-Handed tick belongs to the weapon in hand, so it is remembered per character in this browser and read again when a move is used.
const twoKey = (cid) => 'lvtt-2h-' + cid;
// Map size (GM): columns and rows from 6 to 160, quick sizes, and a one-press match to the map picture.
const SIZES = [['16x12', 'Small 16 x 12'], ['32x20', 'Standard 32 x 20'], ['60x40', 'Large 60 x 40'], ['100x80', 'Massive 100 x 80']];
const dimClamp = (n) => Math.min(MAX_DIM, Math.max(MIN_DIM, Math.round(+n) || MIN_DIM));
function sizeRow(sc) {
  const d = dimsOf(sc), now = `${d.cols}x${d.rows}`;
  const num = (f, label, v) => html`<label class="f" for="sc-${f}">${label}<input id="sc-${f}" type="number" inputmode="numeric" min="${MIN_DIM}" max="${MAX_DIM}" step="1" value="${v}" data-change="scsize" data-f="${f}" data-testid="scene-${f}"></label>`;
  return html`<div class="row" data-testid="scene-size">${num('cols', 'Columns', d.cols)}${num('rows', 'Rows', d.rows)}<label class="f" for="sc-size">Map size<select id="sc-size" data-change="scpreset" data-testid="scene-preset"><option value="" ${SIZES.some(([v]) => v === now) ? '' : 'selected'}>Custom</option>${SIZES.map(([v, l]) => html`<option value="${v}" ${v === now ? 'selected' : ''}>${l}</option>`)}</select></label>${sc.bgUrl ? html`<button type="button" class="pill sm" data-act="mapmatch" data-testid="scene-match">Match image size</button>` : ''}</div><p class="sub">${d.cols} by ${d.rows} squares of ${sc.ft || 5} ft. Making the map smaller removes the fog and pulls in the tokens beyond the new edge.</p>`;
}
export const twoHanded = (cid) => { try { return localStorage.getItem(twoKey(cid)) === '1'; } catch { return false; } };
export const setTwoHanded = (cid, on) => { try { if (on) localStorage.setItem(twoKey(cid), '1'); else localStorage.removeItem(twoKey(cid)); } catch { /* storage is off: the tick lasts until the page reloads */ } };

export const MOVE_IDS = ['light', 'heavy', 'double', 'precise', 'dodge', 'block'];
const costText = (a) => (a.costs || []).map(([k, n]) => `${n} ${k.toUpperCase()}`).join(', ');
/** The quick action bar of basic moves. Each button rolls its own macro on the server; the box switches Heavy and Double Heavy to the Two-Handed damage. */
export function movesHtml(c, off) {
  const by = Object.fromEntries((c.abilities || []).map((a) => [a.id, a])), two = twoHanded(c.id), res = c.resources || {};
  const short = (a) => (a.costs || []).some(([k, n]) => !res[k] || res[k].cur < n);
  const tip = (a) => [a.dice && `roll ${a.dice}`, (two && a.dmg2) || a.dmg ? `damage ${two && a.dmg2 ? a.dmg2 : a.dmg}` : '', a.say || '', costText(a)].filter(Boolean).join(', ');
  return html`<div class="moves" role="group" aria-label="Basic moves" data-testid="moves">${MOVE_IDS.filter((id) => by[id]).map((id) => { const a = by[id]; return html`<button type="button" class="pill sm gold mv ${short(a) ? 'short' : ''}" data-act="use" data-c="${c.id}" data-a="${a.id}" data-two="${a.dmg2 ? 1 : ''}" data-key="mv-${a.id}" data-testid="move-${a.id}" title="${a.name}: ${tip(a)}" ${off ? 'disabled' : ''}><b>${a.name}</b><span class="mc">${costText(a)}</span></button>`; })}<label class="opt tw" for="tw-${c.id}"><input type="checkbox" id="tw-${c.id}" data-change="twohand" data-c="${c.id}" data-testid="two-handed" ${two ? 'checked' : ''}><span>Two-Handed melee weapon</span></label></div>`;
}
const costs = (a) => (a.costs || []).map(([k, n]) => `${n} ${k.toUpperCase()}`).join(', ');


/** The official equipment, fetched once (lazily): the pickers stay empty until it arrives, or for good if the official wording is not installed. */
const equipData = (ctx) => { const eq = equipmentNow(); if (!eq && !ctx.ui.eqAsked) { ctx.ui.eqAsked = true; loadEquipment().then(() => ctx.rerender()); } return eq; };
const ARMORISH = /^(armor\b|shield( \(great\))?$)/i;
const canEquip = (eq, name) => !!eq && !!eq.by.get(name) && (ARMORISH.test(name) || modsFor(eq, name).length > 0);
/** The "Counts as..." choices for an item with a made-up name: every official item that can be equipped, by kind. */
const asOptions = (eq, cur) => { const by = new Map(); for (const i of eq.items) if (canEquip(eq, i.name)) { const k = `${i.type}${i.subType ? ' · ' + i.subType : ''}`; if (!by.has(k)) by.set(k, []); by.get(k).push(i); } return [...by].sort((a, b) => a[0].localeCompare(b[0])).map(([k, l]) => html`<optgroup label="${k}">${l.map((i) => html`<option value="${i.name}" ${cur === i.name ? 'selected' : ''}>${i.name}</option>`)}</optgroup>`); };
/**
 * One carried item. Any official equipment (armor, shield, weapon, artifice, ...) can be marked Equipped; one armor and one shield count at a time.
 * Mods are the GM's to set: the player sees which are active (and reads them under Block), the GM gets the dropdown.
 */
function itemRow(it, i, c, s, own, gm, ctx) {
  const eq = equipData(ctx), name = it.as || it.name, can = canEquip(eq, name), mods = it.mods || (it.mod ? [it.mod] : []), official = !!(eq && eq.by.get(it.name));
  const tip = (n) => { const m = modsFor(eq, name).find((x) => x.name === n); return m ? m.text : ''; };
  return html`<div class="item" data-key="it-${i}" data-testid="item-${i}"><div class="row"><span class="grow">${it.name}${it.source === 'homebrew' ? html` ${contentBadge({ isHomebrew: true })}` : it.source === 'official' ? html` ${contentBadge({ isOfficial: true })}` : ''}${it.qty > 1 ? ' x' + it.qty : ''}${it.equip ? html` <span class="chip g">Equipped</span>` : ''}</span>${own && s.characters.length > 1 ? html`<label class="f" for="gv-${i}"><span class="sr">Give ${it.name} to</span><select id="gv-${i}" data-change="give" data-c="${c.id}" data-i="${i}"><option value="">Give to...</option>${s.characters.filter((x) => x.id !== c.id).map((x) => html`<option value="${x.id}">${x.name}</option>`)}</select></label>` : ''}</div>
    ${mods.length ? html`<div class="mchips" data-testid="item-mods-${i}">${mods.map((n) => html`<span class="chip g" title="${tip(n)}">${n}</span>`)}</div>` : ''}
    ${own && eq ? html`<div class="row eq">${official || mods.length ? '' : html`<label class="f" for="as-${i}"><span class="sr">${it.name} counts as</span><select id="as-${i}" data-change="equipas" data-c="${c.id}" data-i="${i}" data-testid="counts-as-${i}"><option value="">Counts as...</option>${asOptions(eq, it.as)}</select></label>`}
      ${can ? html`<label class="opt" for="eq-${i}"><input type="checkbox" id="eq-${i}" data-change="equip" data-c="${c.id}" data-i="${i}" data-testid="equip-${i}" ${it.equip ? 'checked' : ''}><span>Equipped</span></label>` : ''}</div>
      ${gm && can ? modPicker({ mods: modsFor(eq, name), chosen: mods, act: 'itemmod', c: c.id, i, key: `im-${c.id}-${i}`, label: 'Set mods' }) : ''}` : ''}</div>`;
}
/** What Block adds up to for this character, taken apart so it can be checked, and the mods that are active on everything equipped. */
function blockHtml(c, own) {
  const b = c.block || { total: 0, parts: [], notes: [], extra: 0, active: [] }, T = (c.main && c.main.Toughness) ?? 0, total = Math.max(0, 2 * T + b.total), act = b.active || [];
  return html`<div class="blk" data-testid="block-line"><div role="status">Block: (2 x Toughness ${T}) + Armor Block Value ${b.total} = <b>${total}</b></div>${b.parts.length ? html`<div class="sub">${b.parts.map((p) => `${p.what} ${p.value}`).join(', ')}</div>` : html`<div class="sub">No armor or shield is equipped.</div>`}${b.notes.map((n) => html`<div class="sub">${n}</div>`)}
    ${act.length ? html`<details class="modpick" data-key="blk-active" data-testid="active-mods"><summary>Active mods on equipped items <span class="chip g">${act.reduce((n, a) => n + a.mods.length, 0)}</span></summary><div class="modlist">${act.map((a) => html`<div class="mgrp" data-key="am-${a.item}"><div class="sub mh">${a.item}</div>${a.mods.map((m) => html`<div class="mod ro" data-key="am-${a.item}-${m.name}"><span class="mt"><span class="mn"><b>${m.name}</b> <span class="chip">${m.slot ? m.slot + ' · ' : ''}${m.points} pts</span>${m.needs ? html` <span class="chip t">needs ${m.needs}</span>` : ''}${m.effect ? html` <span class="chip g">${m.effect}</span>` : ''}</span><span class="sub">${m.text}</span></span></div>`)}</div>`)}</div></details>` : ''}
    ${own ? html`<label class="f" for="xb-${c.id}">Extra Block value<input id="xb-${c.id}" class="nin" type="number" min="0" max="99" value="${b.extra || 0}" data-change="armorset" data-c="${c.id}" data-testid="extra-block"></label>` : ''}</div>`;
}
/** Under the official shop: staff-approved equipment and homebrew equipment, each in its own list with its own send button. They are never mixed. */
function extraShopHtml(s, ctx) {
  const u = ctx.ui;
  if (!u.catalog) { u.catalog = { loading: true }; api.get('/api/catalog', { kind: 'equipment' }).then((c) => { u.catalog = c; ctx.rerender(); }).catch(() => { u.catalog = { compendium: { approved: [] }, homebrew: [] }; ctx.rerender(); }); }
  if (u.catalog.loading) return html`<div class="sub">Loading approved and homebrew equipment...</div>`;
  const who = html`${s.characters.map((c) => html`<option value="${c.id}">${c.name}</option>`)}`;
  const part = (source, title, list, note) => html`<form class="f shop" data-form="shopadd" data-source="${source}" data-testid="shop-${source}"><fieldset class="hblist"><legend>${title} ${contentBadge(source === 'homebrew' ? { isHomebrew: true } : { isOfficial: true })}</legend>
    ${list.length ? html`<label class="f" for="sa-${source}">Item<select id="sa-${source}" name="id" data-testid="shop-${source}-item">${list.map((e) => html`<option value="${e.id}">${e.name}${e.owner && !e.mine ? ` (from ${e.owner.displayName})` : ''}</option>`)}</select></label>
    <div class="row"><label class="f grow" for="sa-${source}-c"><span>Send to</span><select id="sa-${source}-c" name="characterId">${who}</select></label><button type="submit" class="ib sm gold" data-testid="shop-${source}-send" ${s.characters.length ? '' : 'disabled'} ${named(`Send this ${source === 'homebrew' ? 'homebrew' : 'approved'} item to the character`)}>${icon('send')}</button></div>` : html`<div class="sub">${note}</div>`}</fieldset></form>`;
  return html`${part('compendium', 'Compendium: staff-approved equipment', u.catalog.compendium.approved, 'Staff have not approved any community equipment yet.')}${part('homebrew', 'Homebrew equipment', u.catalog.homebrew, 'You have no homebrew equipment, and no friend has shared any with you.')}`;
}
/** The GM's shop: pick an official item, choose the mods that are active on it, send it to a character. Nothing is charged. */
function shopHtml(s, ctx) {
  const eq = equipData(ctx), u = ctx.ui;
  if (!eq) return html`<div class="sub">Loading the official equipment...</div>`;
  const q = (u.shopQ || '').toLowerCase(), pick = eq.by.get(u.shopItem || ''), mods = pick ? modsFor(eq, pick.name) : [], chosen = (u.shopMods || []).filter((n) => mods.some((m) => m.name === n));
  const list = eq.items.filter((i) => (!q || i.name.toLowerCase().includes(q)) || (pick && i.name === pick.name)), types = [...new Set(list.map((i) => i.type))].sort();
  return html`<form class="f shop" data-form="shop" data-testid="shop">
    <label class="f" for="sp-q"><span class="sr">Search items</span><input id="sp-q" type="search" data-input="shopq" placeholder="Search ${eq.items.length} items" value="${u.shopQ || ''}" data-testid="shop-search"></label>
    <label class="f" for="sp-i">Item<select id="sp-i" name="item" data-change="shopitem" data-testid="shop-item"><option value="">Choose an item...</option>${types.map((t) => html`<optgroup label="${t}">${list.filter((i) => i.type === t).map((i) => html`<option value="${i.name}" ${pick && pick.name === i.name ? 'selected' : ''}>${i.name}</option>`)}</optgroup>`)}</select></label>
    ${pick ? html`<div class="sub">${[pick.cost, pick.burden && pick.burden !== '--' ? 'Burden ' + pick.burden : ''].filter(Boolean).join(' · ')}</div>${modPicker({ mods, chosen, act: 'shopmod', key: 'shop-mods', label: 'Mods that will be active' })}` : ''}
    <div class="row"><label class="f grow" for="sp-c"><span>Send to</span><select id="sp-c" name="characterId" data-testid="shop-char">${s.characters.map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select></label><label class="f" for="sp-n">How many<input id="sp-n" class="nin" type="number" name="qty" min="1" max="20" value="1" data-testid="shop-qty"></label>
    <button type="submit" class="ib sm gold" data-testid="shop-send" ${pick && s.characters.length ? '' : 'disabled'} ${named("Send to character")}>${icon("send")}</button></div>
    ${s.characters.length ? '' : html`<div class="sub">No player has a character at this table yet.</div>`}</form>`;
}

export function winBody(key, ctx) {
  const st = ctx.store.st, s = st.snap, role = s.me.role, gm = role === 'gm';
  if (key === 'sheet') {
    let c = gm ? s.characters.find((x) => x.id === ctx.ui.sheetOf) || s.characters[0] : myChar(st);
    if (!c) return html`<div class="sub" data-testid="sheet-empty">${role === 'spectator' ? 'Spectators do not see character sheets.' : gm ? 'No player has a character at this table yet.' : 'You have no character at this table. Choose one in the game room.'}</div>`;
    const own = gm || c.ownerId === s.me.userId, locked = false;
    return html`${gm ? html`<label class="f" for="sh-who">Character<select id="sh-who" data-change="sheetof">${s.characters.map((x) => html`<option value="${x.id}" ${x.id === c.id ? 'selected' : ''}>${x.name}</option>`)}</select></label>` : ''}
      <div class="sh-top"><b class="sh-name" data-testid="sheet-name">${c.name}</b><span class="sub">${c.line || ''}</span></div>
      <div class="bars">${RES.map(([k, l]) => (c.resources && c.resources[k] ? bar(k, l, c.resources[k], own, c.id) : ''))}</div>
      <div class="row"><button type="button" class="ib sm" data-act="newturn" data-c="${c.id}" ${named("New turn (restore AP)")}>${icon("refresh")}</button>${s.me.tokenId || !own || gm ? '' : html`<button type="button" class="ib sm gold" data-act="placeme" data-c="${c.id}" ${named("Place my token")}>${icon("addtoken")}</button>`}</div>
      <h3>Abilities</h3>${(c.abilities || []).map((a) => html`<div class="abil" data-key="ab-${a.id}"><div class="grow"><b>${a.name}</b> <span class="chip">${a.group}</span><div class="sub">${[a.dice && 'roll ' + a.dice, a.dmg && 'damage ' + a.dmg, costs(a)].filter(Boolean).join(' · ')}</div></div><button type="button" class="ib sm gold" data-act="use" data-c="${c.id}" data-a="${a.id}" data-two="${a.dmg2 ? 1 : ''}" ${role === 'spectator' ? 'disabled' : ''} ${named("Use")}>${icon("roll")}</button>${gm ? html`<button type="button" class="ib sm" data-act="use" data-hid="1" data-c="${c.id}" data-a="${a.id}" data-two="${a.dmg2 ? 1 : ''}" ${named("Use hidden")}>${icon("hide")}</button>` : ''}</div>`)}
      <h3>Stats</h3><div class="stats">${['main', 'sub', 'derived'].map((g) => html`<div class="sgrp"><div class="sub">${g === 'derived' ? 'Derived' : g === 'main' ? 'Main' : 'Sub'}</div>${Object.entries(c[g] || {}).map(([k, v]) => html`<label class="sst" for="st-${g}-${k}">${k}<input class="nin" type="number" id="st-${g}-${k}" value="${v}" min="0" max="999" data-change="statset" data-c="${c.id}" data-g="${g}" data-k="${k}" ${own ? '' : 'disabled'}></label>`)}</div>`)}</div>
      <h3>Block</h3>${blockHtml(c, own)}
      <h3>Items</h3>${(c.inv || []).map((it, i) => itemRow(it, i, c, s, own, gm, ctx))}${(c.inv || []).length ? '' : html`<div class="sub">Nothing carried.</div>`}${s.weight ? html`<div class="sub">Burden ${(c.inv || []).reduce((a, x) => a + (x.burden || 0) * (x.qty || 1), 0)} of ${c.maxBurden}</div>` : ''}`;
  }
  if (key === 'order') {
    const sc = ctx.activeScene(), I = sc && st.init[sc.id], cur = sc && sc.initiative;
    return html`${gm ? html`<div class="row"><button type="button" class="ib sm gold" data-act="iroll" ${named("Roll initiative")}>${icon("roll")}</button><button type="button" class="ib sm" data-act="iprev" ${I && I.order ? '' : 'disabled'} ${named("Previous")}>${icon("back")}</button><button type="button" class="ib sm gold" data-act="inext" ${I && I.order ? '' : 'disabled'} data-testid="next-turn" ${named("Next turn")}>${icon("next")}</button></div>` : ''}
      ${I && I.order && I.order.length ? html`<div class="sub" role="status">Round ${I.round}, turn ${I.turn + 1} of ${I.order.length}</div><ol class="ord" data-testid="turn-list">${I.order.map((u) => html`<li class="${u.current ? 'cur' : ''}" data-key="o-${u.id}" ${u.current ? raw('aria-current="true"') : ''}><b>${u.name}</b><span class="chip">${u.init}</span>${u.group ? html`<span class="sub">${u.group}</span>` : ''}${u.hidden ? html`<span class="chip">Hidden</span>` : ''}</li>`)}</ol>` : html`<div class="sub">${gm ? 'Roll initiative to start the order.' : 'The GM has not rolled initiative yet.'}</div>`}`;
  }
  if (key === 'gm') {
    if (!gm) return html`<div class="sub">GM controls are for the GM.</div>`;
    const sc = ctx.activeScene(), tab = ctx.ui.gmTab || 'scenes', g = st.game;
    return html`<div class="seg" role="group" aria-label="GM section">${[['scenes', 'Scenes'], ['tokens', 'Tokens'], ['loot', 'Loot'], ['shop', 'Shop'], ['ping', 'Ping']].map(([k, l]) => html`<button type="button" data-act="gmtab" data-t="${k}" aria-pressed="${tab === k}">${l}</button>`)}</div>
      ${tab === 'scenes' ? html`${s.scenes.map((x) => html`<div class="brow" data-key="sc-${x.id}"><b class="grow">${x.name}</b>${s.live.includes(x.id) ? html`<span class="chip g">Live</span>` : ''}${s.split && s.live.includes(x.id) ? (s.master === x.id ? html`<span class="chip au" data-testid="master-chip">Master</span>` : html`<button type="button" class="ib sm" data-act="mastersc" data-id="${x.id}" data-testid="make-master" ${named('Make this the master scene')}>${icon('pin')}</button>`) : ''}${x.id === (sc && sc.id) ? html`<span class="chip t">Showing</span>` : html`<button type="button" class="ib sm" data-act="showsc" data-id="${x.id}" ${named("Show")}>${icon("reveal")}</button>`}
        ${s.live.includes(x.id) ? '' : html`<button type="button" class="ib sm gold" data-act="golive" data-id="${x.id}" ${named("Take live")}>${icon("live")}</button><button type="button" class="ib sm" data-act="split" data-id="${x.id}" ${named("Split here")}>${icon("split")}</button><button type="button" class="ib sm danger" data-act="delsc" data-id="${x.id}" data-name="${x.name}" ${named("Delete")}>${icon("trash")}</button>`}<button type="button" class="ib sm" data-act="dupsc" data-id="${x.id}" ${named("Duplicate")}>${icon("duplicate")}</button></div>`)}
        ${s.split ? html`<div class="row"><button type="button" class="ib sm" data-act="recombine" data-keep="${s.master || s.live[0]}" ${named("Bring everyone back together in the master scene")}>${icon("merge")}</button></div>` : ''}
        <form class="f" data-form="newscene"><div class="row"><label class="f" for="ns-n"><span class="sr">Scene name</span><input id="ns-n" name="name" placeholder="New scene" maxlength="60" required></label><label class="f" for="ns-t"><span class="sr">Theme</span><select id="ns-t" name="theme">${THEMES.map((t) => html`<option>${t}</option>`)}</select></label><button type="submit" class="ib sm gold" ${named("Add scene")}>${icon("plus")}</button></div></form>
        ${sc ? html`<h3>${sc.name}</h3>${sceneNameHtml(sc)}${lightHtml(sc)}${sceneGridHtml(sc)}` : ''}` : ''}
      ${tab === 'tokens' && sc ? html`${sc.tokens.map((t) => html`<div class="brow tkrow" data-key="tk-${t.id}"><b class="grow">${t.name}</b>${t.hidden ? html`<span class="chip">Hidden</span>` : ''}${t.npc ? html`<span class="chip">NPC</span>` : ''}<button type="button" class="ib sm" data-act="seltok" data-id="${t.id}" ${named("Edit")}>${icon("edit")}</button>${tokenBar(t, true)}</div>`)}${sc.tokens.length ? '' : html`<div class="sub">No tokens in this scene yet. Use the Token tool on the map.</div>`}` : ''}
      ${tab === 'loot' ? html`<div class="row"><button type="button" class="ib sm gold" data-act="lootgen" ${named("Generate sample loot")}>${icon("roll")}</button></div><form class="f" data-form="loot"><label class="f" for="lt-i">Items, one per line (name | burden)<textarea id="lt-i" name="items" rows="4"></textarea></label><button type="submit" class="ib sm" ${named("Share loot")}>${icon("send")}</button></form>` : ''}
      ${tab === 'shop' ? html`${shopHtml(s, ctx)}${extraShopHtml(s, ctx)}` : ''}
      ${tab === 'ping' ? html`<form class="f" data-form="ping"><label class="f" for="pg-c">Ask<select id="pg-c" name="characterId">${s.characters.map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select></label><label class="f" for="pg-s">For a skill or ability<input id="pg-s" name="what" placeholder="Awareness" maxlength="40"></label><button type="submit" class="ib sm gold" ${named("Send ping")}>${icon("send")}</button></form>` : ''}`;
  }
  return '';
}

/** The scene's own settings, shared by the GM panel and the planner's Inspector (v0.5.5). */
export const sceneNameHtml = (sc) => html`<label class="f" for="sc-name">Scene name<input id="sc-name" maxlength="60" value="${sc.name}" data-change="scname" data-testid="scene-rename"></label>`;
export function lightHtml(sc) { const L = normLight(sc.light); return html`<fieldset class="hblist" data-testid="scene-light"><legend>Dynamic lighting</legend>
            <label class="opt" for="sc-lon"><input type="checkbox" id="sc-lon" ${L.on ? 'checked' : ''} data-change="sclight" data-f="on" data-testid="light-on"><span>Use dynamic lighting in this scene</span></label>
            ${L.on ? html`<div class="row"><label class="f" for="sc-lpl">Where<select id="sc-lpl" data-change="sclight" data-f="place" data-testid="light-place">${PLACES.map((p) => html`<option value="${p}" ${L.place === p ? 'selected' : ''}>${PLACE_LABEL[p]}</option>`)}</select></label>
              ${L.place === 'surface' ? html`<div class="seg" role="group" aria-label="Sky" data-testid="light-sky">${SKIES.map((k) => html`<button type="button" data-act="scsky" data-v="${k}" aria-pressed="${String(L.sky === k)}" data-testid="sky-${k}">${SKY_LABEL[k]}</button>`)}</div>` : html`<span class="sub">Always dark inside unless something is lit.</span>`}</div>
              <div class="sub" data-testid="light-note">${!isDark(L) ? 'Day: the light hides nothing.' : L.place === 'enclosed' ? 'Dark inside: a character sees nothing without a light, darkvision or nightvision.' : L.sky === 'night' ? 'Night: a character sees nothing without a light, darkvision or nightvision.' : `${SKY_LABEL[L.sky]}: every character sees ${SKY_SIGHT[L.sky]} ft; further with a light, darkvision or nightvision.`} Monsters and props a player cannot see are not sent to them. A prop marked "Blocks sight" (cover, smoke) hides what is beyond it, by day too.</div>
              <details data-testid="light-rules"><summary>What the rulebook says about light and sight</summary><p class="sub">The moon distances (Night 0, Low Moonlight 30 ft, Full Moon 90 ft) and cover and smoke blocking sight are the owner's rulings; the lines below are the rulebook's.</p><dl class="kv">${QUOTES.map((q) => html`<dt>${q.about}</dt><dd>${q.text} <span class="sub">(${q.from})</span></dd>`)}</dl></details>` : ''}</fieldset>`; }
export const sceneGridHtml = (sc) => html`<div class="row"><label class="f" for="sc-ov">Grid<select id="sc-ov" data-change="scov"><option value="square" ${sc.overlay === 'square' ? 'selected' : ''}>Square</option><option value="hex" ${sc.overlay === 'hex' ? 'selected' : ''}>Hex</option><option value="none" ${sc.overlay === 'none' ? 'selected' : ''}>None</option></select></label><label class="f" for="sc-th">Theme<select id="sc-th" data-change="scth">${THEMES.map((t) => html`<option ${sc.theme === t ? 'selected' : ''}>${t}</option>`)}</select></label></div>${sizeRow(sc)}<div class="row">${fileBtn('map-up', 'Map picture or animation', { cls: 'pill sm', data: 'data-change="mapup"', accept: 'image/png,image/jpeg,image/webp,image/gif,video/mp4' })}${sc.bgUrl ? html`<button type="button" class="ib sm" data-act="mapclear" ${named("Remove picture")}>${icon("trash")}</button>` : ''}<button type="button" class="ib sm" data-act="fogall" data-v="1" ${named("Cover all")}>${icon("fog")}</button><button type="button" class="ib sm" data-act="fogall" data-v="" ${named("Reveal all")}>${icon("reveal")}</button><button type="button" class="ib sm" data-act="clearmarks" ${named("Clear drawings")}>${icon("eraser")}</button></div>`;
export const scenePath = (sc) => `/scenes/${encodeURIComponent(sc.id)}`;
/** click/change/submit handlers for the three windows. ctx: { store, ui, act, activeScene, rerender, refreshWins } */
export function winActions(ctx) {
  const T = (p, m = 'POST', b = {}) => ctx.store.call(m, p, b);
  const cid = (el) => encodeURIComponent(el.dataset.c);
  const sc = () => ctx.activeScene();
  return {
    click: {
      gmtab(el) { ctx.ui.gmTab = el.dataset.t; ctx.rerender(); },
      scsky: (el) => ctx.act(() => T(scenePath(sc()), 'PATCH', { light: { sky: el.dataset.v } })),   // Day, Night or Low Moonlight, for a scene on the surface
      showsc(el) { ctx.ui.sceneId = el.dataset.id; ctx.rerender(); },
      mastersc: (el) => ctx.act(() => T('/live', 'POST', { action: 'master', sceneId: el.dataset.id }), 'Master scene set.'),
      golive: (el) => ctx.act(() => T('/live', 'POST', { action: 'golive', sceneId: el.dataset.id }), 'The scene is live.'),
      split: (el) => ctx.act(() => T('/live', 'POST', { action: 'split', sceneId: el.dataset.id }), 'The table is split.'),
      recombine: (el) => ctx.act(() => T('/live', 'POST', { action: 'recombine', keep: el.dataset.keep }), 'The table is back together.'),
      dupsc: (el) => ctx.act(async () => { await T(`/scenes/${encodeURIComponent(el.dataset.id)}/duplicate`); await ctx.store.reload(); }, 'Scene copied.'),
      async delsc(el) { if (await confirmDialog({ title: `Delete ${el.dataset.name}?`, text: 'The scene, its tokens and drawings are removed. This cannot be undone.', yes: 'Delete scene', no: 'Keep scene', danger: true })) ctx.act(async () => { await T(`/scenes/${encodeURIComponent(el.dataset.id)}`, 'DELETE'); if (ctx.ui.sceneId === el.dataset.id) ctx.ui.sceneId = ''; await ctx.store.reload(); }, 'Scene deleted.'); },
      fogall: (el) => ctx.act(() => T(scenePath(sc()) + '/fog', 'PUT', { op: 'all', value: !!el.dataset.v })),
      async clearmarks() { if (await confirmDialog({ title: 'Clear all drawings?', text: 'Everyone sees the board clear.', yes: 'Clear drawings', no: 'Keep them', danger: true })) ctx.act(() => T(scenePath(sc()) + '/marks', 'DELETE')); },
      // Sizes the grid from the picture itself, so one square of the grid is one cell's worth of picture.
      mapmatch() {
        const s0 = sc(); if (!s0 || !s0.bgUrl) return;
        const fit = (w, h) => { const cell = dimsOf(s0).cell; ctx.act(() => T(scenePath(s0), 'PATCH', { cols: dimClamp(w / cell), rows: dimClamp(h / cell) }), 'Map size matched to the picture.'); };
        const fail = () => toast('The map background could not be read.', 'error');
        if (s0.bgType === 'video') { const v = document.createElement('video'); v.muted = true; v.preload = 'metadata'; v.onloadedmetadata = () => fit(v.videoWidth, v.videoHeight); v.onerror = fail; v.src = s0.bgUrl; return; }
        const im = new Image(); im.onload = () => fit(im.naturalWidth, im.naturalHeight); im.onerror = fail; im.src = s0.bgUrl;
      },
      mapclear: () => ctx.act(() => T(scenePath(sc()), 'PATCH', { bgAssetId: null })),
      seltok(el) { ctx.ui.sel = el.dataset.id; ctx.openToken(); },
      lootgen: () => ctx.act(() => T('/loot/generate'), 'Sample loot shared.'),
      newturn: (el) => ctx.act(() => T('/new-turn', 'POST', { characterId: el.dataset.c }), 'Action points restored.'),
      res: (el) => ctx.act(() => T(`/characters/${cid(el)}/resources/adjust`, 'POST', { key: el.dataset.k, delta: +el.dataset.d })),
      use: (el) => ctx.act(() => T('/abilities/use', 'POST', { characterId: el.dataset.c, abilityId: el.dataset.a, ...(el.dataset.hid ? { hidden: true } : {}), ...(el.dataset.two && twoHanded(el.dataset.c) ? { twoHanded: true } : {}) })),
      tokhpd(el) { const t = sc().tokens.find((x) => x.id === el.dataset.id); if (!t || t.hp == null) return; return ctx.act(() => T(`/tokens/${encodeURIComponent(t.id)}`, 'PATCH', { hp: Math.max(0, Math.min(t.max || 99999, t.hp + (+el.dataset.d))) })); },
      placeme: (el) => { const s = sc(); const cell = s.cell || 40, sp = s.spawn || { x: cell * 16, y: cell * 10 }; return ctx.act(() => T(`${scenePath(s)}/tokens`, 'POST', { x: sp.x, y: sp.y, characterId: el.dataset.c }), 'Your token is on the map.'); },
      iroll: () => ctx.act(() => T(scenePath(sc()) + '/initiative/roll'), 'Initiative rolled.'),
      inext: () => ctx.act(() => T(scenePath(sc()) + '/initiative/next')), iprev: () => ctx.act(() => T(scenePath(sc()) + '/initiative/prev')),
    },
    change: {
      sheetof(el) { ctx.ui.sheetOf = el.value; ctx.rerender(); },
      ressetmax: (el) => ctx.act(() => T(`/characters/${cid(el)}/resources`, 'PATCH', { [el.dataset.k]: { max: Math.max(0, +el.value || 0) } })),
      tokhp: (el) => ctx.act(() => T(`/tokens/${encodeURIComponent(el.dataset.id)}`, 'PATCH', { hp: Math.max(0, +el.value || 0) })),
      tokmax: (el) => ctx.act(() => T(`/tokens/${encodeURIComponent(el.dataset.id)}`, 'PATCH', { max: Math.max(1, +el.value || 1) })),
      twohand(el) { setTwoHanded(el.dataset.c, el.checked); ctx.rerender(); },
      armorset: (el) => ctx.act(() => T(`/characters/${cid(el)}/armor`, 'PATCH', { value: Math.max(0, Math.min(99, Math.round(+el.value) || 0)) })),
      equip: (el) => ctx.act(() => T(`/characters/${cid(el)}/equip`, 'PATCH', { index: +el.dataset.i, equip: el.checked })),
      equipas: (el) => ctx.act(() => T(`/characters/${cid(el)}/equip`, 'PATCH', { index: +el.dataset.i, as: el.value })),
      itemmod: (el) => ctx.act(() => T(`/characters/${cid(el)}/mods`, 'PATCH', { index: +el.dataset.i, mods: [...el.closest('.modpick').querySelectorAll('input[type=checkbox]:checked')].map((x) => x.value) })),
      shopitem(el) { ctx.ui.shopItem = el.value; ctx.ui.shopMods = []; ctx.rerender(); },
      shopmod(el) { const set = new Set(ctx.ui.shopMods || []); if (el.checked) set.add(el.value); else set.delete(el.value); ctx.ui.shopMods = [...set]; ctx.rerender(); },
      resset: (el) => ctx.act(() => T(`/characters/${cid(el)}/resources`, 'PATCH', { [el.dataset.k]: { cur: +el.value } })),
      statset: (el) => ctx.act(() => T(`/characters/${cid(el)}/stats`, 'PATCH', { group: el.dataset.g, key: el.dataset.k, value: +el.value })),
      give: (el) => { if (el.value) ctx.act(() => T(`/characters/${cid(el)}/give`, 'POST', { itemIndex: +el.dataset.i, toCharacterId: el.value }), 'Item given.'); },
      scsize(el) { const f = el.dataset.f === 'rows' ? 'rows' : 'cols', n = dimClamp(el.value); el.value = n; if (n !== dimsOf(sc())[f]) ctx.act(() => T(scenePath(sc()), 'PATCH', { [f]: n }), 'Map size changed.'); },
      scpreset(el) { const m = /^(\d+)x(\d+)$/.exec(el.value); if (m) ctx.act(() => T(scenePath(sc()), 'PATCH', { cols: dimClamp(m[1]), rows: dimClamp(m[2]) }), 'Map size changed.'); },
      // v0.5.3: the GM renames the scene being looked at. An empty name is put back to what it was.
      sclight: (el) => ctx.act(() => T(scenePath(sc()), 'PATCH', { light: { [el.dataset.f]: el.type === 'checkbox' ? el.checked : el.value } })),
      scname: (el) => { const name = el.value.trim(); if (!name || name === sc().name) { el.value = sc().name; return null; } return ctx.act(() => T(scenePath(sc()), 'PATCH', { name })); },
      scov: (el) => ctx.act(() => T(scenePath(sc()), 'PATCH', { overlay: el.value })), scth: (el) => ctx.act(() => T(scenePath(sc()), 'PATCH', { theme: el.value })),
      async mapup(el) {
        const f = el.files[0]; el.value = ''; if (!f) return;
        // A GIF or an MP4 is used as it is: framing it would redraw it as one still picture. It is stretched to the map like any picture.
        if (f.type === 'image/gif' || f.type === 'video/mp4' || /\.(gif|mp4|m4v)$/i.test(f.name)) {
          if (f.size > ANIM_MAX) { toast(`That file is ${(f.size / 1048576).toFixed(1)} MB. An animated map can be up to 20 MB.`, 'error'); return; }
          ctx.act(async () => { const body = f.type ? f : new Blob([f], { type: /\.gif$/i.test(f.name) ? 'image/gif' : 'video/mp4' }); const a = (await api.upload('map', body)).asset; await T(scenePath(sc()), 'PATCH', { bgAssetId: a.id }); }, f.type === 'video/mp4' || /\.(mp4|m4v)$/i.test(f.name) ? 'Animated map set. It plays muted on a loop.' : 'Map picture set.');
          return;
        }
        const r = await cropUpload(f, { title: 'Frame the map', ratio: dimsOf(sc()).cols / dimsOf(sc()).rows, purpose: 'map', alt: sc().name }); if (r) ctx.act(() => T(scenePath(sc()), 'PATCH', { bgAssetId: r.assetId }), 'Map picture set.'); },
    },
    input: {
      shopq(el) { ctx.ui.shopQ = el.value; ctx.rerender(); },
    },
    submit: {
      shopadd(f) { const d = new FormData(f), src = f.dataset.source === 'homebrew' ? 'homebrew' : 'compendium', who = ctx.store.st.snap.characters.find((x) => x.id === d.get('characterId')); return ctx.act(() => T(`/characters/${encodeURIComponent(d.get('characterId'))}/items/addition`, 'POST', { source: src, id: String(d.get('id')) }), `Sent to ${who ? who.name : 'the character'}.`); },
      shop(f) {
        const d = new FormData(f), item = String(d.get('item') || ''), who = ctx.store.st.snap.characters.find((x) => x.id === d.get('characterId'));
        if (!item) { toast('Choose an item first.', 'error'); return; }
        return ctx.act(async () => { await T(`/characters/${encodeURIComponent(d.get('characterId'))}/items`, 'POST', { item, mods: ctx.ui.shopMods || [], qty: Math.max(1, Math.min(20, Math.round(+d.get('qty')) || 1)) }); ctx.ui.shopMods = []; }, `Sent to ${who ? who.name : 'the character'}.`);
      },
      newscene(f) { const d = new FormData(f); return ctx.act(async () => { const r = await T('/scenes', 'POST', { name: String(d.get('name')).trim(), theme: d.get('theme') }); await ctx.store.reload(); ctx.ui.sceneId = r.scene.id; f.reset(); }, 'Scene added.'); },
      loot(f) { const items = String(new FormData(f).get('items') || '').split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((x) => x[0]).map((x) => ({ name: x[0], burden: Math.max(0, +x[1] || 0) })); if (!items.length) { toast('Add at least one item.', 'error'); return; } return ctx.act(async () => { await T('/loot', 'POST', { items }); f.reset(); }, 'Loot shared.'); },
      ping(f) { const d = new FormData(f), w = String(d.get('what') || '').trim(); return ctx.act(() => T('/ping', 'POST', { characterId: d.get('characterId'), ...(w ? { skill: w } : {}) }), 'Ping sent.'); },
    },
  };
}
