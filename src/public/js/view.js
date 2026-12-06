// view.js: page lifecycle. Loads a page module, fetches its data and the staff-managed tiles/layout/blocks for the page,
// paints with morph so focus and typed text survive, and wires the page's event handlers by delegation.
import { dress } from './tiletext.js';
import { $, bind, morph, html, toast, focusMain, announce } from './ui.js';
import { api, ApiError } from './api.js';
import { state, signedIn, isStaff, user } from './state.js';
import { OPEN_PAGES, device } from './config.js';
import { navigate } from './router.js';
import { arrange, bands, pageBg, pageScroll, setPagePips } from './layout.js';
import { tileCells, loadTileData, tileEvents } from './tiles.js';
import { setTilePage } from './tiles2.js';
import { blocksHtml, loading, errorCard, signInGate, staffGate } from './components.js';
import { footerHtml } from './footer.js';

const LOADERS = {
  home: () => import('./pages/home.js'), games: () => import('./pages/games.js'), rulebook: () => import('./pages/rulebook.js'),
  compendium: () => import('./pages/compendium.js'), help: () => import('./pages/help.js'), account: () => import('./pages/account.js'),
  signin: () => import('./pages/signin.js'), search: () => import('./pages/search.js'), notfound: () => import('./pages/notfound.js'),
  invite: () => import('./pages/invite.js'),
  characters: () => import('./pages/characters.js'), sheet: () => import('./pages/sheet.js'), create: () => import('./pages/create.js'),
  room: () => import('./pages/room.js'), levelup: () => import('./pages/levelup.js'), setup: () => import('./pages/setup.js'), homebrew: () => import('./pages/homebrew.js'), faq: () => import('./pages/faq.js'), worldmap: () => import('./pages/worldmap.js'),
  friends: () => import('./pages/friends.js'), staff: () => import('./pages/staff.js'),
  custom: () => import('./pages/custom.js'), // v0.3.11: pages staff create in the web editor (#/p/<slug>)
};
const PAGE_NAMES = { characters: 'Characters', sheet: 'The character sheet', create: 'Character creation', room: 'The game room', setup: 'Table setup', homebrew: 'The homebrew creator', friends: 'Friends', account: 'Your account', staff: 'The staff area' };
let cur = null;
let nav = 0;

export const current = () => cur;
export function repaint() { if (cur) cur.paint(); }

// A failed dynamic import is cached by the browser for that exact URL, so a retry must use a different URL (BUG-022).
async function loadModule(name) {
  try { return await LOADERS[name](); }
  catch (e) { if (navigator.onLine === false) throw e; return await import('./pages/' + name + '.js?r=' + Date.now()); }
}
export async function show(route) {
  const my = ++nav;
  if (cur) { cur.destroy(); cur = null; }
  const root = $('#view');
  const name = LOADERS[route.name] ? route.name : 'notfound';
  state.set({ route });
  root.setAttribute('aria-busy', 'true');
  if (!OPEN_PAGES.includes(name) && !signedIn()) {
    morph(root, html`${signInGate(PAGE_NAMES[name] || 'This page')}${footerHtml()}`);
    document.title = 'Sign in to see this - LyrianVTT';
    root.removeAttribute('aria-busy');
    window.scrollTo(0, 0); focusMain();
    return;
  }
  if (name === 'staff' && !isStaff()) { morph(root, html`${staffGate(user().displayName)}${footerHtml()}`); document.title = 'Staff only - LyrianVTT'; root.removeAttribute('aria-busy'); window.scrollTo(0, 0); focusMain(); return; }
  morph(root, loading());
  let mod;
  try { mod = await loadModule(name); } catch (e) { console.error(e); if (my !== nav) return; morph(root, errorCard(new ApiError({ message: navigator.onLine === false ? 'You appear to be offline. Check your connection, then try again.' : 'This page could not be loaded.' }), 'loadretry')); root.removeAttribute('aria-busy'); return; }
  if (my !== nav) return;

  const view = { root, route, inst: null, pg: null, tileData: {}, off: null, dead: false };
  const ctx = {
    route, state, api, toast, navigate,
    update: () => view.paint(),
    reload: () => view.reload(),
    reloadTiles: async () => { await view.loadTiles(); view.paint(); },
    announce,
  };
  view.inst = mod.default(ctx);
  view.ctx = ctx;
  const layoutPage = view.inst.layoutPage === undefined ? name : view.inst.layoutPage;

  view.loadTiles = async () => {
    if (!layoutPage) return;
    try { const r = await api.page(layoutPage, !!route.query.preview); view.pg = r.doc; view.draftFooter = r.footer; if (route.query.preview) { const m = {}; (r.slots || []).forEach((x) => { m[x.id] = x; }); state.set({ previewSlots: m }); if (r.nav) state.set({ previewNav: r.nav }); } } catch (e) { if (e.offline) throw e; view.pg = { tiles: [], layout: {}, blocks: [] }; }
    setTilePage(layoutPage, !!route.query.preview);
    view.tileData = await loadTileData(view.pg.tiles || [], { ...(view.inst.scope ? view.inst.scope() : {}), pageKey: layoutPage, preview: !!route.query.preview });
  };
  view.paint = () => {
    if (view.dead || my !== nav) return;
    let content, tiled = false, dressList = null, scrollIcon = '', pipSecs = [];
    try {
      if (view.error) content = errorCard(view.error);
      else if (view.inst.tiles) {
        const dev = device();
        const cells = view.inst.tiles().filter(Boolean);
        const pg = view.pg || { tiles: [], layout: {}, blocks: [] };
        // v0.5.2: everything on the page is a tile staff can place or remove. Each block is its own tile (it used to be one tile for
        // all of them), and the site footer is the page's last tile unless staff move it. A layout saved before this still works:
        // where it names the old all-blocks tile, the blocks go there in their order.
        const blockCells = (pg.blocks || []).map((b, i) => ({ id: 'b-' + (b.id || i), span: 12, label: `Block: ${b.head || b.alt || { text: 'text', image: 'picture', tiles: 'card group' }[b.t] || b.t}`, html: blocksHtml([b]) }));
        cells.splice(Math.min(1, cells.length), 0, ...blockCells);
        cells.push(...tileCells(pg.tiles || [], view.tileData, { ...(view.inst.scope ? view.inst.scope() : {}), sections: pg.sections || [] }));
        cells.push({ id: layoutPage + ':footer', span: 12, label: 'Footer', html: footerHtml(route.query.preview ? view.draftFooter : undefined) });
        const secs = pg.sections || [], gone = new Set(pg.removed || []);
        const layouts = pg.layout || {}, old = layoutPage + ':blocks';
        const L = layouts[dev] && (layouts[dev].order || []).includes(old) ? { ...layouts[dev], order: layouts[dev].order.flatMap((x) => (x === old ? blockCells.map((c) => c.id) : [x])) } : layouts[dev];
        if (route.query.edit) root.dataset.removed = JSON.stringify(cells.filter((c) => gone.has(c.id)).map((c) => ({ id: c.id, label: c.label || '' })));
        content = bands(arrange(cells.filter((c) => !gone.has(c.id)), L, dev, secs, { edit: !!route.query.edit }), secs, 'page-' + name);
        tiled = true; dressList = pg.tiles || [];
        root.style.cssText = pageBg(secs); scrollIcon = pageScroll(secs); pipSecs = secs;
      } else content = view.inst.render();
    } catch (e) { console.error(e); content = errorCard(new ApiError({ message: 'This page hit an error while drawing.' })); }
    morph(root, html`${route.query.preview ? html`<div class="prevribbon" role="status">Draft, not live. Players cannot see this yet.</div>` : ''}${content}${tiled ? '' : footerHtml(route.query.preview ? view.draftFooter : undefined)}`);
    root.removeAttribute('aria-busy');
    setPagePips(scrollIcon, root, pipSecs);   // v0.5.15: scroll pips at the right edge, where staff chose a mark for this page
    if (dressList) { try { dress(root, dressList); } catch (e) { console.error(e); } }   // v0.5.13: staff's text styles, and the marks the editor types into
    if (document.documentElement.dataset.embed === '1' && window.parent !== window) window.parent.postMessage({ type: 'lyrian-preview-painted' }, window.parent.location.origin);
    if (view.inst.after) view.inst.after(root);
  };
  view.reload = async () => {
    view.error = null;
    try { await Promise.all([view.inst.load ? view.inst.load() : null, view.loadTiles()]); } catch (e) { view.error = e; }
    view.paint();
  };
  view.destroy = () => { view.dead = true; root.style.cssText = ''; setPagePips(''); view.off && view.off(); view.inst.unmount && view.inst.unmount(); };

  const te = tileEvents(() => ctx.reloadTiles());
  const lazy = (k) => new Proxy({}, { get: (_, n) => { const e = view.inst.events || {}; const base = k === 'click' ? te.click : k === 'submit' ? te.submit : null; return (e[k] && e[k][n]) || (base && base[n]) || (k === 'click' && n === 'retry' ? () => view.reload() : undefined); } });
  view.off = bind(root, { click: lazy('click'), submit: lazy('submit'), input: lazy('input'), change: lazy('change'), keydown: lazy('keydown'), dragstart: lazy('dragstart'), dragover: (e) => view.inst.events && view.inst.events.dragover && view.inst.events.dragover(e), drop: (e) => view.inst.events && view.inst.events.drop && view.inst.events.drop(e), pointerdown: lazy('pointerdown') });
  cur = view;

  try { await Promise.all([view.inst.load ? view.inst.load() : null, view.loadTiles()]); } catch (e) { if (my !== nav) return; view.error = e; }
  if (my !== nav) return;
  const t = typeof view.inst.title === 'function' ? view.inst.title() : view.inst.title;
  document.title = (t ? t + ' - ' : '') + 'LyrianVTT';
  view.paint();
  if (view.inst.mount) view.inst.mount(root);
  if (!route.query.keepscroll && !(document.documentElement.dataset.embed === '1' && window.scrollY)) window.scrollTo(0, 0);
  const h = root.querySelector('h1');
  // Inside the web editor's canvas the page is redrawn after every edit: the focus stays where the editor put it (on the selected tile).
  const embedded = document.documentElement.dataset.embed === '1';
  if (embedded) { /* keep focus */ } else if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } else focusMain();
  if (!embedded) announce((t || 'Page') + ' loaded');
}
