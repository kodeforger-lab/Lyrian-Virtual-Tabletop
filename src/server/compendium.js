// The Compendium side, in one place (v0.4.6, homebrew package tickets HB-19 and HB-22). The owner's rule: homebrew and the compendium are
// never mixed. So everything here is either the official copy or a staff-approved COPY in approved_entries. Nothing is ever read from the
// `homebrew` table, and nothing here depends on who is asking: the answer is the same for a guest and for an admin.
import { parseJson } from './lib/util.js';
import { builderDataset } from './routes/builder.js';
import { COMPENDIUM_CATEGORIES } from '../public/js/rules/homebrew-v2.js';

export const CATEGORY_IDS = COMPENDIUM_CATEGORIES.map((c) => c.id);
// Kinds older builds stored for free-text submissions, and what each is on the Compendium side.
export const LEGACY_KIND = { 'New monster': 'Monster', 'Item or equipment': 'Equipment' };

/** monUrl and DORD (the official danger order) belong to routes/content.js, which hands them in. */
export function makeCompendium(app, { monUrl, DORD }) {
  const db = app.db;
  const approved = (kind) => db.all('SELECT * FROM approved_entries WHERE kind = ? ORDER BY name', kind).map((e) => {
    const d = parseJson(e.data, {}); const { homebrewSourceId, approvedBy, tags, ...rest } = d;   // the maker's row id and the approver stay on the server
    return { ...rest, id: `ap:${e.id}`, name: e.name, region: e.region || 'Unassigned', tags: (tags || []).filter((t) => t !== 'homebrew'), source: 'staff_approved', kind: e.kind };
  });
  const official = {
    monsters: () => db.all('SELECT * FROM compendium_official').map((m) => ({ id: `off:${m.name}`, name: m.name, rank: m.rank, type: m.type, danger: m.danger, region: m.region, summon: !!m.summon, source: 'official', officialUrl: monUrl(m.name) })),
    npcs: () => [],
    races: () => builderDataset().races.map((x) => ({ id: `off:${x.name}`, name: x.name, type: 'Race', main: x.main, sub: x.sub, ancestries: (x.ancestries || []).map((a) => a.name), source: 'official' })),
    classes: () => builderDataset().classes.map((x) => ({ id: `off:${x.name}`, name: x.name, type: `Tier ${x.tier}`, tier: x.tier, roles: x.roles || [], reqText: x.reqText || '', source: 'official' })),
    breakthroughs: () => builderDataset().breakthroughs.map((x) => ({ id: `off:${x.name}`, name: x.name, type: 'Breakthrough', cost: x.cost, check: x.check || '', source: 'official' })),
    equipment: () => builderDataset().items.map((x) => ({ id: `off:${x.name}`, name: x.name, type: x.type, category: x.category, cost: x.cost, costText: x.costText || '', source: 'official' })),
    props: () => [],
  };
  // An approved monster or NPC in the shape the monster list has always had.
  const asCreature = (e) => ({ ...e, kind: e.kind === 'NPC' ? 'npc' : 'monster', rank: e.rank || '', type: e.type || (e.kind === 'NPC' ? 'NPC' : 'Monster'), danger: e.danger || '', summon: false, text: e.text ?? e.description ?? e.notes ?? '' });

  /** Every entry of one category: the official copy plus staff-approved copies. `kind` (monster or npc) narrows the monsters list as before. */
  function compendiumEntries({ category = 'monsters', q = '', type = null, sort = 'name', kind = null } = {}) {
    const cat = COMPENDIUM_CATEGORIES.find((c) => c.id === category) || COMPENDIUM_CATEGORIES[0];
    let all = official[cat.id]().concat(cat.id === 'monsters' ? approved('Monster').concat(approved('NPC')).map(asCreature) : cat.id === 'npcs' ? approved('NPC').map(asCreature) : approved(cat.kind));
    const types = [...new Set(all.map((e) => e.type).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
    const needle = String(q || '').trim().toLowerCase();
    all = all.filter((e) => (!type || e.type === type) && (!needle || e.name.toLowerCase().includes(needle)) && (!kind || (e.kind || 'monster') === kind));
    const byName = (a, b) => a.name.localeCompare(b.name);
    const cmp = { name: byName, danger: (a, b) => DORD.indexOf(b.danger) - DORD.indexOf(a.danger) || byName(a, b), type: (a, b) => String(a.type || '').localeCompare(String(b.type || '')) || byName(a, b), region: (a, b) => String(a.region || '').localeCompare(String(b.region || '')) || byName(a, b) }[sort] || byName;
    return { category: cat.id, total: all.length, types, entries: all.sort(cmp) };
  }
  const counts = () => Object.fromEntries(COMPENDIUM_CATEGORIES.map((c) => [c.id, compendiumEntries({ category: c.id }).total]));
  /** Every id the Compendium side can return, for anything that must refuse an id from the other side. */
  const knownIds = () => new Set(COMPENDIUM_CATEGORIES.flatMap((c) => compendiumEntries({ category: c.id }).entries.map((e) => e.id)));
  return { compendiumEntries, counts, knownIds };
}
