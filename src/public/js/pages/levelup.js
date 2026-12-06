// levelup.js: the level-up builder, inside the game lobby. A continuation of the character builder: the same Classes and Skills screens,
// with everything saved locked and the budget set to the EXP and IP the GM granted. There is no override here; the what-if preview
// can never be saved, and the server re-checks every level-up with the same rules (rules/levelup.js) before it spends anything.
import { html, toast, confirmDialog, dialog, debounce } from '../ui.js';
import { api, ApiError } from '../api.js';
import { pageTitle } from '../components.js';
import { navigate } from '../router.js';
import { LS } from '../config.js';
import { snd } from '../sound.js';
import * as R from '../rules/build.js';
import * as L from '../rules/levelup.js';
import * as V from '../builder/views.js';
import * as LV from '../builder/levelviews.js';
import { GUIDE } from '../builder/guide.js';

import { icon, named } from '../symbols.js';
import { emptyOfficial, loadOfficial, ensureClass } from '../builder/official.js';
export default function levelup(ctx) {
  const gid = ctx.route.params.id; const base = '/api/games/' + encodeURIComponent(gid); const DRAFT = 'lv.draft.' + gid;
  const S = {
    D: null, O: emptyOfficial(), lv: null, base: null, b: null, step: 3, maxStep: 6, srcIdx: 0, fail: '',
    q: { bt: '', cls: '', eq: '' }, lim: { cls: 36, eq: 48 }, flt: { tier: '', diff: '', role: '', avail: false, btAvail: false }, cat: 'All',
    guideOpen: LS.get('bld.guide') !== '0', guide: GUIDE, hint: '', errors: [], nothing: false, signedIn: true, saved: '', busy: false,
    sm: { to: {}, soul: {}, skills: {} }, smRes: null,
  };
  const build = () => S.lv && S.lv.mode === 'build';

  // ------------------------------------------------------------ bookkeeping
  const fresh = (src) => { const b = R.cleanBuild(src, S.D); b.wallet = L.walletFor(S.base, S.D, S.lv.wallet); return b; };
  const plain = () => { const { wallet, ...rest } = S.b; void wallet; return rest; };
  const sig = () => L.canon([S.base.classes, S.base.skills, S.base.xp]);
  const recheck = () => {
    if (build()) {
      // In a what-if preview, spending past the grant is the point of the preview, so it is information, not an error. The server never allows it.
      const money = /^(These levels cost|New classes cost)/;
      const errs = L.checkLevelUp(S.base, plain(), S.D, S.lv.wallet).errs.filter((e) => !(S.b.override && money.test(e.msg)));
      S.nothing = errs.some((e) => /^Nothing to save yet/.test(e.msg)); S.errors = errs.filter((e) => !/^Nothing to save yet/.test(e.msg));
    } else S.smRes = LV.smCheck(S);
  };
  const writeDraft = debounce(() => {
    try {
      if (build()) { const same = L.canon([S.b.classes, S.b.skills, S.b.xp]) === sig(); if (same) LS.del(DRAFT); else LS.set(DRAFT, JSON.stringify({ sig: sig(), classes: S.b.classes, skills: S.b.skills, xp: S.b.xp })); }
      else LS.set(DRAFT, JSON.stringify({ sm: S.sm }));
    } catch { /* storage blocked */ }
  }, 600);
  const touch = (render = true) => { S.hint = ''; recheck(); writeDraft(); if (render) ctx.update(); };
  const firstOpenSource = () => { const i = R.budgets(S.b, S.D).sources.findIndex((s) => s.left > 0); return i < 0 ? 0 : i; };
  const resetAll = () => { LS.del(DRAFT); S.sm = { to: {}, soul: {}, skills: {} }; if (build()) { S.b = fresh(S.base); S.srcIdx = firstOpenSource(); } recheck(); };
  const savedLevel = (name) => (S.base.classes.find((c) => c.name === name) || { level: 0 }).level;

  // ------------------------------------------------------------ navigation (Classes, Skills, Review; the other four steps are locked)
  const nextOf = (s) => LV.FLOW.find((x) => x > s); const prevOf = (s) => [...LV.FLOW].reverse().find((x) => x < s);
  const stepBad = () => S.errors.some((e) => e.step === R.STEPS[S.step].id);
  const canNext = () => nextOf(S.step) !== undefined && !(LV.FLOW.includes(S.step) && stepBad());
  const goStep = (i) => { S.step = Math.max(0, Math.min(R.STEPS.length - 1, i)); S.hint = ''; ctx.update(); window.scrollTo({ top: 0 }); };

  // ------------------------------------------------------------ class dialogs (the same dialog the creation builder uses)
  function openClass(name) {
    const body = () => V.classDialogBody(S, name);
    const d = dialog({
      title: name, wide: true, testid: 'class-dialog', body: body(), onClose: () => touch(),
      events: { click: {
        cunlock() {
          if (!R.classActions(S.b, S.D, name).ok) return;
          S.b.classes.push({ name, level: 1, picks: [], soul: '', picksDone: false }); snd.confirm(); d.update(body());
          if (S.D.unlockPicks[name]) openPicks(name);
        },
        clevel() {
          const a = R.classActions(S.b, S.D, name); if (!a.ok) return;
          const c = S.b.classes.find((x) => x.name === name); c.level = a.to; snd.select(); d.update(body());
          if (c.level >= S.D.rules.soulLevel && !c.soul) openSoul(name, () => d.update(body()));
        },
        cdown() {
          const c = S.b.classes.find((x) => x.name === name); if (!c || c.level <= Math.max(1, savedLevel(name))) return;
          c.level -= 1; if (c.level < S.D.rules.soulLevel && savedLevel(name) < S.D.rules.soulLevel) c.soul = ''; snd.tick(); d.update(body());
        },
        cremove() {
          if (savedLevel(name)) return;
          S.b.classes = S.b.classes.filter((x) => x.name !== name); delete S.b.skills['c:' + name]; delete S.b.xp['c:' + name]; snd.tick(); d.close();
        },
      } },
    });
    ensureClass(S, name, () => { if (!d.closed) d.update(body()); });
  }
  function openSoul(name, done) {
    const c = S.b.classes.find((x) => x.name === name);
    const d = dialog({
      title: `${name}: Soul (Level ${S.D.rules.soulLevel})`, modalOnly: true, testid: 'soul-dialog', onClose: () => done && done(),
      body: html`<p>Choose the main stat that gets +1. This is saved with the level-up.</p><div class="bld-picks">${S.D.mainStats.map((k) => html`<button type="button" class="bld-pick" data-act="soul" data-k="${k}" data-testid="soul-${k}"><b>+1 ${k}</b><span class="sub">${S.D.statNotes[k]}</span></button>`)}</div>`,
      events: { click: { soul(el) { c.soul = el.dataset.k; snd.confirm(); d.close(); } } },
    });
  }
  function openPicks(name) {
    const u = S.D.unlockPicks[name]; const c = S.b.classes.find((x) => x.name === name);
    const body = () => html`<p>${name} grants ${u.grants.join(', ')}. Choose ${u.count} ${u.title.toLowerCase()}s: <b data-testid="pick-count">${c.picks.length} of ${u.count}</b>.</p><div class="bld-picks">${u.options.map((o) => html`<button type="button" class="bld-pick ${c.picks.includes(o) ? 'on struck' : ''}" data-act="wpick" data-g="${o}" aria-pressed="${c.picks.includes(o) ? 'true' : 'false'}" ${!c.picks.includes(o) && c.picks.length >= u.count ? 'disabled' : ''}><b>${o}</b></button>`)}</div><div class="row"><button type="button" class="ib gold" data-act="pdone" data-testid="picks-done" ${named(c.picks.length >= u.count ? 'Done' : 'Skip the rest')}>${icon(c.picks.length >= u.count ? 'check' : 'fwd')}</button></div>`;
    const d = dialog({
      title: `${name}: ${u.title}`, modalOnly: true, testid: 'picks-dialog', body: body(), onClose: () => { c.picksDone = true; touch(); },
      events: { click: {
        wpick(el) { const g = el.dataset.g; c.picks = c.picks.includes(g) ? c.picks.filter((x) => x !== g) : [...c.picks, g]; d.update(body()); },
        pdone() { d.close(); },
      } },
    });
  }

  // ------------------------------------------------------------ saving
  const done = (r) => {
    LS.del(DRAFT); snd.confirm();
    toast(r.approved ? 'Level-up saved: ' + r.applied.join(', ') + '.' : 'Sent to your GM. Nothing is spent until they approve it.');
    navigate('/room/' + encodeURIComponent(gid));
  };
  async function submit(payload, spends) {
    if (!S.lv.game.approve && !(await confirmDialog({ title: 'Save this level-up?', text: `This spends ${spends} right away and cannot be undone. Your GM granted these points, and a level-up only ever uses them.`, yes: 'Save level-up', no: 'Keep editing' }))) return;
    S.busy = true; ctx.update();
    try { done(await api.post(base + '/me/level-up', payload)); } catch (e) { S.busy = false; snd.error(); toast(e instanceof ApiError ? e.message : 'Could not save the level-up.', 'error'); ctx.update(); }
  }
  async function withdraw() { try { await api.del(base + '/me/level-up'); toast('Withdrawn.'); snd.tick(); await ctx.reload(); } catch (e) { snd.error(); toast(e.message, 'error'); } }

  // ------------------------------------------------------------ render
  const adj = (m, k, d) => { const v = Math.max(0, (m[k] || 0) + d); if (v) m[k] = v; else delete m[k]; };
  const content = () => {
    const id = R.STEPS[S.step].id;
    if (LV.LOCKED.includes(id)) return LV.lockedView(S, id);
    if (id === 'classes') return V.classesView(S);
    if (id === 'skills') return V.skillsView(S);
    return LV.lvReview(S);
  };
  const wizard = () => {
    if (S.fail) return html`<div class="card"><div class="note err" role="alert" data-testid="levelup-fail">${S.fail}</div><div class="row"><a class="ib" href="#/room/${gid}" ${named("Back to the lobby")}>${icon("back")}</a></div></div>`;
    if (!build()) return html`<div class="card hi bld" data-testid="levelup" data-mode="sheet">${LV.sheetModeView(S)}${V.guideBox(S, LV.lvGuideLine(S))}</div>`;
    const nav = V.navBar(S, { canNext: canNext(), canBack: prevOf(S.step) !== undefined && LV.FLOW.includes(S.step) });
    return html`<div class="card hi bld" data-testid="levelup" data-mode="build" data-step="${R.STEPS[S.step].id}">${LV.lvPips(S)}<div class="bld-body">${content()}</div>${V.stepErrors(S)}${nav}${V.guideBox(S, LV.lvGuideLine(S))}</div>`;
  };
  const sm = (name) => S.lv.sheet.classes.find(([n]) => n === name);
  const smSet = (name, to) => { const from = sm(name)[1]; to = Math.max(from, to); if (to === from) { delete S.sm.to[name]; delete S.sm.soul[name]; } else S.sm.to[name] = to; if (!(from < S.D.rules.soulLevel && to >= S.D.rules.soulLevel)) delete S.sm.soul[name]; touch(); };

  return {
    title: 'Level up', layoutPage: 'levelup',
    async load() {
      S.fail = '';
      try { S.D = (await api.get('/api/reference/builder')).data; S.lv = await api.get(base + '/me/level-up'); } catch (e) { S.fail = e instanceof ApiError || e.message ? e.message : 'The level-up could not be loaded.'; return; }
      if (S.lv.mode === 'build') {
        S.base = R.cleanBuild(S.lv.base, S.D); S.b = fresh(S.base);
        try { const d = JSON.parse(LS.get(DRAFT) || 'null'); if (d && d.sig === sig()) S.b = fresh({ ...S.base, classes: d.classes, skills: d.skills, xp: d.xp }); } catch { /* ignore a bad draft */ }
        S.srcIdx = firstOpenSource(); if (S.step > 6) S.step = 3;
      } else {
        try { const d = JSON.parse(LS.get(DRAFT) || 'null'); if (d && d.sm) S.sm = { to: d.sm.to || {}, soul: d.sm.soul || {}, skills: d.sm.skills || {} }; } catch { /* ignore */ }
      }
      recheck();
      loadOfficial(S, () => ctx.update());
    },
    tiles() {
      const name = S.lv ? S.lv.character.name : 'your character';
      return [
        { id: 'levelup:title', req: true, span: 12, html: pageTitle('Game lobby', 'Level up: ' + name, S.lv ? `${S.lv.game.name} · spends only the EXP and IP your GM granted` : 'Level-ups happen in the game lobby.', html`<a class="ib sm" href="#/room/${gid}" data-testid="levelup-back" ${named("Back to the lobby")}>${icon("back")}</a>${S.lv ? html`<a class="ib sm" href="#/sheet/${S.lv.character.id}" ${named("Character sheet")}>${icon("character")}</a>` : ''}`) },
        { id: 'levelup:wizard', req: true, span: 12, html: wizard() },
      ];
    },
    events: {
      click: {
        pip(el) { goStep(+el.dataset.i); },
        back() { const p = prevOf(S.step); if (p !== undefined) { snd.tick(); goStep(p); } },
        next() { if (canNext()) { snd.select(); goStep(nextOf(S.step)); } },
        goto(el) { const i = R.STEPS.findIndex((s) => s.id === el.dataset.step); if (i >= 0) goStep(i); },
        clsopen(el) { openClass(el.dataset.n); },
        clsavail() { S.flt.avail = !S.flt.avail; S.lim.cls = 36; ctx.update(); },
        more(el) { S.lim[el.dataset.k] += 36; snd.tick(); ctx.update(); },
        src(el) { S.srcIdx = Math.max(0, S.srcIdx + +el.dataset.d); snd.tick(); ctx.update(); },
        sk(el) {
          const bu = R.budgets(S.b, S.D); const key = bu.sources[Math.min(S.srcIdx, bu.sources.length - 1)].key; const k = el.dataset.k; const d = +el.dataset.d;
          if (d < 0 && ((S.b.skills[key] || {})[k] || 0) <= ((S.base.skills[key] || {})[k] || 0)) return; // saved points stay
          S.b.skills[key] = S.b.skills[key] || {}; adj(S.b.skills[key], k, d); if (!Object.keys(S.b.skills[key]).length) delete S.b.skills[key]; snd.tick(); touch();
        },
        xp(el) {
          const bu = R.budgets(S.b, S.D); const key = bu.sources[Math.min(S.srcIdx, bu.sources.length - 1)].key; const k = el.dataset.k; const d = +el.dataset.d;
          if (d < 0 && ((S.b.xp[key] || {})[k] || 0) <= ((S.base.xp[key] || {})[k] || 0)) return;
          S.b.xp[key] = S.b.xp[key] || {}; adj(S.b.xp[key], k, d); if (!Object.keys(S.b.xp[key]).length) delete S.b.xp[key]; snd.tick(); touch();
        },
        whatif() { S.b.override = !S.b.override; snd.select(); toast(S.b.override ? 'What-if preview is on. Nothing planned here can be saved.' : 'What-if preview is off.'); touch(); },
        guide() { S.guideOpen = !S.guideOpen; LS.set('bld.guide', S.guideOpen ? '1' : '0'); ctx.update(); },
        async lvreset() { if (await confirmDialog({ title: 'Undo your changes?', text: 'This puts the level-up back to what is saved.', yes: 'Undo changes', no: 'Keep them' })) { resetAll(); snd.tick(); ctx.update(); } },
        withdraw,
        submit() {
          recheck(); if (S.errors.length || S.nothing || S.b.override) { snd.error(); toast(S.errors[0] ? S.errors[0].msg : S.b.override ? 'A what-if preview cannot be saved.' : 'Nothing to save yet.', 'error'); return; }
          const p = L.plan(S.base, S.b, S.D); return submit({ build: plain() }, `${p.expCost} EXP${p.ipCost ? ' and ' + p.ipCost + ' IP' : ''}`);
        },
        // sheet mode
        smup(el) { const n = el.dataset.n; smSet(n, (S.sm.to[n] || sm(n)[1]) + 1); snd.tick(); },
        smdown(el) { const n = el.dataset.n; smSet(n, (S.sm.to[n] || sm(n)[1]) - 1); snd.tick(); },
        smsk(el) { const k = el.dataset.k; const v = Math.max(0, (S.sm.skills[k] || 0) + +el.dataset.d); if (v) S.sm.skills[k] = v; else delete S.sm.skills[k]; snd.tick(); touch(); },
        smsubmit() {
          recheck(); const r = S.smRes; const errs = r.errs.filter((e) => !/^Choose a class to level up/.test(e.msg));
          if (errs.length) { snd.error(); toast(errs[0].msg, 'error'); return; }
          const req = LV.smRequest(S); if (!req.levels.length) { toast('Choose a class to level up.', 'error'); return; }
          return submit(req, `${r.plan.expCost} EXP`);
        },
      },
      change: { flt(el) { S.flt[el.dataset.key] = el.value; S.lim.cls = 36; ctx.update(); }, smsoul(el) { const n = el.dataset.n; if (el.value) S.sm.soul[n] = el.value; else delete S.sm.soul[n]; touch(); } },
      input: { clsq(el) { S.q.cls = el.value; S.lim.cls = 36; ctx.update(); } },
    },
  };
}
