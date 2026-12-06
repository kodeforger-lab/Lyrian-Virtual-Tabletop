// table/popout.js: one panel (character sheet, GM controls or turn order) in its own browser window. It signs in through the same
// session cookie, opens its own connection to the table and keeps working if the table page is reloaded or closed. It tells the table
// page it exists over a same-origin BroadcastChannel (no secrets) so the table can show the panel as "in a new window".
import { html, morph, bind, dialog, confirmDialog } from '../ui.js';
import { api } from '../api.js';
import { refreshAll } from '../session.js';
import { state, signedIn, applyTheme, applyTextSize, applyFlow } from '../state.js';
import { createStore } from './store.js';
import { WINS, winBody, winActions } from './panels.js';
import { makeAct, sayer, PANELS, channel } from './common.js';

import { icon, named } from '../symbols.js';
import { installTips } from '../tips.js';
const q = new URLSearchParams(location.search), gameId = q.get('game'), key = q.get('panel');
const root = document.getElementById('app'), say = sayer();
const fail = (t, m) => { document.title = t + ' - LyrianVTT'; morph(root, html`<main class="tnote"><h1>${t}</h1><p>${m}</p></main>`); };

async function start() {
  installTips();
  applyFlow(); applyTheme(state.get('theme')); applyTextSize(state.get('textSize'));
  if (!gameId || !WINS[key]) return fail('Nothing to show', 'Open this panel from the game table.');
  try { await refreshAll(); } catch { return fail('LyrianVTT cannot be reached', 'Check your connection and reload this window.'); }
  if (!signedIn()) return fail('Sign in first', 'Sign in on the LyrianVTT home page, then open the panel again from the table.');
  const store = createStore(gameId);
  try { { const gr = await api.game(gameId); store.st.game = gr.game || gr; } await store.load(); } catch (e) { return fail('The panel could not open', e && e.message ? e.message : 'Try again in a moment.'); }
  const game = store.st.game, ch = channel(gameId), ui = { gmTab: 'scenes', sheetOf: '', sceneId: '', sel: '' };
  document.title = `${PANELS[key]} · ${game.name} · LyrianVTT`;
  const snap = () => store.st.snap;
  const activeScene = () => { const s = snap(); const gm = s.me.role === 'gm'; if (gm) return s.scenes.find((x) => x.id === ui.sceneId) || s.scenes.find((x) => s.live.includes(x.id)) || s.scenes[0]; return s.scenes.find((x) => x.tokens.some((t) => t.id === s.me.tokenId)) || s.scenes[0]; };
  const act = makeAct(store, say);
  const ctx = { store, ui, act, activeScene, rerender: () => draw(), openToken: () => { ch.post({ type: 'selecttoken', id: ui.sel }); say('Opened the token in the table window.'); } };
  const draw = () => morph(root, html`<div class="popwin" data-testid="popout" data-panel="${key}"><header class="ttop"><h1 class="tname">${PANELS[key]}</h1><span class="grow"></span><button type="button" class="ib sm" data-act="back" data-testid="popin" ${named("Put it back in the table")}>${icon("windows")}</button></header>
    <main class="wb popbody" id="popbody">${winBody(key, ctx)}</main>
    <footer class="popfoot sub" role="status">Connected to ${game.name}. Close this window to put the panel back. ${store.st.conn === 'live' ? '' : 'Reconnecting...'}</footer></div>`);
  const wa = winActions(ctx);
  bind(root, { click: { ...wa.click, back() { ch.post({ type: 'return', key }); window.close(); setTimeout(() => { say('Return to the table window to see this panel there.'); }, 300); } }, change: wa.change, submit: wa.submit, input: wa.input });
  store.subscribe(() => { if (!document.hidden || true) draw(); });
  ch.on((m) => { if (m.type === 'hello') ch.post({ type: 'here', key }); else if (m.type === 'focus' && m.key === key) window.focus(); });
  ch.post({ type: 'here', key });
  addEventListener('pagehide', () => ch.post({ type: 'closed', key }));
  store.start(); draw();
}
start().catch((e) => { console.error(e); fail('The panel could not open', 'Reload this window to try again.'); });
