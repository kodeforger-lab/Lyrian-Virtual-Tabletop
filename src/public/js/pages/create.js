// create.js: the character builder. Seven steps in the same order as the official builder: Race, Stats, Breakthroughs, Classes,
// Skills, Equipment, Review. All rules come from rules/build.js, which the server re-runs before it saves anything.
import { html, toast, confirmDialog, dialog, uid } from '../ui.js';
import { api, ApiError } from '../api.js';
import { pageTitle } from '../components.js';
import { navigate } from '../router.js';
import { signedIn, user } from '../state.js';
import { LS } from '../config.js';
import { snd } from '../sound.js';
import * as R from '../rules/build.js';
import * as V from '../builder/views.js';
import { guideLine, GUIDE } from '../builder/guide.js';

import { icon, named } from '../symbols.js';
import { emptyOfficial, loadOfficial, ensureClass } from '../builder/official.js';
const GUEST_DRAFT = 'builder.saved-draft:guest';

export default function create(ctx) {
  const S = {
    D: null, O: emptyOfficial(), b: R.emptyBuild(), step: 0, maxStep: 0, rs: 'game', ss: 'main', selTok: null, srcIdx: 0,
    q: { bt: '', cls: '', eq: '' }, lim: { cls: 36, eq: 48 }, flt: { tier: '', diff: '', role: '', avail: false, btAvail: false }, cat: 'All',
    guideOpen: LS.get('bld.guide') !== '0', guide: GUIDE, hint: '', errors: [], portrait: null, signedIn: false, saved: '', busy: false,
  };

  // ------------------------------------------------------------ bookkeeping
  const recheck = () => { S.errors = R.validate(S.b, S.D, { final: true }); };
  // Working choices are deliberately volatile. Only the Save Draft button writes them.
  let owner, held = null, heldRevision = null, lookupFailed = false, opened = false, editingSaved = false;
  const changed = () => { S.saved = 'Unsaved changes. Save Draft to keep them.'; };
  const touch = (render = true) => { S.hint = ''; recheck(); changed(); if (render) ctx.update(); };
  const reset = () => {
    editingSaved = false;
    S.b = R.emptyBuild(); S.step = 0; S.maxStep = 0; S.rs = 'game'; S.ss = 'main'; S.selTok = null; S.srcIdx = 0; S.portrait = null; S.saved = '';
    recheck(); ctx.update();
  };
  async function saveDraft() {
    if (!S.b.game || S.busy || user()?.id !== owner) return;
    S.busy = true; ctx.update();
    try {
      if (owner && lookupFailed) {
        const res = await api.get('/api/builder/draft');
        held = res.draft; heldRevision = res.revision;
        lookupFailed = false;
      }
      if (held && !editingSaved && !(await confirmDialog({ title: 'Replace saved draft?', text: 'Saving this new draft will replace your previous saved draft.', yes: 'Replace draft', no: 'Keep existing draft', danger: true }))) return;
      const snapshot = JSON.parse(JSON.stringify(S.b));
      if (owner) {
        const res = await api.put('/api/builder/draft', { build: snapshot, expectedRevision: heldRevision || 'none' });
        heldRevision = res.revision;
      }
      else {
        const json = JSON.stringify(snapshot);
        LS.set(GUEST_DRAFT, json);
        if (LS.get(GUEST_DRAFT) !== json) throw new Error('Draft storage is unavailable.');
      }
      held = snapshot; editingSaved = true;
      // A slower request must not mark changes made during that request as saved.
      if (JSON.stringify(S.b) === JSON.stringify(snapshot)) S.saved = owner ? 'Draft saved to your account' : 'Draft saved on this browser';
    } catch (e) {
      if (e instanceof ApiError && e.code === 'draft_changed') {
        lookupFailed = true; editingSaved = false;
        toast('The saved draft changed in another tab. Your edits are still here. Save Draft again to review replacing it.', 'error');
      } else toast('Draft wasn’t saved. Keep this page open and try again.', 'error');
    }
    finally { S.busy = false; ctx.update(); }
  }

  // ------------------------------------------------------------ navigation
  const raceDef = () => R.raceDef(S.b, S.D);
  const raceNext = () => {
    const r = raceDef();
    if (S.rs === 'game') return 'race';
    if (S.rs === 'race') return r.choice ? 'human' : r.houses ? 'house' : r.special ? 'hybrid' : 'ancestry';
    if (S.rs === 'hybrid') { const er = R.effRace(S.b, S.D); return er && er.choice ? 'human' : 'ancestry'; }
    return null;
  };
  const raceLast = () => { let rs = S.b.game ? 'race' : 'game'; if (S.b.race) { const save = S.rs; S.rs = 'race'; for (let n = raceNext(); n; n = raceNext()) { rs = n; S.rs = n; } S.rs = save; } return rs; };
  const raceReady = () => {
    const b = S.b; const r = raceDef();
    if (S.rs === 'game') return !!(b.game && !S.D.games.find((g) => g.id === b.game).soon);
    if (S.rs === 'race') return !!r;
    if (S.rs === 'ancestry') return !!b.ancestry;
    if (S.rs === 'house') return !!b.ancestry && (b.ancestry !== 'Mixed House' || !!b.house2);
    if (S.rs === 'human') return !!(b.hb.main && b.hb.sub);
    if (S.rs === 'hybrid') return !!(b.hybrid && b.base);
    return false;
  };
  const statsFull = () => (S.ss === 'main' ? S.D.mainStats : S.D.subStats).every((k) => Number.isInteger(S.b[S.ss === 'main' ? 'main' : 'sub'][k]));
  const stepBad = () => S.errors.some((e) => e.step === R.STEPS[S.step].id);
  const canNext = () => {
    const id = R.STEPS[S.step].id;
    if (id === 'race') return raceReady();
    if (id === 'stats') return S.ss === 'summary' ? true : statsFull();
    if (id === 'review') return false;
    return !stepBad();
  };
  const goStep = (i) => {
    S.step = Math.max(0, Math.min(R.STEPS.length - 1, i)); S.maxStep = Math.max(S.maxStep, S.step); S.hint = ''; S.selTok = null;
    if (S.step === 0) S.rs = raceLast();
    if (S.step === 1 && S.ss !== 'summary') S.ss = 'main';
    ctx.update(); window.scrollTo({ top: 0 });
  };
  const advance = () => {
    snd.select();
    const id = R.STEPS[S.step].id;
    if (id === 'race') { const n = raceNext(); if (n) { S.rs = n; S.hint = ''; ctx.update(); } else goStep(1); return; }
    if (id === 'stats') { if (S.ss === 'main') { S.ss = 'sub'; S.selTok = null; } else if (S.ss === 'sub') { S.ss = 'summary'; } else { goStep(2); return; } ctx.update(); return; }
    goStep(S.step + 1);
  };
  async function next() {
    if (!canNext()) return;
    const id = R.STEPS[S.step].id; const bu = R.budgets(S.b, S.D);
    if (id === 'bt' && bu.btLeft > 0 && !S.b.override) {
      if (!(await confirmDialog({ title: 'Unspent breakthrough EXP', text: `You have ${bu.btLeft} unspent breakthrough EXP. It is lost when you leave this step.`, yes: 'Lose it and continue', no: 'Keep spending' }))) return;
    }
    if (id === 'classes') {
      const lost = Math.max(0, bu.classLeft - bu.humanBonus);
      if (lost > 0 && !S.b.override && !(await confirmDialog({ title: 'Unspent class EXP', text: `You have ${lost} unspent creation EXP that will be lost. Creation EXP cannot be saved.${bu.humanBonus ? ` The ${bu.humanBonus} bonus EXP from your Human heritage carries over.` : ''}`, yes: 'Lose it and continue', no: 'Keep spending' }))) return;
    }
    if (id === 'skills' && bu.sources.some((s) => s.left > 0) && !(await confirmDialog({ title: 'Unspent skill points', text: `You still have ${bu.sources.reduce((a, s) => a + Math.max(0, s.left), 0)} skill points to place.`, yes: 'Continue anyway', no: 'Keep placing' }))) return;
    advance();
  }
  const back = () => {
    snd.tick(); const id = R.STEPS[S.step].id;
    if (id === 'race') {
      if (S.rs === 'game') return;
      if (S.rs === 'race') S.rs = 'game'; else S.rs = raceDef() && raceDef().special && S.rs !== 'hybrid' ? 'hybrid' : 'race';
      ctx.update(); return;
    }
    if (id === 'stats') { if (S.ss === 'summary') S.ss = 'sub'; else if (S.ss === 'sub') S.ss = 'main'; else { goStep(0); return; } S.selTok = null; ctx.update(); return; }
    if (id === 'bt') S.ss = 'summary';
    goStep(S.step - 1);
  };

  // ------------------------------------------------------------ class dialogs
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
          if (c.level === S.D.rules.soulLevel && !c.soul) openSoul(name, () => d.update(body()));
        },
        cdown() { const c = S.b.classes.find((x) => x.name === name); c.level -= 1; if (c.level < S.D.rules.soulLevel) c.soul = ''; d.update(body()); },
        cremove() { S.b.classes = S.b.classes.filter((x) => x.name !== name); S.b.skills['c:' + name] && delete S.b.skills['c:' + name]; S.b.xp['c:' + name] && delete S.b.xp['c:' + name]; snd.tick(); d.close(); },
      } },
    });
    ensureClass(S, name, () => { if (!d.closed) d.update(body()); });
  }
  function openSoul(name, done) {
    const c = S.b.classes.find((x) => x.name === name);
    const d = dialog({
      title: `${name}: Soul (Level ${S.D.rules.soulLevel})`, modalOnly: true, testid: 'soul-dialog', onClose: () => done && done(),
      body: html`<p>Choose the main stat that gets +1.</p><div class="bld-picks">${S.D.mainStats.map((k) => html`<button type="button" class="bld-pick" data-act="soul" data-k="${k}" data-testid="soul-${k}"><b>+1 ${k}</b><span class="sub">${S.D.statNotes[k]}</span></button>`)}</div>`,
      events: { click: { soul(el) { c.soul = el.dataset.k; snd.confirm(); d.close(); } } },
    });
  }
  function openPicks(name) {
    const u = S.D.unlockPicks[name]; const c = S.b.classes.find((x) => x.name === name);
    const body = () => html`<p>${name} grants ${u.grants.join(', ')}. Choose ${u.count} ${u.title.toLowerCase()}s: <b data-testid="pick-count">${c.picks.length} of ${u.count}</b>.</p><div class="bld-picks">${u.options.map((o) => html`<button type="button" class="bld-pick ${c.picks.includes(o) ? 'on struck' : ''}" data-act="wpick" data-g="${o}" aria-pressed="${c.picks.includes(o)}" ${!c.picks.includes(o) && c.picks.length >= u.count ? 'disabled' : ''}><b>${o}</b></button>`)}</div><div class="row"><button type="button" class="ib gold" data-act="pdone" data-testid="picks-done" ${named(c.picks.length >= u.count ? 'Done' : 'Skip the rest')}>${icon(c.picks.length >= u.count ? 'check' : 'fwd')}</button></div>`;
    const d = dialog({
      title: `${name}: ${u.title}`, modalOnly: true, testid: 'picks-dialog', body: body(), onClose: () => { c.picksDone = true; touch(); },
      events: { click: {
        wpick(el) { const g = el.dataset.g; c.picks = c.picks.includes(g) ? c.picks.filter((x) => x !== g) : [...c.picks, g]; d.update(body()); },
        pdone() { d.close(); },
      } },
    });
  }
  function openItem(name) {
    const def = R.itemDef(S.D, name); const cur = S.b.eq.find((e) => e.name === name);
    const loc = { qty: cur ? cur.qty : 1, price: cur && cur.price != null ? cur.price : null };
    const d = dialog({
      title: name, wide: true, testid: 'item-dialog', body: V.itemDialogBody(S, name), onClose: () => touch(),
      events: {
        input: { itemqty(el) { loc.qty = Math.max(1, Math.min(99, Math.round(+el.value) || 1)); }, itemprice(el) { loc.price = Math.max(0, Math.min(1e6, Math.round(+el.value) || 0)); } },
        click: {
          itemadd() {
            if (def.cost == null && loc.price == null) { toast('Enter a price first.', 'error'); return; }
            const e = { name, qty: loc.qty, ...(def.cost == null ? { price: loc.price } : {}) };
            const bu = R.budgets(S.b, S.D); const old = cur ? R.itemCost(S.D, cur) * cur.qty : 0;
            if (!S.b.override && bu.climSpent - old + R.itemCost(S.D, e) * e.qty > bu.climTotal) { snd.error(); toast('That is more than your Clim budget.', 'error'); return; }
            S.b.eq = cur ? S.b.eq.map((x) => (x.name === name ? e : x)) : [...S.b.eq, e]; snd.confirm(); d.close();
          },
          itemdel() { S.b.eq = S.b.eq.filter((x) => x.name !== name); d.close(); },
        },
      },
    });
  }

  // ------------------------------------------------------------ finish
  async function finish() {
    recheck();
    if (S.errors.length) { snd.error(); toast(S.errors[0].msg, 'error'); return; }
    if (!S.signedIn) { toast('Sign in to keep this character in your account, or download the .aschar file.', 'error'); return; }
    if (S.busy || user()?.id !== owner) return;
    S.busy = true; ctx.update();
    try {
      const consumes = editingSaved && !!heldRevision;
      const r = await api.post('/api/characters/build', { build: S.b, keepDraft: !consumes, ...(consumes ? { draftRevision: heldRevision } : {}) }); snd.confirm(); toast('Character created. This is its full sheet.'); navigate('/sheet/' + encodeURIComponent(r.character.id));
    } catch (e) { S.busy = false; snd.error(); toast(e instanceof ApiError ? e.message : 'Could not create the character.', 'error'); ctx.update(); }
  }
  function download() {
    recheck(); if (S.errors.length) { toast(S.errors[0].msg, 'error'); return; }
    const file = R.toAschar(S.b, S.D, 'lvtt-' + uid().toLowerCase() + Date.now().toString(36));
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = (S.b.name.trim().replace(/[^\w -]+/g, '') || 'character') + '.aschar'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('Downloaded. Import it on the Characters page or in the official vault.');
  }

  // ------------------------------------------------------------ render
  const content = () => {
    const id = R.STEPS[S.step].id;
    if (id === 'race') return V.raceView(S);
    if (id === 'stats') return V.statsView(S);
    if (id === 'bt') return V.btView(S);
    if (id === 'classes') return V.classesView(S);
    if (id === 'skills') return V.skillsView(S);
    if (id === 'equip') return V.equipView(S);
    return V.reviewView(S);
  };
  const adj = (m, k, d) => { const v = Math.max(0, (m[k] || 0) + d); if (v) m[k] = v; else delete m[k]; };

  return {
    title: 'Character builder', layoutPage: 'create',
    async load() {
      S.signedIn = signedIn();
      try { S.D = (await api.get('/api/reference/builder')).data; } catch (e) { if (e.notFound) throw new ApiError({ message: 'The character builder data could not be loaded. Try again in a moment, or import a character from the official builder on the Characters page.' }); throw e; }
      if (!opened) {
        owner = user()?.id;
        let remote = null;
        if (owner) {
          try { const res = await api.get('/api/builder/draft'); remote = res.draft; heldRevision = res.revision; }
          catch { lookupFailed = true; }
        }
        held = remote;
        if (!owner) {
          try { held = JSON.parse(LS.get(GUEST_DRAFT) || 'null'); } catch { /* corrupt local draft */ }
        }
        opened = true;
      }
      recheck();
      loadOfficial(S, () => ctx.update());
    },
    tiles() {
      const nav = V.navBar(S, { canNext: canNext(), canBack: !(S.step === 0 && S.rs === 'game'), nextLabel: S.step === 1 && S.ss === 'summary' ? 'Confirm stats' : 'Next', showReset: S.step === 1 && S.ss !== 'summary' });
      return [
        { id: 'create:title', req: true, span: 12, html: pageTitle('Characters', 'Character builder', 'Seven steps. Start fresh on Choose your game. Only Save Draft keeps unfinished work.', html`<a class="ib sm" href="#/characters" ${named("Import a file instead")}>${icon("publish")}</a>`) },
        { id: 'create:wizard', req: true, span: 12, html: html`<div class="card hi bld" data-testid="builder" data-step="${R.STEPS[S.step].id}">${held && !editingSaved && !S.b.game ? html`<div class="note row" data-testid="saved-builder-draft"><span class="grow">A saved draft is available. Open it only if you want those choices.</span>${S.step === 0 && S.rs === 'game' && !S.b.game ? html`<button type="button" class="pill sm" data-act="loadsaved" data-testid="builder-resume">Reopen Saved Draft</button>` : ''}</div>` : ''}${V.pips(S)}<div class="bld-body">${content()}</div>${V.stepErrors(S)}${S.step === 6 ? '' : nav}<div class="row"><button type="button" class="pill sm" data-act="savedraft" data-testid="builder-save-draft" ${!S.b.game || S.busy ? 'disabled' : ''}>Save Draft</button></div>${S.saved ? html`<div class="sub bld-saved" role="status">${S.saved}</div>` : ''}${V.guideBox(S, guideLine(S))}</div>` },
      ];
    },
    events: {
      click: {
        pip(el) { const i = +el.dataset.i; if (i <= S.maxStep) goStep(i); },
        back, next,
        loadsaved() {
          if (!held || S.step !== 0 || S.rs !== 'game' || S.b.game) return;
          S.b = R.cleanBuild(held, S.D); editingSaved = true;
          S.saved = 'Saved choices loaded. Review from the first screen.'; recheck(); ctx.update();
        },
        savedraft: saveDraft,
        game(el) { S.b.game = el.dataset.id; snd.select(); touch(); },
        race(el) { const n = el.dataset.name; if (S.b.race !== n) Object.assign(S.b, { race: n, ancestry: '', house2: '', hybrid: '', base: '', hb: { main: '', sub: '' } }); snd.select(); touch(); },
        anc(el) { S.b.ancestry = el.dataset.name; if (S.b.ancestry !== 'Mixed House') S.b.house2 = ''; snd.select(); touch(); },
        house2(el) { S.b.house2 = el.dataset.name; snd.select(); touch(); },
        hyb(el) { S.b.hybrid = el.dataset.name; S.b.base = ''; S.b.ancestry = ''; S.b.hb = { main: '', sub: '' }; snd.select(); touch(); },
        base(el) { S.b.base = el.dataset.name; S.b.ancestry = ''; S.b.hb = { main: '', sub: '' }; snd.select(); touch(); },
        hb(el) { S.b.hb[el.dataset.kind] = el.dataset.v; snd.select(); touch(); },
        tok(el) { const v = +el.dataset.v; S.selTok = S.selTok === v ? null : v; snd.tick(); ctx.update(); },
        slot(el) {
          const m = S.b[S.ss === 'sub' ? 'sub' : 'main']; const k = el.dataset.k;
          if (S.selTok != null) { m[k] = S.selTok; S.selTok = null; snd.select(); } else if (Number.isInteger(m[k])) { delete m[k]; snd.tick(); } else return;
          touch();
        },
        statreset() { S.b[S.ss === 'sub' ? 'sub' : 'main'] = {}; S.selTok = null; touch(); },
        override() { S.b.override = !S.b.override; if (S.b.override) toast('Override is on. Requirements and budgets are skipped, and the sheet is marked for GM approval.'); touch(); },
        btavail() { S.flt.btAvail = !S.flt.btAvail; ctx.update(); },
        btadd(el) {
          const n = el.dataset.n; const d = S.D.breakthroughs.find((x) => x.name === n); const bu = R.budgets(S.b, S.D);
          if (!S.b.override && d.cost > bu.btLeft) { snd.error(); toast(`${n} costs ${d.cost} EXP; you have ${bu.btLeft}.`, 'error'); return; }
          S.b.bt.push(n); snd.select(); touch();
        },
        btsub(el) { const n = el.dataset.n; const i = S.b.bt.lastIndexOf(n); if (i >= 0) S.b.bt.splice(i, 1); const c = S.b.bt.filter((x) => x === n).length; if (S.b.btPicks[n]) S.b.btPicks[n] = S.b.btPicks[n].slice(0, c); snd.tick(); touch(); },
        clsopen(el) { openClass(el.dataset.n); },
        clsavail() { S.flt.avail = !S.flt.avail; S.lim.cls = 36; ctx.update(); },
        more(el) { const k = el.dataset.k; S.lim[k] += k === 'cls' ? 36 : 48; snd.tick(); ctx.update(); },
        il(el) {
          const id = el.dataset.id; const d = +el.dataset.d; const bu = R.budgets(S.b, S.D);
          if (d > 0 && bu.ipLeft < 1 && !S.b.override) return;
          S.b.interlude[id] = Math.max(0, Math.min(3, S.b.interlude[id] + d)); snd.tick(); touch();
        },
        src(el) { S.srcIdx = Math.max(0, S.srcIdx + +el.dataset.d); snd.tick(); ctx.update(); },
        sk(el) { const bu = R.budgets(S.b, S.D); const key = bu.sources[Math.min(S.srcIdx, bu.sources.length - 1)].key; S.b.skills[key] = S.b.skills[key] || {}; adj(S.b.skills[key], el.dataset.k, +el.dataset.d); if (!Object.keys(S.b.skills[key]).length) delete S.b.skills[key]; snd.tick(); touch(); },
        xp(el) { const bu = R.budgets(S.b, S.D); const key = bu.sources[Math.min(S.srcIdx, bu.sources.length - 1)].key; S.b.xp[key] = S.b.xp[key] || {}; adj(S.b.xp[key], el.dataset.k, +el.dataset.d); if (!Object.keys(S.b.xp[key]).length) delete S.b.xp[key]; snd.tick(); touch(); },
        cat(el) { S.cat = el.dataset.c; S.lim.eq = 48; ctx.update(); },
        itemopen(el) { openItem(el.dataset.n); },
        cartdel(el) { S.b.eq = S.b.eq.filter((x) => x.name !== el.dataset.n); snd.tick(); touch(); },
        gender(el) { S.b.gender = S.b.gender === el.dataset.v ? '' : el.dataset.v; touch(); },
        goto(el) { const i = R.STEPS.findIndex((s) => s.id === el.dataset.step); if (i >= 0) goStep(i); },
        finish, download,
        async startover() { if (!S.busy && await confirmDialog({ title: 'Start over?', text: 'Discard the working copy and start at Choose your game. Your last saved draft stays intact.', yes: 'Start over', no: 'Keep working', danger: true })) reset(); },
        guide() { S.guideOpen = !S.guideOpen; LS.set('bld.guide', S.guideOpen ? '1' : '0'); ctx.update(); },
      },
      change: {
        flt(el) { S.flt[el.dataset.key] = el.value; S.lim.cls = 36; ctx.update(); },
        portrait(el) {
          const f = el.files && el.files[0]; if (!f) return;
          if (f.size > 2 * 1024 * 1024) { toast('Keep the portrait under 2 MB.', 'error'); return; }
          const r = new FileReader(); r.onload = () => { if (typeof r.result === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(r.result)) { S.portrait = r.result; ctx.update(); } }; r.readAsDataURL(f);
        },
      },
      input: {
        btq(el) { S.q.bt = el.value; ctx.update(); }, clsq(el) { S.q.cls = el.value; S.lim.cls = 36; ctx.update(); }, eqq(el) { S.q.eq = el.value; S.lim.eq = 48; ctx.update(); },
        name(el) { S.b.name = el.value; recheck(); changed(); ctx.update(); },
        btpick(el) { const n = el.dataset.n; const i = +el.dataset.i; S.b.btPicks[n] = S.b.btPicks[n] || []; S.b.btPicks[n][i] = el.value.trim().slice(0, 60); changed(); ctx.update(); },
      },
    },
  };
}
