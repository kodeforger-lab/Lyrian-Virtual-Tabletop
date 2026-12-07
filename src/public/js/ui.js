// ui.js: safe templating, DOM morph, event delegation, dialogs, toasts, small helpers.
// Every dynamic value that goes through html`` is escaped. Only raw() and nested html`` results are trusted.

import { artBanner, artBannerUrl } from './rules/banners.js';

class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const isSafe = (v) => v instanceof Safe;
export const raw = (s) => new Safe(String(s ?? ''));
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"'`]/g, (c) => ESC[c]);
function val(v) {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(val).join('');
  return esc(v);
}
export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += val(vals[i]) + strings[i + 1];
  return new Safe(out);
}
/** Only http(s), mailto, same-page hash and root-relative links survive. Everything else becomes '#'. */
export function safeUrl(u) {
  const s = String(u ?? '').trim();
  if (/^(https?:\/\/|mailto:|#|\/(?!\/))/i.test(s)) return s;
  return '#';
}
/** Link markup for user/staff authored hrefs. External links open in a new tab with noopener. */
export function link(u, label, cls = 'pill sm', extra = '') {
  const href = safeUrl(u);
  const ext = /^https?:/i.test(href);
  return html`<a class="${cls}" href="${normHref(href)}" ${raw(ext ? 'target="_blank" rel="noopener noreferrer"' : '')} ${raw(extra)}>${label}${ext ? raw('<span class="sr">, opens in a new tab</span>') : ''}</a>`;
}
/** Legacy "#games" links from staff-authored tiles become "#/games". */
export function normHref(h) {
  if (/^#[a-z][a-z0-9-]*$/i.test(h)) return '#/' + h.slice(1);
  return h;
}

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const uid = () => Math.random().toString(36).slice(2, 8).toUpperCase();
export const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function debounce(fn, ms) { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.flush = (...a) => { clearTimeout(t); fn(...a); }; d.cancel = () => clearTimeout(t); return d; }
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
export function plural(n, one, many) { return n === 1 ? one : many || one + 's'; }
export function ago(ts) {
  if (!ts) return '';
  const d = typeof ts === 'number' ? ts : Date.parse(ts);
  if (!d) return String(ts);
  const s = Math.max(0, (Date.now() - d) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  if (s < 86400 * 14) return Math.floor(s / 86400) + ' days ago';
  return new Date(d).toLocaleDateString();
}
export function fmtDate(ts) { if (!ts) return ''; const d = new Date(ts); return isNaN(d) ? String(ts) : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); }

// ---------------------------------------------------------------- morph
// Patches `root` so its children match `htmlStr`, keeping focus, caret, scroll, <details> state and dirty inputs.
const keyOf = (n) => (n.nodeType === 1 ? n.getAttribute('data-key') || n.id || null : null);
function sameKind(a, b) { return a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b); }
function syncAttrs(a, b) {
  for (const at of [...a.attributes]) {
    if (!b.hasAttribute(at.name) && !(a.nodeName === 'DETAILS' && at.name === 'open')) a.removeAttribute(at.name);
  }
  for (const at of [...b.attributes]) {
    if (a.nodeName === 'DETAILS' && at.name === 'open') continue;
    if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
  }
}
function syncField(a, b) {
  const tag = a.nodeName;
  if (tag === 'INPUT') {
    const t = (a.type || '').toLowerCase();
    if (t === 'file') return;
    if (a.dataset.dirty && a === document.activeElement) return;
    if (t === 'checkbox' || t === 'radio') { if (a.checked !== b.hasAttribute('checked')) a.checked = b.hasAttribute('checked'); return; }
    if (a === document.activeElement || a.dataset.dirty) return;
    const v = b.getAttribute('value') ?? '';
    if (a.value !== v) a.value = v;
  } else if (tag === 'TEXTAREA') {
    if (a === document.activeElement || a.dataset.dirty) return;
    const v = b.textContent;
    if (a.value !== v) a.value = v;
  } else if (tag === 'SELECT') {
    if (a === document.activeElement || a.dataset.dirty) return;
    const sel = [...b.options].find((o) => o.hasAttribute('selected'));
    const nv = sel ? sel.value : b.options[0] ? b.options[0].value : '';
    if (a.value !== nv) a.value = nv;
  }
}
function patchNode(a, b) {
  if (a.nodeType === 3 || a.nodeType === 8) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  syncAttrs(a, b);
  const tag = a.nodeName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') { syncField(a, b); return; }
  if (tag === 'SELECT') { patchChildren(a, b); syncField(a, b); return; }
  if (a.hasAttribute('data-morph-skip')) return;
  patchChildren(a, b);
}
function patchChildren(a, b) {
  const old = [...a.childNodes];
  const keyed = new Map();
  for (const o of old) { const k = keyOf(o); if (k) keyed.set(k, o); }
  const used = new Set();
  let oi = 0, pos = 0;
  for (const nb of [...b.childNodes]) {
    const k = keyOf(nb);
    let match = null;
    if (k) { match = keyed.get(k); if (match && !sameKind(match, nb)) match = null; }
    else {
      while (oi < old.length && (used.has(old[oi]) || keyOf(old[oi]))) oi++;
      const c = old[oi];
      if (c && sameKind(c, nb)) { match = c; oi++; }
    }
    if (match && !used.has(match)) {
      used.add(match);
      patchNode(match, nb);
      if (a.childNodes[pos] !== match) a.insertBefore(match, a.childNodes[pos] || null);
    } else {
      const ins = nb.cloneNode(true);
      a.insertBefore(ins, a.childNodes[pos] || null);
      used.add(ins);
    }
    pos++;
  }
  for (const o of old) if (!used.has(o) && o.parentNode === a) a.removeChild(o);
}
export function morph(root, content) {
  const tpl = document.createElement('template');
  tpl.innerHTML = content instanceof Safe ? content.s : String(content);
  patchChildren(root, tpl.content);
}

// ---------------------------------------------------------------- delegation
document.addEventListener('input', (e) => { const t = e.target; if (t && t.dataset && t.matches('input,textarea,select')) t.dataset.dirty = '1'; }, true);
document.addEventListener('change', (e) => { const t = e.target; if (t && t.dataset && t.matches('input,textarea,select')) t.dataset.dirty = '1'; }, true);

/**
 * bind(root, { click:{act:fn}, submit:{name:fn}, input:{name:fn}, change:{name:fn}, keydown:{name:fn} })
 * click -> [data-act], submit -> form[data-form], input -> [data-input], change -> [data-change], keydown -> [data-key-act]
 */
export function bind(root, map = {}) {
  const off = [];
  const on = (type, fn, opt) => { root.addEventListener(type, fn, opt); off.push(() => root.removeEventListener(type, fn, opt)); };
  on('click', (e) => {
    const el = e.target.closest && e.target.closest('[data-act]');
    if (!el || !root.contains(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    const h = map.click && map.click[el.dataset.act];
    if (h) { if (el.tagName === 'A' && !el.dataset.native) e.preventDefault(); h(el, e); }
  });
  on('submit', (e) => {
    const f = e.target.closest && e.target.closest('form[data-form]');
    if (!f) return;
    const h = map.submit && map.submit[f.dataset.form];
    e.preventDefault();
    if (h) h(f, e);
  });
  on('input', (e) => { const el = e.target.closest && e.target.closest('[data-input]'); const h = el && map.input && map.input[el.dataset.input]; if (h) h(el, e); });
  on('change', (e) => { const el = e.target.closest && e.target.closest('[data-change]'); const h = el && map.change && map.change[el.dataset.change]; if (h) h(el, e); });
  on('keydown', (e) => { const el = e.target.closest && e.target.closest('[data-keys]'); const h = el && map.keydown && map.keydown[el.dataset.keys]; if (h) h(el, e); });
  on('dragstart', (e) => { const el = e.target.closest && e.target.closest('[data-drag]'); const h = el && map.dragstart && map.dragstart[el.dataset.drag]; if (h) h(el, e); });
  on('dragover', (e) => { const h = map.dragover; if (h) h(e); });
  on('drop', (e) => { const h = map.drop; if (h) h(e); });
  on('pointerdown', (e) => { const el = e.target.closest && e.target.closest('[data-ptr]'); const h = el && map.pointerdown && map.pointerdown[el.dataset.ptr]; if (h) h(el, e); });
  return () => off.forEach((f) => f());
}

// ---------------------------------------------------------------- toasts
let toastTimer = null;
export function toast(msg, kind = 'info') {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.dataset.kind = kind;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.textContent = ''; t.classList.remove('on'); }, kind === 'error' ? 9000 : 6000);
}

// ---------------------------------------------------------------- dialogs
let dlgStack = [];
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
/**
 * dialog({title, body: Safe, wide, events:{click:{}, submit:{}}, onClose}) -> {close, el, update}
 * Focus moves into the dialog, Tab is trapped, Escape closes, focus returns to the opener.
 */
export function dialog(opts) {
  const opener = document.activeElement;
  const host = $('#over');
  const veil = document.createElement('div');
  veil.className = 'veil';
  const idn = 'dlg-' + uid();
  veil.innerHTML = `<div class="dlg ${opts.wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="${idn}-t" tabindex="-1"><h2 id="${idn}-t"></h2><div class="dlg-body"></div></div>`;
  const dlg = veil.firstChild;
  dlg.querySelector('h2').textContent = opts.title || '';
  if (opts.testid) dlg.setAttribute('data-testid', opts.testid);
  const body = dlg.querySelector('.dlg-body');
  host.appendChild(veil);
  document.body.classList.add('has-dialog');
  const api = {
    el: dlg, body,
    update(content) { morph(body, content); },
    close(result) {
      if (api.closed) return; api.closed = true;
      unbind(); veil.remove(); dlgStack = dlgStack.filter((d) => d !== api);
      if (!dlgStack.length) document.body.classList.remove('has-dialog');
      if (opener && opener.focus && document.contains(opener)) opener.focus();
      opts.onClose && opts.onClose(result);
    },
  };
  const ev = opts.events || {};
  const click = Object.assign({ close: () => api.close() }, ev.click || {});
  const unbind = bind(dlg, { click, submit: ev.submit, input: ev.input, change: ev.change });
  api.update(opts.body);
  veil.addEventListener('mousedown', (e) => { if (e.target === veil && !opts.modalOnly) api.close(); });
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); api.close(); return; }
    if (e.key === 'Tab') {
      const f = $$(FOCUSABLE, dlg).filter((x) => x.offsetParent !== null);
      if (!f.length) { e.preventDefault(); return; }
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  dlgStack.push(api);
  const first = $$('[autofocus],textarea,input:not([type=range]):not([type=hidden]),select,button', body)[0];
  (first || dlg).focus();
  return api;
}
export function confirmDialog({ title, text, yes = 'Confirm', no = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    let done = false;
    const d = dialog({
      title, testid: 'confirm-dialog',
      body: html`<p>${text}</p><div class="row"><button type="button" class="pill" data-act="close" data-testid="confirm-no">${no}</button><button type="button" class="pill ${danger ? 'danger' : 'gold'}" data-act="yes" data-testid="confirm-yes">${yes}</button></div>`,
      events: { click: { yes: () => { done = true; d.close(true); } } },
      onClose: (r) => resolve(!!(done && r)),
    });
  });
}

// ---------------------------------------------------------------- icons (inline, original, no network)
const I = (d, extra = '') => `<svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="miter" stroke-linecap="square" ${extra}>${d}</svg>`;
export const icons = {
  person: raw(I('<path d="M12 4.2l3.3 3.3-3.3 3.3-3.3-3.3z"/><path d="M5 20l2.4-6.2h9.2L19 20z"/>')),
  search: raw(I('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>')),
  bell: raw(I('<path d="M6 17V11a6 6 0 0112 0v6l1.5 2h-15z"/><path d="M10 21h4"/>')),
  menu: raw(I('<path d="M4 7h16M4 12h16M4 17h16"/>')),
  close: raw(I('<path d="M6 6l12 12M18 6L6 18"/>')),
  sound: raw(I('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9c1.5 1 1.5 5 0 6"/>')),
  chev: raw(I('<path d="M8 10l4 4 4-4"/>')),
  home: raw(I('<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/>')),
  games: raw(I('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12L4 7.5M12 12v9"/>')),
  characters: raw(I('<path d="M12 3l3 3-3 3-3-3z"/><path d="M6 21l2-8h8l2 8z"/>')),
  rulebook: raw(I('<path d="M4 5h7v14H4zM13 5h7v14h-7z"/>')),
  compendium: raw(I('<path d="M5 20V8l7-4 7 4v12"/><path d="M9 20v-6h6v6"/>')),
  homebrew: raw(I('<path d="M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3"/>')),
  friends: raw(I('<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6M15 14c3 0 6 1.6 6 5"/>')),
  help: raw(I('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 015 .5c0 1.7-2.5 2-2.5 3.5M12 17v.5"/>')),
  account: raw(I('<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/>')),
  staff: raw(I('<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/><path d="M9 12l2 2 4-4"/>')),
  play: raw(I('<path d="M8 5l11 7-11 7z"/>')),
};

/** Image style for a slot / banner value: either {src,x,y,z} or a named built-in gradient. */
export const GRADIENTS = {
  marsh: 'linear-gradient(180deg,#16303a 0%,#1d2b24 55%,#2c3a2e 100%)',
  cavern: 'radial-gradient(ellipse at 50% 120%,#3a2f4a 0%,#15121f 60%)',
  coast: 'linear-gradient(180deg,#1b3550 0%,#2d6a7a 50%,#c4a04e 51%,#8b7355 100%)',
  ice: 'linear-gradient(160deg,#dfeaf2 0%,#7fa6c4 40%,#243a5a 100%)',
  ruins: 'linear-gradient(135deg,#3b342a 0%,#6b5a40 45%,#1c1a17 100%)',
  forest: 'linear-gradient(180deg,#0f2418 0%,#2e5a36 60%,#7b9f6e 100%)',
  desert: 'linear-gradient(180deg,#5a2f1c 0%,#c4763a 55%,#e8c47a 100%)',
  night: 'radial-gradient(circle at 70% 30%,#f5ecd7 0 2%,transparent 3%),linear-gradient(180deg,#0a0c14 0%,#1b2147 100%)',
};
export function imgStyle(b) {
  if (!b) return '';
  if (typeof b === 'string') return GRADIENTS[b] ? `background-image:${GRADIENTS[b]}` : '';
  if (b.kind === 'removed') return '';
  if (b.kind === 'preset' || b.preset) { const art = artBanner(b.preset);   // v0.5.23: an illustrated built-in banner, a file of this site
    if (art) return `background-image:url("${artBannerUrl(art.id)}");background-size:cover;background-repeat:no-repeat;background-position:${art.x}% ${art.y}%`;
    return GRADIENTS[b.preset] ? `background-image:${GRADIENTS[b.preset]}` : ''; }
  if (b.gradient && GRADIENTS[b.gradient]) return `background-image:${GRADIENTS[b.gradient]}`;
  const u = String(b.url || b.src || '');
  if (!/^(\/api\/assets\/|\/api\/world-map\/image\/|\/uploads\/|\/art\/(home|banners)\/[a-z0-9/-]+\.webp$|data:image\/(png|jpeg|webp|gif);|blob:)/.test(u)) return '';
  return `background-image:url("${u.replace(/["\\()]/g, encodeURIComponent)}");background-size:${+b.z > 100 ? +b.z + '%' : 'cover'};background-repeat:no-repeat;background-position:${+(b.x ?? 50)}% ${+(b.y ?? 50)}%`;
}
export const hasImg = (b) => !!imgStyle(b);
export const visChip = (v) => html`<span class="chip ${v === 'public' ? 'g' : v === 'friends' ? 't' : ''}">${v === 'friends' ? 'Friends only' : cap(v)}</span>`;
export const empty = (msg, extra = '') => html`<div class="emptyst"><div class="sub">${msg}</div>${extra}</div>`;
export const seatsText = (g) => `${g.players} of ${g.max} seats${g.max > g.players ? ', ' + (g.max - g.players) + ' open' : ', full'}`;

/** File picker button. The input is visually hidden but real: it takes keyboard focus and the label shows the focus ring. */
export function focusMain() { const v = $('#view'); if (v) { v.focus({ preventScroll: true }); } }
export function announce(msg) { const a = $('#announce'); if (a) { a.textContent = ''; setTimeout(() => (a.textContent = msg), 30); } }
