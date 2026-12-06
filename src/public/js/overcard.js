// overcard.js (v0.4.7, homebrew package HB-20): a card that opens OVER the page, front and centre, and is not a pop-out window.
// The page behind it is still there, blurred and inert: nothing behind can be clicked or tabbed to. Escape, the close button or a click
// outside the card closes it, and focus goes back to whatever opened it.
import { html } from './ui.js';
import { icon, named } from './symbols.js';

let open = null;
export function closeCard() { if (open) open.close(); }
/** openCard({ title, body, testid, bind }) -> { close, update(body) }. `bind(root)` may attach handlers to the card's content. */
export function openCard({ title, body, testid = 'overcard', sub = '', onClose } = {}) {
  closeCard();
  const opener = document.activeElement;
  const veil = document.createElement('div'); veil.className = 'ocard-veil'; veil.dataset.testid = testid + '-veil';
  const render = (b) => String(html`<article class="ocard" role="dialog" aria-modal="true" aria-labelledby="ocard-title" tabindex="-1" data-testid="${testid}">
      <header class="ocard-head"><div class="grow"><h2 id="ocard-title">${title}</h2>${sub ? html`<div class="sub">${sub}</div>` : ''}</div><button type="button" class="ib" data-ocard="close" data-testid="${testid}-close" ${named('Close')}>${icon('close')}</button></header>
      <div class="ocard-body" data-testid="${testid}-body">${b}</div></article>`);
  veil.innerHTML = render(body);
  // Everything else on the page goes inert while the card is open.
  const others = [...document.body.children].filter((el) => el !== veil && !el.inert && el.tagName !== 'SCRIPT');
  for (const el of others) el.inert = true;
  document.body.append(veil);
  const card = () => veil.querySelector('.ocard');
  const api = {
    close() {
      if (open !== api) return; open = null;
      document.removeEventListener('keydown', key, true); veil.remove(); for (const el of others) el.inert = false;
      if (opener && opener.isConnected && opener.focus) opener.focus({ preventScroll: true });
      if (onClose) onClose();
    },
    update(b) { const had = veil.contains(document.activeElement); veil.querySelector('.ocard-body').innerHTML = String(html`${b}`); if (had && !veil.contains(document.activeElement)) card().focus({ preventScroll: true }); },
    root: veil,
  };
  const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); api.close(); } };
  document.addEventListener('keydown', key, true);
  veil.addEventListener('click', (e) => { if (e.target === veil || e.target.closest('[data-ocard="close"]')) api.close(); });
  open = api; card().focus({ preventScroll: true });
  return api;
}
