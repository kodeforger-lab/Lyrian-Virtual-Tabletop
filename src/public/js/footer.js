// footer.js: the company-info footer. Always the last thing on every page. Content is staff-edited and stored on the server.
import { html, raw, safeUrl, normHref } from './ui.js';
import { state } from './state.js';
import { lines } from './tiles.js';
import { iconSrc } from './iconart.js';

const DEFAULT = { org: "Angel's Sword", tag: 'The Lyrian Chronicles', about: '', cols: [], contactH: 'Contact', contact: '', legal: '', copy: '', note: '' };

/** "@k-rules" resolves to a saved link made in the staff Icons and links tab; anything else is Label | url. */
function resolve(x) {
  if (x[0] && x[0][0] === '@') {
    const k = (state.get('site').links || []).find((l) => l.id === x[0].slice(1));
    if (!k) return null;
    return { label: k.label, url: k.type === 'page' ? '#/' + k.url : k.url, nt: !!k.newTab, icon: (state.get('site').icons || []).find((i) => i.id === k.icon) };
  }
  return { label: x[0], url: x[1] || '#', nt: /^https?:/i.test(x[1] || '') };
}
function fl(x) {
  const r = resolve(x);
  if (!r) return '';
  const u = normHref(safeUrl(r.url));
  const ext = /^https?:/i.test(u);
  return html`<a class="fl" href="${u}" ${raw(ext ? 'target="_blank" rel="noopener noreferrer"' : '')}>${r.icon && iconSrc(r.icon) ? html`<img class="ico" src="${iconSrc(r.icon)}" alt="" width="18" height="18">` : ''}${r.label}${ext ? raw('<span class="sr">, opens in a new tab</span>') : ''}</a>`;
}
/** "LyrianVTT v0.2.3 · build 2026-11-22 17:20": which build this page came from. */
const stamp = (site) => {
  if (!site || !site.appVersion) return '';
  const d = site.build ? new Date(site.build) : null;
  const when = d && !Number.isNaN(d.getTime()) ? ` · build ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '';
  return html`<div class="sub sf-ver" data-testid="build-stamp">LyrianVTT v${site.appVersion}${when}</div>`;
};
export function footerHtml(draft) {
  const site = state.get('site') || {};
  const f = Object.assign({}, DEFAULT, (draft || site.footer) || {});
  const col = (h, items) => html`<nav aria-label="${h}"><h2 class="sf-h">${h}</h2>${lines(items).map((x) => html`<div>${fl(x)}</div>`)}</nav>`;
  return html`<footer class="sfoot" role="contentinfo" data-testid="site-footer"><div class="sf-grid"><div class="sf-brand"><b>${f.org}</b><div class="sub">${f.tag}</div><p class="sub">${f.about}</p></div>${(f.cols || []).map((c) => col(c.h, c.items))}${f.contact ? col(f.contactH, f.contact) : ''}</div><div class="sf-bot"><span class="sub">${f.copy}</span><span class="sf-legal">${lines(f.legal).map((x) => fl(x))}</span></div>${f.note ? html`<div class="sub">${f.note}</div>` : ''}${stamp(site)}</footer>`;
}
