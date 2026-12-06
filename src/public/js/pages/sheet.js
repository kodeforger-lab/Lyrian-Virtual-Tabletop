import { html, toast, ago } from '../ui.js';
import { contentBadge } from '../components.js';
import { confirmDeathDialog } from '../death.js';
import { api } from '../api.js';
import { RULES_URL } from '../config.js';
import { pageTitle } from '../components.js';
import { link } from '../ui.js';
import { snd } from '../sound.js';

import { icon, named } from '../symbols.js';
export default function sheet(ctx) {
  const id = ctx.route.params.id;
  let c = null, actions = [], act = 'Heal Injury', saved = '', busy = false, cat = null, adds = null;
  async function patch(body) {
    try { const r = await api.patch('/api/characters/' + api.enc(id), body); c = r.character; saved = 'Saved'; ctx.update(); }
    catch (e) { snd.error(); toast(e.message, 'error'); await ctx.reload(); }
  }
  const hx = (grp, o) => html`<div class="cs-lab">${grp === 'main' ? 'Main stats' : 'Sub stats'}</div><div class="hexes">${Object.entries(o || {}).map(([k, v]) => html`<div class="hex"><div><input type="number" id="h-${grp}-${k}" data-change="stat" data-grp="${grp}" data-k="${k}" value="${v}" min="0" max="99" aria-label="${k}"><span>${k}</span></div></div>`)}</div>`;
  const aw = (a) => [a.exp ? (a.exp > 0 ? '+' : '') + a.exp + ' EXP' : '', a.ip ? (a.ip > 0 ? '+' : '') + a.ip + ' IP' : ''].filter(Boolean).join(' · ');
  // Additions: content from outside the rulebook build. The compendium side (staff-approved) and the homebrew side are chosen separately and never mixed.
  const KINDS = ['Race', 'Class', 'Breakthrough', 'Equipment'];
  function additionsCard() {
    const dead = c.lifeStatus === 'dead';
    const side = (name, title, badge, pool, chosen, none) => {
      const rows = pool.filter((e) => KINDS.includes(e.kind)); const gone = chosen.filter((x) => !x.available);
      return html`<fieldset class="hblist" data-testid="adds-${name}"><legend>${title} ${badge}</legend>
        ${rows.map((e) => html`<label class="chk" for="ad-${e.id}"><input type="checkbox" id="ad-${e.id}" name="${name}" value="${e.id}" ${chosen.some((x) => x.id === e.id) ? 'checked' : ''} ${dead ? 'disabled' : ''}> <span><b>${e.name}</b> <span class="chip">${e.kind}</span>${e.owner && !e.mine ? html` <span class="sub">from ${e.owner.displayName}</span>` : ''}${e.summary ? html`<span class="sub"> ${e.summary}</span>` : ''}</span></label>`)}
        ${rows.length ? '' : html`<div class="sub">${none}</div>`}
        ${gone.map((x) => html`<div class="sub" data-testid="adds-gone">${x.name} (${x.kind}) is no longer available to you. It is removed the next time you save.</div>`)}</fieldset>`;
    };
    return html`<div class="card" data-testid="sheet-additions"><h2>Additions</h2><div class="sub">Content from outside the rulebook build. The two lists are kept apart: staff-approved entries are official, homebrew is not. Your GM decides what is allowed at their table.</div>
      <form class="f" data-form="additions">${side('approved', 'From the compendium: staff-approved', contentBadge({ isOfficial: true }), cat.compendium.approved, adds.compendium, 'Staff have not approved any community content yet.')}
      ${side('homebrew', 'Homebrew: yours and what friends share with you', contentBadge({ isHomebrew: true }), cat.homebrew, adds.homebrew, 'You have no homebrew, and no friend has shared any with you.')}
      ${dead ? '' : html`<div class="row"><button type="submit" class="ib gold" data-testid="adds-save" ${named('Save additions')}>${icon('save')}</button></div>`}</form></div>`;
  }
  return {
    title: () => (c ? c.name : 'Character sheet'), layoutPage: 'sheet',
    async load() { c = (await api.get('/api/characters/' + api.enc(id))).character; actions = (await api.get('/api/reference/interlude-actions').catch(() => ({ actions: [] }))).actions;
      [cat, adds] = await Promise.all([api.get('/api/catalog').catch(() => null), api.get('/api/characters/' + api.enc(id) + '/additions').then((r) => r.additions).catch(() => null)]); },
    tiles() {
      const A = actions.find((x) => x.name === act), cost = A ? A.cost : null;
      return [
        { id: 'sheet:title', req: true, span: 12, html: pageTitle('Character sheet · full format', c.name, '', html`<a class="ib" href="#/characters" ${named("Back to characters")}>${icon("back")}</a><span class="sub" role="status" aria-live="polite">${saved}</span>`) },
        ...(c.lifeStatus === 'dead' ? [{ id: 'sheet:fallen', req: true, span: 12, html: html`<div class="card hi" data-testid="sheet-fallen"><div class="row"><h2 class="grow">Fallen</h2><span class="chip b">Read only</span></div><div>${c.name} fell${c.diedAt ? ' ' + ago(c.diedAt) : ''}${c.deathLocation && c.deathLocation.locationLabel ? ` at ${c.deathLocation.locationLabel}` : ''}.${c.deathCause ? ' ' + c.deathCause : ''}</div><div class="sub">This sheet is kept as a memorial and can no longer be changed.</div><label class="chk" for="sh-mem"><input type="checkbox" id="sh-mem" data-change="memorial" ${c.showMemorial ? 'checked' : ''} data-testid="sheet-memorial"> Show a memorial marker on the world map</label></div>` }]
          : [{ id: 'sheet:world', span: 12, html: (() => { const w = c.worldLocation || {}; const placed = !!w.regionId || w.shrouded; return html`<div class="card" data-testid="sheet-world"><div class="row"><div class="grow"><h2>Where ${c.name} is</h2><div class="sub" data-testid="sheet-where">${placed ? (w.locationLabel || 'Placed on the world map') : 'Not placed on the world map.'}${placed && w.note ? '. ' + w.note : ''}${placed && w.sharedAt ? html` <span data-testid="sheet-shared">Last shared ${new Date(w.sharedAt).toLocaleString()}.</span>` : ''}</div>${w.shrouded ? html`<div class="note warn" data-testid="sheet-shrouded">This place is now shrouded: staff have covered it on the world map. You can move ${c.name} to any revealed region.</div>` : ''}<div class="sub">The world map shows the last place you shared here. It is not part of any game table.</div></div><a class="pill sm" href="#/worldmap?pick=character:${c.id}" data-testid="sheet-pick">Pick on World Map</a>${placed ? html`<button type="button" class="pill sm" data-act="reshare" data-testid="sheet-reshare">Re-share</button><button type="button" class="pill sm" data-act="unplace">Take off the map</button>` : ''}</div><label class="f" for="sh-vis">Who sees ${c.name} on the world map<select id="sh-vis" data-change="worldvis" data-testid="sheet-vis">${[['private', 'Private (Only Me)'], ['friends', 'Friends & Party'], ['public', 'Public (Everyone on World Map)']].map(([k, l]) => html`<option value="${k}" ${(w.visibility || 'private') === k ? 'selected' : ''}>${l}</option>`)}</select></label><div class="row"><span class="sub grow">If ${c.name} dies in play, the death is recorded here or by your GM.</span><button type="button" class="pill sm danger" data-act="die" data-testid="sheet-die">Confirm death</button></div></div>`; })() }]),
        { id: 'sheet:note', span: 12, html: html`<div class="note">This is the full sheet, laid out like the official Angel Sword character sheet. Here between sessions you have full control and can change any value. Once a session starts, changes are made through the game table's controls.</div>` },
        { id: 'sheet:main', req: true, span: 12, html: html`<div class="card hi"><div class="cs-top"><div class="cs-port" aria-hidden="true">${c.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</div><div style="display:flex;flex-direction:column;gap:12px"><input class="cs-name" type="text" id="cs-name" data-change="name" aria-label="Character name" value="${c.name}" maxlength="60" data-testid="sheet-name"><input type="text" id="cs-line" data-change="line" aria-label="Race and ancestry" value="${c.line}" maxlength="60">${hx('main', c.main)}${hx('sub', c.sub)}</div></div>
          <div class="card" style="background:var(--surface-2)"><div class="derived">${Object.entries(c.derived).map(([k, v]) => html`<label for="d-${k}">${k}<input type="number" id="d-${k}" data-change="stat" data-grp="derived" data-k="${k}" value="${v}" min="0" max="999"></label>`)}</div></div></div>` },
        { id: 'sheet:leveling', span: 12, html: html`<div class="card"><h2>Leveling and interlude points</h2><div class="sub">These numbers track what your GM awards during play and between sessions. Granted is the running total. Saved is what you hold now.</div>
          <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">${[['Saved EXP', c.exp], ['Granted EXP', c.expG], ['Saved IP', c.ip], ['Granted IP', c.ipG]].map(([l, v]) => html`<div class="card" style="background:var(--surface-2)"><div class="cs-lab">${l}</div><b style="font-size:1.5rem;color:var(--text-bright)">${v}</b></div>`)}</div>
          <div class="row"><label class="f grow" for="ipact">Interlude action<select id="ipact" data-change="ipact">${actions.map((a) => html`<option ${act === a.name ? 'selected' : ''}>${a.name}</option>`)}</select></label>${cost === null ? html`<span class="sub">No IP cost is stated for this action on the official list. Check the rule and ask your GM.</span>` : cost === 0 ? html`<span class="sub">This action costs no IP.</span>` : html`<button type="button" class="pill gold sm" data-act="spendip" ${c.ip >= cost ? '' : 'disabled'}>Spend ${cost} IP</button><span class="sub">${act === 'Learn Class' ? 'Learn Class also costs 100 EXP per tier. Spend IP here, then level up below.' : 'Cost per the official action list.'}</span>`}${link(RULES_URL + '#interlude', 'Interlude rules in the rulebook')}</div>
          <div class="note">How IP are earned, spent and when they are lost follows the rulebook's Interlude rules. This sheet only keeps count. Your GM can clear saved IP when a new arc starts.</div>
          ${(c.awards || []).length ? html`<h3>Recent awards and spending</h3>${c.awards.slice(0, 6).map((a) => html`<div class="row"><span class="grow">${a.note}</span><span class="chip ${a.ip < 0 ? 'b' : 'g'}">${aw(a)}</span><span class="sub">${ago(a.at)}</span></div>`)}` : ''}</div>` },
        { id: 'sheet:classes', span: 6, html: html`<div class="card"><h2>Classes</h2>${(c.classes || []).map((k, i) => html`<div class="row"><span class="grow">${k[0]}</span><label class="sub row" for="cl-${i}">Level<input type="number" id="cl-${i}" data-change="cls" data-i="${i}" value="${k[1]}" min="0" max="20" style="width:64px"></label></div>`)}${(c.classes || []).length ? '' : html`<div class="sub">No classes yet.</div>`}<div class="row"><span class="grow sub">Class experience</span><b>${c.exp}</b></div>
          ${(c.saves || []).filter((x) => x.gameId).map((x) => html`<div class="row" data-testid="levelup-link"><a class="ib gold sm" href="#/levelup/${x.gameId}" ${named('Level up at ' + x.name)}>${icon('levelup')}</a><span class="sub">Spends only the EXP and IP that table's GM granted.</span></div>`)}${(c.saves || []).some((x) => x.gameId) ? '' : html`<div class="sub">Level-ups happen at a table, in its game lobby. Join a game and choose this character to level up.</div>`}</div>` },
        { id: 'sheet:breakthroughs', span: 6, html: html`<div class="card"><h2>Breakthroughs</h2>${(c.bt || []).map((b) => html`<div>${b}</div>`)}${(c.bt || []).length ? '' : html`<div class="sub">None.</div>`}</div>` },
        { id: 'sheet:skills', span: 6, html: html`<div class="card"><h2>Skills</h2>${Object.entries(c.skills || {}).map(([k, v]) => html`<div class="row"><span class="grow">${k}</span><input type="number" data-change="skill" data-k="${k}" value="${v}" min="0" max="99" style="width:64px" aria-label="${k} points"></div>`)}${Object.keys(c.skills || {}).length ? '' : html`<div class="sub">No skill points spent.</div>`}</div>` },
        ...(cat && adds ? [{ id: 'sheet:additions', span: 12, html: additionsCard() }] : []),
        { id: 'sheet:equipment', span: 6, html: html`<div class="card"><h2>Equipment</h2>${(c.inv || []).map((b) => html`<div>${b.name}${b.source === 'homebrew' ? contentBadge({ isHomebrew: true }) : b.source === 'official' ? contentBadge({ isOfficial: true }) : ''}${b.qty > 1 ? ' ×' + b.qty : ''}</div>`)}${(c.inv || []).length ? '' : html`<div class="sub">Nothing carried.</div>`}<div class="sub">Burden ${(c.inv || []).reduce((a, x) => a + (x.burden || 0) * (x.qty || 1), 0)} of ${c.maxBurden}</div></div>` },
        { id: 'sheet:saves', span: 12, html: html`<div class="card"><h2>Saves</h2><div class="tablewrap"><table><tr><th>Save</th><th>Used by</th></tr>${(c.saves && c.saves.length ? c.saves : [{ name: 'Master sheet', where: 'Not in a campaign yet' }]).map((s) => html`<tr><td>${s.name}</td><td class="sub">${s.where}</td></tr>`)}</table></div></div>` },
      ];
    },
    events: {
      submit: { async additions(f) { const fd = new FormData(f); try { adds = (await api.put('/api/characters/' + api.enc(id) + '/additions', { approvedIds: fd.getAll('approved').map(String), homebrewIds: fd.getAll('homebrew').map(String) })).additions; toast('Additions saved.'); } catch (e) { toast(e.message, 'error'); } ctx.update(); } },
      click: {
        async reshare() { try { await api.patch('/api/characters/' + api.enc(id) + '/world-location', { reshare: true }); toast('Position shared again.'); await ctx.reload(); } catch (e) { toast(e.message, 'error'); } },
        async unplace() { try { await api.patch('/api/characters/' + api.enc(id) + '/world-location', { regionId: null }); await ctx.reload(); } catch (e) { toast(e.message, 'error'); } },
        async die() { if (await confirmDeathDialog({ id, name: c.name })) await ctx.reload(); },
        async spendip() { try { const r = await api.post('/api/characters/' + api.enc(id) + '/spend-ip', { action: act }); c = r.character || c; snd.confirm(); toast('IP spent.'); await ctx.reload(); } catch (e) { snd.error(); toast(e.message, 'error'); } },
      },
      change: {
        async memorial(el) { try { await api.patch('/api/characters/' + api.enc(id) + '/memorial', { show: el.checked }); toast(el.checked ? 'The memorial is shown.' : 'The memorial is hidden.'); await ctx.reload(); } catch (e) { toast(e.message, 'error'); } },
        async worldvis(el) { try { await api.patch('/api/characters/' + api.enc(id) + '/world-location', { visibility: el.value }); toast(el.value === 'private' ? 'Only you see this character on the world map.' : el.value === 'friends' ? 'Friends and people at your tables see this character on the world map.' : 'Everyone sees this character on the world map.'); await ctx.reload(); } catch (e) { toast(e.message, 'error'); } },
        name(el) { patch({ name: el.value.trim() || c.name }); }, line(el) { patch({ line: el.value }); },
        stat(el) { patch({ [el.dataset.grp]: { ...c[el.dataset.grp], [el.dataset.k]: Math.max(0, +el.value || 0) } }); },
        skill(el) { patch({ skills: { ...c.skills, [el.dataset.k]: Math.max(0, +el.value || 0) } }); },
        cls(el) { const cl = c.classes.map((k) => k.slice()); cl[+el.dataset.i][1] = Math.max(0, +el.value || 0); patch({ classes: cl }); },
        ipact(el) { act = el.value; ctx.update(); },
      },
    },
  };
}
