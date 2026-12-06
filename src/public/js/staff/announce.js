// staff/announce.js (v0.4.0): Publish › Site announcement. A short line at the top of every page except the game table.
// Admins write it and make it live. Web Page Editors queue one; an Admin makes it live or sends it back.
import { html, api, when, toLocalInput, fromLocalInput } from './common.js';
import { toast, confirmDialog } from '../ui.js';
import { staffRole } from '../state.js';
import { soft } from '../components.js';
import { snd } from '../sound.js';
import { icon, named } from '../symbols.js';
import { textDialog } from './modkit.js';

const TONES = [['info', 'Information'], ['event', 'Event'], ['maint', 'Maintenance']];
const STATE = { showing: 'Showing now', scheduled: 'Scheduled', ended: 'Ended', off: 'Taken down' };
const run = async (S, fn, ok) => { try { await fn(); snd.confirm(); toast(ok); await S.reload(); } catch (e) { snd.error(); toast(e.message, 'error'); } };

export function announce(S) {
  let live = null, queued = null;
  const adm = () => staffRole() === 'admin';
  const preview = (b) => html`<div class="annbar ${b.tone}" role="note" style="border-radius:10px;border:1px solid var(--line-strong)">${b.text}${b.link ? html` <span class="sub">Link: ${b.link}</span>` : ''}</div>`;
  return {
    async load() {
      const [a, q] = await Promise.all([soft(api.get('/api/banner/admin')), soft(api.get('/api/staff/announcement'))]);
      live = a ? a.banner : null; queued = q ? q.queued : null;
    },
    view() {
      const src = (adm() ? live : queued) || live || { text: '', link: '', tone: 'info', start: null, end: null };
      return html`<div class="sub">Shows at the top of every page except the game table. ${adm() ? 'You make it live.' : 'You queue it; an Admin makes it live.'}</div>
        <section class="cx-detail" aria-label="Live announcement" data-testid="ann-live"><div class="row"><b class="grow">Live now</b>${live ? html`<span class="chip ${live.state === 'showing' ? 'g' : ''}">${STATE[live.state] || live.state}</span>` : ''}${adm() && live && live.on ? html`<button type="button" class="ib sm danger" data-act="down" ${named('Take it down')}>${icon('close')}</button>` : ''}</div>
          ${live && live.on ? html`${preview(live)}<div class="sub">${live.start ? `From ${when(live.start)}` : 'From now'}${live.end ? ` until ${when(live.end)}` : ', no end set'}</div>` : html`<div class="sub">No announcement is up.</div>`}</section>
        ${queued ? html`<section class="cx-detail" aria-label="Queued announcement" data-testid="ann-queued"><div class="row"><b class="grow">Queued by ${queued.by ? queued.by.name : 'a Web Page Editor'}</b><span class="sub">${when(queued.at)}</span></div>${preview(queued)}<div class="sub">${queued.start ? `From ${when(queued.start)}` : 'From when it goes live'}${queued.end ? ` until ${when(queued.end)}` : ''}</div>
          ${adm() ? html`<div class="row"><button type="button" class="ib gold" data-act="decide" data-d="live" data-testid="ann-golive" ${named('Make it live')}>${icon('publish')}</button><button type="button" class="ib danger" data-act="decide" data-d="return" ${named('Send it back with a note')}>${icon('reply')}</button></div>` : html`<div class="note">Waiting for an Admin. Queuing again replaces it.</div>`}</section>` : ''}
        <form class="cx-detail" data-form="save" data-testid="ann-form"><b>${adm() ? 'Write the announcement' : 'Queue an announcement'}</b>
          <label class="f" for="an-t">Text (160 characters)<input id="an-t" name="text" maxlength="160" required value="${src.text}"></label>
          <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr))"><label class="f" for="an-l">Link (optional)<input id="an-l" name="link" maxlength="300" placeholder="https://… or #/page" value="${src.link || ''}"></label>
          <label class="f" for="an-tone">Kind<select id="an-tone" name="tone">${TONES.map(([k, l]) => html`<option value="${k}" ${src.tone === k ? 'selected' : ''}>${l}</option>`)}</select></label>
          <label class="f" for="an-s">Starts (optional)<input id="an-s" type="datetime-local" name="start" value="${toLocalInput(src.start)}"></label>
          <label class="f" for="an-e">Ends (optional)<input id="an-e" type="datetime-local" name="end" value="${toLocalInput(src.end)}"></label></div>
          <div class="row"><button type="submit" class="ib gold" data-testid="ann-save" ${named(adm() ? 'Make it live' : 'Queue it for an Admin')}>${icon(adm() ? 'publish' : 'later')}</button></div></form>`;
    },
    events: {
      click: {
        async down() { if (await confirmDialog({ title: 'Take the announcement down?', text: 'It disappears from every page straight away.', yes: 'Take it down', no: 'Cancel', danger: true })) run(S, () => api.del('/api/banner'), 'Taken down.'); },
        async decide(el) {
          if (el.dataset.d === 'live') return run(S, () => api.post('/api/staff/announcement/decide', { decision: 'live' }), 'Live on every page except the game table.');
          const note = await textDialog({ title: 'Send it back', label: 'A note for the Web Page Editor', yes: 'Send it back', min: 0, testid: 'ann-note' });
          if (note !== null && note !== undefined) run(S, () => api.post('/api/staff/announcement/decide', { decision: 'return', ...(note ? { note } : {}) }), 'Sent back.');
        },
      },
      submit: {
        save(f) {
          const d = new FormData(f); const body = { text: String(d.get('text')).trim(), link: String(d.get('link') || '').trim(), tone: d.get('tone'), start: fromLocalInput(d.get('start')) || null, end: fromLocalInput(d.get('end')) || null };
          if (adm()) run(S, () => api.put('/api/banner', body), 'Live on every page except the game table.');
          else run(S, () => api.post('/api/staff/announcement/queue', body), 'Queued. The Admins are told.');
        },
      },
    },
  };
}
