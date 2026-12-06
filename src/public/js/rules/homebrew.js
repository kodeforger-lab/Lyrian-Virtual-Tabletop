// rules/homebrew.js: the homebrew facts shared by the browser and the server (the server imports this same file).
export const HB_KINDS = ['Race', 'Class', 'Breakthrough', 'Monster', 'NPC', 'Equipment', 'Prop'];   // Prop since v0.4.8 (homebrew package HB-03)
export const HB_KIND_LABEL = { Race: 'Player race', Class: 'Player class', Breakthrough: 'Breakthrough', Monster: 'Monster', NPC: 'NPC', Equipment: 'Equipment', Prop: 'Prop' };
/** Accepts the stored name ("Monster") or a lower-case slug ("monster"); returns the stored name or null. */
export const hbKind = (k) => HB_KINDS.find((x) => x.toLowerCase() === String(k || '').trim().toLowerCase()) || null;
export const EQUIP_CATEGORIES = ['weapon', 'armor', 'shield', 'artifice', 'consumable', 'gear', 'mod'];
export const EQUIP_SLOTS = ['main_hand', 'off_hand', 'two_hand', 'armor', 'head', 'accessory', 'none'];
export const HB_TAG = 'homebrew';

/** Tags are trimmed, lower-cased slugs with no repeats, and "homebrew" is always the first one. */
export function normalizeHomebrewTags(raw) {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const out = [HB_TAG];
  for (const t of list) {
    const s = String(t ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
    if (s && !out.includes(s) && out.length < 9) out.push(s);
  }
  return out;
}
/** The tags an official entry carries: the same list without "homebrew". */
export const officialTags = (raw) => normalizeHomebrewTags(raw).filter((t) => t !== HB_TAG);
// Where a thing came from, wherever that is asked: the Compendium list or the Homebrew list. The two are never merged, and anything
// that is not plainly homebrew is treated as the compendium's (v0.5.6: one definition, where six places each had their own).
export const SOURCES = ['compendium', HB_TAG];
export const sourceOf = (v) => (v === HB_TAG ? HB_TAG : 'compendium');
export const sourceOfEntry = (e) => (e && e.isOfficial ? 'compendium' : HB_TAG);
export const SOURCE_LABEL = { compendium: 'staff-approved', [HB_TAG]: 'homebrew' };

// Which type-specific fields each kind keeps. Anything else sent for that kind is refused by the server.
// v0.5.0 (homebrew package HB-03): each kind's own fields, old (v0.3.3) and new (the builder boards). Everything is optional except the name.
export const HB_FIELDS = {
  Race: ['size', 'speed', 'traits', 'ancestry', 'imageAssetId', 'raceType', 'parent', 'statMain', 'statSub', 'skillPoints', 'skillAny', 'proficiencies', 'raceAbilities', 'ancestryTraits'],
  Class: ['archetype', 'resources', 'features', 'imageAssetId', 'tier', 'difficulty', 'role1', 'role2', 'unlock', 'levels', 'guide'],
  Breakthrough: ['prerequisite', 'effect', 'expCost', 'repeatable', 'when', 'requirements', 'granted'],
  Monster: ['tokenAssetId', 'portraitAssetId', 'tokenSize', 'family', 'summon', 'party', 'initiative', 'evasion', 'guard', 'guardHeavy', 'speed', 'attacks', 'notableSkills', 'strong', 'weak', 'strategy', 'running', 'appearance', 'habitat'],
  NPC: ['faction', 'location', 'locationNotes', 'locationStatus', 'tokenAssetId', 'portraitAssetId', 'tokenSize', 'disposition', 'npcRace', 'voice', 'wants', 'line', 'secret', 'mode', 'classes', 'relationships', 'initiative', 'evasion', 'guard', 'guardHeavy', 'speed'],
  Equipment: ['category', 'slot', 'burden', 'rules', 'imageAssetId', 'equipType', 'subType', 'equipKind', 'weaponGroup', 'damageType', 'range', 'activation', 'weightClass', 'guardBonus', 'blockValue', 'uses', 'cost', 'craftPoints', 'craftType', 'scatter', 'mapSizeFt', 'pickup', 'mapHidden', 'mods', 'light'],   // light (v0.5.3): how many feet it lights when equipped
  // A prop is a thing on the map, never a token: no bars, no initiative, no sheet. gmNote is the maker's own and is never sent to anyone else.
  Prop: ['propCategory', 'propType', 'propKind', 'widthFt', 'depthFt', 'blocksMove', 'blocksSight', 'startsHidden', 'reach', 'light', 'locked', 'playerText', 'gmNote', 'imageAssetId', 'contents', 'clim', 'trigger'],
};
/** Fields only the maker ever receives: not friends, not the table's players, not the approved copy. */
export const HB_PRIVATE = ['gmNote', 'secret'];
export const RACE_TYPES = ['main', 'ancestry'];
export const MONSTER_RANKS = ['Grunt', 'Heroic', 'Boss'];
export const BT_WHEN = ['any', 'creation', 'restricted'];
export const BT_WHEN_LABEL = { any: 'Any time', creation: 'Character creation only', restricted: 'Restricted: GM approval' };
export const REQ_TYPES = ['race', 'ancestry', 'breakthrough', 'classLevel', 'gm'];
export const REQ_LABEL = { race: 'Race', ancestry: 'Ancestry', breakthrough: 'Breakthrough', classLevel: 'Class level', gm: 'GM confirms', class: 'Class and level', ability: 'Ability learned' };
export const UNLOCK_TYPES = ['class', 'ability', 'gm'];
export const EQUIP_KINDS = ['weapon', 'armor', 'gear'];
export const EQUIP_KIND_LABEL = { weapon: 'Weapon', armor: 'Armor or shield', gear: 'Other gear' };
export const TRIGGER_ON = ['step', 'use', 'gm'];
export const TRIGGER_ON_LABEL = { step: 'When a token steps on it', use: 'When a player uses it', gm: 'Only when the GM triggers it' };

export const PROP_KINDS = ['scenery', 'container', 'hazard'];
export const PROP_KIND_LABEL = { scenery: 'Scenery', container: 'Container', hazard: 'Hazard or trigger' };
export const PROP_REACH = ['5ft', '10ft', 'anywhere'];
// The 13 official prop categories and their types (the homebrew package's data/prop-types.json). A type may also be typed freely.
export const PROP_CATEGORIES = [{"category": "Containers", "kind": "container", "types": ["Chest", "Crate", "Barrel", "Sack or satchel", "Strongbox", "Weapon rack", "Bookshelf", "Coffin or grave", "Remains"]}, {"category": "Doors and gates", "kind": "scenery", "types": ["Wooden door", "Iron door", "Gate", "Portcullis", "Secret door", "Trapdoor"]}, {"category": "Structures", "kind": "scenery", "types": ["Wall section", "Pillar", "Stairs", "Ladder", "Bridge", "Window", "Fence", "Tent", "Statue"]}, {"category": "Furniture", "kind": "scenery", "types": ["Table", "Chair or bench", "Bed", "Desk", "Counter or bar", "Throne"]}, {"category": "Nature and terrain", "kind": "scenery", "types": ["Tree", "Bush", "Boulder", "Fallen log", "Mud or shallow water", "Crystal formation", "Mushroom ring", "Vines"]}, {"category": "Light sources", "kind": "scenery", "types": ["Torch sconce", "Campfire", "Brazier", "Lantern", "Chandelier", "Leyline lamp"]}, {"category": "Hazards and traps", "kind": "hazard", "types": ["Pressure plate", "Spike pit", "Bear trap", "Arcane glyph", "Poison vent", "Fire jet", "Falling rocks", "Collapsing floor", "Astra rift"]}, {"category": "Mechanisms", "kind": "hazard", "types": ["Lever", "Winch", "Button or switch", "Artifice console"]}, {"category": "Shrines and arcane", "kind": "scenery", "types": ["Altar", "Shrine of Kari", "Ritual circle", "Waystone", "Scrying pool", "Obelisk"]}, {"category": "Artifice and machinery", "kind": "hazard", "types": ["Artifice turret", "Cannon", "Golem husk", "Fuel tank", "Airship part"]}, {"category": "Gathering and crafting", "kind": "container", "types": ["Ore vein", "Herb patch", "Fishing spot", "Lumber stand", "Forge and anvil", "Alchemy table"]}, {"category": "Vehicles", "kind": "scenery", "types": ["Cart", "Wagon", "Rowboat", "Airship deck", "Hitching post"]}, {"category": "Clutter and story", "kind": "scenery", "types": ["Rug", "Banner or flag", "Painting", "Bones", "Debris", "Footprints or tracks", "Notice board", "Signpost", "Old campsite"]}];
/** draft, submitted, approved or rejected, from the staff submission's status. */
export const reviewStatus = (s) => ({ pending: 'submitted', accepted: 'approved', declined: 'rejected', changes: 'rejected' }[s] || 'draft');
