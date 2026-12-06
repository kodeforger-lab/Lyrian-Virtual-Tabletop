// homebrewstudio.js: the homebrew editor (v0.3.3). One component, used on the Home page (quick editor) and on the Homebrew page
// (full workspace). Six kinds: race, class, breakthrough, monster, NPC, equipment. Every entry carries the "homebrew" tag, starts
// private or shared by the person's own default, and can be sent to staff. The server checks everything again; nothing here grants access.
import { html, toast, confirmDialog } from './ui.js';
import { api } from './api.js';
import { icon, named } from './symbols.js';
import { contentBadge } from './components.js';
import { openAbilityEditor, costLine, rollLine, loadReference } from './homebrew/ability.js';
import { checkClassTrack, checkClassLevels } from './rules/homebrew-v2.js';
import { boardSections, boardPayload, boardPreview, collectBoard, withBoard, blankBoard, getPath, setPath, ROWS } from './homebrew/fields.js';
import { HB_KINDS, HB_KIND_LABEL, EQUIP_CATEGORIES, hbKind, PROP_KINDS, PROP_KIND_LABEL, PROP_REACH, PROP_CATEGORIES, EQUIP_SLOTS, normalizeHomebrewTags, HB_TAG } from './rules/homebrew.js';

const DANGER = ['F', 'F (B)', 'F+', 'E', 'D', 'D+', 'C', 'EX'];
const MAIN = ['Focus', 'Power', 'Agility', 'Toughness'], DERIVED = ['HP', 'Mana', 'AP', 'RP'];
const words = (s) => String(s).replace(/_/g, ' ');
const REVIEW = { draft: ['Draft', ''], submitted: ['With staff', 'au'], approved: ['Approved', 'g'], rejected: ['Changes asked', 'b'] };
const blank = (kind, share) => ({ id: '', kind, name: '', summary: '', description: '', tags: [HB_TAG], vis: share === 'friends' ? 'friends' : 'private', sharedMode: 'all_friends', sharedWith: [], region: '',
  size: '', speed: '', ancestry: '', traits: [], archetype: '', resources: '', features: [], prerequisite: '', effect: '',
  type: '', role: '', danger: '', main: {}, derived: {}, abilities: [], actions: [], notes: '', faction: '', location: '', locationNotes: '', locationStatus: '', category: 'gear', slot: 'none', burden: 0, rules: '', ...blankBoard() });

let liveListener = null;
export const homebrewBadge = () => contentBadge({ isHomebrew: true });
export const tagChips = (tags) => html`${homebrewBadge()}${(tags || []).filter((t) => t !== HB_TAG).map((t) => html`<span class="chip">${t}</span>`)}`;

/** A read-only card for one entry, in the stat block's style. Used for the live preview and for entries a friend shared. */
export function entryCard(it, o = {}) {
  const stat = (k, v) => (v === '' || v == null ? '' : html`<div class="ms"><dt>${k}</dt><dd>${v}</dd></div>`);
  const line = (k, v) => (v ? html`<div class="monline"><b>${k}</b> ${v}</div>` : '');
  const rows = (title, list, f) => (list && list.length ? html`<h3>${title}</h3>${list.map((x) => html`<div class="monline"><b>${x.n}</b>${f(x)}</div>`)}` : '');
  const k = it.kind;
  return html`<div class="monblock" data-testid="hb-preview"><div class="row"><b>${it.name || 'Unnamed'}</b><span class="chip">${HB_KIND_LABEL[k]}</span>${o.official ? html`${contentBadge({ isOfficial: true })}${(it.tags || []).filter((t) => t !== HB_TAG).map((t) => html`<span class="chip">${t}</span>`)}` : tagChips(it.tags)}</div>
    ${it.summary ? html`<div class="sub">${it.summary}</div>` : ''}
    ${k === 'Monster' || k === 'NPC' ? html`<dl class="monstats">${stat('Type', it.type)}${stat('Role', it.role)}${stat('Danger', it.danger)}${DERIVED.map((d) => stat(d, (it.derived || {})[d]))}${MAIN.map((m) => stat(m, (it.main || {})[m]))}</dl>${rows('Actions and abilities', it.abilities, (a) => html`${a.cost ? html` <span class="chip">${a.cost}</span>` : ''}${a.dice ? html` <span class="chip">${a.dice}</span>` : ''} ${a.text}`)}${(it.actions || []).length ? html`<h3>Active actions</h3>${it.actions.map((a) => html`<div class="monline" data-testid="hb-prev-action"><b>${a.name}</b>${costLine(a) ? html` <span class="chip">${costLine(a)}</span>` : ''}${a.range ? html` <span class="chip">${a.range}</span>` : ''}${(a.keywords || []).map((w) => html` <span class="chip">${w}</span>`)} <span class="sub">${rollLine(a, it.main)}</span>${a.effect ? html`<div>${a.effect}</div>` : ''}</div>`)}` : ''}` : ''}
    ${k === 'NPC' ? html`${line('Faction', it.faction)}${line('Region', it.region)}${line('Last known location', it.location)}${line('Status', it.locationStatus)}${line('Location notes', it.locationNotes)}` : ''}
    ${k === 'Race' ? html`<dl class="monstats">${stat('Size', it.size)}${stat('Speed', it.speed)}</dl>${rows('Traits', it.traits, (a) => html` ${a.text}`)}${line('Ancestry', it.ancestry)}` : ''}
    ${k === 'Class' ? html`${line('Role', it.archetype)}${line('Key stats and resources', it.resources)}${rows('Features', it.features, (a) => html`${a.tier ? html` <span class="chip">${a.tier}</span>` : ''} ${a.text}`)}` : ''}
    ${k === 'Breakthrough' ? html`${line('Prerequisite', it.prerequisite)}${line('Effect', it.effect)}` : ''}
    ${k === 'Prop' ? html`<dl class="monstats">${stat('Category', it.propCategory)}${stat('Type', it.propType)}${stat('Kind', PROP_KIND_LABEL[it.propKind])}${stat('Size', it.widthFt ? `${it.widthFt} by ${it.depthFt || it.widthFt} ft` : '')}${stat('Light', it.light ? `${it.light} ft` : '')}${stat('Click from', it.reach)}</dl>${line('On the map', [it.blocksMove && 'blocks movement', it.blocksSight && 'blocks sight', it.startsHidden && 'starts hidden', it.locked && 'locked'].filter(Boolean).join(', '))}${line('Players read', it.playerText)}${line('GM note', it.gmNote)}` : ''}
    ${k === 'Equipment' ? html`<dl class="monstats">${stat('Category', words(it.category))}${stat('Slot', words(it.slot))}${stat('Burden', it.burden)}</dl>${line('Rules', it.rules)}` : ''}
    ${boardPreview(it)}
    ${it.description ? html`<div class="monline wording">${it.description}</div>` : ''}${it.notes ? html`<div class="monline wording">${it.notes}</div>` : ''}</div>`;
}

/** opts: { compact } (Home page: fewer recent entries, a link to the workspace). Returns { load, tiles(prefix), events }. */
export function studio(ctx, opts = {}) {
  let items = [], shared = [], friends = [], prefs = { defaultHomebrewShare: 'friends' }, kind = 'Monster', d = blank('Monster', 'friends'), errs = [], saved = '', busy = false, fresh = true;
  // v0.5.16: what the two Random buttons last did, said beside them. A monster rolls for its rank (Grunt when none is picked); an NPC rolls as
  // a Heroic, the rulebook's enemy "roughly equal in strength to a player character".
  let rolled = { stats: '', abilities: '' };
  const rankNow = () => (kind === 'NPC' ? 'Heroic' : d.rank || 'Grunt');
  const pid = opts.compact ? 'home' : 'homebrew';
  // Handlers have already read the form and changed the draft, so the next draw must not read the (older) form again.
  const redraw = () => { fresh = true; ctx.update(); };
  const start = (k, it) => { kind = k; d = withBoard(it ? { ...blank(k, 'private'), ...JSON.parse(JSON.stringify(it)) } : blank(k, prefs.defaultHomebrewShare)); errs = []; fresh = true; rolled = { stats: '', abilities: '' }; };
  // Reads what is typed into the form back into the draft, so adding a row or switching sharing never loses work.
  function collect() {
    const f = document.querySelector('form[data-form="hbsave"]'); if (!f) return;
    const g = (n) => { const el = f.elements[n]; return el ? String(el.value) : undefined; };
    for (const n of ['name', 'summary', 'description', 'region', 'size', 'speed', 'ancestry', 'archetype', 'resources', 'prerequisite', 'effect', 'type', 'role', 'danger', 'notes', 'faction', 'location', 'locationNotes', 'locationStatus', 'category', 'slot', 'rules', 'sharedMode']) { const val = g(n); if (val !== undefined) d[n] = val; }
    if (f.elements.burden) d.burden = Math.max(0, Number(f.elements.burden.value) || 0);
    for (const n of ['propCategory', 'propType', 'propKind', 'reach', 'playerText', 'gmNote']) { const val = g(n); if (val !== undefined) d[n] = val; }
    for (const n of ['widthFt', 'depthFt', 'light']) if (f.elements[n]) d[n] = Math.max(n === 'light' ? 0 : 1, Number(f.elements[n].value) || 0);
    for (const n of ['blocksMove', 'blocksSight', 'startsHidden', 'locked']) if (f.elements[n]) d[n] = f.elements[n].checked;
    if (f.elements.tags) d.tags = normalizeHomebrewTags(f.elements.tags.value);
    const vis = f.querySelector('input[name="vis"]:checked'); if (vis) d.vis = vis.value;
    d.sharedWith = [...f.querySelectorAll('input[name="sharedWith"]:checked')].map((x) => x.value);
    collectBoard(f, d);   // v0.5.0: the builder boards' fields (homebrew/fields.js)
    for (const [key, cols] of [['traits', ['n', 'text']], ['features', ['n', 'tier', 'text']], ['abilities', ['n', 'cost', 'dice', 'text']]]) {
      const rows = [...f.querySelectorAll(`[data-list="${key}"]`)]; if (!rows.length && !(d[key] || []).length) continue;
      d[key] = rows.map((row) => Object.fromEntries(cols.map((c) => [c, String(row.querySelector(`[data-col="${c}"]`).value)])));
    }
    for (const [key, names] of [['main', MAIN], ['derived', DERIVED]]) { const o = {}; for (const n of names) { const el = f.elements[`${key}.${n}`]; if (el && el.value !== '') o[n] = Math.max(0, Math.round(Number(el.value) || 0)); } if (f.elements[`${key}.${names[0]}`]) d[key] = o; }
  }
  // Only the fields that belong to this kind are sent; the server refuses the rest.
  function payload() {
    const base = { name: d.name.trim(), summary: d.summary.trim(), description: d.description, tags: d.tags, vis: d.vis };
    if (d.vis === 'friends') { base.sharedMode = d.sharedMode; base.sharedWith = d.sharedMode === 'selected_friends' ? d.sharedWith : []; }
    const rows = (list) => (list || []).filter((x) => x.n && x.n.trim()).map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, String(v).trim()])));
    const stats = { type: d.type, role: d.role, ...(d.danger ? { danger: d.danger } : {}), main: d.main || {}, derived: d.derived || {}, abilities: rows(d.abilities), actions: d.actions || [], notes: d.notes };
    const by = {
      Race: { size: d.size, speed: d.speed, ancestry: d.ancestry, traits: rows(d.traits) },
      Class: { archetype: d.archetype, resources: d.resources, features: rows(d.features) },
      Breakthrough: { prerequisite: d.prerequisite, effect: d.effect },
      Monster: { ...stats, region: d.region },
      NPC: { ...stats, region: d.region, faction: d.faction, location: d.location, locationNotes: d.locationNotes, locationStatus: d.locationStatus },
      Equipment: { category: d.category, slot: d.slot, burden: d.burden, rules: d.rules },
      Prop: { propCategory: d.propCategory || '', propType: d.propType || '', propKind: d.propKind || 'scenery', widthFt: d.widthFt || 5, depthFt: d.depthFt || 5, blocksMove: !!d.blocksMove, blocksSight: !!d.blocksSight, startsHidden: !!d.startsHidden, locked: !!d.locked, reach: d.reach || '5ft', light: d.light || 0, playerText: d.playerText || '', gmNote: d.gmNote || '' },
    };
    return { ...base, ...by[kind], ...boardPayload(kind, d) };
  }
  const err = (field) => { const e = errs.find((x) => x.field === field || x.field.startsWith(field + '.')); return e ? html`<span class="ferr" id="hb-${field}-err">${e.message}</span>` : ''; };
  const txt = (n, label, o = {}) => html`<label class="f" for="hb-${n}">${label}<input id="hb-${n}" name="${n}" value="${d[n] ?? ''}" maxlength="${o.max || 80}" ${o.req ? 'required' : ''} data-testid="hb-${n}">${err(n)}</label>`;
  const area = (n, label, rows = 3, max = 2000) => html`<label class="f" for="hb-${n}">${label}<textarea id="hb-${n}" name="${n}" rows="${rows}" maxlength="${max}" data-testid="hb-${n}">${d[n] ?? ''}</textarea>${err(n)}</label>`;
  const pick = (n, label, list) => html`<label class="f" for="hb-${n}">${label}<select id="hb-${n}" name="${n}" data-testid="hb-${n}">${list.map((x) => html`<option value="${x}" ${d[n] === x ? 'selected' : ''}>${x ? words(x) : 'Not set'}</option>`)}</select></label>`;
  const list = (key, title, cols) => html`<fieldset class="hblist"><legend>${title}</legend>${(d[key] || []).map((row, i) => html`<div class="row" data-list="${key}">${cols.map(([c, label, max]) => html`<label class="f ${c === 'text' ? 'grow' : ''}" for="hb-${key}-${i}-${c}">${label}<input id="hb-${key}-${i}-${c}" data-col="${c}" value="${row[c] ?? ''}" maxlength="${max}"></label>`)}<button type="button" class="ib sm" data-act="hbrowdel" data-list-key="${key}" data-i="${i}" ${named(`Remove this row from ${title}`)}>${icon('minus')}</button></div>`)}<button type="button" class="ib sm" data-act="hbrowadd" data-list-key="${key}" data-testid="hb-add-${key}" ${named(`Add a row to ${title}`)}>${icon('plus')}</button></fieldset>`;
  const nums = (key, names) => html`<div class="row">${names.map((n) => html`<label class="f" for="hb-${key}-${n}">${n}<input id="hb-${key}-${n}" name="${key}.${n}" type="number" inputmode="numeric" min="0" max="${key === 'main' ? 99 : 9999}" value="${(d[key] || {})[n] ?? ''}" class="short"></label>`)}</div>`;
  // v0.4.9 (homebrew package HB-09): every kind's form is a list of named sections. The Homebrew page shows them with a section rail
  // that ticks off as each one has what it needs; the Home page's compact studio shows the same sections one after another.
  const has = (...keys) => keys.some((k) => { const v = d[k]; return Array.isArray(v) ? v.length > 0 : v && typeof v === 'object' ? Object.values(v).some((x) => x !== '' && x !== undefined && x !== null) : v !== undefined && v !== null && String(v).trim() !== '' && v !== 0 && v !== false; });
  const basics = () => html`${txt('name', 'Name', { req: true, max: 60 })}${txt('summary', 'Summary (one or two lines)', { max: 200 })}${area('description', 'Description and lore', 4, 4000)}
      <label class="f" for="hb-tags">Additional tags, separated by commas<input id="hb-tags" name="tags" value="${d.tags.filter((t) => t !== HB_TAG).join(', ')}" maxlength="200" aria-describedby="hb-tags-note" data-testid="hb-tags"></label>
      <div class="row" id="hb-tags-note">${homebrewBadge()}<span class="sub">The Homebrew tag is always kept.</span></div>`;
  const creature = () => [
    ['rank', kind === 'NPC' ? 'Type and role' : 'Type, role and danger', () => html`<div class="row">${txt('type', kind === 'NPC' ? 'Type or alignment' : 'Type', { max: 30 })}${txt('role', 'Role', { max: 30 })}${pick('danger', 'Danger', ['', ...DANGER])}</div>`, has('type', 'role', 'danger')],
    ['resources', 'Resources', () => nums('derived', DERIVED), has('derived')],
    // v0.5.16: Random stats rolls inside the rulebook's Making Enemies bands for the entry's rank; Random abilities draws official monster
    // abilities and active actions, word for word. Both are rolled on the server and only fill the form: nothing is saved until Save.
    ['stats', 'Stats', () => html`${nums('main', MAIN)}<div class="row"><button type="button" class="pill sm" data-act="hbrandstats" data-testid="hb-random-stats" ${busy ? 'disabled' : ''}>Random stats</button><span class="sub" data-testid="hb-random-stats-note">${rolled.stats || `Rolls HP and the four stats for a ${rankNow()}, from the rulebook's Making Enemies tables.`}</span></div>`, has('main')],
    ['abilities', 'Abilities (always on)', () => html`${list('abilities', 'Always-on abilities, as name and text', [['n', 'Name', 40], ['cost', 'Cost', 20], ['dice', 'Roll', 30], ['text', 'Effect', 600]])}<div class="row"><button type="button" class="pill sm" data-act="hbrandabil" data-testid="hb-random-abilities" ${busy ? 'disabled' : ''}>Random abilities</button><span class="sub" data-testid="hb-random-abilities-note">${rolled.abilities || `Draws official monster abilities and active actions for a ${rankNow()}, in the rulebook's own words.`}</span></div>`, has('abilities')],
    // Active actions (board "Monster builder"): built in the shared ability editor, so the table can roll them.
    ['actions', 'Active actions', () => html`<div class="hbacts" data-testid="hb-actions">${(d.actions || []).map((a, i) => html`<div class="row hbact" data-key="act-${i}" data-testid="hb-action"><div class="grow"><b>${a.name}</b> <span class="sub">${[costLine(a), a.range].filter(Boolean).join(' · ')}</span><div class="sub">${rollLine(a, d.main)}</div></div>
        <button type="button" class="ib sm" data-act="hbactedit" data-i="${i}" data-testid="hb-action-edit" ${named(`Edit the action ${a.name}`)}>${icon('edit')}</button><button type="button" class="ib sm danger" data-act="hbactdel" data-i="${i}" ${named(`Remove the action ${a.name}`)}>${icon('trash')}</button></div>`)}
        ${(d.actions || []).length ? '' : html`<div class="sub">None yet. An action has a cost, a range, keywords and a roll the table can make.</div>`}
        <div class="row"><button type="button" class="ib" data-act="hbactadd" data-testid="hb-action-add" ${(d.actions || []).length >= 12 ? 'disabled' : ''} ${named('Add an action in the ability editor')}>${icon('plus')}</button><span class="sub">Up to 12. Each opens in the ability editor.</span></div>${err('actions')}</div>`, has('actions')],
  ];
  let ref = { keywords: [], ranges: [], damageTypes: [] };
  const mineEntries = (k) => [...items, ...shared].filter((x) => x.kind === k && x.id !== d.id);
  const sections = () => { const board = boardSections(kind, { d, err, ref, mine: (k) => mineEntries(k).map((x) => x.name), mineEntries }); return [['basics', 'Name and description', basics, has('name')], ...board.top, ...({
    Race: () => [['size', 'Size and speed', () => html`<div class="row">${txt('size', 'Size', { max: 40 })}${txt('speed', 'Speed and movement')}</div>`, has('size', 'speed')], ['traits', 'Traits', () => html`${list('traits', 'Traits and stat adjustments', [['n', 'Trait', 60], ['text', 'Effect', 600]])}`, has('traits')], ['ancestry', 'Ancestry', () => html`${area('ancestry', 'Ancestry and lineage notes', 2, 1000)}`, has('ancestry')]],
    Class: () => [['role', 'Role and resources', () => html`${txt('archetype', 'Role or archetype', { max: 200 })}${txt('resources', 'Key stats and resources (HP, Mana, AP, RP)', { max: 400 })}`, has('archetype', 'resources')], ['features', 'Features by level', () => html`${list('features', 'Core features and milestones', [['n', 'Feature', 60], ['tier', 'Level or tier', 20], ['text', 'Description', 600]])}`, has('features')]],
    Breakthrough: () => [['req', 'Requirements', () => html`${txt('prerequisite', 'Tier or prerequisite', { max: 300 })}`, has('prerequisite')], ['effect', 'Effect', () => html`${area('effect', 'Effect and rules text', 4)}`, has('effect')]],
    Monster: () => [...creature(), ['lore', 'Habitat and lore', () => html`${txt('region', 'Region', { max: 40 })}${area('notes', 'Tactics and lore', 3)}`, has('region', 'notes')]],
    NPC: () => [...creature(), ['where', 'Faction and world location', () => html`${txt('faction', 'Faction')}<fieldset class="hblist"><legend>World location</legend><div class="row">${txt('region', 'Region', { max: 40 })}${txt('location', 'Settlement or landmark')}${txt('locationStatus', 'Status')}</div>${txt('locationNotes', 'Coordinates or notes', { max: 400 })}</fieldset>`, has('faction', 'region', 'location')], ['lore', 'Lore', () => area('notes', 'Lore', 3), has('notes')]],
    Equipment: () => [['type', 'Category, slot and burden', () => html`<div class="row">${pick('category', 'Category', EQUIP_CATEGORIES)}${pick('slot', 'Equip slot', EQUIP_SLOTS)}<label class="f" for="hb-burden">Burden<input id="hb-burden" name="burden" type="number" min="0" max="9999" step="0.5" value="${d.burden ?? 0}" class="short" data-testid="hb-burden">${err('burden')}</label></div>`, has('category', 'slot')], ['rules', 'Rules text', () => html`${area('rules', 'Modifiers, properties and rules text', 4)}`, has('rules')]],
    // Prop (v0.4.8): a thing on the map, never a token. The type is picked from the official list or typed; picking a category sets the kind.
    Prop: () => [['type', 'Category, type and size', () => html`<div class="row"><label class="f" for="hb-propCategory">Category<select id="hb-propCategory" name="propCategory" data-change="hbpropcat" data-testid="hb-propCategory"><option value="">Choose one</option>${PROP_CATEGORIES.map((c) => html`<option value="${c.category}" ${d.propCategory === c.category ? 'selected' : ''}>${c.category}</option>`)}</select></label><label class="f grow" for="hb-propType">Type (pick or type your own)<input id="hb-propType" name="propType" list="hb-proptypes" maxlength="60" value="${d.propType || ''}" data-testid="hb-propType"><datalist id="hb-proptypes">${((PROP_CATEGORIES.find((c) => c.category === d.propCategory) || {}).types || PROP_CATEGORIES.flatMap((c) => c.types)).map((t) => html`<option value="${t}"></option>`)}</datalist></label><label class="f" for="hb-propKind">Kind<select id="hb-propKind" name="propKind" data-testid="hb-propKind">${PROP_KINDS.map((k) => html`<option value="${k}" ${(d.propKind || 'scenery') === k ? 'selected' : ''}>${PROP_KIND_LABEL[k]}</option>`)}</select></label></div>
      <div class="row"><label class="f" for="hb-widthFt">Width (ft)<input id="hb-widthFt" name="widthFt" type="number" min="1" max="200" step="1" value="${d.widthFt ?? 5}" class="short" data-testid="hb-widthFt"></label><label class="f" for="hb-depthFt">Depth (ft)<input id="hb-depthFt" name="depthFt" type="number" min="1" max="200" step="1" value="${d.depthFt ?? 5}" class="short"></label><label class="f" for="hb-light">Light radius (ft, 0 for none)<input id="hb-light" name="light" type="number" min="0" max="300" step="5" value="${d.light ?? 0}" class="short"></label><label class="f" for="hb-reach">Players can click it from<select id="hb-reach" name="reach">${PROP_REACH.map((r) => html`<option value="${r}" ${(d.reach || '5ft') === r ? 'selected' : ''}>${r === 'anywhere' ? 'Anywhere' : r}</option>`)}</select></label></div>
      `, has('propCategory', 'propType')], ['map', 'On the map', () => html`<fieldset class="fs"><legend>On the map</legend><div class="row" style="flex-wrap:wrap">${[['blocksMove', 'Blocks movement'], ['blocksSight', 'Blocks sight'], ['startsHidden', 'Starts hidden'], ['locked', 'Locked']].map(([k, l]) => html`<label class="opt" for="hb-${k}"><input type="checkbox" id="hb-${k}" name="${k}" ${d[k] ? 'checked' : ''} data-testid="hb-${k}"><span>${l}</span></label>`)}</div></fieldset>
      `, has('blocksMove', 'blocksSight', 'startsHidden', 'locked', 'light')], ['text', 'Text', () => html`${area('playerText', 'What players read when they click it', 3)}${area('gmNote', 'GM-only note (never shown to anyone else)', 2)}`, has('playerText', 'gmNote')]],
  }[kind]()), ...board.rest]; };
  const sharing = () => html`<fieldset class="hblist" id="hb-sharing"><legend>Visibility and friend sharing</legend>
    <label class="chk" for="hb-vis-private"><input type="radio" id="hb-vis-private" name="vis" value="private" ${d.vis !== 'friends' ? 'checked' : ''} data-change="hbvis"> Private: only me</label>
    <label class="chk" for="hb-vis-friends"><input type="radio" id="hb-vis-friends" name="vis" value="friends" ${d.vis === 'friends' ? 'checked' : ''} data-change="hbvis" data-testid="hb-vis-friends"> Shared with friends</label>
    ${d.vis === 'friends' ? html`<label class="f" for="hb-sharedMode">Which friends<select id="hb-sharedMode" name="sharedMode" data-change="hbvis" data-testid="hb-sharedMode"><option value="all_friends" ${d.sharedMode !== 'selected_friends' ? 'selected' : ''}>All friends</option><option value="selected_friends" ${d.sharedMode === 'selected_friends' ? 'selected' : ''}>Only the friends I choose</option></select></label>
      ${d.sharedMode === 'selected_friends' ? (friends.length ? friends.map((f) => html`<label class="chk" for="hb-sw-${f.id}"><input type="checkbox" id="hb-sw-${f.id}" name="sharedWith" value="${f.id}" ${d.sharedWith.includes(f.id) ? 'checked' : ''}> ${f.displayName}</label>`) : html`<div class="sub">You have no friends to choose yet. <a href="#/friends">Find friends</a></div>`) : ''}${err('sharedWith')}` : ''}</fieldset>`;
  const kindTabs = () => html`<div class="${opts.compact ? 'row' : 'hbb-tabs'}" role="group" aria-label="Kind of homebrew">${HB_KINDS.map((k) => html`<button type="button" class="pill sm ${kind === k ? 'gold' : ''}" data-act="hbkind" data-k="${k}" aria-pressed="${kind === k ? 'true' : 'false'}" ${d.id && kind !== k ? 'disabled' : ''} data-testid="hb-kind-${k}">${opts.compact ? HB_KIND_LABEL[k] : k}</button>`)}</div>`;
  const notes = () => html`${saved ? html`<div class="note ok" role="status" aria-live="polite" data-testid="hb-saved">${saved}</div>` : ''}
    ${errs.length ? html`<div class="note bad" role="alert" data-testid="hb-errors">${errs.length === 1 ? errs[0].message : 'Some fields need fixing. Each is marked below.'}</div>` : ''}`;
  const current = () => (d.id ? items.find((x) => x.id === d.id) : null);
  const editor = () => {
    const secs = sections();
    if (opts.compact) return html`<div class="card" data-testid="hb-studio"><div class="row"><h2 class="grow">Homebrew studio</h2><a class="pill sm" href="#/homebrew" data-testid="hb-open-workspace">Open the full workspace</a></div>
    ${kindTabs()}${notes()}
    <form class="f" data-form="hbsave" novalidate>${secs.map(([, , body]) => body())}${sharing()}
      <div class="row"><button type="submit" class="ib gold" data-testid="hb-save" ${busy ? 'disabled' : ''} ${named(d.id ? 'Save changes' : 'Save entry')}>${icon('save')}</button>${d.id ? html`<button type="button" class="ib" data-act="hbnew" data-testid="hb-new" ${named('Start a new entry')}>${icon('plus')}</button>` : ''}</div>
    </form></div>`;
    // The Homebrew page: kind tabs on top, a section rail on the left, the form in the middle, a live preview on the right, and a
    // bottom bar with who sees it, where the entry is on its way to the compendium, and the four actions.
    const it = current(); const [stLabel, stCls] = REVIEW[(it && it.review) || 'draft'] || REVIEW.draft; const locked = !!it && it.review === 'approved';
    return html`<div class="card hbb" data-testid="hb-studio"><div class="row"><h2 class="grow">${d.id ? `Edit ${kind.toLowerCase()}` : `New ${kind.toLowerCase()}`}</h2>${d.id ? html`<button type="button" class="ib" data-act="hbnew" data-testid="hb-new" ${named('Start a new entry')}>${icon('plus')}</button>` : ''}</div>
      ${kindTabs()}${notes()}
      <div class="hbb-grid">
        <nav class="hbb-rail" aria-label="Sections of this entry" data-testid="hb-rail"><ol>${secs.map(([id, title, , done]) => html`<li><a href="#hbsec-${id}" data-act="hbjump" data-s="${id}" class="${done ? 'done' : ''}" data-testid="hb-rail-${id}"><span class="tick" aria-hidden="true"></span><span>${title}</span><span class="sr">${done ? ', filled in' : ', empty'}</span></a></li>`)}</ol><div class="sub">A tick fills in as each section has something in it.</div></nav>
        <form class="f hbb-form" data-form="hbsave" novalidate>
          ${secs.map(([id, title, body]) => html`<section class="hbb-sec" id="hbsec-${id}" aria-labelledby="hbsec-${id}-h" tabindex="-1"><h3 id="hbsec-${id}-h">${title}</h3>${body()}</section>`)}
          <section class="hbb-sec" id="hbsec-sharing" aria-label="Who can see it">${sharing()}</section>
          <div class="hbb-bar" data-testid="hb-bar">
            <div class="row"><span class="chip ${stCls}" data-testid="hb-status">${stLabel}</span><span class="sub grow">${locked ? 'Approved: this copy is locked. The compendium holds the official copy.' : 'Draft, then With staff, then Approved. Staff may ask for changes.'}</span>
              <button type="submit" class="ib gold" data-testid="hb-save" ${busy || locked ? 'disabled' : ''} ${named(d.id ? 'Save changes' : 'Save entry')}>${icon('save')}</button>
              <button type="button" class="ib" data-act="hbdup" data-testid="hb-dup" ${d.id ? '' : 'disabled'} ${named('Duplicate this entry as a new draft')}>${icon('copy')}</button>
              <button type="button" class="ib" data-act="hbsubmit" data-id="${d.id}" data-testid="hb-bar-submit" ${!d.id || (it && (it.review === 'submitted' || it.review === 'approved')) ? 'disabled' : ''} ${named('Send to staff')}>${icon('send')}</button>
              <button type="button" class="ib danger" data-act="hbdel" data-id="${d.id}" data-testid="hb-bar-delete" ${!d.id || locked ? 'disabled' : ''} ${named('Delete this entry')}>${icon('trash')}</button></div>
          </div>
        </form>
        <aside class="hbb-prev" aria-label="Live preview" data-testid="hb-live"><h3>Live preview</h3>${entryCard({ ...d, kind })}<div class="sub">Drawn the way the compendium draws an entry. The Homebrew tag is always on.</div></aside>
      </div></div>`;
  };
  const row = (it) => { const [label, cls] = REVIEW[it.review] || REVIEW.draft; return html`<div class="hbrow" data-key="${it.id}" data-testid="hb-row"><div class="row"><div class="grow"><b>${it.name}</b> <span class="chip">${HB_KIND_LABEL[it.kind] || it.kind}</span> ${homebrewBadge()} <span class="chip ${cls}">${label}</span> <span class="chip">${it.vis === 'friends' ? (it.sharedMode === 'selected_friends' ? `${(it.sharedWith || []).length} chosen friends` : 'All friends') : it.vis === 'private' ? 'Private' : words(it.vis)}</span>${it.summary ? html`<div class="sub">${it.summary}</div>` : ''}${it.review === 'rejected' && it.reviewNote ? html`<div class="note bad" data-testid="hb-review-note">Staff asked for changes: ${it.reviewNote}</div>` : ''}</div>
      <button type="button" class="ib sm" data-act="hbedit" data-id="${it.id}" ${it.review === 'approved' ? 'disabled' : ''} ${named(`Edit ${it.name}`)}>${icon('edit')}</button>
      <button type="button" class="ib sm" data-act="hbshare" data-id="${it.id}" ${it.review === 'approved' ? 'disabled' : ''} ${named(`Share or change who sees ${it.name}`)}>${icon('link')}</button>
      <button type="button" class="ib sm" data-act="hbsubmit" data-id="${it.id}" ${it.review === 'submitted' || it.review === 'approved' ? 'disabled' : ''} data-testid="hb-submit" ${named(`Submit ${it.name} to staff`)}>${icon('send')}</button>
      <button type="button" class="ib sm danger" data-act="hbdel" data-id="${it.id}" ${it.review === 'approved' ? 'disabled' : ''} ${named(`Delete ${it.name}`)}>${icon('trash')}</button></div></div>`; };
  const mine = () => { const show = opts.compact ? items.slice(0, 5) : items; return html`<div class="card" data-testid="hb-mine"><h2>${opts.compact ? 'Recent homebrew' : 'Your homebrew'}</h2>${show.map(row)}${items.length ? '' : html`<div class="sub">Nothing saved yet. Your first entry will appear here.</div>`}${opts.compact && items.length > show.length ? html`<div class="row"><a class="pill sm" href="#/homebrew">See all ${items.length}</a></div>` : ''}</div>`; };
  const fromFriends = () => html`<div class="card" data-testid="hb-shared"><h2>Shared with you by friends</h2>${shared.map((it) => html`<details class="modpick" data-key="${it.id}"><summary><b>${it.name}</b> <span class="chip">${HB_KIND_LABEL[it.kind] || it.kind}</span> ${homebrewBadge()} <span class="sub">from ${it.owner ? it.owner.displayName : 'a friend'}</span></summary>${entryCard(it)}</details>`)}${shared.length ? '' : html`<div class="sub">Nothing is shared with you yet.</div>`}</div>`;
  const fail = (e) => { const f = Array.isArray(e.fields) ? e.fields : []; errs = f.length ? f.map((x, i) => ({ field: x.field || '', message: i === 0 ? e.message : `${x.field} ${x.message}` })) : [{ field: '', message: e.message }]; saved = ''; };
  const refresh = async () => { const [m, s] = await Promise.all([api.get('/api/homebrew'), opts.compact ? { items: [] } : api.get('/api/homebrew', { scope: 'friends' })]); items = m.items || []; shared = s.items || []; };
  return {
    async load() {
      // The rail's ticks and the live preview follow the form: when a field of the builder changes, the entry is read and redrawn.
      // One listener for the whole app, replaced each time the page loads, so nothing piles up.
      if (!opts.compact) { if (liveListener) document.removeEventListener('change', liveListener); liveListener = (e) => { if (e.target.closest && e.target.closest('.hbb-form') && !e.target.dataset.change && document.querySelector('.hbb-form')) { collect(); redraw(); } }; document.addEventListener('change', liveListener); }
      ref = await loadReference();
      const f = await api.get('/api/friends').catch(() => ({ friends: [], prefs })); friends = f.friends || []; prefs = f.prefs || prefs; await refresh(); const want = hbKind(ctx.route.query.kind); if (want && !d.id && !d.name) kind = want; if (!d.id && !d.name) d = blank(kind, prefs.defaultHomebrewShare); },
    tiles() {
      if (fresh) fresh = false; else collect();   // a draft just loaded must not be overwritten by what the old form still shows
      const T = [{ id: `${pid}:hb-editor`, span: 12, html: editor() }];
      T.push({ id: `${pid}:hb-mine`, span: opts.compact ? 12 : 7, html: mine() });
      if (!opts.compact) T.push({ id: `${pid}:hb-shared`, span: 5, html: fromFriends() });
      return T;
    },
    events: {
      click: {
        hbkind(el) { if (d.id) return; collect(); const keep = { name: d.name, summary: d.summary, description: d.description, tags: d.tags, vis: d.vis, sharedMode: d.sharedMode, sharedWith: d.sharedWith }; start(el.dataset.k); Object.assign(d, keep); saved = ''; redraw(); },
        async hbrandstats() {
          collect(); const filled = MAIN.some((n) => (d.main || {})[n] !== undefined && (d.main || {})[n] !== '') || ((d.derived || {}).HP ?? '') !== '';
          if (filled && !(await confirmDialog({ title: 'Roll new stats?', text: 'This replaces HP and the four stats in the form.', yes: 'Roll' }))) return;
          try { const r = await api.post('/api/homebrew/random', { what: 'stats', rank: rankNow() }); d.main = { ...(d.main || {}), ...r.main }; d.derived = { ...(d.derived || {}), ...r.derived };
            rolled.stats = `Rolled for a ${r.rank}: HP ${r.derived.HP} (${r.bands.HP}), stats adding up to ${r.total}. Change any of them, or roll again.`; saved = ''; redraw(); } catch (e) { toast(e.message, 'error'); }
        },
        async hbrandabil() {
          collect(); const have = (d.abilities || []).length + (d.actions || []).length;
          if (have && !(await confirmDialog({ title: 'Draw new abilities?', text: `This replaces the ${have} abilities and actions in the form.`, yes: 'Draw' }))) return;
          try { const r = await api.post('/api/homebrew/random', { what: 'abilities', rank: rankNow() }); d.abilities = r.abilities; d.actions = r.actions;
            rolled.abilities = `Drawn for a ${r.rank}: ${r.abilities.length} always-on and ${r.actions.length} active, in the official wording. Change any of them, or draw again.`; saved = ''; redraw(); } catch (e) { toast(e.message, 'error'); }
        },
        hbrowadd(el) { collect(); const k = el.dataset.listKey; d[k] = [...(d[k] || []), k === 'abilities' ? { n: '', cost: '', dice: '', text: '' } : k === 'features' ? { n: '', tier: '', text: '' } : { n: '', text: '' }]; redraw(); const rows = document.querySelectorAll(`[data-list="${k}"]`); const last = rows[rows.length - 1]; if (last) last.querySelector('input').focus(); },
        async hbactadd() { collect(); const ab = await openAbilityEditor(null, { owner: d.name, main: d.main }); if (!ab) return; d.actions = [...(d.actions || []), ab]; saved = ''; redraw(); },
        async hbactedit(el) { collect(); const i = Number(el.dataset.i); const ab = await openAbilityEditor(d.actions[i], { owner: d.name, main: d.main }); if (!ab) return; d.actions = d.actions.map((x, j) => (j === i ? ab : x)); saved = ''; redraw(); },
        hbactdel(el) { collect(); d.actions = d.actions.filter((_, j) => j !== Number(el.dataset.i)); saved = ''; redraw(); },
        // v0.5.0: the boards' lists of rows, ability slots and pictures (homebrew/fields.js)
        hbrow(el) { collect(); const k = el.dataset.k; const spec = ROWS[k]; if (el.dataset.op === 'del') d[k] = d[k].filter((_, i) => i !== Number(el.dataset.i)); else if ((d[k] || []).length < spec.max) d[k] = [...(d[k] || []), { ...Object.fromEntries(spec.cols.map((c) => [c, ''])), ...(spec.blank || {}) }]; saved = ''; redraw();
          if (el.dataset.op !== 'del') { const all = document.querySelectorAll(`[data-rows="${k}"] [data-row]`); const last = all[all.length - 1]; const f = last && last.querySelector('input:not([type=hidden]),select'); if (f) f.focus(); } },
        async hbabil(el) { collect(); const path = el.dataset.path; const op = el.dataset.op;
          if (op === 'del') { const m = /^(.*)\.(\d+)$/.exec(path); if (m && Array.isArray(getPath(d, m[1])) && m[1] !== 'levels') setPath(d, m[1], getPath(d, m[1]).filter((_, i) => i !== Number(m[2]))); else setPath(d, path, null); saved = ''; redraw(); return; }
          const ab = await openAbilityEditor(op === 'add' ? null : getPath(d, path), { owner: d.name, main: d.main }); if (!ab) return;
          if (op === 'add') setPath(d, path, [...(getPath(d, path) || []), ab]); else setPath(d, path, ab); saved = ''; redraw(); },
        hbimgdel(el) { collect(); d[el.dataset.k] = null; saved = ''; redraw(); },
        hbrowdel(el) { collect(); const k = el.dataset.listKey; d[k] = d[k].filter((_, i) => i !== Number(el.dataset.i)); redraw(); },
        hbnew() { start(kind); saved = ''; redraw(); },
        hbjump(el, e) { e.preventDefault(); const sec = document.getElementById('hbsec-' + el.dataset.s); if (sec) { sec.scrollIntoView({ block: 'start', behavior: 'smooth' }); sec.focus({ preventScroll: true }); } },
        hbdup() { collect(); const copy = JSON.parse(JSON.stringify(d)); start(kind, { ...copy, id: '', name: `${copy.name} (copy)`.slice(0, 60) }); d.id = ''; saved = 'This is a copy. Save it to keep it.'; redraw(); const n = document.getElementById('hb-name'); if (n) n.focus(); },
        hbedit(el) { const it = items.find((x) => x.id === el.dataset.id); if (!it) return; start(it.kind, it); saved = ''; redraw(); const n = document.getElementById('hb-name'); if (n) { n.scrollIntoView({ block: 'center' }); n.focus(); } },
        hbshare(el) { const it = items.find((x) => x.id === el.dataset.id); if (!it) return; start(it.kind, it); saved = ''; redraw(); const s = document.getElementById('hb-vis-friends'); if (s) { s.scrollIntoView({ block: 'center' }); s.focus(); } },
        async hbsubmit(el) { const it = items.find((x) => x.id === el.dataset.id); if (!it) return; if (!(await confirmDialog({ title: 'Submit to staff?', text: `Staff will review "${it.name}" for the official compendium. Your own copy stays yours, and who you share it with does not change.`, yes: 'Submit' }))) return; try { await api.post(`/api/homebrew/${encodeURIComponent(it.id)}/submit`); toast('Sent to staff.'); await refresh(); redraw(); } catch (e) { toast(e.message, 'error'); } },
        async hbdel(el) { const it = items.find((x) => x.id === el.dataset.id); if (!it) return; if (!(await confirmDialog({ title: 'Delete this entry?', text: `"${it.name}" will be removed for you and for anyone you shared it with.`, yes: 'Delete', danger: true }))) return; try { await api.del(`/api/homebrew/${encodeURIComponent(it.id)}`); if (d.id === it.id) start(kind); toast('Deleted.'); await refresh(); redraw(); } catch (e) { toast(e.message, 'error'); } },
      },
      change: { hbvis() { collect(); redraw(); },
        async hbimg(el) { const file = el.files && el.files[0]; if (!file) return; collect();
          if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { errs = [{ field: el.dataset.k, message: 'Choose a PNG, JPEG or WebP picture.' }]; redraw(); return; }
          try { const r = await api.upload(el.dataset.purpose, file); d[el.dataset.k] = (r.asset || r).id; errs = errs.filter((x) => x.field !== el.dataset.k); saved = ''; } catch (e) { errs = [{ field: el.dataset.k, message: e.message }]; }
          el.value = ''; redraw(); }, hbpropcat(el) { collect(); const c = PROP_CATEGORIES.find((x) => x.category === el.value); if (c) d.propKind = c.kind; redraw(); } },
      submit: {
        async hbsave() {
          collect(); errs = [];
          if (!d.name.trim()) errs.push({ field: 'name', message: 'Give it a name.' });
          if (d.vis === 'friends' && d.sharedMode === 'selected_friends' && !d.sharedWith.length) errs.push({ field: 'sharedWith', message: 'Choose at least one friend, or share with all friends.' });
          // The same checks the server makes, made here first so a half-built class or an over-levelled NPC is explained in place.
          const body = payload();
          if (kind === 'Class' && body.levels.length) { const t = checkClassTrack(body.levels); if (t.errors.length) errs.push({ field: 'levels', message: `The class track is not complete: ${t.errors.map((e) => e.message).join('; ')}.` }); }
          if (kind === 'NPC' && body.classes.length) { const t = checkClassLevels(body.classes); if (t.errors.length) errs.push({ field: 'classes', message: `Class levels: ${t.errors.map((e) => e.message).join('; ')}.` }); }
          if (kind === 'Race' && d.raceType === 'ancestry' && !body.parent) errs.push({ field: 'parent', message: 'Pick the main race this ancestry belongs to.' });
          if (errs.length) { saved = ''; redraw(); const bad = document.getElementById('hb-' + errs[0].field) || document.getElementById('hbsec-' + ({ levels: 'track', classes: 'classes', parent: 'kindof' }[errs[0].field] || '')); if (bad) { bad.scrollIntoView({ block: 'center' }); bad.focus(); } return; }
          busy = true;
          try {
            const r = d.id ? await api.patch(`/api/homebrew/${encodeURIComponent(d.id)}`, body) : await api.post('/api/homebrew', { kind, ...body });
            saved = `Saved "${r.item.name}". ${r.item.vis === 'friends' ? 'Your friends can see it.' : 'Only you can see it.'}`; start(kind, r.item); await refresh();
          } catch (e) { fail(e); }
          busy = false; redraw();
        },
      },
    },
  };
}
