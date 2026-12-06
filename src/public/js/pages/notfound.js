import { html } from '../ui.js';
export default function notfound(ctx) {
  return {
    title: 'Page not found', layoutPage: 'notfound',
    tiles: () => [{ id: 'notfound:message', span: 12, label: 'Page not found message', html: html`<div class="card" data-testid="not-found"><div class="eyebrow">Error 404</div><h1 data-testid="page-title" tabindex="-1">Page not found</h1><div class="sub">There is nothing at <code>${ctx.route.path}</code>. It may have moved, or the link may be mistyped.</div><div class="row"><a class="pill gold" href="#/home">Go to the home page</a><a class="pill" href="#/games">Find a table</a><a class="pill" href="#/search">Search the site</a></div></div>` }],
  };
}
