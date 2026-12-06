// build.js: the character builder's rules, shared by the browser wizard and the server. Pure functions, no DOM, no Node APIs.
// The server recomputes everything with this same module before it saves a character, so a tampered browser cannot invent stats.
// `D` is the builder data object from GET /api/reference/builder.

export const STEPS = [
  { id: 'race', label: 'Race' }, { id: 'stats', label: 'Stats' }, { id: 'bt', label: 'Breakthroughs' }, { id: 'classes', label: 'Classes' },
  { id: 'skills', label: 'Skills' }, { id: 'equip', label: 'Equipment' }, { id: 'review', label: 'Review' },
];

export const emptyBuild = () => ({
  v: 1, game: '', race: '', ancestry: '', house2: '', hybrid: '', base: '', hb: { main: '', sub: '' },
  main: {}, sub: {}, bt: [], btPicks: {}, classes: [], interlude: { job: 0, train: 0, other: 0 },
  skills: {}, xp: {}, eq: [], name: '', gender: '', override: false,
});

const sum = (a) => a.reduce((x, y) => x + y, 0);
const count = (arr, v) => arr.filter((x) => x === v).length;
const has = (b, n) => b.bt.includes(n);
const lc = (s) => String(s ?? '').toLowerCase();

// ---------------------------------------------------------------- race
export function raceDef(b, D) { return D.races.find((r) => r.name === b.race) || null; }
/** The race whose bonus and ancestry list apply. A hybrid uses the base race the player picked. */
export function effRace(b, D) {
  const r = raceDef(b, D);
  if (r && r.special) return D.races.find((x) => x.name === b.base) || null;
  return r;
}
export function hybridDef(b, D) { const r = raceDef(b, D); return r && r.special ? (r.hybrids || []).find((h) => h.name === b.hybrid) || null : null; }
export function raceBonus(b, D) {
  const r = effRace(b, D); const out = { main: {}, sub: {} };
  if (!r) return out;
  if (r.choice) { if (b.hb && b.hb.main) out.main[b.hb.main] = 1; if (b.hb && b.hb.sub) out.sub[b.hb.sub] = 1; return out; }
  if (r.main) out.main[r.main] = 1; if (r.sub) out.sub[r.sub] = 1;
  return out;
}
export function raceLine(b, D) {
  const r = raceDef(b, D); if (!r) return '';
  const second = r.houses ? [b.ancestry, b.house2].filter(Boolean).join(' + ') : b.ancestry;
  const first = r.special ? (b.hybrid || r.name) : r.name;
  return [first, second].filter(Boolean).join(' · ');
}
/** Breakthrough list with the automatic hybrid entry added. */
export function allBt(b, D) {
  const h = hybridDef(b, D); const out = b.bt.slice();
  if (h) { const auto = D.breakthroughs.find((x) => x.auto === h.name); if (auto && !out.includes(auto.name)) out.unshift(auto.name); }
  return out;
}

// ---------------------------------------------------------------- stats
export function sttPicks(b) { const n = count(b.bt, 'Secondary Stat Training'); return (b.btPicks['Secondary Stat Training'] || []).slice(0, n); }
export function stats(b, D) {
  const bonus = raceBonus(b, D); const soul = {}; const stt = {};
  for (const c of b.classes) if (c.level >= D.rules.soulLevel && c.soul) soul[c.soul] = (soul[c.soul] || 0) + 1;
  for (const s of sttPicks(b)) stt[s] = (stt[s] || 0) + 1;
  const main = {}; const sub = {};
  for (const k of D.mainStats) main[k] = (b.main[k] || 0) + (bonus.main[k] || 0) + (soul[k] || 0);
  for (const k of D.subStats) sub[k] = (b.sub[k] || 0) + (bonus.sub[k] || 0) + (stt[k] || 0);
  return { main, sub, bonus };
}
export function derive(b, D) {
  const { main: m } = stats(b, D);
  const classHp = sum(b.classes.map((c) => (c.level >= 1 ? (D.classHp[c.name] || 0) : 0)));
  const bt = allBt(b, D); const bump = (key) => sum(bt.map((n) => (D.breakthroughs.find((x) => x.name === n)?.effect?.[key]) || 0));
  return {
    HP: 20 + m.Toughness * 10 + classHp, Mana: 6 + m.Power + bump('Mana'), RP: 2 + m.Agility, AP: 4, Evasion: 7 + m.Agility,
    Guard: m.Toughness, Save: m.Toughness, Initiative: m.Agility + bump('Initiative'), Potency: 11 + m.Focus, Speed: 20,
  };
}

// ---------------------------------------------------------------- classes, requirements
export const classDef = (D, name) => D.classes.find((c) => c.name === name) || null;
export const levelCost = (D, tier, level) => (level >= 1 ? D.rules.unlock[tier] + D.rules.levelCost * (level - 1) : 0);
export function mastered(b, D, except) {
  const set = new Map();
  for (const c of b.classes) if (c.level >= D.rules.maxLevel && c.name !== except) set.set(c.name, classDef(D, c.name)?.tier || 1);
  return set;
}
const atomText = (a) => {
  if (a === 'c:*') return 'Any class mastered';
  if (a === 't2') return 'Any tier 2 class mastered';
  if (a === 'c2t2') return 'Two classes mastered, one of them tier 2';
  const [k, ...r] = a.split(':'); const v = r.join(':');
  return k === 'c' ? v + ' mastered' : k === 'r' ? v : k === 'b' ? 'The ' + v + ' breakthrough' : v;
};
export const clauseText = (cl) => cl.map(atomText).join(', or ');
/** 'ok' | 'unmet' | 'check' for a requirement, with the clauses that fail or need a GM. */
export function reqState(req, b, D, exceptClass) {
  const m = mastered(b, D, exceptClass); const bts = allBt(b, D);
  const rr = raceDef(b, D); const er = effRace(b, D);
  const names = [rr && rr.name, er && er.name, b.ancestry, b.house2, b.hybrid].filter(Boolean).map(lc);
  const tier2 = [...m.values()].some((t) => t === 2);
  const atom = (a) => {
    if (a === 'c:*') return m.size > 0 ? 'y' : 'n';
    if (a === 't2') return tier2 ? 'y' : 'n';
    if (a === 'c2t2') return m.size >= 2 && tier2 ? 'y' : 'n';
    const k = a.slice(0, 2); const v = a.slice(2);
    if (k === 'c:') return m.has(v) ? 'y' : 'n';
    if (k === 'r:') return names.includes(lc(v)) ? 'y' : 'n';
    if (k === 'b:') return bts.includes(v) ? 'y' : 'n';
    return 'x';
  };
  let state = 'ok'; const failing = []; const checks = [];
  for (const cl of req) {
    const r = cl.map(atom);
    if (r.includes('y')) continue;
    if (r.includes('x')) { checks.push(clauseText(cl)); if (state === 'ok') state = 'check'; } else { failing.push(clauseText(cl)); state = 'unmet'; }
  }
  return { state, failing, checks };
}
export const classStatus = (b, D, name) => reqState(classDef(D, name)?.req || [], b, D, name);
export function btStatus(b, D, bt) {
  const out = { state: 'ok', notes: [] };
  const er = effRace(b, D); const rr = raceDef(b, D);
  if (bt.auto) { out.state = 'auto'; return out; }
  if (bt.races && !(bt.races.includes(rr && rr.name) || bt.races.includes(er && er.name))) { out.state = 'unmet'; out.notes.push(bt.races.join(' or ') + ' only'); }
  if (bt.ancestries && !bt.ancestries.map(lc).includes(lc(b.ancestry))) { out.state = 'unmet'; out.notes.push(bt.ancestries.join(', ') + ' only'); }
  for (const n of bt.needs || []) if (!allBt(b, D).includes(n)) { out.state = 'unmet'; out.notes.push('Needs ' + n); }
  const extra = bt.check || (bt.checkFor && bt.checkFor[b.ancestry]);
  if (out.state === 'ok' && extra) { out.state = 'check'; out.notes.push(extra); }
  return out;
}

// ---------------------------------------------------------------- budgets
/** What `n` takes of a breakthrough cost together. Most cost the same each time; one whose wording says the cost rises with each take has `costStep`. */
export function btCost(d, n) {
  if (!d || d.auto || !(n > 0)) return 0;
  if (!d.costStep) return d.cost * n;
  let t = 0; for (let k = 0; k < n; k++) t += Math.min(d.cost + k * d.costStep.add, d.costStep.max);
  return t;
}
export function budgets(b, D) {
  const R = D.rules; const bt = allBt(b, D); const h = hybridDef(b, D); const er = effRace(b, D);
  const takes = {}; for (const n of bt) takes[n] = (takes[n] || 0) + 1;
  const btSpent = sum(Object.entries(takes).map(([n, c]) => btCost(D.breakthroughs.find((x) => x.name === n), c))) + (h ? h.cost : 0);
  const humanBonus = er && er.choice && !(h && h.noBonusExp) ? er.bonusExp || 0 : 0;
  // `b.wallet` exists only in the level-up builder (never saved): EXP and IP then come from what the GM granted, not from the creation totals.
  const w = b.wallet && typeof b.wallet === 'object' ? b.wallet : null;
  const classTotal = w ? w.baseSpent + w.exp : R.classExp - (has(b, 'Slow Starter') ? R.slowStarterPenalty : 0) + humanBonus;
  const classSpent = sum(b.classes.map((c) => levelCost(D, classDef(D, c.name)?.tier || 1, c.level)));
  const il = b.interlude; const ilUsed = il.job + il.train + il.other;
  const ipLeft = w ? w.ip - (b.classes.length - w.baseCount) : R.ipStart - b.classes.length - ilUsed;
  const climTotal = R.clim + (has(b, 'Rich Parents') ? R.richParentsClim : 0) + (D.interlude.find((x) => x.id === 'job')?.clim || 0) * il.job;
  const climSpent = sum(b.eq.map((e) => itemCost(D, e) * e.qty));
  const carryExp = Math.min(Math.max(0, classTotal - classSpent), humanBonus) + (D.interlude.find((x) => x.id === 'train')?.exp || 0) * il.train;
  const sources = [{ key: 'race', label: raceDef(b, D)?.name || 'Race', total: R.raceSkillPoints }];
  for (const c of b.classes) if (c.level >= R.skillLevel) sources.push({ key: 'c:' + c.name, label: c.name + ' (Lv ' + R.skillLevel + ')', total: R.classSkillPoints });
  sources.push({ key: 'personal', label: 'Personal Skills', total: R.personalSkillPoints });
  for (const s of sources) { s.used = sum(Object.values(b.skills[s.key] || {})) + sum(Object.values(b.xp[s.key] || {})); s.left = s.total - s.used; }
  return { btTotal: R.btExp, btSpent, btLeft: R.btExp - btSpent, humanBonus, classTotal, classSpent, classLeft: classTotal - classSpent, ipTotal: w ? w.ip : R.ipStart, ipLeft, ipClasses: b.classes.length, ilUsed, climTotal, climSpent, climLeft: climTotal - climSpent, carryExp, sources };
}
export const itemDef = (D, name) => D.items.find((i) => i.name === name) || null;
export const itemCost = (D, e) => { const d = itemDef(D, e.name); return d ? (d.cost == null ? Math.max(0, +e.price || 0) : d.cost) : 0; };
/** Total skill points per skill (all sources) and expertise points (each exchanged point is worth two). */
export function skillTotals(b, D) {
  const pts = {}; const exp = {};
  for (const src of Object.values(b.skills)) for (const [k, n] of Object.entries(src)) pts[k] = (pts[k] || 0) + n;
  for (const src of Object.values(b.xp)) for (const [k, n] of Object.entries(src)) exp[k] = (exp[k] || 0) + n * D.rules.expertisePerPoint;
  return { pts, exp };
}

// ---------------------------------------------------------------- proficiencies recap (Review step)
export function proficiencies(b, D) {
  const armor = new Set(); const weapons = []; let pending = 0; const grants = [];
  for (const n of allBt(b, D)) { if (/Armor Training$/.test(n)) armor.add(n.replace(' Training', '')); }
  for (const c of b.classes) {
    const u = D.unlockPicks[c.name]; if (!u) continue;
    for (const g of u.grants || []) armor.add(g);
    const picks = (c.picks || []).filter(Boolean); weapons.push(...picks);
    const skipped = c.picksDone && picks.length < u.count; const open = skipped ? 0 : Math.max(0, u.count - picks.length);
    pending += open; grants.push({ cls: c.name, grants: u.grants || [], picks, count: u.count, open, title: u.title });
  }
  return { armor: [...armor], weapons: [...new Set(weapons)], pending, grants };
}

// ---------------------------------------------------------------- validation
const isInt = (n) => Number.isInteger(n);
const sameMultiset = (vals, tokens) => vals.length === tokens.length && [...vals].sort().join() === [...tokens].sort().join();
export function validate(b, D, { final = false } = {}) {
  const errs = []; const err = (step, msg) => errs.push({ step, msg });
  const R = D.rules; const ov = !!b.override;
  const g = D.games.find((x) => x.id === b.game);
  if (!g || g.soon) err('race', 'Choose a game.');
  const r = raceDef(b, D);
  if (!r) err('race', 'Choose a race.');
  else {
    if (r.special) {
      const h = hybridDef(b, D);
      if (!h) err('race', 'Choose a hybrid type.');
      else if (!h.bases.includes(b.base)) err('race', 'Choose the base race for the hybrid.');
    }
    const er = effRace(b, D);
    if (er && er.choice) {
      if (!D.mainStats.includes(b.hb.main)) err('race', 'Choose the main stat for the Human bonus.');
      if (!D.subStats.includes(b.hb.sub)) err('race', 'Choose the sub stat for the Human bonus.');
    }
    if (r.houses) {
      const h = r.houses.find((x) => x.name === b.ancestry);
      if (!h) err('race', 'Choose a demon house.');
      else if (h.two) { const h2 = r.houses.find((x) => x.name === b.house2 && !x.two); if (!h2 || h2.name === b.ancestry) err('race', 'Choose the second house for a Mixed House.'); }
    } else if (er && er.ancestries && er.ancestries.length) {
      if (!er.ancestries.some((a) => a.name === b.ancestry)) err('race', 'Choose an ancestry.');
    }
  }
  const mv = D.mainStats.map((k) => b.main[k]); const sv = D.subStats.map((k) => b.sub[k]);
  if (!mv.every(isInt) || !sameMultiset(mv, R.mainTokens)) err('stats', 'Assign each main stat token (' + R.mainTokens.join(', ') + ') once.');
  if (!sv.every(isInt) || !sameMultiset(sv, R.subTokens)) err('stats', 'Assign each sub stat token (' + R.subTokens.join(', ') + ') once.');
  if (Object.keys(b.main).some((k) => !D.mainStats.includes(k)) || Object.keys(b.sub).some((k) => !D.subStats.includes(k))) err('stats', 'Unknown stat.');

  // breakthroughs
  const seen = {};
  for (const n of b.bt) {
    const d = D.breakthroughs.find((x) => x.name === n);
    if (!d) { err('bt', 'Unknown breakthrough: ' + n); continue; }
    if (d.auto) { err('bt', n + ' is set in the Race step.'); continue; }
    seen[n] = (seen[n] || 0) + 1;
    if (seen[n] > 1 && !d.repeat) err('bt', n + ' can be taken once.');
    const st = btStatus(b, D, d);
    if (st.state === 'unmet' && !ov) err('bt', n + ': ' + st.notes.join('; '));
  }
  const bu = budgets(b, D);
  if (bu.btLeft < 0 && !ov && !b.wallet) err('bt', 'Breakthroughs cost ' + bu.btSpent + ' EXP; you have ' + bu.btTotal + '.');
  if (count(b.bt, 'Secondary Stat Training') > (b.btPicks['Secondary Stat Training'] || []).filter((s) => D.subStats.includes(s)).length) err('bt', 'Choose a sub stat for each Secondary Stat Training.');

  // classes
  const names = new Set();
  for (const c of b.classes) {
    const d = classDef(D, c.name);
    if (!d) { err('classes', 'Unknown class: ' + c.name); continue; }
    if (names.has(c.name)) err('classes', c.name + ' is listed twice.'); names.add(c.name);
    if (!isInt(c.level) || c.level < 1 || c.level > R.maxLevel) err('classes', c.name + ' level must be 1 to ' + R.maxLevel + '.');
    const st = classStatus(b, D, c.name);
    if (st.state === 'unmet' && !ov) err('classes', c.name + ' needs: ' + st.failing.join('; '));
    if (c.level >= R.soulLevel && !D.mainStats.includes(c.soul)) err('classes', c.name + ' Lv ' + R.soulLevel + ': choose the +1 main stat.');
    const u = D.unlockPicks[c.name];
    if (u) {
      const picks = c.picks || [];
      if (picks.length > u.count || new Set(picks).size !== picks.length || picks.some((p) => !u.options.includes(p))) err('classes', c.name + ': invalid ' + u.title.toLowerCase() + ' choices.');
    }
  }
  for (const k of ['job', 'train', 'other']) if (!isInt(b.interlude[k]) || b.interlude[k] < 0) err('classes', 'Interlude actions must be whole numbers.');
  const lvl = sum(b.classes.map((c) => (isInt(c.level) ? c.level : 0)));
  if (R.totalLevels && lvl > R.totalLevels) err('classes', 'Total class levels are capped at ' + R.totalLevels + ' before Ascension (you have ' + lvl + ').');
  if (b.wallet) {
    if (bu.ipLeft < 0 && !ov) err('classes', 'New classes cost ' + (b.classes.length - b.wallet.baseCount) + ' IP; your GM has granted you ' + b.wallet.ip + '.');
    if (bu.classLeft < 0 && !ov) err('classes', 'These levels cost ' + (bu.classSpent - b.wallet.baseSpent) + ' EXP; your GM has granted you ' + b.wallet.exp + '.');
  } else {
    if (bu.ipLeft < 0 && !ov) err('classes', 'You have used ' + (bu.ipClasses + bu.ilUsed) + ' of ' + bu.ipTotal + ' interlude points.');
    if (bu.classLeft < 0 && !ov) err('classes', 'Classes cost ' + bu.classSpent + ' EXP; you have ' + bu.classTotal + '.');
  }

  // skills
  const srcs = Object.fromEntries(bu.sources.map((s) => [s.key, s]));
  const all = Object.values(D.skills).flat();
  for (const [key, m] of Object.entries(b.skills)) {
    if (!srcs[key]) { if (Object.values(m).some((n) => n > 0)) err('skills', 'Skill points from ' + key + ' are not available.'); continue; }
    for (const [k, n] of Object.entries(m)) if (!all.includes(k) || !isInt(n) || n < 0) err('skills', 'Invalid skill entry: ' + k);
  }
  for (const [key, m] of Object.entries(b.xp)) { for (const [k, n] of Object.entries(m)) if (!all.includes(k) || !isInt(n) || n < 0 || !srcs[key]) err('skills', 'Invalid expertise entry: ' + k); }
  for (const s of bu.sources) if (s.left < 0) err('skills', s.label + ' has ' + -s.left + ' too many points.');
  const tot = skillTotals(b, D);
  for (const [k, n] of Object.entries(tot.pts)) if (n > R.maxSkill) err('skills', k + ' is above ' + R.maxSkill + '.');

  // equipment
  for (const e of b.eq) {
    const d = itemDef(D, e.name);
    if (!d) { err('equip', 'Unknown item: ' + e.name); continue; }
    if (!isInt(e.qty) || e.qty < 1 || e.qty > 99) err('equip', e.name + ': quantity must be 1 to 99.');
    if (d.cost == null && !(+e.price >= 0 && +e.price <= 1e6)) err('equip', e.name + ': enter a price.');
  }
  if (new Set(b.eq.map((e) => e.name)).size !== b.eq.length) err('equip', 'An item is in the cart twice.');
  if (bu.climLeft < 0 && !ov && !b.wallet) err('equip', 'The cart costs ' + bu.climSpent + ' Clim; you have ' + bu.climTotal + '.');

  if (final) {
    if (!String(b.name).trim()) err('review', 'Give the character a name.');
    if (String(b.name).length > 60) err('review', 'The name is limited to 60 characters.');
    if (b.gender && !['Male', 'Female', 'N/A'].includes(b.gender)) err('review', 'Gender must be Male, Female or N/A.');
  }
  return errs;
}
/** First step id with a blocking error, or null. Used to gate Next. */
export const firstBadStep = (errs) => { const order = STEPS.map((s) => s.id); const bad = errs.map((e) => order.indexOf(e.step)).filter((i) => i >= 0); return bad.length ? order[Math.min(...bad)] : null; };

// ---------------------------------------------------------------- class actions (what the class dialog may offer)
/** The next legal move for a class: unlock, level up, or mastered. Includes why a move is blocked. */
export function classActions(b, D, name) {
  const d = classDef(D, name); if (!d) return { kind: 'none' };
  const cur = b.classes.find((c) => c.name === name); const bu = budgets(b, D); const ov = !!b.override;
  const total = sum(b.classes.map((c) => c.level)); const capped = !!D.rules.totalLevels && total + 1 > D.rules.totalLevels;
  if (!cur) {
    const cost = D.rules.unlock[d.tier]; let why = '';
    if (capped) why = 'Total level cap (' + D.rules.totalLevels + ') reached';
    else if (classStatus(b, D, name).state === 'unmet' && !ov) why = 'Requirement not met';
    else if (!ov && bu.classLeft < cost) why = 'Needs ' + cost + ' EXP, you have ' + bu.classLeft;
    else if (!ov && bu.ipLeft < 1) why = 'No interlude points left';
    return { kind: 'unlock', cost, ip: 1, ok: !why, why };
  }
  if (cur.level >= D.rules.maxLevel) return { kind: 'mastered', level: cur.level };
  const cost = D.rules.levelCost; const ok = !capped && (ov || bu.classLeft >= cost);
  return { kind: 'level', to: cur.level + 1, cost, ok, why: ok ? '' : capped ? 'Total level cap (' + D.rules.totalLevels + ') reached' : 'Needs ' + cost + ' EXP, you have ' + bu.classLeft };
}
export const PROGRESSION = ['Key Ability', 'Ability 1', 'Skills', 'Ability 2', 'Heart', 'Ability 3', 'Soul', 'Ultimate'];

// ---------------------------------------------------------------- input hygiene
const CTRL = /[\u0000-\u001F\u007F]/g;
const cstr = (v, n = 60) => (typeof v === 'string' ? v.replace(CTRL, '').trim().slice(0, n) : '');
const cint = (v, lo, hi) => (Number.isInteger(v) ? Math.max(lo, Math.min(hi, v)) : 0);
const isObj = (o) => o && typeof o === 'object' && !Array.isArray(o);
/** Rebuilds a build from untrusted input: known keys only, bounded sizes, right types. Rule checks stay in validate(). */
export function cleanBuild(raw, D) {
  const b = emptyBuild(); const r = isObj(raw) ? raw : {};
  b.game = cstr(r.game, 20); b.race = cstr(r.race, 24); b.ancestry = cstr(r.ancestry, 40); b.house2 = cstr(r.house2, 40); b.hybrid = cstr(r.hybrid, 40); b.base = cstr(r.base, 24);
  b.hb = { main: cstr(isObj(r.hb) ? r.hb.main : '', 20), sub: cstr(isObj(r.hb) ? r.hb.sub : '', 20) };
  for (const k of D.mainStats) if (isObj(r.main) && Number.isInteger(r.main[k])) b.main[k] = cint(r.main[k], 0, 9);
  for (const k of D.subStats) if (isObj(r.sub) && Number.isInteger(r.sub[k])) b.sub[k] = cint(r.sub[k], 0, 9);
  b.bt = (Array.isArray(r.bt) ? r.bt : []).slice(0, 40).map((x) => cstr(x, 80)).filter(Boolean);
  if (isObj(r.btPicks)) for (const [k, v] of Object.entries(r.btPicks).slice(0, 40)) if (Array.isArray(v) && D.breakthroughs.some((x) => x.name === k)) b.btPicks[k] = v.slice(0, 40).map((x) => cstr(x, 60));
  b.classes = (Array.isArray(r.classes) ? r.classes : []).slice(0, 12).filter(isObj).map((c) => ({
    name: cstr(c.name, 40), level: cint(c.level, 0, 20), soul: cstr(c.soul, 20), picksDone: !!c.picksDone,
    picks: (Array.isArray(c.picks) ? c.picks : []).slice(0, 16).map((x) => cstr(x, 40)).filter(Boolean),
  }));
  if (isObj(r.interlude)) for (const k of ['job', 'train', 'other']) b.interlude[k] = cint(r.interlude[k], 0, 3);
  for (const key of ['skills', 'xp']) {
    if (!isObj(r[key])) continue;
    for (const [src, m] of Object.entries(r[key]).slice(0, 20)) {
      if (!isObj(m) || src.length > 30) continue;
      b[key][cstr(src, 30)] = Object.fromEntries(Object.entries(m).slice(0, 30).filter(([, n]) => Number.isInteger(n)).map(([k, n]) => [cstr(k, 30), cint(n, 0, 99)]));
    }
  }
  b.eq = (Array.isArray(r.eq) ? r.eq : []).slice(0, 80).filter(isObj).map((e) => ({ name: cstr(e.name, 60), qty: cint(e.qty, 0, 99), ...(e.price != null ? { price: cint(+e.price, 0, 1000000) } : {}) }));
  b.name = cstr(r.name, 60); b.gender = cstr(r.gender, 10); b.override = r.override === true;
  return b;
}
/** Breakthrough names with the player's pick appended, one per occurrence ("Weapon Training: Axes"). */
export function btLabels(b, D) {
  const seen = {};
  return allBt(b, D).map((n) => {
    const i = seen[n] = (seen[n] || 0) + 1; const p = (b.btPicks[n] || [])[i - 1];
    return p ? n + ': ' + p : n;
  });
}

// ---------------------------------------------------------------- outputs
export function toSheet(b, D) {
  const st = stats(b, D); const bu = budgets(b, D); const tot = skillTotals(b, D); const prof = proficiencies(b, D);
  const skills = { ...tot.pts }; for (const [k, n] of Object.entries(tot.exp)) skills[k + ' (Expertise)'] = n;
  const traits = [];
  const r = raceDef(b, D);
  if (r && r.houses) { for (const h of [b.ancestry, b.house2]) { const hh = r.houses.find((x) => x.name === h); if (hh && !hh.two) traits.push(hh.ability); } }
  const er = effRace(b, D); const anc = er && er.ancestries && er.ancestries.find((a) => a.name === b.ancestry);
  if (anc) traits.push(...anc.traits);
  return {
    name: String(b.name).trim().slice(0, 60), line: raceLine(b, D), gender: b.gender || '', main: st.main, sub: st.sub, derived: derive(b, D),
    classes: b.classes.map((c) => [c.name, c.level]), bt: btLabels(b, D), skills,
    inv: b.eq.map((e) => ({ name: e.name.slice(0, 50), qty: e.qty, burden: 1 })), exp: bu.carryExp, clim: Math.max(0, bu.climLeft),
    traits: [...new Set(traits)].slice(0, 40),
    prof: { armor: prof.armor, weapons: prof.weapons },
    game: b.game,
    src: b.override ? 'Created in LyrianVTT with override, needs GM approval' : 'Created in LyrianVTT',
  };
}
const low = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k[0].toLowerCase() + k.slice(1), v]));
/** The .aschar file the official character vault reads. `vaultId` makes a re-import update in place. */
export function toAschar(b, D, vaultId) {
  const s = toSheet(b, D); const [pr, an] = s.line.split(' · ');
  return {
    format: 'angelssword-character', version: 1,
    character: {
      name: s.name, vaultId, race: { primaryRaceName: pr, ancestryName: an }, effectiveMainStats: low(s.main), effectiveSubStats: low(s.sub),
      derivedStats: { hp: s.derived.HP, mana: s.derived.Mana, rp: s.derived.RP, ap: s.derived.AP, evasion: s.derived.Evasion, guard: s.derived.Guard, savebonus: s.derived.Save, initiative: s.derived.Initiative, potency: s.derived.Potency, speed: s.derived.Speed },
      classes: s.classes.map(([name, levels]) => ({ name, levels })), breakthroughs: s.bt.map((name) => ({ name })),
      skills: Object.fromEntries(Object.entries(s.skills).map(([k, n]) => [k, { points: n }])), inventory: s.inv.map((i) => ({ name: i.name, qty: i.qty })),
      resources: { classExp: s.exp }, gender: s.gender || undefined,
    },
  };
}
