// routes/homebrewrandom.js (v0.5.16): the homebrew creator's "Random stats" and "Random abilities" for monsters and NPCs.
// Stats are rolled on the server inside the rulebook's Making Enemies bands (public/js/rules/enemies.js). Abilities and actions are drawn
// from the official monster abilities and active actions in the installed data, word for word. Nothing is saved here: the creator puts the
// result in its form, and the person saves as usual, through the same checks as anything they typed.
import { readFileSync } from 'node:fs';
import { v } from '../lib/validate.js';
import { randInt } from '../lib/util.js';
import { activeVersion } from '../data/official.js';
import { randomStats, abilityCounts, tierOf } from '../../public/js/rules/enemies.js';
import { MONSTER_RANKS } from '../../public/js/rules/homebrew.js';
import { checkAbility } from '../../public/js/rules/homebrew-v2.js';

let pool = null, poolVer = '';
const rows = (ver, name) => { try { const j = JSON.parse(readFileSync(new URL(`../data/official/${ver}/clean/${name}.json`, import.meta.url), 'utf8')); return Array.isArray(j) ? j : Object.values(j); } catch { return []; } };
const num = (x) => { const n = Number(String(x || '').trim()); return Number.isInteger(n) && n > 0 && n <= 99 ? n : 0; };
/** The official abilities and actions that fit the creator's fields whole. One that is too long for a field is left out, never cut. */
function load() {
  const ver = activeVersion(); if (pool && poolVer === ver) return pool;
  const abilities = rows(ver, 'monster_abilities').map((a) => ({ n: String(a.name || '').trim(), cost: '', dice: '', text: String(a.descriptionText || '').trim() })).filter((a) => a.n && a.text && a.n.length <= 40 && a.text.length <= 600);
  const actions = rows(ver, 'monster_active_actions').map((a) => {
    const cost = {}; for (const [k, f] of [['mana', 'manaCost'], ['ap', 'apCost'], ['rp', 'rpCost']]) if (num(a[f])) cost[k] = num(a[f]);
    return { name: String(a.name || '').trim(), cost, range: String(a.range || '').trim(), keywords: String(a.keywords || '').split(',').map((k) => k.trim()).filter(Boolean), requirement: String(a.requirements || '').trim(), effect: String(a.descriptionsText || '').trim(), roll: { type: 'none', say: '' } };
  }).filter((a) => a.name && a.effect && a.name.length <= 80 && a.range.length <= 60 && a.requirement.length <= 300 && a.effect.length <= 2000 && a.keywords.length <= 12 && a.keywords.every((k) => k.length <= 40) && !checkAbility(a).errors.length);
  pool = { abilities, actions }; poolVer = ver; return pool;
}
/** n different entries of list, by the server's dice. */
const draw = (list, n) => { const left = [...list], out = []; while (out.length < n && left.length) out.push(left.splice(randInt(0, left.length - 1), 1)[0]); return out; };

export function register(app) {
  const r = app.router;
  r.post('/api/homebrew/random', { auth: 'user', schema: v.obj({ what: v.oneOf(['stats', 'abilities']), rank: v.opt(v.oneOf(['', ...MONSTER_RANKS])) }) }, (ctx) => {
    const rank = tierOf(ctx.body.rank || '');
    if (ctx.body.what === 'stats') return { ...randomStats(rank, randInt), source: 'The rulebook, Making Enemies' };
    const n = abilityCounts(rank), p = load();
    return { rank, abilities: draw(p.abilities, n.abilities), actions: draw(p.actions, n.actions), source: 'Official monster abilities and active actions' };
  });
}
