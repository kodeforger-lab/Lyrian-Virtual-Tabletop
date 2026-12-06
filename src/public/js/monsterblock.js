// monsterblock.js: one official monster's full record for the compendium (all of the pack's monster fields: stats, attacks, abilities, actions,
// strategy, how to run it, lore). The wording is the official wording, shown as it was copied; nothing here rewrites it. Read-only.
// A record is fetched when its dropdown is first opened, because the whole list at once would be 84 records with their abilities and actions.
import { html } from './ui.js';
import { api } from './api.js';

const key = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const cache = new Map(); const pending = new Map();
/** The record once it has been loaded: the monster, `null` when it could not be loaded, or `undefined` while it has not been asked for. */
export const monsterNow = (name) => cache.get(key(name));
export function loadMonster(name) {
  const k = key(name);
  if (cache.has(k)) return Promise.resolve(cache.get(k));
  if (!pending.has(k)) pending.set(k, api.get('/api/official/monster/' + encodeURIComponent(name)).then((r) => { cache.set(k, r.monster); return r.monster; }).catch(() => { cache.set(k, null); return null; }).finally(() => pending.delete(k)));
  return pending.get(k);
}

// Labels are the pack's own field names. Only fields that have a value are shown.
const STATS = [['hp', 'HP'], ['mana', 'Mana'], ['ap', 'AP'], ['rp', 'RP'], ['initiative', 'Initiative'], ['evasion', 'Evasion'], ['guard', 'Guard'], ['movementSpeed', 'Movement Speed']];
const MAIN = [['focus', 'Focus'], ['power', 'Power'], ['agility', 'Agility'], ['toughness', 'Toughness']];
const SUB = [['fitness', 'Fitness'], ['cunning', 'Cunning'], ['reason', 'Reason'], ['awareness', 'Awareness'], ['presence', 'Presence']];
const LINES = [['lightAttack', 'Light Attack'], ['heavyAttack', 'Heavy Attack'], ['notableSkills', 'Notable Skills'], ['strongAgainst', 'Strong Against'], ['weakAgainst', 'Weak Against'], ['appearance', 'Appearance'], ['habitat', 'Habitat']];
const cell = (s, rows) => rows.filter(([k]) => s[k]).map(([k, label]) => html`<div class="ms"><dt>${label}</dt><dd>${s[k]}</dd></div>`);

export function monsterBlock(m) {
  if (m === undefined) return html`<div class="sub" role="status">Loading the official entry...</div>`;
  if (m === null) return html`<div class="sub" role="status">The official entry could not be loaded.</div>`;
  const s = m.stats;
  return html`<div class="monblock" data-testid="monster-block">
    <div class="row">${s.type ? html`<span class="chip">${s.type}</span>` : ''}${s.dangerLevel ? html`<span class="chip au">Danger ${s.dangerLevel}</span>` : ''}${s.recommended ? html`<span class="chip">Recommended ${s.recommended}</span>` : ''}</div>
    <dl class="monstats">${cell(s, STATS)}</dl>
    <dl class="monstats">${cell(s, MAIN)}</dl>
    <dl class="monstats">${cell(s, SUB)}</dl>
    ${LINES.filter(([k]) => s[k]).map(([k, label]) => html`<div class="monline"><b>${label}</b> <span class="wording">${s[k]}</span></div>`)}
    ${m.abilities.length ? html`<h3>Abilities</h3>${m.abilities.map((a) => html`<div class="monab"><b>${a.name}</b><div class="wording">${a.text}</div></div>`)}` : ''}
    ${m.actions.length ? html`<h3>Actions</h3>${m.actions.map((a) => html`<div class="monab"><div class="row"><b>${a.name}</b>${a.mana ? html`<span class="chip">${a.mana} Mana</span>` : ''}${a.ap ? html`<span class="chip">${a.ap} AP</span>` : ''}${a.rp ? html`<span class="chip">${a.rp} RP</span>` : ''}${a.range ? html`<span class="chip">${a.range}</span>` : ''}${a.keywords.map((k) => html`<span class="chip t">${k}</span>`)}</div>${a.requirements ? html`<div class="sub">Requirements: ${a.requirements}</div>` : ''}<div class="wording">${a.text}</div></div>`)}` : ''}
    ${m.strategy ? html`<h3>Strategy</h3><div class="wording">${m.strategy}</div>` : ''}
    ${m.runningMonster ? html`<h3>Running Monster</h3><div class="wording">${m.runningMonster}</div>` : ''}
    ${m.lore ? html`<h3>Lore</h3><div class="wording">${m.lore}</div>` : ''}
  </div>`;
}
