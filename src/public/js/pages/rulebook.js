import { html, raw, esc, link } from '../ui.js';
import { api } from '../api.js';
import { RULES_URL } from '../config.js';
import { pageTitle, slot } from '../components.js';

import { icon, named } from '../symbols.js';
export default function rulebook(ctx) {
  let rb = { version: '', url: RULES_URL, sections: [] }, q = String(ctx.route.query.q || '').toLowerCase(), cur = 0, matchAt = -1; // v0.3.11: ?q= from the Class showcase and Rules glossary tiles
  const onScroll = () => spy();
  function spy() {
    const secs = [...document.querySelectorAll('.rsec')];
    if (!secs.length) return;
    let c = 0;
    for (let i = 0; i < secs.length; i++) { if (secs[i].getBoundingClientRect().top <= 160) c = i; else break; }
    if (c === cur && spy.done) return;
    cur = c; spy.done = true;
    const btns = [...document.querySelectorAll('#rbindex button')];
    btns.forEach((b, i) => b.setAttribute('aria-current', String(i === c)));
    const a = btns[c], ix = document.getElementById('rbindex');
    if (a && ix && getComputedStyle(ix).position === 'sticky') { const r = a.getBoundingClientRect(), qq = ix.getBoundingClientRect(); if (r.top < qq.top || r.bottom > qq.bottom) ix.scrollTop += r.top - qq.top - qq.height / 2; }
  }
  function jump(i) {
    // v0.3.11: the "Continue where you left off" tile offers the last section opened.
    const h = rb.sections[i]; if (h) { try { localStorage.setItem('lyrian:lastRule', JSON.stringify({ anchor: h.anchor, title: h.title })); } catch { /* private mode */ } }
    const el = document.getElementById('rs-' + i);
    if (el) el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }
  const hl = (t) => { if (!q) return t; const i = t.toLowerCase().indexOf(q); return i < 0 ? t : html`${t.slice(0, i)}<mark>${t.slice(i, i + q.length)}</mark>${t.slice(i + q.length)}`; };
  return {
    title: 'Rulebook',
    async load() { rb = await api.rulebook(); },
    mount() {
      window.addEventListener('scroll', onScroll, { passive: true }); spy.done = false; spy();
      const s = ctx.route.params.section;
      if (s) { const i = rb.sections.findIndex((h) => h.anchor === s); if (i >= 0) setTimeout(() => jump(i), 50); }
    },
    unmount() { window.removeEventListener('scroll', onScroll); },
    tiles() {
      const H = (rb.sections || []).map((x) => ({ l: x.level, t: x.title, a: x.anchor })), official = rb.url || RULES_URL;
      const hit = (t) => q && t.toLowerCase().includes(q);
      const n = q ? H.filter((r) => hit(r.t)).length : 0;
      return [
        { id: 'rulebook:header', req: true, span: 12, html: slot('rules-head', '16/3') },
        { id: 'rulebook:title', req: true, span: 12, html: pageTitle(`Rulebook · official version ${rb.version || ''}`, 'The Lyrian Chronicles rulebook', 'This page is a map of the official rulebook, in book order. The wording is never copied or paraphrased here; the official rulebook is the source.') },
        { id: 'rulebook:body', req: true, span: 12, html: html`
          <div class="rbsearch"><div class="row"><label class="grow f"><span class="sr">Search the rulebook references</span><input type="search" id="rbfind" data-input="rbfind" aria-label="Search the rulebook references" placeholder="Search chapters and sections" value="${q}" data-testid="rulebook-search"></label>${q ? html`<span class="sub" role="status">${n} match${n === 1 ? '' : 'es'}</span>${n ? html`<button type="button" class="ib sm" data-act="rbnext" ${named("Next match")}>${icon("fwd")}</button>` : ''}` : ''}${link(official, 'Open the official rulebook', 'pill sm gold')}</div></div>
          <div class="rb"><nav class="rbindex" id="rbindex" aria-label="Chapter index">${H.map((r, i) => html`<button type="button" class="l${r.l}" data-act="rbgo" data-i="${i}" aria-current="${i === cur}">${hl(r.t)}</button>`)}</nav>
          <div id="rbtext">${H.map((r, i) => html`<section class="rsec l${r.l}" id="rs-${i}"><h2>${hl(r.t)}</h2></section>`)}</div></div>` },
      ];
    },
    events: {
      click: {
        rbgo(el) { jump(+el.dataset.i); },
        rbnext() { const H = rb.sections.map((x) => ({ t: x.title })); const idx = H.map((r, i) => (r.t.toLowerCase().includes(q) ? i : -1)).filter((i) => i >= 0); if (!idx.length) return; matchAt = (idx.indexOf(matchAt) + 1) % idx.length; matchAt = idx[matchAt]; jump(matchAt); },
      },
      input: { rbfind(el) { q = el.value.trim().toLowerCase(); matchAt = -1; ctx.update(); } },
    },
  };
}
