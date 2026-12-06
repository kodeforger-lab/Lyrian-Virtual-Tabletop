/* Gremlin in-page checks. Injected with page.add_init_script. No dependencies.
   window.__GREMLIN.layout(opts)  -> [[kind, ...details], ...]
   window.__GREMLIN.a11y(opts)    -> [[kind, ...details], ...]
   window.__GREMLIN.focusables()  -> list of visible focusable elements (names)
   Each finding is [kind, a, b, c...]; kind strings are stable so results can be diffed between versions. */
(function () {
  'use strict';
  const MAX = 60;
  const nameOf = (e) => {
    if (!e || !e.tagName) return String(e);
    let s = e.tagName.toLowerCase();
    if (e.id) s += '#' + e.id;
    if (e.getAttribute) {
      const t = e.getAttribute('data-testid');
      if (t) s += '[' + t + ']';
    }
    if (typeof e.className === 'string' && e.className.trim()) s += '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.');
    const tx = (e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    if (tx && e.children.length === 0) s += '"' + tx + '"';
    return s.slice(0, 90);
  };
  const inClosedDetails = (e) => {
    const d = e.closest('details:not([open])');
    return !!(d && !(e.closest('summary') && e.closest('summary').parentElement === d));
  };
  // True if some ancestor clips this element entirely away from view (scroll container or overflow:hidden).
  const clipped = (e) => {
    const r = e.getBoundingClientRect();
    let p = e.parentElement;
    while (p && p !== document.documentElement) {
      const o = getComputedStyle(p);
      if (o.overflowY !== 'visible' || o.overflowX !== 'visible') {
        const q = p.getBoundingClientRect();
        if (r.bottom <= q.top + 1 || r.top >= q.bottom - 1 || r.right <= q.left + 1 || r.left >= q.right - 1) return true;
      }
      p = p.parentElement;
    }
    return false;
  };
  // Rect of the element after intersecting with every clipping/scrolling ancestor (what a user can actually see).
  const visRect = (e) => {
    const r = e.getBoundingClientRect();
    let L = Math.max(r.left, 0), T = Math.max(r.top, 0), R = Math.min(r.right, innerWidth), B = Math.min(r.bottom, innerHeight);
    let p = e.parentElement;
    while (p && p !== document.documentElement) {
      const o = getComputedStyle(p);
      if (o.overflowY !== 'visible' || o.overflowX !== 'visible') {
        const q = p.getBoundingClientRect();
        L = Math.max(L, q.left); T = Math.max(T, q.top); R = Math.min(R, q.right); B = Math.min(B, q.bottom);
      }
      p = p.parentElement;
    }
    return { left: L, top: T, right: R, bottom: B, width: Math.max(0, R - L), height: Math.max(0, B - T) };
  };
  const visible = (e) => {
    if (inClosedDetails(e)) return false;
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    if (e.closest('[hidden],[inert]')) return false;
    return !clipped(e);
  };
  const INTERACTIVE = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[role=option],[tabindex]:not([tabindex="-1"])';
  const scrollParent = (e) => {
    let p = e.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const o = getComputedStyle(p);
      if (/(auto|scroll|hidden|clip)/.test(o.overflowX)) return p;
      p = p.parentElement;
    }
    return null;
  };
  const root = () => document.querySelector('#view,main,[role=main]') || document.body;

  function layout(opts) {
    opts = opts || {};
    const out = [];
    const push = (a) => { if (out.length < MAX * 3) out.push(a); };
    const vw = innerWidth, vh = innerHeight;
    const de = document.scrollingElement;
    if (de.scrollWidth > vw + 2) push(['page-hscroll', de.scrollWidth + '>' + vw]);
    document.querySelectorAll('main,#view,[role=main]').forEach((v) => {
      if (v.clientWidth > 0 && v.scrollWidth > v.clientWidth + 2) push(['view-hscroll', nameOf(v), v.scrollWidth + '>' + v.clientWidth]);
    });
    const all = [...document.querySelectorAll('body *')].filter((e) => !['SCRIPT', 'STYLE', 'LINK', 'META', 'TITLE', 'HEAD', 'BR', 'PATH', 'G', 'DEFS', 'USE'].includes(e.tagName.toUpperCase()) && visible(e));

    // off-screen (left/right) when no scroll container absorbs it
    let n = 0;
    for (const e of all) {
      const r = e.getBoundingClientRect();
      if (r.right > vw + 3 || r.left < -3) {
        if (e.closest('svg') && !e.matches('svg')) continue;
        const sp = scrollParent(e);
        if (!sp) { if (n++ < MAX) push(['offscreen-x', nameOf(e), Math.round(r.left) + ',' + Math.round(r.right)]); }
      }
    }
    // text clipped by overflow hidden / ellipsis
    n = 0;
    for (const e of all) {
      const cs = getComputedStyle(e);
      if ((cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis') && e.scrollWidth > e.clientWidth + 3 && e.clientWidth > 0 && e.children.length === 0 && (e.textContent || '').trim()) {
        if (n++ < MAX) push(['clipped-text', nameOf(e), e.scrollWidth + '>' + e.clientWidth]);
      }
      if (cs.overflowY === 'hidden' && e.scrollHeight > e.clientHeight + 3 && e.clientHeight > 0 && e.matches('p,h1,h2,h3,h4,li,label,button,a,span,div') && (e.textContent || '').trim() && e.children.length < 3 && !/auto|scroll/.test(cs.overflowY)) {
        if (n++ < MAX) push(['clipped-text-y', nameOf(e), e.scrollHeight + '>' + e.clientHeight]);
      }
    }
    // overlaps between interactive elements (and interactive over headings/text blocks)
    const inter = [...document.querySelectorAll(INTERACTIVE)].filter(visible).filter((e) => !(e.matches('[tabindex]') && !e.matches('a,button,input,select,textarea,summary,[role]') && e.getBoundingClientRect().height > 120));
    const seen = new Set();
    n = 0;
    for (let i = 0; i < inter.length; i++) {
      for (let j = i + 1; j < inter.length; j++) {
        const a = inter[i], b = inter[j];
        if (a.contains(b) || b.contains(a)) continue;
        if (a.closest('label') && a.closest('label') === b.closest('label')) continue;
        const ra = visRect(a), rb = visRect(b);
        const ix = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const iy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (ix > 4 && iy > 4) {
          const k = nameOf(a) + '|' + nameOf(b);
          if (seen.has(k)) continue;
          seen.add(k);
          if (n++ < MAX) push(['overlap-interactive', nameOf(a), nameOf(b), Math.round(ix) + 'x' + Math.round(iy)]);
        }
      }
    }
    // topmost check: another element is painted over the centre of an on-screen interactive element
    n = 0;
    for (const e of inter) {
      const r = visRect(e);
      if (r.width < 2 || r.height < 2) continue;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (cx < 0 || cy < 0 || cx > vw || cy > vh) continue;
      const top = document.elementFromPoint(cx, cy);
      if (!top) continue;
      if (top === e || e.contains(top) || top.contains(e)) continue;
      if (top.closest('label') && e.closest('label') === top.closest('label')) continue;
      if (e.id && document.querySelector('label[for="' + CSS.escape(e.id) + '"]') === top) continue;
      if (n++ < MAX) push(['obscured-interactive', nameOf(e), 'covered-by', nameOf(top)]);
    }
    // major block overlap (cards / headings)
    const blocks = [...document.querySelectorAll('.card,.tile,h1,h2,h3,.sfoot,footer,header,nav')].filter(visible);
    n = 0;
    for (let i = 0; i < blocks.length; i++) {
      for (let j = i + 1; j < blocks.length; j++) {
        const a = blocks[i], b = blocks[j];
        if (a.contains(b) || b.contains(a)) continue;
        const sa = getComputedStyle(a), sb = getComputedStyle(b);
        if (sa.position === 'fixed' || sb.position === 'fixed' || sa.position === 'sticky' || sb.position === 'sticky' || sa.position === 'absolute' || sb.position === 'absolute') continue;
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        const ix = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const iy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (ix > 8 && iy > 8) { if (n++ < 20) push(['overlap-block', nameOf(a), nameOf(b), Math.round(ix) + 'x' + Math.round(iy)]); }
      }
    }
    // touch targets
    if (vw <= 820) {
      n = 0;
      for (const e of inter) {
        if (!/^(BUTTON|A|INPUT|SELECT|SUMMARY|TEXTAREA)$/.test(e.tagName) && !e.matches('[role=button],[role=tab],[role=menuitem],[role=switch],[role=checkbox]')) continue;
        if (e.matches('input[type=checkbox],input[type=radio]')) {
          const lab = e.closest('label') || (e.id && document.querySelector('label[for="' + CSS.escape(e.id) + '"]'));
          if (lab) { const lr = lab.getBoundingClientRect(); if (lr.height >= 36 && lr.width >= 36) continue; }
        }
        // inline text links are exempt (WCAG 2.5.8 inline exception)
        if (e.tagName === 'A' && e.closest('p,li,.sub,span') && getComputedStyle(e).display === 'inline') continue;
        const r = e.getBoundingClientRect();
        if (r.height < 36 || r.width < 36) { if (n++ < MAX) push(['small-target', nameOf(e), Math.round(r.width) + 'x' + Math.round(r.height)]); }
      }
    }
    // content hidden under a fixed/sticky footer or header at rest
    const v = document.querySelector('#view,main');
    document.querySelectorAll('#foot,.foot,footer[style*=fixed]').forEach((f) => {
      const cs = getComputedStyle(f);
      if (v && (cs.position === 'fixed' || cs.position === 'sticky')) {
        const fr = f.getBoundingClientRect(), vr = v.getBoundingClientRect();
        if (vr.bottom > fr.top + 2 && fr.height > 2) push(['view-under-fixed-bar', Math.round(vr.bottom) + '>' + Math.round(fr.top)]);
      }
    });
    return out;
  }

  const luminance = (rgb) => {
    const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  };
  const parseColor = (s) => {
    const m = String(s).match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const effectiveBg = (e) => {
    // Composite background layers bottom-up. Returns [r,g,b] or null when a gradient/image sits behind the text.
    const layers = [];
    let p = e;
    while (p) {
      const cs = getComputedStyle(p);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return null;
      const c = parseColor(cs.backgroundColor);
      if (c && c[3] > 0) { layers.push(c); if (c[3] >= 0.99) break; }
      p = p.parentElement;
    }
    let base = [255, 255, 255];
    if (layers.length && layers[layers.length - 1][3] >= 0.99) base = layers.pop().slice(0, 3);
    for (let i = layers.length - 1; i >= 0; i--) { const c = layers[i], a = c[3]; base = [c[0] * a + base[0] * (1 - a), c[1] * a + base[1] * (1 - a), c[2] * a + base[2] * (1 - a)]; }
    return base;
  };

  function a11y(opts) {
    opts = opts || {};
    const out = [];
    const push = (a) => { if (out.length < MAX * 4) out.push(a); };
    const doc = document.documentElement;
    if (!doc.getAttribute('lang')) push(['no-html-lang']);
    if (!document.title || !document.title.trim()) push(['no-title']);
    const mains = document.querySelectorAll('main,[role=main]');
    if (mains.length !== 1) push(['main-landmarks', String(mains.length)]);
    // duplicate ids
    const ids = {};
    document.querySelectorAll('[id]').forEach((e) => { (ids[e.id] = ids[e.id] || []).push(e); });
    Object.keys(ids).forEach((k) => { if (ids[k].length > 1) push(['duplicate-id', k, String(ids[k].length)]); });
    // broken id references
    ['aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'for'].forEach((attr) => {
      document.querySelectorAll('[' + attr + ']').forEach((e) => {
        String(e.getAttribute(attr)).split(/\s+/).filter(Boolean).forEach((id) => {
          if (!document.getElementById(id) && !(attr === 'aria-controls' && e.getAttribute('aria-expanded') === 'false')) push(['dangling-' + attr, nameOf(e), id]);
        });
      });
    });
    // images
    document.querySelectorAll('img,[role=img],svg[role=img]').forEach((e) => {
      if (e.tagName === 'IMG' && !e.hasAttribute('alt')) push(['img-no-alt', nameOf(e), (e.getAttribute('src') || '').slice(0, 40)]);
      if (e.tagName !== 'IMG' && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby') && !e.querySelector('title')) push(['role-img-no-name', nameOf(e)]);
    });
    // accessible name helper
    const accName = (e) => {
      const al = e.getAttribute('aria-label');
      if (al && al.trim()) return al.trim();
      const lb = e.getAttribute('aria-labelledby');
      if (lb) { const t = lb.split(/\s+/).map((i) => { const x = document.getElementById(i); return x ? x.textContent : ''; }).join(' ').trim(); if (t) return t; }
      if (e.labels && e.labels.length) { const t = [...e.labels].map((l) => l.textContent).join(' ').trim(); if (t) return t; }
      const tx = (e.textContent || '').trim();
      if (tx) return tx;
      const im = e.querySelector('img[alt]:not([alt=""]),svg title,[aria-label]');
      if (im) return (im.getAttribute('alt') || im.getAttribute('aria-label') || im.textContent || '').trim();
      if (e.getAttribute('title')) return e.getAttribute('title').trim();
      if (e.tagName === 'INPUT' && /^(button|submit|reset)$/.test(e.type)) return (e.value || '').trim();
      if (e.getAttribute('placeholder')) return '';
      return '';
    };
    document.querySelectorAll('input:not([type=hidden]),select,textarea').forEach((e) => {
      if (e.closest('[hidden]') || getComputedStyle(e).display === 'none') return;
      if (/^(submit|button|reset|image)$/.test(e.type)) { if (!accName(e)) push(['button-no-name', nameOf(e)]); return; }
      if (!accName(e)) push(['field-no-label', nameOf(e), e.getAttribute('placeholder') ? 'placeholder-only' : '']);
    });
    document.querySelectorAll('button,[role=button],a[href],[role=link],[role=tab],[role=menuitem],summary').forEach((e) => {
      if (!visible(e)) return;
      if (!accName(e)) push(['control-no-name', nameOf(e)]);
    });
    document.querySelectorAll('a:not([href])').forEach((e) => { if (visible(e) && !e.getAttribute('role') && !e.id) push(['anchor-no-href', nameOf(e)]); });
    document.querySelectorAll('[tabindex]').forEach((e) => { if (parseInt(e.getAttribute('tabindex'), 10) > 0) push(['positive-tabindex', nameOf(e)]); });
    document.querySelectorAll('[aria-hidden="true"]').forEach((e) => { if (e.matches(INTERACTIVE) && getComputedStyle(e).display !== 'none') push(['aria-hidden-focusable', nameOf(e)]); else if (e.querySelector(INTERACTIVE) && !e.closest('[inert]') && getComputedStyle(e).display !== 'none' && e.querySelectorAll(INTERACTIVE).length) push(['aria-hidden-contains-focusable', nameOf(e)]); });
    document.querySelectorAll('a[target=_blank]').forEach((e) => { if (!/noopener|noreferrer/.test(e.getAttribute('rel') || '')) push(['blank-no-noopener', nameOf(e), (e.getAttribute('href') || '').slice(0, 40)]); });
    document.querySelectorAll('[role=dialog],[role=alertdialog],dialog[open]').forEach((e) => {
      if (!visible(e)) return;
      if (!e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby')) push(['dialog-no-name', nameOf(e)]);
      if (e.getAttribute('role') && e.getAttribute('aria-modal') !== 'true' && e.tagName !== 'DIALOG') push(['dialog-no-aria-modal', nameOf(e)]);
    });
    document.querySelectorAll('[role=tablist]').forEach((l) => { if (!l.querySelector('[role=tab]')) push(['tablist-empty', nameOf(l)]); });
    document.querySelectorAll('[role=tab]').forEach((t) => { if (t.getAttribute('aria-selected') === null) push(['tab-no-aria-selected', nameOf(t)]); });
    document.querySelectorAll('table').forEach((t) => { if (visible(t) && !t.querySelector('th') && !t.getAttribute('role')) push(['table-no-headers', nameOf(t)]); });
    // headings
    const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')].filter(visible);
    const lv = (h) => h.getAttribute('aria-level') ? parseInt(h.getAttribute('aria-level'), 10) : (/^H[1-6]$/.test(h.tagName) ? parseInt(h.tagName[1], 10) : 2);
    const h1s = hs.filter((h) => lv(h) === 1);
    if (h1s.length !== 1) push(['h1-count', String(h1s.length)]);
    let prev = 0;
    hs.forEach((h) => { const l = lv(h); if (prev && l > prev + 1) push(['heading-skip', 'h' + prev + '->h' + l, nameOf(h)]); if (!(h.textContent || '').trim() && !h.querySelector('img[alt]')) push(['empty-heading', nameOf(h)]); prev = l; });
    // contrast (solid backgrounds only)
    let cn = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const checked = new Set();
    let tn;
    while ((tn = walker.nextNode()) && cn < 25) {
      const el = tn.parentElement;
      if (!el || checked.has(el) || !tn.textContent.trim()) continue;
      checked.add(el);
      if (!visible(el) || el.closest('script,style,[disabled],[aria-disabled=true]')) continue;
      const cs = getComputedStyle(el);
      const fg = parseColor(cs.color);
      const bg = effectiveBg(el);
      if (!fg || !bg) continue;
      const a = fg[3];
      const f = [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)];
      const l1 = luminance(f), l2 = luminance(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 700;
      const need = (size >= 24 || (size >= 18.66 && bold)) ? 3 : 4.5;
      if (ratio < need - 0.01) { cn++; push(['low-contrast', nameOf(el), ratio.toFixed(2) + '<' + need, cs.color + ' on rgb(' + bg.map(Math.round).join(',') + ')']); }
    }
    return out;
  }

  function focusables() {
    return [...document.querySelectorAll(INTERACTIVE + ',[contenteditable=true]')].filter((e) => !e.disabled && visible(e)).map(nameOf);
  }

  // describes the active element for the Tab walk
  function active() {
    const a = document.activeElement;
    if (!a || a === document.body) return null;
    const cs = getComputedStyle(a);
    const r = a.getBoundingClientRect();
    const hasRing = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
    if (!window.__GREMLIN_UID) window.__GREMLIN_UID = new WeakMap();
    if (!window.__GREMLIN_UID.has(a)) window.__GREMLIN_UID.set(a, window.__GREMLIN_UID_N = (window.__GREMLIN_UID_N || 0) + 1);
    return { uid: window.__GREMLIN_UID.get(a), name: nameOf(a), ring: !!hasRing, inView: r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth, w: Math.round(r.width), h: Math.round(r.height) };
  }

  // hostile-content scan: any element that came from "stored text" and executed? we expose a canary the payloads set.
  window.__GREMLIN = { layout, a11y, focusables, active, nameOf, version: 1 };
})();
