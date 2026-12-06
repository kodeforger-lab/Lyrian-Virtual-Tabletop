// router.js: hash routing. Canonical form is #/page/param?x=1. Legacy "#games" links from staff-authored tiles still work.
export const ROUTES = [
  ['home', '/home'], ['games', '/games'], ['room', '/room/:id'], ['levelup', '/levelup/:id'], ['setup', '/setup/:id'], ['characters', '/characters'],
  ['sheet', '/sheet/:id'], ['create', '/create'], ['rulebook', '/rulebook/:section?'], ['compendium', '/compendium'],
  ['homebrew', '/homebrew'], ['friends', '/friends'], ['account', '/account'], ['staff', '/staff/:tab?'],
  ['help', '/help'], ['faq', '/faq'], ['custom', '/p/:slug'], ['worldmap', '/worldmap/:region?'], ['search', '/search'], ['signin', '/signin'], ['invite', '/invite/:code'],
].map(([name, pat]) => ({ name, parts: pat.split('/').filter(Boolean) }));

// Embedded previews (staff editor) run in a srcdoc iframe, which has no URL of its own: the route comes from the frame element.
const startHash = () => { try { const fe = window.frameElement; if (fe && fe.dataset.route && document.documentElement.dataset.embed === '1') return '#' + fe.dataset.route; } catch { /* cross-origin never happens */ } return location.hash; };
export function parse(hash = startHash()) {
  let h = hash.replace(/^#/, '');
  let q = '';
  const qi = h.indexOf('?');
  if (qi >= 0) { q = h.slice(qi + 1); h = h.slice(0, qi); }
  const segs = h.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  const query = Object.fromEntries(new URLSearchParams(q));
  if (!segs.length) return { name: 'home', params: {}, query, path: '/home' };
  for (const r of ROUTES) {
    if (r.parts[0] !== segs[0]) continue;
    const params = {};
    let ok = true;
    for (let i = 1; i < r.parts.length; i++) {
      const p = r.parts[i];
      const optional = p.endsWith('?');
      const key = p.replace(/^:/, '').replace(/\?$/, '');
      if (segs[i] === undefined) { if (!optional) ok = false; } else params[key] = segs[i];
    }
    if (segs.length > r.parts.length) ok = false;
    if (ok) return { name: r.name, params, query, path: '/' + segs.join('/') };
  }
  return { name: 'notfound', params: {}, query, path: '/' + segs.join('/') };
}
export const href = (path) => '#' + (path.startsWith('/') ? path : '/' + path);
export function navigate(path, { replace = false } = {}) {
  const target = href(path);
  if (location.hash === target) { window.dispatchEvent(new HashChangeEvent('hashchange')); return; }
  if (replace) history.replaceState(null, '', target); // hashchange does not fire on replaceState
  else location.hash = target;
  if (replace) window.dispatchEvent(new HashChangeEvent('hashchange'));
}
export function onRoute(fn) {
  const run = () => fn(parse());
  window.addEventListener('hashchange', run);
  return run;
}
