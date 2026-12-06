// dialogs.js: report and similar modal forms shared by several pages.
import { dialog, html, toast } from './ui.js';
import { api } from './api.js';
import { snd } from './sound.js';

import { icon, named } from './symbols.js';
export function openReport({ type = 'Bug', about = '' } = {}) {
  let cur = { type, about };
  const body = () => html`<form data-form="rep" style="display:flex;flex-direction:column;gap:10px" data-testid="form-report">
    <label class="f">What are you reporting?<select name="type" data-change="type">${['Bug', 'Player or GM', 'Illicit content'].map((t) => html`<option ${cur.type === t ? 'selected' : ''}>${t}</option>`)}</select></label>
    ${cur.type === 'Bug' ? html`<label class="f">What happened<textarea name="text" required maxlength="2000"></textarea></label><label class="f">What you expected<input type="text" name="expected" maxlength="300"></label><label class="f">Area<select name="area"><option>Site</option><option>Map</option><option>Character sheet</option><option>Combat</option><option>A rule, monster or ability is wrong</option></select></label><div class="sub">Sent with the report: this page, the site version, your browser and the time. Whispers, hidden rolls and journals are never attached.</div>`
    : cur.type === 'Player or GM' ? html`<label class="f">Who is this about<input type="text" name="about" required maxlength="80" value="${cur.about}" placeholder="Account name"></label><label class="f">What happened<textarea name="text" required maxlength="2000"></textarea></label><div class="sub">You can also block this account, which stops their messages, requests and invitations at once.</div>`
    : html`<label class="f">Where is it<input type="text" name="about" required maxlength="120" value="${cur.about}" placeholder="A game listing, banner or description"></label><label class="f">What is wrong with it<textarea name="text" required maxlength="2000"></textarea></label><div class="sub">Staff can remove a banner and restrict the account from public games.</div>`}
    <div class="row"><button type="submit" class="ib gold" data-testid="submit-report" ${named("Send report")}>${icon("send")}</button><button type="button" class="ib" data-act="close" ${named("Cancel")}>${icon("close")}</button></div></form>`;
  const d = dialog({
    title: 'Report a problem', testid: 'report-dialog', body: body(),
    events: {
      change: { type: (el) => { cur = { type: el.value, about: cur.about }; d.update(body()); } },
      submit: {
        async rep(f) {
          const fd = new FormData(f);
          const text = String(fd.get('text') || '').trim();
          if (!text) return;
          try {
            await api.report({ type: cur.type, about: String(fd.get('about') || cur.about || ''), text, expected: fd.get('expected') || undefined, area: fd.get('area') || undefined, page: location.hash });
            snd.confirm(); toast('Report sent to staff. Thank you.'); d.close();
          } catch (e) { snd.error(); toast(e.message, 'error'); }
        },
      },
    },
  });
  return d;
}
