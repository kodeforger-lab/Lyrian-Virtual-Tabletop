// Brings the builder's own tables up to the official copy (server/data/official/<version>/), following the data pack's AI-NOTES:
//   - rules come from the official fields and wording, never from memory; the original text is kept (requirements, cost wording);
//   - records are matched on trimmed names, and every official record keeps its `ref` (the pack's indexId, which never changes between versions);
//   - numbers arrive as strings and some are not numbers ("Original Weapon + 3000"), so they are parsed defensively and the original text is kept.
// A breakthrough is only restricted by the builder where its requirement sentence is an exact, simple pattern ("Must be a Selkie.",
// "Must have the Wide Circuits II breakthrough."). Every other sentence is shown as the official wording and left for the GM to confirm.
// Nothing here changes a hand-written entry's rules; it only adds `ref` to it.
import { nameKey } from './official.js';

const lc = (s) => String(s || '').trim().toLowerCase();
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
// Sentences keep their own punctuation (the wording is shown as written); `bare` is the same sentence without it, for matching.
const sentences = (t) => clean(t).split(/(?<=[.!?])\s+/).filter(Boolean);
const bare = (s) => s.replace(/[.!?]+$/, '').trim();
const NONE = (t) => !clean(t) || /^[-–—]+$/.test(clean(t));
const first = (t) => bare(sentences(t)[0] || '');

// "100", "1,500" or "1500 Clim" give a number; anything else ("Original Weapon + 3000", "Varies", "-", "") gives null.
export function parseCost(text) {
  const m = /^([\d,]+)(?:\s*clim)?$/i.exec(clean(text));
  return m ? Number(m[1].replace(/,/g, '')) : null;
}

const CATEGORY_BY_TYPE = { 'Divine Arms': 'Weapons', 'Astra Relic': 'Weapons', 'Adventuring Essentials': 'Adventuring' };

/**
 * Items: every official item is in the list. The builder keeps its own price and mod count for the ones it had; the ones it did not have
 * (Ghostblade, Polaris Pair, Timeworn Katana and the four Universal Mods) are added with the official type, and with no price when the
 * official cost is not a number (the GM or the player enters one, as for other "Varies" items). `costText` carries the official cost wording
 * wherever it says more than the flat number, such as "Original Weapon + 3000".
 */
export function mergeItems(items, off, categoryOf) {
  const by = new Map((off.items || []).map((i) => [nameKey(i.name), i]));
  const have = new Set();
  const out = items.map((it) => {
    const o = by.get(nameKey(it.name)); have.add(nameKey(it.name));
    if (!o) return it;
    const e = { ...it, ref: o.ref };
    const cost = clean(o.cost);
    if (cost && !NONE(cost) && !/^varies$/i.test(cost) && !/^free$/i.test(cost) && parseCost(cost) !== it.cost) e.costText = cost;
    if (clean(o.burden) && !NONE(o.burden)) e.burden = clean(o.burden);
    return e;
  });
  for (const o of off.items || []) {
    if (have.has(nameKey(o.name))) continue;
    const cost = clean(o.cost); const n = NONE(cost) ? null : parseCost(cost);
    const e = { name: o.name, type: o.type, category: CATEGORY_BY_TYPE[o.type] || categoryOf(o.type), cost: n, mods: 0, ref: o.ref, added: true };
    if (cost && !NONE(cost) && n === null) e.costText = cost;
    if (clean(o.burden) && !NONE(o.burden)) e.burden = clean(o.burden);
    out.push(e);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Breakthroughs: the hand-written entries stay as they are (with `ref` added); the official ones the builder did not have are generated.
 * `hybrids` are the builder's race-step hybrids; an official "(Race)" breakthrough whose name is a hybrid's becomes that hybrid's automatic entry.
 * Returns { list, req } where `req` is the requirement line for each generated name (the official wording, as written).
 */
export function mergeBreakthroughs(hand, off, { raceNames, ancestryNames, hybrids }) {
  const official = off.breakthroughs || [];
  const handBy = new Map(hand.map((h) => [nameKey(h.name), h]));
  const matchHand = (o) => handBy.get(nameKey(o.name)) || handBy.get(nameKey(o.base));
  const claimed = new Set(); const out = []; const generated = [];
  for (const o of official) { const h = matchHand(o); if (h) { claimed.add(h.name); out.push({ ...h, ref: o.ref }); } else generated.push(o); }
  for (const h of hand) if (!claimed.has(h.name)) out.push(h); // an entry the official copy does not have (kept, without a ref)

  // every name a requirement may point at: ours first, then the official ones (a unique base such as "Blend In" points at "Blend In (Slimefolk)")
  const names = new Map(); for (const h of out) names.set(lc(h.name), h.name); for (const o of generated) names.set(lc(o.name), o.name);
  const bases = new Map(); for (const o of official) { const k = lc(o.base); bases.set(k, bases.has(k) ? null : o.name); }
  const resolve = (x) => {
    const k = lc(x);
    return names.get(k) || names.get(k + ' i') || (bases.get(k) && names.get(lc(bases.get(k)))) || null;
  };
  const whoIs = (x) => {
    const a = ancestryNames.find((n) => lc(n) === lc(x)); if (a) return { ancestries: [a] };
    const r = raceNames.find((n) => lc(n) === lc(x)); return r ? { races: [r] } : null;
  };

  const req = {};
  for (const o of generated) {
    const e = { name: o.name, cost: o.cost == null ? 0 : o.cost, ref: o.ref, official: true }; // `official`: the card shows the pack's own requirement sentence
    const left = [];
    if (o.cost == null) left.push('The official cost is not a number. Ask your GM.');
    const reqText = NONE(o.requirements) ? '' : clean(o.requirements);
    if (reqText) req[o.name] = reqText;
    for (const sentence of sentences(reqText)) {
      const s = bare(sentence); let m;
      if (/^(?:can only be taken|must be taken|must be chosen|can only be chosen) at character creation$/i.test(s)) { e.creation = true; continue; }
      if ((m = /^(.+?) only$/i.exec(s)) && whoIs(m[1])) { Object.assign(e, whoIs(m[1])); continue; }
      if ((m = /^must be (?:an? )?(.+)$/i.exec(s)) && whoIs(m[1])) { Object.assign(e, whoIs(m[1])); continue; }
      if ((m = /^must have (?:purchased )?(?:the )?(.+?)(?: breakthrough)?$/i.exec(s)) && resolve(m[1])) { e.needs = [...(e.needs || []), resolve(m[1])]; continue; }
      left.push(sentence);
    }
    // read from the wording: repeatable, cost that rises with each take, and the plain "+N Mana / +N Burden / +N initiative" upgrades
    const text = o.text || '';
    if (/(?:you may (?:take|select) this breakthrough|this breakthrough (?:can|may) be (?:taken|selected)|can be selected)[^.]*multiple times/i.test(text)) e.repeat = true;
    const step = /each time you take this breakthrough the cost increases by (\d+)[^.]*?maximum of (\d+)/i.exec(text);
    if (step) e.costStep = { add: Number(step[1]), max: Number(step[2]) };
    let fx;
    if ((fx = /^Your maximum mana (?:is increased|increases) by (\d+)$/i.exec(first(text)))) e.effect = { Mana: Number(fx[1]) };
    else if ((fx = /^(?:Your in-combat burden capacity (?:is increased|increases) by|Increases your in-combat burden capacity by) (\d+)$/i.exec(first(text)))) e.effect = { Burden: Number(fx[1]) };
    else if ((fx = /^You gain \+(\d+) to your initiative$/i.exec(first(text)))) e.effect = { Initiative: Number(fx[1]) };
    else if (/^You gain (?:a )?\+\d+(?: bonus)? to .*\b(?:stat|Focus|Power|Agility|Toughness|Fitness)\b/i.test(first(text))) left.push('Not applied by the builder: the GM confirms this bonus.');
    // a hybrid race breakthrough is chosen in the Race step, so it is automatic, as the Faerie-Chimera one is
    const hy = hybrids.find((h) => nameKey(h.name + ' (Race)') === nameKey(o.name) || nameKey(h.name) === nameKey(o.base));
    if (hy) { e.auto = hy.name; e.creation = true; e.races = [...hy.bases]; delete e.ancestries; delete e.needs; delete e.check; } else if (left.length) e.check = left.join(' ');
    out.push(e);
  }
  out.sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name));
  return { list: out, req };
}
