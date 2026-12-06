// table/settings.js (0.4.0): the Table settings menu, opened with the cog in the header. Four tabs:
//   Layout (saved per table, to the account): Default / Combat / Minimal, which panels are open, Lock all panels, Save, Reset, and for the
//     GM "Make this the players' starting layout".
//   Look (follows the account to every table): panel frame A-E, panel colour (too light is darkened so text stays readable), trim colour
//     (too dark is lightened so it shows), see-through.
//   Accessibility (follows the account): colour-blind mode (red-green safe, blue-yellow safe), shapes as well as colour, still map backgrounds.
//   Table rules (GM only, saved with the table, enforced by the server where they limit players): rolls start hidden, monster health shown,
//     drawing, trading, carry weight, spectators.
import { html, raw } from '../ui.js';
import { request } from '../api.js';
import { user } from '../state.js';
import { icon, named } from '../symbols.js';
import { PANEL_NAMES, ROLE_PANELS, PLAN_PANELS } from './layout.js';

export const LOOK_DEFAULT = { frame: 'A', panel: '#0d0f1a', trim: '#dfb858', alpha: 92, cb: 'off', shapes: false, stillBg: false };
export const FRAMES = [['A', 'Ring bar'], ['B', 'Tab ear'], ['C', 'Ghost'], ['D', 'Engraved'], ['E', 'Gold plate']];
export const PANEL_COLORS = [['Night', '#0d0f1a'], ['Ember', '#1f1311'], ['Forest', '#0f1a13'], ['Deep sea', '#0b1722'], ['Royal', '#17112a'], ['Stone', '#18181b']];
export const TRIMS = [['Gold', '#dfb858'], ['Silver', '#c9ced6'], ['Bronze', '#c08552'], ['Teal', '#5bb5a6']];
const CB = [['off', 'Off', 'The table colours as designed'], ['rg', 'Red–green safe', 'For protanopia and deuteranopia: orange monsters, sky-blue players, bars that stay apart'], ['by', 'Blue–yellow safe', 'For tritanopia: red monsters, cyan players']];

export const lookOf = () => ({ ...LOOK_DEFAULT, ...(((user() || {}).prefs || {}).table || {}) });
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = (r, g, b) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const hex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
/** Panel text is light, so a panel colour lighter than this keeps it at 4.5:1 or more; a lighter pick is darkened step by step until it does. */
export function safeDark(h) { let c = rgb(h), dark = false; while (lum(...c) > 0.12) { c = c.map((v) => v * 0.9); dark = true; } return { hex: hex(c), changed: dark }; }
/** Trim marks borders and title bars on a dark panel: a trim too dark to show (under 3:1) is lightened toward white until it does. */
export function safeLight(h) { let c = rgb(h), lit = false; while (lum(...c) < 0.16) { c = c.map((v) => v + (255 - v) * 0.12); lit = true; } return { hex: hex(c), changed: lit }; }

export const lookClass = (ui) => { const l = ui.look || LOOK_DEFAULT; return `frame-${l.frame} ${l.cb !== 'off' ? 'cb-' + l.cb : ''} ${l.shapes ? 'shapes' : ''}`.trim(); };
export const lookStyle = (ui) => { const l = ui.look || LOOK_DEFAULT; return `--pbg:${rgb(l.panel).join(',')};--palpha:${(l.alpha / 100).toFixed(2)};--trim:${l.trim}`; };

const swatch = (on, attrs, label, style) => html`<button type="button" class="sw ${on ? 'on' : ''}" aria-pressed="${on}" aria-label="${label}" data-tip="${label}" style="${style}" ${raw(attrs)}></button>`;

function layoutTab(ctx) {
  const ui = ctx.ui, r = ctx.store.st.snap.me.role, ps = ROLE_PANELS[r].filter((k) => !PLAN_PANELS.includes(k));
  return html`<div class="tset" data-testid="tset-layout">
    <span class="lbl">Start from</span>
    <div class="row">${[['default', 'Default'], ['combat', 'Combat'], ['minimal', 'Minimal']].map(([k, l]) => html`<button type="button" class="pill sm ${ui.preset === k ? 'gold' : ''}" aria-pressed="${ui.preset === k}" data-act="tpreset" data-t="${k}" data-testid="preset-${k}">${l}</button>`)}</div>
    <span class="lbl">Panels</span>
    <div class="tgrid">${ps.map((k) => html`<label class="opt" for="tp-${k}"><input type="checkbox" id="tp-${k}" data-change="wtoggle" data-w="${k}" ${ui.wins[k].open ? 'checked' : ''} data-testid="tp-${k}"><span>${PANEL_NAMES[k]}</span></label>`)}</div>
    <label class="opt" for="tp-lock"><input type="checkbox" id="tp-lock" data-change="lockall" ${ui.lock ? 'checked' : ''} data-testid="lock-all"><span>Lock all panels (no accidental drags)</span></label>
    <div class="row"><button type="button" class="ib sm gold" data-act="savelayoutnow" data-testid="layout-save" ${named('Save my layout for this table')}>${icon('save')}</button><button type="button" class="ib sm" data-act="resetlayout" data-testid="layout-reset" ${named('Reset to the table starting layout')}>${icon('reset')}</button>
      <span class="sub" role="status">${ui.saveFailed ? 'Not saved: check your connection.' : 'Saved to your account, per table. Changes save as you go.'}</span></div>
    ${r === 'gm' ? html`<div class="row"><button type="button" class="ib sm" data-act="setstartlayout" data-testid="layout-start" ${named("Make this the players' starting layout")}>${icon('layout')}</button><span class="sub">Make this the players' starting layout. Players who saved their own keep theirs.</span></div>` : ''}
  </div>`;
}
function lookTab(ctx) {
  const l = ctx.ui.look;
  return html`<div class="tset" data-testid="tset-look">
    <span class="lbl">Panel frame</span>
    <div class="frames">${FRAMES.map(([k, n]) => html`<button type="button" class="fr ${l.frame === k ? 'on' : ''}" data-act="tframe" data-t="${k}" aria-pressed="${l.frame === k}" aria-label="Frame ${k}: ${n}" data-tip="${n}" data-testid="frame-${k}"><span class="frame-${k} fprev"><span class="win"><span class="wh"></span></span></span>${k}</button>`)}</div>
    <span class="lbl">Panel colour</span>
    <div class="row">${PANEL_COLORS.map(([n, h]) => swatch(l.panel === h, `data-act="tpanel" data-t="${h}"`, `Panel colour: ${n}`, `background:${h}`))}<label class="opt" for="tp-pc">Your own<input type="color" id="tp-pc" value="${l.panel}" data-change="tpanelown" data-testid="panel-own"></label></div>
    ${ctx.ui.lookNote === 'dark' ? html`<span class="sub" role="status">That colour was darkened so panel text stays readable.</span>` : ''}
    <span class="lbl">Trim colour</span>
    <div class="row">${TRIMS.map(([n, h]) => swatch(l.trim === h, `data-act="ttrim" data-t="${h}"`, `Trim: ${n}`, `background:#0d0f1a;border:3px solid ${h}`))}<label class="opt" for="tp-tc">Your own<input type="color" id="tp-tc" value="${l.trim}" data-change="ttrimown" data-testid="trim-own"></label></div>
    ${ctx.ui.lookNote === 'light' ? html`<span class="sub" role="status">That trim was lightened so it shows against the panel.</span>` : ''}
    <label class="f" for="tp-al"><span>See-through: ${l.alpha}% solid</span><input type="range" id="tp-al" min="55" max="100" step="5" value="${l.alpha}" data-change="talpha" data-testid="see-through"></label>
  </div>`;
}
function accessTab(ctx) {
  const l = ctx.ui.look;
  const tok = (c, t, n) => html`<span class="tp"><span class="tok ${c}" style="position:relative;transform:none;width:28px;height:28px;--c:#4f5f80">${t}</span>${n}</span>`;
  return html`<div class="tset" data-testid="tset-access">
    <fieldset class="f"><legend class="lbl">Colour-blind mode</legend>${CB.map(([k, n, note]) => html`<label class="opt" for="cb-${k}"><input type="radio" name="cbmode" id="cb-${k}" value="${k}" data-change="tcb" ${l.cb === k ? 'checked' : ''} data-testid="cb-${k}"><span>${n}<span class="sub">${note}</span></span></label>`)}</fieldset>
    <label class="opt" for="tp-sh"><input type="checkbox" id="tp-sh" data-change="tshapes" ${l.shapes ? 'checked' : ''} data-testid="shapes"><span>Shapes as well as colour<span class="sub">Dashed monster rings, patterned bars</span></span></label>
    <span class="lbl">Preview</span>
    <div class="tprev" aria-hidden="true">${tok('', 'Ka', 'Player')}${tok('npc', 'Og', 'Monster')}<div class="pbars">${[['hp', 14, 20], ['mana', 4, 6], ['rp', 3, 4], ['ap', 2, 4]].map(([k, c, m]) => html`<div class="rbar" data-key="bar-${k}"><div class="meter"><i style="width:${Math.round((100 * c) / m)}%"></i><span class="mval">${k.toUpperCase()}</span></div></div>`)}</div></div>
    <label class="opt" for="tp-sb"><input type="checkbox" id="tp-sb" data-change="tstill" ${l.stillBg ? 'checked' : ''} data-testid="still-bg"><span>Show a still picture instead of animated map backgrounds</span></label>
  </div>`;
}
function rulesTab(ctx) {
  const R = ctx.store.st.snap.rules || {}, g = ctx.store.st.game || {};
  const chk = (k, label, note) => html`<label class="opt" for="tr-${k}"><input type="checkbox" id="tr-${k}" data-change="trule" data-k="${k}" ${R[k] ? 'checked' : ''} data-testid="rule-${k}"><span>${label}${note ? html`<span class="sub">${note}</span>` : ''}</span></label>`;
  return html`<div class="tset" data-testid="tset-rules"><span class="sub">GM only. These apply to everyone at this table.</span>
    <span class="lbl">Rolls</span>${chk('rollsHidden', 'My monster and dice rolls start hidden')}
    <span class="lbl">What players see</span>
    <label class="f" for="tr-hp">Monster health<select id="tr-hp" data-change="trulehp" data-testid="rule-monsterHp">${[['hidden', 'Hidden'], ['bar', 'Bar only'], ['numbers', 'Bar and numbers']].map(([v, l]) => html`<option value="${v}" ${R.monsterHp === v ? 'selected' : ''}>${l}</option>`)}</select></label>
    <span class="lbl">What players can do</span>${chk('draw', 'Draw and write on the map')}${chk('trade', 'Trade items with each other')}
    <span class="lbl">Rules</span>${chk('weight', 'Carry weight limits', 'Inventories are checked against the rulebook carry limits')}
    <span class="lbl">Spectators</span>
    <label class="f" for="tr-sp">Spectating<select id="tr-sp" data-change="tspect" data-testid="rule-spectate">${[['off', 'Off'], ['request', 'By request'], ['open', 'Open']].map(([v, l]) => html`<option value="${v}" ${g.spectate === v ? 'selected' : ''}>${l}</option>`)}</select></label>
  </div>`;
}
export function settingsMenu(ctx) {
  const ui = ctx.ui; if (!ui.settingsOpen) return '';
  const gm = ctx.store.st.snap.me.role === 'gm', tab = ui.setTab || 'layout';
  const tabs = [['layout', 'Layout'], ['look', 'Look'], ['access', 'Accessibility'], ...(gm ? [['rules', 'Table rules']] : [])];
  return html`<div class="tsettings" id="tsettings" role="dialog" aria-label="Table settings" data-testid="table-settings">
    <div class="row"><b class="hd grow">Table settings</b><button type="button" class="ib sm" data-act="settings" ${named('Close table settings')}>${icon('close')}</button></div>
    <div class="seg" role="tablist">${tabs.map(([k, l]) => html`<button type="button" role="tab" aria-selected="${tab === k}" aria-pressed="${tab === k}" data-act="settab" data-t="${k}" data-testid="settab-${k}">${l}</button>`)}</div>
    ${tab === 'layout' ? layoutTab(ctx) : tab === 'look' ? lookTab(ctx) : tab === 'access' ? accessTab(ctx) : rulesTab(ctx)}
    <span class="sub">Look and Accessibility follow your account to every table.</span></div>`;
}

/** The menu's actions. hooks: { applyPreset, saveWins, resetLayout, setStart, toggleWin, render } */
export function settingsActions(ctx, hooks) {
  const ui = ctx.ui; let lt = 0;
  const saveLook = () => { clearTimeout(lt); document.documentElement.dataset.stillbg = ui.look.stillBg ? '1' : ''; lt = setTimeout(() => request('PUT', '/api/me/prefs', { body: { table: ui.look } }).then((r) => { const u = user(); if (u && r && r.prefs) u.prefs = r.prefs; }).catch(() => {}), 500); hooks.render(); };
  const look = (ch, note = '') => { ui.look = { ...ui.look, ...ch }; ui.lookNote = note; saveLook(); };
  const rule = (body) => ctx.act(() => request('PATCH', `/api/games/${encodeURIComponent(ctx.store.st.game.id)}`, { body }).then(async (r) => { if (r && r.game) ctx.store.st.game = { ...ctx.store.st.game, ...r.game }; await ctx.store.reload(); }), 'Table rule saved.');
  return {
    click: {
      settings() { ui.settingsOpen = !ui.settingsOpen; ui.menu = false; hooks.render(); if (!ui.settingsOpen) { const b = document.getElementById('setBtn'); if (b) b.focus(); } },
      settab(el) { ui.setTab = el.dataset.t; hooks.render(); },
      tpreset(el) { hooks.applyPreset(el.dataset.t); },
      savelayoutnow() { const p = hooks.saveWins(true); if (p) p.then(() => hooks.say('Layout saved to your account.')); },
      resetlayout() { hooks.resetLayout(); },
      setstartlayout() { hooks.setStart(); },
      tframe(el) { look({ frame: el.dataset.t }); },
      tpanel(el) { look({ panel: el.dataset.t }); },
      ttrim(el) { look({ trim: el.dataset.t }); },
    },
    change: {
      wtoggle(el) { hooks.toggleWin(el.dataset.w, el.checked); },
      lockall(el) { ui.lock = el.checked; hooks.saveWins(); hooks.render(); hooks.say(ui.lock ? 'All panels are locked in place.' : 'Panels can move again.'); },
      tpanelown(el) { const r = safeDark(el.value); look({ panel: r.hex }, r.changed ? 'dark' : ''); },
      ttrimown(el) { const r = safeLight(el.value); look({ trim: r.hex }, r.changed ? 'light' : ''); },
      talpha(el) { look({ alpha: Math.max(55, Math.min(100, Math.round(+el.value / 5) * 5)) }); },
      tcb(el) { look({ cb: el.value }); },
      tshapes(el) { look({ shapes: el.checked }); },
      tstill(el) { look({ stillBg: el.checked }); },
      trule(el) { return rule({ settings: { [el.dataset.k]: el.checked } }); },
      trulehp(el) { return rule({ settings: { monsterHp: el.value } }); },
      tspect(el) { return rule({ spectate: el.value }); },
    },
  };
}
