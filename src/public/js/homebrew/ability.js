// homebrew/ability.js: the shared ability editor (v0.4.9, homebrew package HB-10; board "Shared ability editor").
// It opens from an ability row in a builder. Every field the rulebook has a list for is a pick-or-type field, and the roll is set up
// so the table can make a macro from it. The same rules module checks the ability here and on the server; nothing here grants access.
import { html, dialog } from '../ui.js';
import { api } from '../api.js';
import { icon, named } from '../symbols.js';
import { checkAbility, resolveRoll, classifyKeywords, parseRange, STAT_REFS } from '../rules/homebrew-v2.js';

const ATTACKS = [['light', 'Light'], ['heavy', 'Heavy'], ['precise', 'Precise'], ['double', 'Double Heavy']];
const DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100'];
const SAMPLE = { Focus: 3, Power: 2, Agility: 2, Toughness: 2 };
const RES = [['mana', 'Mana'], ['ap', 'AP'], ['rp', 'RP']];
let refCache = null;
/** The rulebook lists the pick-or-type fields read. Fetched once; an empty set still lets everything be typed. */
export async function loadReference() { if (!refCache) refCache = await api.get('/api/reference/homebrew').catch(() => ({ keywords: [], ranges: [], damageTypes: [] })); return refCache; }
export const blankAbility = () => ({ name: '', cost: {}, choosePay: false, range: '', keywords: [], keywordNotes: {}, requirement: '', effect: '', roll: { type: 'none', say: '' } });

/** One line saying what an ability costs, for rows and previews. */
export const costLine = (ab) => RES.filter(([k]) => Number((ab.cost || {})[k]) > 0).map(([k, l]) => `${ab.cost[k]} ${l}`).join(ab.choosePay ? ' or ' : ', ');
/** What pressing it rolls, worked out for a sample character (or the entry's own stats when it has them). */
export function rollLine(ab, main) {
  const r = ab.roll || { type: 'none' }; if (r.type === 'none') return r.say ? `Says: ${r.say}` : 'No roll';
  const res = resolveRoll(r, main && Object.keys(main).length ? main : SAMPLE);
  return [res.dice ? `to hit ${res.dice}` : '', res.dmg ? `damage ${res.dmg}${r.damageType ? ` ${r.damageType}` : ''}` : '', res.dmg2 ? `two-handed ${res.dmg2}` : '', res.times > 1 ? `${res.times} times` : ''].filter(Boolean).join(', ') || 'No roll';
}

/** Opens the editor on a copy of `ab`. Resolves with the finished ability, or null when it is closed without keeping it. */
export function openAbilityEditor(ab, { owner = '', main = null } = {}) {
  return new Promise((resolve) => {
    const d = JSON.parse(JSON.stringify({ ...blankAbility(), ...(ab || {}) })); d.cost = d.cost || {}; d.keywords = d.keywords || []; d.keywordNotes = d.keywordNotes || {}; d.roll = d.roll || { type: 'none', say: '' };
    let ref = refCache || { keywords: [], ranges: [], damageTypes: [] }; let errs = []; let done = null;
    const kwNames = () => ref.keywords.map((k) => k.name);
    const check = () => checkAbility(d, { keywords: kwNames(), ranges: ref.ranges, field: 'ability' });
    const err = (f) => { const e = errs.find((x) => x.field === `ability.${f}` || x.field.startsWith(`ability.${f}.`)); return e ? html`<div class="ferr" id="ab-${f}-err">${e.message}</div>` : ''; };
    const opt = (list, cur) => list.map((x) => html`<option value="${x}" ${cur === x ? 'selected' : ''}>${x}</option>`);
    const num = (name, label, val, min, max) => html`<label class="f" for="ab-${name}">${label}<input id="ab-${name}" name="${name}" type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${val ?? ''}" class="short" data-input="ab" data-testid="ab-${name}"></label>`;
    const body = () => {
      const r = d.roll; const rg = parseRange(d.range, ref.ranges); const kws = classifyKeywords(d.keywords, kwNames()); const { errors, warnings } = check();
      const mark = (ok) => html`<span class="abchk ${ok ? 'ok' : 'no'}" aria-hidden="true"></span><span class="sr">${ok ? 'Passes: ' : 'Needs fixing: '}</span>`;
      const bad = (p) => errors.find((e) => e.field.startsWith(`ability.${p}`));
      return html`<form class="f abed" data-form="abkeep" novalidate>
        ${errs.length ? html`<div class="note bad" role="alert" data-testid="ab-errors">${errs.length === 1 ? `${errs[0].field.replace('ability.', '')} ${errs[0].message}` : 'Some fields need fixing. Each is marked below.'}</div>` : ''}
        <fieldset class="hblist"><legend>Name and cost</legend>
          <label class="f" for="ab-name">Ability name<input id="ab-name" name="name" maxlength="80" required value="${d.name}" data-input="ab" data-testid="ab-name">${err('name')}</label>
          <div class="row">${RES.map(([k, l]) => num(`cost-${k}`, l, (d.cost || {})[k], 0, 99))}</div>${err('cost')}
          <label class="opt" for="ab-choosePay"><input type="checkbox" id="ab-choosePay" name="choosePay" ${d.choosePay ? 'checked' : ''} data-change="ab"><span>The player chooses one of these to pay</span></label></fieldset>
        <fieldset class="hblist"><legend>Range</legend>
          <label class="f" for="ab-range">Pick from the rulebook list or type your own<input id="ab-range" name="range" list="ab-ranges" maxlength="60" value="${d.range}" data-input="ab" data-testid="ab-range"><datalist id="ab-ranges">${ref.ranges.map((x) => html`<option value="${x}"></option>`)}</datalist></label>
          <div class="sub" data-testid="ab-range-tag">${!d.range ? 'No range set.' : rg.kind === 'custom' ? 'Your own: kept as text. The measure tool cannot show it.' : 'The measure tool can show this range at the table.'}</div></fieldset>
        <fieldset class="hblist"><legend>Keywords</legend>
          <div class="row" style="flex-wrap:wrap" data-testid="ab-keywords">${kws.map((k, i) => html`<span class="chip ${k.official ? '' : 'custom'}">${k.value}${k.official ? '' : html` <span class="sub">custom</span>`}<button type="button" class="chipx" data-act="abkwdel" data-i="${i}" ${named(`Remove the keyword ${k.value}`)}></button></span>`)}${kws.length ? '' : html`<span class="sub">None yet.</span>`}</div>
          <div class="row"><label class="f grow" for="ab-kw">Add a keyword: pick one of the ${ref.keywords.length || ''} in the rulebook or type your own<input id="ab-kw" name="kw" list="ab-kws" maxlength="40" data-testid="ab-kw"><datalist id="ab-kws">${ref.keywords.map((k) => html`<option value="${k.name}"></option>`)}</datalist></label><button type="button" class="ib" data-act="abkwadd" data-testid="ab-kw-add" ${named('Add this keyword')}>${icon('plus')}</button></div>
          ${kws.filter((k) => !k.official).map((k) => html`<label class="f" for="ab-kwn-${k.value}">What "${k.value}" does (your own keywords need one line, shown to everyone at the table)<input id="ab-kwn-${k.value}" name="kwn" data-kw="${k.value}" maxlength="200" value="${d.keywordNotes[k.value] || ''}" data-input="ab" data-testid="ab-kwnote"></label>`)}${err('keywords')}</fieldset>
        <fieldset class="hblist"><legend>What the macro rolls</legend>
          <div class="row" role="radiogroup" aria-label="What the macro rolls">${[['none', 'No roll'], ['basic', 'A basic attack'], ['custom', 'My own dice']].map(([k, l]) => html`<label class="opt" for="ab-rt-${k}"><input type="radio" id="ab-rt-${k}" name="rollType" value="${k}" ${r.type === k ? 'checked' : ''} data-change="abroll" data-testid="ab-roll-${k}"><span>${l}</span></label>`)}</div>
          ${r.type === 'none' ? html`<label class="f" for="ab-say">What chat says when it is used<input id="ab-say" name="say" maxlength="200" value="${r.say || ''}" data-input="ab"></label><div class="sub">Costs are still taken from the bars.</div>` : ''}
          ${r.type === 'basic' ? html`<div class="row"><label class="f" for="ab-attack">Attack<select id="ab-attack" name="attack" data-change="ab" data-testid="ab-attack">${ATTACKS.map(([k, l]) => html`<option value="${k}" ${r.attack === k ? 'selected' : ''}>${l}</option>`)}</select></label>${num('extraAcc', 'Extra accuracy', r.extraAcc, -20, 20)}<label class="f" for="ab-extraDmg">Extra damage<input id="ab-extraDmg" name="extraDmg" maxlength="20" value="${r.extraDmg || ''}" class="short" data-input="ab" data-testid="ab-extraDmg"></label></div>${err('roll')}
            <div class="sub">For abilities that say "make a Light, Heavy or Precise attack". The macro uses the character's own attack, so stats, armor and the Two-Handed box all still apply.</div>` : ''}
          ${r.type === 'custom' ? html`<div class="row"><label class="f" for="ab-toHit">To hit<select id="ab-toHit" name="toHit" data-change="ab"><option value="yes" ${r.toHit === false ? '' : 'selected'}>1d20</option><option value="no" ${r.toHit === false ? 'selected' : ''}>No roll to hit</option></select></label><label class="f" for="ab-hitStat">Plus<select id="ab-hitStat" name="hitStat" data-change="ab">${opt(STAT_REFS, r.hitStat || 'Nothing')}</select></label>${num('hitBonus', 'Bonus', r.hitBonus, -99, 99)}</div>
            <div class="row">${num('count', 'Dice', r.count, 0, 99)}<label class="f" for="ab-die">Die<select id="ab-die" name="die" data-change="ab" data-testid="ab-die">${opt(DICE, r.die || 'd6')}</select></label><label class="f" for="ab-dmgStat">Plus<select id="ab-dmgStat" name="dmgStat" data-change="ab">${opt(STAT_REFS, r.dmgStat || 'Nothing')}</select></label>${num('dmgBonus', 'Bonus', r.dmgBonus, -99, 99)}<label class="f" for="ab-times">Times<select id="ab-times" name="times" data-change="ab">${opt(['1', '2', '3', '4'], String(r.times || 1))}</select></label></div>${err('roll')}` : ''}
          ${r.type !== 'none' ? html`<label class="f" for="ab-damageType">Damage type (pick or type your own)<input id="ab-damageType" name="damageType" list="ab-dts" maxlength="40" value="${r.damageType || ''}" data-input="ab" data-testid="ab-damageType"><datalist id="ab-dts">${ref.damageTypes.map((x) => html`<option value="${x}"></option>`)}</datalist></label>` : ''}</fieldset>
        <fieldset class="hblist"><legend>Requirement and effect</legend>
          <label class="f" for="ab-requirement">Requirement<input id="ab-requirement" name="requirement" maxlength="300" value="${d.requirement || ''}" data-input="ab"></label>
          <label class="f" for="ab-effect">Effect (shown on the sheet and in chat)<textarea id="ab-effect" name="effect" rows="3" maxlength="2000" data-input="ab" data-testid="ab-effect">${d.effect || ''}</textarea></label></fieldset>
        <div class="abprev" data-testid="ab-preview"><h3>Pressing it</h3>
          <div><b>${d.name || 'Unnamed ability'}</b> <span class="sub">${[costLine(d), d.range].filter(Boolean).join(' · ')}</span></div>
          <div data-testid="ab-macro">${errors.some((e) => e.field.includes('.roll')) ? 'The roll needs fixing first.' : rollLine(d, main)}</div>
          <div class="sub">Worked out for ${main && Object.keys(main).length ? `${owner || 'this entry'}'s own stats` : 'a sample character with Focus 3 and Power 2'}. The dice are rolled on the server, as every roll is.</div>
          <h3>Macro check</h3>
          <div>${mark(!bad('cost'))}Costs are whole numbers and use Mana, AP or RP.</div>
          <div>${mark(!bad('roll'))}${bad('roll') ? bad('roll').message : r.type === 'none' ? 'No roll: chat shows the text only.' : 'The roll is one the dice roller accepts.'}</div>
          <div>${mark(true)}${warnings.find((w) => w.field.endsWith('.range')) ? 'The range is your own: kept as text.' : 'The range can be measured, or is not set.'}</div>
          <div>${mark(!bad('keywords'))}${bad('keywords') ? bad('keywords').message : 'Every keyword is in the rulebook or has its one line.'}</div></div>
        <div class="row"><span class="grow"></span><button type="button" class="ib" data-act="close" ${named('Close without keeping changes')}>${icon('close')}</button><button type="submit" class="ib gold" data-testid="ab-keep" ${named('Keep this ability')}>${icon('check')}</button></div>
      </form>`;
    };
    const read = (form) => {
      const g = (n) => form.elements[n]; const val = (n) => (g(n) ? g(n).value : undefined); const int = (n) => { const x = val(n); return x === undefined || x === '' ? undefined : Number(x); };
      d.name = val('name') ?? d.name; d.range = (val('range') ?? d.range).trim(); d.requirement = val('requirement') ?? ''; d.effect = val('effect') ?? ''; d.choosePay = !!(g('choosePay') && g('choosePay').checked);
      d.cost = {}; for (const [k] of RES) { const n = int(`cost-${k}`); if (n !== undefined && n !== 0) d.cost[k] = n; }
      form.querySelectorAll('[name="kwn"]').forEach((el) => { d.keywordNotes[el.dataset.kw] = el.value; });
      const r = d.roll; const dt = val('damageType');
      if (r.type === 'none') { if (val('say') !== undefined) r.say = val('say'); }
      if (r.type === 'basic' && g('attack')) { r.attack = val('attack'); const a = int('extraAcc'); if (a) r.extraAcc = a; else delete r.extraAcc; const x = (val('extraDmg') || '').trim(); if (x) r.extraDmg = x; else delete r.extraDmg; }
      if (r.type === 'custom' && g('toHit')) { r.toHit = val('toHit') !== 'no'; r.hitStat = val('hitStat'); r.dmgStat = val('dmgStat'); r.die = val('die'); r.count = int('count') ?? 0; r.times = Number(val('times')) || 1; for (const k of ['hitBonus', 'dmgBonus']) { const n = int(k); if (n) r[k] = n; else delete r[k]; } }
      if (r.type !== 'none' && dt !== undefined) { if (dt.trim()) r.damageType = dt.trim(); else delete r.damageType; }
    };
    const form = () => dlg.body.querySelector('form');
    const redraw = () => dlg.update(body());
    const dlg = dialog({ title: owner ? `Ability editor: ${owner}` : 'Ability editor', testid: 'ability-editor', wide: true, body: body(), onClose: () => resolve(done),
      events: {
        click: {
          abkwadd() { read(form()); const el = form().elements.kw; const raw = el.value.trim(); if (!raw) { el.focus(); return; } const [k] = classifyKeywords([raw], kwNames()); if (d.keywords.length < 12 && !d.keywords.some((x) => x.toLowerCase() === k.value.toLowerCase())) d.keywords.push(k.value); redraw(); const n = form().elements.kw; n.value = ''; n.focus(); },
          abkwdel(el) { read(form()); const [gone] = d.keywords.splice(Number(el.dataset.i), 1); delete d.keywordNotes[gone]; redraw(); form().elements.kw.focus(); },
        },
        input: { ab() { read(form()); } },
        change: {
          ab() { read(form()); redraw(); },
          abroll(el) { read(form()); const dt = d.roll.damageType; d.roll = el.value === 'basic' ? { type: 'basic', attack: 'light' } : el.value === 'custom' ? { type: 'custom', toHit: true, hitStat: 'Focus', count: 1, die: 'd6', dmgStat: 'Power', times: 1 } : { type: 'none', say: '' }; if (dt && el.value !== 'none') d.roll.damageType = dt; redraw(); const again = document.getElementById(`ab-rt-${el.value}`); if (again) again.focus(); },
        },
        submit: { abkeep() { read(form()); for (const k of Object.keys(d.keywordNotes)) if (!d.keywords.includes(k) || !String(d.keywordNotes[k]).trim()) delete d.keywordNotes[k]; errs = check().errors; if (errs.length) { redraw(); const f = errs[0].field.replace('ability.', '').split('.')[0]; const bad = document.getElementById(`ab-${f}`) || form().querySelector('input'); if (bad) bad.focus(); return; } done = d; dlg.close(); } },
      } });
    // the preview and the checks follow typing without redrawing the field being typed in
    dlg.el.addEventListener('focusout', (e) => { if (e.target.matches && e.target.matches('[data-input="ab"]') && !dlg.closed) { read(form()); redraw(); } });
    loadReference().then((x) => { ref = x; if (!dlg.closed) redraw(); });
  });
}
