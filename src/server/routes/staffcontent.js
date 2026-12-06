// Community and staff content: homebrew, submissions, compendium extras ("used at my table", region tags, trusted GMs), content records,
// official-text roll-outs, the connection to the official source, and the staff game/queue helpers.
// Authority is in the route options: reads are 'staff' (moderators included), every write that changes shared content is 'admin'.
import { v } from '../lib/validate.js';
import { E } from '../lib/http.js';
import { newId, iso, parseJson, jstr } from '../lib/util.js';
import { getUserPub, notify, audit, isFriend, isBlocked } from '../common.js';
import { SOURCES, HB_KINDS, hbKind, EQUIP_CATEGORIES, EQUIP_SLOTS, HB_FIELDS, normalizeHomebrewTags, officialTags, reviewStatus, PROP_KINDS, PROP_REACH, HB_PRIVATE, RACE_TYPES, BT_WHEN, REQ_TYPES, UNLOCK_TYPES, EQUIP_KINDS, TRIGGER_ON } from '../../public/js/rules/homebrew.js';
import { DORD } from './content.js';
import { LEGACY_KIND } from '../compendium.js';
import { loadSecret } from '../connections.js';
import { officialTextFor, activeVersion, official } from '../data/official.js';
import { readFileSync } from 'node:fs';
import { checkAbility, BASIC_ATTACKS, STAT_REFS, checkClassTrack, checkClassLevels, MAIN_STATS, SUB_STATS, TOKEN_SIZES, CLASS_TRACK } from '../../public/js/rules/homebrew-v2.js';
import { parseFormula } from '../dice.js';

const hbData = (f) => JSON.parse(readFileSync(new URL(`../data/homebrew/${f}.json`, import.meta.url), 'utf8'));
import { SKILLS, ROLES, WEAPON_GROUPS } from '../data/builder-data.js';
const ALL_SKILLS = Object.values(SKILLS).flat();
const HB_RANGES = hbData('ranges').ranges;
// The families official monsters use (their type with the rank word taken off), read once from the data pack.
let famCache = null;
const monsterFamilies = () => { if (famCache) return famCache; try { const v = activeVersion(); const rows = JSON.parse(readFileSync(new URL(`../data/official/${v}/clean/monster_details.json`, import.meta.url), 'utf8')); famCache = [...new Set((Array.isArray(rows) ? rows : Object.values(rows)).map((m) => String(m.type || '').trim().replace(/^(Grunt|Heroic|Boss)\s+/i, '')).filter(Boolean))].sort(); } catch { famCache = []; } return famCache; }; const HB_DAMAGE = hbData('damage-types').damageTypes;

// v0.4.7 (HB-21): one submit path. A compendium entry (any of the seven homebrew kinds) is made in Homebrew and sent from there
// (POST /api/homebrew/:id/submit). This form is only for suggestions that are not compendium entries.
const SUB_KINDS = ['Map', 'Lore piece', 'Mirane or Lyrian art'];
const BUILDER_KINDS = ['New monster', 'Item or equipment', 'NPC', 'Monster', 'Equipment', 'Race', 'Class', 'Breakthrough', 'Prop'];
const CONTENT_KINDS = ['Ability', 'Scenery', 'Rule', 'Monster', 'Lore', 'Exposition']; // v0.3.11: Exposition = a premade exposition for new GMs (Premade expositions tile)
const likeEsc = (s) => String(s).replace(/[\\%_]/g, (c) => `\\${c}`);

export function register(app) {
  const r = app.router; const db = app.db;
  const key = loadSecret(app.config.dbFile);
  const now = () => app.clock.now();
  const userOf = (id) => getUserPub(db, id);
  app.staffCounters = app.staffCounters || [];
  app.staffCounters.push(() => ({
    submissions: db.get("SELECT COUNT(*) AS n FROM submissions WHERE status = 'pending'").n,
    rollouts: db.get("SELECT COUNT(*) AS n FROM rollouts WHERE status = 'decision_needed'").n,
  }));

  // ---------------------------------------------------------------- staff helpers
  r.get('/api/staff/games', { auth: 'mod' }, (ctx) => {
    const q = String(ctx.query.q || '').trim().slice(0, 60);
    const rows = db.all(`SELECT g.id, g.name, g.vis, g.gm_id, (SELECT COUNT(*) FROM game_members m WHERE m.game_id = g.id AND m.role = 'player') AS players FROM games g ${q ? "WHERE g.name LIKE ? ESCAPE '\\'" : ''} ORDER BY g.name LIMIT 100`, ...(q ? [`%${likeEsc(q)}%`] : []));
    // A private game is shown as a bare listing: name, GM, visibility, player count. Nothing inside it.
    return { games: rows.map((g) => ({ id: g.id, name: g.name, gm: userOf(g.gm_id), vis: g.vis, players: g.players })) };
  });

  r.get('/api/staff/queue/next', { auth: 'staff' }, (ctx) => {
    const admin = ctx.user.staff === 'admin';
    const c = [];
    const rep = db.get("SELECT n, at FROM reports WHERE status = 'Received' ORDER BY at, n LIMIT 1"); if (rep) c.push({ type: 'report', id: String(rep.n), href: '#/staff/reports', at: rep.at });
    const tic = db.get("SELECT n, at FROM tickets WHERE status = 'Received' ORDER BY at, n LIMIT 1"); if (tic) c.push({ type: 'support', id: String(tic.n), href: '#/staff/support', at: tic.at });
    if (admin) { const sub = db.get("SELECT id, at FROM submissions WHERE status = 'pending' ORDER BY at LIMIT 1"); if (sub) c.push({ type: 'submission', id: sub.id, href: '#/staff/submissions', at: sub.at }); }
    const al = db.get('SELECT MIN(b.at) AS at, b.blocked_id AS id FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.at >= ? AND u.deleted_at IS NULL GROUP BY b.blocked_id HAVING COUNT(*) >= ? ORDER BY MIN(b.at) LIMIT 1', now() - 30 * 86400000, (() => { const k = db.get("SELECT value FROM site_kv WHERE key = 'alert_threshold'"); return k ? Number(k.value) : 5; })());
    if (al) c.push({ type: 'alert', id: al.id, href: '#/staff/alerts', at: al.at });
    c.sort((a, b) => a.at - b.at);
    const f = c[0];
    return { item: f ? { type: f.type, id: f.id, href: f.href, at: iso(f.at), age: Math.max(0, now() - f.at) } : null };
  });

  // ---------------------------------------------------------------- homebrew
  // One built ability, as the ability editor makes it. Checked again by the rules module wherever it is stored.
  const abilityShape = v.obj({
      id: v.opt(v.str({ max: 60 })), name: v.str({ min: 1, max: 80 }),
      cost: v.opt(v.obj({ mana: v.opt(v.int({ min: 0, max: 99 })), ap: v.opt(v.int({ min: 0, max: 99 })), rp: v.opt(v.int({ min: 0, max: 99 })) })), choosePay: v.opt(v.bool()),
      range: v.opt(v.str({ max: 60 })), keywords: v.opt(v.arr(v.str({ min: 1, max: 40 }), { max: 12 })), keywordNotes: v.opt(v.map(v.str({ max: 200 }), { maxKeys: 12, keyMax: 40 })),
      requirement: v.opt(v.str({ max: 300 })), effect: v.opt(v.str({ max: 2000, trim: false })),
      roll: v.opt(v.obj({ type: v.oneOf(['none', 'basic', 'custom']), say: v.opt(v.str({ max: 200 })), attack: v.opt(v.oneOf(BASIC_ATTACKS)), extraAcc: v.opt(v.int({ min: -20, max: 20 })), extraDmg: v.opt(v.str({ max: 20 })),
        damageType: v.opt(v.str({ max: 40 })), toHit: v.opt(v.bool()), hitStat: v.opt(v.oneOf(STAT_REFS)), hitBonus: v.opt(v.int({ min: -99, max: 99 })), count: v.opt(v.int({ min: 0, max: 99 })), die: v.opt(v.oneOf(['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'])),
        dmgStat: v.opt(v.oneOf(STAT_REFS)), dmgBonus: v.opt(v.int({ min: -99, max: 99 })), times: v.opt(v.int({ min: 1, max: 4 })) })),
    });
  const row2 = (max = 600) => v.obj({ n: v.str({ min: 1, max: 60 }), text: v.str({ max }) });
  const intMap = (max) => v.map(v.int({ min: 0, max }), { maxKeys: 14, keyMax: 20 });
  const hbFields = {
    kind: v.oneOf([...HB_KINDS, ...HB_KINDS.map((k) => k.toLowerCase())]), name: v.str({ min: 1, max: 60 }), rank: v.str({ max: 10 }), type: v.str({ max: 30 }), danger: v.oneOf(DORD), role: v.str({ max: 30 }), region: v.str({ max: 40 }),
    main: intMap(99), sub: intMap(99), derived: intMap(9999),
    abilities: v.arr(v.obj({ n: v.str({ min: 1, max: 40 }), cost: v.str({ max: 20 }), dice: v.str({ max: 30 }), text: v.str({ max: 600 }) }), { max: 12 }),
    notes: v.str({ max: 2000, trim: false }), vis: v.oneOf(['private', 'campaign', 'friends', 'staff']), gameId: v.str({ max: 60 }), assetId: v.nul(v.str({ max: 60 })),
    // v0.3.3: every kind has a summary, a description, tags ("homebrew" is always kept) and friend sharing; each kind has its own fields.
    summary: v.str({ max: 200 }), description: v.str({ max: 4000, trim: false }), tags: v.arr(v.str({ max: 40 }), { max: 12 }),
    sharedMode: v.oneOf(['all_friends', 'selected_friends']), sharedWith: v.arr(v.str({ min: 1, max: 60 }), { max: 50 }),
    size: v.str({ max: 40 }), speed: v.str({ max: 80 }), ancestry: v.str({ max: 1000, trim: false }), traits: v.arr(v.obj({ n: v.str({ min: 1, max: 60 }), text: v.str({ max: 600 }) }), { max: 12 }),
    archetype: v.str({ max: 200 }), resources: v.str({ max: 400 }), features: v.arr(v.obj({ n: v.str({ min: 1, max: 60 }), tier: v.str({ max: 20 }), text: v.str({ max: 600 }) }), { max: 20 }),
    prerequisite: v.str({ max: 300 }), effect: v.str({ max: 2000, trim: false }),
    faction: v.str({ max: 80 }), location: v.str({ max: 80 }), locationNotes: v.str({ max: 400 }), locationStatus: v.str({ max: 80 }),
    category: v.oneOf(EQUIP_CATEGORIES), slot: v.oneOf(EQUIP_SLOTS), burden: v.num({ min: 0, max: 9999 }), rules: v.str({ max: 2000, trim: false }),
    // v0.4.8 Prop: the category and type are picked from the official list or typed; the rest says how it behaves on the map.
    propCategory: v.str({ max: 40 }), propType: v.str({ max: 60 }), propKind: v.oneOf(PROP_KINDS), widthFt: v.num({ min: 1, max: 200 }), depthFt: v.num({ min: 1, max: 200 }),
    // v0.4.9 (HB-10) Active actions: abilities built in the ability editor, which the table can roll. Checked again below by the rules module.
    actions: v.arr(abilityShape, { max: 12 }),
    // v0.5.0 (HB-03): the builder boards' fields. Pictures are the maker's own uploads; a token only on a monster or NPC.
    imageAssetId: v.nul(v.str({ max: 60 })), tokenAssetId: v.nul(v.str({ max: 60 })), portraitAssetId: v.nul(v.str({ max: 60 })), tokenSize: v.oneOf(TOKEN_SIZES),
    // Race
    raceType: v.oneOf(RACE_TYPES), parent: v.nul(v.obj({ source: v.oneOf(SOURCES), name: v.str({ min: 1, max: 60 }), id: v.opt(v.str({ max: 80 })) })),
    statMain: v.oneOf(['', 'choice', ...MAIN_STATS]), statSub: v.oneOf(['', 'choice', ...SUB_STATS]), skillPoints: v.arr(v.oneOf(ALL_SKILLS), { max: 40 }), skillAny: v.bool(), proficiencies: v.str({ max: 400 }),
    raceAbilities: v.arr(abilityShape, { max: 6 }), ancestryTraits: v.arr(row2(), { max: 3 }),
    // Class: tier sets the unlock cost; the 8 levels keep their fixed kinds
    tier: v.int({ min: 1, max: 3 }), difficulty: v.int({ min: 1, max: 5 }), role1: v.oneOf(['', ...ROLES]), role2: v.oneOf(['', ...ROLES]), guide: v.str({ max: 2000, trim: false }),
    unlock: v.arr(v.obj({ type: v.oneOf(UNLOCK_TYPES), text: v.str({ min: 1, max: 120 }), level: v.opt(v.int({ min: 1, max: 8 })) }), { max: 8 }),
    levels: v.arr(v.obj({ level: v.int({ min: 1, max: 8 }), kind: v.oneOf(CLASS_TRACK.map((t) => t.kind)), name: v.opt(v.str({ max: 80 })), benefits: v.opt(v.arr(v.str({ max: 400 }), { max: 4 })),
      ability: v.opt(v.nul(abilityShape)), skills: v.opt(v.arr(v.oneOf(ALL_SKILLS), { max: 40 })), stats: v.opt(v.arr(v.oneOf([...MAIN_STATS, ...SUB_STATS]), { max: 5 })) }), { max: 8 }),
    // Breakthrough
    expCost: v.int({ min: 0, max: 300 }), repeatable: v.bool(), when: v.oneOf(BT_WHEN), granted: v.nul(abilityShape),
    requirements: v.arr(v.obj({ type: v.oneOf(REQ_TYPES), text: v.str({ min: 1, max: 120 }), level: v.opt(v.int({ min: 1, max: 8 })), source: v.opt(v.oneOf(SOURCES)) }), { max: 8 }),
    // Monster and NPC
    family: v.str({ max: 40 }), summon: v.bool(), party: v.str({ max: 80 }), initiative: v.int({ min: -99, max: 999 }), evasion: v.int({ min: 0, max: 999 }), guard: v.int({ min: 0, max: 999 }), guardHeavy: v.int({ min: 0, max: 999 }), 
    attacks: v.obj({ lightAcc: v.opt(v.str({ max: 20 })), lightDmg: v.opt(v.str({ max: 20 })), heavyAcc: v.opt(v.str({ max: 20 })), heavyDmg: v.opt(v.str({ max: 20 })) }),
    notableSkills: v.str({ max: 300 }), strong: v.arr(v.str({ min: 1, max: 40 }), { max: 12 }), weak: v.arr(v.str({ min: 1, max: 40 }), { max: 12 }),
    strategy: v.str({ max: 2000, trim: false }), running: v.str({ max: 2000, trim: false }), appearance: v.str({ max: 2000, trim: false }), habitat: v.str({ max: 400 }),
    disposition: v.str({ max: 80 }), npcRace: v.nul(v.obj({ source: v.oneOf(SOURCES), name: v.str({ min: 1, max: 60 }), ancestry: v.opt(v.str({ max: 60 })) })),
    voice: v.str({ max: 300 }), wants: v.str({ max: 300 }), line: v.str({ max: 300 }), secret: v.str({ max: 1000, trim: false }), mode: v.oneOf(['roleplay', 'combat']),
    classes: v.arr(v.obj({ source: v.oneOf(SOURCES), name: v.str({ min: 1, max: 60 }), level: v.int({ min: 1, max: 8 }), heart: v.opt(v.oneOf(['', ...SUB_STATS])), soul: v.opt(v.oneOf(['', ...MAIN_STATS])) }), { max: 20 }),
    relationships: v.arr(row2(300), { max: 12 }),
    // Equipment
    equipType: v.str({ max: 40 }), subType: v.str({ max: 40 }), equipKind: v.oneOf(EQUIP_KINDS), weaponGroup: v.str({ max: 40 }), damageType: v.str({ max: 40 }), range: v.str({ max: 60 }), activation: v.str({ max: 60 }),
    weightClass: v.oneOf(['', 'Light', 'Medium', 'Heavy', 'Shield']), guardBonus: v.int({ min: 0, max: 99 }), blockValue: v.int({ min: 0, max: 99 }), uses: v.str({ max: 60 }), cost: v.int({ min: 0, max: 9999999 }), craftPoints: v.int({ min: 0, max: 9999 }), craftType: v.str({ max: 40 }),
    scatter: v.bool(), mapSizeFt: v.num({ min: 1, max: 50 }), pickup: v.oneOf(['fastest', 'gm']), mapHidden: v.bool(), mods: v.arr(v.obj({ slot: v.oneOf(['A', 'B']), n: v.str({ min: 1, max: 60 }), points: v.int({ min: 0, max: 99 }), text: v.str({ max: 600 }) }), { max: 12 }),
    // Prop: a container's starting stock (each item from the Compendium list or the Homebrew list, never mixed), and a hazard's trigger
    contents: v.arr(v.obj({ source: v.oneOf(SOURCES), name: v.str({ min: 1, max: 80 }), qty: v.int({ min: 1, max: 999 }), itemId: v.opt(v.str({ max: 80 })) }), { max: 30 }), clim: v.int({ min: 0, max: 9999999 }),
    trigger: v.nul(v.obj({ on: v.oneOf(TRIGGER_ON), spot: v.opt(v.int({ min: 0, max: 99 })), after: v.oneOf(['spent', 'resets']), action: v.nul(abilityShape) })),
    blocksMove: v.bool(), blocksSight: v.bool(), startsHidden: v.bool(), locked: v.bool(), reach: v.oneOf(PROP_REACH), light: v.num({ min: 0, max: 300 }), playerText: v.str({ max: 1000, trim: false }), gmNote: v.str({ max: 1000, trim: false }),
  };
  const KIND_KEYS = [...new Set(Object.values(HB_FIELDS).flat())];
  const STAT_KEYS = ['rank', 'type', 'danger', 'role', 'main', 'sub', 'derived', 'abilities', 'actions'];
  const DEF2 = { raceAbilities: [], ancestryTraits: [], skillPoints: [], unlock: [], levels: [], requirements: [], strong: [], weak: [], classes: [], relationships: [], mods: [], contents: [], attacks: {}, parent: null, npcRace: null, granted: null, trigger: null, imageAssetId: null, tokenAssetId: null, portraitAssetId: null, skillAny: false, repeatable: false, summon: false, scatter: false, mapHidden: false };
  const hbCreate = v.obj(Object.fromEntries(Object.entries(hbFields).map(([k, s]) => [k, ['kind', 'name', 'vis'].includes(k) ? s : v.opt(s)])));
  const hbUpdate = v.obj(hbFields, { partial: true });
  const KEYS = ['rank', 'type', 'danger', 'role', 'main', 'sub', 'derived', 'abilities', 'actions', 'notes', 'gameId', 'assetId', 'summary', 'description', 'sharedMode', 'sharedWith', ...KIND_KEYS];
  const DEF = { main: {}, sub: {}, derived: {}, abilities: [], actions: [], traits: [], features: [], sharedWith: [], assetId: null, burden: 0, sharedMode: 'all_friends' };
  const hbOut = (h, viewerId) => {
    const d = parseJson(h.data, {}); const sub = db.get('SELECT id, status, note FROM submissions WHERE homebrew_id = ?', h.id); const mine = h.owner_id === viewerId;
    const out = { id: h.id, kind: h.kind, name: h.name, region: h.region, ...Object.fromEntries(KEYS.map((k) => [k, d[k] ?? DEF[k] ?? DEF2[k] ?? ''])), tags: normalizeHomebrewTags(d.tags), vis: d.vis || 'private', assetUrl: d.assetId ? `/api/assets/${d.assetId}` : null, status: sub ? sub.status : null, review: reviewStatus(sub && sub.status), reviewNote: sub ? sub.note || '' : '', officialRefId: d.officialRefId || null, submissionId: sub ? sub.id : null, mine, owner: getUserPub(db, h.owner_id), createdAt: iso(h.created_at), updatedAt: iso(h.updated_at) };
    // Who an entry is shared with, and the staff note, are the owner's business only.
    if (!mine) { delete out.sharedWith; delete out.gameId; out.reviewNote = ''; out.submissionId = null; for (const k of HB_PRIVATE) delete out[k]; }   // a prop's GM note is its maker's only
    return out;
  };
  /** May this person see that homebrew entry? Friendship and blocks are read fresh every time, so unfriending or blocking ends access at once. */
  const canViewHomebrew = (h, viewerId) => {
    if (!viewerId) return false; if (h.owner_id === viewerId) return true;
    const d = parseJson(h.data, {});
    if (d.vis !== 'friends' || !isFriend(db, viewerId, h.owner_id) || isBlocked(db, viewerId, h.owner_id)) return false;
    return d.sharedMode !== 'selected_friends' || (Array.isArray(d.sharedWith) && d.sharedWith.includes(viewerId));
  };
  app.canViewHomebrew = canViewHomebrew;
  const checkHb = (user, b, cur = {}) => {
    const vis = b.vis ?? cur.vis; const gameId = b.gameId ?? cur.gameId;
    if (vis === 'campaign') {
      if (!gameId) throw E.badRequest('Choose which campaign can see it.', [{ field: 'gameId', message: 'is required for campaign visibility' }]);
      const g = db.get("SELECT g.settings FROM games g JOIN game_members m ON m.game_id = g.id AND m.user_id = ? WHERE g.id = ?", user.id, gameId);
      if (!g) throw E.badRequest('You are not at that table.', [{ field: 'gameId', message: 'not one of your games' }]);
      if (!parseJson(g.settings, {}).homebrew) throw E.conflict('That table does not use homebrew. Ask the GM to turn it on in the campaign settings.', 'conflict');
    }
    // Each kind keeps only its own fields, so a race cannot carry a stat block and a monster cannot carry an equip slot.
    const kind = hbKind(b.kind ?? cur.kind); const allowed = new Set([...HB_FIELDS[kind], ...(kind === 'Monster' || kind === 'NPC' ? STAT_KEYS : [])]);
    for (const k of [...KIND_KEYS, ...STAT_KEYS]) if (b[k] !== undefined && !allowed.has(k)) throw E.badRequest(`A ${kind} entry has no "${k}" field.`, [{ field: k, message: `is not a field of ${kind}` }]);
    // Every built ability is checked by the same rules module the editor uses: the roll must be one the dice roller accepts, and a
    // keyword that is not in the rulebook needs its one line. Names are unique within the entry so each gets its own id.
    if (b.actions) {
      const kw = (official().keywords || []).map((k) => k.name); const seen = new Set();
      b.actions.forEach((ab, i) => {
        const { errors } = checkAbility(ab, { keywords: kw, ranges: HB_RANGES, parseDice: parseFormula, field: `actions.${i}` });
        if (errors.length) throw E.badRequest(`"${ab.name}" ${errors[0].message}.`, errors);
        const key = ab.name.trim().toLowerCase(); if (seen.has(key)) throw E.badRequest(`Two actions are both called "${ab.name}".`, [{ field: `actions.${i}.name`, message: 'is already used by another action' }]); seen.add(key);
      });
    }
    // v0.5.0: the same checks for every built ability, wherever it sits in the entry.
    const kwNames = () => (official().keywords || []).map((k) => k.name);
    const checkOne = (ab, field) => { const { errors } = checkAbility(ab, { keywords: kwNames(), ranges: HB_RANGES, parseDice: parseFormula, field }); if (errors.length) throw E.badRequest(`"${ab.name}" ${errors[0].message}.`, errors); };
    (b.raceAbilities || []).forEach((ab, i) => checkOne(ab, `raceAbilities.${i}`));
    if (b.granted) checkOne(b.granted, 'granted');
    if (b.trigger && b.trigger.action) checkOne(b.trigger.action, 'trigger.action');
    if (b.levels && b.levels.length) {
      const { errors } = checkClassTrack(b.levels); if (errors.length) throw E.badRequest(`The class track is not complete: ${errors[0].message}.`, errors);
      b.levels.forEach((l) => { if (l.ability) checkOne(l.ability, `levels.${l.level}.ability`); });
    }
    if (b.classes && b.classes.length) { const { errors } = checkClassLevels(b.classes); if (errors.length) throw E.badRequest(errors[0].message.replace(/^./, (c) => c.toUpperCase()) + '.', errors.map((e) => ({ ...e, field: e.field || 'classes' }))); }
    if (b.expCost !== undefined && b.expCost % 25) throw E.badRequest('The EXP cost goes in steps of 25.', [{ field: 'expCost', message: 'must be a multiple of 25' }]);
    if (b.raceType === 'ancestry' && b.parent === null) throw E.badRequest('An ancestry needs the main race it belongs to.', [{ field: 'parent', message: 'is required for an ancestry' }]);
    for (const [k, purpose] of [['imageAssetId', 'portrait'], ['portraitAssetId', 'portrait'], ['tokenAssetId', 'token']]) {
      if (b[k]) { const a = db.get('SELECT owner_id, purpose FROM assets WHERE id = ?', b[k]); if (!a || a.owner_id !== user.id || a.purpose !== purpose) throw E.badRequest(`Upload the picture first (purpose "${purpose}").`, [{ field: k, message: 'not one of your uploaded pictures' }]); }
    }
    // Only people who are your friends right now, and not blocked either way, can be named.
    if (b.sharedWith) for (const id of b.sharedWith) if (id === user.id || !isFriend(db, user.id, id) || isBlocked(db, user.id, id)) throw E.badRequest('You can share only with your own friends.', [{ field: 'sharedWith', message: 'contains someone who is not your friend' }]);
    if ((b.sharedMode ?? cur.sharedMode) === 'selected_friends' && (b.vis ?? cur.vis) === 'friends' && !(b.sharedWith ?? cur.sharedWith ?? []).length) throw E.badRequest('Choose at least one friend, or share with all friends.', [{ field: 'sharedWith', message: 'is empty' }]);
    if (b.assetId) { const a = db.get('SELECT owner_id, purpose FROM assets WHERE id = ?', b.assetId); if (!a || a.owner_id !== user.id || !['portrait', 'token'].includes(a.purpose)) throw E.badRequest('Upload the image first (purpose "portrait").', [{ field: 'assetId', message: 'not one of your uploaded images' }]); }
  };
  const lim = (ctx, k, max, ms) => app.rateLimit(ctx, `${k}:${ctx.user.id}`, max, ms);

  // The lists every builder's pick-or-type fields read: rulebook keywords (name and wording, copied as written), ranges and damage types.
  r.get('/api/reference/homebrew', { auth: 'user', revalidate: true }, () => ({ keywords: (official().keywords || []).map((k) => ({ name: k.name, text: k.descriptionText || '' })), ranges: HB_RANGES, damageTypes: HB_DAMAGE, basicAttacks: BASIC_ATTACKS, statRefs: STAT_REFS,
    skills: SKILLS, roles: ROLES, weaponGroups: WEAPON_GROUPS, tokenSizes: TOKEN_SIZES, mainStats: MAIN_STATS, subStats: SUB_STATS, classTrack: CLASS_TRACK,
    races: (official().races || []).map((x) => x.name).filter(Boolean), ancestries: (official().ancestries || []).map((x) => x.name).filter(Boolean), classes: [...(official().classes ? official().classes.keys() : [])].map((k) => (official().classes.get(k) || {}).name || k), items: (official().items || []).map((x) => x.name).filter(Boolean), breakthroughs: (official().breakthroughs || []).map((x) => x.name).filter(Boolean),
    families: monsterFamilies(), itemTypes: [...new Set((official().items || []).map((i) => i.type).filter(Boolean))].sort() }));

  const KIND_SQL = HB_KINDS.map((k) => `'${k}'`).join(',');
  // ?scope=mine (default) | friends | all, and ?kind= one of the six kinds (name or lower-case slug).
  r.get('/api/homebrew', { auth: 'user' }, (ctx) => {
    const scope = ['mine', 'friends', 'all'].includes(ctx.query.scope) ? ctx.query.scope : 'mine'; const me = ctx.user.id;
    const kind = ctx.query.kind ? hbKind(ctx.query.kind) : null;
    if (ctx.query.kind && !kind) throw E.badRequest('Unknown kind.', [{ field: 'kind', message: 'must be one of ' + HB_KINDS.join(', ') }]);
    let rows = [];
    if (scope !== 'friends') rows = db.all(`SELECT * FROM homebrew WHERE owner_id = ? AND kind IN (${KIND_SQL}) ORDER BY updated_at DESC, rowid DESC LIMIT 200`, me);
    if (scope !== 'mine') rows = rows.concat(db.all(`SELECT h.* FROM homebrew h JOIN friends f ON f.user_id = ? AND f.friend_id = h.owner_id WHERE h.kind IN (${KIND_SQL}) ORDER BY h.updated_at DESC, h.rowid DESC LIMIT 400`, me).filter((h) => canViewHomebrew(h, me)));
    if (kind) rows = rows.filter((h) => h.kind === kind);
    return { items: rows.map((h) => hbOut(h, me)) };
  });
  r.post('/api/homebrew', { auth: 'user', schema: hbCreate }, (ctx) => db.tx(() => {
    lim(ctx, 'hb', 30, 60 * 1000);
    if (db.get(`SELECT COUNT(*) AS n FROM homebrew WHERE owner_id = ? AND kind IN (${KIND_SQL})`, ctx.user.id).n >= 100) throw E.conflict('You can keep up to 100 homebrew entries.', 'limit_reached');
    const b = ctx.body; b.kind = hbKind(b.kind); checkHb(ctx.user, b);
    const id = newId('hb'); const t = now();
    const data = { vis: b.vis, tags: normalizeHomebrewTags(b.tags), ...Object.fromEntries(KEYS.filter((k) => b[k] !== undefined).map((k) => [k, b[k]])) };
    if (b.vis !== 'campaign') delete data.gameId;
    db.run('INSERT INTO homebrew (id, owner_id, kind, name, data, region, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', id, ctx.user.id, b.kind, b.name, jstr(data), b.region || '', t, t);
    if (b.vis === 'staff') db.run("INSERT INTO submissions (id, homebrew_id, by_id, status, at) VALUES (?,?,?,'pending',?)", newId('sub'), id, ctx.user.id, t);
    return { item: hbOut(db.get('SELECT * FROM homebrew WHERE id = ?', id), ctx.user.id) };
  }));
  const mineOr404 = (id, user) => { const h = db.get('SELECT * FROM homebrew WHERE id = ? AND owner_id = ?', id, user.id); if (!h) throw E.notFound('No such entry.'); return h; };
  const hbSave = (ctx) => db.tx(() => {
    lim(ctx, 'hb', 30, 60 * 1000);
    const h = mineOr404(ctx.params.id, ctx.user); const sub = db.get('SELECT * FROM submissions WHERE homebrew_id = ?', h.id);
    if (sub && sub.status === 'accepted') throw E.conflict('Staff accepted this entry into the compendium. Ask staff to change it.', 'conflict');
    const b = ctx.body; const cur = parseJson(h.data, {}); if (b.kind !== undefined) b.kind = hbKind(b.kind);
    if (b.kind && b.kind !== h.kind) throw E.badRequest('An entry keeps its kind. Make a new one instead.', [{ field: 'kind', message: 'cannot change' }]);
    checkHb(ctx.user, b, { ...cur, kind: h.kind });
    const data = { ...cur, ...Object.fromEntries(KEYS.concat('vis').filter((k) => b[k] !== undefined).map((k) => [k, b[k]])) };
    data.tags = normalizeHomebrewTags(b.tags ?? cur.tags);
    if (data.vis !== 'campaign') delete data.gameId;
    db.run('UPDATE homebrew SET kind = ?, name = ?, data = ?, region = ?, updated_at = ? WHERE id = ?', b.kind ?? h.kind, b.name ?? h.name, jstr(data), b.region ?? h.region, now(), h.id);
    // Leaving "staff" withdraws a pending submission; choosing it files one.
    if (cur.vis === 'staff' && data.vis !== 'staff' && sub && sub.status === 'pending') db.run('DELETE FROM submissions WHERE id = ?', sub.id);
    if (data.vis === 'staff' && (!sub || sub.status === 'declined')) { db.run('DELETE FROM submissions WHERE homebrew_id = ?', h.id); db.run("INSERT INTO submissions (id, homebrew_id, by_id, status, at) VALUES (?,?,?,'pending',?)", newId('sub'), h.id, ctx.user.id, now()); }
    return { item: hbOut(db.get('SELECT * FROM homebrew WHERE id = ?', h.id), ctx.user.id) };
  });
  r.put('/api/homebrew/:id', { auth: 'user', schema: hbUpdate }, hbSave);
  r.patch('/api/homebrew/:id', { auth: 'user', schema: hbUpdate }, hbSave);
  // Sends an entry to staff for review without changing who it is shared with. A rejected entry can be sent again after it is revised.
  r.post('/api/homebrew/:id/submit', { auth: 'user' }, (ctx) => db.tx(() => {
    lim(ctx, 'hb', 30, 60 * 1000);
    const h = mineOr404(ctx.params.id, ctx.user); const sub = db.get('SELECT * FROM submissions WHERE homebrew_id = ?', h.id);
    if (sub && sub.status === 'accepted') throw E.conflict('Staff already approved this entry.', 'conflict');
    if (sub && sub.status === 'pending') throw E.conflict('This entry is already waiting for staff.', 'conflict');
    if (db.get("SELECT COUNT(*) AS n FROM submissions WHERE by_id = ? AND status = 'pending'", ctx.user.id).n >= 20) throw E.conflict('You have 20 submissions waiting. Staff will get to them in order.', 'limit_reached');
    db.run('DELETE FROM submissions WHERE homebrew_id = ?', h.id);
    db.run("INSERT INTO submissions (id, homebrew_id, by_id, status, at) VALUES (?,?,?,'pending',?)", newId('sub'), h.id, ctx.user.id, now());
    return { item: hbOut(h, ctx.user.id) };
  }));
  r.del('/api/homebrew/:id', { auth: 'user' }, (ctx) => {
    const h = mineOr404(ctx.params.id, ctx.user);
    const sub = db.get('SELECT status FROM submissions WHERE homebrew_id = ?', h.id);
    if (sub && sub.status === 'accepted') throw E.conflict('Staff accepted this entry into the compendium. Ask staff to remove it.', 'conflict');
    db.run('DELETE FROM homebrew WHERE id = ?', h.id);
    return { ok: true };
  });

  // ---------------------------------------------------------------- submissions
  const subOut = (s) => {
    const h = db.get('SELECT * FROM homebrew WHERE id = ?', s.homebrew_id) || { name: '(removed)', kind: '', data: '{}', region: '' }; const d = parseJson(h.data, {}); const u = db.get('SELECT trusted_gm FROM users WHERE id = ?', s.by_id);
    return { id: s.id, kind: LEGACY_KIND[h.kind] || h.kind, name: h.name, type: d.type || '', danger: d.danger || '', region: h.region || '', text: d.text ?? d.notes ?? '', status: s.status, by: userOf(s.by_id), trusted: !!(u && u.trusted_gm), note: s.note || '', at: iso(s.at), decidedAt: iso(s.decided_at), staffChanged: d.staffChanged || [], summary: d.summary || '', description: d.description || '', homebrewId: s.homebrew_id, tags: normalizeHomebrewTags(d.tags), item: h.id ? hbOut(h, s.by_id) : null };
  };
  r.post('/api/submissions', { auth: 'user', schema: v.obj({ kind: v.str({ min: 1, max: 40 }), name: v.str({ min: 1, max: 60 }), type: v.opt(v.str({ max: 40 })), danger: v.opt(v.oneOf(DORD)), region: v.str({ min: 1, max: 40 }), text: v.str({ min: 1, max: 2000, trim: false }) }) }, (ctx) => db.tx(() => {
    if (BUILDER_KINDS.includes(ctx.body.kind)) throw E.badRequest('A compendium entry is made in the homebrew builder. Open Homebrew, make it there, and use its "Send to staff" button.', [{ field: 'kind', message: 'use the homebrew builder: #/homebrew' }]);
    if (!SUB_KINDS.includes(ctx.body.kind)) throw E.badRequest('Unknown kind.', [{ field: 'kind', message: 'must be one of: ' + SUB_KINDS.join(', ') }]);
    lim(ctx, 'sub', 10, 60 * 60 * 1000);
    if (db.get("SELECT COUNT(*) AS n FROM submissions WHERE by_id = ? AND status = 'pending'", ctx.user.id).n >= 20) throw E.conflict('You have 20 submissions waiting. Staff will get to them in order.', 'limit_reached');
    const b = ctx.body; const hid = newId('hb'); const id = newId('sub'); const t = now();
    db.run('INSERT INTO homebrew (id, owner_id, kind, name, data, region, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', hid, ctx.user.id, b.kind, b.name, jstr({ vis: 'staff', type: b.type || '', danger: b.danger || '', text: b.text, submission: true }), b.region, t, t);
    db.run("INSERT INTO submissions (id, homebrew_id, by_id, status, at) VALUES (?,?,?,'pending',?)", id, hid, ctx.user.id, t);
    return { submission: subOut(db.get('SELECT * FROM submissions WHERE id = ?', id)) };
  }));
  r.get('/api/submissions', { auth: 'user' }, (ctx) => {
    const all = ctx.query.all === '1';
    if (all && !ctx.user.staff) throw E.forbidden('Staff only.', 'not_staff');
    const status = ['pending', 'accepted', 'declined', 'changes'].includes(ctx.query.status) ? ctx.query.status : null;
    const kind = [...SUB_KINDS, ...BUILDER_KINDS].includes(ctx.query.kind) ? ctx.query.kind : null;   // the queue holds both: site suggestions and homebrew entries
    let rows = db.all(`SELECT s.* FROM submissions s ${all ? '' : 'WHERE s.by_id = ?'} ORDER BY s.at DESC LIMIT 300`, ...(all ? [] : [ctx.user.id])).map(subOut);
    rows = rows.filter((s) => (!status || s.status === status) && (!kind || s.kind === kind));
    // Queue order for staff: pending first, trusted GMs ahead of the rest, then oldest first.
    if (all) rows.sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || (b.trusted ? 1 : 0) - (a.trusted ? 1 : 0) || Date.parse(a.at) - Date.parse(b.at));
    return { submissions: rows };
  });
  const subOr404 = (id) => { const s = db.get('SELECT * FROM submissions WHERE id = ?', id); if (!s) throw E.notFound('No such submission.'); return s; };
  r.patch('/api/staff/submissions/:id', { auth: 'editor', schema: v.obj({ name: v.str({ min: 1, max: 60 }), region: v.str({ min: 1, max: 40 }), text: v.str({ min: 1, max: 2000, trim: false }),
    type: v.str({ max: 40 }), danger: v.oneOf(DORD), summary: v.str({ max: 200 }), description: v.str({ max: 4000, trim: false }) }, { partial: true }) }, (ctx) => db.tx(() => {
    const s = subOr404(ctx.params.id); if (s.status !== 'pending') throw E.conflict('That submission was already decided.', 'conflict');
    const h = db.get('SELECT * FROM homebrew WHERE id = ?', s.homebrew_id); const d = parseJson(h.data, {}); const b = ctx.body;
    // v0.4.0: staff can correct any field before deciding. What staff changed is remembered so the author sees it.
    const changed = new Set(d.staffChanged || []);
    for (const k of ['text', 'type', 'danger', 'summary', 'description']) if (b[k] !== undefined && b[k] !== d[k]) { d[k] = b[k]; changed.add(k); }
    if (b.name !== undefined && b.name !== h.name) changed.add('name'); if (b.region !== undefined && b.region !== h.region) changed.add('region');
    d.staffChanged = [...changed];
    db.run('UPDATE homebrew SET name = ?, region = ?, data = ?, updated_at = ? WHERE id = ?', b.name ?? h.name, b.region ?? h.region, jstr(d), now(), h.id);
    audit(app, ctx.user, 'Edited a submission', h.name);
    return { submission: subOut(s) };
  }));
  // Approval copies the entry into the official store as it stands now, without the "homebrew" tag. The creator keeps their own copy.
  const promote = (s, staff) => {
    const h0 = db.get('SELECT * FROM homebrew WHERE id = ?', s.homebrew_id); if (!h0) return null;
    const h = { ...h0, kind: LEGACY_KIND[h0.kind] || h0.kind }; if (!HB_KINDS.includes(h.kind)) return null;   // 'New monster' -> Monster, 'Item or equipment' -> Equipment
    if (db.get('SELECT 1 AS x FROM approved_entries WHERE homebrew_id = ?', h.id)) return null;   // one copy per entry
    const d = parseJson(h.data, {}); const id = newId('off'); const t = now();
    const entry = { ...Object.fromEntries([...STAT_KEYS, ...HB_FIELDS[h.kind].filter((k) => !HB_PRIVATE.includes(k)), 'summary', 'description', 'notes', 'text', 'rank', 'type', 'danger', 'role', 'main', 'abilities', 'assetId'].filter((k) => d[k] !== undefined).map((k) => [k, d[k]])), tags: officialTags(d.tags), source: 'staff_approved', homebrewSourceId: h.id, approvedBy: staff.id, approvedAt: iso(t) };
    db.run('INSERT INTO approved_entries (id, kind, name, region, data, homebrew_id, approved_by, approved_at) VALUES (?,?,?,?,?,?,?,?)', id, h.kind, h.name, h.region || '', jstr(entry), h.id, staff.id, t);
    db.run('UPDATE homebrew SET data = ? WHERE id = ?', jstr({ ...d, officialRefId: id }), h.id);
    return id;
  };
  const decide = (ctx, sid, decision, note) => db.tx(() => {
    const s = subOr404(sid); if (s.status !== 'pending') throw E.conflict('That submission was already decided.', 'conflict');
    const status = decision === 'accept' ? 'accepted' : decision === 'changes' ? 'changes' : 'declined';
    if (status !== 'accepted' && !(note && note.trim())) throw E.badRequest('Write a note so the author knows why.', [{ field: 'note', message: 'is required' }]);
    db.run('UPDATE submissions SET status = ?, note = ?, decided_by = ?, decided_at = ? WHERE id = ?', status, note || '', ctx.user.id, now(), s.id);
    if (status === 'accepted') promote(s, ctx.user);
    const h = db.get('SELECT name FROM homebrew WHERE id = ?', s.homebrew_id);
    audit(app, ctx.user, { accepted: 'Accepted a submission', changes: 'Asked for changes to a submission', declined: 'Declined a submission' }[status], h ? h.name : s.id);
    const what = h ? h.name : 'your submission';
    notify(app, s.by_id, 'site', status === 'accepted' ? `Staff accepted "${what}".${note ? ` ${note}` : ''}` : status === 'changes' ? `Staff asked for changes to "${what}": ${note} Edit it and send it again.` : `Staff declined "${what}". ${note}`, { ref: { type: 'submission', id: s.id }, href: '#/homebrew' });
    return { submission: subOut(db.get('SELECT * FROM submissions WHERE id = ?', s.id)) };
  });
  const decisionBody = v.obj({ decision: v.oneOf(['accept', 'decline', 'changes']), note: v.opt(v.str({ max: 300 })) });
  r.post('/api/staff/submissions/:id/decision', { auth: 'editor', schema: decisionBody }, (ctx) => decide(ctx, ctx.params.id, ctx.body.decision, ctx.body.note));
  // v0.4.0 duplicate check: official, staff-approved and accepted community entries whose name is close to this one.
  const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const dist = (a, b) => { const m = a.length, n = b.length; if (!m || !n) return Math.max(m, n); let prev = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; } return prev[n]; };
  const likeness = (a, b) => { const x = norm(a), y = norm(b); if (!x || !y) return 0; const words = (t) => new Set(t.split(' ')); const wa = words(x), wb = words(y); const shared = [...wa].filter((w) => wb.has(w) && w.length > 2).length; return Math.max(1 - dist(x, y) / Math.max(x.length, y.length), shared ? 0.5 + 0.5 * shared / Math.max(wa.size, wb.size) : 0); };
  r.get('/api/staff/submissions/:id/similar', { auth: 'editor' }, (ctx) => {
    const s = subOr404(ctx.params.id); const h = db.get('SELECT * FROM homebrew WHERE id = ?', s.homebrew_id); if (!h) return { matches: [] };
    const pool = [
      ...db.all('SELECT name, region, type, danger FROM compendium_official').map((x) => ({ name: x.name, region: x.region || '', source: 'Official', data: { type: x.type, danger: x.danger } })),
      ...db.all('SELECT name, region, kind, data FROM approved_entries').map((x) => ({ name: x.name, region: x.region, source: 'Staff-approved', data: parseJson(x.data, {}) })),
      ...db.all("SELECT h.name, h.region, h.data FROM homebrew h JOIN submissions x ON x.homebrew_id = h.id WHERE x.status = 'accepted' AND h.id != ?", h.id).map((x) => ({ name: x.name, region: x.region, source: 'Community', data: parseJson(x.data, {}) })),
    ];
    const mine = parseJson(h.data, {});
    const matches = pool.map((p) => ({ p, score: likeness(h.name, p.name) + (p.region && h.region && norm(p.region) === norm(h.region) ? 0.1 : 0) })).filter((x) => x.score >= 0.6).sort((a, b) => b.score - a.score).slice(0, 3)
      .map(({ p, score }) => ({ name: p.name, source: p.source, score: Math.round(Math.min(1, score) * 100),
        compare: ['region', 'type', 'danger'].map((k) => ({ field: k, theirs: String((k === 'region' ? p.region : p.data[k]) || ''), mine: String((k === 'region' ? h.region : mine[k]) || '') })) }));
    return { matches };
  });
  // The same decision, addressed by the homebrew entry (v0.3.3).
  const pendingFor = (hid) => { const s = db.get('SELECT id FROM submissions WHERE homebrew_id = ?', hid); if (!s) throw E.notFound('That entry has not been submitted.'); return s.id; };
  const noteBody = v.obj({ note: v.opt(v.str({ max: 300 })) });
  r.post('/api/staff/homebrew/:id/approve', { auth: 'editor', schema: noteBody }, (ctx) => decide(ctx, pendingFor(ctx.params.id), 'accept', ctx.body.note));
  r.post('/api/staff/homebrew/:id/reject', { auth: 'editor', schema: noteBody }, (ctx) => decide(ctx, pendingFor(ctx.params.id), 'decline', ctx.body.note));
  // Staff-approved entries of every kind, for the compendium. Official entries never carry the "homebrew" tag.
  r.get('/api/compendium/approved', { auth: 'guest' }, (ctx) => {
    const kind = ctx.query.kind ? hbKind(ctx.query.kind) : null;
    return { entries: db.all('SELECT * FROM approved_entries ORDER BY approved_at DESC LIMIT 500').filter((e) => !kind || e.kind === kind).map((e) => ({ id: e.id, kind: e.kind, name: e.name, region: e.region, ...parseJson(e.data, {}), approvedBy: undefined })) };
  });

  r.get('/api/staff/trusted-gms', { auth: 'staff' }, () => ({
    gms: db.all('SELECT u.id, u.display_name, u.trusted_gm, (SELECT COUNT(*) FROM games g WHERE g.gm_id = u.id) AS games FROM users u WHERE u.deleted_at IS NULL AND (u.trusted_gm = 1 OR EXISTS (SELECT 1 FROM games g WHERE g.gm_id = u.id)) ORDER BY u.trusted_gm DESC, u.display_name LIMIT 200')
      .map((u) => ({ user: { id: u.id, displayName: u.display_name }, trusted: !!u.trusted_gm, games: u.games })),
  }));
  r.put('/api/staff/trusted-gms/:userId', { auth: 'editor', schema: v.obj({ trusted: v.bool() }) }, (ctx) => {
    const u = db.get('SELECT id, display_name FROM users WHERE id = ? AND deleted_at IS NULL', ctx.params.userId);
    if (!u) throw E.notFound('No such user.');
    db.run('UPDATE users SET trusted_gm = ? WHERE id = ?', ctx.body.trusted ? 1 : 0, u.id);
    audit(app, ctx.user, ctx.body.trusted ? 'Marked a GM as trusted' : 'Removed a GM’s trusted mark', u.display_name);
    return { user: { id: u.id, displayName: u.display_name }, trusted: ctx.body.trusted };
  });

  // ---------------------------------------------------------------- compendium: community and homebrew entries, "used at my table", region tags
  // v0.4.6 (HB-19): the compendium's entries come from server/compendium.js (official copy + staff-approved copies). The old "community"
  // source, which read an accepted submission's live homebrew row, is gone: an accepted entry is in the compendium as its approved copy.
  // "Used at my table" accepts only names the Compendium side can return, so homebrew can never be marked.
  const visibleNames = () => new Set(app.compendium.compendiumEntries({ category: 'monsters' }).entries.map((e) => e.name));
  r.get('/api/compendium/used', { auth: 'guest' }, (ctx) => ({
    items: db.all('SELECT entry_id AS name, COUNT(*) AS count, MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS mine FROM compendium_used GROUP BY entry_id ORDER BY count DESC, entry_id LIMIT 200', ctx.user ? ctx.user.id : '').map((x) => ({ name: x.name, count: x.count, mine: !!x.mine })),
  }));
  r.post('/api/compendium/used/:name', { auth: 'user', schema: v.obj({ used: v.bool() }) }, (ctx) => {
    lim(ctx, 'used', 60, 60 * 1000);
    const name = String(ctx.params.name).slice(0, 80);
    if (!visibleNames().has(name)) throw E.notFound('No such compendium entry.');
    if (ctx.body.used) db.run('INSERT OR IGNORE INTO compendium_used (user_id, entry_id, at) VALUES (?,?,?)', ctx.user.id, name, now());
    else db.run('DELETE FROM compendium_used WHERE user_id = ? AND entry_id = ?', ctx.user.id, name);
    return { name, used: ctx.body.used, count: db.get('SELECT COUNT(*) AS n FROM compendium_used WHERE entry_id = ?', name).n };
  });
  r.put('/api/staff/compendium/:name/region', { auth: 'editor', schema: v.obj({ region: v.str({ min: 1, max: 40 }) }) }, (ctx) => {
    const res = db.run('UPDATE compendium_official SET region = ? WHERE name = ?', ctx.body.region, ctx.params.name);
    if (!res.changes) throw E.notFound('No such official entry.');
    audit(app, ctx.user, 'Tagged a monster region', `${ctx.params.name}: ${ctx.body.region}`);
    return { name: ctx.params.name, region: ctx.body.region };
  });

  // ---------------------------------------------------------------- content records
  const cSchema = { kind: v.oneOf(CONTENT_KINDS), name: v.str({ min: 1, max: 60 }), dice: v.str({ max: 30 }), cost: v.str({ max: 20 }), text: v.str({ max: 4000, trim: false }) };
  const cOut = (c) => { const d = parseJson(c.data, {}); let official = null; try { official = officialTextFor(c.kind, c.title); } catch { official = null; } return { official: typeof official === 'string' ? official : null, id: c.id, kind: c.kind, name: c.title, dice: d.dice || '', cost: d.cost || '', text: d.text || '', status: c.status, version: c.version, updatedAt: iso(c.updated_at), updatedBy: c.updated_by, hist: d.hist || [], published: d.live ? { name: d.live.name, dice: d.live.dice, cost: d.live.cost, text: d.live.text } : null }; };
  const cOr404 = (id) => { const c = db.get('SELECT * FROM content_records WHERE id = ?', id); if (!c) throw E.notFound('No such record.'); return c; };
  const hist = (d, user, action, version) => { d.hist = [...(d.hist || []), { at: iso(now()), by: user.displayName, action, version }].slice(-20); };
  r.get('/api/content', { auth: 'guest' }, () => ({
    records: db.all("SELECT * FROM content_records WHERE status != 'Retired' ORDER BY kind, title").map((c) => ({ c, d: parseJson(c.data, {}) })).filter((x) => x.d.live)
      .map(({ c, d }) => ({ id: c.id, kind: c.kind, name: d.live.name, dice: d.live.dice || '', cost: d.live.cost || '', text: d.live.text || '' })),
  }));
  r.get('/api/staff/content', { auth: 'staff' }, () => ({ items: db.all('SELECT * FROM content_records ORDER BY kind, title').map(cOut) }));
  // v0.4.0: every staff edit to official content, always listed, newest first: saves, publishes, retirements, restores and roll-out decisions.
  r.get('/api/staff/content/log', { auth: 'staff' }, () => {
    const out = [];
    for (const c of db.all('SELECT id, kind, title, data FROM content_records')) for (const h of parseJson(c.data, {}).hist || []) out.push({ at: h.at, record: c.title, kind: c.kind, action: h.action, by: h.by, version: h.version });
    for (const x of db.all("SELECT r.summary, r.status, r.decided_at, u.display_name FROM rollouts r LEFT JOIN users u ON u.id = r.decided_by WHERE r.decided_at IS NOT NULL")) { const s = parseJson(x.summary, {}); out.push({ at: iso(x.decided_at), record: s.record || '', kind: 'Roll-out', action: x.status === 'kept' ? 'kept after a roll-out' : 'replaced by the roll-out', by: x.display_name || 'staff' }); }
    out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return { entries: out.slice(0, 300) };
  });
  r.post('/api/staff/content', { auth: 'editor', schema: v.obj({ ...cSchema, dice: v.opt(cSchema.dice), cost: v.opt(cSchema.cost), text: v.opt(cSchema.text) }) }, (ctx) => {
    if (db.get('SELECT COUNT(*) AS n FROM content_records').n >= 2000) throw E.conflict('That is the record limit.', 'limit_reached');
    const b = ctx.body; const id = newId('ctn'); const d = { dice: b.dice || '', cost: b.cost || '', text: b.text || '' }; hist(d, ctx.user, 'saved', 0);
    db.run("INSERT INTO content_records (id, kind, title, data, status, version, updated_by, updated_at) VALUES (?,?,?,?,'Draft',0,?,?)", id, b.kind, b.name, jstr(d), ctx.user.displayName, now());
    audit(app, ctx.user, 'Saved a content record', b.name);
    return { item: cOut(db.get('SELECT * FROM content_records WHERE id = ?', id)) };
  });
  // Editing never touches what the site serves: the edit is a draft until it is published again.
  r.put('/api/staff/content/:id', { auth: 'editor', schema: v.obj({ ...cSchema, dice: v.opt(cSchema.dice), cost: v.opt(cSchema.cost), text: v.opt(cSchema.text) }, { partial: true }) }, (ctx) => db.tx(() => {
    const c = cOr404(ctx.params.id); const d = parseJson(c.data, {}); const b = ctx.body;
    if (c.status === 'Retired') throw E.conflict('Restore this record before editing it.', 'conflict');
    for (const k of ['dice', 'cost', 'text']) if (b[k] !== undefined) d[k] = b[k];
    hist(d, ctx.user, 'saved', c.version);
    db.run("UPDATE content_records SET kind = ?, title = ?, data = ?, status = 'Draft', updated_by = ?, updated_at = ? WHERE id = ?", b.kind ?? c.kind, b.name ?? c.title, jstr(d), ctx.user.displayName, now(), c.id);
    audit(app, ctx.user, 'Saved a content record', b.name ?? c.title);
    return { item: cOut(db.get('SELECT * FROM content_records WHERE id = ?', c.id)) };
  }));
  const transition = (action, to, check) => (ctx) => db.tx(() => {
    const c = cOr404(ctx.params.id); const d = parseJson(c.data, {}); let version = c.version; let status = to;
    const bad = check(c, d); if (bad) throw E.conflict(bad, 'conflict');
    if (action === 'published') { version += 1; d.live = { name: c.title, dice: d.dice, cost: d.cost, text: d.text }; }
    if (action === 'retired') d.prev = c.status;
    if (action === 'restored') status = d.live ? 'Published' : 'Draft';
    hist(d, ctx.user, action, version);
    db.run('UPDATE content_records SET data = ?, status = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ?', jstr(d), status, version, ctx.user.displayName, now(), c.id);
    audit(app, ctx.user, `${action[0].toUpperCase()}${action.slice(1)} a content record`, c.title);
    return { item: cOut(db.get('SELECT * FROM content_records WHERE id = ?', c.id)) };
  });
  r.post('/api/staff/content/:id/publish', { auth: 'editor' }, transition('published', 'Published', (c) => (c.status === 'Retired' ? 'Restore this record first.' : null)));
  r.post('/api/staff/content/:id/retire', { auth: 'editor' }, transition('retired', 'Retired', (c) => (c.status === 'Retired' ? 'It is already retired.' : null)));
  r.post('/api/staff/content/:id/restore', { auth: 'editor' }, transition('restored', 'Draft', (c) => (c.status !== 'Retired' ? 'Only a retired record can be restored.' : null)));
}
