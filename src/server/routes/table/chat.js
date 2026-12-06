// table/chat.js: chat, whispers, dice rolls, revealing a hidden roll, ability use, and the GM's roll request.
// Every route keeps its address, checks and answers exactly as before the split (v0.3.7). Helpers come from table/shared.js.
import { v } from '../../lib/validate.js';
import { E, ApiError } from '../../lib/http.js';
import { withBasics } from '../../basics.js';
import * as dice from '../../dice.js';
import { spamGuard } from '../../moderation.js';

export function mount(app, S) {
  const {
    r, db, hub, pre, P, T, ensureState, sceneOfUser, canSee, msgOut, getMsg, addMessage, charAt, saveChar,
  } = S;

  // ---------- chat and dice ----------
  const diceError = (e) => { if (e instanceof dice.DiceError) return new ApiError(400, 'validation_failed', e.message, [{ field: 'formula', message: e.message }]); return e; };
  function rollMessage(g, ctx, { formula, label, hidden, sceneId }) {
    let res;
    try { res = dice.roll(formula); } catch (e) { throw diceError(e); }
    const nm = label ? ` (${label})` : '';
    return addMessage(g, { kind: 'roll', from: ctx.user, hidden, sceneId, text: `${ctx.user.displayName}${nm} rolled ${dice.describe(res)}`, data: { roll: { formula: res.formula, terms: res.terms, total: res.total, label: label || '' } } });
  }
  const chatLimit = (ctx) => app.rateLimit(ctx, `chat:${ctx.user.id}`, 40, 10 * 1000);
  S.rollMessage = rollMessage; S.chatLimit = chatLimit;   // table/actions.js and table/props.js roll through the same door
  function resolveWhisper(g, rest) {
    const names = db.all("SELECT u.id, u.display_name AS name, m.role FROM game_members m JOIN users u ON u.id = m.user_id WHERE m.game_id = ? AND m.role != 'spectator'", g.id);
    const quoted = /^"([^"]{1,40})"\s+([\s\S]+)$/.exec(rest);
    if (quoted) { const hit = names.find((n) => n.name.toLowerCase() === quoted[1].toLowerCase()); return hit ? { to: hit, text: quoted[2] } : null; }
    const low = rest.toLowerCase();
    for (const n of [...names].sort((a, b) => b.name.length - a.name.length)) if (low.startsWith(n.name.toLowerCase() + ' ')) return { to: n, text: rest.slice(n.name.length + 1).trim() };
    const m = /^(\S+)\s+([\s\S]+)$/.exec(rest);
    if (m && m[1].toLowerCase() === 'gm') { const gmRow = names.find((n) => n.role === 'gm'); return gmRow ? { to: gmRow, text: m[2] } : null; }
    return null;
  }
  r.post('/api/games/:id/table/chat', { auth: 'user', pre: P.write, schema: v.obj({ text: v.str({ min: 1, max: 500 }), scene: v.opt(v.str({ max: 60 })) }) }, (ctx) => {
    const { g } = T(ctx); chatLimit(ctx);
    const body = ctx.body.text;
    const sceneId = ctx.body.scene && db.get('SELECT id FROM table_scenes WHERE id = ? AND game_id = ?', ctx.body.scene, g.id) ? ctx.body.scene : (sceneOfUser(g, ctx.user.id) || null);
    let row;
    if (/^\/w(\s|$)/i.test(body)) {
      const w = resolveWhisper(g, body.slice(2).trim());
      if (!w || !w.text) throw E.badRequest('Whisper to someone at the table: /w Name your message', [{ field: 'text', message: 'no such person at this table, or no message' }]);
      if (w.to.id === ctx.user.id) throw E.badRequest('You cannot whisper to yourself.', [{ field: 'text', message: 'choose someone else' }]);
      spamGuard(app, ctx.user, 'whisper');
      row = addMessage(g, { kind: 'whisper', from: ctx.user, to: w.to.id, text: w.text, data: { toName: w.to.name } });
    } else if (/^\/r(\s|$)/i.test(body)) {
      row = rollMessage(g, ctx, { formula: body.slice(2).trim(), label: '', hidden: false, sceneId });
    } else row = addMessage(g, { kind: 'talk', from: ctx.user, text: body, sceneId });
    return { message: msgOut(row) };
  });
  r.get('/api/games/:id/table/chat', { auth: 'user', pre: P.any }, (ctx) => {
    const { g, m } = T(ctx); const st = ensureState(g);
    const after = Math.max(0, parseInt(ctx.query.after, 10) || 0); const limit = Math.min(200, Math.max(1, parseInt(ctx.query.limit, 10) || 100));
    const epoch = parseInt(ctx.query.epoch, 10) || null;
    const rows = db.all(`SELECT * FROM chat_messages WHERE game_id = ? AND seq > ? ${epoch ? 'AND epoch = ?' : ''} ORDER BY seq DESC LIMIT 1000`, ...(epoch ? [g.id, after, epoch] : [g.id, after]));
    const viewer = { userId: ctx.user.id, role: m.role };
    const vis = rows.filter((x) => canSee(x, viewer, st, g)).filter((x) => !ctx.query.sceneId || x.scene_id === ctx.query.sceneId).slice(0, limit).reverse();
    return { messages: vis.map(msgOut), seq: db.get('SELECT COALESCE(MAX(seq), 0) AS n FROM chat_messages WHERE game_id = ?', g.id).n, epoch: st.epoch };
  });
  r.post('/api/games/:id/table/roll', { auth: 'user', pre: P.write, schema: v.obj({ formula: v.str({ min: 1, max: 80, trim: false }), label: v.opt(v.str({ max: 60 })), hidden: v.opt(v.bool()) }) }, (ctx) => {
    const { g, role } = T(ctx); chatLimit(ctx);
    if (ctx.body.hidden && role !== 'gm') throw E.forbidden('Only the GM can roll hidden.', 'not_gm');
    const row = rollMessage(g, ctx, { formula: ctx.body.formula, label: ctx.body.label, hidden: !!ctx.body.hidden, sceneId: sceneOfUser(g, ctx.user.id) });
    return { message: msgOut(row) };
  });
  r.post('/api/games/:id/table/reveal/:mid', { auth: 'user', pre: P.gm }, (ctx) => {
    const { g } = T(ctx); const row = db.get('SELECT * FROM chat_messages WHERE id = ? AND game_id = ?', ctx.params.mid, g.id);
    if (!row) throw E.notFound('No such message.');
    if (!row.hidden) throw E.conflict('That roll is already visible.', 'conflict');
    db.run('UPDATE chat_messages SET hidden = 0 WHERE id = ?', row.id);
    const now = getMsg(row.id); const st = ensureState(g);
    // Everyone who could not see it until now receives it as a new message; everyone gets the reveal marker.
    hub.publish(g.id, 'message', (sub) => (sub.role === 'gm' ? null : (canSee(now, sub, st, g) ? msgOut(now) : null)));
    hub.publish(g.id, 'reveal', { id: row.id });
    return { message: msgOut(now) };
  });
  // abilities: costs are deducted here; dice are rolled here
  r.post('/api/games/:id/table/abilities/use', { auth: 'user', pre: P.write, schema: v.obj({ characterId: v.str({ min: 1, max: 60 }), abilityId: v.str({ min: 1, max: 60 }), picks: v.opt(v.map(v.bool(), { maxKeys: 6, keyMax: 10 })), hidden: v.opt(v.bool()), twoHanded: v.opt(v.bool()), allowShort: v.opt(v.bool()) }) }, (ctx) => db.tx(() => {
    const { g, m, role } = T(ctx); chatLimit(ctx);
    const { row, data, ownerId } = charAt(g, m, ctx.body.characterId);
    if (ctx.body.hidden && role !== 'gm') throw E.forbidden('Only the GM can use abilities hidden.', 'not_gm');
    if (ctx.body.allowShort && role !== 'gm') throw E.forbidden('Only the GM can override costs.', 'not_gm');
    const ab = withBasics(data).find((a) => a.id === ctx.body.abilityId);
    if (!ab) throw E.notFound('No such ability.');
    let pay = ab.costs || [];
    if (ab.choice) {
      const picked = Object.entries(ctx.body.picks || {}).filter(([, on]) => on).map(([k]) => k);
      pay = pay.filter(([k]) => picked.includes(k));
      if (pay.length !== 1) throw E.badRequest('Choose exactly one way to pay.', [{ field: 'picks', message: 'pick one resource' }]);
    }
    const res = { ...data.resources };
    for (const [k, n] of pay) {
      if (!res[k]) throw E.badRequest('That ability costs something this character does not have.', [{ field: 'abilityId', message: `no ${k}` }]);
      if (res[k].cur < n && !ctx.body.allowShort) throw E.conflict(`Not enough ${k.toUpperCase()} (${res[k].cur} of ${n}).`, 'insufficient');
    }
    for (const [k, n] of pay) res[k] = { ...res[k], cur: Math.max(0, res[k].cur - n) };
    const msgs = [];
    const hidden = !!ctx.body.hidden, who = { user: { id: ownerId, displayName: row.name } };
    // Heavy attacks made with a Two-Handed melee weapon roll the larger damage dice (the player ticks the box; nothing else changes).
    const two = !!(ctx.body.twoHanded && ab.dmg2), dmg = two ? ab.dmg2 : ab.dmg, times = ab.times || 1;
    for (let n = 1; n <= times; n++) {
      const name = `${ab.name}${two ? ' (Two-Handed)' : ''}${times > 1 ? ` ${n} of ${times}` : ''}`;
      if (ab.dice) msgs.push(rollMessage(g, who, { formula: ab.dice, label: name, hidden, sceneId: null }));
      else msgs.push(addMessage(g, { kind: 'system', fromName: row.name, text: `${row.name} uses ${name}.${ab.say ? ' ' + ab.say : ''}`, hidden }));
      if (dmg) msgs.push(rollMessage(g, who, { formula: dmg, label: `${name} damage`, hidden, sceneId: null }));
    }
    saveChar(g, row, { ...data, resources: res }, ownerId, { resources: res, public: { hp: res.hp } });
    return { message: msgOut(msgs[0]), messages: msgs.map(msgOut), resources: res };
  }));
  // ping: asks one player for a roll. Delivered to the GM and that player only.
  r.post('/api/games/:id/table/ping', { auth: 'user', pre: P.gm, schema: v.obj({ characterId: v.str({ min: 1, max: 60 }), abilityId: v.opt(v.str({ max: 60 })), skill: v.opt(v.str({ min: 1, max: 40 })) }) }, (ctx) => {
    const { g, m } = T(ctx);
    const { row, data, ownerId } = charAt(g, m, ctx.body.characterId, { ownerOrGm: false });
    if (!ctx.body.abilityId && !ctx.body.skill) throw E.badRequest('Name a skill or an ability.', [{ field: 'skill', message: 'skill or abilityId is required' }]);
    let what = ctx.body.skill;
    if (ctx.body.abilityId) { const ab = withBasics(data).find((a) => a.id === ctx.body.abilityId); if (!ab) throw E.notFound('No such ability.'); what = ab.name; }
    const msg = addMessage(g, { kind: 'ping', from: ctx.user, to: ownerId, text: `The GM asks ${row.name} for ${what}.`, data: { characterId: row.id, skill: ctx.body.skill || null, abilityId: ctx.body.abilityId || null } });
    hub.publish(g.id, 'ping', (sub) => (sub.userId === ownerId || sub.role === 'gm' ? { characterId: row.id, text: msg.text, skill: ctx.body.skill || null, abilityId: ctx.body.abilityId || null } : null));
    return { message: msgOut(msg) };
  });
}
