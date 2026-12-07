// components.js: small shared view pieces (media slots, game listings, content blocks, page headers).
import { html, raw, esc, imgStyle, hasImg, visChip, seatsText, link } from './ui.js';
import { state, signedIn, user } from './state.js';

import { icon, named } from './symbols.js';
/** Media slot. Empty slots are placeholders until official art is supplied; the label never sits under overlay text. */
export function slot(id, ratio, inner = null, { preview = false } = {}) {
  const prev = preview || !!((state.get('route') || {}).query || {}).preview;
  const src = (prev && state.get('previewSlots')) || state.get('site').slots || {};
  const s = src[id] || { id, name: id, w: 0, h: 0 };
  preview = prev;
  // v0.5.23: a draft in an explicit preview, then the published picture, then the bundled one, then plain.
  const img = preview && s.draft ? s.draft : s.live || s.fallback || null;
  const bundled = !!(img && img.bundled);
  const has = hasImg(img);
  const style = `aspect-ratio:${ratio};${has ? imgStyle(img) : ''}`;
  return html`<div class="slot ${has ? '' : 'empty'} ${inner ? 'hero' : ''} ${bundled ? 'bundled' : ''}" data-slot="${id}" ${raw(bundled ? 'data-bundled="1"' : '')} style="${style}" ${raw(has && img.alt ? `role="img" aria-label="${esc(img.alt)}"` : '')}>${has ? '' : html`<span class="slot-label">Media slot · ${s.name}${s.w ? ` · ${s.w} × ${s.h}` : ''}</span>`}${preview && s.draft ? html`<span class="rib">Preview, not live</span>` : ''}${inner ? html`<div class="over">${inner}</div>` : ''}</div>`;
}

const BLOCKED = { full: 'Full', closed: 'Not accepting players', friends_only: 'Friends of the GM only', restricted: 'Not available', private: 'Private', blocked: 'Not available' };
/** A game card for search, home and tiles. Buttons are wired by the page through data-act. */
export function listing(g) {
  const sp = g.spectateStatus;
  const mem = !!g.me;
  const status = !g.open ? 'Closed' : g.players >= g.max ? 'Full' : 'Accepting players';
  const guest = !signedIn();
  const open = g.open && g.players < g.max;
  const can = mem || g.canJoin || (guest && open && g.vis === 'public');
  const label = mem ? 'Open game room' : guest ? (can ? 'Sign in to join' : BLOCKED[g.joinBlockedReason] || 'Friends of the GM only') : g.canJoin ? 'Join' : BLOCKED[g.joinBlockedReason] || 'Not available';
  const b = g.banner;
  const bh = hasImg(b);
  return html`<article class="lst" data-key="g-${g.id}" data-testid="game-${g.id}">
    <div class="banner" style="aspect-ratio:16/9;${bh ? imgStyle(b) : ''}" ${raw(bh ? `role="img" aria-label="Banner for ${esc(g.name)}"` : 'aria-hidden="true"')}></div>
    <div class="lst-main">
      <div class="row"><h2 class="grow lst-name h3">${g.name}</h2>${visChip(g.vis)}<span class="chip ${open ? 'g' : 'b'}">${status}</span></div>
      <div class="sub">GM ${g.gm && g.gm.displayName} · ${seatsText(g)}</div>
      <div>${g.description}</div>
      <div class="row">
        <button type="button" class="pill sm ${can ? 'gold' : ''}" data-act="enter" data-id="${g.id}" data-join="${mem ? '' : '1'}" ${can ? '' : 'disabled'} data-testid="game-enter-${g.id}">${label}</button>
        ${g.spectate && g.spectate !== 'off' && !mem ? html`<button type="button" class="pill sm" data-act="spectate" data-id="${g.id}" ${sp && sp !== 'declined' ? 'disabled' : ''}>${sp === 'pending' ? 'Spectate request sent' : sp === 'approved' ? 'Spectating approved' : sp === 'declined' ? 'Spectate request declined' : g.spectate === 'open' ? 'Spectate' : 'Request to spectate'}</button>` : ''}
        ${sp === 'approved' ? html`<button type="button" class="ib sm" data-act="enter" data-spec="1" data-id="${g.id}" ${named("Open as spectator")}>${icon("reveal")}</button>` : ''}
        <span class="grow"></span>
        <button type="button" class="ib sm" data-act="report" data-type="Illicit content" data-about="Listing: ${g.name}" ${named("Report")}>${icon("report")}</button>
      </div>
    </div>
  </article>`;
}

/** Page header tile: eyebrow + the one h1 of the page. */
/** The one badge that says where an entry comes from: Homebrew (a person's own or a friend's) or Official (staff-approved). Base rulebook entries get none. */
export function contentBadge(entry) {
  if (!entry) return '';
  const tags = Array.isArray(entry.tags) ? entry.tags : [];
  if (entry.isOfficial || entry.source === 'staff_approved') return html`<span class="badge badge-official chip g" data-testid="official-badge">Official</span>`;
  if (entry.isHomebrew || tags.includes('homebrew')) return html`<span class="badge badge-homebrew chip hb" data-testid="hb-badge">Homebrew</span>`;
  return '';
}
/** Someone's presence, as the server allowed it. Always a word as well as a colour; nothing at all when the server gave nothing. */
export function presenceTag(p) {
  if (!p) return '';
  const label = { online: 'Online', away: 'Away', offline: 'Offline' }[p.status] || 'Offline';
  return html`<span class="pres pres-${p.status === 'online' ? 'online' : p.status === 'away' ? 'away' : 'offline'}" data-testid="presence">${label}${p.activity ? html` · ${p.activity}` : ''}</span>`;
}
export function pageTitle(eyebrow, title, sub = '', actions = null) {
  return html`<div class="row page-head"><div class="grow"><div class="eyebrow">${eyebrow}</div><h1 data-testid="page-title" tabindex="-1">${title}</h1>${sub ? html`<div class="sub">${sub}</div>` : ''}</div>${actions || ''}</div>`;
}

export const blockSrc = (b) => (b && (b.assetId ? '/api/assets/' + b.assetId : b.src)) || '';
/** Content blocks staff add with the web editor (image, text, scrolling cards). */
export function blockInner(b) {
  if (b.t === 'image') return html`<div class="bimg" data-block="${b.id || ''}" style="aspect-ratio:${/^[1-9]\d{0,3}\/[1-9]\d{0,3}$/.test(b.ratio || '') ? b.ratio : '16/6'};${b.w && b.w < 100 ? `width:${Math.max(20, Math.min(100, +b.w))}%;margin-inline:auto;` : ''}${blockSrc(b) ? imgStyle({ url: blockSrc(b), x: b.x, y: b.y, z: b.z }) : ''}" ${raw(blockSrc(b) ? `role="img" aria-label="${esc(b.alt || '')}"` : '')}>${blockSrc(b) ? '' : html`<span class="sub">Image block, no image yet</span>`}</div>`;
  if (b.t === 'text') return html`<div class="btxt">${b.head ? html`<h2>${b.head}</h2>` : ''}${b.body ? html`<p class="pre">${b.body}</p>` : ''}${!b.head && !b.body ? html`<span class="sub">Empty text block</span>` : ''}</div>`;
  return html`${b.head ? html`<h2 class="mb">${b.head}</h2>` : ''}<div class="btiles" tabindex="0" role="region" aria-label="${b.head || 'Scrolling cards'}">${(b.cards || []).map((c) => html`<div class="tile"><div class="timg" style="${blockSrc(c) ? imgStyle({ url: blockSrc(c) }) : ''}"></div><b>${c.title}</b><div class="sub">${c.text}</div></div>`)}${(b.cards || []).length ? '' : html`<span class="sub">No cards yet</span>`}</div>`;
}
export function blocksHtml(blocks) {
  if (!blocks || !blocks.length) return '';
  let h = [], i = 0;
  while (i < blocks.length) {
    let ov = [], j = i + 1;
    while (j < blocks.length && blocks[j].layer) { ov.push(html`<div class="ovl">${blockInner(blocks[j])}</div>`); j++; }
    h.push(html`<div class="blk">${blockInner(blocks[i])}${ov}</div>`);
    i = j;
  }
  return html`<div class="blks">${h}</div>`;
}

export function loading(msg = 'Loading') {
  return html`<div class="wrap"><div class="card" aria-busy="true"><div class="sub" role="status">${msg}...</div><div class="skel"></div><div class="skel s2"></div></div></div>`;
}
export function errorCard(err, retryAct = 'retry') {
  const off = err && err.offline;
  return html`<div class="wrap"><div class="card err" role="alert" data-testid="error-card"><h1 class="h2" data-testid="page-title" tabindex="-1">${off ? 'Could not reach the server.' : err && err.forbidden ? 'You do not have access to this.' : err && err.notFound ? 'We could not find that.' : 'This page could not load.'}</h1><div class="sub">${err && err.message ? err.message : 'Something went wrong.'}</div><div class="row"><button type="button" class="ib gold" data-act="${retryAct}" data-testid="retry" ${named("Try again")}>${icon("refresh")}</button><a class="pill" href="#/home">Go home</a></div></div></div>`;
}
export function signInGate(what = 'This page') {
  return html`<div class="wrap"><div class="card hi" data-testid="signin-gate"><h1 data-testid="page-title" tabindex="-1" class="h2">Sign in to see this</h1><div class="sub">${what} is for signed-in players. You can keep browsing the rulebook, compendium and open tables as a guest.</div><div class="row"><button type="button" class="pill gold" data-act="menu" data-v="acct" data-testid="gate-signin">Sign in</button><a class="ib" href="#/home" ${named("Back to Home")}>${icon("back")}</a></div></div></div>`;
}
export function staffGate(name) {
  return html`<div class="wrap"><div class="card" data-testid="staff-gate"><h1 data-testid="page-title" tabindex="-1" class="h2">This area is for staff</h1><div class="sub">You are signed in as ${name}. Staff pages are not available to player accounts.</div><div class="row"><a class="ib gold" href="#/home" ${named("Back to Home")}>${icon("back")}</a></div></div></div>`;
}
export { link, signedIn, user };

/** For parts of a page that depend on an endpoint the server may not have yet: 404/501 gives null, other errors still throw. */
export async function soft(p) { try { return await p; } catch (e) { if (e && (e.status === 404 || e.status === 501)) return null; throw e; } }
export const unavailable = (what) => html`<div class="note" data-testid="unavailable">${what} is not available on this server yet.</div>`;
