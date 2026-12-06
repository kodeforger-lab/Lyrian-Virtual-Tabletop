// staff/moderate.js (v0.4.0): Overview, Reports, Support, Alerts and Accounts for Admins and Moderators.
// Reports: a queue beside the open report, the chat its reporter attached, the account's record, warnings, timed restrictions,
// staff notes and handing a case to the Admins. Accounts: every active account and its moderation record.
import { html, ago, empty, api, stChip } from './common.js';
import { toast, confirmDialog } from '../ui.js';
import { staffRole } from '../state.js';
import { soft, unavailable } from '../components.js';
import { snd } from '../sound.js';
import { icon, named } from '../symbols.js';
import { restrictDialog, warnDialog, textDialog, restrictionText } from './modkit.js';

const STAT = ['Received', 'In progress', 'Resolved'];
const TYPES = ['Chat', 'Player or GM', 'Illicit content', 'Bug'];
const OUTCOMES = ['Action taken', 'Warning sent', 'No rule broken', 'Duplicate', 'Needs more information'];
const STAT_ICON = { Received: 'letter', 'In progress': 'play', Resolved: 'check' };
const run = async (S, fn, ok) => { try { const r = await fn(); if (ok) { snd.confirm(); toast(ok); } await S.reload(); return r; } catch (e) { snd.error(); toast(e.message, 'error'); return null; } };
const role = () => staffRole();
const day = (t) => (t ? new Date(t).toLocaleDateString([], { dateStyle: 'medium' }) : '');
const enc = encodeURIComponent;

// ---------------------------------------------------------------- overview
export function overview(S) {
  let d = null;
  return {
    async load() { d = await api.get('/api/staff/dashboard'); },
    view() {
      const a = d.attention, r = role(), mod = r !== 'editor', ed = r !== 'moderator', adm = r === 'admin';
      const cards = [
        mod && ['reports', 'Reports waiting', a.reports], mod && ['support', 'Support requests', a.support], mod && ['alerts', 'Block alerts', a.alerts],
        mod && ['modtools?tool=appeals', 'Appeals', a.appeals], mod && ['modtools?tool=filter', 'Held for a look', a.held],
        adm && ['reports?escalated=1', 'Handed to Admins', a.escalated],
        ed && ['submissions', 'Entries to review', a.submissions], ed && ['content', 'Roll-out decisions', a.rollouts],
        ed && ['announce', 'Announcement queued', a.announcement], mod && ['accounts?restricted=1', 'Restricted accounts', a.restricted],
      ].filter(Boolean);
      const waiting = cards.filter(([k]) => !/accounts/.test(k)).reduce((n, [, , c]) => n + (c || 0), 0);
      return html`${waiting ? html`<div class="note" data-testid="queue-banner">${waiting} need a decision. Pick a card to open it.</div>` : html`<div class="sub">Nothing is waiting.</div>`}
        <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">${cards.map(([k, l, c]) => html`<a class="card stat" href="#/staff/${k}" data-testid="attn-${k.split('?')[0]}"><div class="sub">${l}</div><b class="big">${c || 0}</b></a>`)}</div>
        ${adm ? html`<h3 aria-level="2">Page health</h3><div class="row">${(d.pageHealth || []).map((p) => html`<a class="chip ${p.draft ? 't' : ''}" href="#/staff/editor?page=${p.key}">${p.title || p.key}${p.draft ? ' (draft)' : ''}</a>`)}</div><h3>Media health</h3><div class="sub">${d.mediaHealth ? `${d.mediaHealth.total - d.mediaHealth.empty} of ${d.mediaHealth.total} media slots have a picture. The rest show placeholders.` : ''}</div>` : ''}`;
    },
    events: {},
  };
}

// ---------------------------------------------------------------- reports
export function reports(S) {
  const q0 = S.query();
  let list = [], st = '', ty = '', mine = false, esc = q0.escalated === '1', sel = null, R = null, templates = [], note = '';
  const loadDetail = async () => { if (!sel) { R = null; return; } try { const x = await api.get('/api/staff/reports/' + enc(sel)); R = x.report; templates = x.templates || []; } catch { R = null; } };
  const patch = (body, ok) => run(S, () => api.patch('/api/staff/reports/' + enc(R.id), body), ok);
  const rec = () => R && R.record;
  const queueItem = (r) => html`<button type="button" class="cx-qitem" data-act="pick" data-id="${r.id}" data-testid="report-${r.id}" ${sel === r.id ? html`aria-current="true"` : ''}>
    <span class="row"><b class="grow">${r.id}</b><span class="chip">${r.type}</span>${stChip(r.status)}</span>
    <span class="sub">${r.text.length > 70 ? r.text.slice(0, 68) + '…' : r.text}</span>
    <span class="row sub" style="font-size:.75rem"><span class="grow">${ago(r.at)}${r.target ? ' · about ' + r.target.displayName : ''}</span>${r.type === 'Illicit content' && r.status !== 'Resolved' ? html`<b style="color:var(--danger)">High priority</b>` : ''}${r.escalated ? html`<b style="color:var(--role-staff)">With the Admins</b>` : ''}</span></button>`;
  const detail = () => {
    if (!R) return html`<div class="cx-detail"><div class="sub">Pick a report on the left.</div></div>`;
    const r = rec(), adm = role() === 'admin';
    return html`<article class="cx-detail" data-testid="report-detail">
      <div class="row" style="flex-wrap:wrap"><h2 style="margin:0" class="grow">${R.id}</h2><span class="chip">${R.type}</span>${stChip(R.status)}${R.escalated ? html`<span class="chip v">With the Admins</span>` : ''}</div>
      <div class="cx-mini" style="font-size:.875rem"><div><div class="sub">Reported by</div>${R.by || 'a guest'} · ${ago(R.at)}</div><div><div class="sub">About</div>${R.target ? R.target.displayName : R.about}</div><div><div class="sub">Where</div>${R.game ? html`${R.game.name}, GM ${R.game.gm && R.game.gm.displayName}${R.game.bannerRemoved ? ' · banner removed' : ''}` : 'Not at a table'}</div></div>
      <div class="pre">${R.text}</div>
      ${R.chat && R.chat.length ? html`<details open data-testid="report-chat"><summary><b>Chat attached by the reporter · ${R.chat.length} lines</b></summary><div class="cx-chat">${R.chat.map((l) => html`<div class="ln ${l.flag ? 'flag' : ''}"><span class="sub">${new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><b>${l.who}</b><span>${l.kind === 'roll' ? html`<i>${l.text}</i>` : l.text}</span>${l.flag ? html`<span class="chip b">Reported</span>` : html`<span></span>`}</div>`)}</div><div class="sub" style="margin-top:6px">Only the lines the reporter could see when they reported, frozen at that moment. Staff cannot open the rest of the table's chat, and other people's whispers are never included.</div></details>` : ''}
      ${r ? html`<div class="row card" style="flex-wrap:wrap"><b>${r.user.displayName}</b><span class="sub">${r.reports} report${r.reports === 1 ? '' : 's'} · ${r.warnings} warning${r.warnings === 1 ? '' : 's'}</span><span class="chip ${r.restricted ? 'b' : 'g'}">${r.restricted ? restrictionText({ until: r.until }) : 'Not restricted'}</span>${r.watched ? html`<span class="chip v">Watched</span>` : ''}<span class="grow"></span><a class="ib sm" href="#/staff/accounts?open=${r.user.id}" ${named(`Open ${r.user.displayName}'s record`)}>${icon('character')}</a></div>
        ${R.related.length ? html`<div class="row" style="flex-wrap:wrap;font-size:.875rem">Also about ${r.user.displayName}: ${R.related.map((x) => html`<button type="button" class="pill sm" data-act="pick" data-id="${x.id}">${x.id} · ${x.status}</button>`)}</div>` : ''}` : ''}
      <div class="row" style="flex-wrap:wrap" role="group" aria-label="Report actions">
        ${R.owner ? html`<span class="sub">Picked up by ${R.owner.displayName}</span>` : html`<button type="button" class="ib sm gold" data-act="claim" ${named('Pick up')}>${icon('claim')}</button>`}
        ${STAT.filter((s) => s !== R.status).map((s) => html`<button type="button" class="ib sm" data-act="rset" data-s="${s}" data-testid="rset-${s.replace(' ', '-').toLowerCase()}" ${named(`Mark ${s.toLowerCase()}`)}>${icon(STAT_ICON[s])}</button>`)}
        ${!adm ? html`<button type="button" class="ib sm ${R.escalated ? 'on' : ''}" data-act="esc" data-testid="escalate" ${named(R.escalated ? 'Take it back from the Admins' : 'Hand this case to an Admin')}>${icon('fwd')}</button>` : (R.escalated ? html`<button type="button" class="ib sm" data-act="esc" ${named('Mark as handled by an Admin')}>${icon('check')}</button>` : '')}
        ${r && !r.staff ? html`<button type="button" class="ib sm" data-act="warn" data-testid="warn" ${named(`Send ${r.user.displayName} a warning`)}>${icon('letter')}</button>
          <button type="button" class="ib sm ${r.restricted ? '' : 'danger'}" data-act="restrict" data-testid="restrict" ${named(r.restricted ? `Lift the restriction on ${r.user.displayName}` : `Restrict ${r.user.displayName} from public games`)}>${icon(r.restricted ? 'unlock' : 'locked')}</button>` : ''}
        ${R.game ? html`<button type="button" class="ib sm danger" data-act="banner" data-rm="${R.game.bannerRemoved ? '' : '1'}" ${named(R.game.bannerRemoved ? 'Restore the table banner' : 'Remove the table banner')}>${icon(R.game.bannerRemoved ? 'reset' : 'scenes')}</button>` : ''}
        <span class="grow"></span>
        <label class="f" for="r-out" style="flex-direction:row;align-items:center;gap:6px">Outcome<select id="r-out" data-change="outcome" data-testid="outcome"><option value="">Not decided</option>${OUTCOMES.map((o) => html`<option ${R.outcome === o ? 'selected' : ''}>${o}</option>`)}</select></label>
      </div>
      ${r && r.restricted && r.reason ? html`<div class="sub">Restriction reason: ${r.reason}</div>` : ''}
      <form class="row" data-form="note"><label class="f grow" for="r-note"><span class="sr">Staff note</span><input id="r-note" maxlength="1000" placeholder="Staff note (only staff see it)" data-input="note" value="${note}"></label><button type="submit" class="ib sm" ${named('Add the note')}>${icon('plus')}</button></form>
      <div><b>What happened</b><ul class="cx-tl" data-testid="report-log"><li><span class="sub">${ago(R.at)} · ${R.by || 'a guest'}</span><br>Sent the report.</li>${R.log.map((x) => html`<li><span class="sub">${ago(x.at)} · ${x.by}</span><br>${x.text}</li>`)}</ul></div>
    </article>`;
  };
  return {
    async load() {
      list = (await api.get('/api/staff/reports', { status: st || undefined, type: ty || undefined, mine: mine ? 1 : undefined, escalated: esc ? 1 : undefined })).reports || [];
      if (!sel || !list.some((x) => x.id === sel)) sel = sel && R && R.id === sel ? sel : (list[0] && list[0].id) || null;
      await loadDetail();
    },
    view() {
      return html`<div class="row" style="flex-wrap:wrap"><div class="seg" role="group" aria-label="Status">${[['', 'All'], ...STAT.map((s) => [s, s])].map(([k, l]) => html`<button type="button" data-act="rstat" data-v="${k}" aria-pressed="${st === k}">${l}</button>`)}</div>
        <label class="f" for="rty"><span class="sr">Type</span><select id="rty" data-change="rtype"><option value="">Every type</option>${TYPES.map((t) => html`<option ${ty === t ? 'selected' : ''}>${t}</option>`)}</select></label>
        <label class="row" style="gap:6px"><input type="checkbox" data-change="mine" ${mine ? 'checked' : ''}>Only mine</label>
        ${role() === 'admin' ? html`<label class="row" style="gap:6px"><input type="checkbox" data-change="esc" ${esc ? 'checked' : ''} data-testid="only-escalated">Handed to Admins</label>` : ''}</div>
        <div class="cx-split"><div style="display:flex;flex-direction:column;gap:6px" role="list" aria-label="Report queue"><div class="sub">Open first, illicit content first, then the oldest.</div>${list.map(queueItem)}${list.length ? '' : empty('Nothing matches.')}</div>${detail()}</div>
        <div class="note">Staff see a private game's listing only: its name, GM and player count. Chat appears only when the reporter attached it.</div>`;
    },
    events: {
      click: {
        rstat(el) { st = el.dataset.v; S.reload(); },
        async pick(el) { sel = el.dataset.id; await loadDetail(); S.update(); },
        claim: () => patch({ claim: true }, 'Picked up.'),
        rset: (el) => patch({ status: el.dataset.s }, `Marked ${el.dataset.s.toLowerCase()}. The reporter is told.`),
        esc: () => patch({ escalate: !R.escalated }, R.escalated ? 'Done. Back in the normal queue.' : 'Handed to the Admins. They are told.'),
        async warn() { const r = rec(); const w = await warnDialog(r.user.displayName, templates); if (w) run(S, () => api.post(`/api/staff/users/${enc(r.user.id)}/warn`, { ...w, reportId: R.id }), 'Warning sent. Recorded on their record.'); },
        async restrict() {
          const r = rec();
          if (r.restricted) { if (await confirmDialog({ title: `Lift the restriction on ${r.user.displayName}?`, text: 'They can host and join public games again. They are put on the watchlist for 30 days.', yes: 'Lift the restriction', no: 'Keep it' })) run(S, () => api.post(`/api/staff/users/${enc(r.user.id)}/restrict`, { restricted: false }), 'Restriction lifted.'); return; }
          const x = await restrictDialog(r.user.displayName); if (x) run(S, () => api.post(`/api/staff/users/${enc(r.user.id)}/restrict`, { restricted: true, days: x.days, reason: x.reason, reportId: R.id }), 'Restricted. They are told and can appeal.');
        },
        async banner(el) { const rm = !!el.dataset.rm; if (!rm || await confirmDialog({ title: 'Remove this banner?', text: 'The table shows a generic banner until the GM picks another. This is recorded in the audit log.', yes: 'Remove banner', no: 'Cancel', danger: true })) run(S, () => api.post('/api/staff/games/' + enc(R.game.id) + '/banner', { removed: rm }), rm ? 'Banner removed.' : 'Banner restored.'); },
      },
      change: { rtype(el) { ty = el.value; S.reload(); }, mine(el) { mine = el.checked; S.reload(); }, esc(el) { esc = el.checked; S.reload(); }, outcome: (el) => patch({ outcome: el.value }, 'Outcome saved.') },
      input: { note(el) { note = el.value; } },
      submit: { note() { if (!note.trim()) return; const t = note.trim(); note = ''; patch({ note: t }, 'Note added.'); } },
    },
  };
}

// ---------------------------------------------------------------- support
export function support(S) {
  let list = [], st = '';
  return {
    async load() { list = (await api.get('/api/staff/support', { status: st || undefined })).tickets || []; },
    view() {
      return html`<div class="seg" role="group" aria-label="Status">${[['', 'All'], ...STAT.map((s) => [s, s])].map(([k, l]) => html`<button type="button" data-act="sstat" data-v="${k}" aria-pressed="${st === k}">${l}</button>`)}</div>
        ${list.map((t) => html`<article class="card" data-key="${t.id}" data-testid="ticket-${t.id}"><div class="row"><b>${t.id}</b><span class="chip">${t.kind}</span>${stChip(t.status)}<span class="grow"></span><span class="sub">${ago(t.at)} · ${t.by || 'a guest'}${t.owner ? ' · ' + t.owner.displayName : ''}</span></div><div class="pre">${t.text}</div>
          <div class="row">${t.owner ? '' : html`<button type="button" class="ib sm gold" data-act="tclaim" data-id="${t.id}" ${named('Pick up')}>${icon('claim')}</button>`}${STAT.filter((s) => s !== t.status).map((s) => html`<button type="button" class="ib sm" data-act="tset" data-id="${t.id}" data-s="${s}" ${named(`Mark ${s.toLowerCase()}`)}>${icon(STAT_ICON[s])}</button>`)}</div></article>`)}${list.length ? '' : empty('The queue is empty.')}`;
    },
    events: { click: { sstat(el) { st = el.dataset.v; S.reload(); }, tclaim: (el) => run(S, () => api.patch('/api/staff/support/' + el.dataset.id, { claim: true }), 'Picked up.'), tset: (el) => run(S, () => api.patch('/api/staff/support/' + el.dataset.id, { status: el.dataset.s }), 'Saved. They are told.') } },
  };
}

// ---------------------------------------------------------------- block alerts
export function alerts(S) {
  let d = null;
  return {
    async load() { d = await api.get('/api/staff/alerts'); },
    view() {
      const adm = role() === 'admin';
      return html`<div class="sub">An account appears here when enough different people block it within 30 days. Blockers are never named.</div>
        ${adm ? html`<form class="row" data-form="thr"><label class="f" for="thr">Alert at this many blocks<input id="thr" name="threshold" type="number" min="1" max="999" value="${d.threshold}" style="width:96px"></label><button type="submit" class="ib sm gold" ${named('Save the threshold')}>${icon('save')}</button></form>` : html`<div class="sub">Alert at ${d.threshold} blocks. Admins set this.</div>`}
        ${d.items.map((a) => html`<div class="row card" data-key="${a.user.id}"><b class="grow">${a.user.displayName}</b><span class="chip b">${a.blocks} blocks</span>${a.restricted ? html`<span class="chip">Restricted</span>` : ''}<a class="ib sm" href="#/staff/accounts?open=${a.user.id}" ${named('Open the record')}>${icon('journal')}</a><button type="button" class="ib sm ${a.restricted ? '' : 'danger'}" data-act="arestrict" data-uid="${a.user.id}" data-name="${a.user.displayName}" data-on="${a.restricted ? '' : '1'}" data-blocks="${a.blocks}" ${named(a.restricted ? 'Lift the restriction' : 'Restrict from public games')}>${icon(a.restricted ? 'unlock' : 'locked')}</button></div>`)}${d.items.length ? '' : empty('The queue is empty.')}`;
    },
    events: {
      click: { async arestrict(el) {
        const on = !!el.dataset.on;
        if (!on) { if (await confirmDialog({ title: `Lift the restriction on ${el.dataset.name}?`, text: 'They can host and join public games again.', yes: 'Lift it', no: 'Keep it' })) run(S, () => api.post('/api/staff/users/' + enc(el.dataset.uid) + '/restrict', { restricted: false }), 'Restriction lifted.'); return; }
        const x = await restrictDialog(el.dataset.name, { reason: `Block alert (${el.dataset.blocks} blocks)` });
        if (x) run(S, () => api.post('/api/staff/users/' + enc(el.dataset.uid) + '/restrict', { restricted: true, ...x }), 'Restricted. They are told and can appeal.');
      } },
      submit: { thr(f) { run(S, () => api.put('/api/staff/alerts/threshold', { threshold: +new FormData(f).get('threshold') }), 'Saved. Recorded in the audit log.'); } },
    },
  };
}

// ---------------------------------------------------------------- accounts
export function accounts(S) {
  const q0 = S.query();
  let list = null, total = 0, q = '', onlyR = q0.restricted === '1', open = q0.open || null, rec = null, timeline = [], templates = [], note = '', t = 0;
  const loadRec = async () => { if (!open) { rec = null; return; } try { const x = await api.get('/api/staff/accounts/' + enc(open)); rec = x.account; timeline = x.timeline; templates = x.templates || []; } catch { rec = null; open = null; } };
  const record = () => {
    if (!rec) return '';
    const r = rec;
    return html`<aside class="cx-detail" data-testid="account-record" style="position:sticky;top:calc(var(--topbar-h) + 16px)">
      <div class="row"><h2 style="margin:0" class="grow">${r.user.displayName}</h2><button type="button" class="ib sm" data-act="closerec" ${named('Close the record')}>${icon('close')}</button></div>
      <div class="sub">Joined ${day(r.joined)}${r.lastActive ? ' · last active ' + ago(r.lastActive) : ''} · ${r.tables} table${r.tables === 1 ? '' : 's'}</div>
      <div class="row" style="flex-wrap:wrap"><span class="chip ${r.restricted ? 'b' : 'g'}">${r.restricted ? restrictionText({ until: r.until }) : 'Not restricted'}</span><span class="chip">${r.reports} reports</span><span class="chip">${r.warnings} warnings</span>${r.watched ? html`<span class="chip v">Watched</span>` : ''}</div>
      ${r.restricted ? html`<div class="sub">Reason: ${r.reason}${r.restrictedBy ? ` · by ${r.restrictedBy.displayName}` : ''}</div>` : ''}
      ${r.staff ? html`<div class="sub">Staff accounts cannot be warned or restricted.</div>` : html`<div class="row"><button type="button" class="ib sm" data-act="rwarn" ${named('Send a warning')}>${icon('letter')}</button><button type="button" class="ib sm ${r.restricted ? '' : 'danger'}" data-act="rrestrict" data-testid="record-restrict" ${named(r.restricted ? 'Lift the restriction' : 'Restrict from public games')}>${icon(r.restricted ? 'unlock' : 'locked')}</button></div>`}
      <form class="row" data-form="anote"><label class="f grow" for="a-note"><span class="sr">Staff note</span><input id="a-note" maxlength="1000" placeholder="Staff note" data-input="anote" value="${note}"></label><button type="submit" class="ib sm" ${named('Add the note')}>${icon('plus')}</button></form>
      <b>Record</b><ul class="cx-tl" data-testid="account-timeline">${timeline.map((x) => html`<li><span class="sub">${ago(x.at)} · ${x.by}</span><br>${x.text}</li>`)}${timeline.length ? '' : html`<li class="sub">Nothing on record.</li>`}</ul>
    </aside>`;
  };
  return {
    async load() {
      const r = await soft(api.get('/api/staff/accounts', { q: q || undefined, restricted: onlyR ? 1 : undefined }));
      list = r ? r.accounts || [] : null; total = r ? r.restrictedTotal : 0;
      await loadRec();
    },
    view() {
      return html`<div class="row" style="flex-wrap:wrap;align-items:flex-end"><label class="f grow" for="aq" style="max-width:360px">Search every active account<input type="search" id="aq" data-input="aq" value="${q}" placeholder="Display name" data-testid="account-search"></label>
        <label class="row" style="gap:6px"><input type="checkbox" data-change="onlyr" ${onlyR ? 'checked' : ''} data-testid="only-restricted">Only restricted</label><span class="sub">${total} restricted</span></div>
        ${list === null ? unavailable('Accounts') : html`<div style="display:grid;grid-template-columns:${rec ? 'minmax(0,1fr) minmax(260px,340px)' : '1fr'};gap:14px;align-items:start">
          <div class="tablewrap"><table data-testid="accounts-table"><tr><th>Account</th><th>Joined</th><th>Last active</th><th>Tables</th><th>Reports</th><th>Restriction (from moderation)</th></tr>${list.map((a) => html`<tr data-key="${a.user.id}"><td><button type="button" class="linkbtn" data-act="openrec" data-id="${a.user.id}">${a.user.displayName}</button>${a.staff ? html` <span class="chip v">${a.staff}</span>` : ''}</td><td class="sub">${day(a.joined)}</td><td class="sub">${a.lastActive ? ago(a.lastActive) : 'never'}</td><td>${a.tables}</td><td>${a.reports}${a.warnings ? html` <span class="sub">· ${a.warnings} warned</span>` : ''}</td><td ${a.restriction ? html`style="color:var(--danger)"` : ''}>${a.restriction ? html`${restrictionText(a.restriction)} · ${a.restriction.reason}${a.restriction.by ? ` · by ${a.restriction.by.displayName}` : ''}` : html`<span class="sub">None</span>`}</td></tr>`)}</table></div>
          ${record()}</div>${list.length ? '' : empty('No accounts match.')}`}`;
    },
    events: {
      click: {
        async openrec(el) { open = el.dataset.id; note = ''; await loadRec(); S.update(); },
        closerec() { open = null; rec = null; S.update(); },
        async rwarn() { const w = await warnDialog(rec.user.displayName, templates); if (w) run(S, () => api.post(`/api/staff/users/${enc(rec.user.id)}/warn`, w), 'Warning sent.'); },
        async rrestrict() {
          if (rec.restricted) { if (await confirmDialog({ title: `Lift the restriction on ${rec.user.displayName}?`, text: 'They can host and join public games again.', yes: 'Lift it', no: 'Keep it' })) run(S, () => api.post(`/api/staff/users/${enc(rec.user.id)}/restrict`, { restricted: false }), 'Restriction lifted.'); return; }
          const x = await restrictDialog(rec.user.displayName); if (x) run(S, () => api.post(`/api/staff/users/${enc(rec.user.id)}/restrict`, { restricted: true, ...x }), 'Restricted. They are told and can appeal.');
        },
      },
      change: { onlyr(el) { onlyR = el.checked; S.reload(); } },
      input: { aq(el) { q = el.value; clearTimeout(t); t = setTimeout(() => S.reload(), 250); }, anote(el) { note = el.value; } },
      submit: { anote() { if (!note.trim()) return; const x = note.trim(); note = ''; run(S, () => api.post(`/api/staff/accounts/${enc(rec.user.id)}/notes`, { text: x }), 'Note added.'); } },
    },
  };
}
void textDialog;
