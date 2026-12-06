import { html, link, confirmDialog, toast, dialog } from '../ui.js';
import { api } from '../api.js';
import { state, user, applyTheme, applyTextSize } from '../state.js';
import { setSound, snd } from '../sound.js';
import { PATREON_URL } from '../config.js';
import { pageTitle, presenceTag } from '../components.js';
import { afterAuth } from '../shell.js';
import { navigate } from '../router.js';

import { icon, named } from '../symbols.js';
function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export default function account(ctx) {
  let acct = null, social = null, socialNote = '', meNow = null, restr = null, appealText = '';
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
        { id: 'account:signin', span: 6, html: html`<div class="card"><h2>Sign-in</h2><div class="sub">Signed in as <b>${u.displayName}</b>${u.email ? html` (${u.email})` : ''}</div>
          ${['google', 'discord'].map((p) => html`<div class="row"><span class="grow">${p === 'google' ? 'Google' : 'Discord'}</span>${prov[p] ? html`<span class="chip g">Linked</span>` : html`<button type="button" class="pill sm" data-act="link" data-p="${p}">Link</button>`}</div>`)}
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
      submit: { async appeal() { if (appealText.trim().length < 10) { toast('Write at least a sentence or two.', 'error'); return; } try { await api.post('/api/me/appeal', { text: appealText.trim() }); appealText = ''; toast('Appeal sent. You will be notified of the decision.'); ctx.reload(); } catch (e) { toast(e.message, 'error'); } } },
      change: {
        async social(el) { const f = el.dataset.f; const val = f === 'showOnlineStatus' ? el.checked : el.value; try { social = (await api.patch('/api/account/social', { [f]: val })).prefs; socialNote = 'Saved.'; meNow = (await api.get('/api/friends').catch(() => ({}))).me || meNow; } catch (e) { socialNote = ''; toast(e.message, 'error'); } ctx.update(); const again = document.getElementById(el.id); if (again) again.focus(); },
      },
      click: {
        theme(el) { applyTheme(el.dataset.v); ctx.update(); },
        tsize(el) { applyTextSize(el.dataset.v); ctx.update(); },
        sound(el) { setSound(el.dataset.v === 'true'); ctx.update(); },
        link(el) { toast((el.dataset.p === 'google' ? 'Google' : 'Discord') + ' linking is simulated on this local build.'); },
        async signoutothers() { if (await confirmDialog({ title: 'Sign out other devices?', text: 'You stay signed in here. Other browsers will need to sign in again.', yes: 'Sign out other devices', no: 'Cancel' })) { try { await api.signOutOthers(); toast('Signed out on every other device.'); } catch (e) { toast(e.message, 'error'); } } },
        async export() { try { const d = await api.exportAccount(); download('lyrianvtt-export.json', JSON.stringify(d, null, 2)); toast('Export downloaded.'); } catch (e) { toast(e.message, 'error'); } },
        async clear() { if (await confirmDialog({ title: 'Clear stored data?', text: 'This removes your characters, campaigns and journals from the site. Export them first if you want to keep them.', yes: 'Clear my stored data', no: 'Keep everything' })) { try { await api.clearAccount(); toast('Stored data cleared.'); ctx.reload(); } catch (e) { toast(e.message, 'error'); } } },
        async delete() { if (await confirmDialog({ title: 'Delete account?', text: 'This removes your account and everything stored with it. It cannot be undone. Export your data first if you want a copy.', yes: 'Delete my account', no: 'Keep my account', danger: true })) { try { await api.deleteAccount(); await afterAuth('Your account was deleted.'); navigate('/home'); } catch (e) { toast(e.message, 'error'); } } },
      },
    },
  };
}
