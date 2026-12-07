import { html, toast } from '../ui.js';
import { api } from '../api.js';
import { state, signedIn } from '../state.js';
import { afterAuth } from '../shell.js';
import { navigate } from '../router.js';
import { snd } from '../sound.js';
import { showRecoveryCode } from '../recovery.js';

// v0.5.20: real sign-in. A name and a password, or Google or Discord where the site's owner has set them up. The developer sign-in is
// drawn only in a test start; a normal start never reports devAuth.
export default function signin(ctx) {
  const next = ctx.route.query.next && /^\/[a-z]/i.test(ctx.route.query.next) ? ctx.route.query.next : '/home';
  async function done(msg = 'Signed in.') { await afterAuth(msg); navigate(next); }
  let mode = ctx.route.query.new ? 'new' : ctx.route.query.forgot ? 'reset' : 'in', busy = false;
  const refocus = (id) => { const el = document.getElementById(id); if (el) el.focus(); };
  // A message is written straight into the form, never by redrawing it: a redraw would empty what the person has typed.
  const say = (text, id) => { const n = document.querySelector('[data-testid="signin-note"]'); if (n) n.textContent = text; if (text) snd.error(); if (id) refocus(id); };
  const lock = (on) => { busy = on; const b = document.querySelector('[data-testid="signin-submit"]'); if (b) b.disabled = on; };
  return {
    // v0.5.2: drawn as tiles, so staff can place what is on it. The form is the one part of the site that cannot be removed or
    // hidden: without it nobody, staff included, could sign in to put it back.
    title: 'Sign in',
    tiles() {
      const s = state.get('session') || {}; const out = s.signIn || {};
      if (signedIn() && !ctx.route.query.preview) return [{ id: 'signin:done', req: true, span: 12, label: 'Already signed in', html: html`<div class="card"><h1 data-testid="page-title" tabindex="-1">You are signed in</h1><div class="row"><a class="pill gold" href="#/home">Go home</a></div></div>` }];
      const isNew = mode === 'new', isReset = mode === 'reset', fresh = isNew || isReset;
      return [{ id: 'signin:form', req: true, keep: true, span: 6, label: 'Sign-in form', html: html`<div class="card hi"><div class="eyebrow">Account</div><h1 data-testid="page-title" tabindex="-1">${isNew ? 'Create an account' : isReset ? 'Choose a new password' : 'Sign in'}</h1><div class="sub">You can browse as a guest. Sign in to join games, keep characters and ask to spectate. You stay signed in on this browser.</div>
        <div class="seg" role="group" aria-label="Sign in or create an account"><button type="button" data-act="mode" data-v="in" aria-pressed="${mode === 'in' ? 'true' : 'false'}" data-testid="signin-mode-in">I have an account</button><button type="button" data-act="mode" data-v="new" aria-pressed="${isNew ? 'true' : 'false'}" data-testid="signin-mode-new">I am new</button><button type="button" data-act="mode" data-v="reset" aria-pressed="${isReset ? 'true' : 'false'}" data-testid="signin-mode-reset">I forgot my password</button></div>
        ${isReset ? html`<div class="sub" data-testid="signin-reset-help">Enter your name and a code: the recovery code you were shown when you made the account, or a reset code a site Admin made for you. No code? Ask an Admin for one.</div>` : ''}
        ${ctx.route.query.problem === 'provider' ? html`<div class="note" role="alert" data-testid="signin-problem">That sign-in did not finish. Try it again, or use a name and password.</div>` : ''}
        <form data-form="pw" class="f" data-testid="form-signin" novalidate>
          <label class="f" for="si-name">${isNew ? 'The name others will see (2 to 40 letters)' : 'Name'}<input id="si-name" type="text" name="displayName" required minlength="2" maxlength="40" autocomplete="username" autocapitalize="off" spellcheck="false" data-testid="signin-name"></label>
          ${isReset ? html`<label class="f" for="si-code">Recovery code or reset code<input id="si-code" type="text" name="code" required maxlength="60" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" data-testid="signin-code"></label>` : ''}
          <label class="f" for="si-pw">${isReset ? 'New password' : 'Password'}${fresh ? ' (at least 10 characters; a few words work well)' : ''}<input id="si-pw" type="password" name="password" required ${fresh ? 'minlength="10"' : ''} maxlength="128" autocomplete="${fresh ? 'new-password' : 'current-password'}" data-testid="signin-password"></label>
          ${fresh ? html`<label class="f" for="si-pw2">${isReset ? 'New password again' : 'Password again'}<input id="si-pw2" type="password" name="again" required maxlength="128" autocomplete="new-password" data-testid="signin-password2"></label>` : ''}
          ${isNew ? html`<div class="sub">You will be shown a recovery code next. It is your way back in if you forget the password.</div>` : ''}
          <div role="alert" aria-live="assertive" class="sub" style="color:var(--danger)" data-testid="signin-note"></div>
          <div class="row"><button type="submit" class="pill gold" data-testid="signin-submit">${isNew ? 'Create my account' : isReset ? 'Set my new password' : 'Sign in'}</button></div></form>
        ${out.google || out.discord ? html`<div class="row" style="border-top:1px solid var(--line);padding-top:10px">${out.google ? html`<a class="pill" href="/api/auth/oauth/google/start" data-testid="signin-google-page">Continue with Google</a>` : ''}${out.discord ? html`<a class="pill" href="/api/auth/oauth/discord/start" data-testid="signin-discord-page">Continue with Discord</a>` : ''}</div>`
          : html`<div class="sub" data-testid="signin-no-providers">Sign-in with Google and Discord is not set up on this site yet.</div>`}
        ${s.devAuth ? html`<form data-form="dev" style="display:flex;flex-direction:column;gap:8px;border-top:1px dashed var(--line);padding-top:10px" data-testid="form-devsignin-page"><div class="sub">Developer sign-in. This is a test start, not a real site.</div><label class="f">Name<input type="text" name="displayName" required minlength="2" maxlength="40" autocomplete="off"></label><button type="submit" class="pill sm" data-testid="submit-devsignin-page">Sign in as this name</button></form>` : ''}</div>` }];
    },
    events: {
      click: { mode(el) { const typed = (document.getElementById('si-name') || {}).value || ''; mode = el.dataset.v; ctx.update(); say(''); const n = document.getElementById('si-name'); if (n) { n.value = typed; n.focus(); } } },
      submit: {
        async pw(f) {
          if (busy) return;
          const fd = new FormData(f); const name = String(fd.get('displayName') || '').trim(), pw = String(fd.get('password') || '');
          if (name.length < 2) return say('Enter your name.', 'si-name');
          if (!pw) return say('Enter your password.', 'si-pw');
          const code = String(fd.get('code') || '').trim();
          if (mode === 'reset' && !code) return say('Enter your recovery code or reset code.', 'si-code');
          if (mode !== 'in') {
            if (pw.length < 10) return say('Use at least 10 characters for the password.', 'si-pw');
            if (pw !== String(fd.get('again') || '')) return say('The two passwords are not the same.', 'si-pw2');
          }
          lock(true); say('');
          try {
            const r = mode === 'new' ? await api.signUp(name, pw) : mode === 'reset' ? await api.resetPassword(name, code, pw) : await api.signInPassword(name, pw);
            busy = false; snd.confirm();
            // A new account, and a reset, each come with a new recovery code. It is shown before anything else, this once.
            if (r && r.recoveryCode) await showRecoveryCode(r.recoveryCode, { title: mode === 'reset' ? 'Your new recovery code' : 'Save your recovery code' });
            await done(mode === 'new' ? 'Your account is ready.' : mode === 'reset' ? 'Your password is changed. Other devices were signed out.' : 'Signed in.');
          } catch (e) { lock(false); say(e.message, e.code === 'name_taken' ? 'si-name' : e.code === 'bad_code' ? 'si-code' : 'si-pw'); }
        },
        async dev(f) { const fd = new FormData(f); try { await api.signInDev(String(fd.get('displayName') || '').trim()); await done(); } catch (e) { snd.error(); toast(e.message, 'error'); } },
      },
    },
  };
}
