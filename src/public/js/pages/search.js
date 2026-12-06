import { html, debounce, link, safeUrl, normHref } from '../ui.js';
import { api } from '../api.js';
import { pageTitle } from '../components.js';

import { icon, named } from '../symbols.js';
const flat = (r) => (r.groups || []).flatMap((g) => (g.results || []).map((x) => ({ kind: g.group, title: x.title, url: x.href, sub: x.note })));
export default function search(ctx) {
  let q = ctx.route.query.q || '', res = [], searched = false, busy = false, failed = false;
  const run = debounce(async () => {
    if (q.trim().length < 2) { res = []; searched = false; ctx.update(); return; }
    busy = true;
    failed = false;
    try { const r = await api.search(q.trim()); res = flat(r); searched = true; } catch { res = []; searched = false; failed = true; }
    busy = false; ctx.update();
  }, 250);
  return {
    title: 'Search',
    async load() { if (q.trim().length >= 2) { try { const r = await api.search(q.trim()); res = flat(r); searched = true; failed = false; } catch { res = []; searched = false; failed = true; } } },
    tiles() {
      const groups = [...new Set(res.map((r) => r.kind))];
      return [{ id: 'search:title', span: 12, label: 'Page title', html: pageTitle('Search', 'Search the site') }, { id: 'search:box', span: 12, label: 'Search box and results', html: html`<div class="card"><label class="f" for="sq">Games, rulebook titles, compendium entries and help<input type="search" id="sq" data-input="sq" value="${q}" placeholder="Try marsh, rulebook or help" autocomplete="off" data-testid="search-input"></label>
        <div role="status" class="sr">${searched ? res.length + ' results' : ''}</div>
        ${failed ? html`<div class="emptyst" role="alert" data-testid="search-error"><div class="sub">Search could not be reached. Check your connection and try again.</div><button type="button" class="ib sm" data-act="sqretry" ${named("Try again")}>${icon("refresh")}</button></div>` : q.trim() ? (res.length ? groups.map((g) => html`<h2 class="h3">${g}</h2>${res.filter((r) => r.kind === g).slice(0, 8).map((r) => { const u = normHref(safeUrl(r.url)); const ext = /^https?:/i.test(u); return html`<div class="row"><a class="grow" href="${u}" ${ext ? html`target="_blank" rel="noopener noreferrer"` : ''}><b>${r.title}</b></a><span class="sub">${r.sub || ''}</span></div>`; })}`) : searched ? html`<div class="emptyst"><div class="sub">Nothing matches "${q}".</div><div class="sub">Try a shorter word, or check the spelling.</div><button type="button" class="ib sm" data-act="sqclear" ${named("Clear search")}>${icon("close")}</button></div>` : '')
          : html`<div class="emptyst"><div class="sub">Type to search. Rulebook results open the official rulebook, which is the book of truth.</div></div>`}</div>` }];
    },
    events: { input: { sq(el) { q = el.value; run(); } }, click: { sqretry() { run(); }, sqclear() { q = ''; res = []; searched = false; failed = false; document.querySelectorAll('#sq').forEach((i) => { i.value = ''; delete i.dataset.dirty; }); ctx.update(); } } },
  };
}
