// The Compendium page (v0.4.7, homebrew package HB-20 and HB-21).
// Two sides that are never mixed (the owner's rule): the Compendium side is the official copy plus staff-approved copies, the same for
// everyone; the Homebrew side is your own entries and what friends share with you. Each side has its own request, its own list and its own
// drawing code below, so joining them would mean writing deliberately wrong code.
// Categories are on the left with their counts. A tile opens the entry as a card over the page (overcard.js), not a fold-down or a window.
import { PROP_CATEGORIES } from '../rules/homebrew.js';
import { html, dialog, toast } from '../ui.js';
import { entryCard } from '../homebrewstudio.js';
import { api } from '../api.js';
import { MON_URL } from '../config.js';
import { signedIn } from '../state.js';
import { pageTitle, slot } from '../components.js';
import { snd } from '../sound.js';
import { loadEquipment, equipmentNow } from '../equipmods.js';
import { icon, named } from '../symbols.js';
import { openCard } from '../overcard.js';
import { officialBody, sourceRow } from '../entryview.js';
import { COMPENDIUM_CATEGORIES, HB_KINDS_V2 } from '../rules/homebrew-v2.js';

const DORD = ['F', 'F (B)', 'F+', 'E', 'D', 'D+', 'C', 'EX'];
// v0.4.7 (HB-21): one submit path. A compendium entry of any of the seven kinds is made in Homebrew and sent to staff from there.
// This form is only for suggestions that are not compendium entries.
export const SUB_KINDS = ['Map', 'Lore piece', 'Mirane or Lyrian art'];

export function openSubmit(kind = 'Map', onDone) {
  let k = SUB_KINDS.includes(kind) ? kind : 'Map';
  const body = () => html`<form data-form="sub" style="display:flex;flex-direction:column;gap:10px" data-testid="form-submit-entry"><label class="f">What are you submitting<select name="kind" data-change="kind">${SUB_KINDS.map((x) => html`<option ${x === k ? 'selected' : ''}>${x}</option>`)}</select></label><label class="f">Name<input type="text" name="name" required maxlength="60"></label>
    <label class="f">${k === 'Map' ? 'Setting' : k === 'Mirane or Lyrian art' ? 'Subject' : 'Region or habitat'}<input type="text" name="region" placeholder="Where it is found or set"></label><label class="f">Description<textarea name="text" required maxlength="2000"></textarea></label>
    ${k === 'Map' || k === 'Mirane or Lyrian art' ? html`<div class="sub">The image file is attached after staff accept the idea. Art must be your own work.</div>` : ''}<div class="sub">Staff review every entry.</div>
    <div class="row"><button type="submit" class="ib gold" data-testid="submit-entry" ${named('Send to staff')}>${icon('letter')}</button><button type="button" class="ib" data-act="close" ${named('Cancel')}>${icon('close')}</button></div></form>`;
  const d = dialog({ title: 'Submit to staff', body: body(), testid: 'submit-dialog', events: {
    change: { kind: (el) => { k = el.value; d.update(body()); } },
    submit: { async sub(f) { const fd = Object.fromEntries(new FormData(f)); try { await api.post('/api/submissions', { ...fd, kind: k }); snd.confirm(); toast('Sent to staff for review.'); d.close(); onDone && onDone(); } catch (e) { snd.error(); toast(e.message, 'error'); } } },
  } });
}
/** The Submit button's chooser: the seven compendium kinds go to Homebrew; the three other kinds use the form above. */
export function openSubmitChooser(onDone) {
  const d = dialog({ title: 'Submit an entry', testid: 'submit-chooser', body: html`<p>An entry for the compendium is made in Homebrew first, then sent to staff from there. Pick what you are making.</p>
    <div class="row" style="flex-wrap:wrap" data-testid="chooser-kinds">${HB_KINDS_V2.map((k) => html`<a class="pill" href="#/homebrew?kind=${k}" data-act="go" data-testid="choose-${k.toLowerCase()}">${k}</a>`)}</div>
    <p>Something else for the site:</p>
    <div class="row" style="flex-wrap:wrap">${SUB_KINDS.map((k) => html`<button type="button" class="pill" data-act="other" data-k="${k}" data-testid="choose-other">${k}</button>`)}</div>
    <div class="row"><button type="button" class="pill" data-act="close">Close</button></div>`,
    events: { click: { other(el) { d.close(); openSubmit(el.dataset.k, onDone); }, go(el) { d.close(); location.hash = el.getAttribute('href'); } } } });
}

const CAT = (id) => COMPENDIUM_CATEGORIES.find((c) => c.id === id) || COMPENDIUM_CATEGORIES[0];
const SIDE_TEXT = { comp: 'Compendium · official and staff-approved', hb: 'Homebrew · yours and shared by friends' };

export default function compendium(ctx) {
  const qp = ctx.route.query;
  let side = qp.side === 'homebrew' && signedIn() ? 'hb' : 'comp';
  let cat = CAT(qp.category || (qp.tab === 'equipment' ? 'equipment' : 'monsters')).id;
  let q = qp.q || '', sort = 'name', type = 'All', ver = '', card = null, region = 'All', pcat = 'All';   // v0.5.0 (board 11): region filter for monsters and NPCs, category filter for props
  const comp = {};        // Compendium side: category id -> the server's answer for that category
  let compCounts = {};
  let hb = null;          // Homebrew side: every homebrew entry this person may see (their own and friends' shares)
  const need = () => {
    if (side === 'comp' && !comp[cat]) api.get('/api/compendium', { category: cat }).then((r) => { comp[cat] = r; compCounts = r.counts || compCounts; ctx.update(); }).catch((e) => { comp[cat] = { entries: [], types: [], error: e.message }; ctx.update(); });
    if (side === 'hb' && !hb) api.get('/api/catalog', { source: 'homebrew' }).then((r) => { hb = r.homebrew || []; ctx.update(); }).catch(() => { hb = []; ctx.update(); });
    if (cat === 'equipment' && side === 'comp' && !equipmentNow()) loadEquipment().then(() => ctx.update());
  };
  const has = (name) => !q || String(name).toLowerCase().includes(q.toLowerCase());
  const pills = (values, cur) => (values.length > 2 ? html`<div class="row" role="group" aria-label="Filter" style="flex-wrap:wrap">${values.map((r) => html`<button type="button" class="pill sm ${cur === r ? 'gold' : ''}" data-act="ctype" data-v="${r}" aria-pressed="${String(cur === r)}">${r}</button>`)}</div>` : '');

  // ---------------------------------------------------------------- the Compendium side
  const compLine = (e) => (cat === 'monsters' || cat === 'npcs' ? `Region: ${e.region || 'Unassigned'}` : cat === 'classes' ? [`Tier ${e.tier ?? ''}`.trim(), (e.roles || []).join(', ')].filter(Boolean).join(' · ') : cat === 'breakthroughs' ? (e.cost !== undefined ? `Cost ${e.cost}` : '') : cat === 'equipment' ? [e.type, e.costText || (e.cost !== undefined ? `${e.cost} Clim` : '')].filter(Boolean).join(' · ') : cat === 'races' ? [e.main, e.sub].filter(Boolean).join(' and ') : (e.type || ''));
  const compTile = (e) => html`<button type="button" class="cmp-tile" data-act="copen" data-id="${e.id}" data-key="ct-${e.id}" data-testid="compendium-tile"><b>${e.name}</b>
      <span class="row">${e.rank ? html`<span class="chip au">${e.rank}</span>` : ''}${(cat === 'monsters' || cat === 'npcs') && e.type ? html`<span class="chip">${e.type}</span>` : ''}${e.danger ? html`<span class="chip ${DORD.indexOf(e.danger) >= 4 ? 'b' : ''}">Danger ${e.danger}</span>` : ''}${e.summon ? html`<span class="chip t">Summon</span>` : ''}${e.source === 'staff_approved' ? html`<span class="chip ok" data-testid="approved-tag">Staff-approved</span>` : ''}</span>
      <span class="sub">${compLine(e)}</span></button>`;
  const hasRegion = () => cat === 'monsters' || cat === 'npcs';
  // Counts beside each choice, worked out from the list being shown (one side at a time: the two sides are never added together).
  const tally = (list, key, blank) => { const m = new Map(); for (const e of list) { const k = e[key] || blank; m.set(k, (m.get(k) || 0) + 1); } return m; };
  const regionPick = (list) => { const m = tally(list, 'region', 'Unassigned'); return html`<label class="row sub" for="cregion">Region<select id="cregion" data-change="cregion" data-testid="compendium-region"><option value="All">All regions (${list.length})</option>${[...m.keys()].sort().map((k) => html`<option value="${k}" ${region === k ? 'selected' : ''}>${k} (${m.get(k)})</option>`)}</select></label>`; };
  const propPick = (list) => { const m = tally(list, 'propCategory', ''); return html`<label class="row sub" for="cpcat">Prop category<select id="cpcat" data-change="cpcat" data-testid="compendium-propcat"><option value="All">All categories (${list.length})</option>${PROP_CATEGORIES.map((c) => html`<option value="${c.category}" ${pcat === c.category ? 'selected' : ''}>${c.category} (${m.get(c.category) || 0})</option>`)}</select></label>`; };
  function compList() {
    const r = comp[cat]; if (!r) return null;
    const cmp = { name: (a, b) => a.name.localeCompare(b.name), danger: (a, b) => DORD.indexOf(b.danger) - DORD.indexOf(a.danger) || a.name.localeCompare(b.name), type: (a, b) => String(a.type || '').localeCompare(String(b.type || '')) || a.name.localeCompare(b.name), region: (a, b) => String(a.region || '').localeCompare(String(b.region || '')) || a.name.localeCompare(b.name) }[sort];
    return r.entries.filter((e) => (type === 'All' || e.type === type) && (region === 'All' || !hasRegion() || (e.region || 'Unassigned') === region) && (pcat === 'All' || cat !== 'props' || e.propCategory === pcat) && has(e.name)).sort(cmp);
  }
  function compCardBody(e) {
    if (e.source === 'staff_approved') return html`<div class="row"><span class="chip ok">Staff-approved</span><span class="sub">Made by a player and accepted by staff as official.</span></div>${cat === 'monsters' || cat === 'npcs' ? entryCard({ ...e, kind: e.kind === 'npc' ? 'NPC' : 'Monster' }, { official: true }) : entryCard(e, { official: true })}`;
    // v0.5.8: the official entry's body and its link to the source are entryview.js, shared with the table
    return html`${sourceRow(cat, e)}${officialBody(cat, e, (b) => { if (card && card.id === e.id) card.api.update(html`${sourceRow(cat, e)}${b}`); })}`;
  }
  // ---------------------------------------------------------------- the Homebrew side
  const hbOf = (id) => (hb || []).filter((e) => e.kind === CAT(id).kind);
  const hbTile = (e) => html`<button type="button" class="cmp-tile" data-act="hopen" data-id="${e.id}" data-key="ht-${e.id}" data-testid="homebrew-tile"><b>${e.name}</b>
      <span class="row"><span class="chip hb" data-testid="hb-badge">Homebrew</span>${e.type ? html`<span class="chip">${e.type}</span>` : ''}${e.danger ? html`<span class="chip">Danger ${e.danger}</span>` : ''}</span>
      <span class="sub">${e.mine ? 'Yours' : `Shared by ${e.owner ? e.owner.displayName : 'a friend'}`}</span></button>`;
  const hbCardBody = (e) => html`<div class="row"><span class="chip hb">Homebrew</span><span class="sub">${e.mine ? 'Yours. Edit it on the Homebrew page.' : `Shared with you by ${e.owner ? e.owner.displayName : 'a friend'}.`}</span></div>${entryCard(e)}${e.mine ? html`<div class="row"><a class="pill" href="#/homebrew">Open Homebrew</a></div>` : ''}`;

  const show = (id, title, sub, body, opener) => { card = { id, api: openCard({ title, sub, body, testid: 'compendium-card', onClose: () => { card = null; if (opener && opener.isConnected) opener.focus(); } }) }; };

  return {
    title: 'Compendium',
    async load() { const r = await api.get('/api/compendium', { category: cat }); comp[cat] = r; compCounts = r.counts || {}; ver = r.version || ''; need(); },
    tiles() {
      need();
      const c = CAT(cat), sideHb = side === 'hb';
      const count = (id) => (sideHb ? (hb ? hbOf(id).length : '') : (compCounts[id] ?? ''));
      const sideSwitch = html`<div class="seg" role="group" aria-label="Which side" data-testid="cside">${[['comp', SIDE_TEXT.comp], ...(signedIn() ? [['hb', SIDE_TEXT.hb]] : [])].map(([k, l]) => html`<button type="button" data-act="cside" data-v="${k}" aria-pressed="${String(side === k)}" data-testid="cside-${k}">${l}</button>`)}</div>`;
      const cats = html`<nav class="cmp-cats" aria-label="Categories">${COMPENDIUM_CATEGORIES.map((x) => html`<button type="button" class="cmp-cat" data-act="ccat" data-v="${x.id}" aria-current="${String(cat === x.id)}" data-testid="ccat-${x.id}"><span>${x.label}</span><span class="n" data-testid="ccount-${x.id}">${count(x.id)}</span></button>`)}</nav>`;
      let main;
      if (!sideHb) {
        const r = comp[cat], list = compList(), types = r ? ['All', ...(r.types || [])] : ['All'];
        main = html`<div class="card"><div class="row"><label class="grow f"><span class="sr">Search ${c.label}</span><input type="search" id="cfind" data-input="cfind" aria-label="Search ${c.label}" placeholder="Search ${r ? r.entries.length : ''} ${c.label.toLowerCase()}" value="${q}" data-testid="compendium-search"></label>${cat === 'monsters' ? html`<label class="row sub" for="csort">Sort<select id="csort" data-change="csort" data-testid="compendium-sort">${[['name', 'A to Z'], ['danger', 'Danger'], ['type', 'Type'], ['region', 'Region']].map(([k, l]) => html`<option value="${k}" ${sort === k ? 'selected' : ''}>${l}</option>`)}</select></label>` : ''}${r && hasRegion() ? regionPick(r.entries) : ''}${r && cat === 'props' ? propPick(r.entries) : ''}</div>
            ${pills(types, type)}<div class="note">Names, ranks, types and danger ratings are the official ones. Entries marked Staff-approved were made by players and accepted by staff. ${cat === 'monsters' ? html`The official list gives no region, so an official monster shows as Unassigned until staff tag it. ` : ''}Source: <a href="${MON_URL}" target="_blank" rel="noopener">the official compendium</a>${ver ? `, version ${ver}` : ''}.</div></div>
          <div class="cmp-grid" data-testid="compendium-list">${list === null ? html`<div class="sub">Loading.</div>` : list.length ? list.map(compTile) : html`<div class="sub" data-testid="compendium-empty">${r && r.entries.length ? `No ${c.label.toLowerCase()} match.` : `No ${c.label.toLowerCase()} yet. They appear here when staff approve some.`}</div>`}</div>`;
      } else {
        const all = hb ? hbOf(cat) : null; const list = hb ? all.filter((e) => has(e.name) && (pcat === 'All' || cat !== 'props' || e.propCategory === pcat)).sort((a, b) => a.name.localeCompare(b.name)) : null;
        main = html`<div class="card"><div class="row"><label class="grow f"><span class="sr">Search your ${c.label}</span><input type="search" id="cfind" data-input="cfind" aria-label="Search homebrew ${c.label}" placeholder="Search homebrew ${c.label.toLowerCase()}" value="${q}" data-testid="compendium-search"></label>${all && cat === 'props' ? propPick(all) : ''}<a class="pill sm" href="#/homebrew">Open Homebrew</a></div>
            <div class="note">Homebrew is not official. Only you and the friends you share with see it, and it is never part of the Compendium side.</div></div>
          <div class="cmp-grid" data-testid="homebrew-list">${list === null ? html`<div class="sub">Loading.</div>` : list.length ? list.map(hbTile) : html`<div class="sub" data-testid="compendium-empty">You have no homebrew ${c.label.toLowerCase()}, and no friend shares any with you.</div>`}</div>`;
      }
      return [
        { id: 'compendium:header', req: true, span: 12, html: slot('comp-head', '16/3') },
        { id: 'compendium:title', req: true, span: 12, html: pageTitle('Compendium' + (ver ? ' · official version ' + ver : ''), sideHb ? 'Homebrew' : c.label, '', signedIn() ? html`<button type="button" class="ib gold" data-act="submit" data-testid="submit-entry-open" ${named('Submit an entry')}>${icon('send')}</button>` : '') },
        { id: 'compendium:tabs', req: true, span: 12, html: sideSwitch },
        { id: 'compendium:list', req: true, span: 12, html: html`<div class="cmp" data-side="${side}" data-testid="compendium-body">${cats}<div class="cmp-main">${main}</div></div>` },
      ];
    },
    events: {
      click: {
        cside(el) { side = el.dataset.v === 'hb' && signedIn() ? 'hb' : 'comp'; type = 'All'; ctx.update(); },
        ccat(el) { cat = CAT(el.dataset.v).id; type = 'All'; sort = 'name'; region = 'All'; pcat = 'All'; ctx.update(); },
        ctype(el) { type = el.dataset.v; ctx.update(); },
        copen(el) { const e = side === 'comp' && comp[cat] && comp[cat].entries.find((x) => x.id === el.dataset.id); if (e) show(e.id, e.name, CAT(cat).label, compCardBody(e), el); },
        hopen(el) { const e = side === 'hb' && (hb || []).find((x) => x.id === el.dataset.id); if (e) show(e.id, e.name, 'Homebrew ' + CAT(cat).label, hbCardBody(e), el); },
        submit() { openSubmitChooser(() => ctx.reload()); },
      },
      input: { cfind(el) { q = el.value; ctx.update(); } },
      change: { csort(el) { sort = el.value; ctx.update(); }, cregion(el) { region = el.value; ctx.update(); }, cpcat(el) { pcat = el.value; ctx.update(); } },
    },
  };
}
