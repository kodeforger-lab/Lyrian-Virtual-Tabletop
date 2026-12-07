// Web-editor surface: pages (draft/publish/history/schedule), footer, banner, media slots, icons, links, assets, app-shell data.
import { SLOT_FALLBACKS } from '../../public/js/rules/banners.js';
import { SIZES, FONTS, COLORS, ALIGNS, BORDERS, SEPARATORS, SCROLLS, GAPS } from '../../public/js/rules/tilelook.js';
import { UPLOAD_MAX, UPLOAD_BODY_MAX } from '../../public/js/rules/uploads.js';
import crypto from 'node:crypto';
import { v, validate } from '../lib/validate.js';
import { E, ApiError } from '../lib/http.js';
import { newId, iso, parseJson, jstr, clone } from '../lib/util.js';
import { sniffImage, sniffVideo, sniffAudio, PLAYABLE_VIDEO } from '../lib/image.js';
import { meOut } from '../auth.js';
import { audit, notify } from '../common.js';
import { API_VERSION, APP_VERSION, BUILD_AT } from '../app.js';
import * as D from '../defaults.js';
import { checkTileCfg as checkTile, tileLineAssets } from '../tilecheck.js';

// ---------- schemas ----------
const ID_RE = /^[A-Za-z0-9_:\-]+$/;
const idStr = v.str({ min: 1, max: 60, pattern: ID_RE, patternMessage: 'may use letters, numbers and _ : -' });
const layoutSchema = v.obj({
  order: v.arr(idStr, { max: 200 }),
  span: v.map(v.int({ min: 1, max: 12 }), { maxKeys: 200, keyMax: 60, keyPattern: ID_RE }),
  rows: v.map(v.int({ min: 1, max: 4 }), { maxKeys: 200, keyMax: 60, keyPattern: ID_RE }),
  hide: v.arr(idStr, { max: 200 }),
  start: v.map(v.int({ min: 1, max: 12 }), { maxKeys: 200, keyMax: 60, keyPattern: ID_RE }),
  // v0.5.1 (web editor board "Forge Grimoire"): free placement. A tile's sideways offset in columns, a fraction allowed, from where the grid put it.
  off: v.map(v.num({ min: -11, max: 11 }), { maxKeys: 200, keyMax: 60, keyPattern: ID_RE }),
}, { partial: true });
const txStyle = v.obj({
  size: v.opt(v.oneOf(Object.keys(SIZES))), font: v.opt(v.oneOf(Object.keys(FONTS).filter(Boolean))),
  color: v.opt(v.str({ max: 7, pattern: new RegExp(`^(${Object.keys(COLORS).filter(Boolean).join('|')}|#[0-9a-f]{6})$`) })),
  cols: v.opt(v.int({ min: 1, max: 4 })), align: v.opt(v.oneOf(Object.keys(ALIGNS).filter(Boolean))),
});
const tileSchema = v.obj({
  id: idStr, type: v.oneOf(D.TILE_TYPES), title: v.str({ max: 80 }),
  style: v.oneOf(['card', 'hi', 'plain']), aud: v.oneOf(['all', 'guest', 'in', 'gm', 'staff']),
  span: v.opt(v.int({ min: 3, max: 12, orZero: true })),
  cfg: v.obj({
    body: v.opt(v.str({ max: 4000, trim: false })), items: v.opt(v.str({ max: 4000, trim: false })),
    // v0.3.11: a picture (asset id), an address (video or approved embed), a date (countdown, poll close, announcement end),
    // a pick from a short list (callout level, divider style, monster or region name), an on/off switch and one short line (quote source).
    asset: v.opt(v.str({ max: 60 })), url: v.opt(v.str({ max: 300 })), date: v.opt(v.str({ max: 40 })),
    pick: v.opt(v.str({ max: 80 })), flag: v.opt(v.bool()), line: v.opt(v.str({ max: 200 })),
  }),
  // v0.5.13: the look staff give a tile in the web editor. tx: a text style for each of the tile's text fields; border: one of the drawn
  // borders; bg: a picture behind the words and how far it is darkened. The lists are public/js/rules/tilelook.js, shared with the browser.
  tx: v.opt(v.obj({ title: v.opt(txStyle), body: v.opt(txStyle), line: v.opt(txStyle), items: v.opt(txStyle) })),
  border: v.opt(v.oneOf(Object.keys(BORDERS).filter(Boolean))),
  bg: v.opt(v.obj({ asset: v.str({ max: 60, pattern: /^ast_[0-9a-f]{6,40}$/ }), dim: v.opt(v.int({ min: 0, max: 90 })) })),
});
const blockSchema = v.obj({
  id: idStr, t: v.oneOf(['image', 'text', 'tiles']), layer: v.opt(v.bool()),
  assetId: v.opt(v.str({ max: 60 })), alt: v.opt(v.str({ max: 120 })), ratio: v.opt(v.str({ max: 9, pattern: /^[1-9]\d{0,3}\/[1-9]\d{0,3}$/ })),
  // v0.3.10, set on the page itself in the web editor: how wide the picture's frame is (percent of the page column), where the
  // picture sits inside the frame (focal point, percent) and how far it is zoomed in (100 fills the frame).
  w: v.opt(v.int({ min: 20, max: 100 })), x: v.opt(v.num({ min: 0, max: 100 })), y: v.opt(v.num({ min: 0, max: 100 })), z: v.opt(v.num({ min: 100, max: 400 })),
  head: v.opt(v.str({ max: 80 })), body: v.opt(v.str({ max: 4000, trim: false })),
  cards: v.opt(v.arr(v.obj({ title: v.str({ max: 60 }), text: v.str({ max: 400, trim: false }), assetId: v.opt(v.str({ max: 60 })) }), { max: 24 })),
});
const sectionSchema = v.obj({
  id: idStr, name: v.str({ max: 40 }), page: v.opt(v.bool()), assetId: v.opt(v.str({ max: 60 })),
  pos: v.oneOf(['center', 'top', 'bottom']), dark: v.int({ min: 0, max: 80 }),
  color: v.oneOf(['none', 'panel', 'gold', 'ink', 'teal', 'ember']), pad: v.oneOf(['none', 'sm', 'md', 'lg', 'xl', 'xxl']),
  fixed: v.bool(), width: v.oneOf(['full', 'box']),
  // v0.5.14: a separator drawn above this section; on the page's own entry (page: true), the scroll icon chosen for the page
  sep: v.opt(v.oneOf(Object.keys(SEPARATORS).filter(Boolean))), scroll: v.opt(v.oneOf(Object.keys(SCROLLS).filter(Boolean))),
  // v0.5.15: sections that break the page cleanly: a gap above, and a whole screen's height
  gap: v.opt(v.oneOf(Object.keys(GAPS).filter(Boolean))), tall: v.opt(v.bool()),
});
export const docSchema = v.obj({
  blocks: v.arr(blockSchema, { max: 100 }),
  tiles: v.arr(tileSchema, { max: 100 }),
  layout: v.obj({ desktop: layoutSchema, tablet: layoutSchema, phone: layoutSchema }, { partial: true }),
  sections: v.arr(sectionSchema, { max: 40 }),
  // v0.5.2: built-in parts staff removed from this page (for every screen size). A removed part is not drawn; the editor can put it back.
  removed: v.arr(v.str({ min: 1, max: 60, pattern: ID_RE }), { max: 200 }),
}, { partial: true });
const footerSchema = v.obj({
  org: v.str({ max: 80 }), tag: v.str({ max: 120 }), about: v.str({ max: 600, trim: false }),
  cols: v.arr(v.obj({ h: v.str({ max: 40 }), items: v.str({ max: 1200, trim: false }) }), { min: 3, max: 3 }),
  contactH: v.str({ max: 40 }), contact: v.str({ max: 1200, trim: false }), legal: v.str({ max: 600, trim: false }),
  copy: v.str({ max: 200 }), note: v.str({ max: 300 }),
});
const MAX_DOC_BYTES = 200 * 1024;

const normalizeLayout = (l = {}) => ({ order: [], span: {}, rows: {}, hide: [], start: {}, off: {}, ...l });
export function normalizeDoc(d = {}) {
  return {
    blocks: d.blocks || [], tiles: d.tiles || [], sections: d.sections || [], removed: [...new Set(d.removed || [])],
    layout: { desktop: normalizeLayout(d.layout && d.layout.desktop), tablet: normalizeLayout(d.layout && d.layout.tablet), phone: normalizeLayout(d.layout && d.layout.phone) },
  };
}
const assetUrl = (id) => `/api/assets/${id}`;

// Link-bearing text lines ("Label | target | note", "@link-id"). No part of a line may start with an executable/exfiltrating
// scheme or a protocol-relative "//". Ordinary text such as "Note: opens at 8" is fine. Defence in depth: the client also neutralises these.
// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\u0000-\u0020\u007F-\u009F\u200B-\u200F\u2028\u2029\u2060\uFEFF]/g;
export function assertSafeLinkText(text, field) {
  if (!text) return;
  for (const line of String(text).split('\n')) {
    for (const part of [line, ...line.split('|')]) {
      const t = part.replace(INVISIBLE, '').toLowerCase();
      if (/^(javascript|data|vbscript|file|blob|about):/.test(t) || t.startsWith('//')) throw E.badRequest('That link is not allowed.', [{ field, message: 'links must be http://, https://, #page or @linkId' }]);
    }
  }
}
export function assertSafeFooter(f) {
  f.cols.forEach((c, i) => assertSafeLinkText(c.items, `footer.cols.${i}.items`));
  for (const k of ['about', 'contact', 'legal']) assertSafeLinkText(f[k], `footer.${k}`);
}
// A table scene's background may also be animated: a GIF or an MP4 is stored as it is (not reframed) and may be larger.
export const ANIM_MAP_MAX = 20 * 1024 * 1024;
export const IMAGE_PURPOSES = {
  // v0.5.11: every picture has room for a 4K picture. The sizes are rules/uploads.js, shared with the browser.
  slot: { max: UPLOAD_MAX.slot, admin: true, editor: true }, section: { max: UPLOAD_MAX.section, admin: true, editor: true }, block: { max: UPLOAD_MAX.block, admin: true, editor: true }, icon: { max: UPLOAD_MAX.icon, admin: true, editor: true },
  banner: { max: UPLOAD_MAX.banner, admin: false }, map: { max: UPLOAD_MAX.map, animMax: ANIM_MAP_MAX, video: true, admin: false }, worldmap: { max: UPLOAD_MAX.worldmap, admin: true }, token: { max: UPLOAD_MAX.token, admin: false }, portrait: { max: UPLOAD_MAX.portrait, admin: false }, handout: { max: UPLOAD_MAX.handout, admin: false },
  // v0.3.11: a sound file for the Audio player tile (MP3, Ogg or WAV), admins only.
  audio: { max: 4.9e6, admin: true, editor: true, audio: true },
};

export function register(app) {
  const r = app.router;
  const db = app.db;
  // v0.3.11: a page key is a built-in page or "p-<slug>" for an active page staff created in the web editor.
  const customOf = (key) => (typeof key === 'string' && key.startsWith('p-') ? db.get('SELECT * FROM custom_pages WHERE slug = ?', key.slice(2)) : null);
  app.isPageKey = (key) => D.PAGE_KEYS.includes(key) || (() => { const c = customOf(key); return !!(c && c.status === 'active'); })();
  app.pageTitle = (key) => D.PAGE_TITLES[key] || (customOf(key) || {}).title || key;
  const keyOf = (ctx) => {
    if (!app.isPageKey(ctx.params.key)) throw E.notFound('No such page.');
    return ctx.params.key;
  };
  const pageRow = (key) => db.get('SELECT * FROM pages WHERE key = ?', key);
  const assetExists = (id) => !!db.get('SELECT 1 AS x FROM assets WHERE id = ?', id);
  const assetPurpose = (id) => { const a = db.get('SELECT purpose FROM assets WHERE id = ?', id); return a ? a.purpose : null; };
  const checkTileCfg = (t) => checkTile(t, assetPurpose);
  const checkAssets = (doc) => {
    const ids = [];
    (doc.blocks || []).forEach((b) => { if (b.assetId) ids.push(b.assetId); (b.cards || []).forEach((c) => c.assetId && ids.push(c.assetId)); });
    (doc.sections || []).forEach((s) => s.assetId && ids.push(s.assetId));
    (doc.tiles || []).forEach((t) => { if (t.cfg && t.cfg.asset) ids.push(t.cfg.asset); for (const id of tileLineAssets(t)) ids.push(id); });
    for (const id of ids) if (!assetExists(id)) throw E.badRequest(`Unknown image: ${id}`, [{ field: 'assetId', message: 'refers to an image that was not uploaded' }]);
  };

  // ---------- slots ----------
  const imgOut = (img) => (img ? { ...img, url: assetUrl(img.assetId) } : null);
  // v0.5.23 fallback: the bundled picture for this slot, offered only while staff have published nothing and have not cleared it on
  // purpose. Order of what a visitor sees: a draft in an explicit preview, the published picture, the bundled one, a plain background.
  const fallbackFor = (s) => (!s.live && !s.plain && SLOT_FALLBACKS[s.id] ? { ...SLOT_FALLBACKS[s.id], bundled: true } : null);
  const slotOut = (s, staff) => ({ id: s.id, name: s.name, w: s.w, h: s.h, live: imgOut(parseJson(s.live)), fallback: fallbackFor(s), hist: s.hist, ...(staff ? { draft: imgOut(parseJson(s.draft)), plain: !!s.plain, hasBundled: !!SLOT_FALLBACKS[s.id] } : {}) });
  const slotsLive = (preview) => db.all('SELECT * FROM slots ORDER BY rowid').map((s) => {
    const o = slotOut(s, false);
    if (preview) { const d = imgOut(parseJson(s.draft)); if (d) o.live = d; }
    return o;
  });

  // ---------- footer / banner state ----------
  const footerLive = () => parseJson(db.get("SELECT value FROM site_kv WHERE key = 'footer_live'").value);
  const footerDraft = () => { const r2 = db.get("SELECT value FROM site_kv WHERE key = 'footer_draft'"); return r2 ? parseJson(r2.value) : null; };
  // v0.3.11 site menu: {items:[{route,label,group,hidden}]}. No live row means the built-in order (D.NAV_DEFAULT).
  const kv = (k) => { const r2 = db.get('SELECT value FROM site_kv WHERE key = ?', k); return r2 ? parseJson(r2.value) : null; };
  const navLive = () => kv('nav_live');
  const navDraft = () => kv('nav_draft');
  const publishNav = (nd, now) => {
    const cur = db.get("SELECT version FROM site_kv WHERE key = 'nav_live'");
    db.run("INSERT INTO site_kv (key, value, version, updated_at) VALUES ('nav_live', ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, version = excluded.version, updated_at = excluded.updated_at", jstr(nd), cur ? cur.version + 1 : 1, now);
    db.run("DELETE FROM site_kv WHERE key = 'nav_draft'");
  };
  app.navStore = { navLive, navDraft, publishNav };
  const bannerState = (b, now) => {
    if (!b || !b.on) return 'off';
    if (b.start && Date.parse(b.start) > now) return 'scheduled';
    if (b.end && Date.parse(b.end) <= now) return 'expired';
    return 'showing';
  };
  const bannerRow = () => { const k = db.get("SELECT value, version FROM site_kv WHERE key = 'banner'"); return k ? { ...parseJson(k.value), version: k.version } : null; };
  const bannerPublic = () => {
    const b = bannerRow();
    if (!b || bannerState(b, app.clock.now()) !== 'showing') return null;
    return { version: b.version, text: b.text, link: b.link || '', tone: b.tone };
  };
  const linksOut = () => db.all('SELECT * FROM links ORDER BY rowid').map((l) => ({ id: l.id, label: l.label, type: l.type, url: l.url, icon: l.icon, style: l.style, newTab: !!l.new_tab }));
  const iconsOut = () => db.all('SELECT * FROM icons ORDER BY rowid').map((i) => ({ id: i.id, name: i.name, kind: i.kind, ...(i.spec ? { spec: parseJson(i.spec) } : {}), ...(i.asset_id ? { assetId: i.asset_id, url: assetUrl(i.asset_id) } : {}) }));

  // ---------- app shell ----------
  r.get('/api/site', { auth: 'guest' }, (ctx) => ({
    apiVersion: API_VERSION, appVersion: APP_VERSION, build: BUILD_AT,
    me: ctx.user ? meOut(app, ctx.user, ctx.sess.csrf) : null,
    banner: bannerPublic(), footer: footerLive(), slots: slotsLive(false), links: linksOut(), icons: iconsOut(),
    nav: app.navFor(navLive(), ctx.user), customPages: app.customPagesFor(ctx.user),
    unread: ctx.user ? db.get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0', ctx.user.id).n : 0,
    devAuth: app.config.devAuth,
    // v0.5.20: which outside sign-ins the owner has set up, so the page offers only those.
    signIn: { google: app.config.oauth.google.available, discord: app.config.oauth.discord.available },
  }));

  // ---------- pages ----------
  r.get('/api/pages', { auth: 'guest' }, (ctx) => ({
    pages: db.all('SELECT key, title, version, draft IS NOT NULL AS has_draft, draft_by, draft_at FROM pages ORDER BY rowid').filter((p) => app.isPageKey(p.key) && (p.version > 0 || (ctx.user && ctx.user.staff))).map((p) => ({ key: p.key, title: p.title, version: p.version, ...(ctx.user && ctx.user.staff ? { hasDraft: !!p.has_draft, draftBy: p.has_draft ? p.draft_by : null, draftAt: p.has_draft && p.draft_at ? iso(p.draft_at) : null } : {}) })),
  }));

  const audienceOk = (aud, user, isGm) => {
    if (aud === 'all') return true;
    if (aud === 'guest') return !user;
    if (aud === 'in') return !!user;
    if (aud === 'gm') return !!user && isGm;
    if (aud === 'staff') return !!(user && user.staff);
    return false;
  };

  // Tiles a visitor actually receives: nothing hidden on every device (BUG-014), and only the audiences that include them.
  const visibleTiles = (doc, user) => {
    const hiddenEverywhere = new Set(['desktop', 'tablet', 'phone'].map((d) => new Set(doc.layout[d].hide)).reduce((a, b) => new Set([...a].filter((x) => b.has(x)))));
    const isGm = user ? !!db.get('SELECT 1 AS x FROM games WHERE gm_id = ? LIMIT 1', user.id) : false;
    return doc.tiles.filter((t) => !hiddenEverywhere.has(t.id)).filter((t) => audienceOk(t.aud, user, isGm));
  };
  // For search: the published tiles of a page as this visitor would receive them.
  app.liveTiles = (key, user) => { const p = db.get('SELECT live FROM pages WHERE key = ?', key); return p ? visibleTiles(normalizeDoc(parseJson(p.live)), user) : []; };

  r.get('/api/pages/:key', { auth: 'guest' }, (ctx) => {
    const key = keyOf(ctx);
    const p = pageRow(key);
    const wantPreview = ctx.query.preview === '1';
    if (wantPreview && !(ctx.user && ctx.user.staff)) throw E.forbidden('Only staff can preview drafts.', 'not_staff');
    const cp = customOf(key);
    if (cp && !wantPreview) {
      if (p.version < 1 && !(ctx.user && ctx.user.staff)) throw E.notFound('No such page.');
      if (cp.aud === 'in' && !ctx.user) throw E.unauth('Sign in to see this page.');
    }
    const useDraft = wantPreview && p.draft;
    const doc = normalizeDoc(parseJson(useDraft ? p.draft : p.live));
    if (!wantPreview) doc.tiles = visibleTiles(doc, ctx.user);
    const fd = wantPreview ? footerDraft() : null;
    return { key, title: p.title, version: p.version, isDraft: !!useDraft, doc, footer: fd || footerLive(), slots: slotsLive(wantPreview), banner: bannerPublic(),
      ...(wantPreview ? { nav: app.navFor(navDraft() || navLive(), ctx.user, true) } : {}) };
  });

  const draftOut = (p) => (p.draft ? { rev: p.draft_rev, doc: normalizeDoc(parseJson(p.draft)), footerDraft: footerDraft(), navDraft: navDraft(), updatedAt: iso(p.draft_at), updatedBy: p.draft_by } : null);

  r.get('/api/pages/:key/draft', { auth: 'staff' }, (ctx) => {
    const p = pageRow(keyOf(ctx));
    const d = draftOut(p);
    // A footer-only draft is still a pending change for this page's publish.
    // WE-02 (v0.3.11): it carries the live page, never doc:null, so the editor can always open it.
    if (!d) { const fd = footerDraft(); const nd = navDraft(); return { draft: fd || nd ? { rev: 0, doc: normalizeDoc(parseJson(p.live)), footerDraft: fd, navDraft: nd, onlyExtras: true, updatedAt: null, updatedBy: null } : null }; }
    return { draft: d };
  });

  // Every check a draft must pass, then the write. Used by the editor save and by apply-template.
  const storeDraft = (key, user, merged, curRev) => {
    const text = jstr(merged);
    if (text.length > MAX_DOC_BYTES) throw new ApiError(413, 'payload_too_large', 'That page is too large (200 KB max).');
    const ids = new Set();
    for (const t of merged.tiles) { if (ids.has(t.id)) throw E.badRequest('Tile ids must be unique.', [{ field: 'tiles', message: `duplicate id ${t.id}` }]); ids.add(t.id); }
    checkAssets(merged);
    for (const t of merged.tiles) { assertSafeLinkText(t.cfg && t.cfg.items, `tiles.${t.id}.cfg.items`); checkTileCfg(t); }
    db.run('UPDATE pages SET draft = ?, draft_rev = ?, draft_at = ?, draft_by = ? WHERE key = ?', text, curRev + 1, app.clock.now(), user.displayName, key);
  };

  r.put('/api/pages/:key/draft', { auth: 'editor', schema: v.obj({ doc: docSchema, baseRev: v.opt(v.int({ min: 0, max: 1e9 })) }) }, (ctx) => {
    const key = keyOf(ctx);
    const p = pageRow(key);
    const curRev = p.draft ? p.draft_rev : 0;
    if (ctx.body.baseRev !== undefined && ctx.body.baseRev !== curRev) throw E.conflict('Someone else changed this draft. Reload it before saving.', 'stale_draft');
    const base = normalizeDoc(parseJson(p.draft || p.live));
    const inc = ctx.body.doc;
    // The one part of the site that cannot be removed or hidden: without the sign-in form nobody, staff included, could sign in to put it back.
    if (key === 'signin' && ((inc.removed || []).includes('signin:form') || ['desktop', 'tablet', 'phone'].some((d) => ((inc.layout && inc.layout[d] && inc.layout[d].hide) || []).includes('signin:form')))) throw E.badRequest('The sign-in form cannot be removed or hidden. It can be moved and sized.', [{ field: 'removed', message: 'signin:form must stay' }]);
    const merged = {
      blocks: inc.blocks ?? base.blocks, tiles: inc.tiles ?? base.tiles, sections: inc.sections ?? base.sections, removed: [...new Set(inc.removed ?? base.removed)],
      layout: { desktop: normalizeLayout({ ...base.layout.desktop, ...(inc.layout && inc.layout.desktop) }), tablet: normalizeLayout({ ...base.layout.tablet, ...(inc.layout && inc.layout.tablet) }), phone: normalizeLayout({ ...base.layout.phone, ...(inc.layout && inc.layout.phone) }) },
    };
    storeDraft(key, ctx.user, merged, curRev);
    return { draft: draftOut(pageRow(key)) };
  });


  // ---------- layout templates ----------
  const tplOut = (t) => ({ id: t.id, name: t.name, from: parseJson(t.data, {}).from || null, createdAt: iso(t.at) });
  r.get('/api/templates', { auth: 'staff' }, () => ({ templates: db.all("SELECT * FROM templates WHERE kind = 'page' ORDER BY at DESC, rowid DESC LIMIT 100").map(tplOut) }));
  r.post('/api/templates', { auth: 'editor', schema: v.obj({ name: v.str({ min: 1, max: 60 }), fromPage: v.str({ min: 1, max: 30 }) }) }, (ctx) => {
    const key = ctx.body.fromPage; if (!app.isPageKey(key)) throw E.badRequest('That is not a page.', [{ field: 'fromPage', message: 'unknown page' }]);
    if (db.get("SELECT COUNT(*) AS n FROM templates WHERE kind = 'page'").n >= 100) throw E.conflict('You can keep up to 100 templates.', 'limit_reached');
    const p = pageRow(key); const doc = normalizeDoc(parseJson(p.draft || p.live));
    const id = newId('tpl');
    db.run('INSERT INTO templates (id, name, kind, data, by_id, at) VALUES (?,?,?,?,?,?)', id, ctx.body.name, 'page', jstr({ from: key, doc }), ctx.user.id, app.clock.now());
    audit(app, ctx.user, 'Saved a template', ctx.body.name);
    return { template: tplOut(db.get('SELECT * FROM templates WHERE id = ?', id)) };
  });
  r.del('/api/templates/:id', { auth: 'admin' }, (ctx) => {
    const res = db.run("DELETE FROM templates WHERE id = ? AND kind = 'page'", ctx.params.id);
    if (!res.changes) throw E.notFound('No such template.');
    audit(app, ctx.user, 'Deleted a template', ctx.params.id);
    return { ok: true };
  });
  // Applying a template makes a DRAFT (nothing goes live) with every tile id rewritten so two pages never share ids and a template can be applied twice.
  r.post('/api/pages/:key/apply-template', { auth: 'editor', schema: v.obj({ templateId: v.str({ min: 1, max: 60 }) }) }, (ctx) => {
    const key = keyOf(ctx); const t = db.get("SELECT * FROM templates WHERE id = ? AND kind = 'page'", ctx.body.templateId);
    if (!t) throw E.notFound('No such template.');
    const src = parseJson(t.data, {}); const doc = normalizeDoc(src.doc);
    const fresh = () => crypto.randomBytes(3).toString('hex');
    const map = new Map();
    for (const tile of doc.tiles) { const nid = `${String(tile.id).replace(/^[a-z]+:/, '').slice(0, 40)}-${fresh()}`; map.set(tile.id, nid); map.set(`x-${tile.id}`, `x-${nid}`); }
    const rw = (x) => {
      if (typeof x === 'string') return map.has(x) ? map.get(x) : (src.from && x.startsWith(src.from + ':') ? key + x.slice(src.from.length) : x);
      if (Array.isArray(x)) return x.map(rw);
      if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, val]) => [rw(k), k === 'id' || k === 'order' || k === 'hide' || k === 'items' || typeof val === 'object' ? rw(val) : val]));
      return x;
    };
    const merged = { blocks: doc.blocks, sections: doc.sections, tiles: doc.tiles.map((tile) => ({ ...tile, id: map.get(tile.id) })), layout: rw(doc.layout) };
    const p = pageRow(key);
    storeDraft(key, ctx.user, merged, p.draft ? p.draft_rev : 0);
    audit(app, ctx.user, 'Applied a template', `${t.name} to ${app.pageTitle(key)}`);
    return { draft: draftOut(pageRow(key)) };
  });

  r.del('/api/pages/:key/draft', { auth: 'editor' }, (ctx) => {
    const key = keyOf(ctx);
    // WE-12 (v0.3.11): the footer and menu drafts are shared by every page, so they go only when asked (?footer=1, ?nav=1).
    db.tx(() => {
      db.run('UPDATE pages SET draft = NULL, draft_at = NULL, draft_by = NULL WHERE key = ?', key);
      clearRequest(key);
      if (ctx.query.footer === '1') db.run("DELETE FROM site_kv WHERE key = 'footer_draft'");
      if (ctx.query.nav === '1') db.run("DELETE FROM site_kv WHERE key = 'nav_draft'");
    });
    audit(app, ctx.user, 'Discarded a draft', app.pageTitle(key));
    return { ok: true };
  });

  // Shared with the scheduler. actor is a user (or null for System).
  // ---------- v0.4.4: a Web Page Editor edits drafts; going live stays with the Admins. An editor asks, the Admins are told, and an
  // Admin publishes (or sends it back) from the same editor. One open request per page, kept with the site's other settings.
  const requests = () => kv('publish_requests') || {};
  const saveRequests = (m) => { if (Object.keys(m).length) db.run("INSERT INTO site_kv (key, value, version, updated_at) VALUES ('publish_requests', ?, 1, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", jstr(m), app.clock.now()); else db.run("DELETE FROM site_kv WHERE key = 'publish_requests'"); };
  const clearRequest = (key) => { const m = requests(); if (m[key]) { delete m[key]; saveRequests(m); } };
  const requestOut = (key, q) => ({ key, title: app.pageTitle(key), by: { id: q.by, name: q.name }, note: q.note || '', alsoFooter: !!q.alsoFooter, alsoNav: !!q.alsoNav, at: iso(q.at) });
  r.get('/api/publish-requests', { auth: 'editor' }, () => ({ requests: Object.entries(requests()).map(([k, q]) => requestOut(k, q)).sort((a, b) => (a.at < b.at ? -1 : 1)) }));
  r.post('/api/pages/:key/publish-request', { auth: 'editor', schema: v.obj({ note: v.opt(v.str({ max: 300 })), alsoFooter: v.opt(v.bool()), alsoNav: v.opt(v.bool()) }) }, (ctx) => {
    const key = keyOf(ctx); const p = pageRow(key); const b = ctx.body;
    if (!p.draft && !(b.alsoFooter && footerDraft()) && !(b.alsoNav && navDraft())) throw E.conflict('There is nothing to publish for this page.', 'no_draft');
    const m = requests(); m[key] = { by: ctx.user.id, name: ctx.user.displayName, note: b.note || '', alsoFooter: b.alsoFooter === true, alsoNav: b.alsoNav === true, at: app.clock.now() }; saveRequests(m);
    audit(app, ctx.user, 'Asked for a page to be published', app.pageTitle(key));
    for (const a of db.all("SELECT id FROM users WHERE staff_level = 'admin' AND deleted_at IS NULL AND test_ws IS NULL")) if (a.id !== ctx.user.id) notify(app, a.id, 'staff', `${ctx.user.displayName} asked for the page "${app.pageTitle(key)}" to be published.`, { href: `#/staff/editor?page=${encodeURIComponent(key)}` });
    return { request: requestOut(key, m[key]) };
  });
  // The editor who asked may withdraw it; an Admin may send it back. The draft is kept either way.
  r.del('/api/pages/:key/publish-request', { auth: 'editor' }, (ctx) => {
    const key = keyOf(ctx); const q = requests()[key]; if (!q) throw E.notFound('Nothing is waiting for that page.');
    if (ctx.user.staff !== 'admin' && q.by !== ctx.user.id) throw E.forbidden('Only the person who asked, or an Admin, can take that back.', 'needs_admin');
    clearRequest(key);
    audit(app, ctx.user, ctx.user.id === q.by ? 'Withdrew a publish request' : 'Sent back a publish request', app.pageTitle(key));
    if (ctx.user.id !== q.by) notify(app, q.by, 'staff', `${ctx.user.displayName} sent back your request to publish "${app.pageTitle(key)}". The draft is kept.`, { href: `#/staff/editor?page=${encodeURIComponent(key)}` });
    return { ok: true };
  });

  const publishPage = (key, actor, alsoFooter = true, alsoNav = true) => db.tx(() => {
    const p = pageRow(key);
    const fd = alsoFooter ? footerDraft() : null;
    const nd = alsoNav ? navDraft() : null;
    if (!p.draft && !fd && !nd) throw E.conflict('There is nothing to publish for this page.', 'no_draft');
    clearRequest(key);
    const now = app.clock.now();
    let version = p.version;
    if (nd) publishNav(nd, now);
    if (fd) {
      const cur = db.get("SELECT version FROM site_kv WHERE key = 'footer_live'").version;
      db.run("UPDATE site_kv SET value = ?, version = ?, updated_at = ? WHERE key = 'footer_live'", jstr(fd), cur + 1, now);
      db.run("DELETE FROM site_kv WHERE key = 'footer_draft'");
    }
    if (p.draft) {
      version = p.version + 1;
      db.run('UPDATE pages SET live = ?, version = ?, live_at = ?, live_by = ?, draft = NULL, draft_at = NULL, draft_by = NULL WHERE key = ?', p.draft, version, now, actor ? actor.id : null, key);
      db.run('INSERT INTO page_history (page_key, version, doc, footer, by_id, by_name, by_level, at) VALUES (?,?,?,?,?,?,?,?)', key, version, p.draft, fd ? jstr(fd) : null, actor ? actor.id : null, actor ? actor.displayName : 'Scheduled publish', actor ? ({ admin: 'Admin', editor: 'Web Page Editor', moderator: 'Moderator' }[actor.staff] || 'Staff') : '', now);
    }
    audit(app, actor, 'Published a page', app.pageTitle(key));
    return { key, version, publishedAt: iso(now), footer: !!fd, nav: !!nd };
  });
  app.publishPage = publishPage;

  // WE-01 (v0.3.11): the footer and menu drafts go live only when the request says so. A missing flag means no.
  app.storeDraft = storeDraft; app.pageRow = pageRow;
  r.post('/api/pages/:key/publish', { auth: 'admin', schema: v.obj({ alsoFooter: v.opt(v.bool()), alsoNav: v.opt(v.bool()) }) }, (ctx) => publishPage(keyOf(ctx), ctx.user, ctx.body.alsoFooter === true, ctx.body.alsoNav === true));

  r.get('/api/pages/:key/history', { auth: 'staff' }, (ctx) => {
    const key = keyOf(ctx);
    const rows = db.all('SELECT version, at, by_id, by_name, by_level FROM page_history WHERE page_key = ? ORDER BY version DESC LIMIT 100', key);
    return { versions: rows.map((h) => ({ version: h.version, at: iso(h.at), by: h.by_name ? { id: h.by_id, name: h.by_name, level: h.by_level || null } : null })) };
  });

  // v0.4.0: what one published version changed, compared with the version before it (History › expand).
  r.get('/api/pages/:key/history/:version/changes', { auth: 'editor' }, (ctx) => {
    const key = keyOf(ctx); const ver = Number(ctx.params.version);
    const h = db.get('SELECT * FROM page_history WHERE page_key = ? AND version = ?', key, ver);
    if (!h) throw E.notFound('No such version.');
    const prev = db.get('SELECT * FROM page_history WHERE page_key = ? AND version < ? ORDER BY version DESC LIMIT 1', key, ver);
    const A = prev ? normalizeDoc(parseJson(prev.doc)) : { tiles: [], blocks: [], sections: [], layout: {} };
    const B = normalizeDoc(parseJson(h.doc));
    const label = (t) => String(t.title || t.label || t.heading || t.text || t.kind || t.type || t.id).replace(/<[^>]*>/g, '').slice(0, 60);
    const keyed = (arr) => new Map((arr || []).map((t, i) => [String(t.id ?? i), t]));
    const changes = [];
    for (const [what, a, b] of [['Tile', keyed(A.tiles), keyed(B.tiles)], ['Block', keyed(A.blocks), keyed(B.blocks)], ['Section', keyed(A.sections), keyed(B.sections)]]) {
      for (const [id, t] of b) {
        if (!a.has(id)) { changes.push({ change: 'added', what, name: label(t) }); continue; }
        const o = a.get(id); const fields = [...new Set([...Object.keys(o), ...Object.keys(t)])].filter((f) => f !== 'id' && jstr(o[f]) !== jstr(t[f]));
        if (fields.length) changes.push({ change: 'edited', what, name: label(t), fields, before: Object.fromEntries(fields.map((f) => [f, typeof o[f] === 'string' ? o[f].slice(0, 300) : o[f] === undefined ? null : jstr(o[f]).slice(0, 300)])), after: Object.fromEntries(fields.map((f) => [f, typeof t[f] === 'string' ? t[f].slice(0, 300) : t[f] === undefined ? null : jstr(t[f]).slice(0, 300)])) });
      }
      for (const [id, t] of a) if (!b.has(id)) changes.push({ change: 'removed', what, name: label(t) });
    }
    if (jstr(A.layout || {}) !== jstr(B.layout || {})) changes.push({ change: 'edited', what: 'Layout', name: 'Tile arrangement', fields: ['layout'] });
    if (prev ? (prev.footer || '') !== (h.footer || '') : !!h.footer) changes.push({ change: 'edited', what: 'Footer', name: 'Site footer', fields: ['footer'] });
    return { version: ver, previous: prev ? prev.version : null, changes };
  });

  r.post('/api/pages/:key/history/:version/restore', { auth: 'admin' }, (ctx) => {
    const key = keyOf(ctx);
    const h = db.get('SELECT * FROM page_history WHERE page_key = ? AND version = ?', key, Number(ctx.params.version));
    if (!h) throw E.notFound('No such version.');
    db.tx(() => {
      const p = pageRow(key);
      db.run('UPDATE pages SET draft = ?, draft_rev = ?, draft_at = ?, draft_by = ? WHERE key = ?', h.doc, p.draft_rev + 1, app.clock.now(), ctx.user.displayName, key);
      if (h.footer) db.run("INSERT INTO site_kv (key, value, version, updated_at) VALUES ('footer_draft', ?, 1, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", h.footer, app.clock.now());
    });
    audit(app, ctx.user, 'Restored an earlier version', `${app.pageTitle(key)} v${h.version}`);
    return { draft: draftOut(pageRow(key)) };
  });

  // ---------- scheduled publish ----------
  r.post('/api/pages/:key/schedule', { auth: 'admin', schema: v.obj({ at: v.iso() }) }, (ctx) => {
    const key = keyOf(ctx);
    const at = Date.parse(ctx.body.at);
    if (!(at > app.clock.now())) throw E.badRequest('Choose a time in the future.', [{ field: 'at', message: 'must be in the future' }]);
    const p = pageRow(key);
    if (!p.draft && !footerDraft() && !navDraft()) throw E.conflict('There is no draft to schedule yet.', 'no_draft');
    const id = newId('sch');
    db.run('INSERT INTO publish_schedule (id, page_key, at, by_id, created_at) VALUES (?,?,?,?,?)', id, key, at, ctx.user.id, app.clock.now());
    audit(app, ctx.user, 'Scheduled a publish', `${app.pageTitle(key)} at ${iso(at)}`);
    return { schedule: { id, key, at: iso(at) } };
  });
  r.get('/api/publish-schedule', { auth: 'staff' }, () => ({
    items: db.all('SELECT s.id, s.page_key, s.at, u.display_name AS by FROM publish_schedule s LEFT JOIN users u ON u.id = s.by_id ORDER BY s.at').map((s) => ({ id: s.id, key: s.page_key, at: iso(s.at), by: s.by })),
  }));
  r.del('/api/publish-schedule/:id', { auth: 'admin' }, (ctx) => {
    const res = db.run('DELETE FROM publish_schedule WHERE id = ?', ctx.params.id);
    if (!res.changes) throw E.notFound('No such scheduled publish.');
    return { ok: true };
  });
  // Scheduler tick: run due publishes with whatever the draft holds at that moment.
  (app.tickHandlers = app.tickHandlers || []).push(() => {
    const due = db.all('SELECT * FROM publish_schedule WHERE at <= ? ORDER BY at', app.clock.now());
    for (const d of due) {
      db.run('DELETE FROM publish_schedule WHERE id = ?', d.id);
      try { publishPage(d.page_key, null, true); app.log('scheduled publish ran for', d.page_key); } catch (e) { app.log('scheduled publish skipped for', d.page_key, e.code || e.message); }
    }
  });

  // ---------- footer ----------
  r.get('/api/footer', { auth: 'guest' }, () => ({ footer: footerLive() }));
  r.get('/api/footer/draft', { auth: 'staff' }, () => ({ draft: footerDraft() }));
  r.put('/api/footer/draft', { auth: 'editor', schema: v.obj({ footer: footerSchema }) }, (ctx) => {
    assertSafeFooter(ctx.body.footer);
    db.run("INSERT INTO site_kv (key, value, version, updated_at) VALUES ('footer_draft', ?, 1, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", jstr(ctx.body.footer), app.clock.now());
    return { draft: ctx.body.footer };
  });
  r.del('/api/footer/draft', { auth: 'editor' }, () => { db.run("DELETE FROM site_kv WHERE key = 'footer_draft'"); return { ok: true }; });
  r.post('/api/footer/publish', { auth: 'admin' }, (ctx) => db.tx(() => {
    const fd = footerDraft();
    if (!fd) throw E.conflict('There is no footer draft to publish.', 'no_draft');
    const cur = db.get("SELECT version FROM site_kv WHERE key = 'footer_live'").version;
    db.run("UPDATE site_kv SET value = ?, version = ?, updated_at = ? WHERE key = 'footer_live'", jstr(fd), cur + 1, app.clock.now());
    db.run("DELETE FROM site_kv WHERE key = 'footer_draft'");
    audit(app, ctx.user, 'Published a page', 'Footer');
    return { version: cur + 1 };
  }));

  // ---------- banner ----------
  r.get('/api/banner', { auth: 'guest' }, () => ({ banner: bannerPublic() }));
  r.get('/api/banner/admin', { auth: 'staff' }, () => {
    const b = bannerRow();
    return { banner: b ? { on: !!b.on, version: b.version, text: b.text, link: b.link || '', tone: b.tone, start: b.start || null, end: b.end || null, state: bannerState(b, app.clock.now()) } : null };
  });
  const linkTarget = v.str({ max: 300, pattern: /^(https?:\/\/[^\s]+|#[A-Za-z0-9_\-/]*)?$/, patternMessage: 'must be https://..., http://... or #page' });
  r.put('/api/banner', { auth: 'admin', schema: v.obj({ text: v.str({ min: 1, max: 160 }), link: v.opt(linkTarget), tone: v.oneOf(['info', 'event', 'maint']), start: v.opt(v.nul(v.iso())), end: v.opt(v.nul(v.iso())) }) }, (ctx) => {
    const b = ctx.body;
    if (b.start && b.end && Date.parse(b.end) <= Date.parse(b.start)) throw E.badRequest('The end must be after the start.', [{ field: 'end', message: 'must be after start' }]);
    const cur = db.get("SELECT version FROM site_kv WHERE key = 'banner'");
    const val = jstr({ on: true, text: b.text, link: b.link || '', tone: b.tone, start: b.start || null, end: b.end || null });
    db.run("INSERT INTO site_kv (key, value, version, updated_at) VALUES ('banner', ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, version = excluded.version, updated_at = excluded.updated_at", val, (cur ? cur.version : 0) + 1, app.clock.now());
    audit(app, ctx.user, 'Published the site banner', b.text.slice(0, 40));
    const row = bannerRow();
    return { banner: { on: true, version: row.version, text: row.text, link: row.link, tone: row.tone, start: row.start, end: row.end, state: bannerState(row, app.clock.now()) } };
  });
  r.del('/api/banner', { auth: 'admin' }, (ctx) => {
    const cur = db.get("SELECT value, version FROM site_kv WHERE key = 'banner'");
    if (cur) { const b = parseJson(cur.value); b.on = false; db.run("UPDATE site_kv SET value = ?, version = ?, updated_at = ? WHERE key = 'banner'", jstr(b), cur.version + 1, app.clock.now()); }
    audit(app, ctx.user, 'Took down the site banner');
    return { ok: true };
  });

  // ---------- media slots ----------
  const slotOr404 = (id) => { const s = db.get('SELECT * FROM slots WHERE id = ?', id); if (!s) throw E.notFound('No such image slot.'); return s; };
  r.get('/api/slots', { auth: 'guest' }, (ctx) => {
    const staff = !!(ctx.user && ctx.user.staff);
    return { slots: db.all('SELECT * FROM slots ORDER BY rowid').map((s) => slotOut(s, staff)) };
  });
  const slotImg = v.obj({ assetId: v.str({ min: 1, max: 60 }), x: v.num({ min: 0, max: 100 }), y: v.num({ min: 0, max: 100 }), z: v.num({ min: 100, max: 1000 }), nw: v.int({ min: 1, max: 20000 }), nh: v.int({ min: 1, max: 20000 }), alt: v.str({ max: 120 }) });
  r.put('/api/slots/:id/draft', { auth: 'editor', schema: slotImg }, (ctx) => {
    const s = slotOr404(ctx.params.id);
    if (!assetExists(ctx.body.assetId)) throw E.badRequest('Unknown image.', [{ field: 'assetId', message: 'refers to an image that was not uploaded' }]);
    db.run('UPDATE slots SET draft = ? WHERE id = ?', jstr(ctx.body), s.id);
    return { slot: slotOut(slotOr404(s.id), true) };
  });
  r.post('/api/slots/:id/publish', { auth: 'admin' }, (ctx) => {
    const s = slotOr404(ctx.params.id);
    if (!s.draft) throw E.conflict('There is no draft image for this slot.', 'no_draft');
    db.run('UPDATE slots SET live = draft, draft = NULL, plain = 0, hist = hist + ? WHERE id = ?', s.live ? 1 : 0, s.id);
    audit(app, ctx.user, 'Published media', s.name);
    return { slot: slotOut(slotOr404(s.id), true) };
  });
  r.del('/api/slots/:id/draft', { auth: 'editor' }, (ctx) => { const s = slotOr404(ctx.params.id); db.run('UPDATE slots SET draft = NULL WHERE id = ?', s.id); return { slot: slotOut(slotOr404(s.id), true) }; });
  r.del('/api/slots/:id', { auth: 'admin' }, (ctx) => {
    const s = slotOr404(ctx.params.id);
    // Removing is a choice: the slot stays plain. The bundled picture does not come back unless staff ask for it (below).
    db.run('UPDATE slots SET live = NULL, plain = 1, hist = hist + ? WHERE id = ?', s.live ? 1 : 0, s.id);
    audit(app, ctx.user, 'Published media', `${s.name} removed`);
    return { slot: slotOut(slotOr404(s.id), true) };
  });
  // v0.5.23: show the bundled picture again in a slot that was cleared. It never replaces a published picture.
  r.post('/api/slots/:id/bundled', { auth: 'admin' }, (ctx) => {
    const s = slotOr404(ctx.params.id);
    if (!SLOT_FALLBACKS[s.id]) throw E.conflict('This slot has no bundled picture.', 'no_bundled');
    if (s.live) throw E.conflict('This slot has a published picture. Remove it first.', 'has_live');
    db.run('UPDATE slots SET plain = 0 WHERE id = ?', s.id);
    audit(app, ctx.user, 'Published media', `${s.name}: bundled picture shown again`);
    return { slot: slotOut(slotOr404(s.id), true) };
  });

  // ---------- icons and links ----------
  r.get('/api/icons', { auth: 'guest' }, () => ({ icons: iconsOut() }));
  r.post('/api/icons', {
    auth: 'admin',
    schema: v.obj({ name: v.str({ min: 1, max: 30 }), kind: v.oneOf(['built', 'upload']), spec: v.opt(v.obj({ shape: v.oneOf(D.ICON_SHAPES), color: v.oneOf(D.ICON_COLORS), sym: v.oneOf(D.ICON_SYMBOLS) })), assetId: v.opt(v.str({ max: 60 })) }),
  }, (ctx) => {
    const b = ctx.body;
    if (b.kind === 'built' && !b.spec) throw E.badRequest('A built icon needs a spec.', [{ field: 'spec', message: 'is required for built icons' }]);
    if (b.kind === 'upload') {
      if (!b.assetId) throw E.badRequest('An uploaded icon needs an image.', [{ field: 'assetId', message: 'is required for uploaded icons' }]);
      const a = db.get('SELECT purpose FROM assets WHERE id = ?', b.assetId);
      if (!a || a.purpose !== 'icon') throw E.badRequest('Upload the image with purpose "icon" first.', [{ field: 'assetId', message: 'must be an icon upload' }]);
    }
    const id = newId('i', 4);
    db.run('INSERT INTO icons (id, name, kind, spec, asset_id) VALUES (?,?,?,?,?)', id, b.name, b.kind, b.kind === 'built' ? jstr(b.spec) : null, b.kind === 'upload' ? b.assetId : null);
    audit(app, ctx.user, 'Changed icons or links', `icon ${b.name}`);
    return { icon: iconsOut().find((i) => i.id === id) };
  });
  r.del('/api/icons/:id', { auth: 'admin' }, (ctx) => {
    const res = db.run('DELETE FROM icons WHERE id = ?', ctx.params.id);
    if (!res.changes) throw E.notFound('No such icon.');
    db.run("UPDATE links SET icon = '' WHERE icon = ?", ctx.params.id);
    audit(app, ctx.user, 'Changed icons or links', 'icon removed');
    return { ok: true };
  });

  const linkSchema = v.obj({
    label: v.str({ min: 1, max: 40 }), type: v.oneOf(['page', 'web']), url: v.str({ min: 1, max: 300 }),
    icon: v.opt(v.str({ max: 60 })), style: v.opt(v.oneOf(['', 'gold'])), newTab: v.opt(v.bool()),
  });
  const linkCheck = (b) => {
    if (b.type === 'web' && !/^https?:\/\/[^\s]+$/.test(b.url)) throw E.badRequest('A web address must start with http:// or https://', [{ field: 'url', message: 'must start with http:// or https://' }]);
    if (b.type === 'page' && !app.isPageKey(b.url)) throw E.badRequest('Unknown page.', [{ field: 'url', message: 'must be a page key' }]);
    if (b.icon && !db.get('SELECT 1 AS x FROM icons WHERE id = ?', b.icon)) throw E.badRequest('Unknown icon.', [{ field: 'icon', message: 'does not exist' }]);
  };
  r.get('/api/links', { auth: 'guest' }, () => ({ links: linksOut() }));
  r.post('/api/links', { auth: 'admin', schema: linkSchema }, (ctx) => {
    const b = ctx.body; linkCheck(b);
    const id = newId('k', 3);
    db.run('INSERT INTO links (id, label, type, url, icon, style, new_tab) VALUES (?,?,?,?,?,?,?)', id, b.label, b.type, b.url, b.icon || '', b.style || '', b.newTab ? 1 : 0);
    audit(app, ctx.user, 'Changed icons or links', `link ${b.label}`);
    return { link: linksOut().find((l) => l.id === id) };
  });
  r.put('/api/links/:id', { auth: 'admin', schema: linkSchema }, (ctx) => {
    const b = ctx.body; linkCheck(b);
    const res = db.run('UPDATE links SET label = ?, type = ?, url = ?, icon = ?, style = ?, new_tab = ? WHERE id = ?', b.label, b.type, b.url, b.icon || '', b.style || '', b.newTab ? 1 : 0, ctx.params.id);
    if (!res.changes) throw E.notFound('No such link.');
    audit(app, ctx.user, 'Changed icons or links', `link ${b.label}`);
    return { link: linksOut().find((l) => l.id === ctx.params.id) };
  });
  r.del('/api/links/:id', { auth: 'admin' }, (ctx) => {
    const res = db.run('DELETE FROM links WHERE id = ?', ctx.params.id);
    if (!res.changes) throw E.notFound('No such link.');
    audit(app, ctx.user, 'Changed icons or links', 'link removed');
    return { ok: true };
  });

  // ---------- assets ----------
  const assetJson = v.obj({ purpose: v.oneOf(Object.keys(IMAGE_PURPOSES)), contentType: v.oneOf(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav']), data: v.str({ min: 8, max: 4800000, trim: false }) });
  // Two forms: raw image bytes (?purpose=) or JSON {purpose, contentType, data: base64}. No multipart (no parser, zero deps).
  r.add('POST', '/api/assets', { auth: 'user', limit: UPLOAD_BODY_MAX, raw: true }, (ctx) => {
    let purpose; let buf; let declared;
    if (ctx.body && ctx.body.__raw) {
      purpose = ctx.query.purpose; buf = ctx.body.__raw; declared = ctx.body.contentType;
      if (/^video\/(mp4|x-m4v|quicktime-mp4)$/.test(declared)) declared = 'video/mp4'; // browsers label .m4v files differently
      if (!IMAGE_PURPOSES[purpose]) throw E.badRequest('Unknown purpose.', [{ field: 'purpose', message: `must be one of: ${Object.keys(IMAGE_PURPOSES).join(', ')}` }]);
    } else {
      // Too big is 413 (as it was before the body limit was raised for animated maps), not a 400 about the field's length.
      if (ctx.body && typeof ctx.body.data === 'string' && ctx.body.data.length > 4800000) throw E.big();
      const clean = validate(assetJson, ctx.body);
      purpose = clean.purpose; declared = clean.contentType;
      if (!/^[A-Za-z0-9+/=\s]+$/.test(clean.data)) throw E.badRequest('The image data is not valid base64.', [{ field: 'data', message: 'must be base64' }]);
      buf = Buffer.from(clean.data, 'base64');
    }
    const cap = IMAGE_PURPOSES[purpose];
    // v0.4.4: the web page editor's own pictures and sounds may also be uploaded by a Web Page Editor; a world map picture stays Admin-only.
    if (cap.admin && ctx.user.staff !== 'admin' && !(cap.editor && ctx.user.staff === 'editor')) throw E.forbidden('Only an admin can upload that kind of image.', 'needs_admin');
    const info = cap.audio ? sniffAudio(buf) : (sniffImage(buf) || (cap.video ? sniffVideo(buf) : null));
    if (!info) throw new ApiError(415, 'unsupported_media_type', cap.audio ? 'That file is not an MP3, Ogg or WAV sound file.' : cap.video ? 'That file is not a PNG, JPEG, WebP, GIF or MP4. SVG is not accepted.' : 'That file is not a PNG, JPEG, WebP or GIF image. SVG is not accepted.');
    const animated = info.type === 'image/gif' || info.type === 'video/mp4';
    if (buf.length > (animated && cap.animMax ? cap.animMax : cap.max)) throw E.big();
    if (info.type === 'video/mp4' && !PLAYABLE_VIDEO.has(info.codec)) throw new ApiError(415, 'unsupported_media_type', info.codec ? `This MP4 uses the ${info.codec.trim()} video format, which most browsers cannot play. Export it again as H.264 (or AV1 or VP9) and upload that.` : 'This MP4 has no video track the table can play. Export it again as H.264 and upload that.');
    if (declared && declared !== info.type && !(cap.audio && declared.startsWith('audio/'))) throw new ApiError(415, 'unsupported_media_type', `The file is ${info.type} but was sent as ${declared}.`);
    const id = newId('ast', 10);
    db.run('INSERT INTO assets (id, owner_id, purpose, content_type, size, w, h, data, created_at) VALUES (?,?,?,?,?,?,?,?,?)', id, ctx.user.id, purpose, info.type, buf.length, info.w, info.h, buf, app.clock.now());
    return { asset: { id, url: assetUrl(id), bytes: buf.length, w: info.w, h: info.h, contentType: info.type } };
  });
  r.get('/api/assets/:id', { auth: 'guest' }, (ctx) => {
    const a = db.get('SELECT content_type, data, size, owner_id, purpose FROM assets WHERE id = ?', ctx.params.id);
    if (!a) throw E.notFound('No such image.');
    let cache = 'public, max-age=31536000, immutable';
    // A world or regional map picture is never served from here to anyone but staff: players get /api/world-map/image/..., with the fog painted in.
    if ((a.purpose === 'map' || a.purpose === 'worldmap') && db.get('SELECT 1 AS x FROM world_map_config WHERE bg_asset_id = ? UNION ALL SELECT 1 FROM regional_maps WHERE bg_asset_id = ? LIMIT 1', ctx.params.id, ctx.params.id)) {
      if (!ctx.user || ctx.user.staff !== 'admin') throw E.notFound('No such image.');
      cache = 'private, no-cache';
    }
    if (a.purpose === 'handout') {
      // Handout images follow the handout's reveal state: the uploader and the GM always, members only once it is revealed to the party.
      const h = db.get('SELECT h.reveal, g.gm_id, h.game_id FROM handouts h JOIN games g ON g.id = h.game_id WHERE h.asset_id = ?', ctx.params.id);
      const u = ctx.user;
      const ok = u && (a.owner_id === u.id || (h && (h.gm_id === u.id || (h.reveal === 'party' && db.get('SELECT 1 AS x FROM game_members WHERE game_id = ? AND user_id = ?', h.game_id, u.id)))));
      if (!ok) throw E.notFound('No such image.');
      cache = 'private, max-age=300';
    }
    const head = { 'Content-Type': a.content_type, 'Cache-Control': cache, 'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline', 'Accept-Ranges': 'bytes' };
    // Videos are fetched in pieces (Safari will not play one otherwise, and every browser seeks and loops this way). One range per request.
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(ctx.req.headers.range || '').trim());
    if (range && (range[1] || range[2])) {
      let start = range[1] ? +range[1] : Math.max(0, a.size - +range[2]);
      let end = range[1] && range[2] ? Math.min(+range[2], a.size - 1) : a.size - 1;
      if (start >= a.size || start > end) { ctx.res.writeHead(416, { ...head, 'Content-Range': `bytes */${a.size}` }); ctx.res.end(); return; }
      ctx.res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${a.size}`, 'Content-Length': end - start + 1 });
      ctx.res.end(Buffer.from(a.data).subarray(start, end + 1));
      return;
    }
    ctx.res.writeHead(200, { ...head, 'Content-Length': a.size });
    ctx.res.end(Buffer.from(a.data));
  });
  void clone;
}

