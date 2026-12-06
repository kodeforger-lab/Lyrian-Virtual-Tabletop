// tips.js: the name of every round symbol button, shown on hover and on keyboard focus, and on a long press for touch.
// The same name is always spoken too (aria-label), so the tip is only a convenience. One floating tip lives in <body> because panels and
// the tool rail scroll and would clip a tip drawn inside them. Install once per page.
let tip = null, hold = 0, swallow = false, installed = false;
const hide = () => { clearTimeout(hold); if (tip) { tip.remove(); tip = null; } };
function show(b) {
  if (!b || !b.dataset.tip) return;
  hide();
  tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('aria-hidden', 'true'); tip.textContent = b.dataset.tip; document.body.appendChild(tip);
  const r = b.getBoundingClientRect(), t = tip.getBoundingClientRect(), col = b.parentElement && getComputedStyle(b.parentElement).flexDirection === 'column';
  let x, y;
  if (col) { x = r.right + 8; y = r.top + r.height / 2 - t.height / 2; if (x + t.width > innerWidth - 4) x = r.left - t.width - 8; }
  else { x = r.left + r.width / 2 - t.width / 2; y = r.bottom + 6; if (y + t.height > innerHeight - 4) y = r.top - t.height - 6; }
  tip.style.left = Math.max(4, Math.min(innerWidth - t.width - 4, x)) + 'px';
  tip.style.top = Math.max(4, y) + 'px';
}
const target = (e) => (e.target && e.target.closest ? e.target.closest('[data-tip]') : null);
export function installTips() {
  if (installed) return; installed = true;
  addEventListener('mouseover', (e) => { if (matchMedia('(hover:none)').matches) return; show(target(e)); });
  addEventListener('mouseout', (e) => { if (target(e)) hide(); });
  addEventListener('focusin', (e) => { const b = target(e); if (b && b.matches(':focus-visible')) show(b); });
  addEventListener('focusout', hide);
  addEventListener('click', (e) => { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); } hide(); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  addEventListener('scroll', hide, true);
  // touch: press and hold to read the name; the tap that ends the hold does nothing
  addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    const b = target(e); if (!b) return;
    clearTimeout(hold); hold = setTimeout(() => { swallow = true; show(b); }, 450);
  });
  const end = () => { clearTimeout(hold); if (tip) setTimeout(hide, 1400); setTimeout(() => { swallow = false; }, 300); };
  addEventListener('pointerup', end); addEventListener('pointercancel', end);
  addEventListener('contextmenu', (e) => { if (swallow) e.preventDefault(); });
}
