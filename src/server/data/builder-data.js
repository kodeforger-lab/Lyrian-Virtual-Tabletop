// Structure, names, costs and numbers for the character builder, mirrored from the official builder's seven steps.
// Lore, ability text and other long official wording is NOT stored here. It lives in server/data/official/ (a word-for-word copy of the Lyrian
// data pack, see docs/OFFICIAL-DATA.md) and the cards show it from there. Where a piece is missing the card keeps the old note.
// Everything below is data the rules module (public/js/rules/build.js) reads.
import fs from 'node:fs';
import { official } from './official.js';
import { mergeItems, mergeBreakthroughs } from './builder-official.js';

const rows = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);

export const MAIN_STATS = ['Power', 'Focus', 'Agility', 'Toughness'];
export const SUB_STATS = ['Fitness', 'Cunning', 'Reason', 'Awareness', 'Presence'];
export const STAT_NOTES = {
  Power: 'Damage and maximum mana', Focus: 'Accuracy and potency', Agility: 'Evasion, RP and initiative', Toughness: 'HP, guard and saves',
  Fitness: 'Athletics, Riding', Cunning: 'Deception, Stealth, Roguecraft', Reason: 'Magic, History, Medicine and more', Awareness: 'Perception, Insight, Survival', Presence: 'Art, Intimidation, Negotiation',
};

// Numbers observed in the official builder. `verified` lists what was seen working; `unverified` lists what is assumed. Both ship to the client.
export const RULES = {
  mainTokens: [5, 4, 4, 3], subTokens: [5, 4, 3, 2, 1],
  btExp: 300, classExp: 1000, ipStart: 3, clim: 3000,
  unlock: { 1: 100, 2: 200, 3: 300 }, levelCost: 100, maxLevel: 8, totalLevels: 20, soulLevel: 7, skillLevel: 3,
  raceSkillPoints: 5, personalSkillPoints: 18, classSkillPoints: 5, expertisePerPoint: 2, maxSkill: 20,
  humanBonusExp: 100, slowStarterPenalty: 200, richParentsClim: 3000,
  derived: { HP: '20 + Toughness x 10', Mana: '6 + Power', RP: '2 + Agility', Evasion: '7 + Agility', Potency: '11 + Focus', Guard: 'Equipment + Toughness', Initiative: 'Agility', Save: 'Toughness', AP: '4', Speed: '20' },
  verified: ['Derived formulas', 'Budgets and tokens', 'Unlock costs at all three tiers', 'Level-up cost 100 at every tier (checked Lv 2 to Lv 8)', 'Lv 8 reads as mastered', 'Level 7 Soul grants +1 main stat'],
  unverified: ['20 total class levels before Ascension / Skybound Trials (stated by the site owner, not yet checked against the rulebook)', 'Breakthrough purchases after creation (level-ups spend granted EXP on classes only)', 'Fighter +5 HP at Lv 1 (other classes unchecked)', 'Personal skill points are 18 in every run seen', 'Max points per skill', 'Guard bonus from armor', 'Class skill lists at Lv 3', 'Item categories (derived from item type)', 'Early Ascension effect', 'Mirane content limits', 'Human-Chimera and Faerie-Chimera bonus stats (base race bonus is used)'],
};
export const CLASS_HP = { Fighter: 5 };

export const GAMES = [
  { id: 'lyrian', name: 'Lyrian Chronicles', blurb: 'The standard ruleset', icon: 'book' },
  { id: 'mirane', name: 'Mirane', blurb: 'Official canon campaign', icon: 'snow' },
  { id: 'miraneplus', name: 'Mirane+', blurb: 'New Game+', soon: true, icon: 'spark' },
];

const anc = (names, traits = {}) => names.split(',').map((n) => n.trim()).map((name) => ({ name, traits: traits[name] || [] }));
export const RACES = [
  { name: 'Chimera', main: 'Toughness', sub: 'Awareness', count: 20,
    ancestries: anc('Bearfolk, Bullfolk, Catfolk, Centaur, Cowfolk, Dogfolk, Harpy, Horse-Folk, Lamiafolk, Lizardfolk, Mothfolk, Phoenix, Pigfolk, Rabbitfolk, Ratfolk, Red Pandafolk, Sheepfolk, Slimefolk, Spiderfolk, Wolf-folk', { Bearfolk: ['Hibernate', 'Bear Shock', 'Bear Maul'] }) },
  { name: 'Demon', main: 'Power', sub: 'Reason', houseLabel: 'Demon House',
    houses: [
      { name: 'House Wi', ability: 'Presence Concealment' }, { name: 'House Lir', ability: 'Predict' }, { name: "House D'", ability: 'Mana Burst' },
      { name: 'House Ar', ability: "Mind's Eye" }, { name: 'House Lu', ability: 'Dense Mana' }, { name: 'House Ni', ability: 'Emergency Maneuvers' },
      { name: 'House Un', ability: 'Graceful Service' }, { name: 'House Vi', ability: 'First Response' }, { name: 'Houseless', ability: 'Instinct' },
      { name: 'Mixed House', ability: 'Two houses', two: true },
    ] },
  { name: 'Fae', main: 'Agility', sub: 'Cunning', count: 13,
    ancestries: anc('Anubis, Cait Sith, Cu Sith, Dryad, Dullahan, Gnome, High Fae, Pixie, Salamander, Selkie, Sylph, Unseelie, Willo Wisp') },
  { name: 'Human', choice: true, bonusExp: RULES.humanBonusExp, ancestries: [] },
  { name: 'Youkai', main: 'Focus', sub: 'Presence', count: 11,
    ancestries: anc('Ancient Marionette, Jiangshi, Kitsune, Nekomata, Nio, Oni, Raijin, Ryujin, Suryan, Tengu, Yuki-Onna') },
  { name: 'Special', special: true, ancestries: [],
    hybrids: [
      { name: 'Faerie-Chimera Hybrid', bases: ['Chimera', 'Fae'], cost: 200 },
      { name: 'Human-Chimera Hybrid', bases: ['Human', 'Chimera'], cost: 200, noBonusExp: true },
    ] },
];

// cost 0 = free. repeat: may be taken more than once. creation: creation only. races/ancestries: restriction. needs: other breakthroughs. check: cannot be verified in the builder (GM confirms).
const B = (name, cost, o = {}) => ({ name, cost, ...o });
export const BREAKTHROUGHS = [
  B("Divine's Chosen", 0, { pick: 'Which divine' }),
  B('Elixir Addict', 0, { check: 'Used 3 elixirs in one encounter' }),
  B('Light Armor Training', 25),
  B('Skill Training', 25, { repeat: true }),
  B('Weapon Training', 25, { repeat: true, pick: 'Weapon group' }),
  B('Bully', 50),
  B('Medium Armor Training', 50, { needs: ['Light Armor Training'] }),
  B('Light Sleeper', 75),
  B('Greatshield Training', 100, { check: 'Proficient with shields' }),
  B('Heavy Armor Training', 100, { needs: ['Light Armor Training', 'Medium Armor Training'] }),
  B('Language Training', 100, { repeat: true, pick: 'Language' }),
  B('Large Specimen', 100, { ancestries: ['Nio', 'Bullfolk', 'Bearfolk', 'Oni'], checkFor: { Oni: 'Oni must be male' } }),
  B('On the draw', 100, { effect: { Initiative: 1 } }),
  B('Organized Inventory', 100, { effect: { Burden: 1 } }),
  B('Speciality Weapon Training', 100, { repeat: true, pick: 'Weapon' }),
  B('Elemental Affinity', 150, { repeat: true, pick: 'Element' }),
  B('Fast Metabolism', 150),
  B('Wide Circuits I', 150, { effect: { Mana: 1 } }),
  B('Faerie-Chimera Hybrid (Race)', 200, { creation: true, auto: 'Faerie-Chimera Hybrid', races: ['Chimera', 'Fae'] }),
  B('Fearless', 200),
  B('Fight and Flight', 200, { races: ['Chimera'] }),
  B('Kit Expert', 200),
  B('Secondary Stat Training', 200, { repeat: true, pick: 'Sub stat', subPick: true }),
  B('The Unknown Paladin', 200, { needs: ["Divine's Chosen"] }),
  B('Third Eye', 200),
  B('Touched by Death', 200, { creation: true }),
  B('Curse of Vampirism', 300, { creation: true, grants: ['Vampire'] }),
  B('Divine Luck I', 300),
  B('Dual Personality', 300),
  B('Early Ascension', 300, { creation: true }),
  B('Rich Parents', 300, { creation: true, effect: { Clim: 3000 } }),
  B('Slow Starter', 300, { creation: true, effect: { ClassExp: -200 } }),
];

// Short rule-fact labels for the requirement line on a card; wording is ours, the rulebook stays the source of truth.
export const BT_REQ = {
  'Light Armor Training': '', 'Medium Armor Training': 'Needs Light Armor Training', 'Heavy Armor Training': 'Needs Light and Medium Armor Training',
  'Greatshield Training': 'Needs shield proficiency', 'Large Specimen': 'Nio, Bullfolk, Bearfolk or male Oni', 'Fight and Flight': 'Chimera only',
  'The Unknown Paladin': "Needs Divine's Chosen", 'Faerie-Chimera Hybrid (Race)': 'Creation only. Chimera or Fae', 'Elixir Addict': 'Used 3 elixirs in one encounter',
  'Touched by Death': 'Creation, or after HP drops below 0', 'Curse of Vampirism': 'Creation, or killed by a vampire', 'Early Ascension': 'Creation only', 'Rich Parents': 'Creation only', 'Slow Starter': 'Creation only',
};

export const SKILLS = {
  Fitness: ['Athletics', 'Riding'],
  Cunning: ['Deception', 'Roguecraft', 'Stealth'],
  Reason: ['Artifice', 'Appraise', 'Common Knowledge', 'Flight', 'History', 'Linguistics', 'Magic', 'Medicine', 'Religion'],
  Awareness: ['Animal Husbandry', 'Insight', 'Perception', 'Survival'],
  Presence: ['Art', 'Intimidation', 'Negotiation'],
};

export const WEAPON_GROUPS = ['Small Weapons', 'Polearms', 'Light Swords', 'Longsword', 'Dueling Weapons', 'Axes', 'Bludgeoning Weapons', 'Katana', 'Heavy Blades', 'Twinblade', 'Thrown', 'Set of Missiles', 'Bow', 'Crossbow', 'Musket', 'Sling'];
// Class unlock choices. Only Fighter was seen; other classes with choices appear here as they are checked against the official builder.
export const UNLOCK_PICKS = {
  Fighter: { title: 'Common weapon group', count: 5, options: WEAPON_GROUPS, skippable: true, grants: ['Light Armor', 'Medium Armor', 'Shields'] },
};

export const INTERLUDE = [
  { id: 'job', name: 'Job', effect: '+300 Clim', clim: 300 },
  { id: 'train', name: 'Train', effect: '+25 EXP', exp: 25 },
  { id: 'other', name: 'Other', effect: 'GM decides' },
];

export const ROLES = ['Striker', 'Defender', 'Healer', 'Support', 'Controller', 'Utility', 'Specialist', 'Artisan', 'Gatherer'];

// ------------------------------------------------------------------ classes + prerequisites
// A requirement is a list of clauses (all must hold). A clause is a list of atoms (any may hold).
// Atoms: 'c:Name' class mastered, 'c:*' any class mastered, 't2' any tier 2 class mastered, 'c2t2' two classes mastered with one tier 2,
// 'r:Name' race, ancestry or house, 'b:Name' breakthrough, 'x:Text' cannot be checked in the builder (GM confirms).
const OVERRIDE = {
  Acolyte: [["b:Divine's Chosen", 'r:Human']],
  Vampire: [['b:Curse of Vampirism']],
  Angelblooded: [['b:Angelblooded']],
  Abjurer: [['x:Arcane Barrier learned'], ['x:At least 1 damaging spell']],
  'Battle Mage': [['x:At least 1 spell'], ['x:Proficient in a melee weapon']],
  Spellblade: [['x:At least 1 spell'], ['x:One element mastered'], ['x:Proficient in 1 weapon']],
  Bard: [['c:Idol', 'x:5 skill points in Art (Singing), Art (Idol) or an instrument']],
  'Mist Veil Elegy': [['c:Idol', 'c:Bard', 'x:10 skill points in Art (Flute) with any class mastered']],
  Executor: [['c:*'], ['x:Any points in Acolyte']],
  Tactician: [['c:*'], ['x:5 skill points in History']],
  Thief: [['r:Rabbitfolk', 'x:Rogue mastered and the Decipher Magic ability']],
  Dragoon: [['c:Lancer'], ['x:10 points in Athletics (Jumping)', 'r:Jiangshi']],
  'Fae Knight': [['r:Fae'], ['c:*']],
  'Gun Paladin': [['r:Human'], ['c:Ranger']],
  'Sword Paladin': [['r:Human']],
  'Shield Paladin': [['r:Human'], ['x:Proficient with shields and medium or heavy armor']],
  'Shinigami Eyes': [['c:*'], ['b:Touched by Death'], ['x:At least 1 mystic eye slot open']],
  'Faerie Light Eyes': [['b:Mystic Eyes of Faerie Light'], ['x:At least 1 mystic eye slot open']],
  'Evil Eye': [['c:*'], ['x:At least 1 mystic eye slot open']],
  'Wave Palm Style': [['c:Cultivator', 'c:Martial Artist'], ['x:At least 1 mystic eye slot open']],
  'Mystic Eyes of Destruction': [['c:Evil Eye', 'x:Oni plus any tier 2 class mastered'], ['x:At least 1 mystic eye slot open']],
  'Mystic Eyes of Domination': [['c:Evil Eye', 'x:Demon plus any tier 2 class mastered'], ['x:At least 1 mystic eye slot open']],
  'Mystic Eyes of Petrification': [['c:Evil Eye', 'x:Lamiafolk plus any tier 2 class mastered'], ['x:At least 1 mystic eye slot open']],
  Trickster: [['c2t2']],
  Electromancer: [['c:*', 'x:Lightning element mastered']],
  Colossus: [['t2'], ['c:Adventurer', 'c:Fighter']],
  Assassin: [['c:Rogue', 'c:Culinarian'], ['t2']],
  'Death Knight': [['c:Armorsmith', 'c:Fighter'], ['t2']],
  Gravitect: [['c:Mage'], ['t2']],
  Graviturge: [['c:Mage', 'c:Sorcerer'], ['t2']],
  Aetherologist: [['c:Sorcerer', 'c:Mage'], ['t2']],
  'Phantom Thief': [['c:Thief'], ['c:Mage']],
  'Transcendent Lightning Style': [['c:Cultivator', 'c:Martial Artist'], ['t2']],
  Gunfu: [['c:Cultivator', 'c:Martial Artist'], ['c:Gunslinger']],
  'Sword Saint': [['c:Iai Style']],
  Wildheart: [['c:Animal Summoner']],
  Lancer: [['c:Cavalier', 'c:Adventurer', 'c:Fighter'], ['x:Proficient in polearms or lances']],
  Swashbuckler: [['c:Fighter', 'c:Rogue', 'c:Ranger', 'c:Cultivator', 'c:Adventurer', 'c:Maid', 'c:Forager'], ['x:Proficient in Light Swords']],
  Chronofighter: [['c:*'], ['x:Proficient in a melee weapon']],
  'Aurora Blade Style': [['c:*'], ['x:Proficient in light swords, longsword, katana or dueling weapon']],
  'Flash Star Blade Style': [['c:*'], ['x:Proficient in light swords, longsword, katana or dueling weapon']],
  'Earthcleaving Style': [['c:*'], ['x:Proficient in a two-handed melee weapon']],
  'Iai Style': [['c:*'], ['x:Proficient with Katana']],
  Peltast: [['c:*'], ['x:Proficient in throwing weapons']],
  'Seven Sorrows Sword Style': [['c:*'], ['x:Proficient in Katanas, Scythes, Heavy Blades or Small weapons']],
};

function listAtoms(list, names) {
  return list.split(/,\s*|\s+or\s+/i).map((t) => t.trim()).filter(Boolean).map((t) => {
    if (/^any(?: mastered)? class$/i.test(t) || /^at least 1 class$/i.test(t)) return 'c:*';
    const tier = t.match(/^any tier (\d)(?: class)?$/i);
    if (tier) return 't' + tier[1];
    const hit = names.get(t.toLowerCase());
    return hit ? 'c:' + hit : 'x:' + t + ' mastered';
  });
}
function parseSimple(text, names) {
  const s = text.replace(/[“”"]/g, '').replace(/\.(?=[A-Z])/g, '. ').trim();
  const out = [];
  for (const sent of s.split(/\.\s+|\.$/).map((x) => x.trim()).filter(Boolean)) {
    const parts = sent.split(/,\s+(?=any |must |proficient |Proficient |[0-9])|\s+plus\s+|\s+and\s+(?=one |any |[a-z]+ mastered)/);
    for (const part of parts) {
      const m = part.match(/^(.+?) mastered(?: or (.+))?$/i);
      if (m) {
        const atoms = listAtoms(m[1], names);
        if (m[2]) atoms.push(...(/mastered$/i.test(m[2]) ? listAtoms(m[2].replace(/ mastered$/i, ''), names) : ['x:' + m[2]]));
        out.push(atoms);
      } else if (/^human$/i.test(part)) out.push(['r:Human']);
      else if (/^(\w+) only$/i.test(part)) out.push(['r:' + part.replace(/ only$/i, '')]);
      else if (/^must have the (.+) breakthrough$/i.test(part)) out.push(['b:' + part.match(/^must have the (.+) breakthrough$/i)[1]]);
      else out.push(['x:' + part]);
    }
  }
  return out;
}

const classRows = rows('builder-classes.txt');
const CLASS_NAME_MAP = new Map(classRows.map((r) => r.split('|')[0]).map((n) => [n.toLowerCase(), n]));
export const CLASSES = classRows.map((r) => {
  const [name, tier, diff, roles, reqText] = r.split('|');
  return { name, tier: +tier, diff: +diff, roles: roles ? roles.split('/') : [], reqText, req: OVERRIDE[name] || parseSimple(reqText, CLASS_NAME_MAP) };
});

// ------------------------------------------------------------------ equipment
const CATEGORY_BY_TYPE = {
  Weapon: 'Weapons', 'Specialized Weapon': 'Weapons', 'Artisan Weapon': 'Weapons', 'Channeling Weapon': 'Weapons', 'Weapon Attachment': 'Weapons',
  Armor: 'Armor', Equipment: 'Armor',
  Basic: 'Adventuring', Kit: 'Adventuring', Tool: 'Adventuring', Storage: 'Adventuring', Accessory: 'Adventuring', Talisman: 'Adventuring',
  Elixir: 'Alchemy', Potion: 'Alchemy', Flask: 'Alchemy', Poison: 'Alchemy',
  Assist: 'Artifice', Airship: 'Artifice', Fuel: 'Artifice',
  Materials: 'Crafting', Crafting: 'Crafting', Mount: 'Mounts',
};
export const EQUIP_CATEGORIES = ['Weapons', 'Armor', 'Adventuring', 'Alchemy', 'Artifice', 'Crafting', 'Mounts'];
export const ITEMS = rows('builder-items.txt').map((r) => {
  const [name, type, cost, mods] = r.split('|');
  return { name, type, category: CATEGORY_BY_TYPE[type] || 'Adventuring', cost: cost === 'Free' ? 0 : cost === 'Varies' ? null : +cost, mods: mods ? +mods : 0 };
});

/**
 * The builder's tables. `off` is the official copy (default: the one the app is showing). The hand-written tables above stay as the rules
 * the builder checks; the official copy adds what they were missing: every official item, and every official breakthrough, each with its
 * `ref` (indexId), the official requirement wording and the official cost wording. See builder-official.js for what is read from the wording.
 */
export function builderData(off = official()) {
  const anc = RACES.flatMap((r) => (r.ancestries || []).map((a) => a.name));
  const raceNames = RACES.filter((r) => !r.special).map((r) => r.name);
  const hybrids = RACES.flatMap((r) => r.hybrids || []);
  const bt = mergeBreakthroughs(BREAKTHROUGHS, off, { raceNames, ancestryNames: anc, hybrids });
  const items = mergeItems(ITEMS, off, (type) => CATEGORY_BY_TYPE[type] || 'Adventuring');
  return { rules: RULES, mainStats: MAIN_STATS, subStats: SUB_STATS, statNotes: STAT_NOTES, games: GAMES, races: RACES, breakthroughs: bt.list, btReq: { ...BT_REQ, ...bt.req }, classes: CLASSES, roles: ROLES, skills: SKILLS, weaponGroups: WEAPON_GROUPS, unlockPicks: UNLOCK_PICKS, interlude: INTERLUDE, items, itemCategories: EQUIP_CATEGORIES, classHp: CLASS_HP, officialVersion: off.version || null };
}
