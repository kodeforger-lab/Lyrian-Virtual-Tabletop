import { html, toast, debounce, empty } from '../ui.js';
import { api } from '../api.js';
import { signedIn } from '../state.js';
import { slot, listing, pageTitle } from '../components.js';
import { gameClicks } from '../gameActions.js';
import { navigate } from '../router.js';
import { snd } from '../sound.js';

import { icon, named } from '../symbols.js';
export default function games(ctx) {
  let list = [], q = ctx.route.query.q || '', vis = 'all', link = '', loadingList = false;
  const fetchList = debounce(async () => {
    loadingList = true;
    try { const r = await api.games({ q: q || undefined, vis: vis === 'all' ? undefined : vis, limit: 60 }); list = r.games || []; } catch (e) { toast(e.message, 'error'); }
    loadingList = false; ctx.update();
  }, 250);
  return {
    title: 'Games',
    async load() { const r = await api.games({ limit: 60 }); list = r.games || []; },
    tiles() {
      const shown = list.filter((g) => g.vis !== 'private' || g.me);
      const T = [
        { id: 'games:header', req: true, span: 12, html: html`${slot('games-head', '16/3')}` },
        { id: 'games:title', req: true, span: 12, html: pageTitle('Games', 'Find a table') },
        { id: 'games:search', span: 12, html: html`<div class="card"><div class="row"><label class="grow f"><span class="sr">Search games</span><input type="search" id="gfind" data-input="gfind" aria-label="Search games" placeholder="Search by game or GM" value="${q}" data-testid="games-search"></label>
          <div class="seg" role="group" aria-label="Show">${[['all', 'All'], ['public', 'Public'], ['friends', 'Friends only']].map(([k, l]) => html`<button type="button" data-act="gvis" data-v="${k}" aria-pressed="${vis === k}">${l}</button>`)}</div></div>
          <div role="status" class="sr">${shown.length} games shown</div>
          ${shown.map((g) => listing(g))}${shown.length ? '' : html`<div class="emptyst"><div class="sub">No games match that search.</div><div class="sub">Try fewer words, or show all games.</div><button type="button" class="ib sm" data-act="gclear" ${named("Clear search")}>${icon("close")}</button></div>`}
          <div class="note">Private games never appear here. They are joined with an invitation link from the GM.</div></div>` },
      ];
      if (signedIn()) {
        T.push({ id: 'games:join-link', span: 6, html: html`<div class="card"><h2>Join by invitation link</h2><label class="f" for="link">Paste the link or code your GM sent<input type="text" id="link" data-input="link" placeholder="lyrianvtt/invite/ABC123" value="${link}" data-testid="invite-input"></label><div class="row"><button type="button" class="ib gold sm" data-act="joinlink" data-testid="invite-join" ${named("Join")}>${icon("enter")}</button></div></div>` });
        T.push({ id: 'games:create', span: 6, html: html`<form class="card" data-form="newgame" data-testid="form-newgame"><h2>Create a game</h2><label class="f" for="ngn">Name<input type="text" id="ngn" name="name" required maxlength="60"></label><div class="sub">You set the banner, description, seats and visibility on the table setup page that opens next.</div><div class="row"><button type="submit" class="ib gold sm" data-testid="submit-newgame" ${named("Create and set up the table")}>${icon("plus")}</button></div></form>` });
      } else {
        T.push({ id: 'games:guest', span: 12, html: html`<div class="note">Sign in to join by invitation link or to create a game.</div>` });
      }
      return T;
    },
    events: {
      click: {
        ...gameClicks(() => ctx.reload()),
        gvis(el) { vis = el.dataset.v; fetchList(); ctx.update(); },
        gclear() { q = ''; vis = 'all'; document.querySelectorAll('#gfind').forEach((i) => { i.value = ''; delete i.dataset.dirty; }); fetchList(); ctx.update(); },
        async joinlink() {
          const code = link.trim().split('/').pop();
          if (!code) { toast('Paste the invitation link first.'); return; }
          try { const r = await api.joinByCode(code); snd.confirm(); navigate('/room/' + encodeURIComponent(r.game.id)); } catch (e) { snd.error(); toast(e.status === 404 ? 'That invitation link was not found or has been cancelled.' : e.message, 'error'); }
        },
      },
      input: { gfind(el) { q = el.value; fetchList(); }, link(el) { link = el.value; } },
      submit: {
        async newgame(f) {
          const name = String(new FormData(f).get('name') || '').trim();
          if (!name) return;
          try { const g = await api.createGame(name); snd.confirm(); navigate('/setup/' + encodeURIComponent(g.game.id)); } catch (e) { snd.error(); toast(e.message, 'error'); }
        },
      },
    },
  };
}
