// staff/editor.js: the overlay web editor. The preview is the REAL page in a same-origin iframe (index.html?embed=1#/page?preview=1)
// so what staff see is what players get. All edits go into one draft document (tiles, per-device layout, sections, blocks); undo/redo is
// client-side over that document; every change autosaves the draft with baseRev. Publish, schedule, templates and history are server-side.
// v0.3.10: pictures are resized and framed on the page itself, inside the canvas (see imgedit.js). Outside the editor's frame there
// is exactly one control: the Webpage / Tablet / Mobile preview switch. Everything that edits, uploads or publishes is inside it.
import { fieldsOf } from '../tiletext.js';
import { TEXT_FIELDS, BORDERS, SEPARATORS, SCROLLS, GAPS } from '../rules/tilelook.js';
import { UPLOAD_MAX, mb } from '../rules/uploads.js';
import { draftHistory, autosaver } from './drafthistory.js';
import { html, raw, empty, api, fld, when, toLocalInput, fromLocalInput, isAdmin } from './common.js';
import { toast, dialog, confirmDialog, imgStyle, hasImg, debounce } from '../ui.js';
import { TYPES, AUD } from '../tiles.js';
import { SCOL, SPAD } from '../layout.js';
import { cropUpload } from '../crop.js';
import { refreshAll } from '../session.js';
import { soft, unavailable } from '../components.js';
import { snd } from '../sound.js';

import { icon, named, fileBtn } from '../symbols.js';
import { imageEditor } from './imgedit.js';
import { tileForm } from './tileform.js';
import { pagesManager } from './pagesmgr.js';
import { gridEditor } from './gridedit.js';
import { palette } from './palette.js';
import { icons as linksAndFooter } from './publish.js';
import { STY } from '../tiles.js';
const DEV = [['desktop', 'Webpage', 1280], ['tablet', 'Tablet', 820], ['phone', 'Mobile', 390]];
const clone = (o) => JSON.parse(JSON.stringify(o));
const rid = (p) => p + Math.random().toString(36).slice(2, 7);
const norm = (d) => { d.blocks = d.blocks || []; d.tiles = d.tiles || []; d.sections = d.sections || []; d.layout = d.layout || {}; d.removed = d.removed || []; for (const [k] of DEV) d.layout[k] = Object.assign({ order: [], span: {}, rows: {}, hide: [], start: {}, off: {} }, d.layout[k] || {}); return d; };
const ROUTE = { home: 'home', games: 'games', characters: 'characters', create: 'create', rulebook: 'rulebook', compendium: 'compendium', friends: 'friends', account: 'account', homebrew: 'homebrew', help: 'help', search: 'search', faq: 'faq', worldmap: 'worldmap', signin: 'signin', invite: 'invite/preview', notfound: 'page-not-found-preview' };

export function editor(S) {
  const ctx = S.ctx;
  let pages = [], key = ctx.route.query.page || '', doc = null, live = null, rev = 0, hasDraft = false, dirty = false, saving = false, msg = '', savedAt = 0;
  // v0.5.1 (board "Forge Grimoire A + C"): the selected tile, snap or free placement, which side panels show, which bands are folded.
  let gone = [];   // v0.5.2: built-in parts removed from this page: [{ id, label }]
  let sel = '', placeFree = false, showLayers = true, winAt = null, folded = new Set(), insertAfter = '', lf = null, lfLoaded = false;
  let tab = '', device = 'desktop', mode = 'edit', guides = false, known = [], slots = [], tpls = [], sched = [], footerDraft = false, ask = null, sample = {}, secSel = '', blkSel = '';
  let frame = null, lastSrc = '', frameScroll = 0, onKey = null, onResize = null, offGuides = null;
  const small = () => window.innerWidth < 1024;
  const pm = pagesManager({
    pages: () => pages, update: () => S.update(), preview: () => refreshPreview(),
    go: (k) => flush().then(() => { key = k; S.go('editor?page=' + encodeURIComponent(k)); }),
    reload: (gone) => flush().then(() => { if (gone && gone === key) { key = 'home'; S.go('editor?page=home'); } else S.reload(); }),
  });
  const lay = (d = device) => doc.layout[d];

  // ---------- draft document: edit, undo, autosave
  // v0.5.6: the undo/redo stacks and the debounced, one-at-a-time save are staff/drafthistory.js; this file owns the document.
  const H = draftHistory({ get: () => doc, set: (d) => { doc = d; } });
  const A = autosaver({ save: () => save() });
  function commit(fn) { H.commit(fn); touch(); }
  function touch() { dirty = true; msg = 'Saving'; A.touch(); S.update(); }
  function undo() { if (H.undo()) touch(); }
  function redo() { if (H.redo()) touch(); }
  async function save() {
    saving = true;
    try { const r = await api.put('/api/pages/' + encodeURIComponent(key) + '/draft', { doc, baseRev: hasDraft ? rev : 0 }); rev = r.draft.rev; hasDraft = true; dirty = false; msg = 'Draft saved'; savedAt = Date.now(); refreshPreview(); }
    catch (e) {
      if (e.code === 'stale_draft' || e.status === 409) { msg = 'Not saved: someone else changed this draft.'; staleDialog(); } else { msg = 'Not saved: ' + e.message; snd.error(); }
    }
    saving = false; S.update();
  }
  function staleDialog() {
    const d = dialog({ title: 'This draft was changed by someone else', testid: 'stale-dialog', modalOnly: true, body: html`<p>Another admin saved the draft after you opened it. Load their version to keep working, or overwrite it with yours.</p><div class="row"><button type="button" class="pill gold" data-act="sload">Load their version</button><button type="button" class="pill danger" data-act="sover">Overwrite with mine</button></div>`, events: { click: { sload: async () => { d.close(); await load(); S.update(); }, sover: async () => { d.close(); try { const r = await api.get('/api/pages/' + encodeURIComponent(key) + '/draft'); rev = r.draft ? r.draft.rev : 0; hasDraft = !!r.draft; await A.now(); } catch (e) { toast(e.message, 'error'); } } } } });
  }
  const flush = () => A.flush(dirty);

  // ---------- loading
  async function load() {
    pages = (await api.get('/api/pages')).pages.filter((p) => p.key !== 'staff');
    if (!key || !pages.some((p) => p.key === key)) key = (pages[0] || {}).key || 'home';
    const [lv, dr, sl, tp, sc, ft] = await Promise.all([api.get('/api/pages/' + encodeURIComponent(key)), api.get('/api/pages/' + encodeURIComponent(key) + '/draft'), api.get('/api/slots').catch(() => ({ slots: [] })), soft(api.get('/api/templates')), soft(api.get('/api/publish-schedule')), soft(api.get('/api/footer/draft'))]);
    live = lv; hasDraft = !!(dr.draft && !dr.draft.onlyExtras); rev = hasDraft ? dr.draft.rev : 0;
    doc = norm(clone(dr.draft && dr.draft.doc ? dr.draft.doc : lv.doc)); // WE-02: a footer- or menu-only draft never empties the editor
    await pm.load().catch(() => {}); dirty = false; H.reset(); msg = hasDraft ? 'Draft loaded' : 'No unpublished changes';
    slots = sl.slots || []; tpls = tp ? tp.templates || [] : null; sched = sc ? (sc.items || []).filter((x) => x.key === key) : []; footerDraft = !!(ft && ft.draft);
    // v0.4.4: is a request to publish this page waiting for an Admin?
    ask = ((await soft(api.get('/api/publish-requests'))) || { requests: [] }).requests.find((x) => x.key === key) || null;
    if (!sample.game) { const g = await api.games({ mine: 1, limit: 1 }).catch(() => ({ games: [] })); sample.game = (g.games || [])[0]; const c = await soft(api.get('/api/characters')); sample.char = c && (c.characters || [])[0]; }
  }
  const previewRoute = () => ({ room: sample.game ? 'room/' + encodeURIComponent(sample.game.id) : null, setup: sample.game ? 'setup/' + encodeURIComponent(sample.game.id) : null, sheet: sample.char ? 'sheet/' + encodeURIComponent(sample.char.id) : null, levelup: sample.char ? 'levelup/' + encodeURIComponent(sample.char.id) : null }[key] ?? ROUTE[key] ?? (key.startsWith('p-') ? 'p/' + key.slice(2) : null));
  const srcFor = () => { const r = previewRoute(); return r ? `/${r}?preview=1${mode === 'edit' ? '&edit=1' : ''}&v=${rev}` : ''; };
  let shell = null;
  const shellHtml = async () => { if (!shell) { const t = await (await fetch('/index.html')).text(); shell = t.replace('<html lang="en"', '<html lang="en" data-embed="1"'); } return shell; };

  // ---------- preview iframe (created imperatively inside a data-morph-skip host)
  function mountFrame(root) {
    const host = root.querySelector('#prev-host'); if (!host) return;
    if (!frame || frame.parentNode !== host) {
      host.textContent = ''; frame = document.createElement('iframe'); frame.title = 'Preview of the page'; frame.setAttribute('data-testid', 'preview-frame'); frame.className = 'prevframe'; lastSrc = '';
      
      host.appendChild(frame);
    }
    const dv = DEV.find((x) => x[0] === device), W = dv[2], avail = Math.max(280, host.parentElement.clientWidth - 24), k = Math.min(1, avail / W), H = small() ? 520 : Math.max(420, host.parentElement.clientHeight - 78);
    host.style.width = Math.round(W * k) + 'px'; host.style.height = H + 'px';
    frame.style.cssText = `width:${W}px;height:${Math.round(H / k)}px;transform:scale(${k});transform-origin:0 0;border:0;background:var(--surface-0)`;
    const src = srcFor();
    if (src && src !== lastSrc) { if (painting && Date.now() - painting < 5000) { again = true; return; } const soft = !!lastSrc && booted(); if (soft) { try { redraw(src); return; } catch { painting = 0; /* reload instead */ } } lastSrc = src; frame.dataset.route = src; frame.dataset.state = 'drawing'; shellHtml().then((h) => { if (frame && frame.dataset.route === src) frame.srcdoc = h; }); }
  }
  // v0.5.1 (K-07, WE-08): after a save the page inside the canvas is asked to draw itself again from the new draft. The frame is not
  // reloaded, so nothing blinks, the selection stays, and no half-loaded request is cut off. A reload is kept for a frame that has not started.
  const booted = () => { try { const d = frame.contentDocument; return !!(d && d.documentElement.dataset.embed === '1' && d.getElementById('view') && d.querySelector('.tile-cell,[data-slot],main,#view > *')); } catch { return false; } };
  // One redraw at a time: a second change that lands while the page is still drawing waits for it, so no request is cut off half way.
  let painting = 0, again = false, held = false;   // held: a redraw waited for someone typing on the page
  const redraw = (src) => { lastSrc = src; frame.dataset.route = src; frame.dataset.state = 'drawing'; const w = frame.contentWindow; painting = Date.now(); w.dispatchEvent(new w.HashChangeEvent('hashchange')); };
  function refreshPreview() {
    if (grid.typing()) { held = true; return; }
    if (painting && Date.now() - painting < 5000) { again = true; return; }
    try { if (frame && frame.contentWindow) frameScroll = frame.contentWindow.scrollY; } catch { /* ignore */ }
    const src = srcFor();
    if (frame && lastSrc && src && booted()) { try { redraw(src); return; } catch { painting = 0; /* fall through to a reload */ } }
    lastSrc = ''; mountFrame(document.querySelector('.ed') || document);
  }
  // the embedded page tells us each time it has painted; then we read its tiles and restore scroll and guides
  const onMsg = (e) => { if (e.origin !== location.origin || !frame || e.source !== frame.contentWindow || !e.data || e.data.type !== 'lyrian-preview-painted') return; painting = 0; if (again) { again = false; setTimeout(() => { if (srcFor() !== lastSrc) refreshPreview(); else frame.dataset.state = 'ready'; }, 0); } else frame.dataset.state = 'ready'; try { const w = frame.contentWindow; if (frameScroll) { w.scrollTo(0, frameScroll); frameScroll = 0; } w.document.body.dataset.guides = guides ? '1' : ''; } catch { /* ignore */ } readCells(); img.painted(mode === 'edit' && !small()); grid.painted(mode === 'edit' && !small()); };
  function readCells() {
    try {
      const d = frame.contentDocument;
      known = [...d.querySelectorAll('.tile-cell[data-tid]')].map((el) => { const h = el.querySelector('h1,h2,h3'); const mark = el.classList.contains('secmark'); return { id: el.dataset.tid, span: +el.dataset.def || 12, label: mark ? (el.textContent.split('Everything')[0].trim()) : el.dataset.label || (h && h.textContent.trim().slice(0, 50)) || el.dataset.tid, hidden: el.dataset.hidden === '1', req: el.dataset.req === '1', keep: el.dataset.keep === '1', mark }; });
      // Parts removed from this page are not drawn; the page hands their names over so they can be put back.
      try { gone = JSON.parse((d.getElementById('view') || {}).dataset.removed || '[]'); } catch { gone = []; }
      S.update();
    } catch { /* ignore */ }
  }
  function locate(id) { try { const el = frame.contentDocument.querySelector(`[data-tid="${CSS.escape(id)}"]`); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600); } } catch { /* ignore */ } }

  // ---------- pictures edited on the canvas (imgedit.js): it gives back new numbers, this writes them into the drafts
  const slotImg = (id) => { const s = slots.find((x) => x.id === id); if (!s) return null; const i = s.draft && hasImg(s.draft) ? s.draft : hasImg(s.live) ? s.live : null; return { s, i }; };
  const quiet = async (fn, text) => { try { await fn(); slots = (await api.get('/api/slots')).slots || []; msg = text; savedAt = Date.now(); refreshPreview(); } catch (e) { snd.error(); toast(e.message, 'error'); } S.update(); };
  const img = imageEditor({
    frame: () => frame,
    slot(id) { const r = slotImg(id); return r ? { has: !!r.i, name: r.s.name, ...(r.i ? { x: r.i.x, y: r.i.y, z: r.i.z } : {}) } : null; },
    block(id) { const b = doc.blocks.find((x) => x.id === id && x.t === 'image'); return b ? { has: !!b.assetId, name: b.alt || 'Image block', x: b.x, y: b.y, z: b.z, w: b.w, ratio: b.ratio } : null; },
    saveSlot(id, patch) { const r = slotImg(id); if (!r || !r.i) return; quiet(() => api.put('/api/slots/' + encodeURIComponent(id) + '/draft', { assetId: r.i.assetId, x: patch.x, y: patch.y, z: patch.z, nw: r.i.nw || 1, nh: r.i.nh || 1, alt: r.i.alt || r.s.name }), 'Picture draft saved'); },
    saveBlock(id, patch) { commit(() => { doc.blocks = doc.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)); }); },
    // A dropped or chosen file goes straight in, whole; it is then framed on the page with the handles, not in a separate window.
    async upload(kind, id, file) {
      try {
        if (file.size > UPLOAD_MAX[kind === 'slot' ? 'slot' : 'block']) throw new Error(`That picture is over ${mb(UPLOAD_MAX.block)} MB. Use a smaller file.`);
        // The file object belongs to the page inside the canvas; copy its bytes into one that belongs to this page before sending.
        const up = (await api.upload(kind === 'slot' ? 'slot' : 'block', new Blob([await file.arrayBuffer()], { type: file.type }))).asset;
        if (kind === 'slot') { const r = slotImg(id); await quiet(() => api.put('/api/slots/' + encodeURIComponent(id) + '/draft', { assetId: up.id, x: 50, y: 50, z: 100, nw: up.w || 1, nh: up.h || 1, alt: (r && r.i && r.i.alt) || (r && r.s.name) || '' }), 'Picture draft saved'); toast('Picture added as a draft. Publish the slot in the Media tab when you are happy.'); }
        else { commit(() => { doc.blocks = doc.blocks.map((b) => (b.id === id ? { ...b, assetId: up.id, x: 50, y: 50, z: 100 } : b)); }); toast('Picture added to the draft.'); }
      } catch (e) { snd.error(); toast(e.message, 'error'); }
    },
    say: (t) => toast(t, 'error'),
  });

  // ---------- layout operations (per device)
  const ensureOrder = () => { const L = lay(); const ids = known.map((k) => k.id); const rest = L.order.filter((i) => !ids.includes(i)); L.order = ids.concat(rest); };
  function move(id, dir) { commit(() => { ensureOrder(); const L = lay(), i = L.order.indexOf(id), j = i + dir; if (i < 0 || j < 0 || j >= L.order.length) return; [L.order[i], L.order[j]] = [L.order[j], L.order[i]]; }); }
  const spanOf = (id) => lay().span[id] || (known.find((k) => k.id === id) || {}).span || 12;
  function setSpan(id, n) { commit(() => { lay().span[id] = Math.min(12, Math.max(3, n)); const st = lay().start[id]; if (st) lay().start[id] = Math.min(st, 13 - lay().span[id]); }); }
  function setRows(id, n) { commit(() => { const r = Math.min(4, Math.max(1, n)); if (r === 1) delete lay().rows[id]; else lay().rows[id] = r; }); }
  function toggleHide(id) { commit(() => { const L = lay(); L.hide = L.hide.includes(id) ? L.hide.filter((x) => x !== id) : L.hide.concat(id); }); }
  function setStart(id, v) { commit(() => { const L = lay(), n = spanOf(id); if (!v) delete L.start[id]; else L.start[id] = Math.min(Math.max(1, v), 13 - n); }); }
  // ---------- tiles moved and sized on the canvas (gridedit.js) and in the layers list: one set of operations
  const staffTile = (id) => (String(id).startsWith('x-') ? doc.tiles.find((t) => 'x-' + t.id === id) : null);
  const info = (id) => { const k = known.find((x) => x.id === id); if (!k) return null; const L = lay(); return { label: k.label, span: spanOf(id), start: L.start[id] || 0, rows: L.rows[id] || 1, off: L.off[id] || 0, hidden: k.hidden, req: k.req, keep: k.keep, mark: k.mark, staff: !!staffTile(id) }; };
  const PLACE_KEYS = ['span', 'start', 'rows', 'off'];
  // "Tablet uses this placement": true while the tablet layout holds the same numbers as the Webpage layout for this tile.
  const tabletSame = (id) => PLACE_KEYS.every((k) => (doc.layout.tablet[k][id] ?? null) === (doc.layout.desktop[k][id] ?? null));
  const copyToTablet = (id) => { for (const k of PLACE_KEYS) { const v = doc.layout.desktop[k][id]; if (v === undefined) delete doc.layout.tablet[k][id]; else doc.layout.tablet[k][id] = v; } };
  function place(id, patch, pos = {}) {
    commit(() => {
      const L = lay(), same = device === 'desktop' && tabletSame(id);
      if (patch.span !== undefined) L.span[id] = Math.min(12, Math.max(3, Math.round(patch.span)));
      const n = L.span[id] || spanOf(id);
      if (patch.start !== undefined) { if (!patch.start) delete L.start[id]; else L.start[id] = Math.min(Math.max(1, Math.round(patch.start)), 13 - n); }
      else if (L.start[id]) L.start[id] = Math.min(L.start[id], 13 - n);
      if (patch.rows !== undefined) { const r = Math.min(4, Math.max(1, Math.round(patch.rows))); if (r === 1) delete L.rows[id]; else L.rows[id] = r; }
      if (patch.off !== undefined) { const o = Math.round(Math.min(11, Math.max(-11, Number(patch.off) || 0)) * 100) / 100; if (!o) delete L.off[id]; else L.off[id] = o; }
      if (pos.before || pos.after) { ensureOrder(); const o = L.order.filter((x) => x !== id); const i = o.indexOf(pos.before || pos.after); if (i >= 0) { o.splice(pos.before ? i : i + 1, 0, id); L.order = o; } }
      if (same) copyToTablet(id);
    });
  }
  // v0.5.12: words typed on the page itself. A staff tile gives its title and each of its one-piece texts; a text block its heading and words.
  const blockOf = (id) => (String(id).startsWith('b-') ? doc.blocks.find((b) => 'b-' + b.id === id && b.t === 'text') : null);
  function texts(id) {
    const t = staffTile(id), b = blockOf(id), out = {};
    if (t) return fieldsOf(t);
    if (b) { if (b.head) out.head = b.head; if (b.body) out.body = b.body; }
    return out;
  }
  function setText(id, f, val) {
    const t = staffTile(id), b = blockOf(id); val = String(val).replace(/\r/g, '').replace(/ /g, ' ');
    const item = /^items\.(\d+)\.(\d+)$/.exec(f);
    if (t && item) {   // one piece of one line of the tile's list: the rest of the list stays as it is
      const rows = String((t.cfg || {}).items || '').split('\n'), at = rows.map((x, i) => (x.trim() ? i : -1)).filter((i) => i >= 0)[+item[1]]; if (at === undefined) return false;
      const parts = rows[at].split('|').map((x) => x.trim()); const next = val.replace(/[|\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim(); if (parts[+item[2]] === next) return false; parts[+item[2]] = next;
      rows[at] = parts.join(' | '); const items = rows.join('\n').slice(0, 4000);
      commit(() => { doc.tiles = doc.tiles.map((o) => (o.id !== t.id ? o : { ...o, cfg: { ...o.cfg, items } })); }); return true;
    }
    if (f === 'title') { val = val.replace(/\n+/g, ' ').trim().slice(0, 80); if (!val) return false; } else val = val.replace(/\s+$/, '').slice(0, f === 'head' ? 80 : f === 'cfg.line' ? 200 : 4000);
    if (f === 'head' || f === 'cfg.line') val = val.replace(/\n+/g, ' ');
    if (t) { if ((f === 'title' ? t.title : (t.cfg || {})[f.slice(4)]) === val) return false; commit(() => { doc.tiles = doc.tiles.map((o) => (o.id !== t.id ? o : f === 'title' ? { ...o, title: val } : { ...o, cfg: { ...o.cfg, [f.slice(4)]: val } })); }); return true; }
    if (b && (f === 'head' || f === 'body')) { if (b[f] === val) return false; commit(() => { doc.blocks = doc.blocks.map((o) => (o.id === b.id ? { ...o, [f]: val } : o)); }); return true; }
    return false;
  }
  // v0.5.13: the look of a staff tile, set from the page's right-click menu. tx: a style for one of its text fields; border; the picture behind.
  const look = (id) => { const t = staffTile(id); return t ? { tx: t.tx || {}, border: t.border || '', bg: t.bg || null } : null; };
  const editTile = (t, fn) => commit(() => { doc.tiles = doc.tiles.map((o) => { if (o.id !== t.id) return o; const n = clone(o); fn(n); return n; }); });
  function setTx(id, group, patch) {
    const t = staffTile(id); if (!t || !TEXT_FIELDS.includes(group)) return;
    editTile(t, (n) => {
      const tx = n.tx || {}, st = patch ? { ...(tx[group] || {}), ...patch } : {};
      for (const k of Object.keys(st)) if (st[k] === '' || st[k] === 0 || st[k] === 1 && k === 'cols' || st[k] == null) delete st[k];
      if (Object.keys(st).length) tx[group] = st; else delete tx[group];
      if (Object.keys(tx).length) n.tx = tx; else delete n.tx;
    });
  }
  function setLook(id, patch) {
    const t = staffTile(id); if (!t) return;
    editTile(t, (n) => {
      if ('border' in patch) { if (patch.border && BORDERS[patch.border]) n.border = patch.border; else delete n.border; }
      if ('bg' in patch) { if (patch.bg && patch.bg.asset) n.bg = { asset: patch.bg.asset, dim: patch.bg.dim ?? (n.bg ? n.bg.dim : 50) ?? 50 }; else delete n.bg; }
      if ('dim' in patch && n.bg) n.bg = { ...n.bg, dim: Math.min(90, Math.max(0, Math.round(patch.dim))) };
    });
  }
  function pickBg(id) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp'; inp.dataset.testid = 'bg-file'; inp.hidden = true; document.body.appendChild(inp);
    inp.addEventListener('change', async () => { const f = inp.files[0]; inp.remove(); if (!f) return; try { const r = await cropUpload(f, { title: 'Picture behind the words', purpose: 'block', alt: '' }); if (r && r.assetId) setLook(id, { bg: { asset: r.assetId } }); } catch (e) { toast(e.message, 'error'); } });
    inp.click();
  }
  const select = (id) => { sel = id || ''; if (sel) { const k = known.find((x) => x.id === sel); if (k && k.mark) { secSel = sel.slice(4); tab = 'sections'; } } S.update(); grid.sync(); };
  function tool(name, id) {
    if (!id) return; const t = staffTile(id);
    if (name === 'narrow') place(id, { span: spanOf(id) - 1 }); else if (name === 'wide') place(id, { span: spanOf(id) + 1 });
    else if (name === 'center') { const n = spanOf(id); place(id, { start: Math.floor((12 - n) / 2) + 1, off: 0 }); }
    else if (name === 'hide') toggleHide(id); else if (name === 'earlier') move(id, -1); else if (name === 'later') move(id, 1);
    else if (name === 'settings') { if (t) tileDialog(t); } else if (name === 'bgpic') { if (t) pickBg(id); } else if (name === 'dup' && t) duplicateTile(t.id); else if (name === 'remove') removeAny(id);
    else if (name === 'insert') { sel = id; tab = 'add'; S.update(); const q = document.getElementById('tp-q'); if (q) q.focus(); }
  }
  // A tile dropped on the page from the Add tile drawer: made with its starting settings, right where it landed, and selected.
  function dropNew(type, pos = {}) {
    const T = TYPES[type]; if (!T || (T.staffOnly && key !== 'staff')) return;
    const rec = { id: rid('t'), type, title: T.l, style: T.style || 'card', aud: 'all', span: T.w, cfg: {} };
    commit(() => { doc.tiles.push(rec); ensureOrder(); const at = pos.before || pos.after; for (const [d] of DEV) { const L = lay(d); const i = at ? L.order.indexOf(at) : -1; if (i >= 0) L.order.splice(pos.before ? i : i + 1, 0, 'x-' + rec.id); else L.order.push('x-' + rec.id); } sel = 'x-' + rec.id; });
    toast(`${T.l} added to the draft. Click its words on the page to change them.`);
  }
  const grid = gridEditor({ frame: () => frame, selected: () => sel, select, info, free: () => placeFree, place, tool, device: () => device, dropNew, texts, setText, look, setTx, setLook, resume: () => { if (held) { held = false; refreshPreview(); } } });
  const pal = palette({ pageKey: () => key, update: () => S.update(), insertNote: () => (sel && info(sel) ? `after ${info(sel).label}` : 'at the end of the page'),
    pick(k) { const T = TYPES[k]; insertAfter = sel; tileDialog({ type: k, title: T.l, style: T.style || 'card', aud: 'all', span: T.w, cfg: {} }); },
    structure(k) { if (k === 'band') events.click.lyband(); else blockDialog(k === 'tiles' ? { t: 'tiles', head: '', cards: [] } : k === 'image' ? { t: 'image', ratio: '16/6', alt: '' } : { t: 'text', head: '', body: '' }); } });
  function duplicateTile(tid) { const t = clone(doc.tiles.find((x) => x.id === tid)); if (!t) return; t.id = rid('t'); t.title += ' copy'; commit(() => { doc.tiles.push(t); for (const [d] of DEV) { const L = lay(d); const i = L.order.indexOf('x-' + tid); if (i >= 0) L.order.splice(i + 1, 0, 'x-' + t.id); if (L.span['x-' + tid]) L.span['x-' + t.id] = L.span['x-' + tid]; } sel = 'x-' + t.id; }); }
  async function removeTile(tid, name) { if (await confirmDialog({ title: `Remove "${name}"?`, text: 'It disappears from the draft. You can undo this before you leave the editor.', yes: 'Remove tile', no: 'Keep tile', danger: true })) commit(() => { const id = 'x-' + tid; doc.tiles = doc.tiles.filter((t) => t.id !== tid); for (const [d] of DEV) { const L = lay(d); L.order = L.order.filter((i) => i !== id); L.hide = L.hide.filter((i) => i !== id); delete L.span[id]; delete L.rows[id]; delete L.start[id]; delete L.off[id]; } if (sel === id) sel = ''; }); }
  // v0.5.2: every tile can be deleted. A tile staff made is deleted for good (undo brings it back while the editor is open). A block is
  // deleted with its content. A part that belongs to the page itself is taken off this page and listed under "Removed from this page",
  // where it can be put back at any time. The sign-in form alone stays: without it nobody could sign in to restore it.
  async function removeAny(id) {
    const i = info(id); if (!i || i.mark) return; const t = staffTile(id);
    if (t) return removeTile(t.id, t.title);
    if (i.keep) { toast('The sign-in form cannot be removed: without it nobody, staff included, could sign in to put it back. It can be moved and sized.', 'error'); return; }
    const block = id.startsWith('b-') ? doc.blocks.find((b, n) => 'b-' + (b.id || n) === id) : null;
    if (!(await confirmDialog({ title: `Remove "${i.label}"?`, text: block ? 'This block and what is in it leave the draft. You can undo this before you leave the editor.' : `It leaves this page on every screen size once the draft is published. It is kept under "Removed from this page" in Layers, where you can put it back.${i.req ? ' This part is one the page was built around: check the page still does its job without it.' : ''}`, yes: 'Remove', no: 'Keep it', danger: true }))) return;
    commit(() => {
      if (block) doc.blocks = doc.blocks.filter((b) => b !== block); else doc.removed = [...new Set([...doc.removed, id])];
      for (const [d] of DEV) { const L = lay(d); L.order = L.order.filter((x) => x !== id); L.hide = L.hide.filter((x) => x !== id); for (const k of ['span', 'rows', 'start', 'off']) delete L[k][id]; }
      if (sel === id) sel = '';
    });
  }
  const restorePart = (id) => commit(() => { doc.removed = doc.removed.filter((x) => x !== id); });
  function breakAbove(id) { const s = { id: rid('s'), name: 'New section', pos: 'center', dark: 35, color: 'none', pad: 'md', fixed: false, width: 'full' }; commit(() => { ensureOrder(); doc.sections.push(s); for (const [d] of DEV) { const L = lay(d); const o = d === device ? L.order : L.order.slice(); if (d === device) { o.splice(o.indexOf(id), 0, 'sec-' + s.id); } else { const i = o.indexOf(id); if (i < 0) o.unshift('sec-' + s.id); else o.splice(i, 0, 'sec-' + s.id); L.order = o; } } secSel = s.id; tab = 'sections'; }); }

  // ---------- tile form
  // v0.3.11: the Add tile drawer and settings form live in tileform.js.
  function tileDialog(t0) {
    tileForm(t0, { pageKey: key, onSave(rec, isNew) { commit(() => { if (isNew) { if (tab === 'add') tab = ''; rec.id = rid('t'); doc.tiles.push(rec); const at = insertAfter || sel; if (at) { ensureOrder(); for (const [d] of DEV) { const L = lay(d); const i = L.order.indexOf(at); if (i >= 0) L.order.splice(i + 1, 0, 'x-' + rec.id); } } insertAfter = ''; sel = 'x-' + rec.id;  } else doc.tiles = doc.tiles.map((o) => (o.id === rec.id ? rec : o)); }); } });
  }
  // ---------- block form
  function blockDialog(b0) {
    const isNew = !b0.id; let b = clone(b0);
    const draw = () => html`<form data-form="blk">${isNew ? fld('Kind', 'bf-t', html`<select id="bf-t" data-change="bkind">${[['text', 'Text'], ['image', 'Image'], ['tiles', 'Scrolling cards']].map(([k, l]) => html`<option value="${k}" ${b.t === k ? 'selected' : ''}>${l}</option>`)}</select>`) : ''}
      ${b.t === 'text' ? html`${fld('Heading', 'bf-h', html`<input id="bf-h" name="head" maxlength="120" value="${b.head || ''}">`)}${fld('Text', 'bf-b', html`<textarea id="bf-b" name="body" rows="4" maxlength="2000">${b.body || ''}</textarea>`)}` : ''}
      ${b.t === 'image' ? html`<div class="row"><div class="secthumb" style="${b.assetId ? imgStyle({ url: '/api/assets/' + b.assetId }) : ''}"></div>${fileBtn('bf-up', 'Upload a picture', { cls: 'pill', data: 'data-change="bimg"', accept: 'image/png,image/jpeg,image/webp,image/gif' })}</div>${fld('Describe the picture', 'bf-alt', html`<input id="bf-alt" name="alt" maxlength="140" value="${b.alt || ''}">`)}${fld('Shape', 'bf-r', html`<select id="bf-r" name="ratio">${['16/6', '16/9', '21/9', '4/3', '1/1'].map((r) => html`<option ${b.ratio === r ? 'selected' : ''}>${r}</option>`)}</select>`)}` : ''}
      ${b.t === 'tiles' ? html`${fld('Heading', 'bf-h', html`<input id="bf-h" name="head" maxlength="120" value="${b.head || ''}">`)}${fld('Cards', 'bf-c', html`<textarea id="bf-c" name="cards" rows="5">${(b.cards || []).map((c) => c.title + ' | ' + c.text).join('\n')}</textarea>`, 'One per line: Title | Text')}` : ''}
      <div class="row"><button type="button" class="ib" data-act="close" ${named("Cancel")}>${icon("close")}</button><button type="submit" class="ib gold" ${named(isNew ? 'Add block' : 'Save block')}>${icon(isNew ? 'plus' : 'save')}</button></div></form>`;
    const d = dialog({ title: isNew ? 'Add a block' : 'Edit block', wide: true, testid: 'block-dialog', body: draw(), events: {
      change: {
        bkind(el) { b = { t: el.value, ...(el.value === 'tiles' ? { cards: [] } : {}), ...(el.value === 'image' ? { ratio: '16/6', alt: '' } : {}) }; d.update(draw()); },
        async bimg(el) { const f = el.files[0]; el.value = ''; if (!f) return; const r = await cropUpload(f, { title: 'Frame the picture', ratio: 16 / 6, purpose: 'block', maxBytes: 3 * 1024 * 1024, alt: b.alt || '' }); if (r) { b.assetId = r.assetId; if (r.alt) b.alt = r.alt; d.update(draw()); } },
      },
      submit: { blk(f) { const x = new FormData(f); const rec = { ...b }; if (rec.t === 'text') { rec.head = String(x.get('head') || ''); rec.body = String(x.get('body') || ''); } if (rec.t === 'image') { rec.alt = String(x.get('alt') || ''); rec.ratio = String(x.get('ratio') || '16/6'); } if (rec.t === 'tiles') { rec.head = String(x.get('head') || ''); rec.cards = String(x.get('cards') || '').split('\n').map((l) => l.split('|').map((s) => s.trim())).filter((c) => c[0]).map((c) => ({ title: c[0], text: c[1] || '' })); } d.close(); commit(() => { if (isNew) { rec.id = rid('b'); rec.layer = false; doc.blocks.push(rec); } else doc.blocks = doc.blocks.map((o) => (o.id === rec.id ? rec : o)); }); } },
    } });
  }
  const sec = () => doc.sections.find((s) => s.id === secSel);
  const patchSec = (id, ch) => commit(() => { doc.sections = doc.sections.map((s) => (s.id === id ? { ...s, ...ch } : s)); });

  // ---------- panels
  const tilesPanel = () => html`<div class="row"><button type="button" class="ib gold sm" data-act="tadd" data-testid="add-tile" ${named("Add a tile")}>${icon("plus")}</button></div>
    ${doc.tiles.map((t) => html`<div class="brow" data-key="${t.id}" data-testid="tile-${t.id}"><span class="chip">${(TYPES[t.type] || {}).l || t.type}</span><span class="grow">${t.title}</span><span class="sub">${AUD[t.aud] || ''}</span>
      <button type="button" class="ib sm" data-act="tedit" data-id="${t.id}" ${named("Edit")}>${icon("edit")}</button><button type="button" class="ib sm" data-act="tdup" data-id="${t.id}" ${named("Duplicate")}>${icon("duplicate")}</button><button type="button" class="ib sm danger" data-act="trm" data-id="${t.id}" data-name="${t.title}" ${named("Remove")}>${icon("trash")}</button></div>`)}${doc.tiles.length ? '' : empty('This page has no staff tiles yet.')}
    <div class="note">Built-in parts of the page (like the hero) are arranged, hidden or moved in the Arrange tab. Staff tiles are the ones you add here.</div>`;
  const arrangePanel = () => {
    const L = lay(), ids = known;
    return html`<div class="row"><span class="sub" data-testid="arrange-for">Arranging the ${DEV.find((x) => x[0] === device)[1]} layout. Switch with the Webpage, Tablet and Mobile buttons above the editor.</span><label class="opt" for="gd"><input type="checkbox" id="gd" data-change="guides" ${guides ? 'checked' : ''}><span>Grid guides</span></label></div>
      ${device === 'phone' ? html`<div class="note">On phones every tile is full width, one per row. Order and Hide still apply.</div>` : device === 'tablet' ? html`<div class="note">On tablets tiles are half or full width.</div>` : ''}
      ${ids.map((k, i) => { const w = spanOf(k.id), st = L.start[k.id] || 0, rows = L.rows[k.id] || 1; return html`<div class="arow ${k.hidden ? 'off' : ''}" data-key="${k.id}" draggable="true" data-drag="arow" data-id="${k.id}" data-testid="arrange-${k.id}"><div class="row"><span class="grip" aria-hidden="true">::</span><b class="grow">${k.label}</b>${k.hidden ? html`<span class="chip">Hidden</span>` : ''}${k.mark ? html`<span class="chip t">Section</span>` : ''}<button type="button" class="ib sm" data-act="loc" data-id="${k.id}" aria-label="Show ${k.label} in the preview" data-tip="Show ${k.label} in the preview">${icon("locate")}</button></div>
        <div class="row"><button type="button" class="ib sm" data-act="earlier" data-id="${k.id}" ${i ? '' : 'disabled'} ${named("Earlier")}>${icon("earlier")}</button><button type="button" class="ib sm" data-act="later" data-id="${k.id}" ${i < ids.length - 1 ? '' : 'disabled'} ${named("Later")}>${icon("later")}</button>
        ${k.mark ? '' : html`${device === 'phone' ? '' : html`<button type="button" class="ib sm" data-act="narrow" data-id="${k.id}" ${named("Narrower")}>${icon("narrower")}</button><button type="button" class="ib sm" data-act="wide" data-id="${k.id}" ${named("Wider")}>${icon("wider")}</button><button type="button" class="ib sm" data-act="short" data-id="${k.id}" ${named("Shorter")}>${icon("shorter")}</button><button type="button" class="ib sm" data-act="tall" data-id="${k.id}" ${named("Taller")}>${icon("taller")}</button>`}${k.req ? '' : html`<button type="button" class="ib sm" data-act="hide" data-id="${k.id}" ${named(k.hidden ? 'Show' : 'Hide')}>${icon(k.hidden ? 'reveal' : 'hide')}</button>`}<button type="button" class="ib sm" data-act="brk" data-id="${k.id}" ${named("Section break above")}>${icon("breakabove")}</button>`}</div>
        ${!k.mark && device === 'desktop' ? html`<div class="row"><label class="sub row" for="sp-${i}">Width ${w}<input type="range" id="sp-${i}" min="3" max="12" value="${w}" data-change="span" data-id="${k.id}" aria-label="Width of ${k.label}"></label><span class="sub">Position</span><button type="button" class="ib sm" data-act="snap" data-id="${k.id}" data-p="l" ${named("Left")}>${icon("alignl")}</button><button type="button" class="ib sm" data-act="snap" data-id="${k.id}" data-p="c" ${named("Center")}>${icon("alignc")}</button><button type="button" class="ib sm" data-act="snap" data-id="${k.id}" data-p="r" ${named("Right")}>${icon("alignr")}</button><button type="button" class="pill sm" data-act="nudge" data-id="${k.id}" data-n="-1" aria-label="Move one column left">-1</button><button type="button" class="pill sm" data-act="nudge" data-id="${k.id}" data-n="1" aria-label="Move one column right">+1</button>${st ? html`<button type="button" class="ib sm" data-act="snap" data-id="${k.id}" data-p="a" ${named("Auto")}>${icon("autoalign")}</button><span class="sub">column ${st}</span>` : ''}${rows > 1 ? html`<span class="sub">${rows} rows tall</span>` : ''}</div>` : ''}</div>`; })}
      ${ids.length ? '' : html`<div class="sub">The preview is loading. The page's parts appear here.</div>`}`;
  };
  const sectionsPanel = () => { const x = sec(); const o = (m, v) => Object.entries(m).map(([k]) => html`<option value="${k}" ${v === k ? 'selected' : ''}>${k}</option>`);
    return html`<div class="note">Break the page into bands. Tiles from a break down to the next break sit on that band's backdrop. Use "Section break above" in the Arrange tab, or add one at the top.</div><div class="row"><button type="button" class="ib gold sm" data-act="secnew" ${named("Add a section at the top")}>${icon("plus")}</button><button type="button" class="ib sm" data-act="secpage" ${named("Page background")}>${icon("scenes")}</button></div>
      ${doc.sections.map((s) => html`<div class="brow" data-key="${s.id}" ${s.id === secSel ? 'aria-current="true"' : ''}><span class="chip">${s.page ? 'Page' : 'Section'}</span><span class="grow">${s.name}</span>${s.assetId ? html`<span class="chip g">Image</span>` : ''}<button type="button" class="ib sm" data-act="secedit" data-id="${s.id}" ${named("Edit")}>${icon("edit")}</button><button type="button" class="ib sm danger" data-act="secrm" data-id="${s.id}" ${named("Remove")}>${icon("trash")}</button></div>`)}${doc.sections.length ? '' : html`<div class="sub">No sections yet. The page uses the normal background.</div>`}
      ${x ? html`<div class="card hi"><h3>${x.page ? 'Page background' : 'Section'}</h3>${fld('Name', 'sf-n', html`<input id="sf-n" data-change="sf" data-f="name" value="${x.name}" maxlength="40">`)}
        <div class="row"><div class="secthumb" style="${x.assetId ? imgStyle({ url: '/api/assets/' + x.assetId }) : ''}"></div>${fileBtn('sf-up', 'Upload a backdrop', { cls: 'pill sm', data: 'data-change="secimg"', accept: 'image/png,image/jpeg,image/webp,image/gif' })}${x.assetId ? html`<button type="button" class="ib sm" data-act="secimgrm" ${named("Remove image")}>${icon("trash")}</button>` : ''}</div>
        <div class="row">${fld('Colour', 'sf-c', html`<select id="sf-c" data-change="sf" data-f="color">${o(SCOL, x.color)}</select>`)}${fld('Padding', 'sf-p', html`<select id="sf-p" data-change="sf" data-f="pad">${o(SPAD, x.pad)}</select>`)}${fld('Image position', 'sf-pos', html`<select id="sf-pos" data-change="sf" data-f="pos">${['center', 'top', 'bottom'].map((p) => html`<option ${x.pos === p ? 'selected' : ''}>${p}</option>`)}</select>`)}${x.page ? '' : fld('Width', 'sf-w', html`<select id="sf-w" data-change="sf" data-f="width"><option value="full" ${x.width !== 'box' ? 'selected' : ''}>Full width</option><option value="box" ${x.width === 'box' ? 'selected' : ''}>Inside the page</option></select>`)}</div>
        <label class="f" for="sf-d">Darken the image (${x.dark || 0}%)<input type="range" id="sf-d" min="0" max="80" value="${x.dark || 0}" data-change="sf" data-f="dark"></label><label class="opt" for="sf-f"><input type="checkbox" id="sf-f" data-change="sf" data-f="fixed" ${x.fixed ? 'checked' : ''}><span>Keep the image still while scrolling</span></label>
        ${x.page ? fld('Scroll pips for this page', 'sf-sc', html`<select id="sf-sc" data-change="sf" data-f="scroll" data-testid="sf-scroll">${Object.entries(SCROLLS).map(([k, l]) => html`<option value="${k}" ${(x.scroll || '') === k ? 'selected' : ''}>${l}</option>`)}</select>`) : fld('Separator above this section', 'sf-sep', html`<select id="sf-sep" data-change="sf" data-f="sep" data-testid="sf-sep">${Object.entries(SEPARATORS).map(([k, l]) => html`<option value="${k}" ${(x.sep || '') === k ? 'selected' : ''}>${l}</option>`)}</select>`)}
        ${x.page ? html`<div class="sub">A column of small marks at the right edge of the page, one for each named section. The section in view is lit; a mark jumps to its section.</div>` : html`<div class="row">${fld('Space above this section', 'sf-gap', html`<select id="sf-gap" data-change="sf" data-f="gap" data-testid="sf-gap">${Object.entries(GAPS).map(([k, l]) => html`<option value="${k}" ${(x.gap || '') === k ? 'selected' : ''}>${l[0]}</option>`)}</select>`)}</div><label class="opt" for="sf-tall"><input type="checkbox" id="sf-tall" data-change="sf" data-f="tall" data-testid="sf-tall" ${x.tall ? 'checked' : ''}><span>Fill the height of the screen</span></label>`}</div>` : ''}`; };
  const blocksPanel = () => html`<div class="row"><button type="button" class="ib gold sm" data-act="badd" ${named("Add a block")}>${icon("plus")}</button></div>${doc.blocks.map((b, i) => html`<div class="brow" data-key="${b.id}"><span class="chip">${b.t === 'tiles' ? 'Cards' : b.t}</span><span class="grow">${b.head || b.alt || b.body || '(empty)'}</span><button type="button" class="ib sm" data-act="bup" data-i="${i}" ${i ? '' : 'disabled'} ${named("Earlier")}>${icon("earlier")}</button><button type="button" class="ib sm" data-act="bdn" data-i="${i}" ${i < doc.blocks.length - 1 ? '' : 'disabled'} ${named("Later")}>${icon("later")}</button><button type="button" class="ib sm" data-act="bedit" data-id="${b.id}" ${named("Edit")}>${icon("edit")}</button><button type="button" class="ib sm danger" data-act="brm" data-id="${b.id}" ${named("Remove")}>${icon("trash")}</button></div>`)}${doc.blocks.length ? '' : empty('No blocks. Blocks are text, pictures or scrolling cards that sit near the top of the page.')}`;
  const mediaPanel = () => html`<div class="note">Picture slots are fixed spots across the site. Uploading makes a draft you can see in the preview; publish the slot to show it to everyone.</div>${slots.map((s) => html`<div class="brow" data-key="${s.id}" data-testid="slot-${s.id}"><div class="secthumb" style="${hasImg(s.live || s.fallback) ? imgStyle(s.live || s.fallback) : ''}"></div><span class="grow"><b>${s.name}</b><div class="sub" data-testid="slot-state-${s.id}">${s.w} x ${s.h}${s.draft ? ' · draft waiting' : ''}${hasImg(s.live) ? '' : s.fallback ? ' · showing the bundled picture until you publish your own' : s.plain && s.hasBundled ? ' · cleared: plain background' : ' · empty'}</div></span>${fileBtn('slot-' + s.id, 'Upload', { cls: 'pill sm', data: `data-change="slotup" data-id="${s.id}"`, accept: 'image/png,image/jpeg,image/webp,image/gif' })}${s.draft ? html`${isAdmin() ? html`<button type="button" class="ib sm gold" data-act="slotpub" data-id="${s.id}" ${named("Publish slot")}>${icon("publish")}</button>` : ''}<button type="button" class="ib sm" data-act="slotdis" data-id="${s.id}" ${named("Discard draft")}>${icon("trash")}</button>` : ''}${hasImg(s.live) ? html`${isAdmin() ? html`<button type="button" class="ib sm danger" data-act="slotrm" data-id="${s.id}" data-name="${s.name}" ${named("Remove live")}>${icon("trash")}</button>` : ''}` : ''}${!hasImg(s.live) && s.fallback && isAdmin() ? html`<button type="button" class="ib sm danger" data-act="slotrm" data-id="${s.id}" data-name="${s.name}" data-bundled="1" data-testid="slot-clear-${s.id}" ${named("Clear the bundled picture")}>${icon("trash")}</button>` : ''}${!hasImg(s.live) && s.plain && s.hasBundled && isAdmin() ? html`<button type="button" class="ib sm" data-act="slotbundled" data-id="${s.id}" data-testid="slot-bundled-${s.id}" ${named("Show the bundled picture again")}>${icon("undo")}</button>` : ''}</div>`)}`;
  const publishPanel = () => html`<div class="note ${hasDraft || dirty ? '' : ''}" data-testid="draft-state">${hasDraft || dirty ? 'Draft, not live. Players cannot see this yet.' : 'No unpublished changes.'}${live ? ` Live version ${live.version}.` : ''}</div>
    ${ask ? html`<div class="note" role="status" data-testid="publish-ask">${ask.by.name} asked for this page to be published${ask.note ? html`: <q>${ask.note}</q>` : '.'} ${when(ask.at)}${ask.alsoFooter ? ' With the footer draft.' : ''}${ask.alsoNav ? ' With the menu draft.' : ''} <button type="button" class="pill sm" data-act="askback" data-testid="ask-back">${isAdmin() ? 'Send back' : 'Withdraw the request'}</button></div>` : ''}
    ${isAdmin() ? html`<div class="row"><button type="button" class="ib gold" data-act="publish" ${hasDraft || dirty || (footerDraft && alsoFooter) || (pm.hasNavDraft() && alsoNav) ? '' : 'disabled'} data-testid="publish" ${named("Publish")}>${icon("publish")}</button><button type="button" class="ib danger" data-act="discard" ${hasDraft ? '' : 'disabled'} ${named("Discard draft")}>${icon("trash")}</button></div>` : html`<div class="sub" data-testid="editor-role-note">You are a Web Page Editor: you edit drafts, and an Admin makes them live.</div><form class="row" data-form="askpub"><label class="f grow" for="ask-note">Note for the Admins (optional)<input type="text" id="ask-note" name="note" maxlength="300" data-testid="ask-note"></label><button type="submit" class="pill gold" ${hasDraft || dirty || (footerDraft && alsoFooter) || (pm.hasNavDraft() && alsoNav) ? '' : 'disabled'} data-testid="ask-publish">Ask an Admin to publish</button><button type="button" class="ib danger" data-act="discard" ${hasDraft ? '' : 'disabled'} ${named("Discard draft")}>${icon("trash")}</button></form>`}
    ${footerDraft ? html`<label class="opt" for="pf"><input type="checkbox" id="pf" data-change="alsofooter" ${alsoFooter ? 'checked' : ''}><span>Publish the footer draft too</span></label>` : ''}
    ${pm.hasNavDraft() ? html`<label class="opt" for="pn"><input type="checkbox" id="pn" data-change="alsonav" ${alsoNav ? 'checked' : ''}><span>Publish the menu draft too</span></label>` : ''}
    ${isAdmin() ? html`<h3>Schedule</h3><form class="row" data-form="sched">${fld('Publish this draft at', 'sc-at', html`<input type="datetime-local" id="sc-at" name="at" required>`)}<button type="submit" class="ib sm" ${hasDraft ? '' : 'disabled'} ${named("Schedule")}>${icon("schedule")}</button></form>${sched.map((s) => html`<div class="row"><span class="grow">${when(s.at)}</span><button type="button" class="ib sm danger" data-act="unsched" data-id="${s.id}" ${named("Cancel")}>${icon("close")}</button></div>`)}${sched.length ? '' : html`<div class="sub">Nothing is scheduled for this page.</div>`}` : ''}
    <h3>Templates</h3>${tpls === null ? unavailable('Templates') : html`<div class="row">${fld('Apply a template', 'tp-s', html`<select id="tp-s"><option value="">Choose one</option>${tpls.map((t) => html`<option value="${t.id}">${t.name}</option>`)}</select>`)}<button type="button" class="ib sm" data-act="tplapply" ${named("Apply to this draft")}>${icon("check")}</button></div><form class="row" data-form="tplsave">${fld('Save this page as a template', 'tp-n', html`<input id="tp-n" name="name" maxlength="60" placeholder="${(pages.find((p) => p.key === key) || {}).title || key} arrangement">`)}<button type="submit" class="ib sm" ${named("Save template")}>${icon("save")}</button></form>`}
    <div class="sub">Earlier versions are kept in History.</div>`;
  let alsoFooter = false, alsoNav = false;

  // ---------- Layers (board callouts 5 and 6): the page as a tree, bands holding their tiles, in this screen size's order
  const layersPanel = () => {
    const groups = [{ band: null, items: [] }]; for (const k of known) { if (k.mark) groups.push({ band: k, items: [] }); else groups[groups.length - 1].items.push(k); }
    const row = (k, inBand) => html`<li><button type="button" class="ly ${inBand ? 'in' : ''} ${k.hidden ? 'off' : ''}" data-act="lysel" data-id="${k.id}" aria-current="${String(sel === k.id)}" data-testid="layer-${k.id}">${k.label}${k.hidden ? ' (hidden)' : ''}</button></li>`;
    const pageBgSec = doc.sections.find((x) => x.page);
    return html`<aside class="ed-layers" aria-label="Layers" data-testid="layers"><span class="lbl">Layers · ${DEV.find((x) => x[0] === device)[1]}</span>
      <ul class="lylist">
        <li><button type="button" class="ly" data-act="secpage" aria-current="${String(tab === 'sections' && !!pageBgSec && secSel === pageBgSec.id)}" data-testid="layer-pagebg">Page background</button></li>
        ${groups.map((g) => (g.band ? html`<li><div class="lyband"><button type="button" class="lyfold" data-act="lyfold" data-id="${g.band.id}" aria-expanded="${String(!folded.has(g.band.id))}" aria-label="${folded.has(g.band.id) ? 'Open' : 'Fold'} the band ${g.band.label.replace(/^Section break: /, '')}"><span class="caret ${folded.has(g.band.id) ? '' : 'open'}" aria-hidden="true"></span></button><button type="button" class="ly grow" data-act="lysel" data-id="${g.band.id}" aria-current="${String(sel === g.band.id)}" data-testid="layer-${g.band.id}">${g.band.label.replace(/^Section break: /, '')} band</button></div>${folded.has(g.band.id) ? '' : html`<ul class="lylist">${g.items.map((k) => row(k, true))}</ul>`}</li>` : g.items.map((k) => row(k, false))))}
      </ul>
      ${doc.removed.length ? html`<span class="lbl">Removed from this page</span><ul class="lylist" data-testid="layers-removed">${doc.removed.map((id) => html`<li class="lyband"><span class="ly off grow">${(gone.find((g) => g.id === id) || {}).label || id}</span><button type="button" class="ib sm" data-act="lyrestore" data-id="${id}" data-testid="restore-${id}" ${named(`Put ${(gone.find((g) => g.id === id) || {}).label || id} back on this page`)}>${icon('undo')}</button></li>`)}</ul>` : ''}
      ${known.length ? '' : html`<div class="sub">The page is loading. Its parts appear here.</div>`}
      <div class="row"><button type="button" class="ly" data-act="tab" data-t="links" data-testid="layer-footer">Footer words (every page)</button></div>
      <div class="row lytools"><button type="button" class="ib sm gold" data-act="tadd" data-testid="layer-add-tile" ${named('Add tile')}>${icon('plus')}</button><button type="button" class="ib sm" data-act="lyband" data-testid="layer-add-band" ${named(sel && !(info(sel) || {}).mark ? 'Add a section band above the selected tile' : 'Add a section band at the top')}>${icon('band')}</button><button type="button" class="ib sm" data-act="tab" data-t="media" ${named('Media slots')}>${icon('mediaslots')}</button><button type="button" class="ib sm" data-act="tab" data-t="links" data-testid="layer-links" ${named('Icons and links')}>${icon('sitelinks')}</button><button type="button" class="ib sm" data-act="tab" data-t="links" ${named('Footer')}>${icon('footer')}</button></div></aside>`;
  };
  // v0.5.12: the Inspector is gone, on the owner's word. A tile's words are typed on the page (gridedit.js); the other panels are windows.
  const linksPanel = () => { if (!lf) lf = linksAndFooter(S); if (!lfLoaded) { lfLoaded = true; lf.load().then(() => S.update()).catch(() => {}); return html`<div class="sub">Loading.</div>`; } return html`<span class="lbl">Icons, links and footer</span>${lf.view()}`; };

  const panel = () => ({ add: pal.html, links: linksPanel, tiles: tilesPanel, arrange: arrangePanel, sections: sectionsPanel, blocks: blocksPanel, media: mediaPanel, pages: pm.panel, publish: publishPanel })[tab]();
  async function doPublish() {
    const p = pages.find((x) => x.key === key) || {};
    if (!(await confirmDialog({ title: `Publish ${p.title || key}?`, text: 'Players will see this right away. The earlier version is kept in History.', yes: 'Publish', no: 'Not yet' }))) return;
    try { await flush(); const r = await api.post(`/api/pages/${encodeURIComponent(key)}/publish`, { alsoFooter: !!(footerDraft && alsoFooter), alsoNav: !!(pm.hasNavDraft() && alsoNav) }); alsoFooter = false; alsoNav = false; snd.confirm(); toast('Published. Recorded in the audit log.'); hasDraft = false; dirty = false; await refreshAll(); await S.reload(); await afterLoad(); } catch (e) { snd.error(); toast(e.code === 'conflict' || e.status === 409 ? 'There is nothing to publish. Make a change first.' : e.message, 'error'); }
  }
  async function afterLoad() { /* iframe reloads through S.update -> mountFrame */ lastSrc = ''; }
  const slotCall = async (fn, ok) => { try { await fn(); snd.confirm(); toast(ok); slots = (await api.get('/api/slots')).slots || []; await refreshAll(); refreshPreview(); S.update(); } catch (e) { snd.error(); toast(e.message, 'error'); } };

  // The icons, links and footer editor (staff/publish.js) is shown in the right column; its handlers are passed through to it.
  const lfEvents = (kind) => { if (!lf) lf = linksAndFooter(S); const m = (lf.events || {})[kind] || {}; return Object.fromEntries(Object.keys(m).map((k) => [k, (...a) => m[k](...a)])); };
  const events = {
    click: {
      ...pm.events.click, ...lfEvents('click'),
      tab(el) { tab = el.dataset.t; S.update(); }, win(el) { tab = tab === el.dataset.t ? '' : el.dataset.t; S.update(); }, winclose() { tab = ''; S.update(); }, mode(el) { mode = el.dataset.m; if (mode !== 'edit') { img.clear(); grid.clear(); } S.update(); }, dev(el) { device = el.dataset.d; S.update(); refreshPreview(); },
      undo, redo, tadd() { tab = 'add'; S.update(); const q = document.getElementById('tp-q'); if (q) q.focus(); },
      ...pal.events.click,
      lysel(el) { select(el.dataset.id); locate(el.dataset.id); },
      lyrestore(el) { restorePart(el.dataset.id); },
      partrm() { return removeAny(sel); },
      lyfold(el) { const id = el.dataset.id; if (folded.has(id)) folded.delete(id); else folded.add(id); S.update(); },
      lyband() { const i = sel ? info(sel) : null; if (i && !i.mark) breakAbove(sel); else events.click.secnew(); tab = 'sections'; S.update(); },
      placemode(el) { placeFree = el.dataset.m === 'free'; S.update(); },
      toggle(el) { if (el.dataset.w === 'layers') showLayers = !showLayers; else { guides = !guides; try { frame.contentDocument.body.dataset.guides = guides ? '1' : ''; } catch { /* ignore */ } } S.update(); setTimeout(() => { mountFrame(document.querySelector('.ed') || document); grid.sync(); }, 0); },
      tedit(el) { tileDialog(doc.tiles.find((t) => t.id === el.dataset.id)); },
      tdup(el) { duplicateTile(el.dataset.id); },
      trm(el) { return removeTile(el.dataset.id, el.dataset.name); },
      loc: (el) => locate(el.dataset.id), earlier: (el) => move(el.dataset.id, -1), later: (el) => move(el.dataset.id, 1),
      narrow: (el) => setSpan(el.dataset.id, spanOf(el.dataset.id) - 1), wide: (el) => setSpan(el.dataset.id, spanOf(el.dataset.id) + 1),
      short: (el) => setRows(el.dataset.id, (lay().rows[el.dataset.id] || 1) - 1), tall: (el) => setRows(el.dataset.id, (lay().rows[el.dataset.id] || 1) + 1),
      hide: (el) => toggleHide(el.dataset.id), brk: (el) => breakAbove(el.dataset.id),
      snap(el) { const id = el.dataset.id, n = spanOf(id), p = el.dataset.p; place(id, { start: p === 'l' ? 1 : p === 'c' ? Math.floor((12 - n) / 2) + 1 : p === 'r' ? 13 - n : 0, off: 0 }); },
      nudge(el) { const id = el.dataset.id, L = lay(); setStart(id, (L.start[id] || 1) + +el.dataset.n); },
      secnew() { const s = { id: rid('s'), name: 'New section', pos: 'center', dark: 35, color: 'none', pad: 'md', fixed: false, width: 'full' }; commit(() => { doc.sections.push(s); for (const [d] of DEV) lay(d).order.unshift('sec-' + s.id); secSel = s.id; }); },
      secpage() { tab = 'sections'; let p = doc.sections.find((s) => s.page); if (!p) { p = { id: rid('p'), name: 'Page background', page: true, pos: 'center', dark: 35, color: 'none', pad: 'md', fixed: false, width: 'full' }; commit(() => { doc.sections.push(p); }); } secSel = p.id; S.update(); },
      secedit(el) { secSel = el.dataset.id; S.update(); },
      async secrm(el) { if (await confirmDialog({ title: 'Remove this section?', text: 'The tiles stay; they just lose the backdrop.', yes: 'Remove section', no: 'Keep section', danger: true })) commit(() => { const id = el.dataset.id; doc.sections = doc.sections.filter((s) => s.id !== id); for (const [d] of DEV) lay(d).order = lay(d).order.filter((i) => i !== 'sec-' + id); if (secSel === id) secSel = ''; }); },
      secimgrm() { patchSec(secSel, { assetId: '' }); },
      badd() { blockDialog({ t: 'text', head: '', body: '' }); }, bedit(el) { blockDialog(doc.blocks.find((b) => b.id === el.dataset.id)); },
      bup(el) { const i = +el.dataset.i; commit(() => { [doc.blocks[i - 1], doc.blocks[i]] = [doc.blocks[i], doc.blocks[i - 1]]; }); }, bdn(el) { const i = +el.dataset.i; commit(() => { [doc.blocks[i + 1], doc.blocks[i]] = [doc.blocks[i], doc.blocks[i + 1]]; }); },
      async brm(el) { if (await confirmDialog({ title: 'Remove this block?', text: 'You can undo this before you leave the editor.', yes: 'Remove block', no: 'Keep block', danger: true })) commit(() => { doc.blocks = doc.blocks.filter((b) => b.id !== el.dataset.id); }); },
      slotpub: (el) => slotCall(() => api.post('/api/slots/' + encodeURIComponent(el.dataset.id) + '/publish', {}), 'Published. Recorded in the audit log.'),
      slotdis: (el) => slotCall(() => api.del('/api/slots/' + encodeURIComponent(el.dataset.id) + '/draft'), 'Draft discarded.'),
      slotbundled: (el) => slotCall(() => api.post('/api/slots/' + encodeURIComponent(el.dataset.id) + '/bundled', {}), 'The bundled picture is showing again.'),
      async slotrm(el) { if (await confirmDialog({ title: el.dataset.bundled ? `Clear the bundled picture from "${el.dataset.name}"?` : `Remove the live picture from "${el.dataset.name}"?`, text: 'The slot goes plain for everyone and stays plain until you publish a picture or bring the bundled one back. This is recorded in the audit log.', yes: 'Remove picture', no: 'Keep picture', danger: true })) slotCall(() => api.del('/api/slots/' + encodeURIComponent(el.dataset.id)), 'Picture removed.'); },
      publish: doPublish,
      async askback() { try { await api.del(`/api/pages/${encodeURIComponent(key)}/publish-request`); ask = null; toast(isAdmin() ? 'Sent back. The draft is kept.' : 'Request withdrawn. The draft is kept.'); } catch (e) { snd.error(); toast(e.message, 'error'); } S.update(); },
      async discard() { if (await confirmDialog({ title: 'Discard this draft?', text: 'The live page stays as it is. Your changes to the draft are lost.', yes: 'Discard draft', no: 'Keep editing', danger: true })) { try { A.cancel(); await api.del('/api/pages/' + encodeURIComponent(key) + '/draft'); snd.confirm(); toast('Draft discarded.'); await S.reload(); } catch (e) { toast(e.message, 'error'); } } },
      unsched: async (el) => { try { await api.del('/api/publish-schedule/' + encodeURIComponent(el.dataset.id)); toast('Schedule cancelled.'); await S.reload(); } catch (e) { toast(e.message, 'error'); } },
      async tplapply() { const id = document.getElementById('tp-s').value; if (!id) { toast('Choose a template first.'); return; } if (await confirmDialog({ title: 'Apply this template?', text: 'It replaces the tiles, layout and sections in this draft. You can undo before you leave the editor.', yes: 'Apply template', no: 'Cancel' })) { try { await flush(); const r = await api.post(`/api/pages/${encodeURIComponent(key)}/apply-template`, { templateId: id }); H.mark(); doc = norm(clone(r.draft.doc)); rev = r.draft.rev; hasDraft = true; toast('Template applied to the draft.'); refreshPreview(); S.update(); } catch (e) { toast(e.message, 'error'); } } },
    },
    change: {
      page(el) { flush().then(() => { key = el.value; S.go('editor?page=' + key); }); }, guides(el) { guides = el.checked; try { frame.contentDocument.body.dataset.guides = guides ? '1' : ''; } catch { /* ignore */ } },
      span(el) { setSpan(el.dataset.id, +el.value); },
      sf(el) { const f = el.dataset.f; patchSec(secSel, { [f]: el.type === 'checkbox' ? el.checked : f === 'dark' ? +el.value : (f === 'sep' || f === 'scroll' || f === 'gap') && !el.value ? undefined : el.value }); },
      async secimg(el) { const f = el.files[0]; el.value = ''; if (!f) return; const r = await cropUpload(f, { title: 'Frame the backdrop', ratio: 16 / 6, purpose: 'section', maxBytes: 3 * 1024 * 1024, alt: '' }); if (r) patchSec(secSel, { assetId: r.assetId }); },
      async slotup(el) { const f = el.files[0], id = el.dataset.id; el.value = ''; if (!f) return; const s = slots.find((x) => x.id === id); const r = await cropUpload(f, { title: `Frame the picture for ${s.name}`, ratio: s.w / s.h, purpose: 'slot', minW: s.w, minH: s.h, alt: s.name }); if (r) slotCall(() => api.put('/api/slots/' + encodeURIComponent(id) + '/draft', { assetId: r.assetId, x: r.x, y: r.y, z: r.z, nw: r.nw, nh: r.nh, alt: r.alt || s.name }), 'Draft saved. It shows in the preview. Publish the slot when you are happy.'); },
      alsofooter(el) { alsoFooter = el.checked; S.update(); }, alsonav(el) { alsoNav = el.checked; S.update(); },
      ...pm.events.change, ...lfEvents('change'),
    },
    submit: {
      ...lfEvents('submit'),
      askpub: async (f) => { try { await flush(); const r = await api.post(`/api/pages/${encodeURIComponent(key)}/publish-request`, { note: String(new FormData(f).get('note') || '').trim(), alsoFooter: !!(footerDraft && alsoFooter), alsoNav: !!(pm.hasNavDraft() && alsoNav) }); ask = r.request; snd.confirm(); toast('Sent. The Admins have been told.'); } catch (e) { snd.error(); toast(e.message, 'error'); } S.update(); },
      sched: async (f) => { try { await flush(); await api.post(`/api/pages/${encodeURIComponent(key)}/schedule`, { at: fromLocalInput(new FormData(f).get('at')) }); toast('Scheduled. Recorded in the audit log.'); await S.reload(); } catch (e) { toast(e.message, 'error'); } },
      tplsave: async (f) => { const nm = String(new FormData(f).get('name') || '').trim() || ((pages.find((p) => p.key === key) || {}).title || key) + ' arrangement'; try { await flush(); await api.post('/api/templates', { name: nm, fromPage: key }); toast('Template saved.'); await S.reload(); } catch (e) { toast(e.message, 'error'); } },
    },
    input: { ...pal.events.input },
    dragstart: { ...pm.events.dragstart, ...pal.events.dragstart, arow(el, e) { e.dataTransfer.setData('text/plain', el.dataset.id); e.dataTransfer.effectAllowed = 'move'; } },
    dragover: (e) => { if (e.target.closest && e.target.closest('.arow')) e.preventDefault(); },
    drop(e) { if (pm.drop(e)) return; const t = e.target.closest && e.target.closest('.arow'); if (!t || t.classList.contains('navrow')) return; e.preventDefault(); const from = e.dataTransfer.getData('text/plain'), to = t.dataset.id; if (!from || from === to) return; commit(() => { ensureOrder(); const o = lay().order; o.splice(o.indexOf(from), 1); o.splice(o.indexOf(to), 0, from); }); },
  };

  return {
    async load() { await load(); },
    view() {
      if (!doc) return '';
      const p = pages.find((x) => x.key === key) || {}, prev = previewRoute();
      const seg = (label, act, cur, opts, tid) => html`<div class="seg" role="group" aria-label="${label}">${opts.map(([k, l]) => html`<button type="button" data-act="${act}" data-m="${k}" aria-pressed="${String(cur === k)}" data-testid="${tid}-${k}">${l}</button>`)}</div>`;
      const tog = (w, on, label, sym, tid) => html`<button type="button" class="ib sm ${on ? 'on' : ''}" data-act="toggle" data-w="${w}" aria-pressed="${String(on)}" data-testid="${tid}" ${named(label)}>${icon(sym)}</button>`;
      const head = html`<div class="row ed-bar" data-testid="ed-bar">${small() ? '' : html`<a class="ib sm" href="#/staff" data-testid="ed-exit" ${named('Leave the editor: back to the staff area')}>${icon('back')}</a>`}${small() ? '' : tog('layers', showLayers, 'Show or hide layers', 'layers', 'tog-layers')}
        <label class="row" for="ed-p"><span class="lbl">Page</span><select id="ed-p" data-change="page" data-testid="page-picker">${pages.map((x) => html`<option value="${x.key}" ${x.key === key ? 'selected' : ''}>${x.title || x.key}${x.hasDraft ? ' (draft)' : ''}</option>`)}</select></label>
        ${small() ? '' : html`<button type="button" class="ib sm" data-act="tab" data-t="pages" data-testid="open-pages" ${named('Pages: new, remove, reorder links')}>${icon('pagesadd')}</button>`}
        <span class="chip ${hasDraft || dirty ? 't' : ''}" data-testid="save-state" role="status">${msg}${savedAt ? ' ' + new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span><span class="grow"></span>
        ${small() ? '' : html`<button type="button" class="ib sm" data-act="undo" ${H.canUndo() ? '' : 'disabled'} data-testid="undo" ${named("Undo")}>${icon("undo")}</button><button type="button" class="ib sm" data-act="redo" ${H.canRedo() ? '' : 'disabled'} data-testid="redo" ${named("Redo")}>${icon("redo")}</button>
          ${seg('Placement', 'placemode', placeFree ? 'free' : 'snap', [['snap', 'Snap to grid'], ['free', 'Free']], 'place')}${tog('guides', guides, 'Grid guides', 'gridguides', 'tog-guides')}`}
        <div class="seg" role="group" aria-label="View"><button type="button" data-act="mode" data-m="edit" aria-pressed="${mode === 'edit'}" data-testid="edit-view">Edit</button><button type="button" data-act="mode" data-m="test" aria-pressed="${mode === 'test'}" data-testid="test-view">Test</button></div>
        ${small() ? '' : html`<button type="button" class="ib gold" data-act="tab" data-t="publish" data-testid="open-publish" ${named('Publish: make this draft live, schedule it, or use a template')}>${icon('publish')}</button>`}</div>`;
      const previewBox = html`<div class="ed-prev" data-testid="preview">${prev && mode === 'edit' && !small() ? html`<div class="sub ed-hint" data-testid="canvas-hint">Click a tile to select it, then drag it or use its handles. Click a picture to frame it there; drop a file on it to replace it.</div>` : ''}${prev ? html`<div id="prev-host" data-key="prev-host" data-morph-skip></div>` : html`<div class="note">${key === 'room' || key === 'setup' ? 'Create or join a game to preview this page.' : key === 'sheet' ? 'Create a character to preview this page.' : 'This page has no preview.'}</div>`}${prev && mode === 'edit' && !small() ? html`<div class="ed-keys sub" data-testid="canvas-keys"><kbd>Alt</kbd> places freely · <kbd>arrows</kbd> nudge one column · <kbd>Shift</kbd>+<kbd>arrows</kbd> resize · <kbd>Esc</kbd> deselects</div>` : ''}</div>`;
      // The one thing outside the editor's frame: which screen size the canvas shows.
      const viewports = html`<div class="ed-viewports" data-testid="viewports"><div class="seg" role="group" aria-label="Preview size">${DEV.map(([k, l, w]) => html`<button type="button" data-act="dev" data-d="${k}" aria-pressed="${String(device === k)}" aria-label="${l} preview, ${w} pixels wide" data-testid="vp-${k}">${l}</button>`)}</div></div>`;
      if (small()) return html`<div class="ed-shell" data-testid="editor-shell">${viewports}<div class="ed" data-testid="editor">${head}<div class="note">Editing is available on a larger screen. You can still look at the draft and publish or discard it here.</div>${previewBox}${publishPanel()}</div></div>`;
      // v0.5.12: no side column. Each panel is a window over the page, opened and closed from this row; it can be dragged by its title.
      const TABS = [['add', 'Add tile'], ['tiles', 'Tiles'], ['arrange', 'Arrange'], ['sections', 'Sections'], ['blocks', 'Blocks'], ['media', 'Media'], ['pages', 'Pages'], ['links', 'Links'], ['publish', 'Publish']];
      const wins = html`<div class="row ed-wins" data-testid="ed-wins"><span class="lbl">Windows</span><div class="seg segwrap" role="group" aria-label="Editor windows">${TABS.map(([k, l]) => html`<button type="button" data-act="win" data-t="${k}" aria-pressed="${String(tab === k)}" data-testid="etab-${k}">${l}</button>`)}</div></div>`;
      const open = TABS.find(([k]) => k === tab);
      const win = open ? html`<section class="ed-win" data-key="ed-win" aria-label="${open[1]}" data-testid="ed-window" style="${winAt ? `left:${winAt.x}px;top:${winAt.y}px;right:auto` : ''}"><div class="row ed-win-bar" data-testid="ed-win-bar"><b class="grow">${open[1]}</b><button type="button" class="ib sm" data-act="winclose" data-testid="ed-win-close" ${named('Close this window')}>${icon('close')}</button></div><div class="ed-body">${panel()}</div></section>` : '';
      return html`<div class="ed-shell fgshell" data-testid="editor-shell">${viewports}<div class="ed fg" data-testid="editor">${head}${wins}<div class="ed-grid ${showLayers ? 'has-layers' : ''}">${showLayers ? layersPanel() : ''}${previewBox}</div>${win}</div></div>`;
    },
    after(root) {
      mountFrame(root);
      const bar = root.querySelector('.ed-win-bar');
      if (bar) bar.onpointerdown = (e) => {
        if (e.button > 0 || e.target.closest('button')) return; const w = bar.parentElement, host = w.offsetParent || document.body, x0 = e.clientX - w.offsetLeft, y0 = e.clientY - w.offsetTop;
        e.preventDefault(); try { bar.setPointerCapture(e.pointerId); } catch { /* gone */ }
        const at = (ev) => ({ x: Math.max(0, Math.min(host.clientWidth - 80, ev.clientX - x0)), y: Math.max(0, Math.min(host.clientHeight - 40, ev.clientY - y0)) });
        bar.onpointermove = (ev) => { winAt = at(ev); w.style.left = winAt.x + 'px'; w.style.top = winAt.y + 'px'; w.style.right = 'auto'; };
        bar.onpointerup = bar.onpointercancel = () => { bar.onpointermove = null; };
      };
      if (!onKey) { onKey = (e) => { const t = e.target; if (t && t.matches && t.matches('input,textarea,select,[contenteditable]')) return; if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redo(); } }; document.addEventListener('keydown', onKey); onResize = debounce(() => mountFrame(document.querySelector('.ed') || document), 150); window.addEventListener('resize', onResize); window.addEventListener('message', onMsg); }
    },
    unmount() { if (onKey) document.removeEventListener('keydown', onKey); if (onResize) window.removeEventListener('resize', onResize); window.removeEventListener('message', onMsg); onKey = null; if (dirty) { A.now(); } },
    events,
  };
}
