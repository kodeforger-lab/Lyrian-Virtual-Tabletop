// pages/help.js: Help and support: a direct line to staff and your earlier requests. The questions and answers live on the FAQ page.
import { html, toast, ago } from '../ui.js';
import { api } from '../api.js';
import { signedIn } from '../state.js';
import { pageTitle } from '../components.js';
import { icon, named } from '../symbols.js';

export default function help(ctx) {
  let mine = [], sent = '';
  return {
    title: 'Help and support',
    async load() { mine = signedIn() ? ((await api.mySupport().catch(() => ({ tickets: [] }))).tickets || []) : []; },
    tiles: () => [
      { id: 'help:title', req: true, span: 12, html: pageTitle('Help and support', 'Help and support', 'A direct line to staff. For quick answers, start with the FAQ.') },
      { id: 'help:faq', span: 12, html: html`<div class="card hi" data-testid="help-faq"><div class="row"><div class="grow"><h2>Looking for a quick answer?</h2><div class="sub">The FAQ covers getting started, characters, the table, homebrew, friends, the world map and your data.</div></div><a class="pill gold" href="#/faq" data-testid="help-faq-link">Open the FAQ</a></div></div>` },
      { id: 'help:ask', span: 7, html: html`<div class="card" data-testid="help-ask"><h2>Ask staff</h2>
        <form class="f" data-form="support"><label class="f" for="sup-kind">What is it about<select id="sup-kind" name="kind">${['Question', 'Bug', 'Feedback', 'Account or storage'].map((k) => html`<option>${k}</option>`)}</select></label>
        <label class="f" for="sup-text">Your message<textarea id="sup-text" name="text" rows="5" maxlength="2000" required data-testid="help-text"></textarea></label>
        <div class="row"><button type="submit" class="ib gold" data-testid="help-send" ${named('Send to staff')}>${icon('send')}</button><span role="status" aria-live="polite" class="sub" data-testid="help-sent">${sent}</span></div></form>
        ${signedIn() ? '' : html`<div class="sub">You are not signed in, so staff cannot reply to you here. Sign in first if you want an answer.</div>`}</div>` },
      { id: 'help:mine', span: 5, html: html`<div class="card" data-testid="help-mine"><h2>Your requests</h2>${signedIn() ? (mine.length ? mine.map((t) => html`<div class="hbrow" data-key="${t.id}"><div class="row"><b class="grow">${t.kind}</b><span class="chip">${t.status}</span></div><div class="sub">${t.text}</div><div class="sub">${ago(t.at)}</div></div>`) : html`<div class="sub">You have not sent anything yet.</div>`) : html`<div class="sub">Sign in to see what you have sent.</div>`}</div>` },
    ],
    events: {
      submit: { async support(f) { const fd = new FormData(f); const text = String(fd.get('text') || '').trim(); if (!text) { toast('Write your message first.', 'error'); return; } try { const r = await api.support({ kind: String(fd.get('kind')), text }); sent = `Sent. Your reference is ${r.ticket.id}.`; f.reset(); await ctx.reload(); } catch (e) { sent = ''; toast(e.message, 'error'); ctx.update(); } } },
    },
  };
}
