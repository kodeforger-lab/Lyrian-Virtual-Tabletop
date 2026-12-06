// table/links.js (v0.5.4): prop linking at the table. What using a prop does to other props, the skill checks that find or unlock
// a prop, and the GM sending characters through a prop that leads to another scene. The Props layer itself is table/props.js.
import { normLight } from '../../../public/js/rules/lighting.js';
import { v } from '../../lib/validate.js';
import { E } from '../../lib/http.js';
import { parseJson, jstr } from '../../lib/util.js';
import { SKILL_NAMES, skillBonus } from '../../../public/js/rules/skills.js';

export function mount(app, S) {
  const { r, db, hub, P, T, sceneOr404, msgOut, system } = S;
  const { dataOf, save, propOut, visible, actor, fire, propOr404 } = S.props;
  /** Using a prop does what the GM linked it to: show, hide, unlock, lock or set off other props in the scene. Reveal and hide reach the target's whole group. */
  function runLinks(g, p, d, by) {
    let n = 0;
    for (const l of d.links || []) {
      const first = db.get('SELECT * FROM table_props WHERE id = ? AND scene_id = ?', l.to, p.scene_id); if (!first) continue;
      const fd = dataOf(first); const all = (l.do === 'reveal' || l.do === 'hide') && fd.group ? db.all('SELECT * FROM table_props WHERE scene_id = ?', p.scene_id).filter((o) => dataOf(o).group === fd.group) : [first];
      for (const o of all) { const od = dataOf(o); n += 1;
        if (l.do === 'reveal') save(g, o, { ...od, foundBy: [] }, { hidden: 0 });
        else if (l.do === 'hide') save(g, o, od, { hidden: 1 });
        else if (l.do === 'unlock' || l.do === 'lock') { save(g, o, { ...od, locked: l.do === 'lock' }); if (!o.hidden) system(g, `${o.name} ${l.do === 'lock' ? 'locks' : 'unlocks'}.`, { sceneId: p.scene_id }); }
        else if (l.do === 'trigger' && o.kind === 'hazard' && od.trigger && !od.spent) fire(g, o, od, by); }
    }
    if (n) { const now = db.get('SELECT * FROM table_props WHERE id = ?', p.id); if (now) db.run('UPDATE table_props SET data = ? WHERE id = ?', jstr({ ...dataOf(now), log: [...dataOf(now).log, { at: app.clock.now(), did: 'linked', by }] }), p.id); const sc = db.get('SELECT * FROM table_scenes WHERE id = ?', p.scene_id); if (normLight(parseJson(sc.light, null)).on) S.scenePush(g, sc, 'light'); }
    return n > 0;
  }
  /** One skill check, rolled on the server by the rulebook's formula. Returns the total; the roll is in chat, the target number is not. */
  function check(g, ctx, c, skill, sceneId) {
    const b = skillBonus(parseJson(c.data, {}), skill);
    const m = S.rollMessage(g, { user: { ...ctx.user, displayName: c.name } }, { formula: `1d20+${b.total}`, label: `${skill} check`, hidden: false, sceneId });
    const data = typeof m.data === 'string' ? parseJson(m.data, {}) : (m.data || {}); return { total: (data.roll || {}).total, message: m };
  }
  const edgeFt = S.edgeFt;
  // Search around your token with one skill. One roll, whether or not anything is there; every hidden prop within its own distance that
  // asks for that skill is tried once per character. What is found is shown to the finder only.
  r.post('/api/games/:id/table/scenes/:sid/props/search', { auth: 'user', pre: P.write, schema: v.obj({ skill: v.oneOf(SKILL_NAMES) }) }, (ctx) => db.tx(() => {
    const { g, m, role } = T(ctx); const scene = sceneOr404(g, ctx.params.sid); S.chatLimit(ctx);
    if (role === 'gm' || !m.character_id) throw E.forbidden('Searching is done by a player with a character at this table.', 'forbidden');
    const c = db.get('SELECT * FROM characters WHERE id = ?', m.character_id); const t = db.get('SELECT * FROM table_tokens WHERE game_id = ? AND character_id = ? AND scene_id = ?', g.id, c.id, scene.id);
    if (!t) throw E.conflict('Your token is not in that scene.', 'conflict');
    const { total, message } = check(g, ctx, c, ctx.body.skill, scene.id); const found = [];
    for (const p of db.all('SELECT * FROM table_props WHERE scene_id = ? AND hidden = 1', scene.id)) { const d = dataOf(p); const f = d.find;
      if (!f || f.skill !== ctx.body.skill || (d.foundBy || []).includes(c.id) || (f.tried || []).includes(c.id) || edgeFt(scene, t, p) > f.within + 0.01) continue;
      f.tried = [...(f.tried || []), c.id];
      if (total >= f.dc) { d.foundBy = [...(d.foundBy || []), c.id]; found.push(p.id); }
      save(g, p, d); }
    return { total, message: msgOut(message), found: found.map((id) => propOut(db.get('SELECT * FROM table_props WHERE id = ?', id), role, c.id)).filter((x) => visible(db.get('SELECT * FROM table_props WHERE id = ?', x.id), scene, role, c.id)) };
  }));
  // Try the lock (or whatever check the GM put on a locked prop). Once per character until the GM allows another try.
  r.post('/api/games/:id/table/props/:pid/check', { auth: 'user', pre: P.write }, (ctx) => db.tx(() => {
    const { g, m, role } = T(ctx); const p = propOr404(g, ctx.params.pid); const scene = sceneOr404(g, p.scene_id); S.chatLimit(ctx);
    if (role === 'gm') throw E.conflict('The GM edits a prop; checks are made by players.', 'conflict');
    if (!visible(p, scene, role, m.character_id)) throw E.notFound('No such prop.');
    const d = dataOf(p); const { c, near } = actor(g, m, p, scene);
    if (!near) return { tooFar: true };
    if (!d.locked || !d.lock) throw E.conflict('There is nothing to try on it.', 'conflict');
    if ((d.lock.tried || []).includes(c.id)) throw E.conflict('You have already tried. The GM can let you try again.', 'already_tried');
    const { total, message } = check(g, ctx, c, d.lock.skill, p.scene_id); const ok = total >= d.lock.dc;
    d.lock.tried = [...(d.lock.tried || []), c.id]; if (ok) d.locked = false;
    const now = save(g, p, d); system(g, ok ? `${c.name} unlocks ${p.name}.` : `${c.name} cannot get ${p.name} open.`, { sceneId: p.scene_id });
    return { success: ok, total, message: msgOut(message), prop: propOut(now, role, c.id) };
  }));
  // The GM answers a prop that leads to another scene: who goes. At most two scenes are live. Not split: if everyone goes the table moves,
  // otherwise it splits and the scene they left stays the master. Already split: the view the prop is in becomes the new scene, even if
  // it was the master, and every player token in it goes along (a player token never sits in a scene nobody is playing).
  r.post('/api/games/:id/table/props/:pid/travel', { auth: 'user', pre: P.gm, schema: v.obj({ tokenIds: v.arr(v.str({ min: 1, max: 60 }), { min: 1, max: 40 }) }) }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const p = propOr404(g, ctx.params.pid); const d = dataOf(p); if (!d.toScene) throw E.conflict('That prop does not lead anywhere.', 'conflict');
    const to = sceneOr404(g, d.toScene); const st = S.ensureState(g); let ids = S.liveIds(st); let split = !!st.split; let epoch = st.epoch; let master = ids.includes(st.master) ? st.master : ids[0];
    const here = db.all('SELECT * FROM table_tokens WHERE scene_id = ? AND npc = 0 ORDER BY rowid', p.scene_id); let going = here.filter((t) => ctx.body.tokenIds.includes(t.id));
    if (!going.length) throw E.badRequest('Choose who goes.', [{ field: 'tokenIds', message: 'no player token in that scene matches' }]);
    if (!ids.includes(to.id)) {
      if (ids.length >= 2 && ids.includes(p.scene_id)) { ids = ids.map((i) => (i === p.scene_id ? to.id : i)); if (master === p.scene_id) master = to.id; going = here; }
      else if (ids.length >= 2) throw E.conflict('Two scenes are live and that prop is in neither.', 'conflict');
      else if (going.length === here.length && ids.includes(p.scene_id)) { ids = [to.id]; master = to.id; }
      else { ids = [...ids, to.id]; split = true; epoch += 1; }
    }
    db.run('UPDATE table_state SET live = ?, split = ?, epoch = ?, master = ? WHERE game_id = ?', jstr(ids), split ? 1 : 0, epoch, master, g.id);
    hub.publish(g.id, 'live', { live: ids, split, epoch, master });
    for (const t of going) S.relocate(g, t, to);
    system(g, `${going.map((t) => t.name).join(', ')} ${going.length === 1 ? 'goes' : 'go'} through ${p.name} to ${to.name}.`, { sceneId: to.id });
    return { live: ids, split, epoch, master, moved: going.map((t) => t.id) };
  }));
  S.links = { runLinks };
}
