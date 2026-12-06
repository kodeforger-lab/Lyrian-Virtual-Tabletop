// staff/modkit.js (v0.4.0): dialogs the moderation screens share. Restrict (how long, and why), warn (template, then edit), a short note.
import { html, dialog } from '../ui.js';
import { icon, named } from '../symbols.js';

const LENGTHS = [['7', '7 days'], ['30', '30 days'], ['custom', 'A number of days'], ['', 'Until lifted']];

/** Resolves { days: number|null, reason } or null when cancelled. */
export function restrictDialog(name, { reason = '' } = {}) {
  return new Promise((resolve) => {
    let len = '7', days = 14, why = reason, err = '', done = null;
    const body = () => html`<p>${name} will not be able to host or join public games. Private and friends-only tables are not affected. They are told, and they can appeal once.</p>
      <label class="f" for="rd-len">How long<select id="rd-len" data-change="len" data-testid="restrict-length">${LENGTHS.map(([k, l]) => html`<option value="${k}" ${len === k ? 'selected' : ''}>${l}</option>`)}</select></label>
      ${len === 'custom' ? html`<label class="f" for="rd-days">Days<input id="rd-days" type="number" min="1" max="365" value="${days}" data-input="days" data-testid="restrict-days" style="width:110px"></label>` : ''}
      <label class="f" for="rd-why">Reason (staff see it; required)<input id="rd-why" maxlength="300" value="${why}" data-input="why" data-testid="restrict-reason" placeholder="e.g. Hostile chat at the table"></label>
      ${err ? html`<div class="note bad" role="alert">${err}</div>` : ''}
      <div class="row"><button type="button" class="ib" data-act="close" ${named('Cancel')}>${icon('close')}</button><button type="button" class="ib danger" data-act="ok" data-testid="restrict-confirm" ${named(`Restrict ${name}`)}>${icon('locked')}</button></div>`;
    const d = dialog({
      title: `Restrict ${name} from public games`, testid: 'restrict-dialog', body: body(),
      events: {
        change: { len(el) { len = el.value; d.update(body()); } },
        input: { days(el) { days = Number(el.value) || 0; }, why(el) { why = el.value; } },
        click: { ok() {
          if (why.trim().length < 3) { err = 'Give a reason of at least a few words.'; d.update(body()); return; }
          if (len === 'custom' && !(days >= 1 && days <= 365)) { err = 'Choose between 1 and 365 days.'; d.update(body()); return; }
          done = { days: len === '' ? null : len === 'custom' ? days : Number(len), reason: why.trim() }; d.close(true);
        } },
      },
      onClose: () => resolve(done),
    });
  });
}

/** Resolves { text, template } or null. templates: [{name, text}] from the server. */
export function warnDialog(name, templates) {
  return new Promise((resolve) => {
    let tpl = '', text = '', err = '', done = null;
    const body = () => html`<p>${name} gets this in their notifications, signed by LyrianVTT staff. The person who reported them is never named.</p>
      <label class="f" for="wd-t">Start from<select id="wd-t" data-change="tpl" data-testid="warn-template"><option value="">Write my own</option>${templates.map((t) => html`<option ${tpl === t.name ? 'selected' : ''}>${t.name}</option>`)}</select></label>
      <label class="f" for="wd-x">Message<textarea id="wd-x" rows="4" maxlength="1000" data-input="text" data-testid="warn-text">${text}</textarea></label>
      ${err ? html`<div class="note bad" role="alert">${err}</div>` : ''}
      <div class="row"><button type="button" class="ib" data-act="close" ${named('Cancel')}>${icon('close')}</button><button type="button" class="ib gold" data-act="ok" data-testid="warn-send" ${named(`Send the warning to ${name}`)}>${icon('send')}</button></div>`;
    const d = dialog({
      title: `Warn ${name}`, testid: 'warn-dialog', body: body(),
      events: {
        change: { tpl(el) { tpl = el.value; const t = templates.find((x) => x.name === tpl); if (t) text = t.text; d.update(body()); } },
        input: { text(el) { text = el.value; } },
        click: { ok() { if (text.trim().length < 5) { err = 'Write the message first.'; d.update(body()); return; } done = { text: text.trim(), template: tpl }; d.close(true); } },
      },
      onClose: () => resolve(done),
    });
  });
}

/** A short required text (a note to a GM, a reply to an appeal). Resolves the text or null. */
export function textDialog({ title, label, yes, min = 3, testid = 'text-dialog', icon: ic = 'send' }) {
  return new Promise((resolve) => {
    let text = '', err = '', done = null;
    const body = () => html`<label class="f" for="td-x">${label}<textarea id="td-x" rows="3" maxlength="1000" data-input="text" data-testid="${testid}-text">${text}</textarea></label>${err ? html`<div class="note bad" role="alert">${err}</div>` : ''}
      <div class="row"><button type="button" class="ib" data-act="close" ${named('Cancel')}>${icon('close')}</button><button type="button" class="ib gold" data-act="ok" data-testid="${testid}-ok" ${named(yes)}>${icon(ic)}</button></div>`;
    const d = dialog({ title, testid, body: body(), events: { input: { text(el) { text = el.value; } }, click: { ok() { if (text.trim().length < min) { err = 'Write a little more first.'; d.update(body()); return; } done = text.trim(); d.close(true); } } }, onClose: () => resolve(done) });
  });
}

export const daysLeft = (iso) => (iso ? Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86400000)) : null);
export const restrictionText = (r) => (!r ? 'Not restricted' : r.until ? `Restricted until ${new Date(r.until).toLocaleDateString([], { dateStyle: 'medium' })}` : 'Restricted until lifted');
