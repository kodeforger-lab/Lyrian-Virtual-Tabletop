import { html, link, confirmDialog, toast, dialog } from '../ui.js';
import { api } from '../api.js';
import { state, user, applyTheme, applyTextSize } from '../state.js';
import { setSound, snd } from '../sound.js';
import { PATREON_URL } from '../config.js';
import { pageTitle, presenceTag } from '../components.js';
import { afterAuth } from '../shell.js';
import { navigate } from '../router.js';
import { showRecoveryCode } from '../recovery.js';

import { icon, named } from '../symbols.js';
function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// v0.5.22: what came back from linking Google or Discord
const LINK_NOTE = {
  done: 'Linked. You can sign in to this account with it now.',
  taken: 'That Google or Discord account already signs in to a different account here, so it was not linked. Two accounts cannot be joined.',
  already: 'This account already has one linked. Unlink it first to link a different one.',
  problem: 'Linking did not finish. Try it again.',
};

export default function account(ctx) {
  let acct = null, social = null, socialNote = '', meNow = null, restr = null, appealText = '';
  // A message is written straight into its form, never by redrawing the page: a redraw would empty what the person has typed.
  const tell = (testid, text, id) => { const n = document.querySelector(`[data-testid="${testid}"]`); if (n) n.textContent = text; const el = id && document.getElementById(id); if (el) el.focus(); };
  return {
    title: 'Account',
    async load() { acct = await api.account(); const fr = await api.get('/api/friends').catch(() => ({})); social = fr.prefs || null; meNow = fr.me || null; restr = await api.get('/api/me/restriction').catch(() => null); },
    tiles() {
      const u = user() || {}, a = acct || {}; const prov = {}; for (const x of (u.providers || [])) prov[x.provider] = true;
      const th = state.get('theme'), ts = state.get('textSize');
      const st = a.storage || {}; const sto = [['Characters', st.characters], ['Campaigns', st.campaigns], ['Maps and audio', st.files], ['Journals', st.journals]].filter((x) => x[1]).map(([k, v]) => ({ k, mb: v.mb || 0, d: (v.count ?? 0) + ' saved' }));
      return [
        { id: 'account:title', req: true, span: 12, html: pageTitle('Account', 'Your account') },
        ...(restr && restr.restricted ? [{ id: 'account:restriction', req: true, span: 12, html: html`<div class="card" style="border-color:var(--danger)" data-testid="account-restriction"><h2>Your account is restricted</h2>
          <div>${restr.until ? `Until ${new Date(restr.until).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : 'Until staff lift it'}. While restricted you cannot join or run public tables, and your own tables are shown to friends only. Private and friends-only play still works.</div>
          <div class="sub">Reason from staff: ${restr.reason || 'none given'}</div>
          ${restr.appeal ? html`<div class="note" data-testid="appeal-status">${{ waiting: 'Your appeal is waiting for a staff member who was not involved.', lifted: 'Your appeal was accepted.', shortened: 'Your appeal shortened the restriction.', kept: 'Your appeal was turned down.' }[restr.appeal.status] || ''}${restr.appeal.reply ? html`<div>Reply: ${restr.appeal.reply}</div>` : ''}</div>`
            : html`<form data-form="appeal" class="f"><label class="f" for="ap-t">Ask for a second look (once per restriction). Someone other than the staff member who restricted you decides.<textarea id="ap-t" rows="3" maxlength="1000" data-input="appeal" data-testid="appeal-text">${appealText}</textarea></label><div class="row"><button type="submit" class="pill sm" data-testid="appeal-send">Send appeal</button></div></form>`}</div>` }] : []),
        // v0.5.20: while the site has no Admin, the one-time setup code from the server window makes this account the Admin.
        ...(u.adminSetup ? [{ id: 'account:admin', req: true, span: 12, html: html`<div class="card hi" data-testid="account-admin-setup"><h2>This site has no Admin yet</h2>
          <div>If you run this site: the window the server was started in shows a one-time setup code. Enter it here and this account becomes the Admin.</div>
          <form data-form="claim" class="f" novalidate><label class="f" for="ac-code">Setup code<input id="ac-code" type="text" name="code" required maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" data-testid="admin-code"></label>
            <div role="alert" aria-live="assertive" class="sub" style="color:var(--danger)" data-testid="admin-note"></div>
            <div class="row"><button type="submit" class="pill gold" data-testid="admin-claim">Make this account the Admin</button></div></form></div>` }] : []),
        { id: 'account:signin', span: 6, html: html`<div class="card"><h2>Sign-in</h2><div class="sub">Signed in as <b>${u.displayName}</b>${u.email ? html` (${u.email})` : ''}</div>
          ${LINK_NOTE[ctx.route.query.link] ? html`<div class="note" role="status" data-testid="link-note">${LINK_NOTE[ctx.route.query.link]}</div>` : ''}
          ${['google', 'discord'].map((p) => { const name = p === 'google' ? 'Google' : 'Discord', on = ((state.get('session') || {}).signIn || {})[p];
            return html`<div class="row" data-testid="link-row-${p}"><span class="grow">${name}</span>${prov[p] ? html`<span class="chip g">Linked</span><button type="button" class="pill sm" data-act="unlink" data-p="${p}" data-testid="unlink-${p}">Unlink ${name}</button>`
              : on ? html`<button type="button" class="pill sm" data-act="link" data-p="${p}" data-testid="link-${p}">Link ${name}</button>` : html`<span class="sub">Not set up on this site</span>`}</div>`; })}
          <div class="sub">Linking lets you sign in to this same account with Google or Discord as well.</div>
          <form data-form="password" class="f" data-testid="form-password" novalidate><h3>${u.nameSignIn ? 'Change your password' : 'Add a password'}</h3>
            ${u.nameSignIn ? html`<label class="f" for="ac-cur">Current password<input id="ac-cur" type="password" name="current" required maxlength="128" autocomplete="current-password" data-testid="pw-current"></label>` : html`<div class="sub">With a password you can also sign in with your name.</div>`}
            <label class="f" for="ac-new">New password (at least 10 characters)<input id="ac-new" type="password" name="next" required minlength="10" maxlength="128" autocomplete="new-password" data-testid="pw-next"></label>
            <label class="f" for="ac-new2">New password again<input id="ac-new2" type="password" name="again" required maxlength="128" autocomplete="new-password" data-testid="pw-again"></label>
            <div role="alert" aria-live="assertive" class="sub" style="color:var(--danger)" data-testid="pw-note"></div>
            <div class="row"><button type="submit" class="pill sm" data-testid="pw-save">${u.nameSignIn ? 'Change password' : 'Set password'}</button></div><div class="sub">Changing it signs you out on every other device.</div></form>
          <form data-form="recovery" class="f" data-testid="form-recovery" novalidate><h3>Recovery code</h3>
            <div class="sub" data-testid="recovery-status">${u.recoveryCode ? 'You have a recovery code. With your name it lets you choose a new password if you forget this one.' : 'You have no recovery code. Make one now: the site cannot email you, so it is your way back in if you forget your password.'}</div>
            <div class="row">${u.nameSignIn ? html`<label class="f grow" for="ac-rc">Current password<input id="ac-rc" type="password" name="current" required maxlength="128" autocomplete="current-password" data-testid="recovery-current"></label>` : ''}<button type="submit" class="ib gold sm" data-testid="recovery-new" ${named('Make a new recovery code')}>${icon('refresh')}</button></div>
            <div role="alert" aria-live="assertive" class="sub" style="color:var(--danger)" data-testid="recovery-note"></div><div class="sub">A new code replaces the old one.</div></form>
          <div class="sub">You stay signed in on this browser for 30 days from your last visit.</div><div class="row"><button type="button" class="pill sm" data-act="signoutothers" data-testid="signout-others">Sign out everywhere else</button></div></div>` },
        { id: 'account:display', span: 6, html: html`<div class="card"><h2>Display</h2><div class="sub">Choose how site pages look on this device.</div><div class="seg" role="group" aria-label="Theme">${[['dark', 'Dark'], ['light', 'Light'], ['system', 'Match my device']].map(([v, l]) => html`<button type="button" data-act="theme" data-v="${v}" aria-pressed="${th === v}" data-testid="theme-${v}">${l}</button>`)}</div>
          <h3>Text size</h3><div class="seg" role="group" aria-label="Text size">${[['normal', 'Standard'], ['large', 'Large'], ['xl', 'Extra large']].map(([v, l]) => html`<button type="button" data-act="tsize" data-v="${v}" aria-pressed="${ts === v}">${l}</button>`)}</div>
          <h3>Interface sounds</h3><div class="seg" role="group" aria-label="Interface sounds">${[[true, 'On'], [false, 'Off']].map(([v, l]) => html`<button type="button" data-act="sound" data-v="${v}" aria-pressed="${state.get('sound') === v}">${l}</button>`)}</div></div>` },
        ...(social ? [{ id: 'account:social', span: 6, html: html`<div class="card" data-testid="account-social"><h2>Social and privacy</h2>
          <label class="f" for="so-policy">Who can send you friend requests<select id="so-policy" data-change="social" data-f="friendPolicy" data-testid="social-policy">${[['anyone', 'Anyone'], ['friends_of_friends', 'Friends of friends'], ['nobody', 'No one']].map(([v, l]) => html`<option value="${v}" ${social.friendPolicy === v ? 'selected' : ''}>${l}</option>`)}</select></label>
          <label class="f" for="so-share">New homebrew starts as<select id="so-share" data-change="social" data-f="defaultHomebrewShare" data-testid="social-share">${[['friends', 'Shared with friends'], ['none', 'Private']].map(([v, l]) => html`<option value="${v}" ${social.defaultHomebrewShare === v ? 'selected' : ''}>${l}</option>`)}</select></label>
          <label class="chk" for="so-online"><input type="checkbox" id="so-online" data-change="social" data-f="showOnlineStatus" ${social.showOnlineStatus ? 'checked' : ''} data-testid="social-online"> Let friends see when I am active</label>
          <div class="sub" data-testid="social-preview">What your friends see right now: ${social.showOnlineStatus ? (meNow && meNow.presence ? presenceTag(meNow.presence) : 'your activity') : html`<span class="pres pres-offline">Nothing. Your activity is hidden.</span>`}</div>
          <div role="status" aria-live="polite" class="sub" data-testid="social-note">${socialNote}</div>
          <div class="row"><a class="pill sm" href="#/friends">Manage friends and blocked people</a></div></div>` }] : []),
        { id: 'account:patreon', span: 6, html: html`<div class="card"><h2>Patreon</h2><div class="sub">Link the Patreon you support Angel's Sword with to unlock extra character slots and campaign storage.</div><div class="row"><button type="button" class="pill sm" disabled>Link Patreon</button><span class="sub">Waiting on access from the Patreon's owner.</span></div>${link(PATREON_URL, 'Support on Patreon')}</div>` },
        { id: 'account:storage', span: 6, html: html`<div class="card"><h2>Stored on the site</h2>${sto.map((x) => html`<div><div class="row"><span class="grow">${x.k}</span><span class="sub">${x.d} · ${(x.mb || 0).toFixed(1)} MB</span></div><div class="bar" role="img" aria-label="${x.k}: ${(x.mb || 0).toFixed(1)} MB"><div style="width:${Math.min(100, (x.mb || 0) * 3)}%"></div></div></div>`)}<div class="sub">Game banners are free and not counted. Limits are not set yet.</div></div>` },
        { id: 'account:data', span: 12, html: html`<div class="card"><h2>Your data</h2><div class="row"><button type="button" class="pill sm" data-act="export" data-testid="export-data">Download everything as a file</button></div><div class="row"><button type="button" class="pill sm" data-act="clear" data-testid="clear-data">Clear stored data</button><button type="button" class="pill sm danger" data-act="delete" data-testid="delete-account">Delete account</button></div></div>` },
      ];
    },
    events: {
      input: { appeal(el) { appealText = el.value; } },
      submit: {
        async password(f) {
          const fd = new FormData(f); const cur = String(fd.get('current') || ''), nx = String(fd.get('next') || '');
          const say = (text, id) => tell('pw-note', text, id);
          if ((user() || {}).nameSignIn && !cur) return say('Enter your current password.', 'ac-cur');
          if (nx.length < 10) return say('Use at least 10 characters for the new password.', 'ac-new');
          if (nx !== String(fd.get('again') || '')) return say('The two new passwords are not the same.', 'ac-new2');
          try { await api.changePassword(cur, nx); say(''); f.reset(); await afterAuth('Password saved. Other devices were signed out.'); } catch (e) { say(e.message, e.code === 'bad_credentials' ? 'ac-cur' : 'ac-new'); }
        },
        async recovery(f) {
          const cur = String(new FormData(f).get('current') || '');
          if ((user() || {}).nameSignIn && !cur) { tell('recovery-note', 'Enter your current password.', 'ac-rc'); return; }
          try { const r = await api.newRecoveryCode(cur); tell('recovery-note', ''); f.reset(); await showRecoveryCode(r.recoveryCode, { title: 'Your new recovery code' }); await afterAuth(); } catch (e) { tell('recovery-note', e.message, 'ac-rc'); }
        },
        async claim(f) {
          const code = String(new FormData(f).get('code') || '').trim();
          if (!code) { tell('admin-note', 'Enter the setup code from the server window.', 'ac-code'); return; }
          try { await api.claimAdmin(code); await afterAuth('This account is now the Admin.'); } catch (e) { tell('admin-note', e.message, 'ac-code'); }
        },
        async appeal() { if (appealText.trim().length < 10) { toast('Write at least a sentence or two.', 'error'); return; } try { await api.post('/api/me/appeal', { text: appealText.trim() }); appealText = ''; toast('Appeal sent. You will be notified of the decision.'); ctx.reload(); } catch (e) { toast(e.message, 'error'); } },
      },
      change: {
        async social(el) { const f = el.dataset.f; const val = f === 'showOnlineStatus' ? el.checked : el.value; try { social = (await api.patch('/api/account/social', { [f]: val })).prefs; socialNote = 'Saved.'; meNow = (await api.get('/api/friends').catch(() => ({}))).me || meNow; } catch (e) { socialNote = ''; toast(e.message, 'error'); } ctx.update(); const again = document.getElementById(el.id); if (again) again.focus(); },
      },
      click: {
        theme(el) { applyTheme(el.dataset.v); ctx.update(); },
        tsize(el) { applyTextSize(el.dataset.v); ctx.update(); },
        sound(el) { setSound(el.dataset.v === 'true'); ctx.update(); },
        async link(el) { try { const r = await api.linkStart(el.dataset.p); location.assign(r.url); } catch (e) { toast(e.message, 'error'); } },
        async unlink(el) { const name = el.dataset.p === 'google' ? 'Google' : 'Discord';
          if (!await confirmDialog({ title: `Unlink ${name}?`, text: `You will no longer be able to sign in to this account with ${name}. You can link it again later.`, yes: `Unlink ${name}`, no: 'Keep it linked' })) return;
          try { await api.unlink(el.dataset.p); navigate('/account'); await afterAuth(`${name} is unlinked.`); } catch (e) { toast(e.message, 'error'); } },
        async signoutothers() { if (await confirmDialog({ title: 'Sign out other devices?', text: 'You stay signed in here. Other browsers will need to sign in again.', yes: 'Sign out other devices', no: 'Cancel' })) { try { await api.signOutOthers(); toast('Signed out on every other device.'); } catch (e) { toast(e.message, 'error'); } } },
        async export() { try { const d = await api.exportAccount(); download('lyrianvtt-export.json', JSON.stringify(d, null, 2)); toast('Export downloaded.'); } catch (e) { toast(e.message, 'error'); } },
        async clear() { if (await confirmDialog({ title: 'Clear stored data?', text: 'This removes your characters, campaigns and journals from the site. Export them first if you want to keep them.', yes: 'Clear my stored data', no: 'Keep everything' })) { try { await api.clearAccount(); toast('Stored data cleared.'); ctx.reload(); } catch (e) { toast(e.message, 'error'); } } },
        async delete() { if (await confirmDialog({ title: 'Delete account?', text: 'This removes your account and everything stored with it. It cannot be undone. Export your data first if you want a copy.', yes: 'Delete my account', no: 'Keep my account', danger: true })) { try { await api.deleteAccount(); await afterAuth('Your account was deleted.'); navigate('/home'); } catch (e) { toast(e.message, 'error'); } } },
      },
    },
  };
}
