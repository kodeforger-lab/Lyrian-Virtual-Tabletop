// levelviews.js: the level-up builder's own screens. The class and skill screens are the creation builder's (builder/views.js) with S.lv set.
// This file adds what only a level-up has: pips with locked steps, read-only summaries of what is saved, the review and submit step,
// the simpler sheet-mode screen for characters with no saved build, and the guide's lines. No state changes here; events live in pages/levelup.js.
import { html } from '../ui.js';
import * as R from '../rules/build.js';
import * as L from '../rules/levelup.js';
import { budget, hex, whatIfToggle } from './views.js';

import { icon, named } from '../symbols.js';
/** Steps a level-up cannot change, and the order a player walks through the ones it can. */
export const LOCKED = ['race', 'stats', 'bt', 'equip'];
export const FLOW = [3, 4, 6];
const stepId = (i) => R.STEPS[i].id;

export function lvPips(S) {
  return html`<div class="bld-pips" role="list" aria-label="Level-up steps">${R.STEPS.map((s, i) => { const lock = LOCKED.includes(s.id); return html`<button type="button" role="listitem" class="bld-pip ${i === S.step ? 'cur' : ''} ${lock ? 'locked' : ''}" data-act="pip" data-i="${i}" title="${lock ? s.label + ' is saved and cannot change in a level-up' : s.label}" ${i === S.step ? 'aria-current="step"' : ''} data-testid="pip-${s.id}"><i>${lock ? icon('locked') : i + 1}</i><span>${s.label}</span></button>`; })}</div>`;
}

const savedNote = (what) => html`<div class="note" data-testid="locked-note"><b>Saved.</b> ${what} was settled when this character was made. A level-up cannot change it.</div>`;
/** Read-only look at a step a level-up cannot change. */
export function lockedView(S, id) {
  const { b, D } = S; const label = R.STEPS.find((s) => s.id === id).label;
  let body = '';
  if (id === 'race') body = html`<div class="bld-sumrow"><span>Game</span><b>${(D.games.find((g) => g.id === b.game) || {}).name || b.game}</b></div><div class="bld-sumrow"><span>Race</span><b>${R.raceLine(b, D) || 'Not recorded'}</b></div>`;
  else if (id === 'stats') { const st = R.stats(b, D); const dv = R.derive(b, D); body = html`<h3>Main stats</h3><div class="bld-hexes">${D.mainStats.map((k) => hex(k, st.main[k]))}</div><h3>Sub stats</h3><div class="bld-hexes">${D.subStats.map((k) => hex(k, st.sub[k]))}</div><h3>Derived</h3><div class="bld-hexes small">${Object.keys(dv).map((k) => hex(k, dv[k]))}</div>`; }
  else if (id === 'bt') { const l = R.btLabels(b, D); body = l.length ? html`${l.map((n) => html`<div class="bld-sumrow"><span>${n}</span></div>`)}` : html`<div class="sub">None</div>`; }
  else { const bu = R.budgets(b, D); body = html`${b.eq.length ? b.eq.map((e) => html`<div class="bld-sumrow"><span>${e.name}${e.qty > 1 ? ' ×' + e.qty : ''}</span><b>${(R.itemCost(D, e) * e.qty).toLocaleString()}</b></div>`) : html`<div class="sub">None</div>`}<div class="bld-sumrow"><span>Clim remaining</span><b>${Math.max(0, bu.climLeft).toLocaleString()}</b></div>`; }
  return html`<h2>${label} <span class="chip sm">Saved</span></h2>${savedNote(label)}<div class="bld-locked">${body}</div>`;
}

// ---------------------------------------------------------------- review and submit (build mode)
const aheadNote = (a) => (a ? html`<div class="note warn" role="status" data-testid="ahead-note"><b>Your sheet is ahead of what your GM granted</b> (${L.auditText(a)}). Your GM has been told and can accept it. Level-ups still spend only what was granted.</div>` : '');
export function lvReview(S) {
  const { b, D } = S; const bu = R.budgets(b, D); const p = L.plan(S.base, b, D); const w = S.b.wallet; const lv = S.lv;
  const dvA = R.derive(S.base, D); const dvB = R.derive(b, D); const stA = R.stats(S.base, D); const stB = R.stats(b, D);
  const moved = [...Object.keys(dvB).filter((k) => dvB[k] !== dvA[k]).map((k) => [k, dvA[k], dvB[k]]), ...D.mainStats.filter((k) => stB.main[k] !== stA.main[k]).map((k) => [k, stA.main[k], stB.main[k]])];
  const tA = R.skillTotals(S.base, D); const tB = R.skillTotals(b, D);
  const skillGain = Object.keys({ ...tB.pts, ...tB.exp }).map((k) => [k, (tB.pts[k] || 0) - (tA.pts[k] || 0), (tB.exp[k] || 0) - (tA.exp[k] || 0)]).filter((x) => x[1] || x[2]);
  const short = { exp: Math.max(0, p.expCost - w.exp), ip: Math.max(0, p.ipCost - w.ip) };
  const errs = S.errors; const blocked = errs.length || S.nothing || b.override || S.busy;
  const label = lv.game.approve ? 'Send to my GM for approval' : 'Save level-up';
  return html`<h2>Review your level-up</h2>${aheadNote(lv.ahead)}
  ${lv.pending ? html`<div class="note" role="status" data-testid="pending-note"><b>Waiting for your GM.</b> ${lv.pending.summary.join(', ')} (${lv.pending.expCost} EXP${lv.pending.ipCost ? ', ' + lv.pending.ipCost + ' IP' : ''}). You can withdraw it and send a new one.<div class="row"><button type="button" class="ib sm" data-act="withdraw" data-testid="lv-withdraw" ${named("Withdraw it")}>${icon("undo")}</button></div></div>` : ''}
  ${b.override ? html`<div class="note warn" data-testid="whatif-banner"><b>What-if preview is on.</b> This is a plan, not a level-up. Turn it off to save.${short.exp || short.ip ? html` <span data-testid="whatif-short">It is ${[short.exp ? short.exp + ' EXP' : '', short.ip ? short.ip + ' IP' : ''].filter(Boolean).join(' and ')} past what your GM granted.</span>` : ''}</div>` : ''}
  <div class="bld-revgrid"><section><h3>What you are buying</h3>${p.gains.length ? L.planLines(p).map((t) => html`<div class="bld-sumrow"><span>${t}</span></div>`) : html`<div class="sub">No new levels yet</div>`}<div class="bld-sumrow"><span>Total levels</span><b>${p.total} / ${D.rules.totalLevels}</b></div></section>
  <section><h3>Cost against what was granted</h3>${budget('Granted EXP', bu.classLeft, w.exp)}${budget('Granted IP', bu.ipLeft, w.ip)}<div class="bld-sumrow"><span>EXP after this</span><b data-testid="exp-after">${Math.max(0, w.exp - p.expCost)}</b></div><div class="bld-sumrow"><span>IP after this</span><b data-testid="ip-after">${Math.max(0, w.ip - p.ipCost)}</b></div></section>
  <section><h3>Stats that change</h3>${moved.length ? moved.map(([k, a, c]) => html`<div class="bld-sumrow"><span>${k}</span><b>${a} to ${c}</b></div>`) : html`<div class="sub">None</div>`}</section>
  <section><h3>New skill points</h3>${skillGain.length ? skillGain.map(([k, n, e]) => html`<div class="bld-sumrow"><span>${k}</span><b>${n ? '+' + n : ''}${e ? ' +' + e + ' exp' : ''}</b></div>`) : html`<div class="sub">None placed</div>`}</section></div>
  ${errs.length ? html`<div class="note err" role="alert" data-testid="review-errors"><b>Fix these first</b><ul>${errs.map((e) => html`<li>${e.msg} <button type="button" class="linkish" data-act="goto" data-step="${e.step}">Go to ${R.STEPS.find((s) => s.id === e.step).label}</button></li>`)}</ul></div>` : ''}
  <div class="row bld-final"><button type="button" class="ib gold" data-act="submit" ${blocked || lv.pending ? 'disabled' : ''} data-testid="lv-submit" ${named(S.busy ? 'Saving…' : label)}>${icon('save')}</button><button type="button" class="ib" data-act="lvreset" data-testid="lv-reset" ${named("Undo my changes")}>${icon("reset")}</button>${whatIfToggle(S)}</div>
  <p class="sub">${lv.game.approve ? 'This table asks the GM to approve each level-up. Nothing is spent until they say yes.' : 'This table levels freely within what the GM granted. Saving spends the EXP and IP right away.'} Level-ups happen in the lobby, before the session starts.</p>`;
}

// ---------------------------------------------------------------- sheet mode (no saved build)
const WHY = { no_build: 'This character was imported or made outside the builder, so it has no saved build. You can level the classes it already has. New classes need a character made in the builder.', sheet_edited: 'This sheet was edited by hand and no longer matches its saved build, so level-ups work from the sheet. New classes need a character made in the builder.' };
export function smRequest(S) {
  const levels = S.lv.sheet.classes.map(([name, from]) => ({ name, from, to: S.sm.to[name] || from })).filter((x) => x.to > x.from)
    .map((x) => ({ name: x.name, to: x.to, ...(x.from < S.D.rules.soulLevel && x.to >= S.D.rules.soulLevel ? { soul: S.sm.soul[x.name] || '' } : {}) }));
  const skills = Object.fromEntries(Object.entries(S.sm.skills).filter(([, n]) => n > 0));
  return { levels, skills };
}
export function smCheck(S) { return L.checkSheetLevelUp({ classes: S.lv.sheet.classes, skills: S.lv.sheet.skills }, smRequest(S), S.D, S.lv.wallet); }
export function sheetModeView(S) {
  const { D, lv } = S; const R_ = D.rules; const res = S.smRes; const p = res.plan; const w = lv.wallet; const req = smRequest(S);
  const placed = Object.values(S.sm.skills).reduce((a, n) => a + n, 0);
  const errs = res.errs.filter((e) => !(/^Choose a class to level up/.test(e.msg)));
  const blocked = errs.length || !req.levels.length || S.busy || lv.pending;
  return html`${budget('Granted EXP', Math.max(0, w.exp - p.expCost), w.exp, html`<span class="chip sm" data-testid="ip-chip">Granted IP: ${w.ip}</span>`, w.exp - p.expCost < 0)}
  <div class="note" data-testid="sheet-mode-note">${WHY[lv.why] || WHY.no_build}</div>${aheadNote(lv.ahead)}
  ${lv.pending ? html`<div class="note" role="status" data-testid="pending-note"><b>Waiting for your GM.</b> ${lv.pending.summary.join(', ')} (${lv.pending.expCost} EXP).<div class="row"><button type="button" class="ib sm" data-act="withdraw" data-testid="lv-withdraw" ${named("Withdraw it")}>${icon("undo")}</button></div></div>` : ''}
  <h2>Your classes</h2><div class="bld-smlist">${lv.sheet.classes.map(([name, from]) => {
    const to = S.sm.to[name] || from; const cross = from < R_.soulLevel && to >= R_.soulLevel; const lv3 = from < R_.skillLevel && to >= R_.skillLevel;
    return html`<div class="bld-smrow" data-testid="sm-${name.toLowerCase().replace(/\W+/g, '-')}"><div class="row"><b class="grow">${name}</b><span class="sub">saved Lv. ${from}</span><button type="button" class="ib sm" data-act="smdown" data-n="${name}" ${to > from ? '' : 'disabled'} aria-label="${name} down" data-tip="${name} down">${icon("minus")}</button><b data-testid="sm-to-${name.toLowerCase().replace(/\W+/g, '-')}">Lv. ${to}${to >= R_.maxLevel ? ' (max)' : ''}</b><button type="button" class="ib sm" data-act="smup" data-n="${name}" ${to < R_.maxLevel && p.total < R_.totalLevels ? '' : 'disabled'} aria-label="${name} up" data-tip="${name} up">${icon("plus")}</button>${to > from ? html`<span class="chip sm g">${(to - from) * R_.levelCost} EXP</span>` : ''}</div>
    ${cross ? html`<div class="row"><label class="f" for="soul-${name.replace(/\W+/g, '-')}">Soul (Lv ${R_.soulLevel}): +1 main stat<select id="soul-${name.replace(/\W+/g, '-')}" data-change="smsoul" data-n="${name}" data-testid="sm-soul-${name.toLowerCase().replace(/\W+/g, '-')}"><option value="">Choose a stat</option>${D.mainStats.map((k) => html`<option value="${k}" ${S.sm.soul[name] === k ? 'selected' : ''}>${k}</option>`)}</select></label></div>` : ''}
    ${lv3 ? html`<div class="sub">Reaching Lv. ${R_.skillLevel} grants ${R_.classSkillPoints} skill points (placed below).</div>` : ''}</div>`;
  })}</div>
  ${p.skillPoints ? html`<h2>New skill points <span class="chip sm" data-testid="sm-skill-left">${p.skillPoints - placed} left of ${p.skillPoints}</span></h2><div class="bld-skills">${Object.values(D.skills).flat().map((k) => { const add = S.sm.skills[k] || 0; const now = (lv.sheet.skills[k] || 0) + add; return html`<div class="bld-skill"><b>${k}</b><span class="sub">${now} total</span><div class="row"><button type="button" class="ib sm" data-act="smsk" data-k="${k}" data-d="-1" ${add > 0 ? '' : 'disabled'} aria-label="${k} down" data-tip="${k} down">${icon("minus")}</button><b data-testid="sm-sk-${k}">${add}</b><button type="button" class="ib sm" data-act="smsk" data-k="${k}" data-d="1" ${placed < p.skillPoints && now < R_.maxSkill ? '' : 'disabled'} aria-label="${k} up" data-tip="${k} up">${icon("plus")}</button></div></div>`; })}</div>` : ''}
  ${errs.length ? html`<ul class="note err" role="alert" data-testid="sm-errors">${errs.slice(0, 4).map((e) => html`<li>${e.msg}</li>`)}</ul>` : ''}
  <div class="bld-total"><span>This level-up costs</span><b data-testid="lv-cost">${p.expCost} EXP</b></div><div class="bld-total"><span>Total levels</span><b data-testid="lv-total">${p.total} / ${R_.totalLevels}</b></div>
  <div class="row bld-final"><button type="button" class="ib gold" data-act="smsubmit" ${blocked ? 'disabled' : ''} data-testid="lv-submit" ${named(S.busy ? 'Saving…' : lv.game.approve ? 'Send to my GM for approval' : 'Save level-up')}>${icon(lv.game.approve ? 'letter' : 'save')}</button><button type="button" class="ib" data-act="lvreset" data-testid="lv-reset" ${named("Undo my changes")}>${icon("reset")}</button></div>
  <p class="sub">${lv.game.approve ? 'This table asks the GM to approve each level-up.' : 'This table levels freely within what the GM granted.'} Level-ups happen in the lobby, before the session starts.</p>`;
}

// ---------------------------------------------------------------- the guide's lines
export function lvGuideLine(S) {
  const id = S.lv.mode === 'build' ? stepId(S.step) : 'sheet';
  if (S.lv.pending) return 'Your level-up is with the GM now. You can withdraw it if you change your mind.';
  if (LOCKED.includes(id)) return 'These are saved. Only levels, classes and the skill points they unlock can grow in a level-up.';
  if (S.b && S.b.override) return 'This is a what-if. It shows what the numbers could become, and it cannot be saved.';
  const w = S.lv.wallet;
  if (w.exp < S.D.rules.levelCost && S.lv.mode === 'build' && !L.plan(S.base, S.b, S.D).gains.length) return 'Your GM has granted ' + w.exp + ' EXP so far. A level costs ' + S.D.rules.levelCost + '. Try the what-if preview to plan ahead.';
  if (id === 'classes') return 'Level a class you have, or unlock a new one with EXP and 1 IP. Everything here is paid from what your GM granted.';
  if (id === 'skills') return 'A class that reaches level ' + S.D.rules.skillLevel + ' brings ' + S.D.rules.classSkillPoints + ' new skill points. Saved points stay as they are.';
  if (id === 'review') return S.errors.length ? 'One thing needs fixing before this can be saved.' : 'Look it over. ' + (S.lv.game.approve ? 'Your GM approves it next.' : 'Saving spends the EXP and IP right away.');
  return 'Pick a class to level up. A level costs ' + S.D.rules.levelCost + ' EXP.';
}
