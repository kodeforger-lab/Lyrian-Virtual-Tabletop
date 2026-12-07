// staff/team.js: roster and audit log.
import { html, ago, empty, api, fld, adminOnly, when } from './common.js';
import { toast, confirmDialog } from '../ui.js';
import { isAdmin, user } from '../state.js';
import { snd } from '../sound.js';

import { icon, named } from '../symbols.js';
const LV = { moderator: 'Moderator', editor: 'Web Page Editor', admin: 'Admin' };
const run = async (S, fn, ok) => { try { await fn(); if (ok) { snd.confirm(); toast(ok); } await S.reload(); } catch (e) { snd.error(); toast(e.status === 409 && e.code === 'last_admin' ? 'There must always be at least one Admin.' : e.status === 404 ? 'No account has that display name. They need to sign up first.' : e.message, 'error'); } };

export function roster(S) {
  let d = null, made = null;
  return {
    async load() { d = await api.get('/api/staff/roster'); },
    view() {
      const adm = isAdmin();
      return html`${adm ? '' : adminOnly()}
        <div class="tablewrap"><table data-testid="roster-table"><tr><th>Name</th><th>Level</th><th>Since</th>${adm ? html`<th>Change</th>` : ''}</tr>${d.roster.map((r) => html`<tr data-key="${r.user.id}"><td>${r.user.displayName}${user() && user().id === r.user.id ? html` <span class="sub">(you)</span>` : ''}</td><td><span class="chip ${r.level === 'admin' ? 'au' : r.level === 'editor' ? 'v' : 't'}">${LV[r.level] || r.level}</span></td><td class="sub">${when(r.since)}</td>${adm ? html`<td>${user() && user().id === r.user.id ? html`<span class="sub">You cannot change your own level.</span>` : html`<div class="row"><label class="f" for="lv-${r.user.id}"><span class="sr">Level for ${r.user.displayName}</span><select id="lv-${r.user.id}" data-change="lvl" data-u="${r.user.id}">${Object.entries(LV).map(([k, l]) => html`<option value="${k}" ${r.level === k ? 'selected' : ''}>${l}</option>`)}</select></label><button type="button" class="ib sm danger" data-act="rmstaff" data-u="${r.user.id}" data-name="${r.user.displayName}" ${named("Remove")}>${icon("trash")}</button></div>`}</td>` : ''}</tr>`)}</table></div>
        ${adm ? html`<form class="card" data-form="resetcode" data-testid="form-resetcode"><h3>Password reset code</h3><div class="sub">For someone who forgot their password and has lost their recovery code. Check it really is them first. The code works once, for 24 hours; give it to them outside the site. You never see or choose their password. Every code made is in the audit log, and the account is told.</div>
          <div class="row">${fld('Account name', 'rc-n', html`<input id="rc-n" name="name" required maxlength="40" autocomplete="off" data-testid="resetcode-name">`)}<button type="submit" class="ib gold sm" data-testid="resetcode-make" ${named('Make a reset code')}>${icon('plus')}</button></div>
          <div role="status" aria-live="polite" data-testid="resetcode-out">${made ? (made.error ? html`<span style="color:var(--danger)">${made.error}</span>` : html`Reset code for <b>${made.name}</b>: <span class="recovery-code" data-testid="resetcode-code">${made.code}</span><div class="sub">Runs out ${new Date(made.expiresAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}. It is not shown again.</div>`) : ''}</div></form>` : ''}
        ${adm ? html`<form class="card" data-form="addstaff"><h3>Add someone to the team</h3><div class="row">${fld('Display name', 'as-n', html`<input id="as-n" name="name" required maxlength="40">`)}${fld('Level', 'as-l', html`<select id="as-l" name="level">${Object.entries(LV).map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select>`)}<button type="submit" class="ib gold sm" ${named("Add")}>${icon("plus")}</button></div><div class="sub">Moderators handle reports, support, accounts and the mod tools. Web Page Editors review entries, edit content and queue publishing and announcements. Admins can do both, make queued work live, edit the world map and manage the team. Changes are recorded in the audit log.</div></form>` : ''}`;
    },
    events: {
      click: { async rmstaff(el) { if (await confirmDialog({ title: `Remove ${el.dataset.name} from the team?`, text: 'They keep their player account and lose staff tools. This is recorded in the audit log.', yes: 'Remove from team', no: 'Cancel', danger: true })) run(S, () => api.del('/api/staff/roster/' + encodeURIComponent(el.dataset.u)), 'Removed. Recorded in the audit log.'); } },
      change: { lvl: (el) => run(S, () => api.patch('/api/staff/roster/' + encodeURIComponent(el.dataset.u), { level: el.value }), 'Saved. Recorded in the audit log.') },
      submit: {
        // v0.5.21: a one-time code that lets one person choose a new password. The Admin passes it on outside the site and never sees the password.
        async resetcode(f) { const name = String(new FormData(f).get('name') || '').trim(); if (!name) return; try { made = await api.makeResetCode(name); f.reset(); } catch (e) { made = { error: e.message }; } await S.reload(); },
        addstaff(f) { const d = new FormData(f); run(S, () => api.post('/api/staff/roster', { name: String(d.get('name')).trim(), level: d.get('level') }), 'Added. Recorded in the audit log.'); } },
    },
  };
}

export function audit(S) {
  let d = null, limit = 50;
  return {
    async load() { d = await api.get('/api/staff/audit', { limit }); },
    view() {
      return html`<div class="sub">${isAdmin() ? 'Everyone on the team.' : 'Your own entries.'} Newest first.</div><label class="f" for="al">Show<select id="al" data-change="alimit">${[25, 50, 100, 200].map((n) => html`<option ${limit === n ? 'selected' : ''}>${n}</option>`)}</select></label>
        <div class="tablewrap"><table data-testid="audit-table"><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th></tr>${d.entries.map((e) => html`<tr><td class="sub">${when(e.at)}</td><td>${e.who && e.who.name} <span class="sub">${e.level}</span></td><td>${e.action}</td><td class="sub">${typeof e.detail === 'string' ? e.detail : JSON.stringify(e.detail || '')}</td></tr>`)}</table></div>${d.entries.length ? '' : empty('Nothing recorded yet.')}`;
    },
    events: { change: { alimit(el) { limit = +el.value; S.reload(); } } },
  };
}
