// pages/homebrew.js: the full homebrew workspace. The editor itself is homebrewstudio.js, shared with the Home page.
import { html } from '../ui.js';
import { signedIn } from '../state.js';
import { pageTitle } from '../components.js';
import { studio } from '../homebrewstudio.js';

export default function homebrew(ctx) {
  const st = signedIn() ? studio(ctx, {}) : null;
  return {
    title: 'Homebrew',
    async load() { if (st) await st.load(); },
    tiles() {
      const head = { id: 'homebrew:title', req: true, span: 12, html: pageTitle('Homebrew', 'Your own races, classes, breakthroughs, monsters, NPCs, equipment and props', 'Everything you make is tagged Homebrew. Keep it private, share it with friends, or send it to staff for the official compendium.') };
      if (!st) return [head, { id: 'homebrew:guest', span: 12, html: html`<div class="card hi"><div class="row"><div class="grow"><h2>Sign in to make homebrew</h2><div class="sub">Signed-in players and GMs can craft custom races, classes, breakthroughs, monsters, NPCs and equipment, keep them private or share them with friends, and submit them to staff.</div></div><button type="button" class="pill gold" data-act="menu" data-v="acct" data-testid="homebrew-signin">Sign in</button></div></div>` }];
      return [head, ...st.tiles()];
    },
    events: st ? st.events : {},
  };
}
