// setup.js: table setup for the GM. Banner, listing, visibility, seats, invite link, spectators, campaign settings, plan notes.
import { html, raw, toast, confirmDialog, imgStyle, hasImg, GRADIENTS } from '../ui.js';
import { api } from '../api.js';
import { pageTitle } from '../components.js';
import { cropUpload } from '../crop.js';
import { snd } from '../sound.js';

import { icon, named, fileBtn } from '../symbols.js';
import { COLOR_BANNERS as PRESETS, ART_BANNERS, artBannerThumb } from '../rules/banners.js';
const VIS = [['private', 'Private', 'Never listed. People join with your invitation link.'], ['friends', 'Friends only', 'Listed for everyone, and only your friends can join.'], ['public', 'Public', 'Anyone, including guests, can find it and ask to join or spectate.']];
const SPEC = [['off', 'Off', 'Nobody can watch.'], ['request', 'By request', 'People ask and you decide.'], ['open', 'Open', 'Anyone signed in can watch.']];

export default function setup(ctx) {
  const id = ctx.route.params.id, base = '/api/games/' + encodeURIComponent(id);
  let g = null, link = '', msg = '', exps = { mine: [], friends: [] }, active = null;
  const E = encodeURIComponent;
  // v0.5.5: the GM's saved expeditions, and which one this table is running
  async function loadExps() { try { exps = await api.get('/api/expeditions'); active = (await api.get(base + '/table/expedition')).expedition; } catch { exps = { mine: [], friends: [] }; active = null; } }
  const expDo = async (fn, ok) => { try { await fn(); await loadExps(); snd.confirm(); toast(ok); ctx.update(); } catch (e) { snd.error(); toast(e.message, 'error'); } };
  const inviteUrl = () => (g.inviteCode ? `${location.origin}/#/invite/${g.inviteCode}` : '');
  async function save(body, ok = 'Saved.') {
    try { const r = await api.patch(base, body); g = r.game; snd.confirm(); toast(ok); ctx.update(); }
    catch (e) { snd.error(); toast(e.message, 'error'); await ctx.reload(); }
  }
  return {
    title: () => (g ? 'Table setup: ' + g.name : 'Table setup'), layoutPage: 'setup',
    scope: () => ({ gameId: id }),
    async load() { g = (await api.game(id)).game; if (g.me && g.me.role === 'gm') await loadExps(); },
    tiles() {
      if (!g.me || g.me.role !== 'gm') return [{ id: 'setup:title', req: true, span: 12, html: html`${pageTitle('Table setup', g.name)}<div class="card"><div class="sub">Table setup is for the GM of this game.</div><div class="row"><a class="ib gold" href="#/room/${id}" ${named("Back to the game room")}>${icon("back")}</a></div></div>` }];
      const b = g.banner || {};
      return [
        { id: 'setup:title', req: true, span: 12, html: pageTitle('Table setup', g.name, 'Everything here is yours to change at any time.', html`<a class="ib" href="#/room/${id}" ${named("Back to the game room")}>${icon("back")}</a><a class="pill" href="table.html?game=${encodeURIComponent(id)}&prep=1" data-testid="exposition-planner">Expedition planner</a>`) },
        { id: 'setup:banner', span: 12, html: html`<div class="card" data-testid="setup-banner"><h2>Banner</h2>
          <div class="banner" style="aspect-ratio:16/4;border-radius:8px;${hasImg(b) ? imgStyle(b) : ''}" ${raw(hasImg(b) ? 'role="img" aria-label="Current banner"' : 'aria-hidden="true"')}></div>
          ${b.kind === 'removed' ? html`<div class="note bad">Staff removed this banner. The game shows a generic banner until you pick another.</div>` : ''}
          <h3>Illustrated banners</h3>
          <div class="art-banners" role="group" aria-label="Illustrated banners" data-testid="art-banners">${ART_BANNERS.map((a) => html`<button type="button" class="art-banner" data-act="preset" data-p="${a.id}" aria-pressed="${b.kind === 'preset' && b.preset === a.id ? 'true' : 'false'}" data-testid="art-banner-${a.id}"><span class="art-banner-pic" aria-hidden="true" style="background-image:url('${artBannerThumb(a.id)}')"></span><span class="art-banner-name">${a.name}</span><span class="sub">${a.mood}</span></button>`)}</div>
          <h3>Colour banners</h3>
          <div class="row" role="group" aria-label="Colour banners" data-testid="color-banners">${PRESETS.map((p) => html`<button type="button" class="swatch" data-act="preset" data-p="${p}" aria-pressed="${b.kind === 'preset' && b.preset === p}" title="${p}" style="background-image:${GRADIENTS[p]}"><span class="sr">${p}</span></button>`)}</div>
          <div class="row">${fileBtn('bn-up', 'Upload a picture', { cls: 'pill', data: 'data-change="bannerfile"', testid: 'banner-upload' })}<span class="sub">PNG, JPEG, WebP or GIF, at least 1600 × 400 and up to 4K wide. You frame it next. Anything that breaks the rules can be removed by staff.</span></div></div>` },
        { id: 'setup:listing', span: 7, html: html`<form class="card" data-form="listing" data-testid="setup-listing"><h2>Listing</h2>
          <label class="f" for="su-name">Game name<input type="text" id="su-name" name="name" maxlength="60" required value="${g.name}"></label>
          <label class="f" for="su-desc">Description <span class="sub">(200 characters)</span><textarea id="su-desc" name="description" rows="3" maxlength="200">${g.description}</textarea></label>
          <div class="row"><label class="f" for="su-max">Seats (1 to 12)<input type="number" id="su-max" name="max" min="${Math.max(1, g.players)}" max="12" value="${g.max}" style="width:96px"></label>
          <label class="opt" for="su-open"><input type="checkbox" id="su-open" data-change="open" ${g.open ? 'checked' : ''}><span><b>Accepting players</b><div class="sub">Turn this off to close the table to new players.</div></span></label></div>
          <div class="row"><button type="submit" class="ib gold" data-testid="save-listing" ${named("Save listing")}>${icon("save")}</button><span class="sub" role="status">${msg}</span></div></form>` },
        { id: 'setup:visibility', span: 5, html: html`<div class="card"><fieldset class="f"><legend>Who can find this game</legend>${VIS.map(([k, l, s]) => html`<label class="opt" for="vi-${k}"><input type="radio" name="vis" id="vi-${k}" value="${k}" data-change="vis" ${g.vis === k ? 'checked' : ''}><span><b>${l}</b><div class="sub">${s}</div></span></label>`)}</fieldset>
          <fieldset class="f"><legend>Spectators</legend>${SPEC.map(([k, l, s]) => html`<label class="opt" for="sp-${k}"><input type="radio" name="spec" id="sp-${k}" value="${k}" data-change="spec" ${g.spectate === k ? 'checked' : ''}><span><b>${l}</b><div class="sub">${s}</div></span></label>`)}</fieldset></div>` },
        { id: 'setup:invite', span: 6, html: html`<div class="card" data-testid="setup-invite"><h2>Invitation link</h2><div class="sub">Share this link. Anyone with it can join while there is a seat, even if the game is private.</div>
          <div class="row"><input type="text" readonly id="inv-link" aria-label="Invitation link" value="${inviteUrl()}" class="grow" data-testid="invite-link"><button type="button" class="ib gold sm" data-act="copy" ${named("Copy link")}>${icon("copy")}</button></div>
          <div class="row"><button type="button" class="pill sm danger" data-act="rotate">Cancel this link and make a new one</button></div></div>` },
        { id: 'setup:campaign', span: 6, html: html`<div class="card"><h2>Campaign settings</h2>${[['weight', 'Use encumbrance (burden) at this table', 'Players track what they carry.'], ['approve', 'Approve level-ups and shared saves', 'On: each level-up and shared save waits for your yes. Off: players level up freely, but only with the EXP and IP you grant.'], ['homebrew', 'Allow homebrew', 'Players can bring creations from the homebrew creator.']].map(([k, l, s]) => html`<label class="opt" for="se-${k}"><input type="checkbox" id="se-${k}" data-change="set" data-k="${k}" ${g.settings && g.settings[k] ? 'checked' : ''}><span><b>${l}</b><div class="sub">${s}</div></span></label>`)}</div>` },
        { id: 'setup:expeditions', span: 12, html: html`<div class="card" data-testid="setup-expeditions"><h2>Your expeditions</h2>
          <div class="sub">An expedition is a set of prepared scenes and how they link. Build and save one in the Expedition planner, then load it here as this table's active expedition. The table stays on its last scene until you choose a scene from the new one.</div>
          ${exps.mine.map((x) => html`<div class="brow" data-key="ex-${x.id}" data-testid="exp-row"><span class="grow"><b>${x.name}</b><div class="sub">${x.scenes} scene${x.scenes === 1 ? '' : 's'}</div></span>
            ${active && active.id === x.id ? html`<span class="chip g" data-testid="exp-active">Active at this table</span>` : html`<button type="button" class="ib sm gold" data-act="expload" data-id="${x.id}" data-name="${x.name}" data-testid="exp-load" ${named(`Load ${x.name} as the active expedition`)}>${icon('play')}</button>`}
            <label class="opt" for="exs-${x.id}"><input type="checkbox" id="exs-${x.id}" data-change="expshare" data-id="${x.id}" ${x.vis === 'friends' ? 'checked' : ''} data-testid="exp-share"><span>Shared with friends</span></label>
            <button type="button" class="ib sm danger" data-act="expdel" data-id="${x.id}" data-name="${x.name}" ${named(`Delete ${x.name}`)}>${icon('trash')}</button></div>`)}
          ${exps.mine.length ? '' : html`<div class="sub">You have not saved an expedition yet.</div>`}
          ${exps.friends.length ? html`<h3>Shared by friends</h3>${exps.friends.map((x) => html`<div class="brow" data-key="exf-${x.id}" data-testid="exp-friend-row"><span class="grow"><b>${x.name}</b><div class="sub">${x.scenes} scene${x.scenes === 1 ? '' : 's'}, from ${x.owner}</div></span><button type="button" class="ib sm" data-act="expcopy" data-id="${x.id}" data-testid="exp-copy" ${named(`Save your own copy of ${x.name}`)}>${icon('copy')}</button></div>`)}` : ''}</div>` },
        { id: 'setup:plan', span: 12, html: html`<form class="card" data-form="plan"><h2>Plan notes</h2><div class="sub">Only you can see these. Use them for scenes, secrets and reminders.</div><label class="f" for="su-plan"><span class="sr">Plan notes</span><textarea id="su-plan" name="plan" rows="6" maxlength="20000">${g.plan || ''}</textarea></label><div class="row"><button type="submit" class="ib gold" ${named("Save notes")}>${icon("save")}</button></div></form>` },
      ];
    },
    events: {
      click: {
        preset(el) { save({ banner: { kind: 'preset', preset: el.dataset.p } }, 'Banner changed.'); },
        async expload(el) { if (await confirmDialog({ title: `Load ${el.dataset.name}?`, text: 'It becomes the active expedition at this table. What was active is saved first, and the table stays on its last scene until you choose a scene from the new expedition.', yes: 'Load it', no: 'Not now' })) expDo(() => api.post(base + '/table/expedition/load', { expeditionId: el.dataset.id }), 'Expedition loaded.'); },
        async expdel(el) { if (await confirmDialog({ title: `Delete ${el.dataset.name}?`, text: 'The saved expedition is removed from your account. A table that is running it keeps its scenes.', yes: 'Delete', danger: true })) expDo(() => api.del('/api/expeditions/' + E(el.dataset.id)), 'Deleted.'); },
        expcopy(el) { expDo(() => api.post('/api/expeditions/' + E(el.dataset.id) + '/copy', {}), 'Saved to your expeditions.'); },
        async copy() { const u = inviteUrl(); try { await navigator.clipboard.writeText(u); toast('Link copied.'); } catch { const i = document.getElementById('inv-link'); i && i.select(); toast('Press Ctrl+C to copy the selected link.'); } },
        async rotate() { if (await confirmDialog({ title: 'Cancel this invite link?', text: 'Anyone who has not used it yet will not be able to join with it.', yes: 'Cancel link', no: 'Keep link', danger: true })) { try { const r = await api.post(base + '/invite/rotate', {}); g.inviteCode = r.code; snd.confirm(); toast('New link ready. The old one no longer works.'); ctx.update(); } catch (e) { toast(e.message, 'error'); } } },
      },
      change: {
        open(el) { save({ open: el.checked }); },
        expshare(el) { expDo(() => api.patch('/api/expeditions/' + E(el.dataset.id), { vis: el.checked ? 'friends' : 'private' }), el.checked ? 'Your friends can now save a copy.' : 'No longer shared.'); },
        spec(el) { save({ spectate: el.value }); },
        set(el) { save({ settings: { ...g.settings, [el.dataset.k]: el.checked } }); },
        async vis(el) {
          if (el.value === 'public' && !(await confirmDialog({ title: 'Make this game public?', text: 'Anyone, including guests, can find it and ask to join or spectate. You can lock it again at any time.', yes: 'Make it public', no: 'Keep it as it is' }))) { ctx.update(); return; }
          save({ vis: el.value });
        },
        async bannerfile(el) {
          const f = el.files[0]; el.value = ''; if (!f) return;
          const r = await cropUpload(f, { title: 'Frame the banner', ratio: 16 / 4, minW: 1600, minH: 400, purpose: 'banner', hint: 'The banner is wide and short. Move and zoom until the part you want is showing.', alt: 'Banner for ' + g.name });
          if (r) { const { url, ...rest } = r; save({ banner: { kind: 'asset', ...rest } }, 'Banner changed.'); }
        },
      },
      submit: {
        listing(f) { const d = new FormData(f); const max = +d.get('max'); save({ name: String(d.get('name')).trim(), description: String(d.get('description')).trim(), max }, 'Listing saved.'); },
        plan(f) { save({ plan: String(new FormData(f).get('plan') || '') }, 'Notes saved.'); },
      },
    },
  };
}
