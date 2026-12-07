import { html, visChip, seatsText, toast } from '../ui.js';
import { api } from '../api.js';
import { state, signedIn } from '../state.js';
import { slot, listing, pageTitle } from '../components.js';
import { gameClicks } from '../gameActions.js';
import { snd } from '../sound.js';
import { loadNext, nextCard } from '../next.js';

import { icon, named } from '../symbols.js';
import { studio } from '../homebrewstudio.js';
export default function home(ctx) {
  let games = [], invites = [], next = null;
  const hb = signedIn() ? studio(ctx, { compact: true }) : null;
  return {
    title: 'Home',
    async load() {
      const [g, i] = await Promise.all([api.games({ limit: 60 }), signedIn() ? api.invitations().catch(() => ({ invitations: [] })) : { invitations: [] }]);
      games = g.games || []; invites = i.invitations || [];
      next = await loadNext(games, invites).catch(() => null);
      if (hb) await hb.load().catch(() => {});
    },
    tiles() {
      // v0.5.23: signed in, the banner is the slot 'home-hero-in'. Until staff publish there, a picture they published in 'home-hero'
      // keeps showing to signed-in people as it always did; only when neither exists does the bundled strip show.
      const pv = !!ctx.route.query.preview, sl = (pv && state.get('previewSlots')) || (state.get('site') || {}).slots || {};   // in a preview a draft stands in as the slot's picture
      // In the Web editor's preview staff are always signed in, so there the main slot is drawn (and can be filled in place) unless the
      // signed-in slot has a picture or a draft of its own; that one is filled from the Pictures window.
      const inSet = !!(sl['home-hero-in'] && (sl['home-hero-in'].live || sl['home-hero-in'].draft));
      const heroSlot = () => (!signedIn() ? 'home-hero' : inSet ? 'home-hero-in' : pv || (sl['home-hero'] && sl['home-hero'].live) ? 'home-hero' : 'home-hero-in');
      const mine = games.filter((g) => g.me);
      const last = games.find((g) => g.last && g.me) || mine[0];
      const open = games.filter((g) => g.vis === 'public' && g.open && g.players < g.max && !g.me);
      const notes = state.get('notes') || [];
      const T = [];
      if (next) T.push({ id: 'home:next', req: true, span: 12, html: nextCard(next) });
      T.push({ id: 'home:hero', req: true, span: 12, html: html`<div class="${signedIn() ? 'hero-compact' : ''}">${slot(heroSlot(), signedIn() ? '16/2' : '16/5', html`<div class="eyebrow">A table for The Lyrian Chronicles</div><h1 data-testid="page-title" tabindex="-1">Gather your party. The table is set.</h1>${signedIn() ? '' : html`<p>Import your character from the official builder, join a game, and play with dice the server rolls for everyone.</p>`}`)}</div>` });
      if (signedIn()) {
        if (last) T.push({ id: 'home:continue', span: 12, html: html`<div class="card hi"><div class="row"><div class="grow"><div class="sub">Continue your last game</div><h2>${last.name}</h2><div class="sub">GM ${last.gm.displayName} · ${seatsText(last)}</div></div>${visChip(last.vis)}<button type="button" class="ib" data-act="enter" data-id="${last.id}" data-testid="continue-game" ${named("Enter game room")}>${icon("enter")}</button></div></div>` });
        T.push({ id: 'home:your-games', span: 4, html: html`<div class="card"><h2>Your games</h2>${mine.map((g) => html`<div class="row"><div class="grow"><b>${g.name}</b><div class="sub">GM ${g.gm.displayName}${g.me && g.me.role === 'gm' ? ' · you run this game' : ''}</div></div><button type="button" class="ib sm" data-act="enter" data-id="${g.id}" ${named("Open")}>${icon("enter")}</button></div>`)}${mine.length ? '' : html`<div class="sub">No games yet.</div>`}<div class="row"><a class="pill sm" href="#/games">Find or create a game</a></div></div>` });
        T.push({ id: 'home:invitations', span: 4, html: html`<div class="card"><h2>Invitations</h2>${invites.map((i) => html`<div class="row"><div class="grow"><b>${i.game.name}</b><div class="sub">from ${i.from.displayName}</div></div><button type="button" class="ib sm gold" data-act="accept" data-id="${i.id}" ${named("Accept")}>${icon("check")}</button><button type="button" class="ib sm" data-act="decline" data-id="${i.id}" ${named("Decline")}>${icon("close")}</button></div>`)}${invites.length ? '' : html`<div class="sub">No pending invitations.</div>`}</div>` });
        T.push({ id: 'home:notices', span: 4, html: html`<div class="card"><h2>Recent notices</h2>${notes.map((n) => html`<div><span class="chip">${n.kind}</span> <span class="sub">${n.text}</span></div>`)}${notes.length ? '' : html`<div class="sub">Nothing new.</div>`}</div>` });
      } else {
        T.push({ id: 'home:guest', span: 12, html: html`<div class="card hi"><div class="row"><div class="grow"><h2>You are browsing as a guest</h2><div class="sub">Read the rulebook, browse the compendium and look at open tables. Sign in to join a game, keep characters or ask to spectate.</div></div><button type="button" class="pill gold" data-act="menu" data-v="acct" data-testid="home-signin">Sign in</button></div></div>` });
      }
      if (hb) T.push(...hb.tiles());
      else T.push({ id: 'home:homebrew', span: 12, html: html`<div class="card" data-testid="home-homebrew-guest"><div class="row"><div class="grow"><h2>Homebrew</h2><div class="sub">Signed-in players and GMs can craft custom races, classes, breakthroughs, monsters, NPCs and equipment, keep them private or share them with friends, and submit them to staff for the official compendium.</div></div><button type="button" class="pill" data-act="menu" data-v="acct" data-testid="home-homebrew-signin">Sign in to start</button></div></div>` });
      T.push({ id: 'home:open-tables', span: 12, html: html`<div class="card"><div class="row"><h2 class="grow">Open public tables</h2><a class="pill sm" href="#/games">See all games</a></div>${open.slice(0, 3).map((g) => listing(g))}${open.length ? '' : html`<div class="sub">No public table is accepting players right now.</div>`}</div>` });
      [['a', 'Bring your character', 'Import the file from the official character builder. It becomes a live sheet with bars and roll buttons.'], ['b', 'Fair dice', 'Every roll is made on the server. Hidden GM rolls stay hidden until the GM reveals them.'], ['c', 'Your table, your rules', 'GMs choose who can find the game, how leveling works, and whether weight is tracked.']]
        .forEach(([k, h, d]) => T.push({ id: 'home:feature-' + k, span: 4, html: html`<div class="card">${slot('home-' + k, '16/9')}<h2>${h}</h2><div class="sub">${d}</div></div>` }));
      return T;
    },
    events: {
      ...(hb ? { change: hb.events.change, submit: hb.events.submit } : {}),
      click: {
        ...(hb ? hb.events.click : {}),
        ...gameClicks(() => ctx.reload()),
        toinv() { const t = document.querySelector('[data-tid="home:invitations"]'); if (t) { t.scrollIntoView({ block: 'center' }); const b = t.querySelector('button'); b && b.focus(); } },
        async accept(el) { try { await api.answerInvite(el.dataset.id, true); snd.confirm(); toast('Invitation accepted.'); ctx.reload(); } catch (e) { toast(e.message, 'error'); } },
        async decline(el) { try { await api.answerInvite(el.dataset.id, false); ctx.reload(); } catch (e) { toast(e.message, 'error'); } },
      },
    },
  };
}
