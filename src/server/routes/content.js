// Rulebook (titles + links only) and compendium. Homebrew, submissions, content records and roll-outs are added in v0.2 (see bottom).
import { E } from '../lib/http.js';
import { RULES_URL, MON_URL } from '../defaults.js';
import { official } from '../data/official.js';

import { makeCompendium, CATEGORY_IDS } from '../compendium.js';
import { builderDataset } from './builder.js';
import { COMPENDIUM_CATEGORIES } from '../../public/js/rules/homebrew-v2.js';
export const DORD = ['F', 'F (B)', 'F+', 'E', 'D', 'D+', 'C', 'EX'];
export const monUrl = (name) => `${MON_URL}${name.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;

// The rulebook's headings, in book order. They come from the official copy (every h2 to h6 of the book, 204 in 0.13.3); a database that was
// seeded before the copy existed, or a copy with no rulebook file, falls back to the headings saved in the database.
export function rulebookSections(db) {
  const o = official();
  if (o.rulebook && o.rulebook.length) return { version: o.version, sections: o.rulebook.map((s, i) => ({ idx: i, level: s.level, title: s.title, anchor: s.anchor })) };
  return { version: db.get("SELECT value FROM meta WHERE key = 'rulebook_version'").value, sections: db.all('SELECT idx, level, title, anchor FROM rulebook_sections ORDER BY idx') };
}

export function register(app) {
  const r = app.router;
  const db = app.db;

  // Never paraphrase the rulebook: only official section titles, anchors and a link-out are served.
  r.get('/api/rulebook', { auth: 'guest', revalidate: true }, (ctx) => {
    const q = String(ctx.query.q || '').trim().toLowerCase().slice(0, 60);
    const { version, sections: rows } = rulebookSections(db);
    const sections = rows.filter((s) => !q || s.title.toLowerCase().includes(q)).map((s) => ({ index: s.idx, level: s.level, title: s.title, anchor: s.anchor, url: `${RULES_URL}#${s.anchor}` }));
    return { version, url: RULES_URL, sections };
  });

  // v0.4.6: one source for the Compendium side (server/compendium.js): the official copy plus staff-approved copies, never a homebrew row,
  // and the same answer for everyone. `category` chooses the list (monsters by default, as before).
  const C = makeCompendium(app, { monUrl, DORD }); app.compendium = C;
  r.get('/api/compendium', { auth: 'guest', revalidate: true }, (ctx) => {
    const q = String(ctx.query.q || '').trim().toLowerCase().slice(0, 60);
    const type = ctx.query.type && ctx.query.type !== 'All' ? String(ctx.query.type).slice(0, 40) : null;
    const sort = ['name', 'danger', 'type', 'region'].includes(ctx.query.sort) ? ctx.query.sort : 'name';
    const kind = ['monster', 'npc'].includes(ctx.query.kind) ? ctx.query.kind : null;
    const category = ctx.query.category === undefined ? 'monsters' : String(ctx.query.category);
    if (!CATEGORY_IDS.includes(category)) throw E.badRequest('Unknown category.', [{ field: 'category', message: 'must be one of ' + CATEGORY_IDS.join(', ') }]);
    const out = C.compendiumEntries({ category, q, type, sort, kind });
    return { version: builderDataset().officialVersion || '', category: out.category, total: out.total, types: out.types, entries: out.entries, categories: COMPENDIUM_CATEGORIES.map((c) => ({ id: c.id, label: c.label })), counts: C.counts() };
  });
  void E;
}
