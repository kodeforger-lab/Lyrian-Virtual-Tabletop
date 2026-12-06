// views.js: renders each builder step from the wizard state. No state changes here; events are wired in pages/create.js.
import { html, raw, hasImg } from '../ui.js';
import { state } from '../state.js';
import { slot } from '../components.js';
import * as R from '../rules/build.js';
import * as L from '../rules/levelup.js';

import { icon, named } from '../symbols.js';
import { btFor, itemFor, raceFor, ancFor, classFor, artFor } from './official.js';
const PENDING = 'Official wording syncs from the Angel Sword site.';
// Official wording is laid out here exactly as the data pack has it. Where a piece is not loaded (or not in the data) the old note stays.
const pend = (has) => (has ? '' : html`<div class="sub">${PENDING}</div>`);
const wording = (text) => (text ? html`<div class="official">${text}</div>` : '');
const real = (s) => (s && s !== '-' ? s : '');
// Official art, when it has been saved on this computer: a picture that fills its frame, cropped the way the official data says (top, middle or bottom).
function artImg(S, kind, name, size) {
  const a = artFor(S, kind, name); const src = a && (a[size] || a.sm || a.lg);
  return src ? html`<img class="bld-img ${a.align}" src="${src}" alt="" loading="lazy" decoding="async">` : '';
}
// A race card shows the staff's own picture for its media slot when there is one, then the official art, then the empty slot.
function raceArt(S, r) {
  const id = 'builder-race-' + raceKey(r.name); const s = ((state.get('site') || {}).slots || {})[id];
  if (!(s && hasImg(s.live)) && artFor(S, 'race', r.name)) return html`<div class="bld-art" aria-hidden="true">${artImg(S, 'race', r.name, 'sm')}</div>`;
  return slot(id, '3/2');
}
function abilityBlock(a) {
  if (!a) return '';
  const costs = [a.mana && 'Mana ' + a.mana, a.ap && 'AP ' + a.ap, a.rp && 'RP ' + a.rp, real(a.range) && 'Range ' + a.range, a.keywords && a.keywords.length ? a.keywords.join(', ') : '', real(a.other)].filter(Boolean).join(' · ');
  return html`<div class="official-ab"><b>${a.name}</b>${costs ? html` <span class="sub">${costs}</span>` : ''}${real(a.requirement) ? html`<div class="official"><i>Requirement:</i> ${a.requirement}</div>` : ''}${wording(a.text)}</div>`;
}
function levelWording(l) {
  if (!l) return '';
  if (l.kind === 'key') return l.key ? html`<div class="official-ab"><b>${l.key.name}</b>${l.key.benefits.map((x) => wording(x))}${abilityBlock(l.key.associated)}</div>` : '';
  if (l.kind === 'ability') return abilityBlock(l.ability);
  return wording(l.text);
}
const dots = (n) => '●'.repeat(n) + '○'.repeat(5 - n);
const money = (n) => (n == null ? 'Varies' : n === 0 ? 'Free' : n.toLocaleString() + ' Clim');
const sgn = (n) => (n > 0 ? '+' + n : String(n));
const raceKey = (n) => String(n).toLowerCase();

// ---------------------------------------------------------------- shell pieces
export function pips(S) {
  return html`<div class="bld-pips" role="list" aria-label="Builder steps">${R.STEPS.map((s, i) => html`<button type="button" role="listitem" class="bld-pip ${i < S.step ? 'done' : ''} ${i === S.step ? 'cur' : ''}" data-act="pip" data-i="${i}" title="${s.label}" ${i > S.maxStep ? 'disabled' : ''} ${i === S.step ? 'aria-current="step"' : ''} data-testid="pip-${s.id}"><i>${i + 1}</i><span>${s.label}</span></button>`)}</div>`;
}
export function budget(label, left, total, extra = null, warn = false) {
  const pct = total > 0 ? Math.max(0, Math.min(100, (left / total) * 100)) : 0;
  return html`<div class="bld-budget ${warn ? 'over' : ''}"><span class="bld-bl">${label}</span><div class="bld-track" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${Math.max(0, left)}" aria-label="${label}"><i style="width:${pct}%"></i></div><b data-testid="budget-${label.toLowerCase().replace(/\W+/g, '-')}">${left} / ${total}</b>${extra || ''}</div>`;
}
export function overrideToggle(S) {
  return html`<button type="button" class="chip tog ${S.b.override ? 'on' : ''}" data-act="override" aria-pressed="${(!!S.b.override) ? 'true' : 'false'}" title="Skip requirements and budgets. The sheet is marked for GM approval." data-testid="override">Override</button>`;
}
export function guideBox(S, text) {
  if (!S.guideOpen) return html`<button type="button" class="ib sm" data-act="guide" ${named("Show guide")}>${icon("guide")}</button>`;
  return html`<div class="bld-guide"><div class="bld-guide-art">${slot('builder-guide', '2/3')}</div><div class="bld-say" role="status" aria-live="polite"><div class="bld-plate">${S.guide.name} <span>${S.guide.role}</span><button type="button" class="ib xs bld-x" data-act="guide" ${named('Hide guide')}>${icon('close')}</button></div><p data-testid="guide-line">${text}</p></div></div>`;
}
export function navBar(S, { canNext, nextLabel = 'Next', canBack = true, showReset = false }) {
  const nextSym = nextLabel === 'Next' ? 'next' : 'check';
  return html`<div class="bld-nav"><button type="button" class="ib" data-act="back" ${canBack ? '' : 'disabled'} data-testid="bld-back" ${named("Back")}>${icon("back")}</button>${showReset ? html`<button type="button" class="ib" data-act="statreset" ${named("Reset")}>${icon("reset")}</button>` : ''}<span class="grow"></span><button type="button" class="ib gold" data-act="next" ${canNext ? '' : 'disabled'} data-testid="bld-next" ${named(nextLabel)}>${icon(nextSym)}</button></div>`;
}
export function stepErrors(S) {
  const id = R.STEPS[S.step].id; if (['race', 'stats', 'review'].includes(id)) return '';
  const errs = S.errors.filter((e) => e.step === id);
  return errs.length ? html`<ul class="note err" role="alert" data-testid="step-errors">${errs.slice(0, 4).map((e) => html`<li>${e.msg}</li>`)}</ul>` : '';
}

// ---------------------------------------------------------------- 1. race
function gameStep(S) {
  return html`<h2>Choose your game</h2><div class="bld-games">${S.D.games.map((g) => html`<button type="button" class="bld-game ${S.b.game === g.id ? 'on' : ''}" data-act="game" data-id="${g.id}" ${g.soon ? 'disabled' : ''} aria-pressed="${(S.b.game === g.id) ? 'true' : 'false'}" data-testid="game-${g.id}"><span class="bld-glyph" aria-hidden="true">${g.name[0]}</span><b>${g.name}</b><span class="sub">${g.blurb}</span>${g.soon ? html`<span class="chip sm">Coming soon</span>` : ''}</button>`)}</div>${S.b.game === 'mirane' ? html`<div class="note">Mirane content limits sync from the official data. Everything is listed for now.</div>` : ''}`;
}
function raceLine(r) { return r.choice ? '+1 main stat of your choice, +1 sub stat of your choice' : r.special ? 'Two hybrid types, each at a cost' : `+1 ${r.main}, +1 ${r.sub}`; }
function raceStep(S) {
  return html`<h2>Choose your race</h2><div class="bld-grid races">${S.D.races.map((r) => html`<button type="button" class="bld-card race ${S.b.race === r.name ? 'on' : ''}" data-act="race" data-name="${r.name}" aria-pressed="${(S.b.race === r.name) ? 'true' : 'false'}" data-testid="race-${raceKey(r.name)}">${raceArt(S, r)}<div class="bld-card-body"><b>${r.name}</b><div class="bld-bonus">${raceLine(r)}</div>${pend(raceFor(S, r.name))}${r.ancestries && r.ancestries.length ? html`<span class="chip sm">${r.ancestries.length} ancestries</span>` : r.houses ? html`<span class="chip sm">${r.houses.length} houses</span>` : r.special ? html`<span class="chip sm">${r.hybrids.length} hybrids</span>` : ''}</div></button>`)}</div>${racePanel(S)}`;
}
function ancestryStep(S) {
  const er = R.effRace(S.b, S.D);
  return html`<h2>Choose your ancestry</h2><div class="bld-grid anc">${er.ancestries.map((a) => html`<button type="button" class="bld-card anc ${S.b.ancestry === a.name ? 'on' : ''}" data-act="anc" data-name="${a.name}" aria-pressed="${(S.b.ancestry === a.name) ? 'true' : 'false'}" data-testid="anc-${raceKey(a.name).replace(/\W+/g, '-')}"><div class="bld-card-body"><b>${a.name}</b>${a.traits.length ? html`<div class="bld-traits">${a.traits.map((t) => html`<span class="chip sm">${t}</span>`)}</div>` : ancFor(S, a.name) ? html`<div class="bld-traits">${ancFor(S, a.name).traits.map((t) => html`<span class="chip sm">${t.name}</span>`)}</div>` : html`<div class="sub">Traits sync from the official data.</div>`}</div></button>`)}</div>${ancestryPanel(S)}`;
}
function houseStep(S) {
  const r = R.raceDef(S.b, S.D); const mixed = S.b.ancestry === 'Mixed House';
  return html`<h2>Choose your house</h2><p class="sub">Your house name becomes your middle name and grants an ability.</p><div class="bld-grid anc">${r.houses.map((h) => html`<button type="button" class="bld-card anc ${S.b.ancestry === h.name ? 'on' : ''}" data-act="anc" data-name="${h.name}" aria-pressed="${(S.b.ancestry === h.name) ? 'true' : 'false'}" data-testid="house-${raceKey(h.name).replace(/\W+/g, '-')}"><div class="bld-card-body"><b>${h.name}</b><span class="chip sm">${h.ability}</span></div></button>`)}</div>${mixed ? html`<h3>Second house</h3><div class="bld-grid anc">${r.houses.filter((h) => !h.two && h.name !== 'Mixed House').map((h) => html`<button type="button" class="bld-card anc ${S.b.house2 === h.name ? 'on' : ''}" data-act="house2" data-name="${h.name}" aria-pressed="${(S.b.house2 === h.name) ? 'true' : 'false'}"><div class="bld-card-body"><b>${h.name}</b><span class="chip sm">${h.ability}</span></div></button>`)}</div>` : ''}`;
}
function humanStep(S) {
  const pick = (kind, list) => html`<div class="bld-picks">${list.map((k) => html`<button type="button" class="bld-pick ${S.b.hb[kind] === k ? 'on' : ''}" data-act="hb" data-kind="${kind}" data-v="${k}" aria-pressed="${(S.b.hb[kind] === k) ? 'true' : 'false'}" data-testid="hb-${kind}-${k}"><b>${k}</b><span class="sub">${S.D.statNotes[k]}</span>${S.b.hb[kind] === k ? html`<span class="bld-plus">+1</span>` : ''}</button>`)}</div>`;
  return html`<h2>Human bonus stats</h2><p class="sub">Choose one main stat and one sub stat to receive +1.</p><h3>Main stat</h3>${pick('main', S.D.mainStats)}<h3>Sub stat</h3>${pick('sub', S.D.subStats)}`;
}
function hybridStep(S) {
  const r = R.raceDef(S.b, S.D);
  return html`<h2>Choose a hybrid type</h2><div class="note">Hybrids cost 200 breakthrough EXP, taken from your 300.</div><div class="bld-grid anc">${r.hybrids.map((h) => html`<button type="button" class="bld-card anc ${S.b.hybrid === h.name ? 'on' : ''}" data-act="hyb" data-name="${h.name}" aria-pressed="${(S.b.hybrid === h.name) ? 'true' : 'false'}" data-testid="hybrid-${raceKey(h.name).replace(/\W+/g, '-')}"><div class="bld-card-body"><b>${h.name}</b><span class="chip sm">${h.cost} EXP from breakthroughs</span>${h.noBonusExp ? html`<div class="sub">No extra Human EXP.</div>` : ''}${pend(btFor(S, h.name))}</div></button>`)}</div>${hybridPanel(S)}${S.b.hybrid ? html`<h3>Base race</h3><div class="bld-picks">${r.hybrids.find((h) => h.name === S.b.hybrid).bases.map((k) => html`<button type="button" class="bld-pick ${S.b.base === k ? 'on' : ''}" data-act="base" data-name="${k}" aria-pressed="${(S.b.base === k) ? 'true' : 'false'}"><b>${k}</b><span class="sub">${raceLine(S.D.races.find((x) => x.name === k))}</span></button>`)}</div><p class="sub">The base race supplies the stat bonus and the ancestry list.${btFor(S, S.b.hybrid) ? '' : ' The official hybrid rules may differ; they sync from the site.'}</p>` : ''}`;
}
export function raceView(S) {
  return { game: gameStep, race: raceStep, ancestry: ancestryStep, house: houseStep, human: humanStep, hybrid: hybridStep }[S.rs](S);
}

// ---------------------------------------------------------------- 2. stats
function multisetLeft(tokens, used) { const left = tokens.slice(); for (const u of used) { const i = left.indexOf(u); if (i >= 0) left.splice(i, 1); } return left; }
export function tokensLeft(S, kind) { const keys = kind === 'main' ? S.D.mainStats : S.D.subStats; return multisetLeft(kind === 'main' ? S.D.rules.mainTokens : S.D.rules.subTokens, keys.map((k) => S.b[kind][k]).filter((v) => Number.isInteger(v))); }
function tokenStep(S, kind) {
  const keys = kind === 'main' ? S.D.mainStats : S.D.subStats; const left = tokensLeft(S, kind); const bonus = R.raceBonus(S.b, S.D)[kind];
  return html`<h2>${kind === 'main' ? 'Main stats' : 'Sub stats'}</h2><p class="sub">Tap a token, then the stat that should get it. Tap a placed stat to take its token back.</p>
  <div class="bld-tokens" aria-label="Tokens to place">${left.length ? left.map((v, i) => html`<button type="button" class="bld-token ${S.selTok === v && left.indexOf(v) === i ? 'sel' : ''}" data-act="tok" data-v="${v}" aria-pressed="${(S.selTok === v && left.indexOf(v) === i) ? 'true' : 'false'}" data-testid="token-${v}">${v}</button>`) : html`<span class="sub">All tokens placed.</span>`}</div>
  <div class="bld-statgrid ${kind}">${keys.map((k) => { const v = S.b[kind][k]; const has = Number.isInteger(v); return html`<button type="button" class="bld-stat ${has ? 'full' : ''}" data-act="slot" data-k="${k}" data-testid="slot-${k}" aria-label="${k}${has ? ', ' + v : ', empty'}"><b>${k}</b><span class="sub">${S.D.statNotes[k]}</span><span class="bld-val">${has ? v : '–'}</span>${bonus[k] ? html`<span class="bld-plus">+1 Race</span>` : ''}</button>`; })}</div>`;
}
function summaryStep(S) {
  const st = R.stats(S.b, S.D); const dv = R.derive(S.b, S.D);
  const col = (title, keys, m, bonus) => html`<div class="bld-sumcol"><h3>${title}</h3>${keys.map((k) => html`<div class="bld-sumrow"><span>${k}</span><b data-testid="sum-${k}">${m[k]}${bonus[k] ? html` <small>(+${bonus[k]})</small>` : ''}</b></div>`)}</div>`;
  return html`<h2>Stat summary</h2><div class="bld-sum">${col('Main stats', S.D.mainStats, st.main, st.bonus.main)}${col('Sub stats', S.D.subStats, st.sub, st.bonus.sub)}<div class="bld-sumcol"><h3>Derived stats</h3>${Object.keys(dv).map((k) => html`<div class="bld-sumrow"><span>${k}</span><b data-testid="der-${k}">${dv[k]}</b><small class="sub">${S.D.rules.derived[k]}</small></div>`)}</div></div>`;
}
export function statsView(S) { return S.ss === 'summary' ? summaryStep(S) : tokenStep(S, S.ss); }

// ---------------------------------------------------------------- 3. breakthroughs
export function btView(S) {
  const { b, D } = S; const bu = R.budgets(b, D); const q = S.q.bt.toLowerCase();
  const list = D.breakthroughs.filter((x) => !x.auto || R.allBt(b, D).includes(x.name)).filter((x) => !q || (x.name + ' ' + (D.btReq[x.name] || '')).toLowerCase().includes(q)).filter((x) => { if (!S.flt.btAvail) return true; return b.override || R.btStatus(b, D, x).state !== 'unmet'; });
  const picked = R.allBt(b, D);
  return html`${budget('EXP budget', bu.btLeft, bu.btTotal, overrideToggle(S), bu.btLeft < 0)}
  <div class="bld-tools"><label class="f sr-only-label" for="bt-q">Search</label><input id="bt-q" type="search" placeholder="Search by name or requirement" value="${S.q.bt}" data-input="btq" data-testid="bt-search"><button type="button" class="chip tog ${S.flt.btAvail ? 'on' : ''}" data-act="btavail" aria-pressed="${(!!S.flt.btAvail) ? 'true' : 'false'}">Available only</button><span class="chip sm">${D.games.find((g) => g.id === b.game)?.name || ''}</span></div>
  <div class="bld-split"><div class="bld-grid bts">${list.map((x) => { const st = R.btStatus(b, D, x); const n = picked.filter((p) => p === x.name).length; const req = D.btReq[x.name] || ''; const lock = x.auto || (n > 0 && !x.repeat); return html`<div class="bld-card bt ${n ? 'on' : ''} ${st.state === 'unmet' ? 'unmet' : ''}" data-testid="bt-${x.name.toLowerCase().replace(/\W+/g, '-')}"><div class="bld-card-body"><div class="bld-cn"><b>${x.name}</b><span class="bld-cost">${x.cost ? x.cost + ' EXP' : 'FREE'}</span></div>${req || st.notes.length ? html`<div class="bld-req ${st.state}">${st.state === 'unmet' ? html`<span class="stm">${icon('unmet')}</span>Not met: ` : ''}${(x.official && req) || st.notes.join('. ') || req}</div>` : ''}${btFor(S, x.name) ? html`<div class="official" tabindex="0" role="region" aria-label="${x.name}, official wording">${btFor(S, x.name).text}</div>` : pend(false)}<div class="row">${n && x.repeat ? html`<button type="button" class="ib sm" data-act="btsub" data-n="${x.name}" aria-label="Remove one ${x.name}" data-tip="Remove one ${x.name}">${icon("minus")}</button><b>${n}</b>` : ''}${x.auto ? html`<span class="chip sm">Set in Race</span>` : n && !x.repeat ? html`<button type="button" class="ib sm" data-act="btsub" data-n="${x.name}" ${named("Remove")}>${icon("trash")}</button>` : ''}${!x.auto && (!lock) ? html`<button type="button" class="ib sm gold" data-act="btadd" data-n="${x.name}" ${st.state === 'unmet' && !b.override ? 'disabled' : ''} data-testid="bt-add-${x.name.toLowerCase().replace(/\W+/g, '-')}" ${named(n ? 'Add another' : 'Take')}>${icon(n ? 'plus' : 'claim')}</button>` : ''}</div></div></div>`; })}</div>
  <aside class="bld-side"><h3>Selected</h3>${picked.length ? html`<ul class="bld-sel">${[...new Set(picked)].map((n) => { const x = D.breakthroughs.find((y) => y.name === n); const c = picked.filter((p) => p === n).length; return html`<li><div class="row"><span class="grow">${n}${c > 1 ? ' ×' + c : ''}</span><b>${R.btCost(x, c)} EXP</b></div>${x.pick && !x.auto ? Array.from({ length: c }, (_, i) => html`<input type="text" class="bld-pickin" maxlength="60" placeholder="${x.pick}" value="${(b.btPicks[n] || [])[i] || ''}" data-input="btpick" data-n="${n}" data-i="${i}" aria-label="${x.pick} for ${n}" ${x.subPick ? 'list="bld-subs"' : ''}>`) : ''}</li>`; })}</ul><datalist id="bld-subs">${D.subStats.map((s) => html`<option value="${s}">`)}</datalist>` : html`<div class="sub">Nothing selected.</div>`}<div class="bld-total"><span>Total cost</span><b>${bu.btSpent} EXP</b></div></aside></div>`;
}

// ---------------------------------------------------------------- 4. classes
export function filteredClasses(S) {
  const { b, D } = S; const q = S.q.cls.toLowerCase();
  return D.classes.filter((c) => (!S.flt.tier || c.tier === +S.flt.tier) && (!S.flt.diff || c.diff === +S.flt.diff) && (!S.flt.role || c.roles.includes(S.flt.role)) && (!q || (c.name + ' ' + c.roles.join(' ') + ' ' + c.reqText).toLowerCase().includes(q)) && (!S.flt.avail || b.override || R.classStatus(b, D, c.name).state !== 'unmet' || b.classes.some((x) => x.name === c.name)));
}
export function classCard(S, c) {
  const { b, D } = S; const st = R.classStatus(b, D, c.name); const cur = b.classes.find((x) => x.name === c.name);
  return html`<button type="button" class="bld-card cls ${cur ? 'on' : ''} ${st.state === 'unmet' ? 'unmet' : ''}" data-act="clsopen" data-n="${c.name}" data-testid="cls-${c.name.toLowerCase().replace(/\W+/g, '-')}" aria-label="${c.name}, tier ${c.tier}${cur ? ', level ' + cur.level : ''}"><div class="bld-art" aria-hidden="true">${artImg(S, 'class', c.name, 'sm')}${cur ? html`<span class="bld-lv">Lv. ${cur.level}${cur.level >= D.rules.maxLevel ? ' (max)' : ''}</span>` : ''}</div><div class="bld-card-body"><div class="bld-cn"><b>${c.name}</b><span class="bld-tier t${c.tier}">T${c.tier}</span></div><div class="bld-meta"><span class="bld-dots" aria-label="Difficulty ${c.diff} of 5">${dots(c.diff)}</span>${c.roles.map((r) => html`<span class="chip sm">${r}</span>`)}</div>${c.reqText ? html`<div class="bld-req ${st.state}">${st.state === 'unmet' ? 'Not met: ' : ''}${c.reqText}</div>` : ''}</div></button>`;
}
export function classesView(S) {
  const { b, D } = S; const bu = R.budgets(b, D);
  // In a level-up the character's own classes come first, so the level you want is never 150 cards down the list.
  const own = S.lv ? new Set(b.classes.map((c) => c.name)) : null; const raw = filteredClasses(S);
  const list = own ? [...raw.filter((c) => own.has(c.name)), ...raw.filter((c) => !own.has(c.name))] : raw;
  const sel = (key, label, opts) => html`<label class="f sr-only-label" for="f-${key}">${label}</label><select id="f-${key}" data-change="flt" data-key="${key}"><option value="">${label}</option>${opts.map((o) => html`<option value="${o[0]}" ${String(S.flt[key]) === String(o[0]) ? 'selected' : ''}>${o[1]}</option>`)}</select>`;
  return html`${S.lv ? lvBudget(S, bu) : budget('EXP budget', bu.classLeft, bu.classTotal, html`<span class="chip sm ${bu.ipLeft < 0 ? 'b' : ''}" data-testid="ip-chip">IP: ${bu.ipClasses + bu.ilUsed} / ${bu.ipTotal}</span>${overrideToggle(S)}`, bu.classLeft < 0)}
  <div class="note">Names, tiers, roles and requirements are here. Open a class to read its official lore, abilities and progression.</div>
  <div class="bld-tools"><label class="f sr-only-label" for="cls-q">Search</label><input id="cls-q" type="search" placeholder="Search classes by name, role or requirement" value="${S.q.cls}" data-input="clsq" data-testid="cls-search">${sel('tier', 'All tiers', [[1, 'Tier 1'], [2, 'Tier 2'], [3, 'Tier 3']])}${sel('diff', 'All difficulty', [1, 2, 3, 4, 5].map((n) => [n, dots(n)]))}${sel('role', 'All roles', D.roles.map((r) => [r, r]))}<button type="button" class="chip tog ${S.flt.avail ? 'on' : ''}" data-act="clsavail" aria-pressed="${(!!S.flt.avail) ? 'true' : 'false'}">Available only</button></div>
  <div class="bld-split"><div><div class="sub" aria-live="polite" data-testid="cls-count">Showing ${Math.min(list.length, S.lim.cls)} of ${list.length} matching classes (${D.classes.length} total)</div><div class="bld-grid cls-grid">${list.slice(0, S.lim.cls).map((c) => classCard(S, c))}</div>${list.length > S.lim.cls ? html`<div class="row bld-more"><button type="button" class="pill" data-act="more" data-k="cls" data-testid="cls-more">Show ${Math.min(36, list.length - S.lim.cls)} more</button></div>` : ''}</div>
  ${S.lv ? lvSide(S, bu) : html`<aside class="bld-side"><h3>Classes <span class="chip sm">${b.classes.length}</span></h3>${b.classes.length ? html`<ul class="bld-sel">${b.classes.map((c) => { const d = R.classDef(D, c.name); const st = R.classStatus(b, D, c.name); return html`<li><div class="row"><button type="button" class="linkish grow" data-act="clsopen" data-n="${c.name}">${c.name} Lv. ${c.level}${c.level >= D.rules.maxLevel ? ' (max)' : ''}</button><b>${R.levelCost(D, d.tier, c.level)} EXP</b></div>${st.state === 'unmet' ? html`<div class="bld-req unmet">Needs ${st.failing.join('; ')}</div>` : ''}</li>`; })}</ul>` : html`<div class="sub">No new changes</div>`}
  <div class="bld-total"><span>Total cost</span><b>${bu.classSpent} EXP</b></div><div class="bld-total"><span>IP used</span><b>${bu.ipClasses + bu.ilUsed} / ${bu.ipTotal}</b></div>
  <h3>Interlude actions</h3><p class="sub">IP you do not spend on classes can be used for downtime actions.</p>${D.interlude.map((a) => html`<div class="row bld-il"><span class="grow"><b>${a.name}</b> <span class="sub">${a.effect}</span></span><button type="button" class="ib sm" data-act="il" data-id="${a.id}" data-d="-1" ${b.interlude[a.id] > 0 ? '' : 'disabled'} aria-label="Fewer ${a.name}" data-tip="Fewer ${a.name}">${icon("minus")}</button><b data-testid="il-${a.id}">${b.interlude[a.id]}</b><button type="button" class="ib sm" data-act="il" data-id="${a.id}" data-d="1" ${bu.ipLeft > 0 || b.override ? '' : 'disabled'} aria-label="More ${a.name}" data-tip="More ${a.name}">${icon("plus")}</button></div>`)}</aside>`}</div>`;
}

// ---- level-up pieces (S.lv is set only by pages/levelup.js)
const whatIfBanner = html`<div class="note warn" role="status" data-testid="whatif-banner"><b>What-if preview is on.</b> Nothing planned here can be saved to your character. Turn it off to save a real level-up.</div>`;
export function whatIfToggle(S) {
  return html`<button type="button" class="chip tog ${S.b.override ? 'on' : ''}" data-act="whatif" aria-pressed="${S.b.override ? 'true' : 'false'}" title="Plan beyond what your GM granted. A preview only: it can never be saved to a character at a table." data-testid="whatif">What-if preview</button>`;
}
export function lvBudget(S, bu) {
  const w = S.b.wallet;
  return html`${budget('Granted EXP', bu.classLeft, w.exp, html`<span class="chip sm ${bu.ipLeft < 0 ? 'b' : ''}" data-testid="ip-chip">Granted IP: ${bu.ipLeft} / ${w.ip}</span>${whatIfToggle(S)}`, bu.classLeft < 0)}${S.b.override ? whatIfBanner : ''}`;
}
function lvSide(S, bu) {
  const { b, D } = S; const p = L.plan(S.base, b, D); const saved = new Map(S.base.classes.map((c) => [c.name, c.level]));
  return html`<aside class="bld-side"><h3>Your classes <span class="chip sm">${b.classes.length}</span></h3><ul class="bld-sel">${b.classes.map((c) => { const was = saved.get(c.name) || 0; const st = R.classStatus(b, D, c.name); return html`<li><div class="row"><button type="button" class="linkish grow" data-act="clsopen" data-n="${c.name}">${c.name} Lv. ${c.level}${c.level >= D.rules.maxLevel ? ' (max)' : ''}</button>${c.level > was ? html`<span class="chip sm g">${was ? '+' + (c.level - was) : 'new'}</span>` : html`<span class="chip sm">saved</span>`}</div>${st.state === 'unmet' && !was ? html`<div class="bld-req unmet">Needs ${st.failing.join('; ')}</div>` : ''}</li>`; })}</ul>
  <div class="bld-total"><span>This level-up costs</span><b data-testid="lv-cost">${p.expCost} EXP · ${p.ipCost} IP</b></div><div class="bld-total"><span>Total levels</span><b data-testid="lv-total">${p.total} / ${D.rules.totalLevels}</b></div>
  <p class="sub">Saved levels cannot be taken back. Race, stats, breakthroughs and equipment were settled when the character was made.</p></aside>`;
}
function classHead(S, name) {
  const c = classFor(S, name);
  if (!c || (!c.text && !c.guide)) return pend(false);
  return html`${wording(c.text)}${c.guide ? html`<h3>Guide</h3>${wording(c.guide)}` : ''}`;
}
function racePanel(S) {
  const r = S.b.race ? raceFor(S, S.b.race) : null;
  if (!r) return '';
  const line = (label, v) => (v ? html`<div class="official"><i>${label}:</i> ${v}</div>` : '');
  return html`<section class="bld-about" data-testid="race-about"><h3>${r.name}</h3>${wording(r.text)}${line('Attributes', r.attributes)}${line('Proficiencies', r.proficiencies)}${line('Skills', r.skills)}${line('Ambition', r.ambition)}${r.abilities.map((a) => abilityBlock(a))}</section>`;
}
function ancestryPanel(S) {
  const a = S.b.ancestry ? ancFor(S, S.b.ancestry) : null;
  if (!a) return '';
  return html`<section class="bld-about" data-testid="ancestry-about"><h3>${a.name}</h3>${wording(a.text)}${a.traits.map((t) => abilityBlock(t))}</section>`;
}
function hybridPanel(S) {
  const b = S.b.hybrid ? btFor(S, S.b.hybrid) : null;
  if (!b) return '';
  return html`<section class="bld-about" data-testid="hybrid-about"><h3>${S.b.hybrid}</h3>${real(b.requirements) ? html`<div class="official"><i>Requirements:</i> ${b.requirements}</div>` : ''}${wording(b.text)}</section>`;
}
export function classDialogBody(S, name) {
  const { b, D } = S; const d = R.classDef(D, name); const cur = b.classes.find((c) => c.name === name); const act = R.classActions(b, D, name); const st = R.classStatus(b, D, name);
  const lvl = cur ? cur.level : 0; const u = D.unlockPicks[name]; const savedLv = S.lv ? (S.base.classes.find((c) => c.name === name) || { level: 0 }).level : 0;
  return html`<div class="bld-cd"><div class="bld-cd-head"><div class="bld-art tall" aria-hidden="true">${artImg(S, 'class', name, 'lg')}</div><div><div class="row"><span class="bld-tier t${d.tier}">Tier ${d.tier}</span><span class="bld-dots" aria-label="Difficulty ${d.diff} of 5">${dots(d.diff)}</span>${d.roles.map((r) => html`<span class="chip sm">${r}</span>`)}</div>${d.reqText ? html`<div class="bld-req ${st.state}">${st.state === 'unmet' ? html`<span class="stm">${icon('unmet')}</span>Not met: ` : st.state === 'check' ? html`<span class="stm">${icon('unmet')}</span>To check: ` : html`<span class="stm">${icon('met')}</span>Met: `}${d.reqText}</div>${st.checks.length ? html`<div class="sub">The GM confirms: ${st.checks.join('; ')}.</div>` : ''}` : ''}${classHead(S, name)}</div></div>
  <h3>Progression</h3><table class="bld-prog"><tbody>${R.PROGRESSION.map((label, i) => html`<tr class="${lvl > i ? 'got' : ''}"><th scope="row">Lv. ${i + 1}</th><td>${label}</td><td class="sub">${i === 0 && u ? html`Grants ${u.grants.join(', ')}; choose ${u.count} ${u.title.toLowerCase()}s${cur && cur.picks && cur.picks.length ? ': ' + cur.picks.join(', ') : ''}.` : i === 2 ? html`+${D.rules.classSkillPoints} skill points` : i === 6 ? html`+1 main stat${cur && cur.soul ? ': ' + cur.soul : ''}` : i === 7 ? 'Mastered: opens the next tier' : classFor(S, name) ? '' : PENDING}${levelWording(classFor(S, name) && classFor(S, name).levels[i])}</td><td>${lvl > i ? 'Done' : ''}</td></tr>`)}</tbody></table>
  <div class="row bld-cd-foot">${act.kind === 'unlock' ? html`<button type="button" class="pill gold" data-act="cunlock" ${act.ok ? '' : 'disabled'} data-testid="cls-unlock">Unlock (T${d.tier} = ${act.cost} EXP + 1 IP)</button>${act.why ? html`<span class="sub" role="status">${act.why}</span>` : ''}` : ''}${act.kind === 'level' ? html`<button type="button" class="pill gold" data-act="clevel" ${act.ok ? '' : 'disabled'} data-testid="cls-level">Level up to Lv. ${act.to} (${act.cost} EXP)</button>${act.why ? html`<span class="sub" role="status">${act.why}</span>` : ''}` : ''}${act.kind === 'mastered' ? html`<span class="chip g" data-testid="cls-mastered"><span class="stm">${icon('mastered')}</span>Mastered</span>` : ''}${cur && cur.level > Math.max(1, savedLv) ? html`<button type="button" class="pill" data-act="cdown" data-testid="cls-down">${S.lv ? 'Undo level' : 'Remove level'} (Lv. ${cur.level} to Lv. ${cur.level - 1})</button>` : ''}${cur && !(S.lv && savedLv) ? html`<button type="button" class="ib danger" data-act="cremove" data-testid="cls-remove" ${named(S.lv ? 'Undo unlock' : 'Remove class')}>${icon(S.lv ? 'undo' : 'trash')}</button>` : ''}${S.lv && cur && savedLv ? html`<span class="chip sm" data-testid="cls-saved">Saved at Lv. ${savedLv}</span>` : ''}<span class="grow"></span><button type="button" class="ib" data-act="close" ${named("Close")}>${icon("close")}</button></div></div>`;
}

// ---------------------------------------------------------------- 5. skills
export function skillsView(S) {
  const { b, D } = S; const bu = R.budgets(b, D); const si = Math.min(S.srcIdx, bu.sources.length - 1); const src = bu.sources[si]; const tot = R.skillTotals(b, D);
  const mine = b.skills[src.key] || {}; const xp = b.xp[src.key] || {};
  const lockSk = S.lv ? (S.base.skills[src.key] || {}) : {}; const lockXp = S.lv ? (S.base.xp[src.key] || {}) : {};
  const rows = Object.entries(D.skills).map(([grp, list]) => html`<h3>${grp}</h3><div class="bld-skills">${list.map((k) => html`<div class="bld-skill"><b>${k}</b><span class="sub">${(tot.pts[k] || 0)} total${tot.exp[k] ? ', ' + tot.exp[k] + ' expertise' : ''}</span><div class="row"><button type="button" class="ib sm" data-act="sk" data-k="${k}" data-d="-1" ${(mine[k] || 0) > (lockSk[k] || 0) ? '' : 'disabled'} aria-label="${k} down" data-tip="${k} down">${icon("minus")}</button><b data-testid="sk-${k}">${mine[k] || 0}</b><button type="button" class="ib sm" data-act="sk" data-k="${k}" data-d="1" ${src.left > 0 && (tot.pts[k] || 0) < D.rules.maxSkill ? '' : 'disabled'} aria-label="${k} up" data-tip="${k} up">${icon("plus")}</button><span class="bld-xp"><button type="button" class="ib sm" data-act="xp" data-k="${k}" data-d="1" ${src.left > 0 ? '' : 'disabled'} title="Exchange 1 skill point for ${D.rules.expertisePerPoint} expertise points" aria-label="${k} expertise up" data-tip="${k} expertise up">${icon("expertise")}</button>${xp[k] ? html`<b>${xp[k] * D.rules.expertisePerPoint}</b>${xp[k] > (lockXp[k] || 0) ? html`<button type="button" class="ib sm" data-act="xp" data-k="${k}" data-d="-1" aria-label="${k} expertise down" data-tip="${k} expertise down">${icon("minus")}</button>` : ''}` : ''}</span></div></div>`)}</div>`);
  const alloc = Object.keys(tot.pts).filter((k) => tot.pts[k] || tot.exp[k]);
  return html`<div class="bld-source"><div class="bld-source-h"><span class="sub">Source ${si + 1} of ${bu.sources.length}</span><h2>${src.label}</h2><div>Remaining: <b data-testid="src-left">${src.left}</b></div><div class="row"><button type="button" class="ib sm" data-act="src" data-d="-1" ${si > 0 ? '' : 'disabled'} ${named("Previous source")}>${icon("prev")}</button><button type="button" class="ib sm" data-act="src" data-d="1" ${si < bu.sources.length - 1 ? '' : 'disabled'} ${named("Next source")}>${icon("fwd")}</button></div></div></div>
  <div class="bld-split"><div>${rows}</div><aside class="bld-side"><h3>Skill allocation</h3>${alloc.length ? html`<ul class="bld-sel">${alloc.map((k) => html`<li class="row"><span class="grow">${k}</span><b>${tot.pts[k] || 0}${tot.exp[k] ? ' + ' + tot.exp[k] + ' exp' : ''}</b></li>`)}</ul>` : html`<div class="sub">No skills allocated</div>`}<p class="sub">Class skill lists at level ${D.rules.skillLevel} sync from the official data. Any skill is allowed for now.</p></aside></div>`;
}

// ---------------------------------------------------------------- 6. equipment
export function filteredItems(S) {
  const q = S.q.eq.toLowerCase();
  return S.D.items.filter((i) => (S.cat === 'All' || i.category === S.cat) && (!q || (i.name + ' ' + i.type).toLowerCase().includes(q)));
}
export function equipView(S) {
  const { b, D } = S; const bu = R.budgets(b, D); const list = filteredItems(S);
  return html`<div class="bld-budget big ${bu.climLeft < 0 ? 'over' : ''}"><span class="bld-bl">Equipment budget</span><b class="bld-big" data-testid="clim-left">${bu.climLeft.toLocaleString()}</b><span class="sub">Clim remaining</span>${overrideToggle(S)}</div>
  <div class="bld-tools"><label class="f sr-only-label" for="eq-q">Search</label><input id="eq-q" type="search" placeholder="Search items by name or type" value="${S.q.eq}" data-input="eqq" data-testid="eq-search"></div>
  <div class="bld-cats" role="group" aria-label="Item category">${['All', ...D.itemCategories].map((c) => html`<button type="button" class="chip tog ${S.cat === c ? 'on' : ''}" data-act="cat" data-c="${c}" aria-pressed="${(S.cat === c) ? 'true' : 'false'}">${c}</button>`)}</div>
  <div class="bld-split"><div><div class="sub" aria-live="polite">Showing ${Math.min(list.length, S.lim.eq)} of ${list.length} matching items (${D.items.length} total)</div><div class="bld-grid items">${list.slice(0, S.lim.eq).map((i) => { const inCart = b.eq.find((e) => e.name === i.name); return html`<button type="button" class="bld-card item ${inCart ? 'on' : ''}" data-act="itemopen" data-n="${i.name}" data-testid="item-${i.name.toLowerCase().replace(/\W+/g, '-')}"><div class="bld-art" aria-hidden="true">${artImg(S, 'item', i.name, 'sm')}${i.mods ? html`<span class="bld-mods">Mods ${i.mods}</span>` : ''}${inCart ? html`<span class="bld-lv">×${inCart.qty}</span>` : ''}</div><div class="bld-card-body"><b>${i.name}</b><div class="bld-meta"><span class="sub">${i.type}</span><span class="bld-cost">${money(i.cost)}</span></div></div></button>`; })}</div>${list.length > S.lim.eq ? html`<div class="row bld-more"><button type="button" class="pill" data-act="more" data-k="eq" data-testid="eq-more">Show ${Math.min(48, list.length - S.lim.eq)} more</button></div>` : ''}</div>
  <aside class="bld-side"><h3>Shopping cart</h3>${b.eq.length ? html`<ul class="bld-sel">${b.eq.map((e) => html`<li><div class="row"><span class="grow">${e.name}${e.qty > 1 ? ' ×' + e.qty : ''}</span><b>${(R.itemCost(D, e) * e.qty).toLocaleString()}</b><button type="button" class="ib sm" data-act="cartdel" data-n="${e.name}" aria-label="Remove ${e.name}" data-tip="Remove ${e.name}">${icon("trash")}</button></div></li>`)}</ul>` : html`<div class="sub">No items purchased</div>`}<div class="bld-total"><span>Total</span><b>${bu.climSpent.toLocaleString()} Clim</b></div></aside></div>`;
}
export function itemDialogBody(S, name) {
  const { b, D } = S; const d = R.itemDef(D, name); const cur = b.eq.find((e) => e.name === name);
  return html`<div class="bld-cd"><div class="bld-cd-head"><div class="bld-art tall" aria-hidden="true">${artImg(S, 'item', name, 'lg')}</div><div><div class="row"><span class="chip sm">${d.category} · ${d.type}</span><span class="bld-cost">${money(d.cost)}</span>${d.costText ? html`<span class="chip sm" data-testid="item-cost-wording">Official cost: ${d.costText}</span>` : ''}${d.burden ? html`<span class="chip sm">Burden ${d.burden}</span>` : ''}</div>${itemFor(S, name) ? wording(itemFor(S, name).text) : html`<p class="sub">${PENDING}</p>`}${d.mods ? html`<h3>Mods</h3><p class="sub">${d.mods} available mods. Mod wording and costs sync from the official data, so they cannot be added yet.</p>` : ''}</div></div>
  <div class="row bld-cd-foot">${d.cost == null ? html`<label class="f">Price in Clim<input type="number" min="0" max="1000000" step="1" value="${cur && cur.price != null ? cur.price : ''}" data-input="itemprice" data-testid="item-price"></label>` : ''}<label class="f">Quantity<input type="number" min="1" max="99" step="1" value="${cur ? cur.qty : 1}" data-input="itemqty" data-testid="item-qty"></label><button type="button" class="ib gold" data-act="itemadd" data-testid="item-add" ${named(cur ? 'Update cart' : 'Add to cart')}>${icon(cur ? 'save' : 'plus')}</button>${cur ? html`<button type="button" class="ib danger" data-act="itemdel" ${named("Remove")}>${icon("trash")}</button>` : ''}<span class="grow"></span><button type="button" class="ib" data-act="close" ${named("Close")}>${icon("close")}</button></div></div>`;
}

// ---------------------------------------------------------------- 7. review
export const hex = (label, v) => html`<div class="bld-hex"><b>${v}</b><span>${label}</span></div>`;
export function reviewView(S) {
  const { b, D } = S; const st = R.stats(b, D); const dv = R.derive(b, D); const bu = R.budgets(b, D); const pr = R.proficiencies(b, D); const tot = R.skillTotals(b, D);
  const errs = S.errors; const skills = Object.keys(tot.pts).filter((k) => tot.pts[k] || tot.exp[k]);
  const stepLabel = (id) => R.STEPS.find((s) => s.id === id).label;
  return html`<h2>Character sheet</h2><div class="bld-review">
  <div class="bld-rev-id"><div class="bld-portrait ${S.portrait ? 'has' : ''}">${S.portrait ? raw(`<img alt="Portrait preview" src="${S.portrait}">`) : html`<span>Portrait slot</span>`}</div>${html`<label class="ib sm bld-up" for="bld-portrait" data-tip="${S.portrait ? 'Replace portrait' : 'Upload portrait'}">${icon('publish')}<input id="bld-portrait" type="file" accept="image/png,image/jpeg,image/webp" data-change="portrait" class="sr-only" aria-label="${S.portrait ? 'Replace portrait' : 'Upload portrait'}"></label>`}<p class="sub">The portrait is a preview here. Saving portraits comes with the art step.</p></div>
  <div class="bld-rev-main"><label class="f">Character name<input type="text" id="bld-name" maxlength="60" value="${b.name}" data-input="name" data-testid="create-name" placeholder="Name"></label><div class="sub">${R.raceLine(b, D) || 'No race yet'}</div><div class="bld-gender" role="group" aria-label="Gender">${['Male', 'Female', 'N/A'].map((g) => html`<button type="button" class="chip tog ${b.gender === g ? 'on' : ''}" data-act="gender" data-v="${g}" aria-pressed="${(b.gender === g) ? 'true' : 'false'}">${g}</button>`)}</div>
  <h3>Main stats</h3><div class="bld-hexes">${D.mainStats.map((k) => hex(k, st.main[k]))}</div><h3>Sub stats</h3><div class="bld-hexes">${D.subStats.map((k) => hex(k, st.sub[k]))}</div>
  <h3>Derived</h3><div class="bld-hexes small">${Object.keys(dv).map((k) => hex(k, dv[k]))}${hex('Soul Core', 100)}</div></div></div>
  <div class="bld-revgrid"><section><h3>EXP</h3><div class="bld-sumrow"><span>Class EXP</span><b>${bu.classTotal}</b></div><div class="bld-sumrow"><span>Spent</span><b>${bu.classSpent}</b></div><div class="bld-sumrow"><span>Unspent (carries ${bu.carryExp})</span><b>${Math.max(0, bu.classLeft)}</b></div></section>
  <section><h3>Classes</h3>${b.classes.length ? b.classes.map((c) => html`<div class="bld-sumrow"><span>${c.name} <small class="sub">T${R.classDef(D, c.name).tier}</small></span><b>Lv. ${c.level}${c.level >= D.rules.maxLevel ? ' (max)' : ''}</b></div>`) : html`<div class="sub">No classes</div>`}</section>
  <section><h3>Breakthroughs</h3>${R.btLabels(b, D).length ? R.btLabels(b, D).map((n) => html`<div class="bld-sumrow"><span>${n}</span></div>`) : html`<div class="sub">None</div>`}</section>
  <section><h3>Weapon and armor proficiencies ${pr.pending ? html`<span class="chip sm b">${pr.pending} pending</span>` : ''}</h3><div class="sub">Armor: ${pr.armor.join(', ') || 'None'}</div><div class="sub">Weapons: ${pr.weapons.join(', ') || 'None'}</div>${pr.grants.map((g) => html`<div class="sub">${g.cls}: ${g.picks.length}/${g.count} ${g.title.toLowerCase()}s ${g.open ? 'still open' : g.picks.length < g.count ? '(skipped)' : 'done'}</div>`)}</section>
  <section><h3>Skills</h3>${skills.length ? skills.map((k) => html`<div class="bld-sumrow"><span>${k}</span><b>${tot.pts[k] || 0}${tot.exp[k] ? ' + ' + tot.exp[k] + ' exp' : ''}</b></div>`) : html`<div class="sub">None</div>`}</section>
  <section><h3>Equipment</h3>${b.eq.length ? b.eq.map((e) => html`<div class="bld-sumrow"><span>${e.name}${e.qty > 1 ? ' ×' + e.qty : ''}</span><b>${(R.itemCost(D, e) * e.qty).toLocaleString()}</b></div>`) : html`<div class="sub">None</div>`}<div class="bld-sumrow"><span>Clim remaining</span><b>${bu.climLeft.toLocaleString()}</b></div></section></div>
  ${errs.length ? html`<div class="note err" role="alert" data-testid="review-errors"><b>Fix these first</b><ul>${errs.map((e) => html`<li>${e.msg} <button type="button" class="linkish" data-act="goto" data-step="${e.step}">Go to ${stepLabel(e.step)}</button></li>`)}</ul></div>` : ''}
  <div class="row bld-final"><button type="button" class="ib gold" data-act="finish" data-testid="create-finish" ${errs.length ? 'disabled' : ''} ${named("Complete character")}>${icon("check")}</button><button type="button" class="ib" data-act="download" ${errs.length ? 'disabled' : ''} data-testid="download-aschar" ${named("Download .aschar")}>${icon("download")}</button><button type="button" class="ib" data-act="startover" ${named("Start over")}>${icon("reset")}</button>${S.signedIn ? '' : html`<span class="sub">Sign in to keep this character in your account. You can still download the file.</span>`}</div>`;
}
