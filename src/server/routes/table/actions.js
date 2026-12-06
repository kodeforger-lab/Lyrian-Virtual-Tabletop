// table/actions.js (v0.5.0, homebrew package HB-04): the actions of a token that was placed from a compendium or homebrew entry.
// The token carries a copy of the entry made by the server at placement (table/tokens.js). These routes read only that copy.
import { v } from '../../lib/validate.js';
import { E } from '../../lib/http.js';
import { parseJson, jstr } from '../../lib/util.js';
import { resolveSheetAbility } from '../../../public/js/rules/homebrew-v2.js';

export function mount(app, S) {
  const { r, db, P, T, msgOut, addMessage, tokenPush, tokenOut } = S;
  const rollMessage = (...a) => S.rollMessage(...a); const chatLimit = (ctx) => S.chatLimit(ctx);

  // v0.5.0 (HB-04): the GM presses an action on a token placed from an entry. The cost comes off the token's own pool and the dice are
  // rolled here, from the copy the server made when the token was placed. Nothing about the roll is taken from the request.
  r.post('/api/games/:id/table/tokens/:tid/actions/use', { auth: 'user', pre: P.gm, schema: v.obj({ actionId: v.str({ min: 1, max: 60 }), picks: v.opt(v.map(v.bool(), { maxKeys: 6, keyMax: 10 })), hidden: v.opt(v.bool()), twoHanded: v.opt(v.bool()), allowShort: v.opt(v.bool()) }) }, (ctx) => db.tx(() => {
    const { g } = T(ctx); chatLimit(ctx);
    const t = db.get('SELECT * FROM table_tokens WHERE id = ? AND game_id = ?', ctx.params.tid, g.id); if (!t) throw E.notFound('No such token.');
    const entry = parseJson(t.entry, null); const raw = entry && (entry.actions || []).find((a) => a.id === ctx.body.actionId);
    if (!raw) throw E.notFound('That token has no such action.');
    const ab = resolveSheetAbility(raw, entry.main || {});
    let pay = ab.costs || [];
    if (ab.choice) { const picked = Object.entries(ctx.body.picks || {}).filter(([, on]) => on).map(([k]) => k); pay = pay.filter(([k]) => picked.includes(k)); if (pay.length !== 1) throw E.badRequest('Choose exactly one way to pay.', [{ field: 'picks', message: 'pick one resource' }]); }
    const pool = { ...(entry.pool || {}) };
    for (const [k, n] of pay) { const have = pool[k] ? pool[k].cur : 0; if (have < n && !ctx.body.allowShort) throw E.conflict(`Not enough ${k.toUpperCase()} (${have} of ${n}).`, 'insufficient'); }
    for (const [k, n] of pay) if (pool[k]) pool[k] = { ...pool[k], cur: Math.max(0, pool[k].cur - n) };
    const hidden = !!ctx.body.hidden || !!t.hidden; const who = { user: { id: ctx.user.id, displayName: t.name } };   // a hidden token's rolls stay hidden
    const two = !!(ctx.body.twoHanded && ab.dmg2), dmg = two ? ab.dmg2 : ab.dmg, times = ab.times || 1; const msgs = [];
    for (let n = 1; n <= times; n++) {
      const name = `${ab.name}${two ? ' (Two-Handed)' : ''}${times > 1 ? ` ${n} of ${times}` : ''}`;
      if (ab.dice) msgs.push(rollMessage(g, who, { formula: ab.dice, label: name, hidden, sceneId: t.scene_id }));
      else msgs.push(addMessage(g, { kind: 'system', fromName: t.name, text: `${t.name} uses ${name}.${ab.say ? ' ' + ab.say : ''}${ab.effect ? ' ' + String(ab.effect).slice(0, 300) : ''}`, hidden, sceneId: t.scene_id }));
      if (dmg) msgs.push(rollMessage(g, who, { formula: dmg, label: `${name} damage${ab.damageType ? ` (${ab.damageType})` : ''}`, hidden, sceneId: t.scene_id }));
    }
    db.run('UPDATE table_tokens SET entry = ? WHERE id = ?', jstr({ ...entry, pool }), t.id);
    const now = db.get('SELECT * FROM table_tokens WHERE id = ?', t.id); tokenPush(g, now);
    return { message: msgOut(msgs[0]), messages: msgs.map(msgOut), pool, token: tokenOut(now, 'gm') };
  }));
  // The GM sets a placed token's pools by hand (a new round's AP, a potion, a mistake).
  r.put('/api/games/:id/table/tokens/:tid/pool', { auth: 'user', pre: P.gm, schema: v.obj({ mana: v.opt(v.int({ min: 0, max: 9999 })), ap: v.opt(v.int({ min: 0, max: 9999 })), rp: v.opt(v.int({ min: 0, max: 9999 })), refill: v.opt(v.bool()) }) }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const t = db.get('SELECT * FROM table_tokens WHERE id = ? AND game_id = ?', ctx.params.tid, g.id); if (!t) throw E.notFound('No such token.');
    const entry = parseJson(t.entry, null); if (!entry) throw E.conflict('That token was not placed from an entry.', 'conflict');
    const pool = { ...(entry.pool || {}) };
    for (const k of ['mana', 'ap', 'rp']) { if (ctx.body.refill && pool[k]) pool[k] = { ...pool[k], cur: pool[k].max }; if (ctx.body[k] !== undefined) pool[k] = { cur: ctx.body[k], max: Math.max(ctx.body[k], pool[k] ? pool[k].max : 0) }; }
    db.run('UPDATE table_tokens SET entry = ? WHERE id = ?', jstr({ ...entry, pool }), t.id);
    const now = db.get('SELECT * FROM table_tokens WHERE id = ?', t.id); tokenPush(g, now);
    return { pool, token: tokenOut(now, 'gm') };
  }));
}
