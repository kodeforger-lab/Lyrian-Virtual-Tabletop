// entryview.js (v0.5.8): reading one official compendium entry, the same on the Compendium page and on the table. The wording shown is
// the official wording from the app's own copy; nothing here retells a rule. The link goes to the entry at its source: a monster has
// its own page there; for everything else the app knows only the rulebook's address, so that is where the link goes.
import { html } from './ui.js';
import { icon } from './symbols.js';
import { MON_URL, RULES_URL } from './config.js';
import { loadEquipment, equipmentNow, equipCard } from './equipmods.js';
import { loadMonster, monsterNow, monsterBlock } from './monsterblock.js';

/** Where this entry is at its source: { href, label }, or null for an entry that did not come from the official source. */
export function sourceLink(cat, e) {
  if (!e || (e.source && e.source !== 'official')) return null;
  if (cat === 'monsters') return { href: e.officialUrl || MON_URL + encodeURIComponent(e.name), label: `${e.name} at the official source` };
  return { href: RULES_URL, label: 'The official rulebook' };
}
export const sourceRow = (cat, e) => { const s = sourceLink(cat, e); return s ? html`<div class="row" data-testid="entry-source"><a class="linkbtn" href="${s.href}" target="_blank" rel="noopener" data-testid="entry-source-link">${icon('newwindow')} ${s.label}</a><span class="sub">Opens in a new tab.</span></div>` : ''; };
/**
 * The body of an official entry. `refresh(body)` is called once more when something had to be fetched (a monster's block, the
 * equipment list), with the finished body.
 */
export function officialBody(cat, e, refresh) {
  const again = () => refresh && refresh(officialBody(cat, e, null));
  if (cat === 'monsters') { const m = monsterNow(e.name); if (!m && refresh) loadMonster(e.name).then(again).catch(() => {});
    return html`<div class="row">${e.rank ? html`<span class="chip au">${e.rank}</span>` : ''}${e.type ? html`<span class="chip">${e.type}</span>` : ''}${e.danger ? html`<span class="chip">Danger ${e.danger}</span>` : ''}<span class="sub">Region: ${e.region || 'Unassigned'}</span></div>${monsterBlock(m)}`; }
  if (cat === 'equipment') { const eq = equipmentNow(); if (!eq && refresh) loadEquipment().then(again).catch(() => {}); const it = eq && eq.items.find((i) => i.name === e.name); return it ? equipCard(it, eq) : html`<div class="sub">Loading the official equipment...</div>`; }
  const rows = cat === 'classes' ? [['Tier', e.tier], ['Roles', (e.roles || []).join(', ')], ['Requirement', e.reqText]] : cat === 'breakthroughs' ? [['Cost', e.cost], ['Requirement', e.check]] : cat === 'races' ? [['Main stat', e.main], ['Sub stat', e.sub], ['Ancestries', (e.ancestries || []).join(', ')]] : [['Type', e.type]];
  return html`<dl class="kv">${rows.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => html`<dt>${k}</dt><dd>${String(v)}</dd>`)}</dl><div class="sub">The wording is the official wording. The full entry is in the official rulebook.</div>`;
}
