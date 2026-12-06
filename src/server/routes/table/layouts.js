// table/layouts.js (0.4.0): how the table's panels are arranged. The GM's arrangement is the starting layout for players (table-layout); each
// person can save their own per table (my-layout), which follows their account to any device. Split out of scenes.js to keep it small.
import { v } from '../../lib/validate.js';
import { E } from '../../lib/http.js';
import { parseJson, jstr } from '../../lib/util.js';

export function mount(_app, S) {
  const { r, db, hub, P, T, ensureState } = S;
  const LAYOUT_KEYS = ['rail', 'chat', 'chatW', 'strip', 'dock', 'preset'];
  // The Open Map panels (0.4.0). A saved arrangement names each panel's place, size and state; nothing else is accepted.
  const PANEL_IDS = ['tools', 'order', 'chat', 'quick', 'units', 'gm', 'sheet', 'party', 'scenes', 'zoom', 'comp', 'journal', 'gmj', 'rules', 'insp', 'exp'];
  const checkPanels = (p, field) => {
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw E.badRequest('The panels must be an object.', [{ field, message: 'must be an object' }]);
    const out = {};
    for (const [k, x] of Object.entries(p)) {
      if (!PANEL_IDS.includes(k)) throw E.badRequest('Unknown panel.', [{ field: `${field}.${k}`, message: `must be one of ${PANEL_IDS.join(', ')}` }]);
      if (!x || typeof x !== 'object' || Array.isArray(x)) throw E.badRequest('Invalid panel.', [{ field: `${field}.${k}`, message: 'must be an object' }]);
      const n = (key, lo, hi) => { const val = x[key]; if (val === undefined) return undefined; if (!Number.isFinite(val) || val < lo || val > hi) throw E.badRequest('Invalid panel size or place.', [{ field: `${field}.${k}.${key}`, message: `must be a number from ${lo} to ${hi}` }]); return Math.round(val); };
      const b = (key) => (x[key] === undefined ? undefined : !!x[key]);
      const e = (key, ok) => { if (x[key] === undefined) return undefined; if (!ok.includes(x[key])) throw E.badRequest('Invalid panel anchor.', [{ field: `${field}.${k}.${key}`, message: `must be one of ${ok.join(', ')}` }]); return x[key]; };
      out[k] = Object.fromEntries(Object.entries({ open: b('open'), min: b('min'), pin: b('pin'), x: n('x', -4000, 8000), y: n('y', -4000, 8000), w: n('w', 40, 8000), h: n('h', 30, 8000), ax: e('ax', ['l', 'r']), ay: e('ay', ['t', 'b']) }).filter(([, val]) => val !== undefined));
    }
    return out;
  };
  r.get('/api/games/:id/table-layout', { auth: 'user', pre: P.any }, (ctx) => ({ layout: parseJson(ensureState(T(ctx).g).layout, null) }));
  r.put('/api/games/:id/table-layout', { auth: 'user', pre: P.gm, schema: v.obj({ layout: v.json({ maxBytes: 6000 }) }) }, (ctx) => {
    const l = ctx.body.layout;
    // The GM's arrangement of the panels becomes the starting layout for players who have not saved their own.
    if (l && typeof l === 'object' && !Array.isArray(l) && 'panels' in l) { l.panels = checkPanels(l.panels, 'layout.panels'); const { panels, ...rest } = l; Object.keys(rest).forEach((k) => { if (!LAYOUT_KEYS.includes(k)) throw E.badRequest('Unknown layout setting.', [{ field: `layout.${k}`, message: `must be one of ${LAYOUT_KEYS.join(', ')}, panels` }]); }); ensureState(T(ctx).g); db.run('UPDATE table_state SET layout = ? WHERE game_id = ?', jstr(l), T(ctx).g.id); hub.publish(T(ctx).g.id, 'scene', { kind: 'layout', layout: l }); return { layout: l }; }
    if (!l || typeof l !== 'object' || Array.isArray(l)) throw E.badRequest('The layout must be an object.', [{ field: 'layout', message: 'must be an object' }]);
    for (const [k, val] of Object.entries(l)) {
      if (!LAYOUT_KEYS.includes(k)) throw E.badRequest('Unknown layout setting.', [{ field: `layout.${k}`, message: `must be one of ${LAYOUT_KEYS.join(', ')}` }]);
      if (!(['string', 'number', 'boolean'].includes(typeof val)) || (typeof val === 'string' && val.length > 30)) throw E.badRequest('Invalid layout value.', [{ field: `layout.${k}`, message: 'must be a short string, number or boolean' }]);
    }
    ensureState(T(ctx).g);
    db.run('UPDATE table_state SET layout = ? WHERE game_id = ?', jstr(l), T(ctx).g.id);
    hub.publish(T(ctx).g.id, 'scene', { kind: 'layout', layout: l });
    return { layout: l };
  });
  // Each person's own arrangement of the panels at this table (0.4.0): saved to their account, so it follows them to any device.
  r.get('/api/games/:id/table/my-layout', { auth: 'user', pre: P.any }, (ctx) => { const row = db.get('SELECT layout FROM table_layouts WHERE game_id = ? AND user_id = ?', T(ctx).g.id, ctx.user.id); return { layout: row ? parseJson(row.layout, null) : null }; });
  r.put('/api/games/:id/table/my-layout', { auth: 'user', pre: P.any, schema: v.obj({ layout: v.json({ maxBytes: 6000 }) }) }, (ctx) => {
    const l = ctx.body.layout || {};
    if (typeof l !== 'object' || Array.isArray(l)) throw E.badRequest('The layout must be an object.', [{ field: 'layout', message: 'must be an object' }]);
    const extra = Object.keys(l).filter((k) => !['panels', 'preset', 'lock'].includes(k));
    if (extra.length) throw E.badRequest('Unknown layout setting.', [{ field: `layout.${extra[0]}`, message: 'must be one of panels, preset, lock' }]);
    if (l.preset !== undefined && !['default', 'combat', 'minimal', 'custom'].includes(l.preset)) throw E.badRequest('Unknown preset.', [{ field: 'layout.preset', message: 'must be default, combat, minimal or custom' }]);
    const out = { panels: checkPanels(l.panels || {}, 'layout.panels'), preset: l.preset || 'custom', lock: !!l.lock };
    db.run('INSERT INTO table_layouts (game_id, user_id, layout, updated_at) VALUES (?,?,?,?) ON CONFLICT(game_id, user_id) DO UPDATE SET layout = excluded.layout, updated_at = excluded.updated_at', T(ctx).g.id, ctx.user.id, jstr(out), Date.now());
    return { layout: out };
  });
  r.del('/api/games/:id/table/my-layout', { auth: 'user', pre: P.any }, (ctx) => { db.run('DELETE FROM table_layouts WHERE game_id = ? AND user_id = ?', T(ctx).g.id, ctx.user.id); return { ok: true }; });
}
