// shell.js: header and navigation, announcement banner, offline bar, cookie notice, account and notification menus.
import { $, html, raw, bind, morph, icons, toast, link, dialog } from './ui.js';
import { presenceNow } from './presence.js';
import { state, signedIn, user, isStaff } from './state.js';
import { api } from './api.js';
import { refreshAll, loadNotes, refreshPlay } from './session.js';
import { setSound, snd } from './sound.js';
import { LS } from './config.js';
import { navigate, parse } from './router.js';
import { show } from './view.js';
import { openReport } from './dialogs.js';
import { COOKIE_TEXT } from './copy.js';
import { renderNav, renderTabs, playLink, playInfo } from './nav.js';

import { icon, named } from './symbols.js';
let menu = null;      // 'acct' | 'notes' | null
let navOpen = false;
let dismissedBanner = LS.get('banner_x') || '';

function drawTop() {
  const r = state.get('route');
  const unread = state.get('unread') || 0;
  morph($('#top'), html`<div class="top-in">
    <button type="button" class="pill sm icon nav-toggle" data-act="navtoggle" aria-expanded="${navOpen}" aria-controls="side" aria-label="Menu" data-testid="nav-toggle">${navOpen ? icons.close : icons.menu}</button>
    <a class="brand" href="#/home" data-testid="brand">LyrianVTT</a>
    <span class="sp"></span>
    <div class="top-actions">
      ${signedIn() ? playLink(`pill sm gold topplay${playInfo().live ? ' live' : ''}`, 'top-play') : ''}
      <a class="pill sm icon" href="#/search" data-testid="nav-search" aria-label="Search the site" title="Search the site" ${raw(r.name === 'search' ? 'aria-current="page"' : '')}>${icons.search}</a>
      ${signedIn() ? html`<button type="button" class="pill sm icon" data-act="menu" data-v="notes" aria-expanded="${menu === 'notes'}" aria-haspopup="true" aria-label="Notifications${unread ? ', ' + unread + ' unread' : ''}" title="Notifications" data-testid="notes-button">${icons.bell}${unread ? html`<span class="count count-abs">${unread}</span>` : ''}</button>` : ''}
      <button type="button" class="pill icon ${signedIn() ? 'ring' : ''}" data-act="menu" data-v="acct" aria-expanded="${menu === 'acct'}" aria-haspopup="true" aria-label="${signedIn() ? 'Account menu, signed in as ' + user().displayName : 'Sign in'}" title="${signedIn() ? 'Account' : 'Sign in'}" data-testid="${signedIn() ? 'account-menu' : 'signin-button'}">${icons.person}</button>
    </div>
    ${menu ? menuHtml() : ''}
  </div>`);
  const side = $('#side');
  side.dataset.open = String(navOpen);
  morph(side, renderNav(document.documentElement.dataset.flow || 'hearth', r.name));
  morph($('#sidescrim'), navOpen ? html`<div class="side-scrim" data-act="navtoggle"></div>` : '');
  // UX-P07: while the drawer is open the page behind it is inert and the drawer is a modal dialog for screen readers
  const modal = navOpen && window.innerWidth < 1024;
  if (modal) { side.setAttribute('role', 'dialog'); side.setAttribute('aria-modal', 'true'); side.setAttribute('aria-label', 'Main menu'); } else { side.removeAttribute('role'); side.removeAttribute('aria-modal'); side.setAttribute('aria-label', 'Main'); }
  ['#view', '#annc'].forEach((q) => { const el = $(q); if (el) el.toggleAttribute('inert', modal); });
  morph($('#tabbar'), renderTabs(r.name));
  const pl = playInfo();
  morph($('#playbar'), signedIn() && pl.live && r.name !== 'room' ? html`<div class="playbar" data-testid="playbar"><a class="pill gold" href="${pl.href}">${icons.play}<span>${pl.label}</span></a></div>` : '');
}

function menuHtml() {
  const sndOn = state.get('sound');
  if (menu === 'notes') {
    const notes = state.get('notes') || [];
    return html`<div class="menu" role="dialog" aria-label="Notifications" data-testid="notes-menu"><h2 class="menu-h">Notifications</h2>${notes.length ? notes.slice(0, 12).map((n) => html`<div class="menu-note"><span class="chip">${n.kind}</span> ${n.read ? '' : html`<span class="chip t">New</span>`}<div class="sub">${n.text}</div></div>`) : html`<div class="sub menu-note">Nothing new.</div>`}${notes.length ? html`<button type="button" class="item" data-act="readall">Mark all as read</button>` : ''}</div>`;
  }
  const u = user();
  const prefs = html`<div class="menu-sep"></div><div class="row menu-row"><span class="grow sub">Interface sounds</span><button type="button" class="pill sm" data-act="mute" aria-pressed="${sndOn}">${sndOn ? 'On' : 'Off'}</button></div>`;
  if (u) {
    return html`<div class="menu" role="dialog" aria-label="Account menu" data-testid="account-dialog"><div class="sub menu-note">Signed in as <b>${u.displayName}</b>${u.staff ? html` <span class="chip au">${u.staff === 'admin' ? 'Admin' : 'Moderator'}</span>` : ''}</div>
      <a class="item" href="#/account" data-testid="menu-account">Account</a><a class="item" href="#/friends" data-testid="menu-friends">Friends</a><a class="item" href="#/homebrew" data-testid="menu-homebrew">Homebrew</a>${u.devTools ? html`<a class="item" href="devtools.html" data-testid="menu-devtools">Dev Tools</a>` : ''}
      <button type="button" class="item" data-act="reportopen" data-testid="menu-report">Report a problem</button>${isStaff() ? html`<a class="item" href="#/staff" data-testid="menu-staff">Staff area</a>` : ''}
      ${prefs}<div class="menu-sep"></div><button type="button" class="item" data-act="signout" data-testid="signout">Sign out</button></div>`;
  }
  const s = state.get('session') || {};
  return html`<div class="menu" role="dialog" aria-label="Sign in" data-testid="signin-menu"><h2 class="menu-h">Sign in</h2><div class="sub menu-note">You are browsing as a guest. Sign in to join a game, keep characters or ask to spectate.</div>
    <button type="button" class="pill gold" data-act="signin" data-how="google" data-testid="signin-google">Continue with Google</button>
    <button type="button" class="pill" data-act="signin" data-how="discord" data-testid="signin-discord">Continue with Discord</button>
    ${s.devAuth ? html`<form class="menu-dev" data-form="devsignin" data-testid="form-devsignin"><div class="sub">Developer sign-in. Testing only.</div><label class="f">Name<input type="text" name="displayName" required minlength="2" maxlength="40" autocomplete="off" placeholder="Any name, or Mara for staff"></label><button type="submit" class="pill sm" data-testid="submit-devsignin">Sign in for testing</button></form>` : ''}
    <div class="sub menu-note">You stay signed in on this browser for 30 days after your last visit. Sign-in with Google and Discord is simulated on this local build.</div>
    ${prefs}<button type="button" class="item" data-act="reportopen">Report a problem</button></div>`;
}

function drawBanners() {
  const net = state.get('net');
  morph($('#netbar'), net === 'ok' ? '' : html`<div class="netbar" role="alert" data-testid="net-banner"><span class="grow">${net === 'offline' ? 'LyrianVTT cannot reach the server. We will keep trying.' : 'Something went wrong on our side. Try again.'}</span><button type="button" class="ib sm" data-act="netretry" data-testid="net-retry" ${named("Try now")}>${icon("refresh")}</button></div>`);
  const b = (state.get('site') || {}).banner;
  const key = b ? String(b.version || b.text) : '';
  const atTable = ((state.get('route') || {}).name) === 'room';   // v0.4.0: the site announcement never shows at the game table
  morph($('#annc'), b && b.text && dismissedBanner !== key && !atTable ? html`<div class="annbar ${b.tone || 'info'}" role="region" aria-label="Announcement" data-testid="announcement"><span class="grow">${b.text}</span>${b.link ? link(b.link, 'Learn more') : ''}<button type="button" class="ib sm" data-act="anndismiss" ${named("Dismiss")}>${icon("close")}</button></div>` : '');
  morph($('#cookie'), state.get('cookieOk') ? '' : html`<div class="cookie" role="region" aria-label="Cookie notice" data-testid="cookie-notice"><div class="grow">${COOKIE_TEXT}</div><button type="button" class="ib gold sm" data-act="cookie" data-testid="cookie-accept" ${named("Got it")}>${icon("check")}</button></div>`);
}

export function drawShell() { drawTop(); drawBanners(); }

export async function afterAuth(msg) {
  menu = null; navOpen = false;
  await refreshAll();
  presenceNow();   // just signed in: tell the server now instead of at the next minute (it does nothing when signed out)
  await refreshPlay();
  drawShell();
  await show(parse());
  if (msg) toast(msg);
}

/** Simulated Google/Discord sign-in: asks for a display name the way a consent screen would. Nothing real is contacted. */
export function openSimSignIn(provider, then) {
  const label = provider === 'google' ? 'Google' : 'Discord';
  const d = dialog({
    title: `Continue with ${label} (simulated)`, testid: 'sim-signin-dialog',
    body: html`<p class="sub">This is a simulation. No real ${label} account is contacted. Choose the name you want to appear at the table.</p><form data-form="sim" style="display:flex;flex-direction:column;gap:10px"><label class="f">Display name<input type="text" name="displayName" required minlength="2" maxlength="40" autocomplete="off" data-testid="sim-name"></label><label class="f">Email (optional)<input type="email" name="email" maxlength="120" autocomplete="off"></label><div class="row"><button type="submit" class="ib gold" data-testid="submit-sim" ${named("Continue")}>${icon("next")}</button><button type="button" class="ib" data-act="close" ${named("Cancel")}>${icon("close")}</button></div></form>`,
    events: { submit: { async sim(f) {
      const fd = new FormData(f);
      try { await api.signInSim(provider, String(fd.get('displayName') || '').trim(), String(fd.get('email') || '').trim() || undefined); d.close(); snd.confirm(); await (then || afterAuth)('Signed in.'); } catch (e) { snd.error(); toast(e.message, 'error'); }
    } } },
  });
  return d;
}

let retryTimer = null;
function watchNet() {
  if (state.get('net') === 'ok') { if (retryTimer) { clearInterval(retryTimer); retryTimer = null; toast('You are back online.'); show(parse()); } return; }
  if (retryTimer) return;
  retryTimer = setInterval(async () => { try { await api.health(); state.set({ net: 'ok' }); } catch { /* keep trying */ } }, 8000);
}
export function initShell() {
  state.subscribe((ch) => { if (ch.includes('net')) watchNet(); });
  state.subscribe((ch) => { if (ch.includes('route') && navOpen) { navOpen = false; } });
  window.addEventListener('resize', () => { if (navOpen && window.innerWidth >= 1024) { navOpen = false; drawTop(); } });
  state.subscribe((ch) => { if (ch.some((k) => ['session', 'site', 'net', 'unread', 'route', 'sound', 'cookieOk', 'textSize', 'play', 'previewNav'].includes(k))) drawShell(); });
  bind(document.body, {
    click: {
      async menu(el) { const v = el.dataset.v; menu = menu === v ? null : v; navOpen = false; drawTop(); if (menu === 'notes') { await loadNotes(); drawTop(); } if (menu) { const f = $('#top .menu a,#top .menu button,#top .menu input'); f && f.focus(); } snd.tick(); },
      navtoggle() { navOpen = !navOpen; menu = null; drawTop(); },
      mute() { setSound(!state.get('sound')); },
      cookie() { LS.set('cookie', '1'); state.set({ cookieOk: true }); },
      anndismiss() { const b = state.get('site').banner; dismissedBanner = String(b.version || b.text); LS.set('banner_x', dismissedBanner); drawBanners(); },
      reportopen() { menu = null; drawTop(); openReport(); },
      report(el) { openReport({ type: el.dataset.type || 'Bug', about: el.dataset.about || '' }); },
      async readall() { try { await api.readAllNotes(); await loadNotes(); state.set({ unread: 0 }); drawTop(); } catch (e) { toast(e.message, 'error'); } },
      signin(el) { menu = null; drawTop(); openSimSignIn(el.dataset.how); },
      async signout() { try { await api.signOut(); } catch { /* ignore */ } menu = null; await afterAuth('You are signed out.'); navigate('/home'); },
      loadretry() { show(parse()); },
      async netretry() { try { await api.health(); state.set({ net: 'ok' }); show(parse()); } catch { /* still offline; banner stays */ } },
    },
    submit: {
      async devsignin(f) {
        const fd = new FormData(f);
        try { await api.signInDev(String(fd.get('displayName') || '').trim()); await afterAuth('Signed in.'); snd.confirm(); } catch (e) { toast(e.message, 'error'); snd.error(); }
      },
    },
  });
  document.addEventListener('click', (e) => { const g = e.target.closest && e.target.closest('[data-go]'); if (g) { e.preventDefault(); navigate(g.dataset.go); } });
  document.addEventListener('click', (e) => { if (menu && !e.target.closest('#top .menu') && !e.target.closest('[data-act="menu"]')) { menu = null; drawTop(); }  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.body.classList.contains('has-dialog') || (!menu && !navOpen)) return;
    const sel = menu ? `[data-act="menu"][data-v="${menu}"]` : '.nav-toggle';
    menu = null; navOpen = false; drawTop();
    const o = $('#top ' + sel); if (o) o.focus();
  });
  window.addEventListener('hashchange', () => { if (menu || navOpen) { menu = null; navOpen = false; drawTop(); } });
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (state.get('theme') === 'system') import('./state.js').then((m) => m.applyTheme('system')); });
}
