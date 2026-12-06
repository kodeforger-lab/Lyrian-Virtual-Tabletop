// Character builder: reference data, rule check, and the saved draft. Creation itself is POST /api/characters/build (routes/characters.js).
import { v } from '../lib/validate.js';
import { ApiError } from '../lib/http.js';
import { parseJson, jstr } from '../lib/util.js';
import { builderData } from '../data/builder-data.js';
import { official } from '../data/official.js';
import { cleanBuild, validate, stats, derive, budgets, proficiencies, firstBadStep } from '../../public/js/rules/build.js';

// The builder's tables are the hand-written rules plus what the official copy adds (see data/builder-official.js). They are rebuilt whenever the
// official version the app shows changes (a staff roll-in, or a different version chosen), so the browser and the server never disagree.
let CACHED = null, CACHED_FOR = null;
export const builderDataset = () => {
  const o = official();
  if (!CACHED || CACHED_FOR !== o) { CACHED = JSON.parse(JSON.stringify(builderData(o))); CACHED_FOR = o; }
  return CACHED;
};
const buildBody = v.obj({ build: v.json({ maxBytes: 60000 }) });

export function summarize(b) {
  const D = builderDataset();
  const st = stats(b, D);
  return { main: st.main, sub: st.sub, derived: derive(b, D), budgets: budgets(b, D), proficiencies: proficiencies(b, D) };
}
export const toDetails = (errs) => errs.map((e) => ({ field: e.step, message: e.msg }));
export function checkedBuild(raw, final) {
  const D = builderDataset();
  const b = cleanBuild(raw, D); const errs = validate(b, D, { final });
  return { b, errs };
}
export { ApiError };

export function register(app) {
  const r = app.router; const db = app.db;
  // Names, costs and numbers only. The official wording is a separate copy served by /api/official/* (routes/official.js).
  r.get('/api/reference/builder', { auth: 'guest', revalidate: true }, () => ({ version: 1, source: 'angelssword-builder-structure', officialWording: 'copied-for-now', data: builderDataset() }));

  // Rule check for the wizard: the same module the browser runs, so the two can never disagree about a legal build.
  r.post('/api/builder/check', { auth: 'guest', limit: 80 * 1024, schema: buildBody }, (ctx) => {
    const { b, errs } = checkedBuild(ctx.body.build, ctx.query.final === '1');
    return { ok: errs.length === 0, errors: errs, firstBadStep: firstBadStep(errs), summary: summarize(b) };
  });

  r.get('/api/builder/draft', { auth: 'user' }, (ctx) => {
    const row = db.get('SELECT data, updated_at FROM builder_drafts WHERE owner_id = ?', ctx.user.id);
    return { draft: row ? cleanBuild(parseJson(row.data, {}), builderDataset()) : null, updatedAt: row ? row.updated_at : null };
  });
  r.put('/api/builder/draft', { auth: 'user', limit: 80 * 1024, schema: buildBody }, (ctx) => {
    const b = cleanBuild(ctx.body.build, builderDataset()); const now = app.clock.now();
    db.run('INSERT INTO builder_drafts (owner_id, data, updated_at) VALUES (?,?,?) ON CONFLICT(owner_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at', ctx.user.id, jstr(b), now);
    return { ok: true, updatedAt: now };
  });
  r.del('/api/builder/draft', { auth: 'user' }, (ctx) => { db.run('DELETE FROM builder_drafts WHERE owner_id = ?', ctx.user.id); return { ok: true }; });
}
