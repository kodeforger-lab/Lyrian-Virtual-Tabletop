// staff/history.js (v0.4.0): Publish › History. Every published version of each page; expand one to see what it changed.
// Admins can load an earlier version back into the draft (the Web editor then shows it for review).
import { html, empty, api, when } from './common.js';
import { toast } from '../ui.js';
import { staffRole } from '../state.js';
import { soft } from '../components.js';
import { snd } from '../sound.js';
import { icon, named } from '../symbols.js';
import { wordDiff } from './content.js';

const enc = encodeURIComponent;
const CH = { added: ['Added', 'g'], removed: ['Removed', 'b'], edited: ['Edited', 'v'] };

export function history(S) {
  let pages = [], key = '', versions = [], sched = [], open = new Map();
  const changesView = (v) => {
    const c = open.get(v.version);
    if (c === 'loading') return html`<div class="sub">Loading…</div>`;
    if (!c) return '';
    if (!c.changes.length) return html`<div class="sub">No visible changes from ${c.previous ? 'version ' + c.previous : 'the start'}.</div>`;
    return html`<div class="sub">Compared with ${c.previous ? 'version ' + c.previous : 'an empty page'}.</div><ul class="cx-tl" data-testid="hist-changes-${v.version}">${c.changes.map((x) => html`<li><span class="chip ${CH[x.change][1]}">${CH[x.change][0]}</span> <b>${x.what}: ${x.name}</b>${x.fields && x.before ? html`${x.fields.map((f) => html`<div class="sub" style="margin-top:4px">${f}</div><div class="pre">${typeof x.before[f] === 'string' || typeof x.after[f] === 'string' ? wordDiff(x.before[f] || '', x.after[f] || '') : ''}</div>`)}` : x.fields ? html` <span class="sub">(${x.fields.join(', ')})</span>` : ''}</li>`)}</ul>`;
  };
  return {
    async load() {
      if (!pages.length) { const p = await soft(api.get('/api/pages')); pages = p ? p.pages || [] : []; if (!key && pages[0]) key = pages[0].key; }
      const [h, s] = await Promise.all([key ? api.get(`/api/pages/${enc(key)}/history`) : { versions: [] }, soft(api.get('/api/publish-schedule'))]);
      versions = h.versions || []; sched = s ? s.items || [] : [];
    },
    view() {
      const adm = staffRole() === 'admin';
      return html`<div class="row" style="flex-wrap:wrap"><label class="f" for="h-page">Page<select id="h-page" data-change="page">${pages.map((p) => html`<option value="${p.key}" ${p.key === key ? 'selected' : ''}>${p.title}</option>`)}</select></label><span class="sub grow">Expand a version to see what it changed.${adm ? ' Load an earlier version back into the draft to review it in the Web editor.' : ''}</span></div>
        ${sched.length ? html`<div class="card"><b>Scheduled publishes</b>${sched.map((x) => html`<div class="row"><span class="grow">${x.key} · ${when(x.at)} · ${x.by || ''}</span>${adm ? html`<button type="button" class="ib sm danger" data-act="unsched" data-id="${x.id}" ${named('Cancel this scheduled publish')}>${icon('close')}</button>` : ''}</div>`)}</div>` : ''}
        ${versions.map((v) => html`<details class="card" data-key="${v.version}" data-testid="hist-${v.version}" ${open.has(v.version) ? 'open' : ''}><summary data-act="expand" data-v="${v.version}" class="row" style="cursor:pointer"><b>Version ${v.version}</b><span class="sub grow">${when(v.at)} · ${v.by ? `${v.by.name}${v.by.level ? ` (${v.by.level})` : ''}` : 'Scheduled publish'}</span>${adm ? html`<button type="button" class="ib sm" data-act="restore" data-v="${v.version}" ${named('Load this version into the draft')}>${icon('reset')}</button>` : ''}</summary>${changesView(v)}</details>`)}
        ${versions.length ? '' : empty('Nothing has been published for this page yet.')}`;
    },
    events: {
      change: { page(el) { key = el.value; open = new Map(); S.reload(); } },
      click: {
        async expand(el, e) {
          e.preventDefault(); const ver = Number(el.dataset.v);
          if (open.has(ver)) { open.delete(ver); S.update(); return; }
          open.set(ver, 'loading'); S.update();
          try { open.set(ver, await api.get(`/api/pages/${enc(key)}/history/${ver}/changes`)); } catch (err) { open.delete(ver); toast(err.message, 'error'); }
          S.update();
        },
        async restore(el, e) {
          e.preventDefault(); e.stopPropagation();
          try { await api.post(`/api/pages/${enc(key)}/history/${el.dataset.v}/restore`, {}); snd.confirm(); toast('Loaded into the draft. Review it in the Web editor.'); S.go('editor?page=' + key); } catch (err) { snd.error(); toast(err.message, 'error'); }
        },
        async unsched(el) { try { await api.del('/api/publish-schedule/' + enc(el.dataset.id)); toast('Schedule cancelled.'); await S.reload(); } catch (err) { toast(err.message, 'error'); } },
      },
    },
  };
}
