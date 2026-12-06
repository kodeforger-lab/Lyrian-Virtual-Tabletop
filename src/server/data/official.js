// Official wording, copied word for word from the Lyrian data pack (server/data/official/<version>/).
// Owner decision 2026-11-23: copy it in for now and compare it against the live site. Localhost only until hosting is approved.
// Nothing here rewrites, shortens or paraphrases the wording. Each text field comes from the pack's own plain-text twin
// (the field name plus "Text"); where the pack has no twin the field is already plain, and any markup is only stripped.
// Records are matched on trimmed names, because the pack trims stray spaces and the app uses the trimmed names.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'official');
const trim = (s) => String(s ?? '').trim();
export const nameKey = (s) => trim(s).toLowerCase().replace(/\s+/g, ' ');
const baseName = (s) => trim(s).replace(/\s*\([^)]*\)\s*$/, ''); // breakthrough names end in a "(Race)" or "(Selkie)" tag
const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const plain = (s) => trim(String(s ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|div|h\d|tr)>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENT[m]).replace(/\n{3,}/g, '\n\n'));
const text = (rec, field) => (rec && rec[field + 'Text'] !== undefined ? trim(rec[field + 'Text']) : plain(rec && rec[field]));
// An ability's or action's `keywords` also hold elements and other tags, are comma lists with stray spaces, and use "-" for "none" (38 abilities, 7 monster
// actions in 0.13.3). Each part is trimmed, empty parts and the "-" placeholder are dropped, and every other word is kept as a tag.
const tags = (s) => trim(s).split(',').map(trim).filter((t) => t && !/^[-–—]+$/.test(t));
const num = (s) => { const n = Number(String(s ?? '').trim()); return Number.isFinite(n) && String(s ?? '').trim() !== '' ? n : null; };
const semver = (a, b) => { const x = a.split('.').map(Number); const y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };

// Two places hold copies: the ones that ship with the app (server/data/official/) and the ones rolled in by an admin from the staff screen
// (<data folder>/official/, written by server/official-sync.js). The active version is the one the app shows; if none is chosen, the newest.
let EXTRA = null; let ACTIVE = null;
export function configureOfficial({ root = null, active = null } = {}) { EXTRA = root; ACTIVE = active; cache = null; }
const listIn = (root) => { try { return fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && /^\d+\.\d+\.\d+$/.test(d.name) && fs.existsSync(path.join(root, d.name, 'manifest.json'))).map((d) => d.name); } catch { return []; } };
export const versionsAvailable = () => [...new Set([...listIn(ROOT), ...(EXTRA ? listIn(EXTRA) : [])])].sort(semver);
const dirFor = (version) => (EXTRA && fs.existsSync(path.join(EXTRA, version, 'manifest.json')) ? path.join(EXTRA, version) : path.join(ROOT, version));
export const activeVersion = () => { const all = versionsAvailable(); return ACTIVE && all.includes(ACTIVE) ? ACTIVE : all.pop() || null; };
export const copyDir = (version) => dirFor(version);
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// Checks every copied file against the pack manifest. Used by the tests, and cheap enough to run by hand.
export function verifyCopy(version) {
  const dir = dirFor(version);
  const copied = JSON.parse(fs.readFileSync(path.join(dir, 'COPIED.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const bad = [];
  for (const f of copied.files) {
    const file = path.join(dir, f.path);
    if (!fs.existsSync(file) || sha(file) !== f.sha256 || sha(file) !== (manifest.files[f.path] || {}).sha256) bad.push(f.path);
  }
  return { checked: copied.files.length, bad };
}

function build(version) {
  const dir = dirFor(version);
  const rd = (rel) => JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8'));
  const byId = (rows) => new Map(rows.map((r) => [r.indexId, r]));
  const manifest = rd('manifest.json'); const copied = rd('COPIED.json');
  const abilityRows = byId(rd('clean/true_abilities.json'));
  const keyRows = byId(rd('clean/key_abilities.json'));
  const monAbilities = byId(rd('clean/monster_abilities.json')); const monAbilityLists = byId(rd('clean/monster_ability_lists.json'));
  const monActions = byId(rd('clean/monster_active_actions.json')); const monActionLists = byId(rd('clean/monster_active_action_lists.json'));

  const ability = (id) => {
    const a = abilityRows.get(id); if (!a) return null;
    return { name: trim(a.name), mana: trim(a.manaCost), ap: trim(a.apCost), rp: trim(a.rpCost), keywords: tags(a.keywords), range: trim(a.range), requirement: text(a, 'requirement'), other: trim(a.otherCosts), text: text(a, 'description') };
  };
  const keyAbility = (id) => {
    const k = keyRows.get(id); if (!k) return null;
    return { name: trim(k.name), benefits: [1, 2, 3, 4].map((i) => trim(k['benefit' + i])).filter(Boolean), associated: ability(k.associatedAbility) };
  };

  const classes = new Map();
  for (const c of rd('clean/class_details.json')) {
    classes.set(nameKey(c.name), {
      name: trim(c.name), tier: num(c.tier), difficulty: num(c.difficulty), roles: [c.role1, c.role2].map(trim).filter(Boolean), requirements: text(c, 'requirements'),
      text: text(c, 'description'), guide: text(c, 'guide'),
      // Levels 1 to 8 follow the order the official builder sells them in (see the pack's AI-NOTES.md).
      levels: [
        { level: 1, kind: 'key', key: keyAbility(c.keyAbility) },
        { level: 2, kind: 'ability', ability: ability(c.ability1) },
        { level: 3, kind: 'skills', text: trim(c.skills) },
        { level: 4, kind: 'ability', ability: ability(c.ability2) },
        { level: 5, kind: 'heart', text: trim(c.heart) },
        { level: 6, kind: 'ability', ability: ability(c.ability3) },
        { level: 7, kind: 'soul', text: trim(c.soul) },
        { level: 8, kind: 'ability', ability: ability(c.ultimateAbility) },
      ],
    });
  }

  const breakthroughs = rd('clean/breakthroughs.json').map((b) => ({ ref: trim(b.indexId), name: trim(b.name), base: baseName(b.name), cost: num(b.cost), requirements: trim(b.requirements), text: text(b, 'description'), ability: ability(b.ability) }));
  const items = rd('clean/item_details.json').map((i) => ({
    ref: trim(i.indexId), name: trim(i.name), type: trim(i.type), subType: trim(i.subType), text: text(i, 'description'), activationCost: trim(i.activationCost), cost: trim(i.cost), burden: trim(i.burden),
    shellSize: trim(i.shellSize), fuelUsage: trim(i.fuelUsage), craftingPoints: trim(i.craftingPoints), craftingType: trim(i.craftingType),
  }));
  const HOUSE_KEYS = ['wi', 'lir', 'd', 'ar', 'lu', 'ni', 'un', 'vi', 'none'];
  const races = rd('clean/primary_race_details.json').map((r) => ({
    name: trim(r.name), text: text(r, 'description'), attributes: trim(r.attributes), proficiencies: trim(r.proficiencies), skills: trim(r.skills), ambition: trim(r.ambition),
    abilities: [ability(r.ability1), ability(r.ability2)].filter(Boolean),
    choices: HOUSE_KEYS.filter((k) => r[k] && trim(r[k].text)).map((k) => ({ key: k, text: trim(r[k].text), ability: ability(r[k].ability) })),
  }));
  const ancestries = rd('clean/ancestry_details.json').map((a) => ({ name: trim(a.name), primaryRace: trim(a.primaryRace), text: text(a, 'description'), traits: [a.trait1, a.trait2, a.trait3].map(ability).filter(Boolean) }));
  const keywords = rd('clean/keywords.json').map((k) => ({ name: trim(k.name), text: text(k, 'description') }));

  const monsters = new Map();
  const STATS = ['type', 'dangerLevel', 'recommended', 'hp', 'mana', 'ap', 'rp', 'initiative', 'focus', 'power', 'agility', 'toughness', 'evasion', 'guard', 'movementSpeed', 'fitness', 'cunning', 'reason', 'awareness', 'presence', 'notableSkills', 'lightAttack', 'heavyAttack', 'strongAgainst', 'weakAgainst', 'appearance', 'habitat'];
  for (const m of rd('clean/monster_details.json')) {
    const list = monAbilityLists.get(m.abilities); const acts = monActionLists.get(m.activeActions);
    const stats = {}; for (const k of STATS) stats[k] = trim(m[k]);
    monsters.set(nameKey(m.name), {
      ref: trim(m.indexId), name: trim(m.name), stats, strategy: text(m, 'strategy'), runningMonster: text(m, 'runningMonster'), lore: text(m, 'lore'),
      abilities: list ? [1, 2, 3, 4, 5, 6].map((i) => monAbilities.get(list['ability' + i])).filter(Boolean).map((a) => ({ name: trim(a.name), text: text(a, 'description') })) : [],
      actions: acts ? [1, 2, 3, 4, 5, 6].map((i) => monActions.get(acts['action' + i])).filter(Boolean).map((a) => ({ name: trim(a.name), mana: trim(a.manaCost), ap: trim(a.apCost), rp: trim(a.rpCost), keywords: tags(a.keywords), range: trim(a.range), requirements: text(a, 'requirements'), text: text(a, 'descriptions') })) : [],
    });
  }

  // The rulebook is one long HTML string. The locator only needs its headings (h2 to h6), in book order. The anchor follows the official site's
  // own rule, which reproduces every anchor the app already had: lower-case, tags dropped, entities left as written ("&amp;" gives "-amp-"),
  // every other character that is not a letter or digit becomes "-". Repeated headings share an anchor; the official page lands on the first.
  const rulebook = [];
  let rbRecs = []; try { rbRecs = [].concat(rd('clean/rulebook.json')); } catch { /* a version without a rulebook file just has no locator */ }
  for (const rec of rbRecs) {
    const re = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi; let m;
    while ((m = re.exec(String(rec.content || '')))) {
      const inner = m[2].replace(/<[^>]*>/g, ''); const title = plain(inner).replace(/\s+/g, ' ').trim();
      if (title) rulebook.push({ level: Number(m[1]), title, anchor: inner.trim().toLowerCase().replace(/[^a-z0-9]/g, '-') });
    }
  }

  const lookup = { Ability: new Map(), Item: new Map(), Keyword: new Map() };
  const addNames = (map, rows) => { for (const r of rows) { const k = nameKey(r.name); const t = text(r, 'description'); if (t && !map.has(k)) map.set(k, t); } };
  addNames(lookup.Ability, rd('clean/true_abilities.json')); addNames(lookup.Ability, rd('clean/key_abilities.json'));
  addNames(lookup.Item, rd('clean/item_details.json')); addNames(lookup.Keyword, rd('clean/keywords.json'));

  return {
    version, classes, monsters, breakthroughs, items, races, ancestries, keywords, rulebook,
    // wording by name for the staff roll-out: abilities (true, then key), items and keywords. The first record wins if a name repeats.
    lookup,
    status: {
      version, source: manifest.source, pulledAtUtc: manifest.pulledAtUtc, copiedAtUtc: copied.copiedAtUtc, mode: 'copied-for-now', origin: copied.origin === 'feed' ? 'feed' : 'pack',
      counts: { classes: classes.size, breakthroughs: breakthroughs.length, items: items.length, races: races.length, ancestries: ancestries.length, keywords: keywords.length, monsters: monsters.size, abilities: abilityRows.size, rulebookSections: rulebook.length },
      credit: "Game content is the property of Angel's Sword Studios. Unofficial copy from a fan data pack, for local use only. The official site stays the source of truth.",
    },
  };
}

let cache = null;
export function official() {
  if (cache) return cache;
  const v = activeVersion();
  cache = v ? build(v) : { version: null, classes: new Map(), monsters: new Map(), breakthroughs: [], items: [], races: [], ancestries: [], keywords: [], rulebook: [], status: { version: null, mode: 'missing', counts: {} } };
  return cache;
}
export const resetOfficialCache = () => { cache = null; };
// The official wording for a staff record, or null when the official data has no record with that name (or no wording for that kind of record).
export function officialTextFor(kind, name) {
  const o = official();
  if (!o.version) throw Object.assign(new Error('No official data is installed on this computer.'), { notAvailable: true });
  const m = o.lookup && o.lookup[kind];
  const t = m ? m.get(nameKey(name)) : undefined;
  return t === undefined ? null : t;
}

// Official art saved by scripts/fetch-official-art.mjs into <publicDir>/art/official/. Only entries that name a real file in the
// expected folder layout are passed on, so a bad or edited index can never point the page somewhere else.
const ART_REL = /^(class|item|monster|race|ancestry)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-(sm|lg)\.webp$/;
const ART_KINDS = ['class', 'item', 'monster', 'race', 'ancestry'];
const artCache = new Map();
export function artIndex(publicDir) {
  const dir = path.join(publicDir, 'art', 'official');
  const file = path.join(dir, 'index.json');
  let st; try { st = fs.statSync(file); } catch { return { installed: false, count: 0, art: {} }; }
  const hit = artCache.get(file);
  if (hit && hit.mtime === st.mtimeMs) return hit.value;
  let src = null; try { src = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { src = null; }
  const art = {}; let count = 0;
  for (const kind of ART_KINDS) {
    const rows = src && src.art && src.art[kind];
    if (!rows || typeof rows !== 'object') continue;
    for (const [key, e] of Object.entries(rows)) {
      if (!e || typeof e !== 'object') continue;
      const one = { align: ['top', 'bottom'].includes(e.align) ? e.align : 'center' };
      for (const size of ['sm', 'lg']) {
        const rel = e[size];
        if (typeof rel === 'string' && ART_REL.test(rel) && rel.startsWith(kind + '/') && fs.existsSync(path.join(dir, rel))) one[size] = '/art/official/' + rel;
      }
      if (one.sm || one.lg) { (art[kind] ||= {})[nameKey(key)] = one; count++; }
    }
  }
  const value = { installed: count > 0, count, rulesVersion: src && src.rulesVersion ? String(src.rulesVersion) : null, art };
  artCache.set(file, { mtime: st.mtimeMs, value });
  return value;
}
