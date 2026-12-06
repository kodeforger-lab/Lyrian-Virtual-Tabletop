// table/context.js: what the table page's modules share: which game this is, the store, the screen state (ui), the action sender, and the
// small questions everything asks (who am I, which scene am I looking at, do windows dock). start() in main.js fills it in once through setCtx.
import { sayer } from './common.js';
import { sheetMode } from './windows.js';
import { PANEL_IDS, ROLE_PANELS, PLAN_PANELS, initialPanels, savable } from './layout.js';
import { request } from '../api.js';

const q = new URLSearchParams(location.search);
export const gameId = q.get('game');
export const GE = encodeURIComponent(gameId || '');
export const root = document.getElementById('app');
export const say = sayer();
/** Every panel id (0.4.0). Which ones a person has depends on their role: shown() filters. */
export const ORDER = PANEL_IDS;
export const PAUSE = [['pause', 'Pause for a moment'], ['change', 'Change direction'], ['skip', 'Skip this scene']];
export const HINTS = {
  select: 'Move: drag a token, or select it and use the arrow keys. Snap decides whether it lands on the grid. Drag empty map to pan.',
  measure: 'Measure: drag to measure a distance. Only you see it.',
  draw: 'Draw: drag to draw. You can erase only your own drawings.',
  line: 'Line: drag from a start point to an end point.',
  erase: 'Eraser: click a drawing to erase it.',
  fogcover: 'Fog: drag across squares to hide them from players. Hold Shift to drag a rectangle.',
  fogreveal: 'Fog: drag across squares to show them to players. Hold Shift to drag a rectangle.',
  zone: 'Zone: drag a rectangle. Tokens leaving it prompt you to send them to another scene.',
  token: 'Token: click the map to add a token there.',
};
// Live values: importers always see the current one, and only setCtx (below) may change them.
export let store;
export let ui;
export let act;
export let chan;
export const popRefs = {};
/** The panels for this person: their saved layout at this table, else the GM's starting layout, else their role's Default preset. */
export function newWins(area) {
  const r = snap().me.role, init = initialPanels(r, snap(), area), w = {};
  for (const k of PANEL_IDS) w[k] = init.panels[k] || { open: false, min: false, pin: false, x: 0, y: 0, w: 300, h: 200, ax: 'l', ay: 't', z: 0, popped: false };
  // A phone shows Tools along the top and the quick bar at the bottom; every other panel opens from Tools as a sheet, one at a time.
  if (sheetMode()) for (const k of PANEL_IDS) w[k] = { ...w[k], open: k === 'tools' || k === 'quick', min: false };
  return { wins: w, preset: init.preset, lock: init.lock };
}
// Every change is saved to the account a moment after the last one (so a drag is one save, not hundreds).
let saveT = 0;
export const layoutBody = () => ({ panels: savable(Object.fromEntries(ROLE_PANELS[role()].map((k) => [k, ui.wins[k]]))), preset: ui.preset || 'custom', lock: !!ui.lock });
export const saveWins = (now) => {
  clearTimeout(saveT);
  if (sheetMode() && !now) return null;   // the phone arrangement is automatic: it never replaces the layout saved on a bigger screen
  const go = () => request('PUT', `/api/games/${encodeURIComponent(gameId)}/table/my-layout`, { body: { layout: layoutBody() } }).then(() => { ui.savedAt = Date.now(); }).catch(() => { ui.saveFailed = true; });
  if (now) return go();
  saveT = setTimeout(go, 700);
  return null;
};
export const snap = () => store.st.snap;
export const role = () => snap().me.role;
export const isGm = () => role() === 'gm';
export function activeScene() {
  const s = snap(); if (!s.scenes.length) return null;
  if (isGm()) return s.scenes.find((x) => x.id === ui.sceneId) || s.scenes.find((x) => s.live.includes(x.id)) || s.scenes[0];
  const mine = s.scenes.find((x) => x.tokens.some((t) => t.id === s.me.tokenId));
  return mine || s.scenes.find((x) => s.live.includes(x.id)) || s.scenes[0];
}
/** The panels this person sees now: their role's panels that are open, not popped out, and not hidden with Hide panels. */
const PREP = q.has('prep');
// v0.5.5: while planning, the expedition map shows only the Expedition window; a scene shows the Inspector in place of GM controls.
export const shown = (r) => { const P = PREP && r === 'gm' ? (ui.plan || { view: 'map' }) : null;
  if (P && P.view === 'map') return ui.hideWins ? [] : ['exp'];
  return (ROLE_PANELS[r] || []).filter((x) => (P ? x !== 'exp' && x !== 'gm' && x !== 'chat' && x !== 'order' && x !== 'units' && x !== 'party' && x !== 'scenes' : !PLAN_PANELS.includes(x)) && (ui.wins[x].open || (P && x === 'insp')) && !ui.wins[x].popped && !ui.hideWins); };
/** Since 0.4.0 nothing docks: every panel floats over the map. Kept so older callers read an empty list. */
export const dockKeys = () => [];
/** start() hands over the store, the screen state, the action sender and the pop-out channel here; nothing else sets them. */
// v0.4.1: drawing the page and its event table belong to main.js. The other table files reach them through here, so no file has to
// import main.js back (that circle worked, but only because nothing ran until the page had loaded).
let renderFn = () => {}, eventsFn = () => ({});
export const render = (force) => renderFn(force);
export const events = () => eventsFn();
export function setCtx(o) { if ('store' in o) store = o.store; if ('ui' in o) ui = o.ui; if ('act' in o) act = o.act; if ('chan' in o) chan = o.chan; if ('render' in o) renderFn = o.render; if ('events' in o) eventsFn = o.events; }
