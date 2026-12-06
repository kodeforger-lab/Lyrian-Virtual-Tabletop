// pages/custom.js (v0.3.11): a page staff created in the web editor, at #/p/<slug>. Everything on it is tiles, blocks and section bands
// from the editor. A removed page sends visitors to the page staff chose when they removed it.
import { html } from '../ui.js';
import { api } from '../api.js';
import { state, signedIn, isStaff } from '../state.js';
import { navigate } from '../router.js';
import { pageTitle, signInGate } from '../components.js';

export default function custom(ctx) {
  const slug = String(ctx.route.params.slug || '').toLowerCase();
  const key = 'p-' + slug;
  let meta = null, problem = null, hasHero = false;
  // The site's page list (from /api/site) already says whether this page is published and who may open it, so visitors never ask for a
  // page they cannot see. Staff always ask: they may have just made the page.
  const known = ((state.get('site') || {}).customPages || []).find((p) => p.slug === slug && !p.removed);
  if (!isStaff()) { if (!known) problem = 'notfound'; else if (known.aud === 'in' && !signedIn()) { problem = 'signin'; meta = { title: known.title }; } }
  return {
    layoutPage: problem ? null : key,
    title: () => (meta ? meta.title : problem === 'signin' ? 'Sign in' : 'Page not found'),
    async load() {
      const gone = ((state.get('site') || {}).customPages || []).find((p) => p.slug === slug && p.removed);
      if (gone) { navigate('/' + gone.redirect, { replace: true }); return; }
      if (problem) return;
      try {
        const r = await api.page(key, !!ctx.route.query.preview);
        meta = { title: r.title, version: r.version }; hasHero = (r.doc.tiles || []).some((t) => t.type === 'hero');
        problem = null;
      } catch (e) {
        if (e.unauthorized) problem = 'signin';
        else if (e.notFound) problem = 'notfound';
        else throw e;
      }
    },
    tiles: () => {
      if (problem === 'signin') return [{ id: key + ':gate', req: true, span: 12, html: signInGate(meta ? meta.title : 'This page') }];
      if (problem === 'notfound') return [{ id: key + ':gone', req: true, span: 12, html: html`<div class="card"><h1>There is no page here</h1><p class="sub">It may have moved, or it is not published yet.</p><a class="pill" href="#/home">Go to Home</a></div>` }];
      // A page that starts with a Hero banner already has its heading.
      return hasHero || !meta ? [] : [{ id: key + ':title', req: true, span: 12, html: pageTitle('', meta.title) }];
    },
  };
}
