// table/dice.js (0.4.0): the dice menu, opened from the d20 button in Tools.
//   The grid: d4 to d20 across, 1 to 5 down. Press a square to put that many of that die in the roll (press it again to take them out).
//   Roll quick select: up to three dice types, each with a typed count, added to the roll with one press.
//   The roll window at the bottom holds the one roll being built (it can also be typed in); Roll sends it to the server, which rolls it and
//   posts the result in chat. The GM can roll hidden (only the GM sees it); hidden starts on when the table rule says so.
import { html } from '../ui.js';
import { icon, named } from '../symbols.js';

export const DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];
const MAX_EACH = 5;
const fresh = () => ({ grid: {}, quick: [{ d: 'd20', n: '' }, { d: 'd6', n: '' }, { d: 'd8', n: '' }], extra: '', label: '', hidden: null });
const st = (ui) => (ui.dice || (ui.dice = fresh()));
/** The roll as one formula: the grid picks in die order, then anything added from quick select or typed. */
export function formulaOf(d) {
  const g = DICE.filter((x) => d.grid[x]).map((x) => `${d.grid[x]}${x}`).join('+');
  const ex = String(d.extra || '').trim().replace(/^\+/, '');
  return [g, ex].filter(Boolean).join('+');
}

export function diceMenu(ctx) {
  const ui = ctx.ui; if (!ui.diceOpen) return '';
  const d = st(ui), gm = ctx.store.st.snap.me.role === 'gm', f = formulaOf(d);
  const hidden = d.hidden === null ? !!(ctx.store.st.snap.rules || {}).rollsHidden : d.hidden, off = ctx.store.st.snap.session === 'off';
  return html`<div class="dicemenu" role="dialog" aria-label="Dice" data-testid="dice-menu">
    <div class="row"><b class="hd grow">Dice</b><button type="button" class="ib sm" data-act="dice" ${named('Close dice')}>${icon('close')}</button></div>
    <div class="dgrid" role="grid" aria-label="Pick how many of each die">
      <span></span>${DICE.map((x) => html`<b class="dh">${x}</b>`)}
      ${[1, 2, 3, 4, 5].map((n) => html`<b class="dh">${n}</b>${DICE.map((x) => html`<button type="button" class="dc ${d.grid[x] === n ? 'on' : d.grid[x] > n ? 'in' : ''}" data-act="dgrid" data-d="${x}" data-n="${n}" aria-pressed="${d.grid[x] === n}" aria-label="${n} ${x}" data-testid="dg-${n}${x}">${n}${x}</button>`)}`)}
    </div>
    <span class="lbl">Roll quick select</span>
    <div class="dquick">${d.quick.map((q, i) => html`<label class="sr" for="dq-n${i}">How many</label><input id="dq-n${i}" type="number" min="1" max="50" inputmode="numeric" value="${q.n}" placeholder="0" data-change="dqn" data-i="${i}" data-testid="dq-n${i}"><label class="sr" for="dq-d${i}">Die</label><select id="dq-d${i}" data-change="dqd" data-i="${i}" data-testid="dq-d${i}">${DICE.map((x) => html`<option ${q.d === x ? 'selected' : ''}>${x}</option>`)}</select>`)}
      <button type="button" class="ib sm" data-act="dqadd" data-testid="dq-add" ${named('Add to the roll')}>${icon('plus')}</button></div>
    <span class="lbl">Roll</span>
    <form class="droll" data-form="droll">
      <label class="sr" for="d-f">Roll formula</label><input id="d-f" name="formula" maxlength="60" value="${f}" placeholder="Pick dice above, or type 2d6+3" data-change="dtype" data-testid="dice-formula" autocomplete="off">
      <button type="button" class="ib sm" data-act="dclear" ${named('Clear the roll')}>${icon('reset')}</button>
      <label class="sr" for="d-l">What is this roll for (optional)</label><input id="d-l" name="label" maxlength="60" value="${d.label}" placeholder="For (optional)" data-change="dlabel">
      ${gm ? html`<label class="opt" for="d-h"><input type="checkbox" id="d-h" data-change="dhidden" ${hidden ? 'checked' : ''} data-testid="dice-hidden"><span>Hidden (only you see it)</span></label>` : ''}
      <button type="submit" class="ib gold" ${f && !off ? '' : 'disabled'} data-testid="dice-roll" ${named('Roll')}>${icon('roll')}</button>
      ${off ? html`<span class="sub">Rolls open when the session starts.</span>` : ''}
    </form></div>`;
}

export function diceActions(ctx, hooks) {
  const ui = ctx.ui, R = () => hooks.render();
  return {
    click: {
      dice() { ui.diceOpen = !ui.diceOpen; st(ui); R(); },
      dgrid(el) { const d = st(ui), x = el.dataset.d, n = +el.dataset.n; if (d.grid[x] === n) delete d.grid[x]; else d.grid[x] = Math.min(MAX_EACH, n); R(); },
      dqadd() {
        const d = st(ui), add = d.quick.filter((q) => +q.n > 0).map((q) => `${Math.min(50, Math.round(+q.n))}${q.d}`).join('+');
        if (!add) { hooks.say('Type how many of a die first.'); return; }
        d.extra = [String(d.extra || '').trim(), add].filter(Boolean).join('+'); d.quick.forEach((q) => { q.n = ''; }); R();
      },
      dclear() { const d = st(ui); d.grid = {}; d.extra = ''; d.label = ''; R(); },
    },
    change: {
      dqn(el) { st(ui).quick[+el.dataset.i].n = el.value; },
      dqd(el) { st(ui).quick[+el.dataset.i].d = el.value; },
      dtype(el) { const d = st(ui); d.grid = {}; d.extra = el.value.trim(); R(); },
      dlabel(el) { st(ui).label = el.value; },
      dhidden(el) { st(ui).hidden = el.checked; },
    },
    submit: {
      droll(form) {
        const d = st(ui), fd = new FormData(form), formula = String(fd.get('formula') || '').trim(), label = String(fd.get('label') || '').trim();
        if (!formula) return;
        const gm = ctx.store.st.snap.me.role === 'gm', hidden = gm && (d.hidden === null ? !!(ctx.store.st.snap.rules || {}).rollsHidden : d.hidden);
        return ctx.act(() => ctx.store.call('POST', '/roll', { formula, ...(label ? { label } : {}), ...(hidden ? { hidden: true } : {}) }).then(() => { d.grid = {}; d.extra = ''; d.label = ''; }), hidden ? 'Rolled. Only you can see it.' : null);
      },
    },
  };
}
