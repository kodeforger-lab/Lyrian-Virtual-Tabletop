// table/compendium.js (v0.4.6, homebrew package ticket HB-22): what the table's Compendium panel reads for its Homebrew side.
// The owner's rule for the table: players and spectators look entries up and get no controls, and the homebrew they are shown is what the
// table's GM has, not their own. So the list is worked out from the GM's id on every request, never from the viewer's.
// It also carries the workaround for K-33: an entry a member shared "with this campaign" is listed here for the whole table, with who shared it.
import { parseJson } from '../../lib/util.js';
import { getUserPub } from '../../common.js';
import { entryForTable, categoryOf } from '../../../public/js/rules/homebrew-v2.js';

export function mount(app, S) {
  const { r, db, P, T } = S;
  const settings = (g) => parseJson(g.settings, {});

  // Every homebrew entry this table can use, private fields still on (callers strip them for whoever is asking).
  function tableEntries(g) {
    const seen = new Set(); const entries = [];
    // 1. Everything the GM can see: the GM's own entries and what friends share with the GM right now.
    for (const e of app.getAvailableContent(g.gm_id).homebrew) {
      seen.add(e.id);
      // The GM's own GM note rides along for the GM only (entryForTable removes it for everyone else). A friend's note never does.
      const own = e.mine ? parseJson((db.get('SELECT data FROM homebrew WHERE id = ?', e.id) || {}).data, {}).gmNote : undefined;
      entries.push({ ...e, ...(own ? { gmNote: own } : {}), mine: undefined, from: e.mine ? 'gm' : 'friend', sharedBy: e.mine ? null : e.owner });
    }
    // 2. K-33: entries a member of this table shared with this campaign. The member must still be at the table.
    const members = new Set(db.all('SELECT user_id FROM game_members WHERE game_id = ?', g.id).map((m) => m.user_id));
    for (const h of db.all('SELECT * FROM homebrew ORDER BY name LIMIT 4000')) {
      if (seen.has(h.id) || !members.has(h.owner_id)) continue;
      const d = parseJson(h.data, {}); if (d.vis !== 'campaign' || d.gameId !== g.id) continue;
      const { vis, gameId, sharedWith, sharedMode, gmNote, ...rest } = d;   // a member's own GM note stays theirs
      entries.push({ ...rest, id: h.id, kind: h.kind, name: h.name, region: h.region, isOfficial: false, isHomebrew: true, tags: [...new Set(['homebrew', ...((d.tags || []).filter((t) => t !== 'homebrew'))])], owner: getUserPub(db, h.owner_id), from: 'campaign', sharedBy: getUserPub(db, h.owner_id) });
    }
    return entries.filter((e) => categoryOf(e.kind));
  }
  // v0.5.0: the entry a GM places from. A homebrew id needs homebrew turned on at this table; an approved compendium entry ("ap:<id>") is always there.
  S.tableEntry = (g, id) => {
    // v0.5.7: any compendium entry, the official source's as well as a staff-approved one, can be placed; the id says which.
    for (const category of ['monsters', 'npcs', 'props', 'equipment']) { const e = app.compendium.compendiumEntries({ category }).entries.find((x) => x.id === id); if (e) return { ...e, kind: categoryKind(category) }; }
    if (String(id).startsWith('ap:')) return null;
    return settings(g).homebrew ? tableEntries(g).find((e) => e.id === id) || null : null;
  };
  const categoryKind = (c) => ({ monsters: 'Monster', npcs: 'NPC', props: 'Prop', equipment: 'Equipment' }[c]);

  r.get('/api/games/:id/table/homebrew', { auth: 'user', pre: P.any }, (ctx) => {
    const { g, role } = T(ctx);
    // Homebrew turned off for this table: nothing, for everyone, the GM included.
    if (!settings(g).homebrew) return { enabled: false, gm: getUserPub(db, g.gm_id), entries: [] };
    // Private fields never leave the server for a player or spectator; only the GM's copy says an entry can be placed.
    const out = tableEntries(g).map((e) => entryForTable(e, { role }));
    return { enabled: true, gm: getUserPub(db, g.gm_id), entries: out.sort((a, b) => String(a.name).localeCompare(String(b.name))) };
  });
}
