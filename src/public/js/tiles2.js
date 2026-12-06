// tiles2.js (v0.3.11): the 40 tiles added to the web editor's Add tile drawer. tiles.js merges these into TYPES.
// Each type: l label, g group, d description, w starting width, f fields the tile form shows (body items asset url date pick flag line),
// fl field labels, h hint for the lines field, opts choices for "pick", noHead (the tile draws its own heading), style (starting look),
// skip(t, force) hides the whole tile, load(scope, tiles) fetches data once per type, render(t, data, opts).
import { api } from './api.js';
import { signedIn, user } from './state.js';
import { html, raw, link, empty, fmtDate } from './ui.js';
import { icon, named } from './symbols.js';
import { PATREON_URL } from './config.js';
import { videoOf, embedOf } from './tilemedia.js';

export const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean).map((x) => x.split('|').map((y) => y.trim()));
const aurl = (id) => '/api/assets/' + encodeURIComponent(id);
const ASSET_RE = /^ast_[0-9a-f]{6,40}$/;
const lk = (x, cls) => link(x[1], x[0], cls);
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return (h >>> 0).toString(36); };
const per = (d, t) => (d && d.byTile ? d.byTile[t.id] : undefined);
const signInNote = (what) => empty(`Sign in to see ${what}.`, html`<a class="pill sm" href="#/signin">Sign in</a>`);

// The countdown and the announcement end are checked against the clock every 30 seconds, without repainting the page.
function remaining(iso) {
  const ms = Date.parse(iso) - Date.now(); if (!(ms > 0)) return null;
  const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4);
  return { d, h, m };
}
let ticking = false;
export function startTicker() {
  if (ticking || typeof window === 'undefined') return; ticking = true;
  setInterval(() => document.querySelectorAll('[data-countdown]').forEach((el) => {
    const r = remaining(el.dataset.countdown);
    if (!r) { const done = el.closest('.t2-count'); if (done) done.classList.add('over'); return; }
    el.querySelector('[data-u="d"]').textContent = r.d; el.querySelector('[data-u="h"]').textContent = r.h; el.querySelector('[data-u="m"]').textContent = r.m;
  }), 30000);
}
const HOSTS = [[/discord\./, 'chat', 'Discord'], [/patreon\./, 'grant', 'Patreon'], [/youtube\.|youtu\.be/, 'play', 'YouTube'], [/twitch\./, 'live', 'Twitch'], [/angelssword|angels-sword|angelsword/, 'guide', "Angel's Sword"]];
const hostIcon = (u) => (HOSTS.find(([re]) => re.test(String(u).toLowerCase())) || [null, 'link'])[1];

// The page whose tiles are showing (set by view.js), for the poll vote.
const page = { key: null, preview: false };
export function setTilePage(key, preview) { page.key = key; page.preview = !!preview; }

const G1 = 'Layout and media', G2 = 'Lyrian', G3 = 'For players', G4 = 'Community and site';

export const TYPES2 = {
  // ---------------- Layout and media ----------------
  hero: { l: 'Hero banner', g: G1, d: 'Full-width art with a heading, a line and up to two buttons. For the top of a page.', w: 12, style: 'plain', noHead: true,
    f: ['asset', 'body', 'items'], fl: { body: 'Line under the heading', items: 'Buttons (up to 2)' }, h: 'Label | https://... or #page',
    render: (t) => html`<div class="t2-hero ${t.cfg.asset ? 'img' : ''}" ${raw(t.cfg.asset ? `style="background-image:url('${aurl(t.cfg.asset)}')"` : '')}><div class="t2-hero-in"><h2 class="t2-hero-h">${t.title}</h2>${t.cfg.body ? html`<p>${t.cfg.body}</p>` : ''}<div class="row">${lines(t.cfg.items).slice(0, 2).map((x, i) => lk(x, i ? 'pill' : 'pill gold'))}</div></div></div>` },
  split: { l: 'Picture and text', g: G1, d: 'A picture on one side, text on the other. Flip sides with one switch.', w: 12,
    f: ['asset', 'line', 'body', 'items', 'flag'], fl: { line: 'Picture description (for screen readers)', body: 'Text', items: 'Buttons', flag: 'Picture on the right' }, h: 'Label | https://... or #page',
    render: (t) => html`<div class="t2-split ${t.cfg.flag ? 'flip' : ''}"><div class="t2-split-pic">${t.cfg.asset ? html`<img src="${aurl(t.cfg.asset)}" alt="${t.cfg.line || ''}" loading="lazy">` : html`<div class="slot empty"><span class="slot-label">Add a picture in the tile settings.</span></div>`}</div><div class="t2-split-txt"><p class="pre">${t.cfg.body || ''}</p><div class="row">${lines(t.cfg.items).map((x) => lk(x))}</div></div></div>` },
  gallery: { l: 'Gallery', g: G1, d: 'A grid of pictures, each opening full size. Captions are optional.', w: 12,
    f: ['items'], fl: { items: 'Pictures' }, h: 'picture id | caption (use Add picture to fill this in)', upLine: (id) => `${id} | `,
    render: (t) => { const pics = lines(t.cfg.items).filter((x) => ASSET_RE.test(x[0])); return pics.length ? html`<div class="t2-gallery">${pics.map((x) => html`<figure><a href="${aurl(x[0])}" target="_blank" rel="noopener"><img src="${aurl(x[0])}" alt="${x[1] || ''}" loading="lazy"><span class="sr">, opens full size in a new tab</span></a>${x[1] ? html`<figcaption>${x[1]}</figcaption>` : ''}</figure>`)}</div>` : empty('No pictures yet. Add them in the tile settings.'); } },
  video: { l: 'Video', g: G1, d: 'A trailer or how-to video from YouTube or Vimeo. Nothing loads from them until someone presses play.', w: 8,
    f: ['url', 'asset', 'line'], fl: { url: 'YouTube or Vimeo address', asset: 'Poster picture (optional)', line: 'What the video is about' },
    render: (t) => { const v = videoOf(t.cfg.url); if (!v) return empty('Add a YouTube or Vimeo address in the tile settings.'); return html`<div class="t2-video" data-video="${t.id}" ${raw(t.cfg.asset ? `style="background-image:url('${aurl(t.cfg.asset)}')"` : '')}><button type="button" class="t2-play" data-act="t2play" data-src="${v.src}" data-title="${t.cfg.line || t.title}" ${named('Play: ' + (t.cfg.line || t.title))}>${icon('play', 34)}</button><div class="sub t2-vnote">Plays from ${v.kind === 'youtube' ? 'YouTube' : 'Vimeo'}.</div></div>`; } },
  features: { l: 'Feature grid', g: G1, d: 'Two to six points, each with a Lyrian symbol, a title and a line.', w: 12,
    f: ['items'], h: 'Title | Line | symbol name (optional, e.g. roll, compendium, guide)',
    render: (t) => html`<div class="t2-feat">${lines(t.cfg.items).slice(0, 6).map((x) => html`<div class="t2-feat-i"><span class="t2-feat-ic">${icon(x[2] || 'check', 26)}</span><b>${x[0]}</b><p class="sub">${x[1] || ''}</p></div>`)}</div>` },
  divider: { l: 'Divider', g: G1, d: 'An engraved rule between parts of a page.', w: 12, style: 'plain', noHead: true, f: ['pick'], fl: { pick: 'Style' }, opts: { diamond: 'Diamond', line: 'Plain line', knot: 'Knot' },
    render: (t) => html`<div class="t2-div ${t.cfg.pick || 'diamond'}" role="separator"><span></span>${(t.cfg.pick || 'diamond') !== 'line' ? html`<i aria-hidden="true"></i><span></span>` : ''}</div>` },
  tabs: { l: 'Tabs', g: G1, d: 'Several panels in one spot, switched by tabs. Keeps long pages short.', w: 12, f: ['items'], h: 'Tab label | Text for that tab',
    render: (t) => { const L = lines(t.cfg.items).slice(0, 8); if (!L.length) return empty('Add tabs in the tile settings.'); return html`<div class="t2-tabs" data-tabs="${t.id}"><div role="tablist" class="t2-tablist">${L.map((x, i) => html`<button type="button" role="tab" id="tb-${t.id}-${i}" aria-controls="tp-${t.id}-${i}" aria-selected="${i === 0}" tabindex="${i ? -1 : 0}" data-act="t2tab" data-i="${i}">${x[0]}</button>`)}</div>${L.map((x, i) => html`<div role="tabpanel" id="tp-${t.id}-${i}" aria-labelledby="tb-${t.id}-${i}" class="pre" ${raw(i ? 'hidden' : '')}>${x.slice(1).join(' | ')}</div>`)}</div>`; } },
  toc: { l: 'On this page', g: G1, d: 'Jump links built from the page’s section bands (or its tiles when it has none).', w: 3, f: [],
    render: (t, d, o) => { const secs = ((o && o.sections) || []).filter((s) => !s.page && s.name); const items = secs.length ? secs.map((s) => ({ id: s.id, label: s.name })) : ((o && o.tiles) || []).filter((x) => x.id !== t.id && x.title && !['divider', 'announce', 'status', 'toc'].includes(x.type)).map((x) => ({ id: 'x-' + x.id, label: x.title })); return items.length ? html`<nav class="t2-toc" aria-label="${t.title}">${items.map((x) => html`<button type="button" class="t2-toc-l" data-act="t2toc" data-to="${x.id}">${x.label}</button>`)}</nav>` : empty('Add section bands or tiles to this page and they show here.'); } },
  callout: { l: 'Callout', g: G1, d: 'An info, tip or warning box. Always shows a word and a symbol, never colour alone.', w: 12, f: ['pick', 'body'], fl: { pick: 'Kind', body: 'Text' }, opts: { info: 'Info', tip: 'Tip', warn: 'Warning' },
    render: (t) => { const k = t.cfg.pick || 'info'; return html`<div class="t2-callout ${k}" role="note"><span class="t2-callout-k">${icon({ warn: 'report', tip: 'guide' }[k] || 'locate', 20)}<b>${{ info: 'Info', tip: 'Tip', warn: 'Warning' }[k]}</b></span><p class="pre">${t.cfg.body || ''}</p></div>`; } },
  columns: { l: 'Columns', g: G1, d: 'Two to four text columns side by side. They stack on phones.', w: 12, f: ['items'], h: 'Heading | Text',
    render: (t) => { const L = lines(t.cfg.items).slice(0, 4); return html`<div class="t2-cols c${Math.max(2, L.length)}">${L.map((x) => html`<div><h3>${x[0]}</h3><p class="pre">${x.slice(1).join(' | ')}</p></div>`)}</div>`; } },
  checklist: { l: 'Icon checklist', g: G1, d: 'Short points, each with a tick or a Lyrian symbol. Good for "what you get" lists.', w: 6, f: ['items'], h: 'Point | symbol name (optional)',
    render: (t) => html`<ul class="t2-check">${lines(t.cfg.items).map((x) => html`<li>${icon(x[1] || 'check', 18)}<span>${x[0]}</span></li>`)}</ul>` },
  table: { l: 'Comparison table', g: G1, d: 'Rows and columns typed like a spreadsheet. The first line is the header. Scrolls sideways on phones.', w: 12, f: ['items'], h: 'Header | Header | Header, then one row per line',
    render: (t) => { const L = lines(t.cfg.items); if (!L.length) return empty('Add rows in the tile settings.'); const [hd, ...rows] = L; return html`<div class="t2-tscroll" tabindex="0" role="region" aria-label="${t.title}"><table class="t2-table"><thead><tr>${hd.map((c) => html`<th scope="col">${c}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${r.map((c, i) => (i ? html`<td>${c}</td>` : html`<th scope="row">${c}</th>`))}</tr>`)}</tbody></table></div>`; } },
  announce: { l: 'Announcement bar', g: G1, d: 'A slim notice strip. Visitors can close it, and it can end on a date.', w: 12, style: 'plain', noHead: true, f: ['body', 'items', 'date'], fl: { body: 'Notice', items: 'Link (one line)', date: 'Stop showing it after' }, h: 'Label | https://... or #page',
    skip: (t, force) => !force && ((t.cfg.date && Date.parse(t.cfg.date) <= Date.now()) || store.get(`lyrian:ann:${t.id}`) === hash(t.cfg.body)),
    render: (t) => { const l = lines(t.cfg.items)[0]; return html`<div class="t2-ann" role="region" aria-label="${t.title}"><span class="grow">${t.cfg.body || t.title}</span>${l ? lk(l, 'pill sm') : ''}<button type="button" class="ib xs" data-act="t2dismiss" data-id="${t.id}" data-h="${hash(t.cfg.body)}" ${named('Close this notice')}>${icon('close', 14)}</button></div>`; } },
  slider: { l: 'Card slider', g: G1, d: 'A sideways-scrolling row of cards, each with a picture, title and link. Swipe on phones.', w: 12,
    f: ['items'], h: 'Title | Text | Link | picture id (use Add picture)', upLine: (id) => `Title | Text | #/home | ${id}`,
    render: (t) => { const L = lines(t.cfg.items); if (!L.length) return empty('Add cards in the tile settings.'); return html`<div class="t2-slider"><button type="button" class="ib sm" data-act="t2slide" data-d="-1" ${named('Earlier cards')}>${icon('prev')}</button><ul class="t2-track" tabindex="0" aria-label="${t.title}">${L.map((x) => html`<li class="t2-card">${ASSET_RE.test(x[3] || '') ? html`<img src="${aurl(x[3])}" alt="" loading="lazy">` : ''}<b>${x[0]}</b><p class="sub">${x[1] || ''}</p>${x[2] ? link(x[2], 'Open', 'pill sm') : ''}</li>`)}</ul><button type="button" class="ib sm" data-act="t2slide" data-d="1" ${named('Later cards')}>${icon('next')}</button></div>`; } },
  sitesearch: { l: 'Site search', g: G1, d: 'One search box across the rulebook, the compendium and the site’s pages.', w: 6, f: ['line'], fl: { line: 'Placeholder text' },
    render: (t) => html`<form class="t2-search" data-form="t2search" role="search"><label class="grow f"><span class="sr">Search the site</span><input type="search" name="q" minlength="2" maxlength="60" placeholder="${t.cfg.line || 'Search rules, monsters, pages'}"></label><button type="submit" class="ib gold sm" ${named('Search')}>${icon('locate')}</button></form><div class="row t2-chips"><a class="chip" href="#/rulebook">Rulebook</a><a class="chip" href="#/compendium">Compendium</a><a class="chip" href="#/faq">FAQ</a></div>` },
  panorama: { l: 'Panorama', g: G1, d: 'A very wide scenery picture that pans slowly. It stays still for anyone who turns on reduced motion.', w: 12, style: 'plain', noHead: true, f: ['asset', 'line'], fl: { line: 'What the scenery shows' },
    render: (t) => (t.cfg.asset ? html`<div class="t2-pano" role="img" aria-label="${t.cfg.line || t.title}" style="background-image:url('${aurl(t.cfg.asset)}')"></div>` : empty('Add a wide picture in the tile settings.')) },
  audio: { l: 'Audio player', g: G1, d: 'Plays a soundtrack or ambience sample (MP3, Ogg or WAV). Never plays on its own.', w: 6, f: ['asset', 'line'], fl: { asset: 'Sound file', line: 'Track name' },
    render: (t) => (t.cfg.asset ? html`<figure class="t2-audio"><figcaption><b>${t.cfg.line || 'Track'}</b></figcaption><audio controls preload="none" src="${aurl(t.cfg.asset)}"></audio></figure>` : empty('Add a sound file in the tile settings.')) },
  embed: { l: 'Approved embed', g: G1, d: 'A Twitch stream or a Discord server widget. Other sites cannot be embedded.', w: 6, f: ['url'], fl: { url: 'Twitch channel or Discord widget address' },
    render: (t) => { const e = embedOf(t.cfg.url); if (!e) return empty('Add a Twitch channel (https://twitch.tv/name) or a Discord widget address.'); return html`<div class="t2-embed ${e.kind}" data-embed-box="${t.id}"><button type="button" class="pill" data-act="t2embed" data-src="${e.src}" data-title="${t.title}">Load ${e.kind === 'twitch' ? 'the Twitch stream' : 'the Discord widget'}</button><div class="sub">Loads from ${e.kind === 'twitch' ? 'Twitch' : 'Discord'} when you choose.</div></div>`; } },

  // ---------------- Lyrian ----------------
  quote: { l: 'Lore quote', g: G2, d: 'A large pull quote from the lore, with its source.', w: 8, f: ['body', 'line'], fl: { body: 'Quote', line: 'Source' },
    render: (t) => html`<figure class="t2-quote"><blockquote class="pre">${t.cfg.body || ''}</blockquote>${t.cfg.line ? html`<figcaption>${t.cfg.line}</figcaption>` : ''}</figure>` },
  ruleexcerpt: { l: 'Rulebook excerpt', g: G2, d: 'One rulebook section in its official words, never shortened, with a link to it in the rulebook.', w: 6, f: ['line'], fl: { line: 'Rulebook section (its title or anchor)' },
    load: async (_s, tiles) => {
      let toc = null; const byTile = {};
      await Promise.all(tiles.map(async (t) => {
        const want = String(t.cfg.line || '').trim(); if (!want) return;
        let anchor = want.toLowerCase().replace(/[^a-z0-9]/g, '-');
        try {
          toc = toc || await api.rulebook(); const hit = (toc.sections || []).find((s) => s.anchor === anchor || s.title.toLowerCase() === want.toLowerCase());
          if (hit) anchor = hit.anchor;
          byTile[t.id] = (await api.get('/api/rulebook/section/' + encodeURIComponent(anchor)));
        } catch { byTile[t.id] = { missing: true }; }
      }));
      return { byTile };
    },
    render: (t, d) => { const s = per(d, t); if (!s || s.missing || !s.section) return empty(t.cfg.line ? 'That rulebook section was not found. Check its title.' : 'Choose a rulebook section in the tile settings.'); const x = s.section; return html`<div class="t2-rule"><div class="sub">Official wording · version ${s.version || ''}</div><h3>${x.title}</h3>${x.blocks.map((b) => (b.t === 'h' ? html`<h4>${b.text}</h4>` : b.t === 'li' ? html`<p class="t2-li">• ${b.text}</p>` : html`<p class="pre">${b.text}</p>`))}${x.more ? html`<p class="sub">This section continues in the rulebook.</p>` : ''}<a class="pill sm" href="#/rulebook/${x.anchor}">Read in the rulebook</a></div>`; } },
  mappreview: { l: 'World map preview', g: G2, d: 'A view of the live world map, fog included, opening the full map.', w: 6, f: [],
    load: async () => api.get('/api/world-map').then((r) => ({ img: r.world && r.world.bgUrl, title: r.world && r.world.title, regions: (r.regions || []).length })).catch(() => ({})),
    render: (t, d) => (d && d.img ? html`<a class="t2-map" href="#/worldmap"><img src="${d.img}" alt="${(d.title || 'World map') + ', fog of unknown regions included'}" loading="lazy"><span class="pill sm">Open the world map</span></a><div class="sub">${d.regions || 0} known regions.</div>` : empty('The world map has no picture yet.', html`<a class="pill sm" href="#/worldmap">Open the world map</a>`)) },
  countdown: { l: 'Countdown', g: G2, d: 'Counts down to a release, event or rulebook update, then shows a message.', w: 6, f: ['date', 'line', 'body'], fl: { date: 'Counts down to', line: 'What it counts down to', body: 'Message once the time is reached' },
    render: (t) => { if (!t.cfg.date) return empty('Set the date and time in the tile settings.'); const r = remaining(t.cfg.date); return html`<div class="t2-count ${r ? '' : 'over'}"><div class="t2-count-n" data-countdown="${t.cfg.date}" role="timer" aria-label="Time left until ${fmtDate(t.cfg.date)}"><span><b data-u="d">${r ? r.d : 0}</b>days</span><span><b data-u="h">${r ? r.h : 0}</b>hours</span><span><b data-u="m">${r ? r.m : 0}</b>minutes</span></div><div class="sub">${t.cfg.line ? html`until <span>${t.cfg.line}</span> · ` : ''}${fmtDate(t.cfg.date)}</div><p class="t2-count-done pre">${t.cfg.body || 'It is here.'}</p></div>`; } },
  timeline: { l: 'Timeline', g: G2, d: 'Points in order, each with a title and a line. For lore history or the site roadmap.', w: 12, f: ['items'], h: 'When | Title | Line',
    render: (t) => html`<ol class="t2-time">${lines(t.cfg.items).map((x) => html`<li><span class="t2-time-w">${x[0]}</span><b>${x[1] || ''}</b><p class="sub">${x[2] || ''}</p></li>`)}</ol>` },
  community: { l: 'Community links', g: G2, d: 'Round symbol links to Discord, Patreon and the official sites.', w: 6, f: ['items'], h: 'Label | https://...',
    render: (t) => html`<div class="t2-comm">${lines(t.cfg.items).map((x) => html`<a class="ib lg" href="${x[1]}" target="_blank" rel="noopener noreferrer" ${named(x[0] + ', opens in a new tab')}>${icon(hostIcon(x[1]))}</a>`)}</div>` },
  monster: { l: 'Featured monster', g: G2, d: 'One monster with its tags. Leave the name blank and it changes every week.', w: 4, f: ['pick'], fl: { pick: 'Monster name (blank: a new one each week)' },
    load: async () => api.get('/api/compendium').then((r) => ({ all: r.entries || r.monsters || [] })).catch(() => ({ all: [] })),
    render: (t, d) => { const all = (d && d.all) || []; if (!all.length) return empty('The compendium is empty.'); const want = String(t.cfg.pick || '').toLowerCase(); const wk = Math.floor(Date.now() / 6048e5); const m = (want && all.find((x) => x.name.toLowerCase() === want)) || all[wk % all.length]; return html`<div class="t2-mon"><div class="t2-mon-em" aria-hidden="true">${icon('compendium', 30)}</div><div><b class="t2-mon-n">${m.name}</b><div class="row t2-chips">${[m.type, m.rank, m.danger && 'Danger ' + m.danger, m.region].filter(Boolean).map((c) => html`<span class="chip">${c}</span>`)}</div><a class="pill sm" href="#/compendium?q=${encodeURIComponent(m.name)}">Open its stat block</a></div></div>`; } },
  classes: { l: 'Class showcase', g: G2, d: 'Official classes, each opening its place in the rulebook. List names to show only some.', w: 12, f: ['items'], h: 'Class name (blank: every class)',
    load: async () => api.get('/api/official/classes').catch(() => ({ classes: [] })),
    render: (t, d) => { const want = lines(t.cfg.items).map((x) => x[0].toLowerCase()); const cl = ((d && d.classes) || []).filter((c) => !want.length || want.includes(c.name.toLowerCase())); const card = (c) => html`<a class="t2-class" href="#/rulebook?q=${encodeURIComponent(c.name)}"><span class="t2-feat-ic">${icon('expertise', 22)}</span><b>${c.name}</b><span class="sub">${[c.tier ? 'Tier ' + c.tier : '', ...(c.roles || [])].filter(Boolean).join(' · ')}</span></a>`;
      // Without a list of names, the first 12 show and the rest open on request (the official data has close to 200 classes).
      if (!want.length && cl.length > 12) return html`<div class="t2-classes">${cl.slice(0, 12).map(card)}</div><details class="t2-more"><summary>Show all ${cl.length} classes</summary><div class="t2-classes">${cl.slice(12).map(card)}</div></details>`;
      return cl.length ? html`<div class="t2-classes">${cl.map((c) => html`<a class="t2-class" href="#/rulebook?q=${encodeURIComponent(c.name)}"><span class="t2-feat-ic">${icon('expertise', 22)}</span><b>${c.name}</b><span class="sub">${[c.tier ? 'Tier ' + c.tier : '', ...(c.roles || [])].filter(Boolean).join(' · ')}</span></a>`)}</div>` : empty('No official classes are installed yet.'); } },
  region: { l: 'Region spotlight', g: G2, d: 'A region’s lore and its place on the world map, with monsters known to live there.', w: 6, f: ['pick'], fl: { pick: 'Region name' },
    load: async () => { const [w, c] = await Promise.all([api.get('/api/world-map').catch(() => ({})), api.get('/api/compendium').catch(() => ({}))]); return { regions: w.regions || [], mons: c.entries || c.monsters || [] }; },
    render: (t, d) => { const want = String(t.cfg.pick || '').toLowerCase(); const r = ((d && d.regions) || []).find((x) => x.name.toLowerCase() === want || x.slug === want); if (!r) return empty(want ? 'That region is not on the map, or it is still under fog.' : 'Choose a region in the tile settings.'); const mons = ((d && d.mons) || []).filter((m) => String(m.region || '').toLowerCase() === r.name.toLowerCase()).slice(0, 6); return html`<div class="t2-region">${r.bgUrl ? html`<img src="${r.bgUrl}" alt="Map of ${r.name}" loading="lazy">` : ''}<div><h3>${r.name}</h3><p class="pre">${r.description || ''}</p>${mons.length ? html`<div class="sub">Known to live here:</div><div class="row t2-chips">${mons.map((m) => html`<a class="chip" href="#/compendium?q=${encodeURIComponent(m.name)}">${m.name}</a>`)}</div>` : ''}<a class="pill sm" href="#/worldmap/${r.slug || r.id}">Open on the world map</a></div></div>`; } },
  tryroll: { l: 'Try a roll', g: G2, d: 'Try the table’s basic attacks. The server rolls them, so the results are real.', w: 4, f: [],
    render: (t) => html`<div class="t2-roll" data-rollbox="${t.id}"><div class="row">${[['light', 'Light'], ['heavy', 'Heavy'], ['precise', 'Precise']].map(([k, l]) => html`<button type="button" class="pill" data-act="t2roll" data-move="${k}">${l}</button>`)}</div><div class="t2-roll-out" aria-live="polite" data-out></div></div>` },
  memorial: { l: 'Fallen memorial', g: G2, d: 'Fallen characters whose players chose to share their memorial.', w: 6, f: [],
    load: async () => (signedIn() ? api.get('/api/world-map').then((r) => ({ items: r.memorials || [] })).catch(() => ({ items: [] })) : { items: [] }),
    render: (t, d) => { if (!signedIn()) return signInNote('the memorial'); const L = ((d && d.items) || []).slice().sort((a, b) => String(b.diedAt).localeCompare(String(a.diedAt))).slice(0, 6); return L.length ? html`<ul class="t2-mem">${L.map((m) => html`<li><b>${m.name}</b><span class="sub">${[m.owner && m.owner.displayName, m.locationLabel, m.diedAt && fmtDate(m.diedAt)].filter(Boolean).join(' · ')}</span></li>`)}</ul><a class="pill sm" href="#/worldmap">Visit the memorials on the map</a>` : empty('No memorials are shared yet.'); } },
  watch: { l: 'Watch a live table', g: G2, d: 'Public games in session that allow spectators, with a button to watch or ask to watch.', w: 6, f: [],
    load: async () => api.games({ vis: 'public', limit: 30 }).then((r) => ({ items: (r.games || []).filter((g) => g.session && g.session !== 'off' && g.spectate && g.spectate !== 'off' && !g.me) })).catch(() => ({ items: [] })),
    render: (t, d) => { const L = ((d && d.items) || []).slice(0, 6); if (!L.length) return empty('No public table is in session right now.'); return html`${L.map((g) => html`<div class="row t2-watch"><span class="chip live">${g.session === 'paused' ? 'paused' : 'live'}</span><div class="grow"><b>${g.name}</b><div class="sub">GM ${g.gm && g.gm.displayName}</div></div>${!signedIn() ? html`<a class="pill sm" href="#/signin">Sign in to watch</a>` : g.spectateStatus === 'pending' ? html`<span class="chip">Asked</span>` : g.spectateStatus === 'approved' ? html`<a class="pill sm" href="#/room/${g.id}">Watch</a>` : html`<button type="button" class="pill sm" data-act="t2spectate" data-id="${g.id}">${g.spectate === 'open' ? 'Watch' : 'Ask to watch'}</button>`}</div>`)}`; } },

  // ---------------- For players ----------------
  continue: { l: 'Continue where you left off', g: G3, d: 'The visitor’s last table, character and rulebook chapter, one click to go back.', w: 6, f: [],
    load: async () => { if (!signedIn()) return {}; const [g, c] = await Promise.all([api.games({ mine: 1, limit: 5 }).catch(() => ({})), api.get('/api/characters').catch(() => ({}))]); let rule = null; try { rule = JSON.parse(store.get('lyrian:lastRule') || 'null'); } catch { rule = null; } return { game: (g.games || []).find((x) => x.me && x.me.role !== 'spectator'), char: (c.characters || [])[0], rule }; },
    render: (t, d) => { if (!signedIn()) return signInNote('where you left off'); const x = d || {}; const rows = [x.game && html`<div class="row"><span class="chip">Table</span><b class="grow">${x.game.name}</b><a class="pill sm gold" href="${x.game.session && x.game.session !== 'off' ? '#/table/' + x.game.id : '#/room/' + x.game.id}">${x.game.session && x.game.session !== 'off' ? 'Rejoin' : 'Open'}</a></div>`, x.char && html`<div class="row"><span class="chip">Character</span><b class="grow">${x.char.name}</b><a class="pill sm" href="#/sheet/${x.char.id}">Open</a></div>`, x.rule && x.rule.anchor && html`<div class="row"><span class="chip">Rulebook</span><b class="grow">${x.rule.title}</b><a class="pill sm" href="#/rulebook/${x.rule.anchor}">Open</a></div>`].filter(Boolean); return rows.length ? rows : empty('Nothing to go back to yet. Pick a table or make a character to start.'); } },
  startchar: { l: 'Start a character', g: G3, d: 'Two ways in: build a new character, or import a file from the official builder.', w: 6, f: ['body'], fl: { body: 'Line above the buttons (optional)' },
    render: (t) => html`${t.cfg.body ? html`<p class="pre">${t.cfg.body}</p>` : ''}<div class="t2-start"><a class="t2-start-o" href="#/create"><b>Build new</b><span class="sub">Open the character builder.</span></a><a class="t2-start-o" href="#/characters"><b>Import</b><span class="sub">Bring the file from the official builder.</span></a></div>` },
  supportus: { l: 'Support the project', g: G3, d: 'Links the official Patreon and lists only what support really unlocks.', w: 6, f: ['body', 'items'], fl: { body: 'Line about support', items: 'What support unlocks' }, h: 'One real perk per line',
    render: (t) => { const perks = lines(t.cfg.items).length ? lines(t.cfg.items).map((x) => x[0]) : ['More character slots', 'More campaign storage']; return html`<p class="pre">${t.cfg.body || "Support Angel's Sword on Patreon."}</p><ul class="t2-check">${perks.map((p) => html`<li>${icon('check', 18)}<span>${p}</span></li>`)}</ul><div class="row">${link(PATREON_URL, 'Support on Patreon', 'pill gold')}<span class="sub">Nothing is deleted if your support ends.</span></div>`; } },
  glossary: { l: 'Rules glossary', g: G3, d: 'An A to Z of the official game terms in their official words, each with a way into the rulebook.', w: 6, f: [],
    load: async () => api.get('/api/official/keywords').then((r) => ({ items: (r.keywords || []).slice().sort((a, b) => a.name.localeCompare(b.name)), version: r.version })).catch(() => ({ items: [] })),
    render: (t, d) => { const L = (d && d.items) || []; if (!L.length) return empty('No official keywords are installed yet.'); const letters = [...new Set(L.map((k) => k.name[0].toUpperCase()))]; return html`<div class="t2-gloss" data-gloss="${t.id}"><div class="row t2-letters" role="group" aria-label="Show terms starting with">${html`<button type="button" class="chip on" data-act="t2letter" data-l="">All</button>`}${letters.map((l) => html`<button type="button" class="chip" data-act="t2letter" data-l="${l}">${l}</button>`)}</div><div class="t2-gloss-l">${L.map((k) => html`<details data-l="${k.name[0].toUpperCase()}"><summary>${k.name}</summary><p class="pre">${k.text}</p><a class="pill sm" href="#/rulebook?q=${encodeURIComponent(k.name)}">Find it in the rulebook</a></details>`)}</div></div>`; } },
  onboard: { l: 'Onboarding', g: G3, d: 'A first-steps checklist for new accounts. It hides itself once every step is done.', w: 6, f: [],
    load: async () => (signedIn() ? Promise.all([api.get('/api/me/next').catch(() => ({})), api.get('/api/me/onboarding').catch(() => ({}))]).then(([n, o]) => ({ journey: n.journey, extra: o.items || [] })) : {}),
    skip: (t, force, d) => !force && signedIn() && d && !d.journey && (d.extra || []).every((x) => x.done),
    render: (t, d) => { const NAMES = { signin: ['Sign in', '#/signin'], character: ['Make a character', '#/create'], table: ['Join or start a table', '#/games'], ready: ['Mark yourself ready in a game room', '#/games'], enter: ['Enter the table', '#/games'] }; const steps = signedIn() ? [...((d && d.journey && d.journey.steps) || []).map((s) => ({ label: NAMES[s.key][0], href: NAMES[s.key][1], done: s.done })), ...((d && d.extra) || []).map((x) => ({ label: x.label, href: x.href, done: x.done }))] : [{ label: 'Sign in', href: '#/signin', done: false }, { label: 'Make a character', href: '#/create', done: false }, { label: 'Join or start a table', href: '#/games', done: false }]; const n = steps.filter((s) => s.done).length; return html`<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${steps.length}" aria-valuenow="${n}" aria-label="${n} of ${steps.length} steps done"><div style="width:${steps.length ? Math.round((100 * n) / steps.length) : 0}%"></div></div><ul class="t2-check t2-onb">${steps.map((s) => html`<li class="${s.done ? 'done' : ''}">${icon(s.done ? 'check' : 'unmet', 18)}${s.done ? html`<s>${s.label}</s>` : html`<a href="${s.href}">${s.label}</a>`}</li>`)}</ul>`; } },

  // ---------------- Community and site ----------------
  poll: { l: 'Poll', g: G4, d: 'A quick vote, one per account. Results show after voting or when it closes.', w: 4, f: ['items', 'date'], fl: { items: 'Options (2 to 8)', date: 'Closes at (optional)' }, h: 'One option per line',
    load: async (scope) => (scope && scope.pageKey ? api.get('/api/site-polls/' + encodeURIComponent(scope.pageKey), scope.preview ? { preview: 1 } : undefined).then((r) => ({ byTile: r.polls || {} })).catch(() => ({ byTile: {} })) : { byTile: {} }),
    render: (t, d) => { const p = per(d, t); const opts = p ? p.options : lines(t.cfg.items).map((x) => x[0]); if (opts.length < 2) return empty('Add at least two options in the tile settings.'); const show = p && p.counts && (p.closed || (p.mine !== null && p.mine !== undefined) || !signedIn()); return html`<div class="t2-poll" data-poll="${t.id}">${opts.map((o, i) => (show ? html`<div class="t2-poll-r ${p.mine === i ? 'mine' : ''}"><span class="grow">${o}${p.mine === i ? html` <span class="sub">(your vote)</span>` : ''}</span><span class="t2-poll-b" aria-hidden="true"><i style="width:${p.total ? Math.round((100 * p.counts[i]) / p.total) : 0}%"></i></span><b>${p.total ? Math.round((100 * p.counts[i]) / p.total) : 0}%</b></div>` : html`<button type="button" class="pill t2-poll-o" data-act="t2vote" data-tile="${t.id}" data-i="${i}" ${raw(!signedIn() || (p && p.closed) ? 'disabled' : '')}>${o}</button>`))}<div class="sub">${p && p.closed ? 'This poll has closed.' : !signedIn() ? 'Sign in to vote.' : p && p.mine !== null && p.mine !== undefined ? 'You can change your vote until it closes.' : ''}${p && p.closesAt && !p.closed ? ' Closes ' + fmtDate(p.closesAt) + '.' : ''}${show ? ` ${p.total} vote${p.total === 1 ? '' : 's'}.` : ''}</div></div>`; } },
  recap: { l: 'Session recap', g: G4, d: 'The GM’s summary of the last session of each of your games. Only that table’s members see it.', w: 6, f: [],
    load: async () => { if (!signedIn()) return { items: [] }; try { const g = ((await api.games({ mine: 1, limit: 6 })).games || []).filter((x) => x.me && x.me.role !== 'spectator').slice(0, 3); const all = await Promise.all(g.map((x) => api.get('/api/games/' + encodeURIComponent(x.id) + '/recaps').then((r) => ((r.recaps || [])[0] ? { game: x, recap: r.recaps[0] } : null)).catch(() => null))); return { items: all.filter(Boolean) }; } catch { return { items: [] }; } },
    render: (t, d) => { if (!signedIn()) return signInNote('your session recaps'); const L = (d && d.items) || []; return L.length ? L.map((x) => html`<details class="tl-faq"><summary><span class="chip">${x.game.name}</span> Session ${x.recap.n}</summary><p class="pre">${x.recap.text}</p><a class="pill sm" href="#/room/${x.game.id}">Open the game room</a></details>`) : empty('No recaps yet. Your GM posts them after a session.'); } },
  expositions: { l: 'Premade expositions', g: G4, d: 'Expositions staff approved for new GMs. A GM can load one into a table as a hidden handout.', w: 6, f: [],
    load: async () => { const [c, g] = await Promise.all([api.get('/api/content').catch(() => ({})), signedIn() ? api.games({ mine: 1, limit: 20 }).catch(() => ({})) : {}]); return { items: (c.records || []).filter((r) => r.kind === 'Exposition'), mine: ((g && g.games) || []).filter((x) => x.me && x.me.role === 'gm') }; },
    render: (t, d) => { const L = (d && d.items) || []; if (!L.length) return empty('Staff have not added premade expositions yet.'); const mine = (d && d.mine) || []; return L.map((x) => html`<details class="tl-faq"><summary>${x.name}</summary><p class="pre">${x.text}</p>${mine.length ? html`<div class="row"><label class="f"><span class="sr">Load into which table</span><select data-exgame="${x.id}">${mine.map((g) => html`<option value="${g.id}">${g.name}</option>`)}</select></label><button type="button" class="pill sm gold" data-act="t2exload" data-id="${x.id}">Load as a hidden handout</button></div>` : signedIn() ? html`<div class="sub">Start a game to load this into it.</div>` : ''}</details>`); } },
  hbshowcase: { l: 'Homebrew showcase', g: G4, d: 'Homebrew staff approved. Always labelled Homebrew and kept apart from official content.', w: 6, f: [],
    load: async () => api.get('/api/compendium/approved').then((r) => ({ items: r.entries || [] })).catch(() => ({ items: [] })),
    render: (t, d) => { const L = ((d && d.items) || []).slice(0, 8); return L.length ? html`<ul class="t2-hb">${L.map((x) => html`<li><span class="chip hb">Homebrew</span><b>${x.name}</b><span class="sub">${[x.kind, x.region].filter(Boolean).join(' · ')}</span></li>`)}</ul><a class="pill sm" href="#/homebrew">Open homebrew</a>` : empty('No homebrew has been approved yet.'); } },
  status: { l: 'Site status', g: G4, d: 'A maintenance or outage notice staff switch on. Shows nothing while the switch is off.', w: 12, style: 'plain', noHead: true, f: ['flag', 'pick', 'body', 'date'], fl: { flag: 'Show the notice', pick: 'Kind', body: 'Notice', date: 'When (optional)' }, opts: { maint: 'Planned maintenance', outage: 'Something is down', info: 'Information' },
    skip: (t, force) => !force && !t.cfg.flag,
    render: (t) => { const k = t.cfg.pick || 'maint'; return html`<div class="t2-status ${k} ${t.cfg.flag ? '' : 'off'}" role="status">${icon({ outage: 'report', maint: 'schedule' }[k] || 'locate', 20)}<b>${{ maint: 'Planned maintenance', outage: 'Something is down', info: 'Information' }[k]}</b><span class="grow"><span>${t.cfg.body || ''}</span>${t.cfg.date ? ' · ' + fmtDate(t.cfg.date) : ''}</span>${t.cfg.flag ? '' : html`<span class="chip">Switched off: visitors see nothing</span>`}</div>`; } },
};

/** Click, submit and change handlers for the tiles above. reload() repaints the tiles with fresh data. */
export function tileEvents2(reload) {
  return {
    click: {
      t2play(el) { const box = el.closest('.t2-video'); if (!box) return; box.innerHTML = `<iframe src="${el.dataset.src}" title="${el.dataset.title.replace(/"/g, '&quot;')}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe>`; },
      t2embed(el) { const box = el.closest('.t2-embed'); if (!box) return; box.innerHTML = `<iframe src="${el.dataset.src}" title="${el.dataset.title.replace(/"/g, '&quot;')}" sandbox="allow-scripts allow-same-origin allow-popups" loading="lazy"></iframe>`; },
      t2tab(el) {
        const box = el.closest('.t2-tabs'); const i = el.dataset.i;
        box.querySelectorAll('[role=tab]').forEach((b) => { const on = b.dataset.i === i; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
        box.querySelectorAll('[role=tabpanel]').forEach((p, j) => { p.hidden = String(j) !== i; });
      },
      t2toc(el) { const to = el.dataset.to; const target = document.querySelector(`[data-sec="${to}"], [data-tile="${to}"], [data-tid="${to}"]`); if (target) target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); },
      t2dismiss(el) { store.set(`lyrian:ann:${el.dataset.id}`, el.dataset.h); const cell = el.closest('.tile-cell') || el.closest('[data-tile]'); if (cell) { cell.hidden = true; cell.style.display = 'none'; } },
      t2slide(el) { const tr = el.parentElement.querySelector('.t2-track'); if (tr) tr.scrollBy({ left: Number(el.dataset.d) * tr.clientWidth * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); },
      async t2roll(el) {
        const out = el.closest('[data-rollbox]').querySelector('[data-out]');
        try { const r = await api.post('/api/dice/try', { move: el.dataset.move }); out.innerHTML = ''; out.append(Object.assign(document.createElement('b'), { textContent: r.name }), document.createElement('br'), `To hit: ${r.accuracy.text}`, document.createElement('br'), `Damage: ${r.damage.text}`, Object.assign(document.createElement('div'), { className: 'sub', textContent: r.note })); }
        catch (e) { out.textContent = e.message; }
      },
      t2letter(el) { const box = el.closest('.t2-gloss'); const l = el.dataset.l; box.querySelectorAll('[data-act=t2letter]').forEach((b) => b.classList.toggle('on', b === el)); box.querySelectorAll('details[data-l]').forEach((x) => { x.hidden = !!l && x.dataset.l !== l; }); },
      async t2vote(el) {
        const pageKey = page.key; if (!pageKey) return;
        try { await api.post(`/api/site-polls/${encodeURIComponent(pageKey)}/${encodeURIComponent(el.dataset.tile)}/vote`, { option: Number(el.dataset.i) }); reload(); }
        catch (e) { (await import('./ui.js')).toast(e.message, 'error'); }
      },
      async t2spectate(el) { try { await api.post('/api/games/' + encodeURIComponent(el.dataset.id) + '/spectate'); reload(); } catch (e) { (await import('./ui.js')).toast(e.message, 'error'); } },
      async t2exload(el) {
        const sel = document.querySelector(`[data-exgame="${el.dataset.id}"]`); if (!sel) return;
        try {
          const c = await api.get('/api/content'); const x = (c.records || []).find((r) => r.id === el.dataset.id); if (!x) return;
          await api.post('/api/games/' + encodeURIComponent(sel.value) + '/handouts', { title: x.name.slice(0, 80), text: x.text.slice(0, 4000) });
          (await import('./ui.js')).toast(`Loaded "${x.name}" into ${sel.options[sel.selectedIndex].text} as a hidden handout. Reveal it from the table when you are ready.`);
        } catch (e) { (await import('./ui.js')).toast(e.message, 'error'); }
      },
    },
    submit: {
      async t2search(f) { const q = String(new FormData(f).get('q') || '').trim(); if (q.length < 2) return; (await import('./router.js')).navigate('/search?q=' + encodeURIComponent(q)); },
    },
  };
}
void user;
