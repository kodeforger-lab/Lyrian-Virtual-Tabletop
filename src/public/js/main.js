// main.js: boot. Load the session and site data, draw the shell, then start routing.
import { $, toast, focusMain } from './ui.js';
import { startPresence } from './presence.js';
import { signedIn } from './state.js';
import { state, applyTheme, applyTextSize, applyFlow } from './state.js';
import { onRoute } from './router.js';
import { refreshAll, refreshPlay } from './session.js';
import { initShell, drawShell } from './shell.js';
import { show } from './view.js';
import { installTips } from './tips.js';

async function boot() {
  installTips();
  applyFlow();
  applyTheme(state.get('theme'));
  applyTextSize(state.get('textSize'));
  initShell();
  $('#skip').addEventListener('click', (e) => { e.preventDefault(); focusMain(); });
  if (document.documentElement.dataset.embed === '1') document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href]'); if (a) e.preventDefault(); }, true);
  try { await refreshAll(); refreshPlay(); } catch (e) { /* offline banner is shown by api.js; keep going so the user sees the shell */ }
  drawShell();
  startPresence(signedIn);
  let lastPlay = 0;
  const play = () => { if (Date.now() - lastPlay > 5000 && !document.hidden) { lastPlay = Date.now(); refreshPlay(); } };
  setInterval(play, 25000);
  onRoute((r) => { show(r); play(); })();
  window.__lvttBooted = true; // tells boot-guard.js that the app started
}
window.addEventListener('unhandledrejection', (e) => { console.error(e.reason); if (e.reason && e.reason.name === 'ApiError') return; toast('Something went wrong. Try again.', 'error'); });
boot();
