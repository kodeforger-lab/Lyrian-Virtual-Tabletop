import { html, toast } from '../ui.js';
import { api } from '../api.js';
import { state, signedIn } from '../state.js';
import { afterAuth, openSimSignIn } from '../shell.js';
import { navigate } from '../router.js';
import { snd } from '../sound.js';

export default function signin(ctx) {
  const next = ctx.route.query.next && /^\/[a-z]/i.test(ctx.route.query.next) ? ctx.route.query.next : '/home';
  async function done() { await afterAuth('Signed in.'); navigate(next); }
  return {
    // v0.5.2: drawn as tiles, so staff can place what is on it. The form is the one part of the site that cannot be removed or
    // hidden: without it nobody, staff included, could sign in to put it back.
    title: 'Sign in',
    tiles() {
      const s = state.get('session') || {};
      if (signedIn() && !ctx.route.query.preview) return [{ id: 'signin:done', req: true, span: 12, label: 'Already signed in', html: html`<div class="card"><h1 data-testid="page-title" tabindex="-1">You are signed in</h1><div class="row"><a class="pill gold" href="#/home">Go home</a></div></div>` }];
      return [{ id: 'signin:form', req: true, keep: true, span: 6, label: 'Sign-in form', html: html`<div class="card hi"><div class="eyebrow">Account</div><h1 data-testid="page-title" tabindex="-1">Sign in</h1><div class="sub">You can browse as a guest. Sign in to join games, keep characters and ask to spectate. You stay signed in on this browser.</div>
        <button type="button" class="pill gold" data-act="prov" data-how="google" data-testid="signin-google-page">Continue with Google</button><button type="button" class="pill" data-act="prov" data-how="discord" data-testid="signin-discord-page">Continue with Discord</button>
        ${s.devAuth ? html`<form data-form="dev" style="display:flex;flex-direction:column;gap:8px;border-top:1px dashed var(--line);padding-top:10px" data-testid="form-devsignin-page"><div class="sub">Developer sign-in (local only)</div><label class="f">Name<input type="text" name="displayName" required minlength="2" maxlength="40" autocomplete="off"></label><button type="submit" class="pill sm" data-testid="submit-devsignin-page">Sign in as this name</button></form>` : ''}
        <div class="sub">Google and Discord sign-in are simulated on this local build.</div></div>` }];
    },
    events: {
      click: { prov(el) { openSimSignIn(el.dataset.how, async () => { await afterAuth('Signed in.'); navigate(next); }); } },
      submit: { async dev(f) { const fd = new FormData(f); try { await api.signInDev(String(fd.get('displayName') || '').trim()); await done(); } catch (e) { snd.error(); toast(e.message, 'error'); } } },
    },
  };
}
