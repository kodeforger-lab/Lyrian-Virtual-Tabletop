// pages/friends.js: friends, requests and blocks (v0.3.3). The server decides who may be asked, seen or blocked; this page only shows it.
import { html, toast, confirmDialog } from '../ui.js';
import { api } from '../api.js';
import { signedIn } from '../state.js';
import { pageTitle, presenceTag } from '../components.js';
import { icon, named } from '../symbols.js';

export default function friendsPage(ctx) {
  let d = { friends: [], incoming: [], outgoing: [], blocked: [], prefs: {} }, found = null, q = '', filter = '', note = '';
  const E = encodeURIComponent;
  const act = async (fn, ok) => { try { await fn(); note = ok; d = await api.get('/api/friends'); if (q.length >= 2) found = (await api.get('/api/users/search', { q })).users; } catch (e) { note = ''; toast(e.message, 'error'); } ctx.update(); };
  const none = (text) => html`<div class="sub">${text}</div>`;
  return {
    title: 'Friends',
    async load() { if (signedIn()) d = await api.get('/api/friends'); },
    tiles() {
      const head = { id: 'friends:title', req: true, span: 12, html: pageTitle('Friends', 'Friends, requests and blocked people') };
      if (!signedIn()) return [head, { id: 'friends:guest', span: 12, html: html`<div class="card hi"><div class="row"><div class="grow"><h2>Sign in to add friends</h2><div class="sub">Friends can be invited to your games and can see the homebrew you choose to share.</div></div><button type="button" class="pill gold" data-act="menu" data-v="acct">Sign in</button></div></div>` }];
      const shown = d.friends.filter((f) => !filter || f.displayName.toLowerCase().includes(filter.toLowerCase()));
      return [head,
        { id: 'friends:add', span: 6, html: html`<div class="card" data-testid="friends-add"><h2>Add a friend</h2>
          <form class="row" data-form="fsearch" role="search"><label class="f grow" for="fr-q">Search by display name<input id="fr-q" name="q" value="${q}" minlength="2" maxlength="40" autocomplete="off" data-testid="friends-q"></label><button type="submit" class="ib" data-testid="friends-search" ${named('Search')}>${icon('locate')}</button></form>
          <div role="status" aria-live="polite" data-testid="friends-note">${note}</div>
          ${found === null ? '' : found.length ? found.map((u) => html`<div class="row" data-key="s-${u.id}" data-testid="friends-found"><span class="grow"><b>${u.displayName}</b>${u.friend ? html` <span class="chip g">Friend</span>` : ''}${u.blocked ? html` <span class="chip b">Blocked</span>` : ''}${!u.friend && !u.blocked && u.requests === 'closed' ? html` <span class="chip">Not taking requests</span>` : ''}</span>
            ${!u.friend && !u.blocked && u.requests === 'open' && !d.outgoing.some((o) => o.to && o.to.id === u.id) ? html`<button type="button" class="ib sm gold" data-act="frequest" data-id="${u.id}" data-testid="friends-request" ${named(`Send a friend request to ${u.displayName}`)}>${icon('send')}</button>` : ''}
            ${d.outgoing.some((o) => o.to && o.to.id === u.id) ? html`<span class="chip au">Request sent</span>` : ''}
            ${u.blocked ? '' : html`<button type="button" class="ib sm danger" data-act="fblock" data-id="${u.id}" data-n="${u.displayName}" ${named(`Block ${u.displayName}`)}>${icon('locked')}</button>`}</div>`) : none('Nobody by that name.')}</div>` },
        { id: 'friends:requests', span: 6, html: html`<div class="card" data-testid="friends-requests"><h2>Requests</h2><h3>Sent to you</h3>
          ${d.incoming.map((r) => html`<div class="row" data-key="i-${r.id}"><span class="grow"><b>${r.from ? r.from.displayName : 'Someone'}</b></span><button type="button" class="ib sm gold" data-act="faccept" data-id="${r.id}" data-testid="friends-accept" ${named(`Accept ${r.from ? r.from.displayName : 'this request'}`)}>${icon('check')}</button><button type="button" class="ib sm" data-act="fdecline" data-id="${r.id}" data-testid="friends-decline" ${named(`Decline ${r.from ? r.from.displayName : 'this request'}`)}>${icon('close')}</button></div>`)}${d.incoming.length ? '' : none('No requests waiting.')}
          <h3>Sent by you</h3>${d.outgoing.map((r) => html`<div class="row" data-key="o-${r.id}"><span class="grow"><b>${r.to ? r.to.displayName : 'Someone'}</b> <span class="chip au">Waiting</span></span><button type="button" class="ib sm" data-act="fcancel" data-id="${r.id}" data-testid="friends-cancel" ${named(`Cancel the request to ${r.to ? r.to.displayName : 'this person'}`)}>${icon('undo')}</button></div>`)}${d.outgoing.length ? '' : none('Nothing waiting on anyone.')}</div>` },
        { id: 'friends:list', span: 8, html: html`<div class="card" data-testid="friends-list"><div class="row"><h2 class="grow">Your friends (${d.friends.length})</h2><label class="f" for="fr-filter">Filter<input id="fr-filter" value="${filter}" data-input="ffilter" maxlength="40" autocomplete="off"></label></div>
          ${shown.map((f) => html`<div class="row" data-key="f-${f.id}" data-testid="friends-row"><span class="grow"><b>${f.displayName}</b> ${presenceTag(f.presence)}${f.sharedHomebrew ? html` <a class="chip hb" href="#/homebrew" ${named(`${f.sharedHomebrew} homebrew entries shared with you by ${f.displayName}`)}>${f.sharedHomebrew} homebrew shared</a>` : ''}</span>
            <button type="button" class="ib sm" data-act="fremove" data-id="${f.id}" data-n="${f.displayName}" data-testid="friends-remove" ${named(`Remove ${f.displayName} from your friends`)}>${icon('minus')}</button><button type="button" class="ib sm danger" data-act="fblock" data-id="${f.id}" data-n="${f.displayName}" data-testid="friends-block" ${named(`Block ${f.displayName}`)}>${icon('locked')}</button></div>`)}${d.friends.length ? (shown.length ? '' : none('No friend matches that filter.')) : none('No friends yet. Search for someone above.')}</div>` },
        { id: 'friends:blocked', span: 4, html: html`<div class="card" data-testid="friends-blocked"><h2>Blocked</h2>${d.blocked.map((b) => html`<div class="row" data-key="b-${b.user ? b.user.id : ''}"><span class="grow"><b>${b.user ? b.user.displayName : 'A removed account'}</b></span>${b.user ? html`<button type="button" class="ib sm" data-act="funblock" data-id="${b.user.id}" data-testid="friends-unblock" ${named(`Unblock ${b.user.displayName}`)}>${icon('unlock')}</button>` : ''}</div>`)}${d.blocked.length ? '' : none('You have not blocked anyone.')}<div class="sub">A blocked person cannot find you, send you requests or see homebrew you share. <a href="#/account">Social and privacy settings</a></div></div>` },
      ];
    },
    events: {
      click: {
        frequest: (el) => act(() => api.post('/api/friends/requests', { userId: el.dataset.id }), 'Request sent.'),
        faccept: (el) => act(() => api.post(`/api/friends/requests/${E(el.dataset.id)}/accept`), 'You are now friends.'),
        fdecline: (el) => act(() => api.post(`/api/friends/requests/${E(el.dataset.id)}/decline`), 'Request declined.'),
        fcancel: (el) => act(() => api.post(`/api/friends/requests/${E(el.dataset.id)}/cancel`), 'Request cancelled.'),
        async fremove(el) { if (await confirmDialog({ title: 'Remove this friend?', text: `${el.dataset.n} will no longer see homebrew you share with friends. They are not told.`, yes: 'Remove', danger: true })) act(() => api.del(`/api/friends/${E(el.dataset.id)}`), 'Friend removed.'); },
        async fblock(el) { if (await confirmDialog({ title: 'Block this person?', text: `${el.dataset.n} will not be able to find you, send you requests or see anything you share. Any friendship ends. They are not told.`, yes: 'Block', danger: true })) act(() => api.post(`/api/blocks/${E(el.dataset.id)}`), 'Blocked.'); },
        funblock: (el) => act(() => api.del(`/api/blocks/${E(el.dataset.id)}`), 'Unblocked.'),
      },
      input: { ffilter(el) { filter = el.value; ctx.update(); const f = document.getElementById('fr-filter'); if (f) { f.focus(); f.setSelectionRange(filter.length, filter.length); } } },
      submit: { async fsearch(f) { q = String(new FormData(f).get('q') || '').trim(); note = ''; if (q.length < 2) { found = null; note = 'Type at least 2 letters.'; ctx.update(); return; } try { found = (await api.get('/api/users/search', { q })).users; } catch (e) { found = []; toast(e.message, 'error'); } ctx.update(); } },
    },
  };
}
