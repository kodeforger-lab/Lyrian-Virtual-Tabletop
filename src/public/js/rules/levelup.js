// levelup.js: leveling rules shared by the browser level-up builder and the server. Pure functions, no DOM, no Node APIs.
//
// Two ways a character can level at a table, both inside the game lobby and both paid only from what the GM granted:
//   build mode  the character was made in the builder and its saved build is the locked baseline. Classes and the skill points they unlock can grow.
//   sheet mode  an imported or older sheet has no saved build, so existing classes can level up and new Lv 3 skill points can be placed.
// There is no override here. The creation builder's override is for planning; nothing planned with it can be saved to a character at a table.
//
// The server also keeps a small ledger (`lv`) of what has been paid for. `audit` compares a sheet with that ledger so a GM can be told
// when a player edits EXP, IP or class levels past what was granted.
import { budgets, validate, classDef, classStatus, levelCost, stats, derive, emptyBuild, cleanBuild, skillTotals, toSheet } from './build.js';

const sum = (a) => a.reduce((x, y) => x + y, 0);
const isInt = Number.isInteger;

export const totalLevels = (classes) => sum(classes.map((c) => (Array.isArray(c) ? c[1] : c.level)));
/** EXP spent on a list of classes in the builder's cost table (unlock cost plus 100 per level after the first). */
export const classesCost = (D, classes) => sum(classes.map((c) => levelCost(D, classDef(D, c.name)?.tier || 1, c.level)));
/** Stable text for comparing two plain objects whatever their key order. */
export function canon(x) {
  if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
  if (x && typeof x === 'object') return '{' + Object.keys(x).sort().map((k) => JSON.stringify(k) + ':' + canon(x[k])).join(',') + '}';
  return JSON.stringify(x === undefined ? null : x);
}

// ---------------------------------------------------------------- build mode
/** The spending limits a level-up builder works inside. `exp` and `ip` are the character's saved (granted, unspent) points. */
export const walletFor = (base, D, { exp, ip }) => ({ exp: Math.max(0, exp | 0), ip: Math.max(0, ip | 0), baseSpent: classesCost(D, base.classes), baseCount: base.classes.length });
/** The working build for the level-up builder: a copy of `next` that budgets from the wallet and can never carry the override. */
export const workingBuild = (next, base, D, pts) => ({ ...next, override: false, wallet: walletFor(base, D, pts) });

/** What a level-up buys: levels gained per class, EXP and IP cost, and how many Lv 3 skill sources it opens. */
export function plan(base, next, D) {
  const had = new Map(base.classes.map((c) => [c.name, c.level]));
  const gains = []; let newClasses = 0; let lv3 = 0;
  for (const c of next.classes) {
    const from = had.get(c.name) || 0;
    if (!from) newClasses += 1;
    if (c.level > from) gains.push({ name: c.name, from, to: c.level, unlock: !from });
    if (from < D.rules.skillLevel && c.level >= D.rules.skillLevel) lv3 += 1;
  }
  return { gains, expCost: classesCost(D, next.classes) - classesCost(D, base.classes), ipCost: newClasses, total: totalLevels(next.classes), skillSources: lv3 };
}
export const planLines = (p) => p.gains.map((g) => (g.unlock ? 'Unlock ' + g.name + (g.to > 1 ? ' to Lv ' + g.to : '') : g.name + ' Lv ' + g.from + ' to Lv ' + g.to));

const LOCKED = [
  ['game', 'race'], ['race', 'race'], ['ancestry', 'race'], ['house2', 'race'], ['hybrid', 'race'], ['base', 'race'], ['hb', 'race'],
  ['main', 'stats'], ['sub', 'stats'], ['bt', 'bt'], ['btPicks', 'bt'], ['interlude', 'classes'], ['eq', 'equip'], ['name', 'review'], ['gender', 'review'],
];
const LOCKED_NAME = { game: 'The game', race: 'Race', ancestry: 'Ancestry', house2: 'The second demon house', hybrid: 'The hybrid type', base: 'The base race', hb: 'The Human bonus stats', main: 'Main stats', sub: 'Sub stats', bt: 'Breakthroughs', btPicks: 'Breakthrough choices', interlude: 'Interlude actions', eq: 'Equipment', name: 'The name', gender: 'Gender' };

/** Everything already saved that a level-up may not change. Returns [{step,msg}]. */
export function lockedProblems(base, next, D) {
  const errs = []; const err = (step, msg) => errs.push({ step, msg });
  for (const [k, step] of LOCKED) if (canon(base[k]) !== canon(next[k])) err(step, LOCKED_NAME[k] + ' is saved and cannot change in a level-up.');
  for (const bc of base.classes) {
    const nc = next.classes.find((c) => c.name === bc.name);
    if (!nc) { err('classes', bc.name + ' is saved and cannot be removed.'); continue; }
    if (nc.level < bc.level) err('classes', bc.name + ' cannot go below its saved Lv ' + bc.level + '.');
    if (bc.level >= D.rules.soulLevel && bc.soul && nc.soul !== bc.soul) err('classes', bc.name + ': the Soul choice is saved.');
    const keep = (bc.picks || []).filter(Boolean);
    if (keep.some((p) => !(nc.picks || []).includes(p))) err('classes', bc.name + ': saved choices cannot be removed.');
    if (bc.picksDone && !nc.picksDone) err('classes', bc.name + ': saved choices cannot be reopened.');
  }
  for (const key of ['skills', 'xp']) {
    for (const [src, m] of Object.entries(base[key] || {})) for (const [k, n] of Object.entries(m)) {
      if ((((next[key] || {})[src] || {})[k] ?? 0) < n) err('skills', k + ' cannot go below its saved ' + n + '.');
    }
  }
  return errs;
}

/** Full check of a proposed level-up. `pts` is {exp, ip}: the character's saved, granted points. Returns {errs, plan}. */
export function checkLevelUp(base, next, D, pts) {
  const errs = []; const err = (step, msg) => errs.push({ step, msg });
  if (next.override) err('review', 'Override is for planning in the character builder. It cannot be saved to a character at a table.');
  errs.push(...lockedProblems(base, next, D));
  const p = plan(base, next, D);
  const skillsGrew = JSON.stringify(Object.entries(next.skills || {}).map(([s, m]) => [s, Object.values(m).reduce((a, n) => a + n, 0)]).sort()) !== JSON.stringify(Object.entries(base.skills || {}).map(([s, m]) => [s, Object.values(m).reduce((a, n) => a + n, 0)]).sort())
    || canon(next.xp || {}) !== canon(base.xp || {});
  if (!p.gains.length && !skillsGrew) err('classes', 'Nothing to save yet. Level a class or spend new skill points.');
  const wal = walletFor(base, D, pts);
  if (p.expCost > wal.exp) err('classes', 'These levels cost ' + p.expCost + ' EXP; your GM has granted you ' + wal.exp + '.');
  if (p.ipCost > wal.ip) err('classes', 'New classes cost ' + p.ipCost + ' IP; your GM has granted you ' + wal.ip + '.');
  for (const g of p.gains) if (g.unlock && classStatus(next, D, g.name).state === 'unmet') err('classes', g.name + ' needs: ' + classStatus(next, D, g.name).failing.join('; '));
  // Structure, Soul choices, skill sources and the level caps come from the creation rules, with the money checks above standing in for its budgets.
  const seen = new Set(errs.map((e) => e.msg));
  for (const e of validate({ ...next, override: true, wallet: wal }, D, { final: true })) if (!seen.has(e.msg)) { seen.add(e.msg); errs.push(e); }
  return { errs, plan: p };
}

// ---------------------------------------------------------------- sheet mode
/** How a derived stat moves when one main stat goes up by 1, read from the builder's own formulas. */
export function mainStatDelta(D, stat) {
  const a = emptyBuild(); const c = emptyBuild();
  for (const k of D.mainStats) { a.main[k] = 0; c.main[k] = 0; }
  c.main[stat] = 1;
  const da = derive(a, D); const dc = derive(c, D);
  return Object.fromEntries(Object.keys(da).map((k) => [k, dc[k] - da[k]]).filter(([, n]) => n));
}
const allSkills = (D) => Object.values(D.skills).flat();

/**
 * Check a sheet-mode level-up. `sheet` is the saved character data; `req` is {levels:[{name,to,soul?}], skills:{skill:n}}.
 * Returns {errs, plan:{gains, expCost, ipCost:0, skillPoints}}.
 */
export function checkSheetLevelUp(sheet, req, D, pts) {
  const errs = []; const err = (step, msg) => errs.push({ step, msg });
  const R = D.rules; const have = new Map((sheet.classes || []).map(([n, l]) => [n, l]));
  const gains = []; const names = new Set(); let lv3 = 0;
  for (const l of req.levels || []) {
    if (names.has(l.name)) { err('classes', l.name + ' is listed twice.'); continue; }
    names.add(l.name);
    const from = have.get(l.name);
    if (from === undefined) { err('classes', l.name + ' is not on this character. New classes need a character built in the builder.'); continue; }
    if (!isInt(l.to) || l.to <= from) { err('classes', l.name + ' is at Lv ' + from + '. Choose a higher level.'); continue; }
    if (l.to > R.maxLevel) { err('classes', l.name + ' tops out at Lv ' + R.maxLevel + '.'); continue; }
    if (from < R.soulLevel && l.to >= R.soulLevel) {
      if (!D.mainStats.includes(l.soul)) err('classes', l.name + ' Lv ' + R.soulLevel + ': choose the +1 main stat.');
    } else if (l.soul) err('classes', l.name + ': there is no Soul choice for this level-up.');
    if (from < R.skillLevel && l.to >= R.skillLevel) lv3 += 1;
    gains.push({ name: l.name, from, to: l.to, soul: l.soul || '' });
  }
  const added = sum(gains.map((g) => g.to - g.from));
  const expCost = added * R.levelCost;
  if (!gains.length) err('classes', 'Choose a class to level up.');
  if (expCost > (pts.exp | 0)) err('classes', 'These levels cost ' + expCost + ' EXP; your GM has granted you ' + (pts.exp | 0) + '.');
  const tot = totalLevels(sheet.classes || []) + added;
  if (R.totalLevels && tot > R.totalLevels) err('classes', 'Total class levels are capped at ' + R.totalLevels + ' before Ascension (this would make ' + tot + ').');
  const spend = req.skills || {}; const points = sum(Object.values(spend));
  const okSkills = allSkills(D);
  for (const [k, n] of Object.entries(spend)) {
    if (!okSkills.includes(k)) err('skills', 'Unknown skill: ' + k);
    else if (!isInt(n) || n < 1) err('skills', k + ': enter a whole number of points.');
    else if (((sheet.skills || {})[k] || 0) + n > R.maxSkill) err('skills', k + ' is above ' + R.maxSkill + '.');
  }
  const allowed = lv3 * R.classSkillPoints;
  if (points > allowed) err('skills', 'You have ' + allowed + ' new skill point' + (allowed === 1 ? '' : 's') + ' to place and chose ' + points + '.');
  return { errs, plan: { gains, expCost, ipCost: 0, skillPoints: allowed, skillSpent: points, total: tot } };
}

// ---------------------------------------------------------------- the ledger and the over-grant audit
export const ledgerFrom = (d) => ({ exp: d.exp || 0, ip: d.ip || 0, classes: (d.classes || []).map(([n, l]) => [n, l]) });

/**
 * Compare a character's data with its ledger. `over.exp` and `over.ip` are points held or spent beyond what was granted:
 * levels the sheet shows that were never bought count at their builder price, and EXP or IP raised by hand count in full.
 * Lowering a number by hand is fine and pays for hand-added levels, so editing the sheet to match a purchase nets out.
 */
export function audit(d, D) {
  const lv = d && d.lv;
  if (!lv) return { tracked: false, over: false, exp: 0, ip: 0, unpaid: [], caps: [] };
  const paid = new Map((lv.classes || []).map(([n, l]) => [n, l]));
  const unpaid = []; let unpaidExp = 0; let unpaidIp = 0;
  for (const [name, level] of d.classes || []) {
    const was = paid.get(name) || 0;
    if (level <= was) continue;
    const tier = classDef(D, name)?.tier;
    const cost = tier ? levelCost(D, tier, level) - levelCost(D, tier, was) : D.rules.levelCost * (level - was);
    unpaidExp += cost; if (!was) unpaidIp += 1;
    unpaid.push({ name, from: was, to: level, exp: cost, ip: was ? 0 : 1 });
  }
  const exp = Math.max(0, unpaidExp + (d.exp || 0) - (lv.exp || 0));
  const ip = Math.max(0, unpaidIp + (d.ip || 0) - (lv.ip || 0));
  const caps = [];
  if (!lv.capsOk) {
    for (const [name, level] of d.classes || []) if (level > D.rules.maxLevel) caps.push(name + ' is above Lv ' + D.rules.maxLevel);
    const t = totalLevels(d.classes || []); if (D.rules.totalLevels && t > D.rules.totalLevels) caps.push('total levels ' + t + ' is above ' + D.rules.totalLevels);
  }
  return { tracked: true, over: exp > 0 || ip > 0 || caps.length > 0, exp, ip, unpaid, caps };
}
/** One-line description of an audit result, for notices. */
export const auditText = (a) => [a.exp ? a.exp + ' EXP' : '', a.ip ? a.ip + ' IP' : '', ...a.caps].filter(Boolean).join(', ');

// ---------------------------------------------------------------- applying a checked level-up to a saved character
// Pure, so the server and the single-file prototype run the same code. `D` is the builder dataset; `d` is saved character data and is never changed in place.
const cloneJson = (o) => JSON.parse(JSON.stringify(o));
const add = (obj, k, n) => { if (n) obj[k] = (obj[k] || 0) + n; };
/** A character with no ledger yet (older, imported or hand-made) is trusted as it is the first time it is seen at a table. */
export function ensureLedger(d) { if (!d.lv) d.lv = ledgerFrom(d); return d; }
function creditClasses(lv, gains) {
  const paid = new Map((lv.classes || []).map(([n, l]) => [n, l]));
  for (const g of gains) paid.set(g.name, Math.min(g.to, (paid.get(g.name) || 0) + (g.to - g.from)));
  lv.classes = [...paid].map(([n, l]) => [n, l]);
}
const RES = { hp: 'HP', mana: 'Mana', rp: 'RP', ap: 'AP' };
function syncResources(e) {
  if (!e.resources || !e.derived) return;
  for (const [k, dk] of Object.entries(RES)) {
    const r = e.resources[k]; if (!r || typeof e.derived[dk] !== 'number') continue;
    r.max = e.derived[dk]; r.cur = Math.min(r.cur, r.max);
  }
}
/**
 * Apply a checked build-mode level-up to saved character data. The change is applied as a difference between the old and new build, so anything
 * the player added to the sheet by hand (notes, custom abilities, current HP, extra skill points) is kept.
 */
export function applyBuild(D, d, base, next, p) {
  const e = cloneJson(d); ensureLedger(e);
  const sb = stats(base, D); const sn = stats(next, D); const db0 = derive(base, D); const dn = derive(next, D);
  const classes = new Map((e.classes || []).map(([n, l]) => [n, l]));
  for (const c of next.classes) classes.set(c.name, c.level);
  e.classes = [...classes].map(([n, l]) => [n, l]);
  e.main = e.main || {}; e.sub = e.sub || {}; e.derived = e.derived || {}; e.skills = e.skills || {};
  for (const k of D.mainStats) add(e.main, k, sn.main[k] - sb.main[k]);
  for (const k of D.subStats) add(e.sub, k, sn.sub[k] - sb.sub[k]);
  for (const k of Object.keys(dn)) add(e.derived, k, dn[k] - db0[k]);
  const tb = skillTotals(base, D); const tn = skillTotals(next, D);
  for (const [k, n] of Object.entries(tn.pts)) add(e.skills, k, n - (tb.pts[k] || 0));
  for (const [k, n] of Object.entries(tn.exp)) add(e.skills, k + ' (Expertise)', n - (tb.exp[k] || 0));
  e.prof = toSheet(next, D).prof;
  syncResources(e);
  e.exp = (e.exp || 0) - p.expCost; e.ip = (e.ip || 0) - p.ipCost;
  e.lv.exp -= p.expCost; e.lv.ip -= p.ipCost; creditClasses(e.lv, p.gains);
  e.build = cleanBuild(next, D);
  return e;
}
/** Apply a checked sheet-mode level-up (an imported or older sheet with no saved build). */
export function applySheet(D, d, req, p) {
  const e = cloneJson(d); ensureLedger(e);
  const lv = new Map((e.classes || []).map(([n, l]) => [n, l]));
  for (const g of p.gains) {
    lv.set(g.name, g.to);
    if (g.soul) {
      e.main = e.main || {}; e.derived = e.derived || {};
      add(e.main, g.soul, 1);
      for (const [k, n] of Object.entries(mainStatDelta(D, g.soul))) add(e.derived, k, n);
    }
  }
  e.classes = [...lv].map(([n, l]) => [n, l]);
  e.skills = e.skills || {};
  for (const [k, n] of Object.entries(req.skills || {})) add(e.skills, k, n);
  syncResources(e);
  e.exp = (e.exp || 0) - p.expCost;
  e.lv.exp -= p.expCost; creditClasses(e.lv, p.gains);
  return e;
}
