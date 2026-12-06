// Official wording copied word for word from the Lyrian data pack (see server/data/official.js). Read-only, plain text only.
import { E } from '../lib/http.js';
import { official, nameKey, artIndex } from '../data/official.js';
import { armorChoices } from '../armor.js';
import { equipmentCatalogue } from '../mods.js';

export function register(app) {
  const r = app.router;
  const O = () => official();
  const have = () => { if (!O().version) throw E.notAvailable('The official wording copy is not installed.'); return O(); };
  const wrap = (o, extra) => ({ version: o.version, wording: o.status.mode, ...extra });

  r.get('/api/official/status', { auth: 'guest' }, () => O().status);
  r.get('/api/official/breakthroughs', { auth: 'guest', revalidate: true }, () => { const o = have(); return wrap(o, { breakthroughs: o.breakthroughs }); });
  r.get('/api/official/armor', { auth: 'guest', revalidate: true }, () => { const o = have(); return wrap(o, { armor: armorChoices() }); });
  // Every official item except the crafting lists, with the mods the rulebook lists for it; the universal mod lists once, by kind (weapon, armor, artifice).
  r.get('/api/official/equipment', { auth: 'guest', revalidate: true }, () => { have(); return equipmentCatalogue(); });
  r.get('/api/official/items', { auth: 'guest', revalidate: true }, () => { const o = have(); return wrap(o, { items: o.items }); });
  r.get('/api/official/races', { auth: 'guest', revalidate: true }, () => { const o = have(); return wrap(o, { races: o.races, ancestries: o.ancestries }); });
  r.get('/api/official/keywords', { auth: 'guest', revalidate: true }, () => { const o = have(); return wrap(o, { keywords: o.keywords }); });
  // Official art saved on this computer by scripts/fetch-official-art.mjs. Always 200; `installed:false` until the script has been run.
  r.get('/api/official/art', { auth: 'guest' }, () => ({ ...artIndex(app.config.publicDir), credit: "Art belongs to Angel's Sword Studios and is reused with the site owner's permission." }));
  r.get('/api/official/class/:name', { auth: 'guest' }, (ctx) => {
    const o = have(); const c = o.classes.get(nameKey(ctx.params.name));
    if (!c) throw E.notFound('There is no official class with that name.');
    return wrap(o, { class: c });
  });
  r.get('/api/official/monster/:name', { auth: 'guest' }, (ctx) => {
    const o = have(); const m = o.monsters.get(nameKey(ctx.params.name));
    if (!m) throw E.notFound('There is no official monster with that name.');
    return wrap(o, { monster: m });
  });
}
