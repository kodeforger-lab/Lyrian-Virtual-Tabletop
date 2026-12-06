// rules/enemies.js (v0.5.16): the rulebook's guidance for making enemies, as numbers. Pure: no page, no server, no dice of its own.
// The figures are the rulebook's "Making Enemies" tables (GM section). QUOTES are checked word for word against the stored rulebook by
// tests/api/enemies-rules.test.js. The homebrew creator's "Random stats" button rolls inside these bands; nothing here is a new rule.
export const QUOTES = Object.freeze([
  'Below are guidelines for making enemies for a challenging encounter.',
  'Grunts are weaker enemies and their base stats reflect this.',
  'Average total main stat: Around 13-14 when facing base level players.',
  'All grunts should have only 2 AP and 1 RP.',
  'Grunts should not have many abilities.',
  'Heroics are enemies that are roughly equal in strength to a player character',
  'Average total main stat: Around 18-19 when facing base level players.',
  'Heroics have the same AP and RP as PC’s and should have a decent number of abilities to choose from.',
  'Bosses are more powerful than a player character and have higher stats.',
  'Average total main stat: Around 22-24 when facing base level players.',
  'they regain AP up to their max, normally 4 AP.',
]);
export const BANDS = Object.freeze(['Very Low', 'Low', 'Average', 'High', 'Very High']);
// How often each band is rolled, out of 13: most enemies sit near Average.
export const BAND_WEIGHT = Object.freeze([1, 3, 5, 3, 1]);
export const MAIN = Object.freeze(['Focus', 'Power', 'Agility', 'Toughness']);
// Each band as [lowest, highest]. Where the table says "<5", "<3" or "50+", the open end is closed at a nearby whole number.
export const TIERS = Object.freeze({
  Grunt: Object.freeze({ hp: [[1, 4], [20, 22], [23, 32], [33, 45], [50, 60]], stat: [[1, 2], [2, 3], [3, 4], [4, 5], [6, 6]], total: [13, 14], ap: 2, rp: 1, abilities: 1, actions: 1 }),
  Heroic: Object.freeze({ hp: [[20, 29], [38, 52], [53, 67], [68, 82], [90, 105]], stat: [[1, 2], [3, 4], [4, 5], [5, 6], [7, 8]], total: [18, 19], ap: 4, rp: null, abilities: 2, actions: 3 }),
  Boss: Object.freeze({ hp: [[120, 149], [165, 195], [196, 230], [231, 275], [300, 340]], stat: [[1, 2], [4, 5], [5, 6], [6, 7], [8, 9]], total: [22, 24], ap: null, rp: null, abilities: 3, actions: 4 }),
});
export const tierOf = (rank) => (TIERS[rank] ? rank : 'Grunt');
const pickBand = (rand) => { let n = rand(1, 13); for (let i = 0; i < 5; i++) { n -= BAND_WEIGHT[i]; if (n <= 0) return i; } return 2; };
/**
 * Random stats for an enemy of this rank. rand(min, max) returns a whole number from min to max, both included (the server's dice).
 * Returns { rank, main: { Focus, Power, Agility, Toughness }, derived: { HP, AP?, RP? }, bands: { stat: band name } }.
 * AP and RP are only given where the rulebook gives a figure; Mana is never set, as the tables have none.
 */
export function randomStats(rank, rand) {
  const tier = tierOf(rank), T = TIERS[tier]; let main, bands, total, tries = 0;
  do {   // roll each stat in its own band, until the four add up to about the rulebook's average total
    main = {}; bands = {}; total = 0;
    for (const s of MAIN) { const b = pickBand(rand), [lo, hi] = T.stat[b]; main[s] = rand(lo, hi); bands[s] = BANDS[b]; total += main[s]; }
  } while ((total < T.total[0] - 1 || total > T.total[1] + 1) && ++tries < 200);
  const hb = pickBand(rand), derived = { HP: rand(T.hp[hb][0], T.hp[hb][1]) }; bands.HP = BANDS[hb];
  if (T.ap != null) derived.AP = T.ap; if (T.rp != null) derived.RP = T.rp;
  return { rank: tier, main, derived, bands, total };
}
/** How many always-on abilities and active actions "Random abilities" draws for this rank. */
export const abilityCounts = (rank) => { const T = TIERS[tierOf(rank)]; return { abilities: T.abilities, actions: T.actions }; };
