// staff/review.js (v0.4.0): Publish › Entry review, for Admins and Web Page Editors.
// The queue puts Trusted GMs first, then the oldest. Staff can correct any field before deciding, see likely duplicates,
// and must tick the checks before accepting. Asking for changes or declining needs a note to the author.
import { html, ago, empty, api } from './common.js';
import { toast } from '../ui.js';
import { snd } from '../sound.js';
import { icon, named } from '../symbols.js';
import { entryCard } from '../homebrewstudio.js';

const DANGER = ['F', 'F (B)', 'F+', 'E', 'D', 'D+', 'C', 'EX'];
const ST = { pending: ['Waiting', 'v'], changes: ['Changes asked', 'au'], accepted: ['Accepted', 'g'], declined: ['Declined', ''] };
const CHECKS = ['Every field reads correctly and is spelled right', 'Not a duplicate of an existing entry', 'The art is the author’s own or permitted', 'Balanced against similar official entries'];
const enc = encodeURIComponent;

export function review(S) {
  let list = [], st = 'pending', kind = '', sel = null, similar = null, checks = {}, note = '';
  const cur = () => list.find((x) => x.id === sel) || null;
  const loadSimilar = async () => { similar = null; if (!sel) return; try { similar = (await api.get(`/api/staff/submissions/${enc(sel)}/similar`)).matches; } catch { similar = []; } };
  const fieldsOf = (s) => [
    ['name', 'Name', 'text', s.name, 'As players will see it.'],
    ['region', 'Region (habitat)', 'text', s.region, 'Where it lives, taken from its description. Sorts the compendium.'],
    ['type', 'Type', 'text', s.type, 'For example Undead or Beast.'],
    ['danger', 'Danger', 'select', s.danger, 'The official danger ranks.'],
    ['summary', 'One-line summary', 'text', s.summary, 'Shown on the compendium tile.'],
  ];
  const detail = () => {
    const s = cur();
    if (!s) return html`<div class="cx-detail"><div class="sub">Pick an entry on the left.</div></div>`;
    const open = s.status === 'pending'; const ck = checks[s.id] || {}; const all = CHECKS.every((_, i) => ck[i]); const changed = new Set(s.staffChanged || []);
    return html`<article class="cx-detail" data-testid="review-detail">
      <div class="row" style="flex-wrap:wrap"><h2 style="margin:0" class="grow">${s.name}</h2><span class="chip">${s.kind}</span><span class="chip ${ST[s.status] ? ST[s.status][1] : ''}">${ST[s.status] ? ST[s.status][0] : s.status}</span>${s.trusted ? html`<span class="chip au">Trusted GM</span>` : ''}</div>
      <div class="row" style="flex-wrap:wrap"><span class="grow sub">From ${s.by ? s.by.displayName : 'someone'} · ${ago(s.at)}</span>${s.by ? html`<label class="row" style="gap:6px"><input type="checkbox" data-change="trust" data-uid="${s.by.id}" ${s.trusted ? 'checked' : ''} data-testid="trust-toggle">Trusted GM: their entries go to the top</label>` : ''}</div>
      ${similar && similar.length ? html`<div class="card" style="border-color:var(--danger)" data-testid="dup-warning"><b>Possible duplicate</b>${similar.map((m) => html`<div style="margin-top:6px"><div class="row"><span class="chip b">${m.score}% alike</span><b>${m.name}</b><span class="sub">${m.source}</span></div><div class="cx-mini" style="font-size:.8125rem;margin-top:4px">${m.compare.map((c) => html`<div class="cx-box" style="padding:6px 8px"><span class="sub">${c.field}</span><span>This entry: ${c.mine || '—'}</span><span ${c.mine && c.mine === c.theirs ? html`style="color:var(--danger)"` : ''}>${m.name}: ${c.theirs || '—'}</span></div>`)}</div></div>`)}</div>` : similar ? html`<div class="sub">No similar entries in the compendium.</div>` : ''}
      ${s.item ? html`<div data-testid="sub-item">${entryCard(s.item)}</div>` : ''}
      ${open ? html`<form data-form="fields" data-testid="review-fields" style="display:flex;flex-direction:column;gap:8px"><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">${fieldsOf(s).map(([k, l, type, val, hint]) => html`<label class="f" for="rv-${k}">${l}${changed.has(k) ? html` <span class="chip v">Staff changed</span>` : ''}${type === 'select' ? html`<select id="rv-${k}" name="${k}"><option value="">—</option>${DANGER.map((x) => html`<option ${val === x ? 'selected' : ''}>${x}</option>`)}</select>` : html`<input id="rv-${k}" name="${k}" value="${val || ''}" maxlength="${k === 'summary' ? 200 : 60}">`}<span class="sub">${hint}</span></label>`)}</div>
        <label class="f" for="rv-text">Text${changed.has('text') ? html` <span class="chip v">Staff changed</span>` : ''}<textarea id="rv-text" name="text" rows="4">${s.text || ''}</textarea></label>
        <div><button type="submit" class="ib sm" ${named('Save my corrections')}>${icon('save')}</button> <span class="sub">The author sees which fields staff changed.</span></div></form>` : html`<div class="pre">${s.text}</div>`}
      ${open ? html`<div class="cx-box"><b>Before accepting</b>${CHECKS.map((c, i) => html`<label class="row" style="gap:6px"><input type="checkbox" data-change="check" data-i="${i}" ${ck[i] ? 'checked' : ''} data-testid="check-${i}">${c}</label>`)}</div>
        <label class="f" for="rv-note">Note to ${s.by ? s.by.displayName : 'the author'} (sent with your decision; needed to ask for changes or decline)<input id="rv-note" maxlength="300" data-input="note" value="${note}" data-testid="sub-note"></label>
        <div class="row"><button type="button" class="ib gold" data-act="dec" data-d="accept" ${all ? '' : 'disabled'} data-testid="accept" ${named(all ? 'Accept into the official compendium' : 'Tick every check to accept')}>${icon('check')}</button><button type="button" class="ib" data-act="dec" data-d="changes" data-testid="ask-changes" ${named('Ask for changes')}>${icon('reply')}</button><button type="button" class="ib danger" data-act="dec" data-d="decline" ${named('Decline')}>${icon('close')}</button><span class="sub">Accepted entries join the official compendium marked as staff-added. Homebrew stays separate in every picker.</span></div>`
    : html`${s.note ? html`<div class="note">Note sent: ${s.note}</div>` : ''}`}
    </article>`;
  };
  return {
    async load() {
      list = (await api.get('/api/submissions', { all: 1, status: st || undefined, kind: kind || undefined })).submissions || [];
      if (!sel || !list.some((x) => x.id === sel)) sel = list[0] ? list[0].id : null;
      await loadSimilar();
    },
    view() {
      return html`<div class="row" style="flex-wrap:wrap"><div class="seg" role="group" aria-label="Status">${[['pending', 'Waiting'], ['changes', 'Changes asked'], ['accepted', 'Accepted'], ['', 'All']].map(([k, l]) => html`<button type="button" data-act="st" data-v="${k}" aria-pressed="${st === k}">${l}</button>`)}</div>
        <label class="f" for="rv-kind"><span class="sr">Kind</span><select id="rv-kind" data-change="kind"><option value="">Every kind</option>${['Monster', 'NPC', 'Race', 'Class', 'Breakthrough', 'Equipment', 'Lore piece', 'Map', 'Mirane or Lyrian art'].map((k) => html`<option ${kind === k ? 'selected' : ''}>${k}</option>`)}</select></label></div>
        <div class="cx-split"><div style="display:flex;flex-direction:column;gap:6px" role="list" aria-label="Review queue"><div class="sub">Trusted GMs first, then the oldest.</div>${list.map((s) => html`<button type="button" class="cx-qitem" data-act="pick" data-id="${s.id}" data-testid="sub-${s.id}" ${s.id === sel ? html`aria-current="true"` : ''}><span class="row"><b class="grow">${s.name}</b>${s.trusted ? html`<span class="chip au">Trusted GM</span>` : ''}</span><span class="sub">${s.kind} · ${s.by ? s.by.displayName : ''} · ${ago(s.at)}</span></button>`)}${list.length ? '' : empty('Nothing here.')}</div>${detail()}</div>`;
    },
    events: {
      click: {
        st(el) { st = el.dataset.v; sel = null; S.reload(); },
        async pick(el) { sel = el.dataset.id; note = ''; await loadSimilar(); S.update(); },
        async dec(el) {
          const s = cur(); const d = el.dataset.d;
          if (d !== 'accept' && note.trim().length < 3) { toast(`Write a note so ${s.by ? s.by.displayName : 'the author'} knows why.`, 'error'); return; }
          try { await api.post(`/api/staff/submissions/${enc(s.id)}/decision`, { decision: d, ...(note.trim() ? { note: note.trim() } : {}) }); snd.confirm(); toast({ accept: 'Accepted into the compendium. The author is told.', changes: 'Changes asked. The author is told.', decline: 'Declined. The author is told.' }[d]); note = ''; await S.reload(); } catch (e) { snd.error(); toast(e.message, 'error'); }
        },
      },
      change: {
        kind(el) { kind = el.value; sel = null; S.reload(); },
        check(el) { const s = cur(); checks[s.id] = { ...(checks[s.id] || {}), [el.dataset.i]: el.checked }; S.update(); },
        async trust(el) { try { await api.put(`/api/staff/trusted-gms/${enc(el.dataset.uid)}`, { trusted: el.checked }); toast(el.checked ? 'Marked as a Trusted GM.' : 'No longer a Trusted GM.'); await S.reload(); } catch (e) { toast(e.message, 'error'); } },
      },
      input: { note(el) { note = el.value; } },
      submit: {
        async fields(f) {
          const s = cur(); const fd = new FormData(f); const body = {};
          for (const k of ['name', 'region', 'type', 'danger', 'summary', 'text']) { const val = String(fd.get(k) ?? ''); if (val !== String(s[k] ?? '') && (val || k === 'summary' || k === 'type')) body[k] = val; }
          if (!Object.keys(body).length) { toast('Nothing changed.'); return; }
          try { await api.patch(`/api/staff/submissions/${enc(s.id)}`, body); snd.confirm(); toast('Saved your corrections.'); await S.reload(); } catch (e) { snd.error(); toast(e.message, 'error'); }
        },
      },
    },
  };
}
