// Skills and skill checks (v0.5.4). The list, the sub stat each skill belongs to, the formula and the target numbers are the rulebook's
// (0.13.3), quoted below word for word; tests/api/skills-rules.test.js fails if a quote is no longer in the official data.
export const QUOTES = [
  { about: 'The formula', text: 'd20 + (Affiliated Sub Stat) + (Main Skill) + (Expertise)' },
  { about: 'Expertise', text: 'Only 1 (the highest) expertise applies per roll.' },
  { about: 'Who sets the number', text: 'The GM chooses a target number based on difficulty.' },
  { about: 'Roguecraft', text: 'Roguecraft: This skill describes your ability to take subterfuge actions. Things like picking locks, rigging traps etc.' },
  { about: 'Perception', text: 'Perception: This skill describes your ability to perceive what is around you, even when not paying full attention.' },
  { about: 'Cunning', text: 'It affects the main skills Deception, Roguecraft and Stealth.' },
  { about: 'Awareness', text: 'It affects the main skills: Animal Husbandry, Insight, Perception, Survival.' },
];
export const SKILLS = {
  Fitness: ['Athletics', 'Riding'],
  Cunning: ['Deception', 'Roguecraft', 'Stealth'],
  Reason: ['Artifice', 'Appraise', 'Common Knowledge', 'Flight', 'History', 'Linguistics', 'Magic', 'Medicine', 'Religion'],
  Awareness: ['Animal Husbandry', 'Insight', 'Perception', 'Survival'],
  Presence: ['Art', 'Intimidation', 'Negotiation'],
};
export const SKILL_NAMES = Object.values(SKILLS).flat();
export const subStatOf = (skill) => Object.keys(SKILLS).find((s) => SKILLS[s].includes(skill)) || null;
// "10 = Initiate Task" ... "30 = Master Task"
export const TARGETS = [[10, 'Initiate'], [15, 'Professional'], [20, 'Expert'], [25, 'Specialist'], [30, 'Master']];
/**
 * The bonus a sheet adds to the d20. `sheet` is a character's data: { sub: { Cunning: 2 }, skills: { Roguecraft: 3, 'Roguecraft, Lockpicking': 2 } }.
 * An expertise is a skill written under its main skill ("Roguecraft, Lockpicking", "Roguecraft: Traps" or "Roguecraft (Traps)"); only the highest counts.
 */
export function skillBonus(sheet, skill) {
  const sub = subStatOf(skill); if (!sub) return null;
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0); const sk = (sheet && sheet.skills) || {};
  let exp = 0; for (const [k, v] of Object.entries(sk)) if (k !== skill && new RegExp(`^${skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[,:(]`, 'i').test(k)) exp = Math.max(exp, n(v));
  const parts = { sub: n(((sheet && sheet.sub) || {})[sub]), skill: n(sk[skill]), expertise: exp };
  return { ...parts, subStat: sub, total: parts.sub + parts.skill + parts.expertise };
}

// Pure: no state, no clock, no page. The tables are frozen.
const deep = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deep); } return o; };
[QUOTES, SKILLS, SKILL_NAMES, TARGETS].forEach(deep);
