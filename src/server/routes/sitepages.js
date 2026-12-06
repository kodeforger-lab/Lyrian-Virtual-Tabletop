// v0.3.11 web editor: pages staff create and remove, the site menu (draft and live), site polls, and the small read-only
// feeds the new tiles need (a rulebook section in its official words, the class list, a dice demo).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { v } from '../lib/validate.js';
import { E } from '../lib/http.js';
import { iso, parseJson, jstr } from '../lib/util.js';
import { audit } from '../common.js';
import * as D from '../defaults.js';
import { normalizeDoc } from './site.js';
import { official, activeVersion, copyDir } from '../data/official.js';
import { basicMoves } from '../basics.js';
import { roll, describe } from '../dice.js';

const BUILTIN = new Set(D.NAV_DEFAULT.map((n) => n.route));
const blankDoc = () => normalizeDoc({});

// Starter layouts for a new page. Each tile id gets the page's slug so two pages never share ids.
const STARTERS = {
  guide: (slug, title) => ({ tiles: [
    { id: `${slug}-hero`, type: 'hero', title, style: 'plain', aud: 'all', span: 12, cfg: { body: 'One line about what this page is for.', items: '' } },
    { id: `${slug}-steps`, type: 'steps', title: 'Step by step', style: 'card', aud: 'all', span: 12, cfg: { items: 'First step | What to do.\nSecond step | What to do next.\nThird step | How to finish.' } },
    { id: `${slug}-faq`, type: 'faq', title: 'Questions', style: 'card', aud: 'all', span: 12, cfg: { items: 'A common question? | Its answer.' } },
  ] }),
  article: (slug, title) => ({ tiles: [
    { id: `${slug}-hero`, type: 'hero', title, style: 'plain', aud: 'all', span: 12, cfg: { body: '', items: '' } },
    { id: `${slug}-cols`, type: 'columns', title: 'Overview', style: 'plain', aud: 'all', span: 12, cfg: { items: 'Heading | A paragraph.\nHeading | A paragraph.' } },
  ] }),
  landing: (slug, title) => ({ tiles: [
    { id: `${slug}-hero`, type: 'hero', title, style: 'plain', aud: 'all', span: 12, cfg: { body: 'A short line that invites people in.', items: 'Get started | #/games' } },
    { id: `${slug}-feat`, type: 'features', title: 'What you will find', style: 'plain', aud: 'all', span: 12, cfg: { items: 'Point | One line.\nPoint | One line.\nPoint | One line.' } },
    { id: `${slug}-cta`, type: 'cta', title: 'Ready?', style: 'hi', aud: 'all', span: 12, cfg: { body: 'Find a table and start playing.', items: 'Find a table | #/games' } },
  ] }),
};

// Gives every tile a new id (and rewrites the layout to match) when a page is copied.
function copyDoc(doc, slug) {
  const d = normalizeDoc(doc); const map = new Map(); const sfx = crypto.randomBytes(2).toString('hex');
  for (const t of d.tiles) { const nid = `${String(t.id).slice(0, 40)}-${slug.slice(0, 8)}${sfx}`; map.set(t.id, nid); map.set(`x-${t.id}`, `x-${nid}`); }
  const mk = (x) => (map.has(x) ? map.get(x) : x);
  const lay = (l) => ({ order: l.order.map(mk), hide: l.hide.map(mk), span: Object.fromEntries(Object.entries(l.span).map(([k, x]) => [mk(k), x])), rows: Object.fromEntries(Object.entries(l.rows).map(([k, x]) => [mk(k), x])), start: Object.fromEntries(Object.entries(l.start).map(([k, x]) => [mk(k), x])), off: Object.fromEntries(Object.entries(l.off || {}).map(([k, x]) => [mk(k), x])) });
  return { blocks: d.blocks, sections: d.sections, tiles: d.tiles.map((t) => ({ ...t, id: map.get(t.id) })), layout: { desktop: lay(d.layout.desktop), tablet: lay(d.layout.tablet), phone: lay(d.layout.phone) } };
}

// The official rulebook is one long HTML string. A section is its heading and everything up to the next heading of the same or a higher level,
// turned into plain blocks WORD FOR WORD (tags dropped, entities decoded). Never summarised: this is the book of truth for the game.
const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const plain = (h) => String(h).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENT[m]).replace(/[ \t]+/g, ' ').trim();
let rbCache = { v: null, html: '' };
function rulebookHtml() {
  const ver = activeVersion(); if (!ver) return '';
  if (rbCache.v === ver) return rbCache.html;
  let html = '';
  try { html = [].concat(JSON.parse(fs.readFileSync(path.join(copyDir(ver), 'clean/rulebook.json'), 'utf8'))).map((r) => String(r.content || '')).join('\n'); } catch { html = ''; }
  rbCache = { v: ver, html };
  return html;
}
export function rulebookSection(anchor) {
  const html = rulebookHtml(); if (!html) return null;
  const re = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi; const heads = []; let m;
  while ((m = re.exec(html))) heads.push({ level: Number(m[1]), inner: m[2], start: m.index, end: re.lastIndex });
  const i = heads.findIndex((h) => h.inner.trim().toLowerCase().replace(/[^a-z0-9]/g, '-') === anchor);
  if (i < 0) return null;
  const h = heads[i]; const next = heads.slice(i + 1).find((x) => x.level <= h.level);
  const body = html.slice(h.end, next ? next.start : html.length);
  const blocks = [];
  const bre = /<(h[1-6]|p|li|td|th|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi; let b;
  while ((b = bre.exec(body))) { const t = plain(b[2]); if (t) blocks.push({ t: b[1][0] === 'h' ? 'h' : b[1] === 'li' ? 'li' : 'p', text: t }); }
  if (!blocks.length) { const t = plain(body); if (t) blocks.push({ t: 'p', text: t }); }
  return { title: plain(h.inner), anchor, level: h.level, blocks: blocks.slice(0, 80), more: blocks.length > 80 };
}

export function register(app) {
  const r = app.router; const db = app.db; const now = () => app.clock.now();
  const { navLive, navDraft } = app.navStore;
  const isStaff = (u) => !!(u && u.staff);
  const custom = (slug) => db.get('SELECT * FROM custom_pages WHERE slug = ?', slug);
  const activeCustom = () => db.all("SELECT c.*, p.version, p.draft IS NOT NULL AS has_draft FROM custom_pages c LEFT JOIN pages p ON p.key = 'p-' || c.slug WHERE c.status = 'active' ORDER BY c.created_at");

  // ---------- site menu ----------
  const validRoute = (route) => BUILTIN.has(route) || (route.startsWith('p/') && (() => { const c = custom(route.slice(2)); return !!(c && c.status === 'active'); })());
  /** The menu a visitor gets. preview (editor) keeps hidden entries and unpublished pages, marked. */
  app.navFor = (nav, user, preview = false) => {
    const stored = nav && Array.isArray(nav.items) ? nav.items : D.NAV_DEFAULT;
    const seen = new Set(); const out = [];
    for (const it of stored) { if (!it || seen.has(it.route) || !validRoute(it.route)) continue; seen.add(it.route); out.push({ route: it.route, label: it.label, group: it.group || '', hidden: !!it.hidden && it.route !== 'home' }); }
    for (const d of D.NAV_DEFAULT) if (!seen.has(d.route)) out.push({ ...d, hidden: false });
    const pages = new Map(activeCustom().map((c) => [c.slug, c]));
    return out.map((it) => {
      if (!it.route.startsWith('p/')) return it;
      const c = pages.get(it.route.slice(2)); return { ...it, aud: c.aud, live: (c.version || 0) >= 1 };
    }).filter((it) => preview || (!it.hidden && (!it.route.startsWith('p/') || (it.live && (it.aud !== 'in' || user)))));
  };
  app.customPagesFor = (user) => activeCustom().filter((c) => isStaff(user) || (c.version || 0) >= 1)
    .map((c) => ({ slug: c.slug, title: c.title, aud: c.aud, live: (c.version || 0) >= 1 }))
    .concat(db.all("SELECT slug, redirect_to FROM custom_pages WHERE status = 'removed' AND redirect_to IS NOT NULL").map((c) => ({ slug: c.slug, removed: true, redirect: c.redirect_to })));

  const navItem = v.obj({ route: v.str({ min: 1, max: 60 }), label: v.str({ min: 1, max: 40 }), group: v.oneOf(D.NAV_GROUPS), hidden: v.opt(v.bool()) });
  const checkNav = (items) => {
    const seen = new Set();
    for (const [i, it] of items.entries()) {
      if (!validRoute(it.route)) throw E.badRequest(`Unknown page in the menu: ${it.route}`, [{ field: `items.${i}.route`, message: 'must be a page' }]);
      if (seen.has(it.route)) throw E.badRequest('Each page can be in the menu once.', [{ field: `items.${i}.route`, message: 'duplicate' }]);
      if (it.route === 'home' && it.hidden) throw E.badRequest('Home cannot be hidden.', [{ field: `items.${i}.hidden`, message: 'home stays in the menu' }]);
      seen.add(it.route);
    }
  };
  const putNavDraft = (items) => db.run("INSERT INTO site_kv (key, value, version, updated_at) VALUES ('nav_draft', ?, 1, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", jstr({ items }), now());
  const navBase = () => app.navFor(navDraft() || navLive(), null, true).map(({ route, label, group, hidden }) => ({ route, label, group, hidden }));
  const available = () => D.NAV_DEFAULT.map((d) => ({ route: d.route, title: d.label, builtIn: true })).concat(activeCustom().map((c) => ({ route: `p/${c.slug}`, title: c.title, builtIn: false, live: (c.version || 0) >= 1 })));

  r.get('/api/nav', { auth: 'guest' }, (ctx) => ({ items: app.navFor(navLive(), ctx.user) }));
  r.get('/api/nav/draft', { auth: 'staff' }, (ctx) => ({ draft: navDraft(), items: app.navFor(navDraft() || navLive(), ctx.user, true), available: available() }));
  r.put('/api/nav/draft', { auth: 'editor', schema: v.obj({ items: v.arr(navItem, { min: 1, max: 60 }) }) }, (ctx) => {
    checkNav(ctx.body.items); putNavDraft(ctx.body.items);
    return { draft: navDraft(), items: app.navFor(navDraft(), ctx.user, true) };
  });
  r.del('/api/nav/draft', { auth: 'editor' }, () => { db.run("DELETE FROM site_kv WHERE key = 'nav_draft'"); return { ok: true }; });
  r.post('/api/nav/publish', { auth: 'admin' }, (ctx) => db.tx(() => {
    const nd = navDraft(); if (!nd) throw E.conflict('There is no menu draft to publish.', 'no_draft');
    app.navStore.publishNav(nd, now()); audit(app, ctx.user, 'Published the site menu', ''); return { ok: true };
  }));

  // ---------- pages staff create ----------
  const pageOut = (c) => {
    const p = db.get('SELECT version, draft IS NOT NULL AS has_draft, live_at FROM pages WHERE key = ?', `p-${c.slug}`) || {};
    return { slug: c.slug, key: `p-${c.slug}`, route: `p/${c.slug}`, title: c.title, aud: c.aud, status: c.status, live: (p.version || 0) >= 1, version: p.version || 0, hasDraft: !!p.has_draft, redirect: c.redirect_to || null, createdAt: iso(c.created_at), removedAt: iso(c.removed_at), hasHistory: p.version !== undefined };
  };
  const routeTarget = v.str({ min: 1, max: 60 });
  const checkRedirect = (to, self) => { if (to === `p/${self}` || !(BUILTIN.has(to) || D.PAGE_KEYS.includes(to) || (to.startsWith('p/') && validRoute(to)))) throw E.badRequest('Send old links to a page that exists.', [{ field: 'redirect', message: 'must be a page' }]); };

  r.get('/api/custom-pages', { auth: 'staff' }, () => ({ pages: db.all('SELECT * FROM custom_pages ORDER BY status, created_at').map(pageOut), starters: Object.keys(STARTERS) }));

  r.post('/api/custom-pages', { auth: 'editor', schema: v.obj({
    title: v.str({ min: 1, max: 60 }), slug: v.str({ min: 1, max: 40 }), aud: v.oneOf(['all', 'in']),
    start: v.oneOf(['blank', 'starter', 'copy']), starter: v.opt(v.oneOf(Object.keys(STARTERS))), copyFrom: v.opt(v.str({ max: 60 })),
    menu: v.opt(v.obj({ after: v.str({ min: 1, max: 60 }) })), homeLink: v.opt(v.bool()), footerCol: v.opt(v.int({ min: 0, max: 2 })),
  }) }, (ctx) => db.tx(() => {
    const b = ctx.body; const slug = b.slug.toLowerCase();
    if (!D.CUSTOM_SLUG_RE.test(slug)) throw E.badRequest('Use lower-case letters, numbers and single dashes for the address.', [{ field: 'slug', message: 'a-z, 0-9 and -' }]);
    if (D.PAGE_KEYS.includes(slug) || BUILTIN.has(slug)) throw E.badRequest('A built-in page already uses that address.', [{ field: 'slug', message: 'taken' }]);
    const old = custom(slug);
    if (old && (old.status === 'active' || db.get('SELECT 1 AS x FROM pages WHERE key = ?', `p-${slug}`))) throw E.conflict(old.status === 'active' ? 'A page already uses that address.' : 'A removed page still keeps that address. Restore it, or pick another address.', 'slug_taken');
    if (db.get("SELECT COUNT(*) AS n FROM custom_pages WHERE status = 'active'").n >= 60) throw E.conflict('You can have up to 60 pages of your own.', 'limit_reached');
    let doc = blankDoc();
    if (b.start === 'starter') doc = normalizeDoc(STARTERS[b.starter || 'guide'](slug, b.title));
    if (b.start === 'copy') {
      if (!b.copyFrom || !app.isPageKey(b.copyFrom)) throw E.badRequest('Choose a page to copy.', [{ field: 'copyFrom', message: 'must be a page' }]);
      const src = app.pageRow(b.copyFrom); doc = copyDoc(parseJson(src.draft || src.live), slug);
    }
    if (old) db.run('DELETE FROM custom_pages WHERE slug = ?', slug);
    db.run("INSERT INTO custom_pages (slug, title, aud, status, created_by, created_at) VALUES (?,?,?, 'active', ?, ?)", slug, b.title, b.aud, ctx.user.id, now());
    db.run('INSERT INTO pages (key, title, live, version, live_at) VALUES (?,?,?,0,?)', `p-${slug}`, b.title, jstr(blankDoc()), now());
    app.storeDraft(`p-${slug}`, ctx.user, doc, 0);
    const touched = [];
    if (b.menu) {
      const items = navBase(); const at = items.findIndex((x) => x.route === b.menu.after);
      const group = at >= 0 ? items[at].group : 'Library';
      items.splice(at >= 0 ? at + 1 : items.length, 0, { route: `p/${slug}`, label: b.title.slice(0, 40), group, hidden: false });
      putNavDraft(items); touched.push('menu');
    }
    if (b.homeLink) {
      const h = app.pageRow('home'); const hd = normalizeDoc(parseJson(h.draft || h.live));
      hd.tiles.push({ id: `lnk-${slug}`.slice(0, 60), type: 'cta', title: b.title, style: 'card', aud: b.aud === 'in' ? 'in' : 'all', span: 4, cfg: { body: '', items: `Open | #/p/${slug}` } });
      app.storeDraft('home', ctx.user, hd, h.draft ? h.draft_rev : 0); touched.push('home');
    }
    if (b.footerCol !== undefined) {
      const fr = db.get("SELECT value FROM site_kv WHERE key = 'footer_draft'") || db.get("SELECT value FROM site_kv WHERE key = 'footer_live'");
      const f = parseJson(fr.value); f.cols[b.footerCol].items = `${f.cols[b.footerCol].items || ''}\n${b.title} | #/p/${slug}`.replace(/^\n/, '');
      db.run("INSERT INTO site_kv (key, value, version, updated_at) VALUES ('footer_draft', ?, 1, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", jstr(f), now());
      touched.push('footer');
    }
    audit(app, ctx.user, 'Created a page', b.title);
    return { page: pageOut(custom(slug)), touched };
  }));

  r.patch('/api/custom-pages/:slug', { auth: 'admin', schema: v.obj({ title: v.opt(v.str({ min: 1, max: 60 })), aud: v.opt(v.oneOf(['all', 'in'])) }) }, (ctx) => {
    const c = custom(ctx.params.slug); if (!c || c.status !== 'active') throw E.notFound('No such page.');
    db.tx(() => {
      if (ctx.body.title) { db.run('UPDATE custom_pages SET title = ? WHERE slug = ?', ctx.body.title, c.slug); db.run('UPDATE pages SET title = ? WHERE key = ?', ctx.body.title, `p-${c.slug}`); }
      if (ctx.body.aud) db.run('UPDATE custom_pages SET aud = ? WHERE slug = ?', ctx.body.aud, c.slug);
    });
    return { page: pageOut(custom(c.slug)) };
  });

  // Removing: off the menu (live and draft) at once, its address sends people to `redirect`. With keepHistory the page and its versions stay so
  // staff can restore it; without, they are deleted.
  r.del('/api/custom-pages/:slug', { auth: 'admin', schema: v.obj({ redirect: routeTarget, keepHistory: v.bool() }) }, (ctx) => db.tx(() => {
    const c = custom(ctx.params.slug); if (!c || c.status !== 'active') throw E.notFound('No such page.');
    checkRedirect(ctx.body.redirect, c.slug);
    db.run("UPDATE custom_pages SET status = 'removed', redirect_to = ?, removed_at = ?, removed_by = ? WHERE slug = ?", ctx.body.redirect, now(), ctx.user.id, c.slug);
    for (const k of ['nav_live', 'nav_draft']) {
      const row = db.get('SELECT value FROM site_kv WHERE key = ?', k); if (!row) continue;
      const n = parseJson(row.value, {}); n.items = (n.items || []).filter((x) => x.route !== `p/${c.slug}`);
      db.run('UPDATE site_kv SET value = ? WHERE key = ?', jstr(n), k);
    }
    db.run('DELETE FROM publish_schedule WHERE page_key = ?', `p-${c.slug}`);
    if (!ctx.body.keepHistory) { db.run('DELETE FROM page_history WHERE page_key = ?', `p-${c.slug}`); db.run('DELETE FROM pages WHERE key = ?', `p-${c.slug}`); db.run('DELETE FROM site_poll_votes WHERE page_key = ?', `p-${c.slug}`); }
    audit(app, ctx.user, 'Removed a page', `${c.title} (links now go to ${ctx.body.redirect})`);
    return { page: pageOut(custom(c.slug)) };
  }));
  r.post('/api/custom-pages/:slug/restore', { auth: 'admin' }, (ctx) => {
    const c = custom(ctx.params.slug); if (!c || c.status !== 'removed') throw E.notFound('No removed page has that address.');
    if (!db.get('SELECT 1 AS x FROM pages WHERE key = ?', `p-${c.slug}`)) throw E.conflict('That page was removed without keeping its history, so it cannot be restored.', 'no_history');
    db.run("UPDATE custom_pages SET status = 'active', redirect_to = NULL, removed_at = NULL, removed_by = NULL WHERE slug = ?", c.slug);
    audit(app, ctx.user, 'Restored a page', c.title);
    return { page: pageOut(custom(c.slug)) };
  });

  // ---------- site polls (the Poll tile) ----------
  const liveDoc = (key, preview, user) => { const p = app.pageRow(key); if (!p) return null; return normalizeDoc(parseJson(preview && isStaff(user) && p.draft ? p.draft : p.live)); };
  const pollTile = (doc, id) => (doc ? doc.tiles.find((t) => t.id === id && t.type === 'poll') : null);
  const optsOf = (t) => String((t.cfg && t.cfg.items) || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 8);
  const closedOf = (t) => !!(t.cfg && t.cfg.date && Date.parse(t.cfg.date) <= now());
  const pollOut = (key, t, user) => {
    const opts = optsOf(t); const rows = db.all('SELECT opt, COUNT(*) AS n FROM site_poll_votes WHERE page_key = ? AND tile_id = ? GROUP BY opt', key, t.id);
    const mine = user ? db.get('SELECT opt FROM site_poll_votes WHERE page_key = ? AND tile_id = ? AND user_id = ?', key, t.id, user.id) : null;
    const closed = closedOf(t); const show = closed || !!mine || isStaff(user);
    const counts = opts.map((_, i) => (rows.find((x) => x.opt === i) || { n: 0 }).n);
    return { id: t.id, options: opts, closed, closesAt: t.cfg && t.cfg.date ? iso(Date.parse(t.cfg.date)) : null, mine: mine ? mine.opt : null, ...(show ? { counts, total: counts.reduce((a, b) => a + b, 0) } : {}) };
  };
  r.get('/api/site-polls/:key', { auth: 'guest' }, (ctx) => {
    if (!app.isPageKey(ctx.params.key)) throw E.notFound('No such page.');
    const doc = liveDoc(ctx.params.key, ctx.query.preview === '1', ctx.user);
    return { polls: Object.fromEntries(doc.tiles.filter((t) => t.type === 'poll').map((t) => [t.id, pollOut(ctx.params.key, t, ctx.user)])) };
  });
  r.post('/api/site-polls/:key/:tileId/vote', { auth: 'user', schema: v.obj({ option: v.int({ min: 0, max: 7 }) }) }, (ctx) => {
    app.rateLimit(ctx, 'sitepoll', 30, 60 * 1000);
    if (!app.isPageKey(ctx.params.key)) throw E.notFound('No such page.');
    const t = pollTile(liveDoc(ctx.params.key, false, ctx.user), ctx.params.tileId); if (!t) throw E.notFound('No such poll.');
    if (closedOf(t)) throw E.conflict('This poll has closed.', 'poll_closed');
    if (ctx.body.option >= optsOf(t).length) throw E.badRequest('No such option.', [{ field: 'option', message: 'out of range' }]);
    db.run('INSERT INTO site_poll_votes (page_key, tile_id, user_id, opt, at) VALUES (?,?,?,?,?) ON CONFLICT(page_key, tile_id, user_id) DO UPDATE SET opt = excluded.opt, at = excluded.at', ctx.params.key, t.id, ctx.user.id, ctx.body.option, now());
    return { poll: pollOut(ctx.params.key, t, ctx.user) };
  });

  // ---------- feeds for the new tiles ----------
  r.get('/api/rulebook/section/:anchor', { auth: 'guest', revalidate: true }, (ctx) => {
    const a = String(ctx.params.anchor || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 120);
    const s = rulebookSection(a); if (!s) throw E.notFound('There is no rulebook section with that anchor.');
    return { section: s, version: official().version };
  });
  r.get('/api/official/classes', { auth: 'guest', revalidate: true }, () => {
    const o = official();
    return { version: o.version, classes: [...o.classes.values()].map((c) => ({ name: c.name, tier: c.tier, roles: c.roles })).sort((a, b) => (a.tier || 0) - (b.tier || 0) || a.name.localeCompare(b.name)) };
  });
  // "Try a roll": the table's own dice, rolled here, with a starting character's stats (every main stat 2).
  r.post('/api/dice/try', { auth: 'guest', schema: v.obj({ move: v.oneOf(['light', 'heavy', 'precise']) }) }, (ctx) => {
    app.rateLimit(ctx, 'dicetry', 30, 60 * 1000);
    const m = basicMoves({ main: {}, derived: {}, inv: [], armor: [] }).find((x) => x.id === ctx.body.move);
    const acc = roll(m.dice); const dmg = roll(m.dmg);
    return { move: m.id, name: m.name, accuracy: { formula: acc.formula, total: acc.total, text: describe(acc) }, damage: { formula: dmg.formula, total: dmg.total, text: describe(dmg) }, note: 'Rolled on the server with a starting character (every main stat 2).' };
  });
}
