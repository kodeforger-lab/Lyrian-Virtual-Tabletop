// app-mock.js: the stand-in server behind the App Preview artifact.
//
// The artifact runs the app's own front end (public/js) unchanged. This file answers its /api requests from a tape recorded off the REAL server
// (prototype/app/record.py) and handles the writes a person is likely to try, using the SAME shared rule modules the server uses:
//   public/js/rules/build.js    the builder rules, stats, budgets and the sheet a build turns into
//   public/js/rules/levelup.js  level-up checks, costs, the ledger and applying a level-up
//   server/characters.js        the default sheet
// Anything else answers "preview only" instead of pretending. State lives in this page and is gone on Reset or reload.
import { cleanBuild, validate, stats, derive, budgets, proficiencies, firstBadStep, toSheet } from '../../public/js/rules/build.js';
import * as LU from '../../public/js/rules/levelup.js';
import { defaultSheet } from '../../server/characters.js';
import { refreshAll, refreshPlay } from '../../public/js/session.js';
import { state } from '../../public/js/state.js';
import { drawShell } from '../../public/js/shell.js';
import { show } from '../../public/js/view.js';
import { parse } from '../../public/js/router.js';

const TAPE = JSON.parse(document.getElementById('tape').textContent);
const EMBED = document.documentElement.dataset.embed === '1';                       // the staff editor shows the app inside a frame of itself
const SRC = '<!doctype html>\n' + document.documentElement.outerHTML;                // what fetch('/index.html') answers with, so that frame can start
const BUILD = window.__PROTO_BUILD || {};
const TABLE_PROTOTYPE = 'https://claude.ai/artifact/557M2aKfX96gdpq9KCQNzN';
const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
const nowIso = () => new Date().toISOString();
const newId = (p) => `${p}_${[...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
const U = TAPE.ids.users;
const PERSONAS = [['player', 'Player (Ilya)'], ['gm', 'GM and admin (Mara)'], ['mod', 'Moderator (Dev)'], ['guest', 'Visitor, not signed in']];
const UID = { guest: null, player: U.ilya.id, gm: U.mara.id, mod: U.dev.id };
let cur = 'player';
{ const a = new URLSearchParams(location.search).get('as'); if (PERSONAS.some((p) => p[0] === a)) cur = a; }
if (EMBED) { try { cur = window.parent.__PROTO_PERSONA || cur; } catch { /* keep the default */ } }
Object.defineProperty(window, '__PROTO_PERSONA', { get: () => cur });

class PErr extends Error { constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; } }
const NOPE = (m = 'No such thing.') => new PErr(404, 'not_found', m);
const CONFLICT = (m, c = 'conflict') => new PErr(409, c, m);
const FORBID = (m = 'You cannot do that.') => new PErr(403, 'forbidden', m);
const BAD = (m, d) => new PErr(400, 'validation_failed', m, d);
const PREVIEW = () => new PErr(409, 'preview_only', 'This is a preview: that change is only saved in the app.');

// ---------------------------------------------------------------- the world
let W, SH, MEM, CH, CHORDER, REQS, AW, NOTES, INV;
function reset() {
  W = {}; for (const p of Object.keys(TAPE.personas)) W[p] = clone(TAPE.personas[p]);
  SH = clone(TAPE.shared);
  MEM = {}; CH = {}; CHORDER = {}; REQS = {}; AW = {}; NOTES = {}; INV = {};
  for (const p in W) {
    for (const k in W[p]) {
      const e = W[p][k]; if (e.s !== 200) continue;
      let m;
      if ((m = /^\/api\/games\/([^/]+)\/members$/.exec(k)) && !MEM[m[1]]) MEM[m[1]] = clone(e.b.members);
      if ((m = /^\/api\/games\/([^/]+)\/leveling$/.exec(k))) REQS[m[1]] = (e.b.requests || []).map((q) => { const x = clone((TAPE.ids.reqs || {})[q.id] || {}); return { ...clone(q), kind: x.kind || 'build', userId: x.userId, payload: { build: x.build }, status: 'pending' }; });
      if ((m = /^\/api\/games\/([^/]+)\/awards$/.exec(k)) && UID[p] && gameOf(m[1]) && gameOf(m[1]).gm.id === UID[p]) AW[m[1]] = clone(e.b.awards);
    }
    const lst = W[p]['/api/characters'];
    if (lst && lst.b.characters) { CHORDER[UID[p]] = lst.b.characters.map((c) => c.id); for (const c of lst.b.characters) CH[c.id] = clone(c); }
    if (W[p]['/api/notifications']) NOTES[UID[p]] = clone(W[p]['/api/notifications'].b.notifications);
    if (W[p]['/api/invitations']) INV[UID[p]] = clone(W[p]['/api/invitations'].b.invitations);
  }
  for (const p in W) for (const k in W[p]) { const m = /^\/api\/characters\/([^/]+)$/.exec(k); if (m && !CH[m[1]] && W[p][k].s === 200) CH[m[1]] = clone(W[p][k].b.character); }
}
function gameOf(gid) { for (const p of ['gm', 'player', 'mod', 'guest']) { const e = W[p] && W[p]['/api/games/' + gid]; if (e && e.b.game) return e.b.game; } return null; }
const lookup = (key, who = cur) => (W[who] && W[who][key]) || SH[key] || null;
const anyLookup = (key) => lookup(key) || Object.keys(W).map((p) => W[p][key]).find(Boolean) || null;
const D = () => anyLookup('/api/reference/builder').b.data;
const uidNow = () => UID[cur];
const meUser = () => { const s = lookup('/api/site'); return s && s.b.me; };

/** Every copy of a game the recorded people can see (detail and list entries). */
function eachGame(gid, fn) {
  for (const p in W) for (const k in W[p]) {
    const e = W[p][k]; if (e.s !== 200 || !e.b) continue;
    if (k === '/api/games/' + gid && e.b.game) fn(e.b.game, p);
    else if (k.startsWith('/api/games?') && e.b.games) for (const g of e.b.games) if (g.id === gid) fn(g, p);
  }
}
const pub = (u) => ({ id: u.id, displayName: u.displayName });
function notify(uid, text, extra = {}) {
  if (!uid) return;
  (NOTES[uid] = NOTES[uid] || []).unshift({ id: newId('ntf'), kind: extra.kind || 'game', text, gameId: extra.gameId || null, href: extra.href || null, ref: null, read: false, at: nowIso() });
}
const unreadOf = (uid) => (NOTES[uid] || []).filter((n) => !n.read).length;

// ---------------------------------------------------------------- characters
const dataOf = (c) => { const { id, ownerId, name, vault, saves, createdAt, updatedAt, ...d } = c; return d; };
function putData(id, d, name) {
  const c = CH[id];
  CH[id] = { id: c.id, ownerId: c.ownerId, name: name || c.name, vault: c.vault || null, saves: c.saves, createdAt: c.createdAt, ...clone(d), updatedAt: nowIso() };
}
const seatsOfChar = (cid) => Object.keys(MEM).filter((g) => MEM[g].some((m) => m.character && m.character.id === cid));
function ownedChar(id) { const c = CH[id]; if (!c || c.ownerId !== uidNow()) throw NOPE('No such character.'); return c; }
function readableChar(id) {
  const c = CH[id]; if (!c) throw NOPE('No such character.');
  if (c.ownerId === uidNow()) return c;
  if (seatsOfChar(id).some((g) => gameOf(g) && gameOf(g).gm.id === uidNow())) return c;
  throw NOPE('No such character.');
}
function savesFor(cid) {
  const s = [{ name: 'Master sheet', where: 'Not in a campaign yet' }];
  for (const g of seatsOfChar(cid)) { const m = MEM[g].find((x) => x.character && x.character.id === cid); s.push({ name: gameOf(g).name, gameId: g, where: m.saveMode === 'master' ? 'Synced to the master sheet' : m.saveMode === 'shared' ? `Shared save, GM ${gameOf(g).gm.displayName}` : 'Separate save' }); }
  return s;
}
function createCharacter(uid, sheet) {
  const id = newId('chr'); LU.ensureLedger(sheet);
  const { name, ...rest } = sheet;
  CH[id] = { id, ownerId: uid, name, ...clone(rest), vault: null, saves: [{ name: 'Master sheet', where: 'Not in a campaign yet' }], createdAt: nowIso(), updatedAt: nowIso() };
  (CHORDER[uid] = CHORDER[uid] || []).unshift(id);
  return CH[id];
}
const summarize = (b) => { const D0 = D(); const st = stats(b, D0); return { main: st.main, sub: st.sub, derived: derive(b, D0), budgets: budgets(b, D0), proficiencies: proficiencies(b, D0) }; };
const toDetails = (errs) => errs.map((e) => ({ field: e.step, message: e.msg }));

// ---------------------------------------------------------------- level-ups (a port of server/routes/leveling.js onto the same shared rules)
const caps = () => ({ perClass: D().rules.maxLevel, total: D().rules.totalLevels });
const approvalOn = (g) => (g.settings || {}).approve !== false;
const reqOut = (q) => ({ id: q.id, characterId: q.characterId, characterName: q.characterName, summary: q.summary, expCost: q.expCost, ipCost: q.ipCost, at: q.at });
const sameClasses = (a, b) => LU.canon([...a.map((c) => [c.name, c.level])].sort()) === LU.canon([...b].sort());
function stateOf(d) {
  const base = d.build ? cleanBuild(d.build, D()) : null; const fresh = !!base && sameClasses(base.classes, d.classes || []);
  return { base: fresh ? base : null, why: !d.build ? 'no_build' : fresh ? '' : 'sheet_edited' };
}
function seat(gid) {
  const g = gameOf(gid); if (!g) throw NOPE('That game does not exist.');
  const m = (MEM[gid] || []).find((x) => x.user.id === uidNow());
  if (!m) throw FORBID('You are not at this table.');
  if (m.role !== 'player') throw FORBID('Only players level a character.');
  if (!m.character) throw CONFLICT('Choose a character for this table first.', 'no_character');
  if (m.savePending) throw CONFLICT('Waiting for the GM to approve the character save.', 'save_pending');
  const c = CH[m.character.id]; if (!c || c.ownerId !== uidNow()) throw CONFLICT('That character is no longer yours to level.', 'no_character');
  return { g, m, c };
}
function levelUpView(gid) {
  const { g, c } = seat(gid); const d = dataOf(c); const { base, why } = stateOf(d);
  if (!d.lv) { LU.ensureLedger(d); putData(c.id, d); }
  const pending = (REQS[gid] || []).find((q) => q.characterId === c.id && q.status === 'pending'); const a = LU.audit(d, D());
  return {
    mode: base ? 'build' : 'sheet', why, caps: caps(), session: g.session, game: { id: g.id, name: g.name, approve: approvalOn(g) },
    character: { id: c.id, name: c.name, line: d.line || '', classes: d.classes || [] }, wallet: { exp: d.exp || 0, ip: d.ip || 0 }, granted: { exp: d.expG || 0, ip: d.ipG || 0 },
    base, sheet: { classes: d.classes || [], skills: d.skills || {}, main: d.main || {} }, pending: pending ? reqOut(pending) : null,
    ahead: a.over ? { exp: a.exp, ip: a.ip, caps: a.caps } : null,
  };
}
function checkAndApply(c, kind, payload) {
  const d = dataOf(c); const { base } = stateOf(d); const pts = { exp: d.exp || 0, ip: d.ip || 0 }; const D0 = D();
  if (kind === 'build') {
    if (!base) throw CONFLICT('This character has no saved build to level from. Use the sheet level-up.', 'stale');
    const next = cleanBuild(payload.build, D0); const { errs, plan } = LU.checkLevelUp(base, next, D0, pts);
    if (errs.length) throw new PErr(400, 'validation_failed', 'This level-up breaks a rule: ' + errs[0].msg, toDetails(errs));
    return { data: LU.applyBuild(D0, d, base, next, plan), plan, lines: LU.planLines(plan) };
  }
  const { errs, plan } = LU.checkSheetLevelUp(d, payload, D0, pts);
  if (errs.length) throw new PErr(400, 'validation_failed', 'This level-up breaks a rule: ' + errs[0].msg, toDetails(errs));
  return { data: LU.applySheet(D0, d, payload, plan), plan, lines: plan.gains.map((x) => x.name + ' Lv ' + x.from + ' to Lv ' + x.to) };
}
function levelingView(gid) {
  const g = gameOf(gid); if (!g || g.gm.id !== uidNow()) throw FORBID('Only the GM can see this.');
  const pend = (REQS[gid] || []).filter((q) => q.status === 'pending');
  const players = (MEM[gid] || []).filter((m) => m.role === 'player' && m.character && CH[m.character.id]).map((m) => {
    const c = CH[m.character.id]; const d = dataOf(c); const a = LU.audit(d, D()); const q = pend.find((x) => x.characterId === c.id);
    return { user: m.user, character: { id: c.id, name: c.name, line: d.line || '', classes: d.classes || [] }, saved: { exp: d.exp || 0, ip: d.ip || 0 }, granted: { exp: d.expG || 0, ip: d.ipG || 0 }, tracked: a.tracked, ahead: a.over ? { exp: a.exp, ip: a.ip, caps: a.caps, unpaid: a.unpaid } : null, pending: q ? reqOut(q) : null };
  });
  return { approve: approvalOn(g), caps: caps(), players, requests: pend.map(reqOut) };
}

// ---------------------------------------------------------------- tables
function recount(gid) { const n = (MEM[gid] || []).filter((m) => m.role === 'player' && m.ready).length; const pl = (MEM[gid] || []).filter((m) => m.role === 'player').length; eachGame(gid, (g) => { g.readyCount = n; g.players = pl; }); }
function ensureMembers(gid) { if (!MEM[gid]) { const g = gameOf(gid); MEM[gid] = [{ user: g.gm, role: 'gm', ready: false, character: null, saveMode: 'new', savePending: false }]; } return MEM[gid]; }
function joinGame(gid, invited) {
  const g = gameOf(gid); if (!g) throw NOPE('That game does not exist.');
  const list = ensureMembers(gid); const u = meUser();
  if (list.some((m) => m.user.id === u.id)) throw CONFLICT('You are already at this table.', 'already_member');
  if (!g.open && !invited) throw CONFLICT('This table is not accepting players.', 'game_closed');
  if (list.filter((m) => m.role === 'player').length >= g.max) throw CONFLICT('This table is full.', 'game_full');
  list.push({ user: pub(u), role: 'player', ready: false, character: null, saveMode: 'new', savePending: false });
  eachGame(gid, (x, p) => { if (UID[p] === u.id) { x.me = { role: 'player', ready: false }; x.canJoin = false; x.last = true; } });
  recount(gid); notify(g.gm.id, `${u.displayName} joined "${g.name}".`, { gameId: gid });
  return { game: clone(lookup('/api/games/' + gid) ? lookup('/api/games/' + gid).b.game : g) };
}
const emptyLike = (b) => Object.fromEntries(Object.entries(b || {}).map(([k, v]) => [k, Array.isArray(v) ? [] : v]));

// ---------------------------------------------------------------- writes
const WRITES = [
  ['POST', /^\/api\/builder\/check$/, (c) => { const D0 = D(); const b = cleanBuild(c.body.build, D0); const errs = validate(b, D0, { final: c.query.final === '1' }); return { ok: errs.length === 0, errors: errs, firstBadStep: firstBadStep(errs), summary: summarize(b) }; }],
  ['PUT', /^\/api\/builder\/draft$/, (c) => { need(); const b = cleanBuild(c.body.build, D()); setEntry('/api/builder/draft', { draft: b, updatedAt: nowIso() }); return { ok: true, updatedAt: nowIso() }; }],
  ['DELETE', /^\/api\/builder\/draft$/, () => { need(); setEntry('/api/builder/draft', { draft: null, updatedAt: null }); return { ok: true }; }],
  ['POST', /^\/api\/characters\/build$/, (c) => {
    need(); const D0 = D(); const b = cleanBuild(c.body.build, D0); const errs = validate(b, D0, { final: true });
    if (errs.length) throw new PErr(400, 'validation_failed', 'This build breaks a character builder rule: ' + errs[0].msg, toDetails(errs));
    if ((CHORDER[uidNow()] || []).length >= 20) throw CONFLICT('You can keep up to 20 characters.', 'limit_reached');
    const ch = createCharacter(uidNow(), defaultSheet({ ...toSheet(b, D0), build: b }));
    setEntry('/api/builder/draft', { draft: null, updatedAt: null });
    return { character: clone(ch), summary: summarize(b) };
  }],
  ['PATCH', /^\/api\/characters\/([^/]+)$/, (c, m) => {
    const ch = ownedChar(m[1]); const { name, ...rest } = c.body; const d = { ...dataOf(ch), ...clone(rest) };
    putData(ch.id, d, name || ch.name); return { character: clone(CH[ch.id]) };
  }],
  ['DELETE', /^\/api\/characters\/([^/]+)$/, (c, m) => {
    const ch = ownedChar(m[1]);
    if (seatsOfChar(ch.id).some((g) => gameOf(g).session !== 'off')) throw CONFLICT('That character is in a running session.', 'locked_in_session');
    for (const g of seatsOfChar(ch.id)) (MEM[g].find((x) => x.character && x.character.id === ch.id)).character = null;
    delete CH[ch.id]; CHORDER[uidNow()] = (CHORDER[uidNow()] || []).filter((x) => x !== ch.id); return { ok: true };
  }],
  ['POST', /^\/api\/notifications\/read-all$/, () => { need(); (NOTES[uidNow()] || []).forEach((n) => { n.read = true; }); return { ok: true }; }],
  ['POST', /^\/api\/notifications\/([^/]+)\/read$/, (c, m) => { need(); const n = (NOTES[uidNow()] || []).find((x) => x.id === m[1]); if (!n) throw NOPE('No such notification.'); n.read = true; return { ok: true }; }],
  ['PUT', /^\/api\/me\/prefs$/, (c) => {
    need(); const me = meUser(); const cur0 = me.prefs; const next = { ...cur0, ...c.body, notify: { ...cur0.notify, ...(c.body.notify || {}) }, popout: { ...(cur0.popout || {}), ...(c.body.popout || {}) } };
    me.prefs = next; const acc = lookup('/api/account'); if (acc) acc.b.user.prefs = next; return { prefs: next };
  }],
  ['PATCH', /^\/api\/account$/, (c) => { need(); const me = meUser(); if (c.body.displayName) me.displayName = c.body.displayName; if (c.body.email !== undefined) me.email = c.body.email; const acc = lookup('/api/account'); if (acc) acc.b.user = { ...me }; return { user: { ...me } }; }],
  // ---- game lobby
  ['POST', /^\/api\/games$/, (c) => {
    need(); const u = meUser(); const id = newId('gam'); const t = gameOf(TAPE.ids.g1);
    const g = { ...clone(t), id, name: c.body.name, gm: pub(u), vis: 'private', description: '', players: 1, max: 5, open: false, spectate: 'off', session: 'off', me: { role: 'gm', ready: false }, readyCount: 0, last: true, canJoin: false, createdAt: nowIso(), settings: { weight: true, approve: true, homebrew: false }, plan: '', inviteCode: 'NEW' + id.slice(-5).toUpperCase() };
    for (const p in W) { W[p]['/api/games/' + id] = { s: 200, b: { game: { ...clone(g), me: UID[p] === u.id ? g.me : null, plan: undefined, inviteCode: undefined } } }; }
    W[cur]['/api/games/' + id].b.game = clone(g);
    for (const p in W) for (const k in W[p]) if (k.startsWith('/api/games?') && W[p][k].b.games && (UID[p] === u.id || !/mine=1/.test(k))) W[p][k].b.games.unshift(UID[p] === u.id ? clone(g) : { ...clone(g), me: null, plan: undefined, inviteCode: undefined });
    ensureMembers(id); REQS[id] = []; AW[id] = []; return { game: clone(g) };
  }],
  ['PATCH', /^\/api\/games\/([^/]+)$/, (c, m) => {
    const g = gameOf(m[1]); if (!g || g.gm.id !== uidNow()) throw FORBID('Only the GM can change this table.');
    eachGame(m[1], (x) => { for (const [k, v] of Object.entries(c.body)) x[k] = k === 'settings' ? { ...x.settings, ...v } : clone(v); });
    return { game: clone(gameOf(m[1])) };
  }],
  ['POST', /^\/api\/games\/([^/]+)\/join$/, (c, m) => { need(); return joinGame(m[1], false); }],
  ['POST', /^\/api\/games\/([^/]+)\/leave$/, (c, m) => {
    need(); const list = ensureMembers(m[1]); const i = list.findIndex((x) => x.user.id === uidNow()); if (i < 0) throw NOPE('You are not at this table.'); list.splice(i, 1);
    eachGame(m[1], (x, p) => { if (UID[p] === uidNow()) { x.me = null; x.canJoin = true; } }); recount(m[1]); return { ok: true };
  }],
  ['PUT', /^\/api\/games\/([^/]+)\/me\/ready$/, (c, m) => { need(); const x = ensureMembers(m[1]).find((y) => y.user.id === uidNow() && y.role === 'player'); if (!x) throw FORBID('Only players ready up.'); x.ready = !!c.body.ready; eachGame(m[1], (g, p) => { if (UID[p] === uidNow()) g.me = { ...g.me, ready: x.ready }; }); recount(m[1]); return { member: clone(x) }; }],
  ['PUT', /^\/api\/games\/([^/]+)\/me\/character$/, (c, m) => {
    need(); const x = ensureMembers(m[1]).find((y) => y.user.id === uidNow() && y.role === 'player'); if (!x) throw FORBID('Only players choose a character.');
    if (c.body.characterId) { const ch = ownedChar(c.body.characterId); x.character = { id: ch.id, name: ch.name, line: ch.line || '' }; } else x.character = null;
    x.saveMode = c.body.saveMode; x.savePending = false; return { member: clone(x) };
  }],
  ['POST', /^\/api\/games\/([^/]+)\/spectate$/, (c, m) => {
    need(); const g = gameOf(m[1]); if (!g) throw NOPE('That game does not exist.');
    if (g.spectate === 'open') { eachGame(m[1], (x, p) => { if (UID[p] === uidNow()) x.me = { role: 'spectator', ready: false }; }); return { status: 'approved' }; }
    if (g.spectate === 'request') { eachGame(m[1], (x, p) => { if (UID[p] === uidNow()) x.spectateStatus = 'pending'; }); return { status: 'pending' }; }
    throw FORBID('This table does not allow spectators.');
  }],
  ['POST', /^\/api\/invitations\/([^/]+)\/accept$/, (c, m) => { need(); const l = INV[uidNow()] || []; const i = l.find((x) => x.id === m[1]); if (!i) throw NOPE('No such invitation.'); INV[uidNow()] = l.filter((x) => x !== i); return joinGame(i.game.id, true); }],
  ['POST', /^\/api\/invitations\/([^/]+)\/decline$/, (c, m) => { need(); INV[uidNow()] = (INV[uidNow()] || []).filter((x) => x.id !== m[1]); return { ok: true }; }],
  ['POST', /^\/api\/games\/([^/]+)\/session$/, (c, m) => {
    const g = gameOf(m[1]); if (!g || g.gm.id !== uidNow()) throw FORBID('Only the GM can do that.');
    const to = { start: 'on', pause: 'paused', resume: 'on', stop: 'off' }[c.body.action]; eachGame(m[1], (x) => { x.session = to; }); return { game: clone(gameOf(m[1])) };
  }],
  ['POST', /^\/api\/games\/([^/]+)\/board$/, (c, m) => {
    need(); const u = meUser(); const g = gameOf(m[1]); const post = { id: newId('bp'), by: pub(u), gm: !!(g && g.gm.id === u.id), text: c.body.text, act: c.body.act || '', pinned: false, at: nowIso() };
    for (const p in W) { const e = W[p]['/api/games/' + m[1] + '/board']; if (e && e.b.posts) e.b.posts.unshift(clone(post)); } return { post };
  }],
  // ---- grants and level-ups
  ['POST', /^\/api\/games\/([^/]+)\/awards$/, (c, m) => {
    const g = gameOf(m[1]); if (!g || g.gm.id !== uidNow()) throw FORBID('Only the GM can do that.');
    const exp = c.body.exp || 0; const ip = c.body.ip || 0; const note = c.body.note || '';
    if (!exp && !ip) throw BAD('Award some experience or improvement points.', [{ field: 'exp', message: 'exp or ip must be above 0' }]);
    const seats = (MEM[m[1]] || []).filter((x) => x.role === 'player' && x.character && (!c.body.characterId || x.character.id === c.body.characterId));
    if (!seats.length) throw c.body.characterId ? NOPE('That character is not at this table.') : CONFLICT('No player has chosen a character yet.', 'no_character');
    const u = meUser(); let last = null;
    for (const s of seats) {
      const ch = CH[s.character.id]; const d = dataOf(ch); LU.ensureLedger(d); d.lv.exp += exp; d.lv.ip += ip;
      d.exp = (d.exp || 0) + exp; d.expG = (d.expG || 0) + exp; d.ip = (d.ip || 0) + ip; d.ipG = (d.ipG || 0) + ip;
      d.awards = [...(d.awards || []), { exp, ip, note, by: u.displayName, at: 'Session' }].slice(-200); putData(ch.id, d); last = d;
      (AW[m[1]] = AW[m[1]] || []).unshift({ exp, ip, note, at: nowIso(), character: { id: ch.id, name: ch.name } });
      notify(s.user.id, `${ch.name} received ${[exp ? `${exp} EXP` : '', ip ? `${ip} IP` : ''].filter(Boolean).join(' and ')} at "${g.name}".`, { gameId: m[1], href: '#/characters' });
    }
    return { ok: true, awarded: seats.length, ...(c.body.characterId ? { exp: last.exp, ip: last.ip } : {}) };
  }],
  ['POST', /^\/api\/games\/([^/]+)\/me\/level-up$/, (c, m) => {
    need(); const { g, c: ch } = seat(m[1]);
    if (g.session !== 'off') throw CONFLICT('A session is running. Level up in the lobby before it starts.', 'locked_in_session');
    const { base } = stateOf(dataOf(ch)); const b = c.body; const kind = base ? 'build' : 'sheet';
    if (kind === 'build' && (b.levels || b.skills || !b.build)) throw BAD('Send the build for this level-up.', [{ field: 'build', message: 'required, with no levels or skills' }]);
    if (kind === 'sheet' && (b.build || !b.levels)) throw BAD('Send the levels for this level-up.', [{ field: 'levels', message: 'required, with no build' }]);
    const payload = kind === 'build' ? { build: b.build } : { levels: b.levels, skills: b.skills || {} };
    if ((REQS[m[1]] || []).some((q) => q.characterId === ch.id && q.status === 'pending')) throw CONFLICT('A level-up for this character is already waiting for your GM.', 'conflict');
    const res = checkAndApply(ch, kind, payload); const u = meUser();
    if (approvalOn(g)) {
      const q = { id: newId('lvq'), characterId: ch.id, characterName: ch.name, userId: u.id, kind, payload: kind === 'build' ? { build: cleanBuild(b.build, D()) } : payload, summary: res.lines, expCost: res.plan.expCost, ipCost: res.plan.ipCost, at: nowIso(), status: 'pending' };
      (REQS[m[1]] = REQS[m[1]] || []).push(q); notify(g.gm.id, `${u.displayName} asks to level ${ch.name}: ${res.lines.join(', ')}.`, { gameId: m[1] });
      return { request: reqOut(q), approved: false };
    }
    putData(ch.id, res.data); return { approved: true, applied: res.lines, character: { id: ch.id, name: ch.name } };
  }],
  ['DELETE', /^\/api\/games\/([^/]+)\/me\/level-up$/, (c, m) => { need(); const { c: ch } = seat(m[1]); const q = (REQS[m[1]] || []).find((x) => x.characterId === ch.id && x.status === 'pending'); if (!q) throw NOPE('You have no level-up waiting.'); q.status = 'withdrawn'; return { ok: true }; }],
  ['POST', /^\/api\/games\/([^/]+)\/level-requests\/([^/]+)\/decision$/, (c, m) => {
    const g = gameOf(m[1]); if (!g || g.gm.id !== uidNow()) throw FORBID('Only the GM can do that.');
    const q = (REQS[m[1]] || []).find((x) => x.id === m[2] && x.status === 'pending'); if (!q) throw NOPE('No such request.');
    if (c.body.decision === 'approve') {
      const ch = CH[q.characterId]; if (!ch) throw CONFLICT('That character no longer exists.');
      if (g.session !== 'off') throw CONFLICT('A session is running. Approve between sessions.', 'locked_in_session');
      putData(ch.id, checkAndApply(ch, q.kind, q.payload).data);
    }
    q.status = c.body.decision === 'approve' ? 'approved' : 'declined';
    notify(q.userId, `Your GM ${q.status} the level-up for ${q.characterName}.`, { gameId: m[1], href: `#/sheet/${q.characterId}` }); return { ok: true, status: q.status };
  }],
  ['POST', /^\/api\/games\/([^/]+)\/leveling\/([^/]+)\/accept$/, (c, m) => {
    const g = gameOf(m[1]); if (!g || g.gm.id !== uidNow()) throw FORBID('Only the GM can do that.');
    const mem = (MEM[m[1]] || []).find((x) => x.role === 'player' && x.character && x.character.id === m[2]); const ch = mem && CH[m[2]]; if (!ch) throw NOPE('That character is not at this table.');
    const d = dataOf(ch); const a = LU.audit(d, D()); if (!a.over) throw CONFLICT('That sheet is not ahead of what you granted.', 'nothing_to_accept');
    d.expG = (d.expG || 0) + a.exp; d.ipG = (d.ipG || 0) + a.ip;
    d.awards = [...(d.awards || []), { exp: a.exp, ip: a.ip, note: 'GM accepted changes made on the sheet', by: meUser().displayName, at: 'Session' }].slice(-200);
    d.lv = { ...LU.ledgerFrom(d), ...(d.lv && d.lv.capsOk ? { capsOk: true } : {}), ...(a.caps.length ? { capsOk: true } : {}) }; putData(ch.id, d);
    notify(mem.user.id, `Your GM accepted the changes you made to ${ch.name} at "${g.name}".`, { gameId: m[1], href: `#/sheet/${ch.id}` }); return { ok: true, accepted: { exp: a.exp, ip: a.ip, caps: a.caps } };
  }],
  // ---- small submissions the pages acknowledge
  ['POST', /^\/api\/(support|reports|lfg|friends\/requests|blocks\/[^/]+|me\/onboarding\/[^/]+|compendium\/used\/[^/]+)$/, () => ({ ok: true })],
];
function need() { if (!uidNow()) throw new PErr(401, 'unauthorized', 'Sign in first.'); }
function setEntry(key, body) { for (const p in W) if (UID[p] === uidNow()) W[p][key] = { s: 200, b: body }; }

// ---------------------------------------------------------------- reads that are computed, not replayed
const READS = [
  [/^\/api\/characters$/, () => { need(); return { characters: (CHORDER[uidNow()] || []).filter((id) => CH[id]).map((id) => ({ ...clone(CH[id]), saves: savesFor(id) })) }; }],
  [/^\/api\/characters\/([^/]+)$/, (c, m) => { need(); const ch = readableChar(m[1]); return { character: { ...clone(ch), saves: savesFor(ch.id) } }; }],
  [/^\/api\/games\/([^/]+)\/members$/, (c, m) => (MEM[m[1]] ? { members: clone(MEM[m[1]]) } : null)],
  [/^\/api\/games\/([^/]+)\/me\/level-up$/, (c, m) => { need(); return levelUpView(m[1]); }],
  [/^\/api\/games\/([^/]+)\/leveling$/, (c, m) => { need(); return levelingView(m[1]); }],
  [/^\/api\/games\/([^/]+)\/level-requests$/, (c, m) => { const g = gameOf(m[1]); if (!g || g.gm.id !== uidNow()) throw FORBID('Only the GM can see this.'); return { requests: (REQS[m[1]] || []).filter((q) => q.status === 'pending').map(reqOut) }; }],
  [/^\/api\/games\/([^/]+)\/awards$/, (c, m) => {
    const g = gameOf(m[1]); if (!g || !AW[m[1]]) return null;
    if (g.gm.id === uidNow()) return { awards: clone(AW[m[1]]) };
    const mem = (MEM[m[1]] || []).find((x) => x.user.id === uidNow()); const cid = mem && mem.character && mem.character.id;
    return { awards: (AW[m[1]] || []).filter((a) => a.character && a.character.id === cid).map(({ character, ...a }) => a) };
  }],
  [/^\/api\/invitations$/, () => (uidNow() ? { invitations: clone(INV[uidNow()] || []) } : null)],
  [/^\/api\/notifications$/, () => { need(); const l = NOTES[uidNow()] || []; return { notifications: clone(l), unread: l.filter((n) => !n.read).length }; }],
  [/^\/api\/site$/, () => { const e = lookup('/api/site'); const b = clone(e.b); if (b.me) b.unread = unreadOf(uidNow()); return b; }],
  [/^\/api\/games$/, (c) => {
    const base = lookup('/api/games?limit=60'); if (!base || lookup('/api/games' + (c.search || ''))) return null;
    const q = (c.query.q || '').toLowerCase(); let l = clone(base.b.games);
    if (c.query.mine) l = l.filter((g) => g.me); if (c.query.vis && c.query.vis !== 'all') l = l.filter((g) => g.vis === c.query.vis); if (c.query.open) l = l.filter((g) => g.open);
    if (q) l = l.filter((g) => (g.name + ' ' + (g.description || '') + ' ' + g.gm.displayName).toLowerCase().includes(q));
    return { games: l.slice(0, +c.query.limit || 60) };
  }],
  [/^\/api\/search$/, (c) => {
    if (lookup('/api/search?q=' + c.query.q)) return null; const q = (c.query.q || '').toLowerCase(); const groups = [];
    const comp = (lookup('/api/compendium') || { b: { entries: [] } }).b.entries.filter((e) => e.name.toLowerCase().includes(q)).slice(0, 6).map((e) => ({ title: e.name, href: '#/compendium', note: 'Compendium' }));
    const games = ((lookup('/api/games?limit=60') || { b: { games: [] } }).b.games).filter((g) => g.name.toLowerCase().includes(q)).slice(0, 6).map((g) => ({ title: g.name, href: '#/room/' + g.id, note: 'GM ' + g.gm.displayName }));
    if (comp.length) groups.push({ group: 'Compendium', results: comp }); if (games.length) groups.push({ group: 'Game', results: games }); return { q: c.query.q, groups };
  }],
];

// ---------------------------------------------------------------- fetch
const realFetch = window.fetch ? window.fetch.bind(window) : null;
const MISSES = window.__PROTO_MISSES = [];
function reply(status, body) { return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }); }
const errBody = (e) => ({ error: { code: e.code || 'error', message: e.message, ...(e.details ? { details: e.details } : {}) } });
function serve(method, url, init) {
  const u = new URL(url, 'http://preview.invalid'); const path = u.pathname; const search = u.search;
  let body = {}; if (init && typeof init.body === 'string') { try { body = JSON.parse(init.body); } catch { body = {}; } }
  const ctx = { body, query: Object.fromEntries(u.searchParams), search };
  try {
    if (method === 'GET') {
      for (const [re, fn] of READS) { const m = re.exec(path); if (m) { const r = fn(ctx, m); if (r) return reply(200, r); } }
      const e = lookup(path + search) || (search ? null : null);
      if (e) return reply(e.s, e.b);
      const m2 = /^\/api\/games\/([^/]+)\/([^/]+)$/.exec(path);                      // a table made in the preview has no recorded pages yet: same shape, no rows
      if (m2 && gameOf(m2[1])) { const like = Object.values(TAPE.ids.g1 ? W : {}).map((w) => w['/api/games/' + TAPE.ids.g1 + '/' + m2[2]]).find(Boolean); if (like) return reply(200, emptyLike(like.b)); }
      MISSES.push(method + ' ' + path + search);
      return reply(404, { error: { code: 'not_recorded', message: 'The preview did not record this page. It works in the app.' } });
    }
    for (const [mth, re, fn] of WRITES) { if (mth !== method) continue; const m = re.exec(path); if (m) return reply(200, fn(ctx, m)); }
    MISSES.push(method + ' ' + path);
    throw PREVIEW();
  } catch (e) {
    if (e instanceof PErr) return reply(e.status, errBody(e));
    console.warn('preview server', e); return reply(500, { error: { code: 'internal', message: 'The preview hit a problem with that request.' } });
  }
}
window.fetch = (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  if (url === '/index.html') return Promise.resolve(new Response(SRC, { status: 200, headers: { 'content-type': 'text/html' } }));
  if (!/^\/api\//.test(url) && !/^https?:\/\/[^/]*\/api\//.test(url)) return realFetch ? realFetch(input, init) : Promise.reject(new TypeError('offline'));
  const method = (init.method || (typeof input !== 'string' && input.method) || 'GET').toUpperCase();
  return new Promise((res) => setTimeout(() => res(serve(method, url.replace(/^https?:\/\/[^/]+/, ''), init)), 12));
};
window.EventSource = class { constructor() { this.readyState = 1; } addEventListener() {} removeEventListener() {} close() {} };

// ---------------------------------------------------------------- the bar above the app, and links that leave it
const el = (t, a = {}, ...kids) => { const n = document.createElement(t); for (const [k, v] of Object.entries(a)) { if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v); } for (const k of kids) n.append(k); return n; };
async function repaint() { await refreshAll(); state.set({ play: null }); refreshPlay(); drawShell(); show(parse()); }
function popover(node) { const old = document.querySelector('.protobar .pb-pop'); if (old) old.remove(); if (node) document.querySelector('.protobar').append(node); }
function aboutPop() {
  const site = (TAPE.shared['/api/site'] || TAPE.personas.player['/api/site']).b;
  const p = el('div', { class: 'pb-pop' },
    el('p', {}, 'This is the app’s own front end (sidebar, pages, wording and rules) running on answers recorded from the real server, so what you see matches the app.'),
    el('p', {}, `App v${site.appVersion}, build ${String(site.build || '').replace('T', ' ').slice(0, 16)} UTC. Data recorded ${TAPE.recorded}. Preview built ${BUILD.built}.`),
    el('p', {}, 'Saves work here with the app’s real builder and level-up rules and are kept only until you press Reset or reload. A few changes (staff publishing, uploads, real-time updates) say “preview only”. Pop-out windows and the live table are not part of this page.'),
    el('p', {}, el('a', { href: TABLE_PROTOTYPE, target: '_blank', rel: 'noopener' }, 'Open the table prototype')));
  return p;
}
function tableNote() {
  popover(el('div', { class: 'pb-pop' }, el('p', {}, 'The game table opens as its own page in the app.'), el('p', {}, 'Here it is as a separate prototype, built from the app’s real table code: ', el('a', { href: TABLE_PROTOTYPE, target: '_blank', rel: 'noopener' }, 'open the table prototype')), el('button', { class: 'pb-b', onclick: () => popover(null) }, 'Close')));
}
window.__protoTable = tableNote;
function bar() {
  const sel = el('select', { id: 'pb-view', 'aria-label': 'View as' }, ...PERSONAS.map(([k, l]) => el('option', { value: k }, l)));
  sel.value = cur;
  sel.addEventListener('change', async () => { cur = sel.value; popover(null); await repaint(); });
  const b = el('div', { class: 'protobar', role: 'region', 'aria-label': 'Prototype controls' },
    el('span', { class: 'pb-tag' }, 'Preview'), el('label', { class: 'pb-l' }, 'View as ', sel),
    el('button', { class: 'pb-b', id: 'pb-reset', onclick: async () => { reset(); popover(null); await repaint(); } }, 'Reset'),
    el('button', { class: 'pb-b', id: 'pb-about', onclick: () => { popover(document.querySelector('.protobar .pb-pop') ? null : aboutPop()); } }, 'About'),
    el('span', { class: 'pb-v', 'data-testid': 'proto-version' }, `app v${(TAPE.shared['/api/site'] || TAPE.personas.player['/api/site']).b.appVersion} · preview built ${BUILD.built}`));
  return b;
}
document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href]'); if (a && /^table(-window)?\.html/.test(a.getAttribute('href'))) { e.preventDefault(); tableNote(); } }, true);
reset();
if (!EMBED) document.getElementById('pxbar').append(bar());
document.documentElement.classList.add('proto');
