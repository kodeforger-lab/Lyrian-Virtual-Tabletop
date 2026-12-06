// table/initiative.js: initiative: roll, next and previous turn.
// Every route keeps its address, checks and answers exactly as before the split (v0.3.7). Helpers come from table/shared.js.
import { E } from '../../lib/http.js';
import { parseJson } from '../../lib/util.js';
import * as dice from '../../dice.js';
import { sid } from './shared.js';

export function mount(_app, S) {
  const {
    r, db, hub, pre, P, T, sceneOr404, fogged, system, scenePush,
  } = S;

  // ---------- initiative ----------
  // Units are groups (one entry) and ungrouped tokens, ordered by rolled initiative, highest first.
  function units(s, role) {
    const toks = db.all('SELECT * FROM table_tokens WHERE scene_id = ? ORDER BY rowid', s.id);
    const groups = parseJson(s.groups, []);
    const out = [];
    const seen = new Set();
    for (const t of toks) {
      if (t.grp && groups.some((x) => x.id === t.grp)) {
        if (seen.has(t.grp)) continue; seen.add(t.grp);
        const members = toks.filter((x) => x.grp === t.grp);
        out.push({ id: t.grp, name: groups.find((x) => x.id === t.grp).name, init: t.init, group: true, hidden: members.every((x) => x.hidden), tokenIds: members.map((x) => x.id), ib: Math.max(...members.map((x) => x.ib)) });
      } else out.push({ id: t.id, name: t.name, init: t.init, group: false, hidden: !!t.hidden || (t.npc && fogged(s, t)), tokenIds: [t.id], ib: t.ib });
    }
    const ordered = out.filter((u) => u.init !== null).sort((a, b) => b.init - a.init || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
    return role === 'gm' ? ordered : ordered.filter((u) => !u.hidden);
  }
  function initOut(s, role) {
    const gmOrder = units(s, 'gm');
    const cur = s.init_on ? gmOrder[s.init_turn] : null;
    const order = units(s, role).map((u) => ({ id: u.id, name: u.name, init: u.init, group: u.group, hidden: role === 'gm' ? u.hidden : false, current: !!cur && cur.id === u.id }));
    return { round: s.init_round, turn: s.init_turn, on: !!s.init_on, order };
  }
  const initPush = (g, s) => hub.publish(g.id, 'initiative', (sub) => ({ sceneId: s.id, ...initOut(db.get('SELECT * FROM table_scenes WHERE id = ?', s.id), sub.role) }));
  const step = (dir) => (ctx) => db.tx(() => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid);
    if (!s.init_on) throw E.conflict('Roll initiative first.', 'conflict');
    const n = units(s, 'gm').length;
    if (!n) throw E.conflict('There is nobody in the order.', 'conflict');
    let turn = s.init_turn + dir; let round = s.init_round;
    if (turn >= n) { turn = 0; round += 1; } else if (turn < 0) { turn = n - 1; round = Math.max(1, round - 1); }
    db.run('UPDATE table_scenes SET init_turn = ?, init_round = ? WHERE id = ?', turn, round, s.id);
    const now = db.get('SELECT * FROM table_scenes WHERE id = ?', s.id);
    initPush(g, now);
    return initOut(now, 'gm');
  });
  r.get('/api/games/:id/table/scenes/:sid/initiative', { auth: 'user', pre: P.any }, (ctx) => { const { g, role } = T(ctx); return initOut(sceneOr404(g, ctx.params.sid), role); });
  r.post('/api/games/:id/table/scenes/:sid/initiative/roll', { auth: 'user', pre: P.gm }, (ctx) => db.tx(() => {
    const { g } = T(ctx); const s = sceneOr404(g, ctx.params.sid);
    const toks = db.all('SELECT * FROM table_tokens WHERE scene_id = ?', s.id);
    if (!toks.length) throw E.conflict('There are no tokens in this scene.', 'conflict');
    const groups = parseJson(s.groups, []);
    const rolled = new Map();
    for (const t of toks) {
      const key = t.grp && groups.some((x) => x.id === t.grp) ? t.grp : t.id;
      if (!rolled.has(key)) rolled.set(key, dice.roll('1d4').total + Math.max(...toks.filter((x) => (x.grp || x.id) === (t.grp || t.id)).map((x) => x.ib)));
      db.run('UPDATE table_tokens SET init = ? WHERE id = ?', rolled.get(key), t.id);
    }
    db.run('UPDATE table_scenes SET init_on = 1, init_round = 1, init_turn = 0 WHERE id = ?', s.id);
    system(g, 'Initiative rolled. Round 1.', { sceneId: s.id });
    const now = db.get('SELECT * FROM table_scenes WHERE id = ?', s.id);
    initPush(g, now); scenePush(g, now, 'tokens');
    return initOut(now, 'gm');
  }));
  r.post('/api/games/:id/table/scenes/:sid/initiative/next', { auth: 'user', pre: P.gm }, step(1));
  r.post('/api/games/:id/table/scenes/:sid/initiative/prev', { auth: 'user', pre: P.gm }, step(-1));
}
