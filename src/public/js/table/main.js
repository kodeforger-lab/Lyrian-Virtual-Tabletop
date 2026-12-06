// table/main.js: the game table page. It draws the whole screen from the store (which mirrors the server) and sends every action to
// the server; rolls, resources and positions are never decided here. Layout (0.4.0, Open Map): a header, and under it the map filling
// the screen with every other part of the table as a floating panel each person arranges and that is saved to their account. Under 820px
// Tools becomes a top bar and every other panel a bottom sheet. Three panels can pop out into their own browser window (table-window.html).
// Since v0.3.7 the page is split by topic: context.js (shared state), view.js (the screen), dialogs.js, winctl.js (windows); this file
// draws, wires the events and starts the page.
import { html, announce, dialog, confirmDialog, morph, bind } from '../ui.js';
import { api, request } from '../api.js';
import { refreshAll } from '../session.js';
import { state, signedIn, applyTheme, applyTextSize, applyFlow } from '../state.js';
import { createStore } from './store.js';
import { bindMap, syncBgVideos } from './map.js';
import { startPresence } from '../presence.js';
import { bindViewport, zoomLimits, savedSnap, saveSnap, defaultSnap } from './viewport.js';
import { twoHanded, winActions } from './panels.js';
import { makeAct, channel } from './common.js';
import { sheetMode } from './windows.js';
import { icon, named } from '../symbols.js';
import { installTips } from '../tips.js';
import { store, snap, ui, root, activeScene, popRefs, chan, saveWins, ORDER, say, act, gameId, setCtx, newWins, layoutBody } from './context.js';
import { view, ctxFor } from './view.js';
import { pauseDialog, tokenDialog, addTokenAt, addZone, zonePrompt, linkPrompt } from './dialogs.js';
import { openProp, claimFromChat, searchAround } from './props.js';
import { planning, plannerActions, loadExpedition } from './planner.js';
import { installContextMenu, fogActions } from './ctxmenu.js';
import { layout, openWin, toggleWin, applyPreset, togglePin, popout, winDrag, popIn, winSize, winSizeKey, winSizeReset } from './winctl.js';
import { settingsActions, lookOf } from './settings.js';
import { diceActions } from './dice.js';
import { unitsActions } from './units.js';
import { booksActions } from './books.js';

// ---------------------------------------------------------------- rendering
let pending = false, raf = 0;
setCtx({ render: (force) => render(force), events: () => events() });   // hand drawing and the event table to the files that need them
function render(force) {
  if (!store || !store.st.snap) return;
  if (ui.busy && !force) { pending = true; return; }
  pending = false;
  const log = root.querySelector('.log'), stick = !log || log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  layout();
  morph(root, view());
  syncBgVideos(root);
  const l2 = root.querySelector('.log'); if (l2 && stick) l2.scrollTop = l2.scrollHeight;
  if (ui.wins.chat.open) store.st.newMsgs = 0;
  const nw = document.getElementById('mapwrap');
  if (nw && (nw.clientWidth !== ui.area.w || nw.clientHeight !== ui.area.h)) { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => render(true)); }
  else { const sw = document.getElementById('mapscroll'), sc = activeScene(); if (sw && sc && ui.zoom === 'fit' && Math.abs(zoomLimits(sc, sw).fit - ui.fitK) > 0.004) { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => render(true)); } }
}
let unbindMap = null, vp = null;
const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => render()); };
// ---------------------------------------------------------------- events
function events() {
  const wa = winActions(ctxFor);
  const hooks = { render: () => render(true), say, applyPreset, saveWins, toggleWin: (k) => toggleWin(k),
    resetLayout: () => act(async () => { await request('DELETE', `/api/games/${encodeURIComponent(gameId)}/table/my-layout`); await store.reload(); const n = newWins(ui.area); Object.assign(ui, { wins: n.wins, preset: n.preset, lock: n.lock }); render(true); }, 'Layout reset to the table starting layout.'),
    setStart: () => act(() => request('PUT', `/api/games/${encodeURIComponent(gameId)}/table-layout`, { body: { layout: { panels: layoutBody().panels } } }), "Saved as the players' starting layout.") };
  const parts = [settingsActions(ctxFor, hooks), diceActions(ctxFor, hooks), unitsActions(ctxFor, hooks), booksActions(ctxFor, hooks), plannerActions(ctxFor, hooks), fogActions(() => render(true))];
  const merge = (kind) => Object.assign({}, ...parts.map((p) => p[kind] || {}));
  const T = (p, m = 'POST', b = {}) => store.call(m, p, b);
  const sc = () => activeScene();
  const click = {
    ...wa.click, ...merge('click'),
    tool(el) { ui.tool = el.dataset.t; ui.sel = ''; render(true); announce(`${el.getAttribute('aria-label')} tool`); },
    win(el) {
      const k = el.dataset.w, W = ui.wins[k];
      if (W.popped) { if (popRefs[k] && !popRefs[k].closed) popRefs[k].focus(); else chan.post({ type: 'focus', key: k }); return; }
      toggleWin(k); if (k === 'chat' && ui.wins.chat.open) { store.st.newMsgs = 0; const i = document.getElementById('chat-in'); if (i && !sheetMode()) i.focus(); }
    },
    wclose(el) { ui.wins[el.dataset.w].open = false; ui.preset = 'custom'; saveWins(); render(true); const b = root.querySelector(`[data-testid="rail-${el.dataset.w}"]`) || document.getElementById('setBtn'); if (b) b.focus(); },
    wmin(el) { const W = ui.wins[el.dataset.w]; W.min = !W.min; saveWins(); render(true); },
    wpin(el) { togglePin(el.dataset.w); },
    popout(el) { popout(el.dataset.w); },
    keephere(el) { ui.blocked = ''; openWin(el.dataset.w); },
    ctab(el) { ui.chatTab = el.dataset.t; render(true); const l = root.querySelector('.log'); if (l) l.scrollTop = l.scrollHeight; },
    zoom(el) { const t = el.dataset.t; if (t === 'zfit') vp.fit(); else vp.setZoom(t === 'z100' ? 1 : vp.current() * (t === 'zin' ? 1.25 : 0.8)); },
    snapmenu() { ui.snapOpen = !ui.snapOpen; render(true); },
    snap(el) { const k = el.dataset.t; ui.snap = { ...ui.snap, [k]: !ui.snap[k] }; ui.snapSaved = true; saveSnap(ui.snap); render(true); },
    hint() { ui.hint = false; render(true); },
    menu() { ui.menu = !ui.menu; ui.settingsOpen = false; render(true); },
    hidewins() { ui.hideWins = !ui.hideWins; ui.menu = false; render(true); say(ui.hideWins ? 'Panels hidden. Press the same button to bring them back.' : 'Panels shown.'); },
    fullscreen() { ui.menu = false; render(true); if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => say('Your browser did not allow full screen.', 'error')); },
    pausedlg() { ui.menu = false; render(true); pauseDialog(); },
    async session(el) {
      const a = el.dataset.a;
      if (a === 'stop' && !(await confirmDialog({ title: 'Stop the session?', text: 'The board is saved and every player is returned to the game room.', yes: 'Stop session', no: 'Keep playing', danger: true }))) return;
      act(() => request('POST', `/api/games/${encodeURIComponent(gameId)}/session`, { body: { action: a } }), { start: 'Session started.', pause: 'Session paused.', resume: 'Session resumed.', stop: 'Session stopped.' }[a]);
    },
    gmscenes() { ui.gmTab = 'scenes'; openWin('gm'); },
    roll: (el) => act(() => T('/roll', 'POST', { formula: el.dataset.f })),
    reply(el) { if (!ui.wins.chat.open) openWin('chat'); const inp = document.getElementById('chat-in'); inp.value = `/w "${el.dataset.n}" `; inp.focus(); },
    async reveal(el) { if (await confirmDialog({ title: 'Show this roll to the party?', text: 'Everyone at the table will see the result.', yes: 'Show the roll', no: 'Keep it hidden' })) act(() => T(`/reveal/${encodeURIComponent(el.dataset.id)}`), 'The roll is now visible.'); },
    take: (el) => act(() => T(`/loot/${encodeURIComponent(el.dataset.id)}/take/${+el.dataset.i}`), 'Added to your items.'),
    untake: (el) => act(() => T(`/loot/${encodeURIComponent(el.dataset.id)}/untake/${+el.dataset.i}`), 'Put back.'),
    use(el) { return useAbility(el); },
    propclaim: (el) => claimFromChat(el, () => render(true)),
    propsearch: () => searchAround(() => render(true)),
    prop: (el, e) => { if (e && e.detail === 0) openProp(el.dataset.pid, () => render(true)); },   // keyboard only: a pointer press is handled by the map (it may be a drag)
  };
  const change = { ...wa.change, ...merge('change'), scene(el) { ui.sceneId = el.value; render(true); } };
  const submit = {
    ...wa.submit, ...merge('submit'),
    async chat(f) { const i = f.querySelector('input'), text = i.value.trim(); if (!text) return; const ok = await act(() => T('/chat', 'POST', { text, ...(sc() ? { scene: sc().id } : {}) })); if (ok) { i.value = ''; delete i.dataset.dirty; } },
  };
  // the sheet window's own click for "use" needs a choice when an ability can be paid two ways
  async function useAbility(el) {
    const c = snap().characters.find((x) => x.id === el.dataset.c), a = c && (c.abilities || []).find((x) => x.id === el.dataset.a);
    const body = { characterId: el.dataset.c, abilityId: el.dataset.a, ...(el.dataset.hid ? { hidden: true } : {}), ...(el.dataset.two && twoHanded(el.dataset.c) ? { twoHanded: true } : {}) };
    if (a && a.choice && (a.costs || []).length > 1) {
      const picks = await new Promise((res) => { let done = false; const d = dialog({ title: `${a.name}: choose how to pay`, testid: 'pay-dialog', body: html`<form data-form="pay"><fieldset class="f"><legend>Pay with</legend>${a.costs.map(([k, n], i) => html`<label class="opt" for="py-${k}"><input type="radio" name="k" id="py-${k}" value="${k}" ${i === 0 ? 'checked' : ''}><span>${n} ${k.toUpperCase()}</span></label>`)}</fieldset><div class="row"><button type="button" class="ib" data-act="close" ${named("Cancel")}>${icon("close")}</button><button type="submit" class="pill gold">Use ${a.name}</button></div></form>`, events: { submit: { pay(f) { done = true; d.close(String(new FormData(f).get('k'))); } } }, onClose: (r) => res(done ? r : null) }); });
      if (!picks) return; body.picks = { [picks]: true };
    }
    return act(() => T('/abilities/use', 'POST', body));
  }
  return { click, change, submit, input: { ...wa.input, ...merge('input') }, pointerdown: { winmove: winDrag, winsize: winSize, ...merge('pointerdown') } };
}
function focusMine() {
  const sw = document.getElementById('mapscroll'), sc = activeScene(); if (!sw || !sc) return;
  const t = sc.tokens.find((x) => x.id === snap().me.tokenId) || sc.tokens[0], k = ui.zoom === 'fit' ? ui.fitK : ui.zoom;
  if (t) { sw.scrollLeft = t.x * k - sw.clientWidth / 2; sw.scrollTop = t.y * k - sw.clientHeight / 2; }
}
// ---------------------------------------------------------------- start
function notice(title, text, links = '') {
  document.title = `${title} - LyrianVTT`;
  root.innerHTML = '';
  morph(root, html`<main class="tnote" id="tmain"><h1>${title}</h1><p>${text}</p><p class="row"><a class="pill gold" href="index.html">LyrianVTT home</a><a class="pill" href="index.html#/games">Find a table</a></p></main>`);
}
async function start() {
  applyFlow(); applyTheme(state.get('theme')); applyTextSize(state.get('textSize'));
  if (!gameId) return notice('Choose a table', 'This page opens a game table. Open a game room and use the Enter button.');
  try { await refreshAll(); } catch { return notice('LyrianVTT cannot be reached', 'Check your connection and reload this page.'); }
  if (!signedIn()) return notice('Sign in to join the table', 'Use the Sign in button on the LyrianVTT home page, then come back to your game room and press Enter.');
  const st = createStore(gameId); setCtx({ store: st });
  startPresence(() => true, { gameId });   // the table page is only ever opened signed in
  try { { const gr = await api.game(gameId); st.st.game = gr.game || gr; } await st.load(); }
  catch (e) { return notice(e && e.status === 404 ? 'No such table' : e && e.forbidden ? 'You are not at this table' : 'The table could not open', e && e.message ? e.message : 'Try again in a moment.'); }
  document.title = `${st.st.game.name} - Table - LyrianVTT`;
  setCtx({ ui: { tool: 'select', sel: '', sceneId: '', gmTab: 'scenes', sheetOf: '', chatTab: 'all', menu: false, hint: true, hideWins: false, zoom: 'fit', fitK: 0.5, seen: new Set(), fitKey: '', snap: savedSnap() || defaultSnap(null), snapSaved: !!savedSnap(), snapFor: null, snapOpen: false, pinch: false, area: { w: 0, h: 0 }, rects: {}, busy: false, blocked: '', look: lookOf(), settingsOpen: false, diceOpen: false } });
  { const n = newWins({ w: innerWidth, h: Math.max(300, innerHeight - 56) }); Object.assign(ui, { wins: n.wins, preset: n.preset, lock: n.lock }); }
  document.documentElement.dataset.stillbg = ui.look.stillBg ? '1' : '';
  const sayT = (m, k) => say(m, k);
  setCtx({ act: makeAct(st, sayT) });
  setCtx({ chan: channel(gameId) });
  chan.on((m) => { if (m.type === 'return') popIn(m.key); else if (m.type === 'here') { if (ORDER.includes(m.key) && !ui.wins[m.key].popped) { ui.wins[m.key].popped = true; ui.wins[m.key].open = true; render(true); } } else if (m.type === 'closed') popIn(m.key); else if (m.type === 'selecttoken') { ui.sel = m.id; tokenDialog(m.id); } });
  chan.post({ type: 'hello' });
  const h = events();
  bind(root, h);
  if (unbindMap) unbindMap();   // never leave an older set of window listeners behind
  unbindMap = bindMap(root, { store: st, ui, scene: activeScene, rerenderSoft: () => render(true), act, addTokenAt, addZone, say: sayT, openProp: (id) => openProp(id, () => render(true)) });
  if (vp) vp.teardown();
  vp = bindViewport({ root, ui, scene: activeScene, render: () => render(true), cancelDrag: () => unbindMap.cancel() });
  addEventListener('pagehide', () => { if (unbindMap) unbindMap(); if (vp) vp.teardown(); }, { once: true });
  root.addEventListener('keydown', (e) => {
    const rz = e.target.closest && e.target.closest('.rz-se'); if (rz && winSizeKey(rz, e)) return;
    if (e.key !== 'Escape') return;
    if (ui.menu) { ui.menu = false; render(true); document.getElementById('menuBtn').focus(); return; }
    if (ui.settingsOpen) { ui.settingsOpen = false; render(true); document.getElementById('setBtn').focus(); return; }
    if (ui.diceOpen) { ui.diceOpen = false; render(true); const b = root.querySelector('[data-testid="rail-dice"]'); if (b) b.focus(); return; }
    const w = e.target.closest && e.target.closest('[data-win]'); if (w) { ui.wins[w.dataset.win].open = false; saveWins(); render(true); const b = root.querySelector(`[data-testid="rail-${w.dataset.win}"]`); if (b) b.focus(); }
  });
  root.addEventListener('dblclick', (e) => { const rz = e.target.closest && e.target.closest('.rz-se'); if (rz) winSizeReset(rz.dataset.w); });
  let last = '';
  st.subscribe((why) => { if (why === 'zone_prompt') zonePrompt(); if (why === 'link_prompt') linkPrompt(); if (why === 'message') { const m = st.st.chat[st.st.chat.length - 1]; if (m && m.kind === 'ping' && (m.to && m.to.id === snap().me.userId)) say(m.text); } if (why === 'session') { const s = snap().session; if (s !== last) { last = s; announce(s === 'on' ? 'Session running.' : s === 'paused' ? 'Session paused.' : 'The session has stopped.'); } } later(); });
  last = snap().session;
  addEventListener('resize', later);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(later).observe(root);
  if (sheetMode()) ui.zoom = 0.6;
  installTips();
  installContextMenu(root, () => render(true));
  st.start(); render(true); focusMine();
  if (planning()) { ui.wins.exp.open = true; loadExpedition(() => render(true)); }
}
/** Hover names for the round symbol buttons. One small floating label, placed by script so the scrolling rail cannot clip it. */
start().catch((e) => { console.error(e); notice('The table could not open', 'Something went wrong while opening the table. Reload the page to try again.'); });
