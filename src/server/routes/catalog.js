// The content catalog (v0.3.6): everything a person may choose from, with compendium content and homebrew content ALWAYS in two
// separate lists. They are never merged into one list for selection, here or in any picker built on this.
//   compendium: the official rulebook data (served by /api/reference/*) plus staff-approved entries. Never tagged "homebrew".
//   homebrew:   the viewer's own entries and entries friends share with them right now. Always tagged "homebrew".
import { v } from '../lib/validate.js';
import { E } from '../lib/http.js';
import { parseJson, jstr } from '../lib/util.js';
import { getUserPub } from '../common.js';
import { HB_KINDS, hbKind, normalizeHomebrewTags, HB_FIELDS, HB_PRIVATE } from '../../public/js/rules/homebrew.js';

// The kinds a character can take on as an addition. Monsters and NPCs are for the GM's side of the table, not for a character sheet.
export const ADDITION_KINDS = ['Race', 'Class', 'Breakthrough', 'Equipment'];
const FIELDS = ['summary', 'description', 'size', 'speed', 'ancestry', 'traits', 'archetype', 'resources', 'features', 'prerequisite', 'effect', 'category', 'slot', 'burden', 'rules', 'type', 'role', 'danger', 'main', 'sub', 'derived', 'abilities', 'actions', 'notes', 'faction', 'location', 'locationNotes', 'locationStatus', 'propCategory', 'propType', 'propKind', 'widthFt', 'depthFt', 'blocksMove', 'blocksSight', 'startsHidden', 'reach', 'light', 'locked', 'playerText', ...new Set(Object.values(HB_FIELDS).flat().filter((k) => !HB_PRIVATE.includes(k)))];
const pickFields = (d) => Object.fromEntries(FIELDS.filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));

export function register(app) {
  const r = app.router; const db = app.db;
  const approvedOut = (e) => { const d = parseJson(e.data, {}); return { id: e.id, kind: e.kind, name: e.name, region: e.region, ...pickFields(d), tags: (d.tags || []).filter((t) => t !== 'homebrew'), isOfficial: true, isHomebrew: false, source: 'staff_approved' }; };
  const homebrewOut = (h, viewerId) => { const d = parseJson(h.data, {}); return { id: h.id, kind: h.kind, name: h.name, region: h.region, ...pickFields(d), tags: normalizeHomebrewTags(d.tags), isOfficial: false, isHomebrew: true, mine: h.owner_id === viewerId, owner: getUserPub(db, h.owner_id) }; };
  /** Everything this person may choose from, as two separate lists. Friendship and blocks are read fresh, so a revoked share is gone at once. */
  function getAvailableContent(viewerId, { includeHomebrew = true, kind = null } = {}) {
    const compendium = db.all('SELECT * FROM approved_entries ORDER BY name').filter((e) => HB_KINDS.includes(e.kind) && (!kind || e.kind === kind)).map(approvedOut);
    let homebrew = [];
    if (includeHomebrew && viewerId) {
      const rows = db.all('SELECT * FROM homebrew WHERE owner_id = ? ORDER BY name', viewerId).concat(db.all('SELECT h.* FROM homebrew h JOIN friends f ON f.user_id = ? AND f.friend_id = h.owner_id ORDER BY h.name', viewerId));
      homebrew = rows.filter((h) => HB_KINDS.includes(h.kind) && (!kind || h.kind === kind) && app.canViewHomebrew(h, viewerId)).map((h) => homebrewOut(h, viewerId));
    }
    return { compendium, homebrew };
  }
  app.getAvailableContent = getAvailableContent;
  r.get('/api/catalog', { auth: 'guest' }, (ctx) => {
    const kind = ctx.query.kind ? hbKind(ctx.query.kind) : null;
    if (ctx.query.kind && !kind) throw E.badRequest('Unknown kind.', [{ field: 'kind', message: 'must be one of ' + HB_KINDS.join(', ') }]);
    const c = getAvailableContent(ctx.user ? ctx.user.id : null, { includeHomebrew: ctx.query.source !== 'compendium', kind });
    // The official rulebook data itself stays where it always was; this only says where to read it.
    return { compendium: { base: '/api/reference/builder', approved: ctx.query.source === 'homebrew' ? [] : c.compendium }, homebrew: c.homebrew };
  });

  // ---- additions on a character: chosen separately from the rules-checked build, and stored as two separate lists
  const owned = (id, user) => { const c = db.get('SELECT * FROM characters WHERE id = ? AND owner_id = ?', id, user.id); if (!c) throw E.notFound('No such character.'); return c; };
  const resolved = (c, viewerId) => {
    const a = parseJson(c.data, {}).additions || {}; const avail = getAvailableContent(viewerId);
    const look = (list, pool) => (list || []).map((x) => { const hit = pool.find((p) => p.id === x.id); return hit ? { ...hit, available: true } : { id: x.id, kind: x.kind, name: x.name, available: false }; });
    return { compendium: look(a.approved, avail.compendium), homebrew: look(a.homebrew, avail.homebrew) };
  };
  r.get('/api/characters/:id/additions', { auth: 'user' }, (ctx) => ({ additions: resolved(owned(ctx.params.id, ctx.user), ctx.user.id) }));
  r.put('/api/characters/:id/additions', { auth: 'user', schema: v.obj({ approvedIds: v.arr(v.str({ min: 1, max: 60 }), { max: 20 }), homebrewIds: v.arr(v.str({ min: 1, max: 60 }), { max: 20 }) }) }, (ctx) => db.tx(() => {
    const c = owned(ctx.params.id, ctx.user);
    if (c.life_status === 'dead') throw E.conflict('That character has fallen and can no longer be changed.', 'character_dead');
    if (db.get("SELECT 1 AS x FROM game_members m JOIN games g ON g.id = m.game_id WHERE m.character_id = ? AND g.session != 'off'", c.id)) throw E.conflict('This character is in a running session. Change additions between sessions.', 'locked_in_session');
    const avail = getAvailableContent(ctx.user.id);
    const take = (ids, pool, field) => [...new Set(ids)].map((id) => { const hit = pool.find((p) => p.id === id); if (!hit) throw E.badRequest('One of those is not available to you.', [{ field, message: `${id} is not something you can choose` }]); if (!ADDITION_KINDS.includes(hit.kind)) throw E.badRequest(`A ${hit.kind} cannot be added to a character.`, [{ field, message: `${hit.kind} is not a character addition` }]); return { id: hit.id, kind: hit.kind, name: hit.name }; });
    const data = parseJson(c.data, {});
    data.additions = { approved: take(ctx.body.approvedIds, avail.compendium, 'approvedIds'), homebrew: take(ctx.body.homebrewIds, avail.homebrew, 'homebrewIds') };
    db.run('UPDATE characters SET data = ?, updated_at = ? WHERE id = ?', jstr(data), app.clock.now(), c.id);
    return { additions: resolved(db.get('SELECT * FROM characters WHERE id = ?', c.id), ctx.user.id) };
  }));
}
