// rules/homebrew-v2.js: the structured homebrew rules, shared by the browser and the server (the server imports this same file).
// Pure functions only: no DOM, no database, no imports. Everything here follows the decisions recorded in docs/DECISIONS.md.
//
//   Kinds        Race, Class, Breakthrough, Monster, NPC, Equipment, Prop
//   Vocabulary   keywords, ranges, damage types, weapon groups, prop types: pick an official value or type your own
//   Abilities    one shape for every kind; compiled into the sheet's ability record so the table can make a macro from it
//   Classes      the official 8-level track; Heart (Lv 5) and Soul (Lv 7) offer only the stats the maker ticked
//   NPCs         playable races and classes, up to 8 levels per class and 20 class levels in all; class abilities come from the levels
//   Props        a template's contents are only the starting stock; every placed copy keeps its own contents

export const HB_KINDS_V2 = ['Race', 'Class', 'Breakthrough', 'Monster', 'NPC', 'Equipment', 'Prop'];
export const MAIN_STATS = ['Focus', 'Power', 'Agility', 'Toughness'];
export const SUB_STATS = ['Fitness', 'Cunning', 'Reason', 'Awareness', 'Presence'];
export const TOKEN_SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];
export { PROP_KINDS } from './homebrew.js';   // one list (rules/homebrew.js)
export const RESOURCES = ['mana', 'ap', 'rp'];

/** Kinds that may have token art (and a token size). Race, Class and Equipment take an image but never make a token. */
export const TOKEN_KINDS = ['Monster', 'NPC'];
/** Kinds whose image is placed on the Props layer (never as a token). Equipment only when the maker allows scattering. */

export const RULES = { maxClassLevel: 8, maxTotalClassLevels: 20, heartLevel: 5, soulLevel: 7, skillLevel: 3, unlockExp: { 1: 100, 2: 200, 3: 300 }, levelExp: 100 };

/** The class track every official class follows (all 188 in data pack 0.13.3). */
export const CLASS_TRACK = [
  { level: 1, kind: 'key ability' }, { level: 2, kind: 'ability' }, { level: 3, kind: 'skills' }, { level: 4, kind: 'ability' },
  { level: 5, kind: 'heart' }, { level: 6, kind: 'ability' }, { level: 7, kind: 'soul' }, { level: 8, kind: 'ultimate' },
];

/** Main-race stat bonuses an ancestry must follow. Human lets the player choose (null). Homebrew main races pass their own pair. */
export const OFFICIAL_RACE_BONUS = { Chimera: ['Toughness', 'Awareness'], Demon: ['Power', 'Reason'], Fae: ['Agility', 'Cunning'], Human: [null, null], Youkai: ['Focus', 'Presence'] };

// ---------------------------------------------------------------- vocabulary: official value or the maker's own

const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');
const same = (a, b) => norm(a).toLowerCase() === norm(b).toLowerCase();

/** One value checked against an official list. An official match is returned in the list's own spelling. */
export function classify(value, official) {
  const v = norm(value);
  const hit = (official || []).find((o) => same(o, v));
  return { value: hit || v, official: !!hit };
}

/** A comma list (or array) of keywords, each tagged official or custom, without repeats. */
export function classifyKeywords(raw, official) {
  const list = Array.isArray(raw) ? raw : String(raw ?? '').split(',');
  const out = []; const seen = new Set();
  for (const k of list) {
    const c = classify(k, official); if (!c.value) continue;
    const key = c.value.toLowerCase(); if (seen.has(key)) continue;
    seen.add(key); out.push(c);
  }
  return out;
}

const RANGE_KIND = { self: 'self', touch: 'touch', sight: 'sight', 'melee weapon range': 'weapon', 'ranged weapon range': 'weapon', 'weapon range': 'weapon', special: 'special', unlimited: 'unlimited' };
/**
 * A range as typed. Official words and plain distances are understood ("35 ft", "35ft", "35ft." all read as 35 feet);
 * anything else is kept as text. `measurable` is true when the table's measure tool can show it.
 */
export function parseRange(text, officialRanges = []) {
  const t = norm(text).replace(/\.$/, '');
  if (!t) return { text: '', kind: 'none', feet: null, official: false, measurable: false };
  const m = /^(\d{1,5})\s?ft$/i.exec(t);
  if (m) { const feet = Number(m[1]); const txt = `${feet}ft`; return { text: txt, kind: 'distance', feet, official: officialRanges.some((o) => same(o, txt)), measurable: true }; }
  const k = RANGE_KIND[t.toLowerCase()];
  const c = classify(t, officialRanges);
  if (k) return { text: c.value, kind: k, feet: k === 'touch' ? 5 : null, official: true, measurable: k === 'touch' };
  return { text: t, kind: 'custom', feet: null, official: false, measurable: false };
}

// ---------------------------------------------------------------- stat bonus lines (rulebook wording, written for the maker)

const orList = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);
/** "You gain +1 Fitness." for one choice, "You gain +1 to Presence or Cunning." for several, as the official classes word it. */
export function statBonusLine(stats) {
  const s = (stats || []).filter(Boolean);
  if (!s.length) return '';
  return s.length === 1 ? `You gain +1 ${s[0]}.` : `You gain +1 to ${orList(s)}.`;
}

/**
 * The stat bonuses an ancestry follows: always its main race's, never its own. `homebrewRaces` maps a homebrew main race's
 * name to its [main, sub] pair. Returns { main, sub, choice } where choice is true for a Human-style "your choice".
 */
export function ancestryBonuses(parent, homebrewRaces = {}) {
  const pair = OFFICIAL_RACE_BONUS[parent] || homebrewRaces[parent];
  if (!pair) return null;
  return { main: pair[0], sub: pair[1], choice: pair[0] == null, homebrew: !OFFICIAL_RACE_BONUS[parent] };
}

// ---------------------------------------------------------------- dice: built only from parts the server's strict parser accepts

/** Joins terms into a formula for server/dice.js: the first term is a die, zero terms are dropped, signs are explicit. */
export function formula(terms) {
  let out = '';
  for (const t of terms) {
    if (t == null) continue;
    if (typeof t === 'string') { if (!t) continue; out += out ? (/^[+-]/.test(t) ? t : `+${t}`) : t.replace(/^\+/, ''); continue; }
    const n = Math.trunc(Number(t)); if (!n) continue;
    out += n < 0 ? `-${-n}` : out ? `+${n}` : `${n}`;
  }
  return out;
}

const statOf = (main, k) => (main && Number.isFinite(+main[k]) ? +main[k] : 2);
/** The basic attacks for a set of main stats. Must stay equal to server/basics.js (a test checks it). */
export function basicAttacks(main) {
  const F = statOf(main, 'Focus'), P = statOf(main, 'Power');
  const heavy = { dice: `1d20+${F}`, dmg: `4d6+${P * 2}`, dmg2: `5d6+${P * 2}`, times: 1 };
  return {
    light: { dice: `1d20+${F}`, dmg: `2d4+${P}`, times: 1 },
    heavy,
    double: { ...heavy, times: 2 },
    precise: { dice: `1d20+${F * 2}`, dmg: `2d4+${P}`, times: 1 },
  };
}
export const BASIC_ATTACKS = ['light', 'heavy', 'precise', 'double'];
const STAT_REF = { Focus: (m) => statOf(m, 'Focus'), 'Focus x 2': (m) => statOf(m, 'Focus') * 2, Power: (m) => statOf(m, 'Power'), 'Power x 2': (m) => statOf(m, 'Power') * 2, Agility: (m) => statOf(m, 'Agility'), Toughness: (m) => statOf(m, 'Toughness'), Nothing: () => 0 };
export const STAT_REFS = Object.keys(STAT_REF);
const DICE_RE = /^([1-9]\d?)?d(4|6|8|10|12|20|100)$/i;

/**
 * What an ability rolls, worked out from the character's CURRENT main stats (so a level-up never leaves a macro stale).
 * roll: { type: 'none', say }
 *     | { type: 'basic', attack: 'light'|'heavy'|'precise'|'double', extraAcc, extraDmg, damageType }
 *     | { type: 'custom', toHit: bool, hitStat, hitBonus, count, die, dmgStat, dmgBonus, damageType, times }
 * Returns the fields the table's /abilities/use route reads: dice, dmg, dmg2, times, say, mod.
 */
export function resolveRoll(roll, main) {
  const r = roll || { type: 'none' };
  if (r.type === 'basic') {
    const b = basicAttacks(main)[r.attack]; if (!b) return { dice: '', times: 1, say: '', mod: '' };
    const extra = String(r.extraDmg || '').replace(/\s/g, '');
    const acc = Math.trunc(Number(r.extraAcc) || 0);
    const out = { dice: formula([b.dice, acc]), dmg: formula([b.dmg, extra]), times: b.times, mod: `${r.attack[0].toUpperCase()}${r.attack.slice(1)} attack${acc ? ` ${acc > 0 ? '+' : ''}${acc} accuracy` : ''}${extra ? `, +${extra.replace(/^\+/, '')} damage` : ''}${r.damageType ? ` (${r.damageType})` : ''}` };
    if (b.dmg2) out.dmg2 = formula([b.dmg2, extra]);
    return out;
  }
  if (r.type === 'custom') {
    const count = Math.max(0, Math.trunc(Number(r.count) || 0)); const die = String(r.die || '').replace(/^d/i, '');
    const hit = r.toHit === false ? '' : formula(['1d20', (STAT_REF[r.hitStat] || STAT_REF.Nothing)(main), Math.trunc(Number(r.hitBonus) || 0)]);
    const dmg = count ? formula([`${count}d${die}`, (STAT_REF[r.dmgStat] || STAT_REF.Nothing)(main), Math.trunc(Number(r.dmgBonus) || 0)]) : '';
    const times = Math.min(4, Math.max(1, Math.trunc(Number(r.times) || 1)));
    return { dice: hit, dmg, times, mod: `${hit ? `1d20 + ${r.hitStat || 'Nothing'}${Number(r.hitBonus) ? ` ${r.hitBonus > 0 ? '+' : ''}${r.hitBonus}` : ''}` : 'no roll to hit'}${dmg ? `, ${count}d${die} + ${r.dmgStat || 'Nothing'}${Number(r.dmgBonus) ? ` ${r.dmgBonus > 0 ? '+' : ''}${r.dmgBonus}` : ''}${r.damageType ? ` ${r.damageType}` : ''}` : ''}` };
  }
  return { dice: '', times: 1, say: norm(r.say), mod: 'No roll' };
}

/**
 * A homebrew ability as the builders save it -> the sheet's ability record (server/characters.js abilitySchema, plus the
 * new optional fields range, keywords, damageType, effect, requirement and roll). The record keeps the structured roll;
 * the table resolves it against the character's stats each time it is shown or used (see resolveSheetAbility).
 */
export function compileAbility(ab, { group = 'Homebrew', idPrefix = 'hb' } = {}) {
  const costs = RESOURCES.map((k) => [k, Math.max(0, Math.trunc(Number((ab.cost || {})[k]) || 0))]).filter(([, n]) => n > 0);
  const slug = norm(ab.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'ability';
  return {
    id: ab.id || `${idPrefix}-${slug}`, name: norm(ab.name).slice(0, 80) || 'Unnamed ability', group,
    dice: '', mod: '', costs, ...(ab.choosePay && costs.length > 1 ? { choice: true } : {}),
    range: norm(ab.range), keywords: (ab.keywords || []).map(norm).filter(Boolean),
    damageType: norm((ab.roll || {}).damageType), effect: String(ab.effect ?? ''), requirement: norm(ab.requirement),
    roll: ab.roll || { type: 'none', say: '' },
  };
}

/** Fills dice, dmg, dmg2, times, say and mod on a stored record from the character's current main stats. Records without a roll pass through. */
export function resolveSheetAbility(rec, main) {
  if (!rec || !rec.roll) return rec;
  const r = resolveRoll(rec.roll, main);
  const out = { ...rec, dice: r.dice || '', mod: r.mod || '' };
  if (r.dmg) out.dmg = r.dmg; else delete out.dmg;
  if (r.dmg2) out.dmg2 = r.dmg2; else delete out.dmg2;
  if (r.times > 1) out.times = r.times; else delete out.times;
  if (r.say) out.say = r.say;
  return out;
}

// ---------------------------------------------------------------- validation (the server repeats every check; the browser shows them early)

/**
 * Checks one ability. Errors block a save; warnings never do (a custom range or keyword is allowed, only flagged).
 * `parseDice` is server/dice.js parseFormula on the server, or omitted in the browser (a cheaper shape check is used).
 */
export function checkAbility(ab, { keywords = [], ranges = [], parseDice = null, field = 'ability' } = {}) {
  const errors = []; const warnings = []; const e = (f, m) => errors.push({ field: `${field}.${f}`, message: m }); const w = (f, m) => warnings.push({ field: `${field}.${f}`, message: m });
  if (!norm(ab.name)) e('name', 'needs a name');
  for (const k of RESOURCES) { const v = (ab.cost || {})[k]; if (v !== undefined && v !== '' && (!Number.isInteger(Number(v)) || Number(v) < 0 || Number(v) > 99)) e(`cost.${k}`, 'must be a whole number from 0 to 99'); }
  const r = ab.roll || { type: 'none' };
  if (!['none', 'basic', 'custom'].includes(r.type)) e('roll.type', 'must be none, basic or custom');
  if (r.type === 'basic' && !BASIC_ATTACKS.includes(r.attack)) e('roll.attack', 'must be light, heavy, precise or double');
  if (r.type === 'basic' && r.extraDmg && !/^\+?\s*([1-9]\d?)?d(4|6|8|10|12|20)(\s*[+-]\s*\d{1,3})?$|^\+?\s*\d{1,3}$/i.test(String(r.extraDmg).trim())) e('roll.extraDmg', 'must be dice like 1d6, or a number');
  if (r.type === 'custom') {
    if (!DICE_RE.test(`${r.count || ''}d${String(r.die || '').replace(/^d/i, '')}`) && Number(r.count) !== 0) e('roll.die', 'must be 1 to 99 dice of d4, d6, d8, d10, d12, d20 or d100');
    if (r.hitStat && !STAT_REF[r.hitStat]) e('roll.hitStat', 'is not a stat the macro can read');
    if (r.dmgStat && !STAT_REF[r.dmgStat]) e('roll.dmgStat', 'is not a stat the macro can read');
    if (r.toHit === false && !Number(r.count)) e('roll', 'rolls nothing: add a roll to hit or damage dice, or choose No roll');
  }
  if (!errors.length && r.type !== 'none') {
    const res = resolveRoll(r, { Focus: 9, Power: 9, Agility: 9, Toughness: 9 });   // the largest stats a character can have
    for (const [k, f] of [['dice', res.dice], ['dmg', res.dmg], ['dmg2', res.dmg2]]) {
      if (!f) continue;
      if (parseDice) { try { parseDice(f); } catch (err) { e(`roll.${k}`, `the server cannot roll "${f}": ${err.message}`); } }
      else if (!/^[0-9d+\-]+$/i.test(f) || f.length > 60) e(`roll.${k}`, `"${f}" is not a formula the server accepts`);
    }
  }
  const rg = parseRange(ab.range, ranges);
  if (rg.kind === 'custom') w('range', 'is your own: kept as text, the measure tool cannot show it');
  for (const k of classifyKeywords(ab.keywords, keywords)) if (!k.official && !norm((ab.keywordNotes || {})[k.value])) e('keywords', `"${k.value}" is your own keyword: add one line saying what it does`);
  return { errors, warnings };
}

/** Class levels for an NPC (or a player): each 1..8, 20 in all, no class twice. classes: [{ name, level, source }]. */
export function checkClassLevels(classes) {
  const errors = []; const seen = new Set(); let total = 0;
  (classes || []).forEach((c, i) => {
    const lv = Number(c.level);
    if (!norm(c.name)) errors.push({ field: `classes.${i}.name`, message: 'choose a class' });
    if (!Number.isInteger(lv) || lv < 1 || lv > RULES.maxClassLevel) errors.push({ field: `classes.${i}.level`, message: `must be 1 to ${RULES.maxClassLevel}` });
    const key = `${c.source || 'compendium'}:${norm(c.name).toLowerCase()}`;
    if (seen.has(key)) errors.push({ field: `classes.${i}.name`, message: 'is already in the list' });
    seen.add(key); total += Number.isFinite(lv) ? lv : 0;
  });
  if (total > RULES.maxTotalClassLevels) errors.push({ field: 'classes', message: `${total} class levels: at most ${RULES.maxTotalClassLevels} before Ascension and the Skybound Trials` });
  return { errors, total };
}

/**
 * What a class gives up to a level, in track order. `track` is the class's own levels: an official class_progression entry's
 * `levels`, or a homebrew class's 8 levels ({ level, kind, name?, text?, stats? }).
 */
export function classGainsUpTo(track, level) {
  const lv = Math.min(RULES.maxClassLevel, Math.max(0, Math.trunc(Number(level) || 0)));
  return (track || []).filter((t) => t.level <= lv).sort((a, b) => a.level - b.level);
}

/** Every ability an NPC's classes give at their current levels. classes: [{ name, level, source, track }]. Lowering a level removes them again. */
export function npcClassAbilities(classes) {
  const out = [];
  for (const c of classes || []) {
    for (const g of classGainsUpTo(c.track, c.level)) {
      if (!['key ability', 'ability', 'ultimate'].includes(g.kind)) continue;
      out.push({ className: c.name, source: c.source || 'compendium', level: g.level, kind: g.kind, name: g.name || `${c.name} level ${g.level} ${g.kind}`, ref: g.id || g.indexId || null, passive: g.kind === 'key ability' });
    }
  }
  return out;
}

/** The Heart and Soul picks an NPC (or player) owes: one per class that has reached level 5 and level 7. */
export function statPicksOwed(classes) {
  const out = [];
  for (const c of classes || []) {
    if (Number(c.level) >= RULES.heartLevel) out.push({ className: c.name, level: RULES.heartLevel, kind: 'heart', options: (c.heart && c.heart.length) ? c.heart : SUB_STATS });
    if (Number(c.level) >= RULES.soulLevel) out.push({ className: c.name, level: RULES.soulLevel, kind: 'soul', options: (c.soul && c.soul.length) ? c.soul : MAIN_STATS });
  }
  return out;
}

/** A homebrew class's 8 levels: fixed kinds, editable content. Rejects a track that moves or drops a level. */
export function checkClassTrack(levels) {
  const errors = [];
  const byLv = new Map((levels || []).map((l) => [Number(l.level), l]));
  for (const t of CLASS_TRACK) {
    const l = byLv.get(t.level);
    if (!l) { errors.push({ field: `levels.${t.level}`, message: `level ${t.level} (${t.kind}) is missing` }); continue; }
    if (l.kind !== t.kind) errors.push({ field: `levels.${t.level}.kind`, message: `level ${t.level} is always ${t.kind}` });
    if (t.kind === 'heart' && !(l.stats || []).filter((s) => SUB_STATS.includes(s)).length) errors.push({ field: `levels.${t.level}.stats`, message: 'tick at least one sub stat' });
    if (t.kind === 'soul' && !(l.stats || []).filter((s) => MAIN_STATS.includes(s)).length) errors.push({ field: `levels.${t.level}.stats`, message: 'tick at least one main stat' });
    if (t.kind === 'skills' && !(l.skills || []).length) errors.push({ field: `levels.${t.level}.skills`, message: 'tick at least one skill' });
    if (['key ability', 'ability', 'ultimate'].includes(t.kind) && !norm(l.name)) errors.push({ field: `levels.${t.level}.name`, message: 'needs a name' });
  }
  if (byLv.size > CLASS_TRACK.length) errors.push({ field: 'levels', message: 'a class has 8 levels' });
  return { errors };
}

// ---------------------------------------------------------------- props: placed copies and container loot

const clone = (x) => JSON.parse(JSON.stringify(x));
/** A new placed copy of a prop entry. Its contents start as the entry's starting stock and belong to this copy only. */
export function placeProp(entry, { id, sceneId, x, y, rotation = 0 } = {}) {
  return { id, propId: entry.id, sceneId, x, y, rotation, w: entry.width || 5, h: entry.depth || 5, hidden: !!entry.startsHidden, locked: !!entry.locked,
    state: 'closed', contents: clone(entry.contents || []), loot: [], log: [] };
}
const contentsKey = (list) => JSON.stringify((list || []).map((i) => [i.source || 'compendium', i.itemId || i.name, Number(i.qty) || 1, (i.mods || []).slice().sort()]));
/** True when a copy's contents differ from its entry's starting stock (the GM sees a mark on the map). */
export const isEdited = (copy, entry) => contentsKey(copy.contents) !== contentsKey(entry.contents);
/** GM edit of one copy (planning, or play before or after opening). Never touches the entry or other copies. */
export function setCopyContents(copy, contents) { return { ...copy, contents: clone(contents || []) }; }
export function resetCopyContents(copy, entry) { return { ...copy, contents: clone(entry.contents || []) }; }

/**
 * A player opens a container. The contents move into a private loot list that only the opener (and the GM) sees.
 * Returns { copy, loot } or throws an Error with a reason.
 */
export function openContainer(copy, { characterId, at = Date.now() } = {}) {
  if (copy.hidden) throw new Error('That is not there.');
  if (copy.locked) throw new Error('It is locked.');
  if (copy.state === 'opened' && !copy.contents.length) throw new Error('It is empty.');
  const loot = copy.contents.map((it, i) => ({ key: `${copy.id}:${at}:${i}`, item: it, openedBy: characterId, status: 'private' }));
  return { copy: { ...copy, state: 'opened', contents: [], loot: [...copy.loot, ...loot], log: [...copy.log, { at, by: characterId, did: 'opened', n: loot.length }] }, loot };
}
/**
 * The opener's choice for one item: 'take' (into their inventory) or 'show' (posted to the party's chat; fastest click claims it).
 * Only the opener may decide; only a shown item may be claimed, once.
 */
export function decideLoot(copy, key, { characterId, choice }) {
  const i = copy.loot.findIndex((l) => l.key === key); if (i < 0) throw new Error('No such item.');
  const l = copy.loot[i];
  if (choice === 'take' || choice === 'show') {
    if (l.status !== 'private') throw new Error('That item is already decided.');
    if (l.openedBy !== characterId) throw new Error('Only the one who opened it can decide.');
    const next = choice === 'take' ? { ...l, status: 'taken', takenBy: characterId } : { ...l, status: 'shown' };
    return { ...copy, loot: copy.loot.map((x, j) => (j === i ? next : x)) };
  }
  if (choice === 'claim') {
    if (l.status !== 'shown') throw new Error(l.status === 'taken' ? 'Someone already took it.' : 'That item has not been shown to the party.');
    return { ...copy, loot: copy.loot.map((x, j) => (j === i ? { ...l, status: 'taken', takenBy: characterId } : x)) };
  }
  throw new Error('Choose take, show or claim.');
}
/** What a viewer may see of a copy's loot: the opener sees their private items; the party sees shown and taken items; the GM sees all. */
export function lootFor(copy, viewer) {
  if (viewer.role === 'gm') return copy.loot;
  return copy.loot.filter((l) => l.status !== 'private' || l.openedBy === viewer.characterId);
}

// ---------------------------------------------------------------- reach and gathering (decisions D5, D17, D18, D19)

/** Reach is set per prop: 5ft (default), 10ft or anywhere on the map. Distance is measured centre to centre, in feet. */
export const REACH = { '5ft': 5, '10ft': 10, anywhere: Infinity };
export function withinReach(copy, token, reach = '5ft', feetPerUnit = 5) {
  const limit = REACH[reach] ?? 5; if (limit === Infinity) return true;
  const cx = copy.x + (copy.w || 5) / feetPerUnit / 2, cy = copy.y + (copy.h || 5) / feetPerUnit / 2;
  const halfW = (copy.w || 5) / 2, halfH = (copy.h || 5) / 2;   // reach counts from the prop's edge, not its middle
  const dx = Math.max(0, Math.abs(token.x - cx) * feetPerUnit - halfW), dy = Math.max(0, Math.abs(token.y - cy) * feetPerUnit - halfH);
  return Math.max(dx, dy) <= limit;
}

/**
 * A character gathers from a gathering spot. The GM set who may gather ('class' | 'check' | 'either'), the matching classes,
 * an optional tool that must be in the gatherer's inventory, and how many uses (1 by default; null = until the GM refills).
 * The materials go straight into the gatherer's inventory (D18): no Take or Show party step.
 * Returns { copy, items } or throws an Error with the reason.
 */
export function gatherFrom(copy, { characterId, classes = [], inventory = [], checkPassed = false } = {}) {
  const g = copy.gather || {}; const who = g.who || 'either';
  if (copy.hidden) throw new Error('That is not there.');
  if (copy.usesLeft === 0) throw new Error('Nothing is left to gather.');
  if (g.tool && !inventory.some((i) => same(i.name, g.tool))) throw new Error(`You need a ${g.tool}.`);
  const hasClass = (g.classes || []).some((c) => classes.some((k) => same(k, c)));
  const ok = who === 'class' ? hasClass : who === 'check' ? checkPassed : hasClass || checkPassed;
  if (!ok) throw new Error(who === 'class' ? `Only a ${orList(g.classes || [])} can gather here.` : 'The check was not passed.');
  const items = clone(copy.contents || []);
  const usesLeft = copy.usesLeft == null ? null : copy.usesLeft - 1;
  return { copy: { ...copy, usesLeft, contents: usesLeft === 0 ? [] : copy.contents, log: [...(copy.log || []), { by: characterId, did: 'gathered', n: items.length }] }, items };
}

// ---------------------------------------------------------------- compendium (the merger: docs/LEAD-COMPENDIUM-MERGER.md)

/** The compendium's categories, in rail order. Each lists the homebrew kind it holds and which ones the GM can place at the table. */
export const COMPENDIUM_CATEGORIES = [
  { id: 'monsters', label: 'Monsters', kind: 'Monster', place: 'token' },
  { id: 'npcs', label: 'NPCs', kind: 'NPC', place: 'token' },
  { id: 'races', label: 'Races', kind: 'Race', place: null },
  { id: 'classes', label: 'Classes', kind: 'Class', place: null },
  { id: 'breakthroughs', label: 'Breakthroughs', kind: 'Breakthrough', place: null },
  { id: 'equipment', label: 'Equipment', kind: 'Equipment', place: 'shop' },
  { id: 'props', label: 'Props', kind: 'Prop', place: 'props' },
];
export const categoryOf = (kind) => COMPENDIUM_CATEGORIES.find((c) => c.kind === kind) || null;

const REGION_RULES = [['Astra Line', /astra/i], ['Northi', /northi|mount|merlin/i], ['Westria', /westria/i], ['Sorthen', /sorthen|swamp|bayou|marlone/i], ['Easter', /easter|forest|\bwoods?\b/i], ['Axias', /axias|mothergreen|lake/i], ['Kirara', /kirara|bamboo/i]];
/**
 * A region suggested from a monster's official habitat text, for staff to confirm (never applied without them).
 * Returns a region name, 'Anywhere', or null when nothing matches (staff tag those by hand).
 */
export function regionFromHabitat(text) {
  const t = String(text || '');
  for (const [name, re] of REGION_RULES) if (re.test(t)) return name;
  if (/anywhere|many places/i.test(t)) return 'Anywhere';
  return null;
}

/** Fields only the entry's maker (and staff reviewing it) may see. Removed for friends, for the table and for players. */
export const PRIVATE_FIELDS = ['secret', 'gmNote', 'sharedWith', 'gameId', 'reviewNote', 'submissionId'];
/**
 * An entry as a viewer at a table may read it. The GM gets everything of their own; players and spectators get
 * a read-only copy without private fields, with `canPlace` false. Never send the private fields and rely on the browser to hide them.
 */
export function entryForTable(entry, { role }) {
  const out = { ...entry };
  if (role !== 'gm') for (const k of PRIVATE_FIELDS) delete out[k];
  out.canPlace = role === 'gm' && !!(categoryOf(entry.kind) || {}).place;
  out.readOnly = role !== 'gm';
  return out;
}
