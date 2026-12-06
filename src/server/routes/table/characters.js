// table/characters.js: characters at the table: resources, stats, armor, equipping, mods, the GM's shop items, and the new-turn reset.
// Every route keeps its address, checks and answers exactly as before the split (v0.3.7). Helpers come from table/shared.js.
import { SOURCES, sourceOf, HB_TAG, SOURCE_LABEL } from '../../../public/js/rules/homebrew.js';
import { itemLight, VISION_ITEMS } from '../../../public/js/rules/lighting.js';
import { v } from '../../lib/validate.js';
import { E } from '../../lib/http.js';
import { armorBlock, countsAs, equippable, slotOf } from '../../armor.js';
import { attachable, officialItem, itemMods, burdenOf } from '../../mods.js';

export function mount(app, S) {
  const {
    r, db, pre, P, T, charAt, saveChar, announce, addItem,
  } = S;

  // ---------- resources and stats ----------
  const resKeys = ['hp', 'mana', 'rp', 'ap', 'shield'];
  const resObj = v.obj({ cur: v.int({ min: 0, max: 9999 }), max: v.int({ min: 0, max: 9999 }) }, { partial: true });
  // The GM sets which mods are active on an item a character carries. Players ask the GM for changes; they cannot toggle mods themselves.
  const modsFor = (name, list) => {
    const have = attachable(name), out = [];
    for (const n of list) {
      if (!have.some((x) => x.name === n)) throw E.badRequest(`${n} is not a mod for ${name}.`, [{ field: 'mods', message: `${n} does not fit ${name}` }]);
      if (!out.includes(n)) out.push(n);
    }
    return out;
  };
  const modsText = (list) => (list.length ? ` (mods: ${list.join(', ')})` : '');
  r.patch('/api/games/:id/table/characters/:cid/resources', { auth: 'user', pre: P.write, schema: v.obj(Object.fromEntries(resKeys.map((k) => [k, resObj])), { partial: true }) }, (ctx) => db.tx(() => {
    const { g, m } = T(ctx); const { row, data, ownerId } = charAt(g, m, ctx.params.cid);
    const res = { ...data.resources };
    for (const [k, val] of Object.entries(ctx.body)) {
      const max = val.max ?? res[k].max; const cur = Math.min(val.cur ?? res[k].cur, max);
      res[k] = { cur, max };
      announce(g, row, `${row.name}: ${k.toUpperCase()} ${cur}/${max}`);
    }
    saveChar(g, row, { ...data, resources: res }, ownerId, { resources: res, public: { hp: res.hp } });
    return { resources: res };
  }));
  r.post('/api/games/:id/table/characters/:cid/resources/adjust', { auth: 'user', pre: P.write, schema: v.obj({ key: v.oneOf(resKeys), delta: v.int({ min: -9999, max: 9999 }), why: v.opt(v.str({ max: 60 })) }) }, (ctx) => db.tx(() => {
    const { g, m } = T(ctx); const { row, data, ownerId } = charAt(g, m, ctx.params.cid);
    const res = { ...data.resources }; const k = ctx.body.key;
    const cur = Math.max(0, Math.min(res[k].max, res[k].cur + ctx.body.delta));
    res[k] = { ...res[k], cur };
    announce(g, row, `${row.name}: ${k.toUpperCase()} ${ctx.body.delta >= 0 ? '+' : ''}${ctx.body.delta} (${cur}/${res[k].max})${ctx.body.why ? ` ${ctx.body.why}` : ''}`);
    saveChar(g, row, { ...data, resources: res }, ownerId, { resources: res, public: { hp: res.hp } });
    return { resources: res };
  }));
  r.patch('/api/games/:id/table/characters/:cid/stats', { auth: 'user', pre: P.write, schema: v.obj({ group: v.oneOf(['main', 'sub', 'derived']), key: v.str({ min: 1, max: 20 }), value: v.int({ min: 0, max: 999 }) }) }, (ctx) => db.tx(() => {
    const { g, m } = T(ctx); const { row, data, ownerId } = charAt(g, m, ctx.params.cid);
    const grp = ctx.body.group;
    if (!Object.hasOwn(data[grp] || {}, ctx.body.key)) throw E.badRequest('No such stat.', [{ field: 'key', message: `not a ${grp} stat of this character` }]);
    if (grp !== 'derived' && ctx.body.value > 99) throw E.badRequest('Too high.', [{ field: 'value', message: 'must be at most 99' }]);
    const next = { ...data, [grp]: { ...data[grp], [ctx.body.key]: ctx.body.value } };
    announce(g, row, `${row.name}: ${ctx.body.key} is now ${ctx.body.value}`);
    saveChar(g, row, next, ownerId, { stats: { [grp]: next[grp] } });
    return { [grp]: next[grp] };
  }));
  // Extra Block value: a typed number added on top of the equipped items, for a bonus the official items do not cover. Default 0.
  r.patch('/api/games/:id/table/characters/:cid/armor', { auth: 'user', pre: P.write, schema: v.obj({ value: v.int({ min: 0, max: 99 }) }) }, (ctx) => db.tx(() => {
    const { g, m } = T(ctx); const { row, data, ownerId } = charAt(g, m, ctx.params.cid);
    announce(g, row, `${row.name}: Extra Block value is now ${ctx.body.value}`);
    saveChar(g, row, { ...data, armor: ctx.body.value }, ownerId, { armor: ctx.body.value });
    return { armor: ctx.body.value };
  }));
  // Equipped and "counts as" for one item. Mods are not touched here: only the GM sets them (the routes below).
  // One armor and one shield can be equipped at a time: equipping a second one puts the first away. Any other equipment (weapons, artifice, ...) can be equipped as it is.
  r.patch('/api/games/:id/table/characters/:cid/equip', { auth: 'user', pre: P.write, schema: v.obj({ index: v.int({ min: 0, max: 59 }), equip: v.opt(v.bool()), as: v.opt(v.str({ max: 60 })) }) }, (ctx) => db.tx(() => {
    const { g, m } = T(ctx); const { row, data, ownerId } = charAt(g, m, ctx.params.cid);
    const inv = (data.inv || []).map((i) => ({ ...i })), it = inv[ctx.body.index];
    if (!it) throw E.notFound('No such item.');
    const b = ctx.body;
    if (b.as !== undefined) {
      if (itemMods(it).length) throw E.forbidden('The GM set mods on this item, so what it counts as cannot change. Ask the GM.', 'forbidden');
      if (b.as && !equippable(b.as)) throw E.badRequest('That is not equipment in the official items.', [{ field: 'as', message: 'unknown equipment' }]);
      if (b.as) it.as = officialItem(b.as).name; else delete it.as;
      delete it.equip;
    }
    const entry = countsAs(it);
    if (b.equip !== undefined) {
      // v0.5.3: anything that casts light or gives sight in the dark can be equipped (a Torch has no mods, so the armor rule alone would refuse it).
      const lit = itemLight(it) > 0 || itemLight({ name: entry }) > 0 || !!VISION_ITEMS[entry];
      if (b.equip && !equippable(entry) && !lit) throw E.badRequest('Only equipment from the official items can be equipped. Choose what it counts as first.', [{ field: 'equip', message: 'not equipment' }]);
      it.equip = !!b.equip; if (!b.equip) delete it.equip;
      const slot = slotOf(entry);
      if (b.equip && slot) inv.forEach((x, n) => { if (n !== ctx.body.index && x.equip && slotOf(countsAs(x)) === slot) delete x.equip; });
    }
    const next = { ...data, inv };
    announce(g, row, `${row.name}: ${it.name}${it.equip ? ' equipped' : b.equip === false ? ' put away' : ' updated'}`);
    saveChar(g, row, next, ownerId, { inv: true });
    return { inv, block: armorBlock(next) };
  }));
  r.patch('/api/games/:id/table/characters/:cid/mods', { auth: 'user', pre: P.gm, schema: v.obj({ index: v.int({ min: 0, max: 59 }), mods: v.arr(v.str({ min: 1, max: 60 }), { max: 20 }) }) }, (ctx) => db.tx(() => {
    const { g, m } = T(ctx); const { row, data, ownerId } = charAt(g, m, ctx.params.cid, { ownerOrGm: false });
    const inv = (data.inv || []).map((i) => ({ ...i })), it = inv[ctx.body.index];
    if (!it) throw E.notFound('No such item.');
    const name = countsAs(it);
    if (!name) throw E.badRequest('This item is not equipment from the official items, so it has no mods. Set what it counts as first.', [{ field: 'index', message: 'not official equipment' }]);
    const list = modsFor(name, ctx.body.mods);
    delete it.mod; if (list.length) it.mods = list; else delete it.mods;
    const next = { ...data, inv };
    announce(g, row, `${row.name}: ${it.name}${modsText(list) || ' has no mods'}`);
    saveChar(g, row, next, ownerId, { inv: true });
    return { inv, block: armorBlock(next) };
  }));
  // The GM's shop: send an official item, with the mods the GM chose, into a character's items. Nothing is charged: the GM decides what is handed over.
  r.post('/api/games/:id/table/characters/:cid/items', { auth: 'user', pre: P.gm, schema: v.obj({ item: v.str({ min: 1, max: 60 }), mods: v.opt(v.arr(v.str({ min: 1, max: 60 }), { max: 20 })), qty: v.opt(v.int({ min: 1, max: 20 })) }) }, (ctx) => db.tx(() => {
    const { g, m } = T(ctx); const { row, data, ownerId } = charAt(g, m, ctx.params.cid, { ownerOrGm: false });
    const off = officialItem(ctx.body.item);
    if (!off) throw E.notFound('There is no official item with that name.');
    const list = modsFor(off.name, ctx.body.mods || []), qty = ctx.body.qty || 1;
    if ((data.inv || []).length >= 60) throw E.conflict('That character cannot carry any more kinds of items.', 'inventory_full');
    let next = data;
    for (let n = 0; n < qty; n++) next = addItem(next, { name: off.name, burden: burdenOf(off), ...(list.length ? { mods: list } : {}) });
    announce(g, row, `${ctx.user.displayName} sends ${qty > 1 ? qty + ' x ' : ''}${off.name}${modsText(list)} to ${row.name}.`);
    saveChar(g, row, next, ownerId, { inv: true });
    return { inv: next.inv, block: armorBlock(next) };
  }));
  r.post('/api/games/:id/table/new-turn', { auth: 'user', pre: P.write, schema: v.obj({ characterId: v.str({ min: 1, max: 60 }) }) }, (ctx) => db.tx(() => {
    const { g, m } = T(ctx); const { row, data, ownerId } = charAt(g, m, ctx.body.characterId);
    const res = { ...data.resources, ap: { ...data.resources.ap, cur: data.resources.ap.max } };
    announce(g, row, `${row.name} starts a new turn: AP ${res.ap.cur}/${res.ap.max}`);
    saveChar(g, row, { ...data, resources: res }, ownerId, { resources: res });
    return { resources: res };
  }));
  // v0.3.6: the GM sends a staff-approved (compendium) or a homebrew piece of equipment. The two come from separate lists and the
  // item keeps which one it was, so it is badged wherever it shows. The GM can only send homebrew they themselves may see.
  r.post('/api/games/:id/table/characters/:cid/items/addition', { auth: 'user', pre: P.gm, schema: v.obj({ source: v.oneOf(SOURCES), id: v.str({ min: 1, max: 60 }) }) }, (ctx) => db.tx(() => {
    const { g, m } = T(ctx); const { row, data, ownerId } = charAt(g, m, ctx.params.cid, { ownerOrGm: false });
    const src = sourceOf(ctx.body.source); const pool = app.getAvailableContent(ctx.user.id); const e = pool[src].find((x) => x.id === ctx.body.id);
    if (!e || e.kind !== 'Equipment') throw E.notFound(src === HB_TAG ? 'There is no homebrew equipment with that id that you can use.' : 'There is no staff-approved equipment with that id.');
    if ((data.inv || []).length >= 60) throw E.conflict('That character cannot carry any more kinds of items.', 'inventory_full');
    const next = { ...data, inv: [...(data.inv || []), { name: e.name, qty: 1, burden: Math.max(0, Math.min(99, Math.round(Number(e.burden) || 0))), source: src === HB_TAG ? HB_TAG : 'official', ref: e.id, ...(Number(e.light) > 0 ? { light: Math.min(600, Math.round(Number(e.light))) } : {}) }] };   // light (v0.5.3): its illumination value travels with the item
    announce(g, row, `${ctx.user.displayName} sends ${e.name} (${SOURCE_LABEL[src]}) to ${row.name}.`);
    saveChar(g, row, next, ownerId, { inv: true });
    return { inv: next.inv };
  }));
}
