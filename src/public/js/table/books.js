// table/books.js (0.4.0): the reading and writing panels at the table.
//   Compendium: search the compendium; homebrew sits on its own tab and is never mixed in. Each entry opens its official page.
//     v0.4.6 (homebrew package HB-22): the Homebrew tab is the TABLE's list, worked out on the server from the GM: the GM's own entries,
//     what friends share with the GM, and what members shared with this campaign. A player or spectator sees it as "GM's homebrew",
//     read-only. An entry opens as a card over the map; only the GM's card can place a token.
//   Journal: a player's own journal and the party journal (shared, with a conflict check). The GM sees the party journal and can read the
//     players' journals.
//   GM journal: the GM's private notes. Nobody else ever sees them.
//   Rulebook: search the section titles and open the official rulebook at that section. The rules are never retold here, only linked.
import { openCard } from '../overcard.js';
import { officialBody, sourceRow } from '../entryview.js';
import { addTokenAt } from './dialogs.js';
import { placePropFromEntry } from './props.js';
import { PROP_CATEGORIES } from '../rules/homebrew.js';
import { costLine, rollLine } from '../homebrew/ability.js';
import { html, dialog, toast } from '../ui.js';
import { request } from '../api.js';
import { icon, named } from '../symbols.js';
import { dimsOf } from './map.js';

const B = (ui) => ui.books || (ui.books = { comp: { tab: 'comp', q: '' }, journal: { tab: 'me' }, gmj: {}, rules: { q: '' } });
const G = (ctx) => `/api/games/${encodeURIComponent(ctx.store.st.game.id)}`;
/** Load once when a panel first shows; a failed load says so and offers a retry. */
function lazy(ctx, slot, key, fn) {
  if (slot[key + 'At'] || slot[key + 'Busy']) return;
  slot[key + 'Busy'] = true;
  fn().then((r) => { slot[key] = r; slot[key + 'Err'] = ''; }).catch((e) => { slot[key + 'Err'] = (e && e.message) || 'Could not load.'; })
    .finally(() => { slot[key + 'Busy'] = false; slot[key + 'At'] = Date.now(); ctx.rerender(); });
}
const refocus = (id) => { const e = document.getElementById(id); if (e && document.activeElement !== e) { e.focus(); e.setSelectionRange(e.value.length, e.value.length); } };
const reload = (slot, key) => { slot[key + 'At'] = 0; };
const err = (slot, key, act) => (slot[key + 'Err'] ? html`<div class="note" role="alert">${slot[key + 'Err']} <button type="button" class="ib sm" data-act="${act}" ${named('Try again')}>${icon('refresh')}</button></div>` : '');

const FROM = { gm: () => '', friend: (e) => `shared with the GM by ${e.sharedBy ? e.sharedBy.displayName : 'a friend'}`, campaign: (e) => `shared with this table by ${e.sharedBy ? e.sharedBy.displayName : 'a member'}` };
// v0.5.0 (board 12): the panel's category picker (the compendium's seven) and, for props, the prop category. Each side filters its own list.
const CATS = [['monsters', 'Monsters', 'Monster'], ['npcs', 'NPCs', 'NPC'], ['races', 'Races', 'Race'], ['classes', 'Classes', 'Class'], ['breakthroughs', 'Breakthroughs', 'Breakthrough'], ['equipment', 'Equipment', 'Equipment'], ['props', 'Props', 'Prop']];
const kindOf = (cat) => (CATS.find((c) => c[0] === cat) || [])[2];
const propOk = (b, e) => b.cat !== 'props' || !b.pcat || e.propCategory === b.pcat;
const hbItems = (b) => ((b.hb && b.hb.entries) || []).filter((e) => (!b.q || String(e.name).toLowerCase().includes(b.q.toLowerCase())) && (!b.cat || b.cat === 'all' || e.kind === kindOf(b.cat)) && propOk(b, e));
const compItems = (b) => ((b.list && b.list.entries) || []).filter((e) => propOk(b, e));
// v0.5.7: tokens are placed from here, not from a tool on the rail. Every monster, NPC and prop has the button, on the Compendium
// side and on the Homebrew side alike; the server copies the entry onto the map and decides whether this table may use it.
const PLACE_KINDS = ['Monster', 'NPC', 'Prop'];
const placeBtn = (gm, kind, e, side) => (gm && PLACE_KINDS.includes(kind) ? html` <button type="button" class="ib sm xs gold" data-act="rowplace" data-id="${e.id}" data-side="${side}" data-kind="${kind}" data-name="${e.name}" data-testid="comp-row-place" ${named(`Place ${e.name} on the map${kind === 'Prop' ? '' : ' as a token'}`)}>${icon('addtoken')}</button>` : '');
export function compBody(ctx) {
  const b = B(ctx.ui).comp, hb = b.tab === 'hb', gm = ctx.store.st.snap.me.role === 'gm';
  // Two separate requests and two separate lists: the Compendium side and the table's Homebrew side are never joined into one array.
  lazy(ctx, b, hb ? 'hb' : 'list', () => (hb ? request('GET', `${G(ctx)}/table/homebrew`) : request('GET', '/api/compendium', { query: { ...(b.q ? { q: b.q } : {}), category: !b.cat || b.cat === 'all' ? 'monsters' : b.cat } })));
  const items = hb ? hbItems(b) : compItems(b); const cat = !b.cat ? (hb ? 'all' : 'monsters') : (!hb && b.cat === 'all' ? 'monsters' : b.cat);
  const off = hb && b.hb && b.hb.enabled === false;
  return html`<div class="book" data-testid="comp">
    <div class="seg" role="tablist">${[['comp', 'Compendium'], ['hb', gm ? 'Homebrew' : "GM's homebrew"]].map(([k, l]) => html`<button type="button" role="tab" aria-selected="${b.tab === k}" aria-pressed="${b.tab === k}" data-act="comptab" data-t="${k}" data-testid="comptab-${k}">${l}</button>`)}</div>
    <form class="row" data-form="compq"><label class="sr" for="cq">Search</label><input id="cq" name="q" maxlength="60" value="${b.q}" placeholder="Search by name" autocomplete="off" data-input="compq" data-testid="comp-q"></form>
    <div class="row"><label class="f" for="ccat">Category<select id="ccat" data-change="compcat" data-testid="comp-cat">${hb ? html`<option value="all" ${cat === 'all' ? 'selected' : ''}>All categories</option>` : ''}${CATS.map(([k, l]) => html`<option value="${k}" ${cat === k ? 'selected' : ''}>${l}</option>`)}</select></label>${cat === 'props' ? html`<label class="f" for="cpcat">Prop category<select id="cpcat" data-change="comppcat" data-testid="comp-pcat"><option value="">All categories</option>${PROP_CATEGORIES.map((c) => html`<option value="${c.category}" ${b.pcat === c.category ? 'selected' : ''}>${c.category}</option>`)}</select></label>` : ''}</div>
    ${hb ? html`<span class="sub" data-testid="comp-hb-note">${gm ? 'Your homebrew, what friends share with you, and what members shared with this table. Players see this list without controls.' : `What ${b.hb && b.hb.gm ? b.hb.gm.displayName : 'the GM'} has, to look up. Your own homebrew is on the Homebrew page, not here.`}</span>` : ''}
    ${gm ? html`<div class="row"><button type="button" class="ib sm" data-act="blanktoken" data-testid="comp-blank-token" ${named('A blank token, not from an entry')}>${icon('plus')}</button><span class="sub grow" data-testid="comp-place-note">${ctx.ui.placeAt ? 'The next thing you place goes where you right-clicked.' : 'The place button puts it in the middle of the scene, hidden. Right-click the map first to choose the spot.'}</span></div>` : ''}
    ${err(b, hb ? 'hb' : 'list', 'compretry')}
    <ul class="blist">${items.slice(0, 80).map((e) => (hb
      ? html`<li data-key="he-${e.id}"><button type="button" class="linkbtn" data-act="hbopen" data-id="${e.id}" data-testid="comp-hb-entry"><b>${e.name}</b></button> <span class="chip sm" data-testid="hb-badge">Homebrew</span> <span class="sub">${[e.kind, e.type, e.danger, e.region, FROM[e.from] ? FROM[e.from](e) : ''].filter(Boolean).join(' · ')}</span>${placeBtn(gm, e.kind, e, 'hb')}</li>`
      : html`<li data-key="ce-${e.id}">${String(e.id).startsWith('ap:') ? html`<button type="button" class="linkbtn" data-act="compopen" data-id="${e.id}" data-testid="comp-entry"><b>${e.name}</b></button> <span class="chip sm">Staff-approved</span>` : html`<button type="button" class="linkbtn" data-act="offopen" data-id="${e.id}" data-testid="comp-official-entry"><b>${e.name}</b></button>`} <span class="sub">${[e.type || e.kind, e.danger, e.region].filter(Boolean).join(' · ')}</span>${e.officialUrl ? html` <a class="ib sm xs" href="${e.officialUrl}" target="_blank" rel="noopener" ${named(`Open ${e.name}`)}>${icon('newwindow')}</a>` : ''}${placeBtn(gm, kindOf(cat), e, 'comp')}</li>`))}</ul>
    ${(hb ? b.hbBusy : b.listBusy) ? html`<span class="sub">Loading...</span>` : items.length ? (items.length > 80 ? html`<span class="sub">Showing 80 of ${items.length}. Search to narrow it.</span>` : '') : html`<span class="sub" data-testid="comp-empty">${off ? 'Homebrew is turned off for this table.' : hb ? (gm ? 'You have no homebrew yet, and nothing is shared with you or this table.' : 'The GM has no homebrew to show here.') : 'Nothing found.'}</span>`}</div>`;
}

// The entry as a card over the map. The map stays live behind it. Only fields the server sent are shown; a player's copy has no secrets in it.
const SHOW = [['kind', 'Kind'], ['type', 'Type'], ['rank', 'Rank'], ['danger', 'Danger'], ['role', 'Role'], ['region', 'Region'], ['category', 'Category'], ['slot', 'Slot'], ['prerequisite', 'Prerequisite'], ['effect', 'Effect'], ['summary', 'Summary'], ['description', 'Description'], ['text', 'Text'], ['notes', 'Notes']];
function hbCard(ctx, e, hooks) {
  const stats = e.main && typeof e.main === 'object' ? Object.entries(e.main).filter(([, v]) => v !== undefined && v !== null && v !== '') : [];
  const d = dialog({ title: e.name, testid: 'comp-card', body: html`<div class="row">${e.official ? html`<span class="chip sm ok">Staff-approved</span>` : html`<span class="chip sm" data-testid="hb-badge">Homebrew</span>`}${FROM[e.from] && FROM[e.from](e) ? html`<span class="sub">${FROM[e.from](e)}</span>` : ''}</div>
      <dl class="kv">${SHOW.filter(([k]) => e[k] !== undefined && e[k] !== null && e[k] !== '').map(([k, l]) => html`<dt>${l}</dt><dd>${String(e[k])}</dd>`)}${stats.length ? html`<dt>Stats</dt><dd>${stats.map(([k, v]) => `${k} ${v}`).join(', ')}</dd>` : ''}</dl>
      ${Array.isArray(e.abilities) && e.abilities.length ? html`<h3>Abilities</h3><ul class="blist">${e.abilities.map((a) => html`<li><b>${a.n || a.name || 'Ability'}</b> <span class="sub">${[a.cost, a.dice].filter(Boolean).join(' · ')}</span>${a.text ? html`<div>${a.text}</div>` : ''}</li>`)}</ul>` : ''}
      ${Array.isArray(e.actions) && e.actions.length ? html`<h3>Active actions</h3><ul class="blist" data-testid="comp-actions">${e.actions.map((a) => html`<li><b>${a.name}</b> <span class="sub">${[costLine(a), a.range, ...(a.keywords || [])].filter(Boolean).join(' · ')}</span><div class="sub">${rollLine(a, e.main)}</div>${a.effect ? html`<div>${a.effect}</div>` : ''}</li>`)}</ul>` : ''}
      ${e.canPlace && (e.kind === 'Prop' || (e.kind === 'Equipment' && e.scatter)) ? html`<div class="row"><button type="button" class="pill gold" data-act="placeprop" data-testid="comp-place-prop">Place on the map</button><span class="sub grow">Puts ${e.name} on the Props layer in the middle of the scene you are looking at. It is not a token.</span></div>` : ''}
      ${e.canPlace && (e.kind === 'Monster' || e.kind === 'NPC') ? html`<div class="row"><button type="button" class="pill gold" data-act="place" data-testid="comp-place">Place a token</button><span class="sub grow">Puts a hidden token named ${e.name} in the middle of the scene you are looking at.</span></div>` : ''}
      <div class="row"><button type="button" class="pill" data-act="close">Close</button></div>`,
    events: { click: { async placeprop() { if (await placePropFromEntry(e, hooks.render)) d.close(); }, async place() {
      const sc = ctx.activeScene(); if (!sc) { toast('Open a scene first.', 'error'); return; }
      const { cell, cols, rows } = dimsOf(sc);
      try { await request('POST', `${G(ctx)}/table/scenes/${encodeURIComponent(sc.id)}/tokens`, { body: { name: String(e.name).slice(0, 40), x: Math.round((cols * cell) / 2), y: Math.round((rows * cell) / 2), npc: true, hidden: true, entryId: e.id } }); toast(`${e.name} placed, hidden. Reveal it when you are ready.`); d.close(); hooks.render(); } catch (x) { toast((x && x.message) || 'Could not place it.', 'error'); }
    } } } });
  d.el.classList.add('ether');   // v0.5.8: the same see-through card as the Compendium page
}

function editor(id, slot, testid, ro) {
  const t = slot.data ? slot.data.text || '' : '';
  return html`<form class="jform" data-form="jsave" data-j="${id}"><label class="sr" for="jt-${id}">Journal text</label><textarea id="jt-${id}" name="text" maxlength="20000" ${ro ? 'readonly' : ''} data-testid="${testid}">${t}</textarea>
    ${ro ? '' : html`<div class="row"><button type="submit" class="ib sm gold" ${named('Save')}>${icon('save')}</button><span class="sub" role="status">${slot.saved ? 'Saved.' : slot.data && slot.data.updatedAt ? 'Last saved ' + new Date(slot.data.updatedAt).toLocaleString() : ''}</span></div>`}</form>`;
}
export function journalBody(ctx) {
  const b = B(ctx.ui).journal, gm = ctx.store.st.snap.me.role === 'gm', tab = gm && b.tab === 'me' ? 'party' : b.tab;
  const tabs = gm ? [['party', 'Party journal'], ['players', "Players' journals"]] : [['me', 'My journal'], ['party', 'Party journal']];
  const slot = b[tab] || (b[tab] = {});
  lazy(ctx, slot, 'data', () => request('GET', `${G(ctx)}/${tab === 'players' ? 'journals' : 'journal/' + tab}`));
  return html`<div class="book" data-testid="journal">
    <div class="seg" role="tablist">${tabs.map(([k, l]) => html`<button type="button" role="tab" aria-selected="${tab === k}" aria-pressed="${tab === k}" data-act="jtab" data-t="${k}" data-testid="jtab-${k}">${l}</button>`)}</div>
    ${err(slot, 'data', 'jretry')}
    ${tab === 'players' ? html`<div class="blist">${((slot.data && slot.data.journals) || []).map((j) => html`<details><summary>${j.user ? j.user.displayName : 'Player'}</summary><pre class="jtext">${j.text || '(empty)'}</pre></details>`)}${slot.data && !(slot.data.journals || []).length ? html`<span class="sub">No player journals yet.</span>` : ''}</div>`
      : slot.data ? editor(tab, slot, `journal-${tab}`, false) : html`<span class="sub">Loading...</span>`}</div>`;
}
export function gmjBody(ctx) {
  const b = B(ctx.ui).gmj;
  lazy(ctx, b, 'data', () => request('GET', `${G(ctx)}/journal/gm`));
  return html`<div class="book" data-testid="gmj"><span class="sub">Only you can see this.</span>${err(b, 'data', 'jretry')}${b.data ? editor('gm', b, 'journal-gm', false) : html`<span class="sub">Loading...</span>`}</div>`;
}
export function rulesBody(ctx) {
  const b = B(ctx.ui).rules;
  lazy(ctx, b, 'list', () => request('GET', '/api/rulebook', { query: b.q ? { q: b.q } : {} }));
  const secs = (b.list && b.list.sections) || [];
  return html`<div class="book" data-testid="rules">
    <form class="row" data-form="rulesq"><label class="sr" for="rq">Search the rulebook</label><input id="rq" name="q" maxlength="60" value="${b.q}" placeholder="Search section titles" autocomplete="off" data-input="rulesq" data-testid="rules-q"></form>
    ${err(b, 'list', 'rulesretry')}
    <ul class="blist">${secs.slice(0, 100).map((s) => html`<li class="lv${Math.min(3, s.level || 1)}" data-key="rs-${s.index}"><a href="${s.url}" target="_blank" rel="noopener">${s.title}</a></li>`)}</ul>
    ${b.listBusy ? html`<span class="sub">Loading...</span>` : secs.length ? '' : html`<span class="sub">No section matches.</span>`}
    ${b.list ? html`<a class="pill sm" href="${b.list.url}" target="_blank" rel="noopener">Open the full rulebook${b.list.version ? ` (${b.list.version})` : ''}</a>` : ''}</div>`;
}

export function booksActions(ctx, hooks) {
  const ui = ctx.ui, R = () => hooks.render();
  const slotOf = (j) => { const b = B(ui); return j === 'gm' ? b.gmj : b.journal[j]; };
  return {
    click: {
      comptab(el) { const b = B(ui).comp; b.tab = el.dataset.t; if (b.tab === 'hb') reload(b, 'hb'); R(); },   // the table's list is read fresh each time the tab opens: a share may have ended
      async rowplace(el) {
        const sc = ctx.activeScene(); if (!sc) { toast('Open a scene first.', 'error'); return; }
        const { cell, cols, rows } = dimsOf(sc); const P = ui.placeAt && ui.placeAt.sceneId === sc.id ? ui.placeAt : null; const at = P ? { x: P.x, y: P.y } : { x: Math.round((cols * cell) / 2), y: Math.round((rows * cell) / 2) };
        const path = `${G(ctx)}/table/scenes/${encodeURIComponent(sc.id)}`; const name = el.dataset.name;
        try {
          if (el.dataset.kind === 'Prop') await request('POST', `${path}/props`, { body: { ...at, entryId: el.dataset.id } });
          else await request('POST', `${path}/tokens`, { body: { name: String(name).slice(0, 40), ...at, npc: true, hidden: true, entryId: el.dataset.id } });
          ui.placeAt = null; await ctx.store.reload(); toast(el.dataset.kind === 'Prop' ? `${name} placed on the Props layer.` : `${name} placed, hidden. Reveal it when you are ready.`); hooks.render();
        } catch (x) { toast((x && x.message) || 'Could not place it.', 'error'); }
      },
      blanktoken() { const sc = ctx.activeScene(); if (!sc) { toast('Open a scene first.', 'error'); return; } const { cell, cols, rows } = dimsOf(sc); const P = ui.placeAt && ui.placeAt.sceneId === sc.id ? ui.placeAt : { x: (cols * cell) / 2, y: (rows * cell) / 2 }; ui.placeAt = null; addTokenAt(P); },
      // v0.5.8: every entry can be read on the table. An official one opens as the same card over the page that the Compendium page uses.
      offopen(el) { const b = B(ui).comp; const cat = !b.cat || b.cat === 'all' ? 'monsters' : b.cat; const e = compItems(b).find((x) => x.id === el.dataset.id); if (!e) return;
        const body = (x) => html`${sourceRow(cat, e)}${x}`; const card = openCard({ title: e.name, sub: `Compendium · ${(CATS.find((c) => c[0] === cat) || [])[1] || ''} · official`, testid: 'table-entry-card', body: body(officialBody(cat, e, (x) => card && card.update(body(x)))) }); },
      compopen(el) { const b = B(ui).comp; const e = compItems(b).find((x) => x.id === el.dataset.id); if (e) hbCard(ctx, { ...e, kind: kindOf(!b.cat || b.cat === 'all' ? 'monsters' : b.cat), official: true, canPlace: ctx.store.st.snap.me.role === 'gm' }, hooks); },
      hbopen(el) { const e = hbItems(B(ui).comp).find((x) => x.id === el.dataset.id); if (e) hbCard(ctx, e, hooks); },
      compretry() { const b = B(ui).comp; reload(b, b.tab === 'hb' ? 'hb' : 'list'); R(); },
      jtab(el) { B(ui).journal.tab = el.dataset.t; R(); },
      jretry() { const b = B(ui); reload(b.gmj, 'data'); Object.values(b.journal).forEach((s) => s && typeof s === 'object' && reload(s, 'data')); R(); },
      rulesretry() { reload(B(ui).rules, 'list'); R(); },
    },
    change: {
      compcat(el) { const b = B(ui).comp; b.cat = el.value; b.pcat = ''; reload(b, 'list'); R(); },
      comppcat(el) { B(ui).comp.pcat = el.value; R(); },
    },
    input: {
      compq(el) { const b = B(ui).comp; clearTimeout(b.t); b.t = setTimeout(() => { b.q = el.value.trim(); reload(b, 'list'); R(); refocus('cq'); }, 300); },
      rulesq(el) { const b = B(ui).rules; clearTimeout(b.t); b.t = setTimeout(() => { b.q = el.value.trim(); reload(b, 'list'); R(); refocus('rq'); }, 300); },
    },
    submit: {
      compq(f) { const b = B(ui).comp; b.q = String(new FormData(f).get('q') || '').trim(); reload(b, 'list'); R(); },
      rulesq(f) { const b = B(ui).rules; b.q = String(new FormData(f).get('q') || '').trim(); reload(b, 'list'); R(); },
      jsave(f) {
        const j = f.dataset.j, slot = slotOf(j), text = String(new FormData(f).get('text') || '');
        const path = `/api/games/${encodeURIComponent(ctx.store.st.game.id)}/journal/${j}`;
        const body = j === 'party' ? { text, baseRev: (slot.data && slot.data.rev) || 0 } : { text };
        return request('PUT', path, { body }).then((r) => { slot.data = r; slot.saved = true; R(); setTimeout(() => { slot.saved = false; }, 3000); })
          .catch((e) => hooks.say(e && e.status === 409 ? 'Someone else saved the party journal first. Copy your text, then reopen the tab to see theirs.' : (e && e.message) || 'Not saved. Try again.', 'error'));
      },
    },
    /** The party journal changed elsewhere (SSE 'journal'): reload it unless this person has unsaved typing in it. */
    partyChanged() { const s = B(ui).journal.party; if (!s) return; const ta = document.getElementById('jt-party'); if (ta && s.data && ta.value !== (s.data.text || '')) return; reload(s, 'data'); R(); },
  };
}
