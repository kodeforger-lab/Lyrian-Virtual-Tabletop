// tiles.js: the staff-addable tile types. A tile record is { id, type, title, style, aud, span, cfg:{body,items} } and lives on
// the server. Types fill themselves from live data through load(); a failed load shows a calm message, never a broken page.
import { api } from './api.js';
import { state, signedIn, user, isStaff, can } from './state.js';
import { html, raw, link, safeUrl, normHref, empty, esc, ago, fmtDate } from './ui.js';
import { toast } from './ui.js';
import { snd } from './sound.js';
import { PATREON_URL } from './config.js';

import { icon, named } from './symbols.js';
import { TYPES2, tileEvents2, startTicker, lines } from './tiles2.js';
import { BORDERS } from './rules/tilelook.js';
const ASSET_ID = /^ast_[0-9a-f]{6,40}$/;
export { lines };   // one definition (tiles2.js); kept exported here for the files that import it from tiles.js
export const AUD = { all: 'Everyone', guest: 'Guests only', in: 'Signed in', gm: 'GMs (GM view)', staff: 'Staff' };
export const STY = { card: 'Card', hi: 'Highlighted', plain: 'Plain (no frame)' };
export const audOk = (a) => a === 'all' || !a || (a === 'guest' && !signedIn()) || (a === 'in' && signedIn()) || (a === 'gm' && can('gm')) || (a === 'staff' && isStaff());

const lk = (x) => link(x[1], x[0]);
const mine = (d) => (d && d.games ? d.games.filter((g) => g.member) : []);

export const TYPES = {
  text: { l: 'Text', g: 'Content', d: 'A heading and a paragraph. For notices, rules and intros.', w: 6, f: ['body'], render: (t) => html`<p class="pre">${t.cfg.body}</p>` },
  steps: { l: 'Steps', g: 'Content', d: 'A numbered how-it-works list. One step per line: Title | Detail.', w: 12, f: ['items'], h: 'Title | Detail',
    render: (t) => html`<ol class="tl-steps">${lines(t.cfg.items).map((x) => html`<li><b>${x[0]}</b>${x[1] ? html`<div class="sub">${x[1]}</div>` : ''}</li>`)}</ol>` },
  links: { l: 'Link list', g: 'Content', d: 'Buttons to other pages or the official sites. One per line: Label | Link | Note.', w: 6, f: ['items'], h: 'Label | https://... or #page | Note',
    render: (t) => html`<div class="tl-links">${lines(t.cfg.items).map((x) => html`<div class="row">${lk(x)}<span class="sub grow">${x[2] || ''}</span></div>`)}</div>` },
  faq: { l: 'FAQ', g: 'Content', d: 'Questions that open to answers. One per line: Question | Answer.', w: 6, f: ['items'], h: 'Question | Answer',
    render: (t) => lines(t.cfg.items).map((x) => html`<details class="tl-faq"><summary>${x[0]}</summary><div class="sub">${x[1] || ''}</div></details>`) },
  news: { l: 'News and updates', g: 'Content', d: 'What is new. One per line: Date | Title | Detail.', w: 6, f: ['items'], h: 'Date | Title | Detail',
    render: (t) => lines(t.cfg.items).map((x) => html`<div class="tl-news"><span class="chip">${x[0]}</span><div><b>${x[1] || ''}</b><div class="sub">${x[2] || ''}</div></div></div>`) },
  cta: { l: 'Call to action', g: 'Content', d: 'A short message with buttons. Buttons, one per line: Label | Link.', w: 6, f: ['body', 'items'], h: 'Label | https://... or #page',
    render: (t) => html`<p class="pre">${t.cfg.body}</p><div class="row">${lines(t.cfg.items).map(lk)}</div>` },
  spotlight: { l: 'Spotlight', g: 'Content', d: 'A featured game, creation or notice with a placeholder image slot. Items: Label | Link.', w: 6, f: ['body', 'items'], h: 'Label | https://... or #page',
    render: (t) => html`<div class="slot empty" style="aspect-ratio:16/6"><span class="slot-label">Spotlight art slot. Fills when official art is supplied.</span></div><p class="pre">${t.cfg.body}</p><div class="row">${lines(t.cfg.items).map(lk)}</div>` },
  compendium: { l: 'Compendium highlights', g: 'Content', d: 'Featured monsters by name, one per line. Links go to the compendium.', w: 6, f: ['items'], h: 'Monster name',
    render: (t) => html`<div class="tl-links">${lines(t.cfg.items).map((x) => html`<div class="row"><b class="grow">${x[0]}</b><a class="ib sm" href="#/compendium?q=${encodeURIComponent(x[0])}" ${named("Open")}>${icon("enter")}</a></div>`)}</div>` },
  support: { l: 'Support request form', g: 'Support', d: 'Anyone can send staff a question, bug or feedback. Requests land in the staff Support tab.', w: 6, f: ['body'],
    load: async () => (signedIn() ? api.mySupport().then((r) => ({ items: r.tickets || [] })).catch(() => ({ items: [] })) : { items: [] }),
    render: (t, d) => html`<p class="sub">${t.cfg.body}</p>
      <form class="tl-form" data-form="support" data-testid="form-support"><label class="f">What is it about<select name="kind"><option>Question</option><option>Bug</option><option>Feedback</option><option>Account or storage</option></select></label>
      <label class="f">Message<textarea name="text" required rows="3" maxlength="2000"></textarea></label><div class="row"><button type="submit" class="ib gold sm" data-testid="submit-support" ${named("Send to staff")}>${icon("letter")}</button></div></form>
      ${((d && d.items) || []).slice(0, 3).map((x) => html`<div class="row"><span class="chip">${x.status}</span><span class="sub grow">${String(x.text || '').slice(0, 70)}</span></div>`)}` },
  lfg: { l: 'Looking for group board', g: 'Support', d: 'Players post that they want a game or want players. Staff can remove posts.', w: 6, f: ['body'],
    load: async () => api.lfg().then((r) => ({ items: r.posts || [] })).catch(() => ({ items: [] })),
    render: (t, d) => html`<p class="sub">${t.cfg.body}</p>${((d && d.items) || []).slice(0, 6).map((x) => html`<div class="tl-lfg"><span class="chip ${x.kind === 'Looking for players' ? 'au' : 'g'}">${x.kind}</span><div class="grow"><b>${x.by && x.by.displayName}</b> <span class="sub">${ago(x.at)}</span><div class="sub">${x.text}</div></div>${x.canRemove ? html`<button type="button" class="ib sm" data-act="lfgrm" data-id="${x.id}" aria-label="Remove post from ${x.by && x.by.displayName}" data-tip="Remove post from ${x.by && x.by.displayName}">${icon("trash")}</button>` : ''}</div>`)}${!((d && d.items) || []).length ? empty('No posts yet.') : ''}
      ${signedIn() ? html`<form class="tl-form" data-form="lfg" data-testid="form-lfg"><div class="row"><label class="f"><span class="sr">Kind</span><select name="kind"><option>Looking for a game</option><option>Looking for players</option></select></label></div><label class="f">Post<input type="text" name="text" maxlength="140" required></label><div class="row"><button type="submit" class="ib sm gold" data-testid="submit-lfg" ${named("Post")}>${icon("send")}</button></div></form>` : empty('Sign in to post.')}` },
  schedule: { l: 'Session schedule', g: 'Support', d: 'Next sessions for your games with Yes, Maybe, No. GMs and staff can add sessions.', w: 6, f: ['body'],
    load: async () => (signedIn() ? api.get('/api/events').then((r) => ({ items: r.events || [] })).catch(() => ({ items: [] })) : { items: [] }),
    render: (t, d) => !signedIn() ? empty("Sign in to see your games' sessions.") : html`${((d && d.items) || []).map((x) => html`<div class="tl-sess"><div class="grow"><b>${x.title}</b><div class="sub">${x.game && x.game.name} · ${x.startsAt ? fmtDate(x.startsAt) : x.label}</div></div><div class="seg" role="group" aria-label="Your answer for ${x.title}">${['Yes', 'Maybe', 'No'].map((v) => html`<button type="button" data-act="rsvp" data-id="${x.id}" data-v="${v}" aria-pressed="${x.mine === v}">${v}</button>`)}</div></div>`)}${!((d && d.items) || []).length ? empty('No sessions scheduled.') : ''}` },
  handouts: { l: 'Handouts shelf', g: 'Support', d: 'Notes, maps and lore the GM shares with the table. GMs and staff can add.', w: 6, f: ['body'],
    load: async () => { if (!signedIn()) return { items: [] }; try { const g = (await api.games({ mine: 1, limit: 8 })).games || []; const all = await Promise.all(g.map((x) => api.get('/api/games/' + api.enc(x.id) + '/handouts').then((r) => (r.handouts || []).map((h) => ({ ...h, game_name: x.name }))).catch(() => []))); return { items: all.flat() }; } catch { return { items: [] }; } },
    render: (t, d) => !signedIn() ? empty('Sign in to see handouts for your games.') : html`${((d && d.items) || []).map((x) => html`<details class="tl-faq"><summary>${x.title} <span class="sub">${x.game_name}</span></summary><div class="sub pre">${x.text}</div></details>`)}${!((d && d.items) || []).length ? empty('No handouts shared yet.') : ''}` },
  opentables: { l: 'Open tables now', g: 'Live data', d: 'Public games with seats open. Updates as games change.', w: 6, f: [],
    load: async () => api.games({ vis: 'public', open: 1, limit: 12 }).then((r) => ({ items: r.games || [] })).catch(() => ({ items: [] })),
    render: (t, d) => html`${((d && d.items) || []).filter((g) => g.open && g.players < g.max && !g.me).map((g) => html`<div class="row"><div class="grow"><b>${g.name}</b><div class="sub">GM ${g.gm && g.gm.displayName} · ${g.max - g.players} seat${g.max - g.players === 1 ? '' : 's'} open</div></div><a class="ib sm" href="#/games" ${named("View")}>${icon("enter")}</a></div>`)}${!((d && d.items) || []).some((g) => g.open && g.players < g.max && !g.me) ? empty('No open public tables right now.') : ''}` },
  mychars: { l: 'My characters', g: 'Live data', d: 'Your saved characters with a link to open them.', w: 6, f: [],
    load: async () => (signedIn() ? api.get('/api/characters').then((r) => ({ items: r.characters || [] })).catch(() => ({ items: [] })) : { items: [] }),
    render: (t, d) => !signedIn() ? empty('Sign in to see your characters.') : html`${((d && d.items) || []).slice(0, 4).map((c) => html`<div class="row"><div class="grow"><b>${c.name}</b><div class="sub">${c.line}</div></div><a class="ib sm" href="#/sheet/${c.id}" ${named("Open")}>${icon("enter")}</a></div>`)}${!((d && d.items) || []).length ? empty('No characters yet.') : ''}` },
  storage: { l: 'Storage meter', g: 'Live data', d: 'How much of your allowance is used. Banners are free and not counted.', w: 6, f: [],
    load: async () => (signedIn() ? api.account().catch(() => null) : null),
    render: (t, d) => { if (!signedIn()) return empty('Sign in to see your storage.'); const used = d && d.storage ? Object.values(d.storage).reduce((a, x) => a + (x.mb || 0), 0) : 0; return html`<div class="bar" role="img" aria-label="${used.toFixed(1)} MB used"><div style="width:${Math.min(100, used * 3)}%"></div></div><div class="sub">${used.toFixed(1)} MB used. Limits are not set yet.</div><div class="row"><a class="pill sm" href="#/account">Account page</a>${link(PATREON_URL, 'Support on Patreon')}</div>`; } },
  activity: { l: 'Recent activity', g: 'Live data', d: 'Your latest table posts, awards and notices.', w: 6, f: [],
    load: async () => (signedIn() ? api.notifications().then((r) => ({ items: (r.notifications || []).map((n) => ({ kind: n.kind, text: n.text })) })).catch(() => ({ items: [] })) : { items: [] }),
    render: (t, d) => !signedIn() ? empty('Sign in to see your activity.') : html`${((d && d.items) || []).slice(0, 6).map((x) => html`<div class="row"><span class="chip">${x.kind}</span><span class="sub grow">${x.text}</span></div>`)}${!((d && d.items) || []).length ? empty('Nothing yet.') : ''}` },
  levelup: { l: 'Level-up ready', g: 'Live data', d: 'Characters with granted EXP or IP to spend.', w: 6, f: [],
    load: async () => (signedIn() ? api.get('/api/characters').then((r) => ({ items: r.characters || [] })).catch(() => ({ items: [] })) : { items: [] }),
    render: (t, d) => { if (!signedIn()) return empty('Sign in to see level-ups.'); const r = ((d && d.items) || []).filter((c) => (c.expG || 0) > 0 || (c.ipG || 0) > 0 || (c.ip || 0) > 0); return r.length ? r.map((c) => html`<div class="row"><div class="grow"><b>${c.name}</b><div class="sub">${c.expG || 0} EXP and ${(c.ipG || 0) + (c.ip || 0)} IP available</div></div><a class="ib sm" href="#/sheet/${c.id}" ${named("Spend")}>${icon("levelup")}</a></div>`) : empty('Nothing to spend right now.'); } },
  attention: { l: 'Staff: needs attention', g: 'Staff', staffOnly: true, d: 'Open reports, submissions, alerts, roll-out decisions and support requests in one place.', w: 6, f: [],
    load: async () => { if (!isStaff()) return { items: [] }; try { const a = (await api.get('/api/staff/dashboard')).attention || {}; return { items: [['reports', a.reports, 'open reports'], ['submissions', a.submissions, 'pending submissions'], ['alerts', a.alerts, 'accounts over the block threshold'], ['rollouts', a.rollouts, 'roll-out decisions'], ['support', a.support, 'new support requests']].map(([tab, n, label]) => ({ tab, n: n || 0, label })) }; } catch { return { items: [] }; } },
    render: (t, d) => html`${((d && d.items) || []).map((x) => html`<div class="row"><span class="count">${x.n}</span><span class="grow">${x.label}</span><a class="ib sm" href="#/staff/${encodeURIComponent(x.tab)}" ${named("Open")}>${icon("enter")}</a></div>`)}${!((d && d.items) || []).length ? empty('Nothing needs attention.') : ''}` },
  pagehealth: { l: 'Staff: page health', g: 'Staff', staffOnly: true, d: 'Which pages have unpublished drafts.', w: 6, f: [],
    load: async () => (isStaff() ? api.get('/api/staff/dashboard').then((r) => ({ items: (r.pageHealth || []).map((x) => ({ label: x.key, draft: x.draft })) })).catch(() => ({ items: [] })) : { items: [] }),
    render: (t, d) => html`${((d && d.items) || []).map((x) => html`<div class="row"><span class="grow">${x.label}</span><span class="chip ${x.draft ? 'au' : 'g'}">${x.draft ? 'Draft, not live' : 'Live'}</span></div>`)}${!((d && d.items) || []).length ? empty('No pages.') : ''}` },
  mediahealth: { l: 'Staff: media slots', g: 'Staff', staffOnly: true, d: 'Which fixed image slots are still empty.', w: 6, f: [],
    render: () => { const sl = Object.values(state.get('site').slots || {}); const e = sl.filter((s) => !s.live); return html`<div class="sub">${e.length} of ${sl.length} image slots are empty.</div>${e.slice(0, 8).map((s) => html`<div class="row"><span class="grow">${s.name}</span><span class="sub">${s.w} × ${s.h}</span></div>`)}`; } },
};
// v0.3.11: the 40 tiles of tiles2.js join the list. Staff-only tiles (staffOnly) are offered only when editing the Staff area page.
Object.assign(TYPES, TYPES2);

/** Loads data for every tile type used on the page, once per type. */
export async function loadTileData(list, scope = {}) {
  const out = {};
  const types = [...new Set(list.map((t) => t.type))].filter((ty) => TYPES[ty] && TYPES[ty].load);
  // v0.3.11: a loader also gets this page's tiles of its type, for tiles whose data depends on their own settings (poll, rulebook excerpt).
  await Promise.all(types.map(async (ty) => { try { out[ty] = await TYPES[ty].load(scope, list.filter((t) => t.type === ty)); } catch { out[ty] = undefined; } }));
  return out;
}

/** Turns server tile records into arranger tiles. */
export function tileCells(list, data, { force = false, gameId = '', sections = [] } = {}) {
  startTicker();
  return list.filter((t) => TYPES[t.type] && (force || audOk(t.aud)) && !(TYPES[t.type].skip && TYPES[t.type].skip(t, force, data[t.type]))).map((t) => {
    const T = TYPES[t.type];
    let inner;
    try { inner = T.render({ ...t, cfg: t.cfg || {} }, data[t.type], { gameId, sections, tiles: list }); } catch (e) { console.error(e); inner = html`<div class="sub">This tile could not be drawn.</div>`; }
    // noHead tiles (hero, divider, announcement, panorama, status) draw their own heading or none; the title stays for screen readers.
    const head = T.noHead ? (t.type === 'divider' ? '' : html`<h2 class="sr">${t.title}</h2>`) : html`<h2>${t.title}</h2>`;
    return {
      id: 'x-' + t.id, span: t.span || T.w, label: t.title,
      // v0.5.13: a border of staff's choosing, and a picture behind the words (darkened so the words stay readable)
      html: html`<section class="card ctile tt-${t.type} ${t.style === 'hi' ? 'hi' : t.style === 'plain' ? 'plain' : ''} ${BORDERS[t.border] && t.border ? 'bd bd-' + t.border : ''} ${t.bg && ASSET_ID.test(t.bg.asset || '') ? 'has-bg' : ''}" data-tile="x-${t.id}" ${raw(t.bg && ASSET_ID.test(t.bg.asset || '') ? `style="background-image:linear-gradient(rgba(12,9,5,${(Math.min(90, Math.max(0, +t.bg.dim || 0)) / 100).toFixed(2)}),rgba(12,9,5,${(Math.min(90, Math.max(0, +t.bg.dim || 0)) / 100).toFixed(2)})),url('/api/assets/${t.bg.asset}')"` : '')}>${head}${force && t.aud && t.aud !== 'all' ? html`<div><span class="chip">${AUD[t.aud]}</span></div>` : ''}${inner}</section>`,
    };
  });
}

/** Event handlers the tile forms and buttons need; the view merges these into every page's map. */
export function tileEvents(reload) {
  const e2 = tileEvents2(reload);
  return {
    click: { ...e2.click,
      async lfgrm(el) { try { await api.removeLfg(el.dataset.id); reload(); } catch (e) { toast(e.message, 'error'); } },
      async rsvp(el) { try { await api.post('/api/events/' + encodeURIComponent(el.dataset.id) + '/rsvp', { answer: el.dataset.v }); reload(); } catch (e) { toast(e.message, 'error'); } },
    },
    submit: { ...e2.submit,
      async support(f) {
        const fd = new FormData(f); const text = String(fd.get('text') || '').trim(); if (!text) return;
        try { await api.support({ kind: fd.get('kind'), text }); snd.confirm(); toast('Sent to staff. Their reply will appear here.'); f.reset(); f.querySelectorAll('[data-dirty]').forEach((x) => delete x.dataset.dirty); reload(); } catch (e) { toast(e.message, 'error'); snd.error(); }
      },
      async lfg(f) {
        const fd = new FormData(f); const text = String(fd.get('text') || '').trim(); if (!text) return;
        try { await api.postLfg({ kind: fd.get('kind'), text }); snd.confirm(); f.reset(); f.querySelectorAll('[data-dirty]').forEach((x) => delete x.dataset.dirty); reload(); } catch (e) { toast(e.message, 'error'); snd.error(); }
      },
    },
  };
}
