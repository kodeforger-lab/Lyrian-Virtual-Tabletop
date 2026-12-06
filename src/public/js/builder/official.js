// Official wording for the builder cards, copied word for word from the Lyrian data pack and served by /api/official/*.
// It loads after the page opens, so the builder never waits on it. Until a piece arrives (or if it cannot load) the cards keep the
// old note that the wording syncs from the Angel Sword site. Nothing here rewrites the text; the views only lay it out.
import { api } from '../api.js';

const key = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

export const emptyOfficial = () => ({ ready: false, loading: false, bt: new Map(), btBase: new Map(), items: new Map(), races: new Map(), anc: new Map(), art: {}, classes: new Map(), asking: new Set() });

export async function loadOfficial(S, done) {
  const O = S.O; if (!O || O.ready || O.loading) return;
  O.loading = true;
  const [b, i, r, a] = await Promise.allSettled([api.get('/api/official/breakthroughs'), api.get('/api/official/items'), api.get('/api/official/races'), api.get('/api/official/art')]);
  if (b.status === 'fulfilled') for (const x of b.value.breakthroughs || []) { O.bt.set(key(x.name), x); if (!O.btBase.has(key(x.base))) O.btBase.set(key(x.base), x); }
  if (i.status === 'fulfilled') for (const x of i.value.items || []) O.items.set(key(x.name), x);
  if (r.status === 'fulfilled') { for (const x of r.value.races || []) O.races.set(key(x.name), x); for (const x of r.value.ancestries || []) O.anc.set(key(x.name), x); }
  if (a.status === 'fulfilled' && a.value && a.value.art) O.art = a.value.art;
  O.loading = false; O.ready = true;
  if (done) done();
}

// A class is fetched when its window opens: a class record carries its abilities, which are too much to load for all 188 at once.
export function ensureClass(S, name, done) {
  const O = S.O; const k = key(name); if (!O || O.classes.has(k) || O.asking.has(k)) return;
  O.asking.add(k);
  api.get('/api/official/class/' + encodeURIComponent(name)).then((res) => O.classes.set(k, res.class)).catch(() => O.classes.set(k, null)).finally(() => { O.asking.delete(k); if (done) done(); });
}

export const btFor = (S, name) => (S.O && (S.O.bt.get(key(name)) || S.O.btBase.get(key(name)))) || null;
export const itemFor = (S, name) => (S.O && S.O.items.get(key(name))) || null;
export const raceFor = (S, name) => (S.O && S.O.races.get(key(name))) || null;
export const ancFor = (S, name) => (S.O && S.O.anc.get(key(name))) || null;
// Official art saved on this computer (scripts/fetch-official-art.mjs). {sm, lg, align} or null when it is not there.
export const artFor = (S, kind, name) => (S.O && S.O.art[kind] && S.O.art[kind][key(name)]) || null;
export const classFor = (S, name) => (S.O && S.O.classes.get(key(name))) || null;
