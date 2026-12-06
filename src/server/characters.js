// Character sheet shape, defaults, validation schema and .aschar import mapping.
import { v } from './lib/validate.js';
import { ApiError } from './lib/http.js';
import { newId, parseJson, jstr, iso } from './lib/util.js';
import { basicMoves } from './basics.js';

const stat = v.int({ min: 0, max: 99 });
const RES = ['hp', 'mana', 'rp', 'ap', 'shield'];
const resObj = v.obj({ cur: v.int({ min: 0, max: 9999 }), max: v.int({ min: 0, max: 9999 }) });

export const abilitySchema = v.obj({
  id: v.str({ min: 1, max: 60 }),
  name: v.str({ min: 1, max: 80 }),
  group: v.str({ max: 30 }),
  dice: v.str({ max: 40, pattern: /^[0-9dD+\-\s]*$/, patternMessage: 'must be a dice formula like 2d6+3' }),
  dmg: v.opt(v.str({ max: 40, pattern: /^[0-9dD+\-\s]*$/, patternMessage: 'must be a dice formula like 2d6+3' })),
  mod: v.str({ max: 160 }),
  costs: v.arr(v.tuple([v.oneOf(RES), v.int({ min: 0, max: 999 })]), { max: 6 }),
  choice: v.opt(v.bool()),
  pin: v.opt(v.bool()),
  dmg2: v.opt(v.str({ max: 40, pattern: /^[0-9dD+\-\s]*$/, patternMessage: 'must be a dice formula like 2d6+3' })),
  say: v.opt(v.str({ max: 200 })),
  times: v.opt(v.int({ min: 1, max: 4 })),
});

// All fields optional on update; strict on unknown keys.
export const sheetFields = {
  name: v.str({ min: 1, max: 60 }),
  line: v.str({ max: 60 }),
  main: v.map(stat, { maxKeys: 12, keyMax: 20 }),
  sub: v.map(stat, { maxKeys: 12, keyMax: 20 }),
  derived: v.map(v.int({ min: 0, max: 999 }), { maxKeys: 20, keyMax: 20 }),
  classes: v.arr(v.tuple([v.str({ min: 1, max: 40 }), v.int({ min: 0, max: 20 })]), { max: 12 }),
  bt: v.arr(v.str({ min: 1, max: 60 }), { max: 30 }),
  skills: v.map(stat, { maxKeys: 30, keyMax: 30 }),
  inv: v.arr(v.obj({ name: v.str({ min: 1, max: 50 }), qty: v.int({ min: 1, max: 999 }), burden: v.int({ min: 0, max: 99 }), note: v.opt(v.str({ max: 60 })), equip: v.opt(v.bool()), light: v.opt(v.int({ min: 0, max: 600 })), as: v.opt(v.str({ max: 60 })), mods: v.opt(v.arr(v.str({ min: 1, max: 60 }), { max: 20 })), mod: v.opt(v.str({ max: 60 })) }), { max: 60 }),
  exp: v.int({ min: 0, max: 1000000 }),
  resources: v.obj(Object.fromEntries(RES.map((k) => [k, resObj])), { partial: true }),
  abilities: v.arr(abilitySchema, { max: 60 }),
  traits: v.arr(v.str({ min: 1, max: 80 }), { max: 40 }),
  maxBurden: v.int({ min: 0, max: 999 }),
  armor: v.int({ min: 0, max: 99 }),
};
export const sheetPartial = v.obj(sheetFields, { partial: true });

const DERIVED_KEYS = ['HP', 'Mana', 'RP', 'AP', 'Evasion', 'Guard', 'Save', 'Initiative', 'Potency', 'Speed'];

export function basicAbilities(main, derived, armor = 0) { return basicMoves({ main, derived, armor }); }

export function defaultSheet(o = {}) {
  const main = { Power: 2, Focus: 2, Agility: 2, Toughness: 2, ...(o.main || {}) };
  const derived = { HP: 20, Mana: 4, RP: 4, AP: 4, Evasion: 10, Guard: 0, Save: 0, Initiative: 0, Potency: 10, Speed: 20, ...(o.derived || {}) };
  const sheet = {
    line: '', sub: { Fitness: 2, Cunning: 2, Reason: 2, Awareness: 2, Presence: 2 }, classes: [], bt: [], skills: {}, inv: [],
    exp: 0, expG: 0, ip: 0, ipG: 0, awards: [], traits: [], maxBurden: 10, src: '',
    ...o, main, derived,
  };
  sheet.resources = o.resources && Object.keys(o.resources).length === 5 ? o.resources : {
    hp: { cur: derived.HP, max: derived.HP }, mana: { cur: derived.Mana, max: derived.Mana }, rp: { cur: derived.RP, max: derived.RP },
    ap: { cur: derived.AP, max: derived.AP }, shield: { cur: 0, max: 0 },
  };
  sheet.abilities = o.abilities && o.abilities.length ? o.abilities : basicAbilities(main, derived);
  return sheet;
}

// Row -> API shape. `saves` is computed from game memberships by the caller.
export function charOut(row, saves, worldLoc) {
  const d = parseJson(row.data, {});
  return {
    id: row.id, ownerId: row.owner_id, name: row.name, ...d, vault: row.vault || null,
    saves: saves || [{ name: 'Master sheet', where: 'Not in a campaign yet' }],
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
    // v0.3.5: alive or fallen, and where the character is (or fell). The server sets these; nothing a client sends in the sheet can.
    lifeStatus: row.life_status === 'dead' ? 'dead' : 'alive', diedAt: row.died_at ? iso(row.died_at) : null, deathCause: row.death_cause || '', deathLocation: row.life_status === 'dead' ? { regionId: row.death_region_id || null, locationLabel: row.death_location_label || '' } : null, showMemorial: row.show_memorial !== 0,
    // Where the character last shared from its sheet. worldLoc (app.worldLoc) scrubs a place that staff have since covered with fog.
    worldLocation: worldLoc ? worldLoc(row) : { regionId: row.world_region_id || null, locationLabel: row.world_location_label || '', x: row.world_x ?? null, y: row.world_y ?? null, note: row.world_status_note || '', sharedAt: row.world_updated_at ? iso(row.world_updated_at) : null, visibility: row.world_visibility || 'private', shrouded: false },
  };
}
export function charData(sheet) { const { name, ...rest } = sheet; return jstr(rest); }

// ---- .aschar import (format "angelssword-character", version 1), mapped like the prototype ----
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const num = (o) => Object.fromEntries(Object.entries(o || {}).slice(0, 12).map(([k, val]) => [cap(String(k)).slice(0, 20), Math.max(0, Math.min(99, Math.round(+val) || 0))]));
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+n) || 0));

// The official builder wraps the character in an envelope with its own bookkeeping (`exportedAt`, `app`, and whatever it adds next).
// The envelope is read leniently: only format, version and character are used, anything else is ignored and never stored.
// The character itself is still picked field by field in mapAschar, and the request body around `file` stays strict.
export const importSchema = v.obj({
  file: v.obj({ format: v.str({ max: 40 }), version: v.int({ min: 0, max: 1000 }), character: v.json({ maxBytes: 900000 }) }, { strict: false }),
});

export function mapAschar(file) {
  if (file.format !== 'angelssword-character') throw new ApiError(400, 'validation_failed', 'This is not a character file from the official builder.', [{ field: 'file.format', message: 'must be "angelssword-character"' }]);
  if (file.version !== 1) throw new ApiError(400, 'validation_failed', `This file is version ${file.version}. Only version 1 can be imported.`, [{ field: 'file.version', message: 'must be 1' }]);
  const c = file.character;
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new ApiError(400, 'validation_failed', 'The character file has no character.', [{ field: 'file.character', message: 'must be an object' }]);
  const ds = c.derivedStats && typeof c.derivedStats === 'object' ? c.derivedStats : {};
  const line = [c.race && c.race.primaryRaceName, c.race && c.race.ancestryName].filter(Boolean).map((s) => String(s).slice(0, 30)).join(' · ') || 'Unknown race';
  const derived = {
    HP: clamp(ds.hp, 0, 999), Mana: clamp(ds.mana, 0, 999), RP: clamp(ds.rp, 0, 999), AP: clamp(ds.ap, 0, 999), Evasion: clamp(ds.evasion, 0, 999),
    Guard: clamp(ds.guard, 0, 999), Save: clamp(ds.savebonus, 0, 999), Initiative: clamp(ds.initiative, 0, 999), Potency: clamp(ds.potency, 0, 999), Speed: clamp(ds.speed, 0, 999),
  };
  const sheet = {
    name: String(c.name || 'Unnamed').trim().slice(0, 60) || 'Unnamed',
    line,
    main: num(c.effectiveMainStats || c.mainStats),
    sub: num(c.effectiveSubStats || c.subStats),
    derived,
    classes: (Array.isArray(c.classes) ? c.classes : []).slice(0, 12).map((k) => [String((k && k.name) || 'Class').slice(0, 40), clamp(k && k.levels, 0, 20)]),
    bt: (Array.isArray(c.breakthroughs) ? c.breakthroughs : []).slice(0, 30).map((b) => String((b && b.name) || 'Breakthrough').slice(0, 60)),
    skills: Object.fromEntries(Object.entries(c.skills && typeof c.skills === 'object' ? c.skills : {}).slice(0, 30).map(([k, val]) => [String(k).slice(0, 30), clamp(val && val.points, 0, 99)])),
    inv: (Array.isArray(c.inventory) ? c.inventory : []).slice(0, 40).map((i) => ({ name: String((i && i.name) || 'Item').slice(0, 50), qty: clamp(i && i.qty, 1, 999) || 1, burden: 0 })),
    exp: clamp(c.resources && c.resources.classExp, 0, 1000000),
    src: 'Imported from the official builder',
  };
  const vault = c.vaultId ? String(c.vaultId).slice(0, 80) : null;
  return { sheet, vault };
}

export const newCharId = () => newId('chr');
export { DERIVED_KEYS };
