// table/units.js (0.4.0): the GM's Units panel. Every monster and NPC token in the scene shown, so the GM can run them the way a player runs
// a character: HP, an attack roll and a damage roll against a chosen target, find it on the map, hide or show it, and edit it. A group is
// run together: one press rolls for every member. Rolls go through the server like every roll; they start hidden when the table rule says so.
// Tokens carry only HP for now, so there are no monster abilities, Mana or AP here until official monster stats are on the table.
import { html } from '../ui.js';
import { icon, named } from '../symbols.js';
import { tokenBar } from './panels.js';

const FKEY = 'lvtt-unitf-';
const loadF = (id) => { try { return JSON.parse(localStorage.getItem(FKEY + id)) || null; } catch { return null; } };
const saveF = (id, f) => { try { localStorage.setItem(FKEY + id, JSON.stringify(f)); } catch { /* storage off: kept for this visit */ } };
const formulas = (ui, id) => (ui.unitF || (ui.unitF = {}))[id] || (ui.unitF[id] = loadF(id) || { atk: '1d20', dmg: '1d6' });
const hiddenRoll = (ctx) => (ctx.ui.unitHidden === undefined ? !!(ctx.store.st.snap.rules || {}).rollsHidden : ctx.ui.unitHidden);

function unitRow(ctx, t, targets) {
  const f = formulas(ctx.ui, t.id), tg = (ctx.ui.unitT || {})[t.id] || '';
  return html`<div class="unit ${t.hidden ? 'hid' : ''}" data-key="un-${t.id}" data-testid="unit-${t.id}">
    <div class="row"><b class="grow">${t.name}</b>${t.hidden ? html`<span class="chip">Hidden</span>` : ''}
      <button type="button" class="ib sm xs" data-act="unitloc" data-id="${t.id}" ${named(`Find ${t.name} on the map`)}>${icon('locate')}</button>
      <button type="button" class="ib sm xs" data-act="unithide" data-id="${t.id}" aria-pressed="${!!t.hidden}" ${named(t.hidden ? `Show ${t.name} to players` : `Hide ${t.name} from players`)}>${icon(t.hidden ? 'reveal' : 'hide')}</button>
      <button type="button" class="ib sm xs" data-act="seltok" data-id="${t.id}" ${named(`Edit ${t.name}`)}>${icon('edit')}</button></div>
    ${tokenBar(t, true)}
    <div class="urow">
      <label class="sr" for="ua-${t.id}">${t.name} attack roll</label><input id="ua-${t.id}" class="uf" maxlength="40" value="${f.atk}" data-change="unitf" data-id="${t.id}" data-k="atk" data-testid="unit-atk-${t.id}">
      <button type="button" class="ib sm" data-act="unitroll" data-id="${t.id}" data-k="atk" data-testid="unit-rollatk-${t.id}" ${named(`Roll ${t.name}'s attack`)}>${icon('roll')}</button>
      <label class="sr" for="ud-${t.id}">${t.name} damage roll</label><input id="ud-${t.id}" class="uf" maxlength="40" value="${f.dmg}" data-change="unitf" data-id="${t.id}" data-k="dmg">
      <button type="button" class="ib sm" data-act="unitroll" data-id="${t.id}" data-k="dmg" data-testid="unit-rolldmg-${t.id}" ${named(`Roll ${t.name}'s damage`)}>${icon('roll')}</button>
      <label class="sr" for="ut-${t.id}">${t.name} target</label><select id="ut-${t.id}" data-change="unittgt" data-id="${t.id}"><option value="">No target</option>${targets.map((x) => html`<option value="${x.id}" ${tg === x.id ? 'selected' : ''}>${x.name}</option>`)}</select>
    </div></div>`;
}

export function unitsBody(ctx) {
  const sc = ctx.activeScene();
  if (!sc) return html`<div class="sub">No scene on the table.</div>`;
  const units = sc.tokens.filter((t) => t.npc), targets = sc.tokens.filter((t) => !t.npc);
  if (!units.length) return html`<div class="sub" data-testid="units">No monsters or NPCs in this scene. Use Add token in Tools.</div>`;
  const groups = (sc.groups || []).filter((g) => units.some((t) => t.group === g.id)), loose = units.filter((t) => !t.group || !groups.some((g) => g.id === t.group));
  return html`<div class="units" data-testid="units">
    <label class="opt" for="u-hid"><input type="checkbox" id="u-hid" data-change="unithid" ${hiddenRoll(ctx) ? 'checked' : ''} data-testid="units-hidden"><span>Roll hidden (only you see it)</span></label>
    ${groups.map((g) => html`<div class="ugroup" data-key="ug-${g.id}"><div class="row"><b class="grow">${g.name || 'Group'}</b><button type="button" class="pill sm" data-act="unitgroup" data-g="${g.id}" data-k="atk">Attack, all</button><button type="button" class="pill sm" data-act="unitgroup" data-g="${g.id}" data-k="dmg">Damage, all</button></div>
      ${units.filter((t) => t.group === g.id).map((t) => unitRow(ctx, t, targets))}</div>`)}
    ${loose.map((t) => unitRow(ctx, t, targets))}
    <span class="sub">Abilities, Mana and AP for monsters arrive with official monster stats.</span></div>`;
}

export function unitsActions(ctx, hooks) {
  const ui = ctx.ui, sc = () => ctx.activeScene(), tok = (id) => (sc() ? sc().tokens.find((t) => t.id === id) : null);
  const roll = (t, k) => {
    const f = formulas(ui, t.id)[k], tg = tok((ui.unitT || {})[t.id]);
    const label = `${t.name} ${k === 'atk' ? 'attacks' : 'damage'}${tg ? (k === 'atk' ? ' ' : ' to ') + tg.name : ''}`.slice(0, 60);
    const hidden = hiddenRoll(ctx);
    return ctx.store.call('POST', '/roll', { formula: f, label, ...(hidden ? { hidden: true } : {}) });
  };
  return {
    click: {
      unitroll(el) { const t = tok(el.dataset.id); if (t) return ctx.act(() => roll(t, el.dataset.k)); },
      unitgroup(el) { const s = sc(); if (!s) return; const m = s.tokens.filter((t) => t.npc && t.group === el.dataset.g); return ctx.act(async () => { for (const t of m) await roll(t, el.dataset.k); }, `Rolled for ${m.length}.`); },
      unithide(el) { const t = tok(el.dataset.id); if (t) return ctx.act(() => ctx.store.call('PATCH', `/tokens/${encodeURIComponent(t.id)}`, { hidden: !t.hidden }), t.hidden ? `${t.name} is shown to players.` : `${t.name} is hidden from players.`); },
      unitloc(el) {
        const t = tok(el.dataset.id), sw = document.getElementById('mapscroll'); if (!t || !sw) return;
        const k = ui.zoom === 'fit' ? ui.fitK : ui.zoom; sw.scrollLeft = t.x * k - sw.clientWidth / 2; sw.scrollTop = t.y * k - sw.clientHeight / 2;
        ui.sel = t.id; hooks.render();
      },
    },
    change: {
      unitf(el) { const f = formulas(ui, el.dataset.id); f[el.dataset.k] = el.value.trim().slice(0, 40) || (el.dataset.k === 'atk' ? '1d20' : '1d6'); saveF(el.dataset.id, f); },
      unittgt(el) { (ui.unitT || (ui.unitT = {}))[el.dataset.id] = el.value; },
      unithid(el) { ui.unitHidden = el.checked; },
    },
  };
}
