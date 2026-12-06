// table/loot.js: loot: sharing, generating, taking, putting back, and giving an item to another character.
// Every route keeps its address, checks and answers exactly as before the split (v0.3.7). Helpers come from table/shared.js.
import { tableRules } from '../games.js';
import { v } from '../../lib/validate.js';
import { E } from '../../lib/http.js';
import { parseJson, jstr } from '../../lib/util.js';
import { itemMods } from '../../mods.js';
import { SAMPLE_LOOT } from './shared.js';

export function mount(_app, S) {
  const {
    r, db, pre, P, T, msgOut, getMsg, addMessage, broadcastMessage, charAt, saveChar, announce, addItem,
  } = S;

  // ---------- loot ----------
  const lootSchema = v.obj({ items: v.arr(v.obj({ name: v.str({ min: 1, max: 50 }), burden: v.int({ min: 0, max: 99 }) }), { min: 1, max: 20 }) });
  const postLoot = (g, ctx, items, sample) => addMessage(g, { kind: 'loot', from: ctx.user, text: `${ctx.user.displayName} shares loot.`, data: { loot: { items: items.map((i) => ({ name: i.name, burden: i.burden, takenBy: null })), sample: !!sample } } });
  const lootMsg = (g, mid) => { const row = db.get("SELECT * FROM chat_messages WHERE id = ? AND game_id = ? AND kind = 'loot'", mid, g.id); if (!row) throw E.notFound('No such loot.'); return row; };
  const modsKey = (i) => itemMods(i).slice().sort().join('|');
  const removeItem = (data, name, burden, key) => {
    const inv = [...(data.inv || [])]; const i = inv.findIndex((x) => x.name === name && x.burden === burden && (key === undefined || modsKey(x) === key));
    if (i < 0) return { data, ok: false };
    if (inv[i].qty > 1) inv[i] = { ...inv[i], qty: inv[i].qty - 1 }; else inv.splice(i, 1);
    return { data: { ...data, inv }, ok: true };
  };
  r.post('/api/games/:id/table/loot', { auth: 'user', pre: P.gm, schema: lootSchema }, (ctx) => ({ message: msgOut(postLoot(T(ctx).g, ctx, ctx.body.items, false)) }));
  r.post('/api/games/:id/table/loot/generate', { auth: 'user', pre: P.gm }, (ctx) => {
    const picks = [...SAMPLE_LOOT].sort(() => 0.5 - Math.random()).slice(0, 3).map((name) => ({ name, burden: 1 }));
    return { message: msgOut(postLoot(T(ctx).g, ctx, picks, true)) };
  });
  // First request wins: single-threaded handler + one synchronous transaction, so exactly one taker succeeds.
  r.post('/api/games/:id/table/loot/:mid/take/:idx', { auth: 'user', pre: P.write }, (ctx) => db.tx(() => {
    const { g, m, role } = T(ctx);
    if (role !== 'player') throw E.forbidden('Players take loot.', 'forbidden');
    if (!m.character_id) throw E.conflict('Choose a character first.', 'no_character');
    const row = lootMsg(g, ctx.params.mid); const d = parseJson(row.data, {}); const idx = Number(ctx.params.idx);
    if (!Number.isInteger(idx) || !d.loot.items[idx]) throw E.notFound('No such item.');
    if (d.loot.items[idx].takenBy) throw E.conflict('Someone already took that.', 'already_taken');
    const c = db.get('SELECT * FROM characters WHERE id = ?', m.character_id); const cd = parseJson(c.data, {});
    d.loot.items[idx].takenBy = { userId: ctx.user.id, characterId: c.id, name: c.name };
    db.run('UPDATE chat_messages SET data = ? WHERE id = ?', jstr(d), row.id);
    saveChar(g, c, addItem(cd, d.loot.items[idx]), ctx.user.id, { inv: true });
    broadcastMessage(g, getMsg(row.id));
    return { message: msgOut(getMsg(row.id)) };
  }));
  r.post('/api/games/:id/table/loot/:mid/untake/:idx', { auth: 'user', pre: P.gm }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const row = lootMsg(g, ctx.params.mid); const d = parseJson(row.data, {}); const idx = Number(ctx.params.idx);
    const it = d.loot.items[idx];
    if (!it) throw E.notFound('No such item.');
    if (!it.takenBy) throw E.conflict('Nobody has taken that.', 'conflict');
    const c = db.get('SELECT * FROM characters WHERE id = ?', it.takenBy.characterId);
    if (c) { const rem = removeItem(parseJson(c.data, {}), it.name, it.burden, ''); saveChar(g, c, rem.data, it.takenBy.userId, { inv: true }); }
    it.takenBy = null;
    db.run('UPDATE chat_messages SET data = ? WHERE id = ?', jstr(d), row.id);
    broadcastMessage(g, getMsg(row.id));
    return { message: msgOut(getMsg(row.id)) };
  }));
  r.post('/api/games/:id/table/characters/:cid/give', { auth: 'user', pre: P.write, schema: v.obj({ itemIndex: v.int({ min: 0, max: 59 }), toCharacterId: v.str({ min: 1, max: 60 }) }) }, (ctx) => db.tx(() => {
    const { g, m } = T(ctx); const from = charAt(g, m, ctx.params.cid);
    if (from.ownerId !== ctx.user.id) throw E.forbidden('Only the owner can give items away.', 'forbidden');
    if (m.role !== 'gm' && !tableRules(g).trade) throw E.forbidden('The GM has turned off trading items between players.', 'trade_off');
    const to = charAt(g, m, ctx.body.toCharacterId, { ownerOrGm: false });
    if (to.row.id === from.row.id) throw E.badRequest('Choose another character.', [{ field: 'toCharacterId', message: 'must be a different character' }]);
    const item = (from.data.inv || [])[ctx.body.itemIndex];
    if (!item) throw E.notFound('No such item.');
    const rem = removeItem(from.data, item.name, item.burden, modsKey(item));
    saveChar(g, from.row, rem.data, from.ownerId, { inv: true });
    saveChar(g, to.row, addItem(to.data, item), to.ownerId, { inv: true });
    announce(g, from.row, `${from.row.name} gives ${item.name} to ${to.row.name}.`);
    return { ok: true };
  }));
}
