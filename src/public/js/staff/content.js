// staff/content.js (v0.4.0): Publish › Content, for Admins and Web Page Editors.
// Roll-outs sit at the top: the official version (Admins check and roll in, with a second confirmation) and the clashes
// staff decide. Below: the records, each with the official wording beside the staff wording, and every staff edit, always listed.
import { html, ago, empty, api, stChip } from './common.js';
import { toast, confirmDialog } from '../ui.js';
import { staffRole } from '../state.js';
import { soft } from '../components.js';
import { snd } from '../sound.js';
import { icon, named } from '../symbols.js';

const KINDS = ['Ability', 'Scenery', 'Rule', 'Monster', 'Lore'];
const enc = encodeURIComponent;
const run = async (S, fn, ok) => { try { await fn(); if (ok) { snd.confirm(); toast(ok); } await S.reload(); } catch (e) { snd.error(); toast(e.message, 'error'); } };

/** Word-level difference, official -> staff: removed words struck through, added words marked. */
export function wordDiff(a, b) {
  const A = String(a || '').split(/\s+/).filter(Boolean), B = String(b || '').split(/\s+/).filter(Boolean);
  if (A.length * B.length > 250000) return html`${b}`;
  const n = A.length, m = B.length, L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { out.push(html`${A[i]} `); i++; j++; }
    else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { out.push(html`<ins>${B[j]}</ins> `); j++; }
    else { out.push(html`<del>${A[i]}</del> `); i++; }
  }
  return html`<span class="cx-diff">${out}</span>`;
}

export function content(S) {
  let off = null, ros = [], items = [], log = [], kind = '', open = null, draft = '', creating = false, poll = 0;
  const rollouts = () => {
    const adm = staffRole() === 'admin'; const c = off && off.check; const job = off && off.job && off.job.state === 'running' ? off.job : null;
    const waiting = ros.filter((r) => r.outcome === 'decision_needed');
    return html`<section class="cx-detail" aria-label="Official roll-outs" data-testid="rollouts">
      <div class="row" style="flex-wrap:wrap"><span style="color:var(--role-staff)">${icon('newversion')}</span><b class="grow">Official roll-outs · installed ${off && off.installed ? off.installed.version : 'none'}</b>
        ${adm ? html`<button type="button" class="ib sm" data-act="check" data-testid="official-check" ${named('Check for a new official version')}>${icon('refresh')}</button><button type="button" class="ib sm" data-act="runro" ${named('Compare staff edits with the official text now')}>${icon('play')}</button>` : ''}</div>
      ${job ? html`<div class="note" role="status">Rolling in ${job.version}: ${job.step || 'working'}${job.total ? ` (${job.done} of ${job.total})` : ''}…</div>` : ''}
      ${c ? html`<div class="sub">${c.ok ? (c.result === 'newer' ? `Version ${c.latest} is available. Nothing changes until you confirm.` : 'You have the newest official version.') : c.message} · checked ${ago(c.checkedAt)}</div>` : html`<div class="sub">${adm ? 'Checks are gentle: one request, only when you press check.' : 'Admins check for and roll in new official versions. You decide clashes below.'}</div>`}
      ${adm && c && c.ok && c.result === 'newer' && off.canRollIn ? html`<div class="row"><span class="grow">Roll in ${c.latest}? Staff edits whose text the new version changes are listed below for a decision.</span><button type="button" class="ib gold" data-act="rollin" data-v="${c.latest}" data-testid="official-rollin" ${named(`Roll in ${c.latest}`)}>${icon('check')}</button></div>` : ''}
      ${waiting.length ? html`<b>Needs a decision (${waiting.length})</b>${waiting.map((r) => html`<div class="card" data-key="${r.id}"><div class="row"><b class="grow">${r.record}</b><span class="chip b">Clash</span></div><div class="cx-mini"><div><div class="sub">Staff edit</div><div class="pre">${r.staffText}</div></div><div><div class="sub">New official text, changes marked</div><div class="pre">${wordDiff(r.staffText, r.officialText)}</div></div></div>
        <div class="row"><button type="button" class="ib sm" data-act="rodec" data-id="${r.id}" data-d="keep" ${named('Keep the staff edit')}>${icon('pin')}</button><button type="button" class="ib sm gold" data-act="rodec" data-id="${r.id}" data-d="clear" ${named('Use the official text')}>${icon('newversion')}</button></div></div>`)}` : html`<div class="sub">No clashes waiting.</div>`}
    </section>`;
  };
  const record = (c) => {
    const isOpen = open === c.id;
    return html`<div class="card" data-key="${c.id}"><div class="row"><span class="chip">${c.kind}</span><b class="grow">${c.name}</b>${stChip(c.status)}${c.official !== null && c.text !== c.official ? html`<span class="chip v">Staff edit</span>` : ''}
      <button type="button" class="ib sm ${isOpen ? 'on' : ''}" data-act="open" data-id="${c.id}" ${named(isOpen ? 'Close' : `Edit ${c.name}`)}>${icon('edit')}</button>
      ${c.status !== 'Published' && c.status !== 'Retired' ? html`<button type="button" class="ib sm gold" data-act="ctdo" data-id="${c.id}" data-d="publish" ${named('Publish')}>${icon('publish')}</button>` : ''}
      ${c.status === 'Retired' ? html`<button type="button" class="ib sm" data-act="ctdo" data-id="${c.id}" data-d="restore" ${named('Restore')}>${icon('reset')}</button>` : html`<button type="button" class="ib sm danger" data-act="retire" data-id="${c.id}" data-name="${c.name}" ${named('Retire')}>${icon('retire')}</button>`}</div>
      ${isOpen ? html`<form data-form="save" style="display:flex;flex-direction:column;gap:8px;margin-top:8px"><div class="cx-mini">
        <div><div class="sub">Official wording</div><div class="pre">${c.official !== null ? c.official : 'The official source has no wording for this record.'}</div></div>
        <div><div class="sub">Staff wording, compared with the official</div><div class="pre">${c.official !== null ? wordDiff(c.official, draft) : draft}</div></div></div>
        <label class="f" for="ct-x">Staff wording<textarea id="ct-x" rows="5" data-input="draft">${draft}</textarea></label>
        <div class="row"><button type="submit" class="ib sm gold" ${named('Save as a draft')}>${icon('save')}</button><span class="sub">Saved as a draft. Publish makes it live. Every save is listed in Staff edits.</span></div></form>` : ''}</div>`;
  };
  return {
    async load() {
      const [o, r, c, l] = await Promise.all([soft(api.get('/api/staff/official')), soft(api.get('/api/staff/rollouts')), api.get('/api/staff/content'), soft(api.get('/api/staff/content/log'))]);
      off = o; ros = r ? r.rollouts || [] : []; items = c.items || []; log = l ? l.entries || [] : [];
      clearTimeout(poll); if (off && off.job && off.job.state === 'running') poll = setTimeout(() => S.reload(), 1500);
    },
    unmount() { clearTimeout(poll); },
    view() {
      const shown = items.filter((c) => !kind || c.kind === kind);
      return html`${rollouts()}
        <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(260px,340px);gap:14px;align-items:start" class="cx-content">
          <div style="display:flex;flex-direction:column;gap:8px"><div class="row" style="flex-wrap:wrap"><h2 class="grow" style="margin:0">Records</h2><label class="f"><span class="sr">Kind</span><select data-change="kind"><option value="">Every kind</option>${KINDS.map((k) => html`<option ${kind === k ? 'selected' : ''}>${k}</option>`)}</select></label><button type="button" class="ib sm gold" data-act="new" ${named('New record')}>${icon('plus')}</button></div>
            ${creating ? html`<form class="card" data-form="create"><div class="row"><label class="f" for="cn-k">Kind<select id="cn-k" name="kind">${KINDS.map((k) => html`<option>${k}</option>`)}</select></label><label class="f grow" for="cn-n">Name<input id="cn-n" name="name" required maxlength="60"></label></div><label class="f" for="cn-t">Text<textarea id="cn-t" name="text" rows="3"></textarea></label><div class="row"><button type="submit" class="ib sm gold" ${named('Save as a draft')}>${icon('save')}</button><button type="button" class="ib sm" data-act="new" ${named('Cancel')}>${icon('close')}</button></div></form>` : ''}
            ${shown.map(record)}${shown.length ? '' : empty('No records.')}</div>
          <aside class="cx-detail" data-testid="content-log"><b>Staff edits · ${log.length}</b><div class="sub">Every edit to official content stays listed here, including retired records and roll-out decisions.</div><ul class="cx-tl">${log.map((e) => html`<li><span class="sub">${ago(e.at)} · ${e.by}</span><br><b>${e.record}</b> <span class="sub">(${e.kind})</span>: ${e.action}</li>`)}</ul>${log.length ? '' : html`<div class="sub">No edits yet.</div>`}</aside>
        </div>`;
    },
    events: {
      click: {
        open(el) { const c = items.find((x) => x.id === el.dataset.id); open = open === c.id ? null : c.id; draft = c.text; S.update(); },
        new() { creating = !creating; S.update(); },
        ctdo: (el) => run(S, () => api.post(`/api/staff/content/${enc(el.dataset.id)}/${el.dataset.d}`, {}), 'Saved. Listed in Staff edits.'),
        async retire(el) { if (await confirmDialog({ title: `Retire ${el.dataset.name}?`, text: 'It stops appearing in the compendium. Sheets that use it keep working. You can restore it.', yes: 'Retire', no: 'Cancel', danger: true })) run(S, () => api.post(`/api/staff/content/${enc(el.dataset.id)}/retire`, {}), 'Retired.'); },
        check: () => run(S, () => api.post('/api/staff/official/check', {}), null),
        async rollin(el) { if (await confirmDialog({ title: `Roll in official version ${el.dataset.v}?`, text: 'This is the second confirmation. The new official text replaces unedited records; staff edits it clashes with are listed for a decision. The previous version is kept.', yes: `Roll in ${el.dataset.v}`, no: 'Not yet' })) run(S, () => api.post('/api/staff/official/roll-in', { version: el.dataset.v, confirm: true }), 'Rolling in. This page updates as it goes.'); },
        async runro() { if (await confirmDialog({ title: 'Compare staff edits with the official text?', text: 'Edits that match the previous roll-out are replaced. Edits that differ are kept and listed here for a decision.', yes: 'Compare now', no: 'Not yet' })) run(S, () => api.post('/api/staff/rollouts/run', {}), 'Done. Anything that clashes is listed at the top.'); },
        rodec: (el) => run(S, () => api.post(`/api/staff/rollouts/${enc(el.dataset.id)}/decide`, { decision: el.dataset.d }), el.dataset.d === 'keep' ? 'Kept the staff edit.' : 'Now shows the official text.'),
      },
      change: { kind(el) { kind = el.value; S.update(); } },
      input: { draft(el) { draft = el.value; } },
      submit: {
        save() { const id = open; open = null; run(S, () => api.put(`/api/staff/content/${enc(id)}`, { text: draft }), 'Saved as a draft. Listed in Staff edits.'); },
        create(f) { const d = new FormData(f); creating = false; run(S, () => api.post('/api/staff/content', { kind: d.get('kind'), name: String(d.get('name')).trim(), text: String(d.get('text')) }), 'Saved as a draft.'); },
      },
    },
  };
}
