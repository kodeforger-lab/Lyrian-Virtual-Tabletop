// table_mock.js: an in-browser stand-in for the LyrianVTT server's table routes, so the REAL table front end (public/js/table/*) runs
// inside the prototype. Same URLs, same response shapes, same privacy rules as server/routes/table.js; state lives in this page only.
// Not a second table UI: every screen you see here is the app's own code. Only this file is prototype-specific.
import * as dice from '../server/dice.js';

const COLS = 32, ROWS = 20, FOG_LEN = COLS * ROWS;
const BUILD = globalThis.__PROTO_BUILD || { version: 'dev', built: '' };
const SAMPLE_LOOT = ['Torch', 'Rope (50 ft)', 'Healing Potion', 'Rations (3 days)', 'Lantern', 'Bedroll', 'Waterskin', 'Chalk'];
let idn = 100;
const nid = (p) => `${p}_${(idn++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const nowIso = () => new Date().toISOString();
const clone = (x) => JSON.parse(JSON.stringify(x));

// ------------------------------------------------------------------ people
const USERS = {
  gm: { id: 'usr_mara', displayName: 'Mara' }, ilya: { id: 'usr_ilya', displayName: 'Ilya' },
  bram: { id: 'usr_bram', displayName: 'Bram' }, sol: { id: 'usr_sol', displayName: 'Sol' },
};
const VIEWS = [['gm', 'GM (Mara)'], ['ilya', 'Player (Ilya)'], ['bram', 'Player (Bram)'], ['sol', 'Spectator (Sol)']];
let view = (/[?&]as=(gm|ilya|bram|sol)/.exec(location.search) || [])[1] || 'gm';
const roleOf = (v) => (v === 'gm' ? 'gm' : v === 'sol' ? 'spectator' : 'player');
const curUser = () => USERS[view];
const curRole = () => roleOf(view);

// ------------------------------------------------------------------ seed
const res = (cur, max) => ({ cur, max });
const BASIC = [
  { id: 'light', name: 'Light Attack', group: 'Basic', dice: '1d20+4', dmg: '2d4+5', mod: 'Focus 4, damage Power 5', costs: [['ap', 1]], pin: true },
  { id: 'heavy', name: 'Heavy Attack', group: 'Basic', dice: '1d20+4', dmg: '4d6+10', mod: 'Focus 4, damage Power x 2', costs: [['ap', 2]] },
  { id: 'dodge', name: 'Dodge', group: 'Basic', dice: '', mod: 'no roll', costs: [['rp', 1]] },
  { id: 'block', name: 'Block', group: 'Basic', dice: '', mod: 'no roll', costs: [['rp', 1]] },
  { id: 'save', name: 'Save', group: 'Basic', dice: '2d10+4', mod: 'Toughness 4', costs: [], pin: true },
  { id: 'init', name: 'Initiative', group: 'Basic', dice: '1d4+4', mod: 'Initiative 4', costs: [], pin: true },
];
function seed() {
  const sc1 = 'scn_marsh', sc2 = 'scn_cavern';
  const fog = Array.from({ length: FOG_LEN }, (_, i) => { const x = i % COLS, y = Math.floor(i / COLS); return x >= 22 && y <= 7 ? '1' : '0'; }).join('');
  const chars = {
    chr_misen: {
      id: 'chr_misen', ownerId: USERS.ilya.id, name: 'Misen Tenga', line: 'Fae · Hydromancer', game: 'lyrian', classes: [['Hydromancer', 2]], bt: [], skills: {}, exp: 100, expG: 0, ip: 0, ipG: 0, maxBurden: 12, clim: 3000,
      main: { Power: 3, Focus: 5, Agility: 4, Toughness: 4 }, sub: { Fitness: 3, Cunning: 4, Reason: 5, Awareness: 3, Presence: 2 },
      derived: { HP: 60, Mana: 11, RP: 8, AP: 4, Evasion: 11, Guard: 4, Save: 4, Initiative: 4, Potency: 15, Speed: 20 },
      resources: { hp: res(28, 60), mana: res(7, 11), rp: res(6, 8), ap: res(4, 4), shield: res(0, 20) },
      abilities: [...BASIC.map((a) => ({ ...a })),
        { id: 'tide', name: 'Tidal Lash', group: 'Hydromancer', dice: '1d20+5', dmg: '2d6+3', mod: 'Focus 5, damage Potency', costs: [['mana', 2]] },
        { id: 'veil', name: 'Mist Veil', group: 'Hydromancer', dice: '', mod: 'no roll', costs: [['mana', 2], ['rp', 1]], choice: true }],
      inv: [{ name: 'Seal cloak', qty: 1, burden: 2 }, { name: 'Healing Potion', qty: 2, burden: 1 }, { name: 'Rope (50 ft)', qty: 1, burden: 1 }],
    },
    chr_rook: {
      id: 'chr_rook', ownerId: USERS.bram.id, name: 'Rook', line: 'Human · Fighter', game: 'lyrian', classes: [['Fighter', 2]], bt: [], skills: {}, exp: 100, expG: 0, ip: 0, ipG: 0, maxBurden: 14, clim: 3000,
      main: { Power: 5, Focus: 4, Agility: 3, Toughness: 5 }, sub: { Fitness: 5, Cunning: 2, Reason: 2, Awareness: 3, Presence: 3 },
      derived: { HP: 70, Mana: 5, RP: 6, AP: 4, Evasion: 9, Guard: 6, Save: 5, Initiative: 3, Potency: 10, Speed: 20 },
      resources: { hp: res(54, 70), mana: res(5, 5), rp: res(6, 6), ap: res(4, 4), shield: res(6, 10) },
      abilities: [...BASIC.map((a) => ({ ...a })), { id: 'bash', name: 'Shield Bash', group: 'Fighter', dice: '1d20+4', dmg: '1d8+5', mod: 'Focus 4, damage Power 5', costs: [['ap', 2]] }],
      inv: [{ name: 'Round shield', qty: 1, burden: 3 }, { name: 'Rations (3 days)', qty: 1, burden: 1 }],
    },
  };
  const tok = (o) => ({ id: nid('tok'), r: 20, color: '#c9a24b', npc: false, hidden: false, hp: null, max: null, character_id: null, owner_id: null, asset: null, grp: null, init: null, ib: 0, status: [], ...o });
  const tokens = [
    tok({ scene_id: sc1, name: 'Misen Tenga', x: 460, y: 540, color: '#5bb5a6', character_id: 'chr_misen', owner_id: USERS.ilya.id, init: 7, ib: 4 }),
    tok({ scene_id: sc1, name: 'Rook', x: 380, y: 610, color: '#8fbf6a', character_id: 'chr_rook', owner_id: USERS.bram.id, init: 5, ib: 3 }),
    tok({ scene_id: sc1, name: 'Marsh Stalker', x: 700, y: 330, r: 30, color: '#b5564a', npc: true, hp: 40, max: 40, init: 9, status: ['Slowed'] }),
    tok({ scene_id: sc1, name: 'Reed Imp', x: 1090, y: 150, r: 14, color: '#b5564a', npc: true, hp: 9, max: 9, init: 3 }),
    tok({ scene_id: sc1, name: 'Ambusher', x: 160, y: 300, color: '#b5564a', npc: true, hidden: true, hp: 18, max: 18, init: 2 }),
    tok({ scene_id: sc2, name: 'Cave Moth', x: 640, y: 380, r: 16, color: '#b5564a', npc: true, hp: 6, max: 6 }),
  ];
  const mk = (o) => ({ id: nid('mk'), by: 'Mara', byId: USERS.gm.id, w: 3, color: '#e8c765', ...o });
  const scenes = [
    { id: sc1, name: 'Marsh crossing', theme: 'marsh', overlay: 'square', ft: 5, cell: 40, spawn: null, bg: null, fog, pos: 1, init_on: 1, init_round: 1, init_turn: 0,
      marks: [mk({ kind: 'line', a: [330, 720], b: [560, 470] }), mk({ pts: [[600, 500], [640, 470], [700, 460], [760, 480]], kind: 'draw' })],
      zones: [{ id: 'zn_cave', x: 960, y: 560, w: 200, h: 160, to: sc2, label: 'Cave mouth' }], saves: [], groups: [] },
    { id: sc2, name: 'Hollow cavern', theme: 'cavern', overlay: 'hex', ft: 5, cell: 40, spawn: null, bg: null, fog: '0'.repeat(FOG_LEN), pos: 2, init_on: 0, init_round: 1, init_turn: 0, marks: [], zones: [], saves: [], groups: [] },
  ];
  const chat = [];
  const D = { game: { id: 'gam_proto', name: 'Marsh Crossing', gm: USERS.gm, vis: 'public', session: 'on', settings: { weight: true, approve: true, homebrew: false } },
    state: { live: [sc1], split: false, epoch: 1, layout: null }, scenes, tokens, chars, chat, seq: 0, assets: {},
    members: [{ user: USERS.gm, role: 'gm', ready: true, characterId: null }, { user: USERS.ilya, role: 'player', ready: true, characterId: 'chr_misen' }, { user: USERS.bram, role: 'player', ready: true, characterId: 'chr_rook' }, { user: USERS.sol, role: 'spectator', ready: false, characterId: null }] };
  const say = (o) => addTo(D, o);
  say({ kind: 'system', fromName: 'Table', text: 'The session has started.' });
  say({ kind: 'talk', from: USERS.gm, text: 'Mist hangs over the crossing. Something moves in the reeds ahead.' });
  say({ kind: 'talk', from: USERS.bram, text: 'I hold my ground and watch the water.' });
  say({ kind: 'whisper', from: USERS.gm, to: USERS.ilya, text: 'Your seal cloak prickles. The water here is not natural.', data: { toName: 'Misen Tenga' } });
  say({ kind: 'system', fromName: 'Table', text: 'Initiative rolled. Round 1.', sceneId: sc1 });
  return D;
}
let DB = null;

// ------------------------------------------------------------------ messages (visibility is decided in one place, like the server)
const sceneOfUser = (uid) => { const t = DB.tokens.find((x) => x.owner_id === uid); return t ? t.scene_id : null; };
function canSee(m, uid, role) {
  if (m.kind === 'whisper' || m.kind === 'ping') return uid === (m.from && m.from.id) || uid === (m.to && m.to.id);
  if (m.hidden) return role === 'gm';
  if (role === 'gm') return true;
  if (m.scene && DB.state.split && m.epoch === DB.state.epoch) { if (role !== 'player') return false; return (sceneOfUser(uid) || DB.state.live[0]) === m.scene; }
  return true;
}
const msgOut = (m) => { const o = clone(m); return o; };
function addTo(D, o) {
  const m = { id: nid('msg'), seq: ++D.seq, kind: o.kind, hidden: !!o.hidden, text: o.text || '', epoch: D.state.epoch, scene: D.state.split ? (o.sceneId || null) : null, at: nowIso(),
    from: o.from ? { id: o.from.id, name: o.from.displayName, gm: o.from.id === D.game.gm.id } : { id: null, name: o.fromName || 'Table', gm: false },
    to: o.to ? { id: o.to.id, displayName: o.to.displayName } : null, ...(o.data || {}) };
  D.chat.push(m); return m;
}
function addMessage(o) { const m = addTo(DB, o); if (canSee(m, curUser().id, curRole())) emit('message', msgOut(m)); return m; }
const system = (text, extra = {}) => addMessage({ kind: 'system', fromName: 'Table', text, ...extra });

// ------------------------------------------------------------------ visibility
const fogged = (s, t) => { const cx = Math.min(COLS - 1, Math.max(0, Math.floor(t.x / s.cell))), cy = Math.min(ROWS - 1, Math.max(0, Math.floor(t.y / s.cell))); return s.fog[cy * COLS + cx] === '1'; };
const tokenVisible = (t, s, role) => role === 'gm' || (!t.hidden && !(t.npc && fogged(s, t)));
const tokenOut = (t, role) => ({ id: t.id, sceneId: t.scene_id, name: t.name, x: t.x, y: t.y, r: t.r, color: t.color, npc: !!t.npc, hidden: role === 'gm' ? !!t.hidden : false,
  characterId: t.character_id, ownerId: t.owner_id, assetUrl: t.asset || null, group: t.grp, init: t.init, ib: t.ib, status: [...t.status], ...(!t.npc || role === 'gm' ? { hp: t.hp, max: t.max } : {}) });
function sceneOut(s, role) {
  const o = { id: s.id, name: s.name, theme: s.theme, overlay: s.overlay, ft: s.ft, cell: s.cell, spawn: s.spawn, bgUrl: s.bg || null, fog: s.fog, marks: clone(s.marks),
    initiative: { on: !!s.init_on, round: s.init_round, turn: s.init_turn }, tokens: DB.tokens.filter((t) => t.scene_id === s.id && tokenVisible(t, s, role)).map((t) => tokenOut(t, role)) };
  if (role === 'gm') { o.zones = clone(s.zones); o.saves = []; o.groups = clone(s.groups); }
  return o;
}
const hpOf = (c) => (c.resources && c.resources.hp) || { cur: 0, max: 0 };
function snapshot() {
  const role = curRole(), u = curUser(), S = DB.state;
  const scenes = (role === 'gm' ? [...DB.scenes].sort((a, b) => a.pos - b.pos) : S.live.map((i) => DB.scenes.find((x) => x.id === i)).filter(Boolean)).map((s) => sceneOut(s, role));
  const seated = DB.members.filter((m) => m.role === 'player' && m.characterId);
  const all = seated.map((m) => DB.chars[m.characterId]);
  const characters = role === 'gm' ? clone(all) : role === 'player' ? clone(all.filter((c) => c.ownerId === u.id)) : [];
  const party = seated.map((m) => { const c = DB.chars[m.characterId]; return { characterId: c.id, name: c.name, line: c.line || '', owner: m.user, hp: hpOf(c) }; });
  const mem = DB.members.find((m) => m.user.id === u.id), mine = DB.tokens.find((t) => t.owner_id === u.id);
  return { session: DB.game.session, live: [...S.live], split: !!S.split, epoch: S.epoch, weight: DB.game.settings.weight !== false,
    me: { role, userId: u.id, characterId: (mem && mem.characterId) || null, tokenId: mine ? mine.id : null }, scenes, characters, party,
    members: DB.members.filter((m) => m.role !== 'spectator').map((m) => ({ user: m.user, role: m.role, ready: m.ready, characterId: m.characterId })), layout: S.layout, seq: DB.seq };
}

// ------------------------------------------------------------------ errors and routing
class ApiErr extends Error { constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; } }
const E = { notFound: (m = 'Not found.') => new ApiErr(404, 'not_found', m), forbidden: (m, c = 'forbidden') => new ApiErr(403, c, m), conflict: (m, c = 'conflict') => new ApiErr(409, c, m),
  bad: (m, field = 'body') => new ApiErr(400, 'validation_failed', m, [{ field, message: m }]) };
const routes = [];
const route = (method, pat, fn) => routes.push({ method, re: new RegExp('^' + pat.replace(/:[a-z]+/g, '([^/]+)') + '$'), keys: [...pat.matchAll(/:([a-z]+)/g)].map((m) => m[1]), fn });
const gmOnly = () => { if (curRole() !== 'gm') throw E.forbidden('Only the GM can do that.', 'not_gm'); };
const writer = () => { if (curRole() === 'spectator') throw E.forbidden('Spectators can only watch.', 'spectator_read_only'); };
const live = () => DB.game.session === 'on';
const needLive = () => { if (!live()) throw E.conflict('The session is not running.', 'session_not_live'); };
const scene = (id) => { const s = DB.scenes.find((x) => x.id === id); if (!s) throw E.notFound('No such scene.'); return s; };
const token = (id) => { const t = DB.tokens.find((x) => x.id === id); if (!t) throw E.notFound('No such token.'); return t; };
const sceneOfRec = (t) => scene(t.scene_id);
const num = (v, lo, hi, name) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw E.bad(`${name} must be a number from ${lo} to ${hi}.`, name); return v; };
const str = (v, min, max, name) => { if (typeof v !== 'string' || v.trim().length < min || v.length > max) throw E.bad(`${name} must be ${min ? 'text of ' + min + ' to ' : 'up to '}${max} characters.`, name); return v.trim(); };

// events: only the person looking at this page is "connected", so every event is built for the current viewer.
const sources = new Set();
function emit(type, data) { setTimeout(() => sources.forEach((es) => es._fire(type, data)), 0); }
const resync = () => emit('resync', { reason: 'change' });
const pushToken = (prev) => { void prev; resync(); };

// ----- game, site, layout
route('GET', '/api/site', () => ({ apiVersion: BUILD.version, devAuth: true, banner: null, footer: null, slots: [], links: [], icons: [], unread: 0,
  me: { ...curUser(), email: null, staff: null, caps: curRole() === 'gm' ? ['gm'] : [], csrf: 'proto', restricted: false, trustedGm: false, providers: [], prefs: { theme: 'dark', textSize: 'normal', flow: 'hearth', tableLayout: 'classic', motion: 'auto' } } }));
route('GET', '/api/games/:id', () => ({ game: { id: DB.game.id, name: DB.game.name, gm: DB.game.gm, vis: 'public', session: DB.game.session, me: { role: curRole(), ready: true }, settings: DB.game.settings, players: 2, max: 5, open: true } }));
route('GET', '/api/games/:id/table', () => snapshot());
route('GET', '/api/games/:id/table-layout', () => ({ layout: DB.state.layout }));
route('PUT', '/api/games/:id/table-layout', ({ b }) => { gmOnly(); DB.state.layout = b.layout; emit('scene', { kind: 'layout', layout: b.layout }); return { layout: b.layout }; });
route('POST', '/api/games/:id/safety-signal', ({ b }) => { void b; return { ok: true }; });
route('POST', '/api/games/:id/session', ({ b }) => {
  gmOnly();
  const T = { start: [['off'], 'on'], pause: [['on'], 'paused'], resume: [['paused'], 'on'], stop: [['on', 'paused'], 'off'] }[b.action];
  if (!T) throw E.bad('Unknown action.', 'action');
  if (!T[0].includes(DB.game.session)) throw E.conflict(`The session is ${DB.game.session}; you cannot ${b.action} it now.`, 'bad_transition');
  DB.game.session = T[1];
  system({ start: 'The session has started.', pause: 'The session is paused.', resume: 'The session resumed.', stop: 'The session has ended.' }[b.action]);
  emit('session', { session: T[1] }); return { session: T[1] };
});

// ----- chat and dice
const chatOut = (query) => {
  const role = curRole(), uid = curUser().id, after = +query.after || 0, limit = Math.min(200, +query.limit || 100), epoch = +query.epoch || null;
  const vis = DB.chat.filter((m) => m.seq > after && (!epoch || m.epoch === epoch) && canSee(m, uid, role) && (!query.sceneId || m.scene === query.sceneId)).slice(-limit);
  return { messages: vis.map(msgOut), seq: DB.seq, epoch: DB.state.epoch };
};
route('GET', '/api/games/:id/table/chat', ({ q }) => chatOut(q));
function rollMessage({ formula, label, hidden, sceneId, as }) {
  let r; try { r = dice.roll(formula); } catch (e) { if (e instanceof dice.DiceError) throw E.bad(e.message, 'formula'); throw e; }
  const who = as || curUser();
  return addMessage({ kind: 'roll', from: who, hidden, sceneId, text: `${who.displayName}${label ? ` (${label})` : ''} rolled ${dice.describe(r)}`, data: { roll: { formula: r.formula, terms: r.terms, total: r.total, label: label || '' } } });
}
route('POST', '/api/games/:id/table/roll', ({ b }) => { writer(); if (b.hidden && curRole() !== 'gm') throw E.forbidden('Only the GM can roll hidden.', 'not_gm'); return { message: msgOut(rollMessage({ formula: String(b.formula || ''), label: b.label, hidden: !!b.hidden, sceneId: sceneOfUser(curUser().id) })) }; });
function resolveWhisper(rest) {
  const names = DB.members.filter((m) => m.role !== 'spectator').map((m) => ({ id: m.user.id, name: m.user.displayName, role: m.role })), low = rest.toLowerCase();
  const q = /^"([^"]{1,40})"\s+([\s\S]+)$/.exec(rest); if (q) { const h = names.find((n) => n.name.toLowerCase() === q[1].toLowerCase()); return h ? { to: h, text: q[2] } : null; }
  for (const n of [...names].sort((a, b) => b.name.length - a.name.length)) if (low.startsWith(n.name.toLowerCase() + ' ')) return { to: n, text: rest.slice(n.name.length + 1).trim() };
  const m = /^(\S+)\s+([\s\S]+)$/.exec(rest); if (m && m[1].toLowerCase() === 'gm') { const g = names.find((n) => n.role === 'gm'); return g ? { to: g, text: m[2] } : null; }
  return null;
}
route('POST', '/api/games/:id/table/chat', ({ b }) => {
  writer(); const body = str(b.text, 1, 500, 'text'); const sid = (b.scene && DB.scenes.some((s) => s.id === b.scene) ? b.scene : sceneOfUser(curUser().id)) || null; let m;
  if (/^\/w(\s|$)/i.test(body)) {
    const w = resolveWhisper(body.slice(2).trim());
    if (!w || !w.text) throw E.bad('Whisper to someone at the table: /w Name your message', 'text');
    if (w.to.id === curUser().id) throw E.bad('You cannot whisper to yourself.', 'text');
    m = addMessage({ kind: 'whisper', from: curUser(), to: { id: w.to.id, displayName: w.to.name }, text: w.text, data: { toName: w.to.name } });
  } else if (/^\/r(\s|$)/i.test(body)) m = rollMessage({ formula: body.slice(2).trim(), label: '', hidden: false, sceneId: sid });
  else m = addMessage({ kind: 'talk', from: curUser(), text: body, sceneId: sid });
  return { message: msgOut(m) };
});
route('POST', '/api/games/:id/table/reveal/:mid', ({ p }) => {
  gmOnly(); const m = DB.chat.find((x) => x.id === p.mid); if (!m) throw E.notFound('No such message.'); if (!m.hidden) throw E.conflict('That roll is already visible.');
  m.hidden = false; emit('reveal', { id: m.id }); return { message: msgOut(m) };
});

// ----- scenes
const newScene = (o) => { const id = nid('scn'); const s = { id, name: o.name, theme: o.theme || 'forest', overlay: o.overlay || 'none', ft: o.ft || 5, cell: o.cell || 40, spawn: o.spawn || null, bg: o.bg || null, fog: '0'.repeat(FOG_LEN), pos: Math.max(0, ...DB.scenes.map((x) => x.pos)) + 1, init_on: 0, init_round: 1, init_turn: 0, marks: [], zones: [], saves: [], groups: [] }; DB.scenes.push(s); return s; };
route('POST', '/api/games/:id/table/scenes', ({ b }) => { gmOnly(); if (DB.scenes.length >= 30) throw E.conflict('A table can keep 30 scenes.', 'limit_reached'); const s = newScene({ ...b, name: str(b.name, 1, 60, 'name') }); resync(); return { scene: sceneOut(s, 'gm') }; });
route('PATCH', '/api/games/:id/table/scenes/:sid', ({ p, b }) => {
  gmOnly(); const s = scene(p.sid);
  if (b.name !== undefined) s.name = str(b.name, 1, 60, 'name'); if (b.theme !== undefined) s.theme = b.theme; if (b.overlay !== undefined) s.overlay = b.overlay;
  if (b.ft !== undefined) s.ft = num(b.ft, 1, 100, 'ft'); if (b.cell !== undefined) s.cell = num(b.cell, 20, 120, 'cell'); if (b.spawn !== undefined) s.spawn = b.spawn;
  if (b.bgAssetId !== undefined) s.bg = b.bgAssetId ? (DB.assets[b.bgAssetId] || {}).url || null : null;
  resync(); return { scene: sceneOut(s, 'gm') };
});
route('POST', '/api/games/:id/table/scenes/:sid/duplicate', ({ p }) => {
  gmOnly(); const s = scene(p.sid); const c = newScene({ name: `${s.name} copy`.slice(0, 60), theme: s.theme, overlay: s.overlay, ft: s.ft, cell: s.cell, spawn: s.spawn, bg: s.bg }); c.fog = s.fog;
  for (const t of DB.tokens.filter((x) => x.scene_id === s.id && x.npc)) DB.tokens.push({ ...clone(t), id: nid('tok'), scene_id: c.id });
  resync(); return { scene: sceneOut(c, 'gm') };
});
route('DELETE', '/api/games/:id/table/scenes/:sid', ({ p }) => { gmOnly(); const s = scene(p.sid); if (DB.state.live.includes(s.id)) throw E.conflict('This scene is live. Take another scene live first.'); DB.scenes = DB.scenes.filter((x) => x !== s); DB.tokens = DB.tokens.filter((t) => t.scene_id !== s.id); resync(); return { ok: true }; });
route('PUT', '/api/games/:id/table/scenes/:sid/fog', ({ p, b }) => {
  gmOnly(); const s = scene(p.sid);
  if (b.op === 'all') { if (b.value === undefined) throw E.bad('Say whether to fog or clear.', 'value'); s.fog = (b.value ? '1' : '0').repeat(FOG_LEN); }
  else if (b.op === 'set') { if (!Array.isArray(b.cells) || b.value === undefined) throw E.bad('Give cells [[x,y],...] and a value.', 'cells'); const a = s.fog.split(''); for (const c of b.cells) { if (!Array.isArray(c) || c[0] < 0 || c[0] >= COLS || c[1] < 0 || c[1] >= ROWS) throw E.bad('A cell is outside the grid.', 'cells'); a[c[1] * COLS + c[0]] = b.value ? '1' : '0'; } s.fog = a.join(''); }
  else { if (!Array.isArray(b.cells) || b.cells.length !== FOG_LEN) throw E.bad(`cells must be ${FOG_LEN} booleans.`, 'cells'); s.fog = b.cells.map((x) => (x ? '1' : '0')).join(''); }
  emit('scene', { kind: 'fog', sceneId: s.id, fog: s.fog }); resync(); return { ok: true };
});
route('POST', '/api/games/:id/table/scenes/:sid/marks', ({ p, b }) => { writer(); const s = scene(p.sid); const m = { id: nid('mk'), ...b, by: curUser().displayName, byId: curUser().id }; s.marks.push(m); s.marks = s.marks.slice(-500); emit('scene', { kind: 'marks', sceneId: s.id, mark: m }); return { mark: m }; });
route('DELETE', '/api/games/:id/table/scenes/:sid/marks/:mid', ({ p }) => { writer(); const s = scene(p.sid); const m = s.marks.find((x) => x.id === p.mid); if (!m) throw E.notFound('No such mark.'); if (curRole() !== 'gm' && m.byId !== curUser().id) throw E.forbidden('Only the GM or the author can erase that.'); s.marks = s.marks.filter((x) => x !== m); emit('scene', { kind: 'marks', sceneId: s.id, removed: m.id }); return { ok: true }; });
route('DELETE', '/api/games/:id/table/scenes/:sid/marks', ({ p }) => { gmOnly(); const s = scene(p.sid); s.marks = []; emit('scene', { kind: 'marks', sceneId: s.id, cleared: true }); return { ok: true }; });
route('POST', '/api/games/:id/table/scenes/:sid/zones', ({ p, b }) => { gmOnly(); const s = scene(p.sid); scene(b.to); if (s.zones.length >= 50) throw E.conflict('A scene can keep 50 zones.', 'limit_reached'); const z = { id: nid('zn'), x: b.x, y: b.y, w: b.w, h: b.h, to: b.to, label: b.label || '' }; s.zones.push(z); emit('scene', { kind: 'zones', sceneId: s.id, zones: clone(s.zones) }); return { zone: z }; });
route('DELETE', '/api/games/:id/table/scenes/:sid/zones/:zid', ({ p }) => { gmOnly(); const s = scene(p.sid); if (!s.zones.some((z) => z.id === p.zid)) throw E.notFound('No such zone.'); s.zones = s.zones.filter((z) => z.id !== p.zid); emit('scene', { kind: 'zones', sceneId: s.id, zones: clone(s.zones) }); return { ok: true }; });

// ----- live / split
function relocate(t, to) {
  const n = DB.tokens.filter((x) => x.scene_id === to.id).length, sp = to.spawn || { x: to.cell * COLS / 2, y: to.cell * ROWS / 2 };
  t.scene_id = to.id; t.x = Math.min(sp.x + (n % 6) * 14, to.cell * COLS); t.y = Math.min(sp.y + Math.floor(n / 6) * 14, to.cell * ROWS); t.grp = null; return t;
}
route('POST', '/api/games/:id/table/live', ({ b }) => {
  gmOnly(); const S = DB.state; let ids = [...S.live], split = !!S.split, epoch = S.epoch;
  if (b.action === 'golive') {
    if (!b.sceneId) throw E.bad('Choose a scene.', 'sceneId'); const dest = scene(b.sceneId); if (ids.includes(b.sceneId)) throw E.conflict('That scene is already live.');
    if (ids.length >= 2) { if (!b.replace || !ids.includes(b.replace)) throw E.conflict('Two scenes are live. Say which one to replace.'); ids = ids.map((i) => (i === b.replace ? b.sceneId : i)); } else if (split) ids = [...ids, b.sceneId]; else ids = [b.sceneId];
    for (const sid of S.live.filter((i) => !ids.includes(i))) for (const t of DB.tokens.filter((x) => x.scene_id === sid && !x.npc)) relocate(t, dest);
  } else if (b.action === 'split') {
    if (split || ids.length >= 2) throw E.conflict('The table is already split.'); if (!b.sceneId) throw E.bad('Choose the second scene.', 'sceneId'); scene(b.sceneId); if (ids.includes(b.sceneId)) throw E.conflict('That scene is already live.');
    ids = [...ids, b.sceneId]; split = true; epoch += 1;
  } else {
    if (!split) throw E.conflict('The table is not split.'); if (!b.keep || !ids.includes(b.keep)) throw E.bad('Choose which live scene to keep.', 'keep');
    for (const dropped of ids.filter((i) => i !== b.keep)) DB.tokens.filter((t) => t.scene_id === dropped && !t.npc).forEach((t) => { t.scene_id = b.keep; });
    ids = [b.keep]; split = false; epoch += 1;
  }
  Object.assign(S, { live: ids, split, epoch }); emit('live', { live: ids, split, epoch }); return { live: ids, split, epoch };
});

// ----- tokens
route('POST', '/api/games/:id/table/scenes/:sid/tokens', ({ p, b }) => {
  writer(); const s = scene(p.sid), role = curRole(), u = curUser(), mem = DB.members.find((m) => m.user.id === u.id);
  num(b.x, 0, 20000, 'x'); num(b.y, 0, 20000, 'y'); if (b.x > s.cell * COLS || b.y > s.cell * ROWS) throw E.bad('That position is off the map.', 'x');
  if (DB.tokens.filter((t) => t.scene_id === s.id).length >= 200) throw E.conflict('A scene can hold 200 tokens.', 'limit_reached');
  let name = b.name, characterId = null, ownerId = null, npc = !!b.npc, hidden = !!b.hidden;
  if (role !== 'gm') {
    if (!b.characterId || b.characterId !== (mem && mem.characterId)) throw E.forbidden('You can only place your own character.');
    if (!DB.state.live.includes(s.id)) throw E.forbidden('That scene is not live.');
    if (DB.tokens.some((t) => t.character_id === b.characterId)) throw E.conflict('Your character is already on the table.');
    if (b.npc || b.hidden || b.hp !== undefined || b.max !== undefined || b.group || b.init !== undefined) throw E.forbidden('Players cannot set that.');
    ownerId = u.id; characterId = b.characterId; npc = false; hidden = false; name = DB.chars[characterId].name;
  } else {
    if (!name) throw E.bad('Give the token a name.', 'name');
    if (b.characterId) { const seat = DB.members.find((m) => m.characterId === b.characterId); if (!seat) throw E.bad('That character is not at this table.', 'characterId'); characterId = b.characterId; ownerId = seat.user.id; npc = false; }
  }
  const t = { id: nid('tok'), scene_id: s.id, name: str(name, 1, 40, 'name'), x: b.x, y: b.y, r: b.r || 20, color: b.color || (npc ? '#b5564a' : '#c9a24b'), npc, hidden, hp: b.hp ?? null, max: b.max ?? null, character_id: characterId, owner_id: ownerId, asset: b.assetId ? (DB.assets[b.assetId] || {}).url || null : null, grp: b.group || null, init: b.init ?? null, ib: b.ib || 0, status: b.status || [] };
  DB.tokens.push(t); resync(); return { token: tokenOut(t, 'gm') };
});
route('PATCH', '/api/games/:id/table/tokens/:tid', ({ p, b }) => {
  writer(); const t = token(p.tid), s = sceneOfRec(t), role = curRole(), prev = clone(t);
  if (role !== 'gm') { if (t.owner_id !== curUser().id) throw E.forbidden('That is not your token.'); if (Object.keys(b).some((k) => !['x', 'y'].includes(k))) throw E.forbidden('Players can only move their own token.'); needLive(); }
  if ((b.x !== undefined || b.y !== undefined) && ((b.x ?? t.x) > s.cell * COLS || (b.y ?? t.y) > s.cell * ROWS)) throw E.bad('That position is off the map.', 'x');
  if (t.character_id && b.npc === true) throw E.bad('A character token cannot be an NPC.', 'npc');
  for (const [k, col] of Object.entries({ name: 'name', x: 'x', y: 'y', r: 'r', color: 'color', npc: 'npc', hidden: 'hidden', hp: 'hp', max: 'max', init: 'init', ib: 'ib', group: 'grp' })) if (b[k] !== undefined) t[col] = b[k];
  if (b.status !== undefined) t.status = b.status;
  if (b.assetId !== undefined) t.asset = b.assetId ? (DB.assets[b.assetId] || {}).url || null : null;
  pushToken(prev);
  if (b.x !== undefined || b.y !== undefined) {
    const inz = (z, q) => q.x >= z.x && q.x <= z.x + z.w && q.y >= z.y && q.y <= z.y + z.h, z = s.zones.find((q) => inz(q, t));
    if (z && !inz(z, prev) && role === 'gm') emit('zone_prompt', { tokenId: t.id, name: t.name, zone: { id: z.id, label: z.label, to: z.to } });
    else if (z && !inz(z, prev)) { /* a player moved: only the GM is asked, and the GM is not looking at this screen */ }
  }
  return { token: tokenOut(t, role) };
});
route('DELETE', '/api/games/:id/table/tokens/:tid', ({ p }) => { gmOnly(); const t = token(p.tid); if (!t.npc) throw E.conflict('Character tokens are removed with their character.'); DB.tokens = DB.tokens.filter((x) => x !== t); resync(); return { ok: true }; });
route('POST', '/api/games/:id/table/tokens/:tid/send', ({ p, b }) => { gmOnly(); const t = token(p.tid), to = scene(b.sceneId); if (!t.npc && !DB.state.live.includes(to.id)) throw E.conflict('Players can only be sent to a live scene.'); relocate(t, to); resync(); return { token: tokenOut(t, 'gm') }; });

// ----- initiative
function units(s, role) {
  const toks = DB.tokens.filter((t) => t.scene_id === s.id), out = [];
  for (const t of toks) out.push({ id: t.id, name: t.name, init: t.init, group: false, hidden: !!t.hidden || (t.npc && fogged(s, t)), ib: t.ib });
  const ordered = out.filter((u) => u.init !== null && u.init !== undefined).sort((a, b) => b.init - a.init || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
  return role === 'gm' ? ordered : ordered.filter((u) => !u.hidden);
}
function initOut(s, role) { const cur = s.init_on ? units(s, 'gm')[s.init_turn] : null; return { round: s.init_round, turn: s.init_turn, on: !!s.init_on, order: units(s, role).map((u) => ({ id: u.id, name: u.name, init: u.init, group: u.group, hidden: role === 'gm' ? u.hidden : false, current: !!cur && cur.id === u.id })) }; }
const initPush = (s) => emit('initiative', { sceneId: s.id, ...initOut(s, curRole()) });
route('GET', '/api/games/:id/table/scenes/:sid/initiative', ({ p }) => initOut(scene(p.sid), curRole()));
route('POST', '/api/games/:id/table/scenes/:sid/initiative/roll', ({ p }) => {
  gmOnly(); const s = scene(p.sid), toks = DB.tokens.filter((t) => t.scene_id === s.id); if (!toks.length) throw E.conflict('There are no tokens in this scene.');
  for (const t of toks) t.init = dice.roll('1d4').total + (t.ib || 0);
  s.init_on = 1; s.init_round = 1; s.init_turn = 0; system('Initiative rolled. Round 1.', { sceneId: s.id }); initPush(s); resync(); return initOut(s, 'gm');
});
const step = (dir) => ({ p }) => {
  gmOnly(); const s = scene(p.sid); if (!s.init_on) throw E.conflict('Roll initiative first.'); const n = units(s, 'gm').length; if (!n) throw E.conflict('There is nobody in the order.');
  let turn = s.init_turn + dir, round = s.init_round; if (turn >= n) { turn = 0; round += 1; } else if (turn < 0) { turn = n - 1; round = Math.max(1, round - 1); }
  s.init_turn = turn; s.init_round = round; initPush(s); return initOut(s, 'gm');
};
route('POST', '/api/games/:id/table/scenes/:sid/initiative/next', step(1));
route('POST', '/api/games/:id/table/scenes/:sid/initiative/prev', step(-1));

// ----- characters: resources, abilities, loot
const seatOf = (cid) => DB.members.find((m) => m.role === 'player' && m.characterId === cid);
function charAt(cid, { ownerOrGm = true } = {}) {
  const seat = seatOf(cid); if (!seat) throw E.notFound('That character is not at this table.');
  if (ownerOrGm && curRole() !== 'gm' && seat.user.id !== curUser().id) throw E.forbidden('That is not your character.');
  return { c: DB.chars[cid], ownerId: seat.user.id, owner: seat.user };
}
const sheetPush = () => resync();
route('POST', '/api/games/:id/table/abilities/use', ({ b }) => {
  writer(); const { c, owner } = charAt(b.characterId);
  if (b.hidden && curRole() !== 'gm') throw E.forbidden('Only the GM can use abilities hidden.', 'not_gm'); if (b.allowShort && curRole() !== 'gm') throw E.forbidden('Only the GM can override costs.', 'not_gm');
  const ab = (c.abilities || []).find((a) => a.id === b.abilityId); if (!ab) throw E.notFound('No such ability.');
  let pay = ab.costs || [];
  if (ab.choice) { const picked = Object.entries(b.picks || {}).filter(([, on]) => on).map(([k]) => k); pay = pay.filter(([k]) => picked.includes(k)); if (pay.length !== 1) throw E.bad('Choose exactly one way to pay.', 'picks'); }
  for (const [k, n] of pay) { if (!c.resources[k]) throw E.bad('That ability costs something this character does not have.', 'abilityId'); if (c.resources[k].cur < n && !b.allowShort) throw E.conflict(`Not enough ${k.toUpperCase()} (${c.resources[k].cur} of ${n}).`, 'insufficient'); }
  for (const [k, n] of pay) c.resources[k] = { ...c.resources[k], cur: Math.max(0, c.resources[k].cur - n) };
  const msgs = [], hidden = !!b.hidden;
  if (ab.dice) msgs.push(rollMessage({ formula: ab.dice, label: ab.name, hidden, sceneId: null, as: { id: owner.id, displayName: c.name } }));
  else msgs.push(addMessage({ kind: 'system', fromName: c.name, text: `${c.name} uses ${ab.name}.`, hidden }));
  if (ab.dmg) msgs.push(rollMessage({ formula: ab.dmg, label: `${ab.name} damage`, hidden, sceneId: null, as: { id: owner.id, displayName: c.name } }));
  sheetPush(); return { message: msgOut(msgs[0]), messages: msgs.map(msgOut), resources: clone(c.resources) };
});
route('POST', '/api/games/:id/table/ping', ({ b }) => {
  gmOnly(); const { c, owner } = charAt(b.characterId, { ownerOrGm: false }); if (!b.abilityId && !b.skill) throw E.bad('Name a skill or an ability.', 'skill');
  let what = b.skill; if (b.abilityId) { const ab = (c.abilities || []).find((a) => a.id === b.abilityId); if (!ab) throw E.notFound('No such ability.'); what = ab.name; }
  const m = addMessage({ kind: 'ping', from: curUser(), to: owner, text: `The GM asks ${c.name} for ${what}.`, data: { characterId: c.id, skill: b.skill || null, abilityId: b.abilityId || null } });
  return { message: msgOut(m) };
});
const resKeys = ['hp', 'mana', 'rp', 'ap', 'shield'];
route('PATCH', '/api/games/:id/table/characters/:cid/resources', ({ p, b }) => {
  writer(); const { c } = charAt(p.cid);
  for (const [k, val] of Object.entries(b)) { if (!resKeys.includes(k)) throw E.bad('Unknown resource.', k); const max = val.max ?? c.resources[k].max, cur = Math.min(val.cur ?? c.resources[k].cur, max); c.resources[k] = { cur, max }; system(`${c.name}: ${k.toUpperCase()} ${cur}/${max}`); }
  sheetPush(); return { resources: clone(c.resources) };
});
route('POST', '/api/games/:id/table/characters/:cid/resources/adjust', ({ p, b }) => {
  writer(); const { c } = charAt(p.cid); const k = b.key; if (!resKeys.includes(k)) throw E.bad('Unknown resource.', 'key');
  const cur = Math.max(0, Math.min(c.resources[k].max, c.resources[k].cur + b.delta)); c.resources[k] = { ...c.resources[k], cur }; system(`${c.name}: ${k.toUpperCase()} ${b.delta >= 0 ? '+' : ''}${b.delta} (${cur}/${c.resources[k].max})`);
  sheetPush(); return { resources: clone(c.resources) };
});
route('PATCH', '/api/games/:id/table/characters/:cid/stats', ({ p, b }) => {
  writer(); const { c } = charAt(p.cid); const g = b.group; if (!['main', 'sub', 'derived'].includes(g) || !Object.hasOwn(c[g] || {}, b.key)) throw E.bad('No such stat.', 'key');
  if (g !== 'derived' && b.value > 99) throw E.bad('Too high.', 'value'); c[g][b.key] = b.value; system(`${c.name}: ${b.key} is now ${b.value}`); sheetPush(); return { [g]: clone(c[g]) };
});
route('POST', '/api/games/:id/table/new-turn', ({ b }) => { writer(); const { c } = charAt(b.characterId); c.resources.ap = { ...c.resources.ap, cur: c.resources.ap.max }; system(`${c.name} starts a new turn: AP ${c.resources.ap.cur}/${c.resources.ap.max}`); sheetPush(); return { resources: clone(c.resources) }; });
const postLoot = (items, sample) => addMessage({ kind: 'loot', from: curUser(), text: `${curUser().displayName} shares loot.`, data: { loot: { items: items.map((i) => ({ name: i.name, burden: i.burden, takenBy: null })), sample: !!sample } } });
route('POST', '/api/games/:id/table/loot', ({ b }) => { gmOnly(); if (!Array.isArray(b.items) || !b.items.length) throw E.bad('Add at least one item.', 'items'); return { message: msgOut(postLoot(b.items, false)) }; });
route('POST', '/api/games/:id/table/loot/generate', () => { gmOnly(); return { message: msgOut(postLoot([...SAMPLE_LOOT].sort(() => 0.5 - Math.random()).slice(0, 3).map((name) => ({ name, burden: 1 })), true)) }; });
const lootMsg = (mid) => { const m = DB.chat.find((x) => x.id === mid && x.kind === 'loot'); if (!m) throw E.notFound('No such loot.'); return m; };
const addItem = (c, it) => { const ex = c.inv.find((i) => i.name === it.name && i.burden === it.burden); if (ex) ex.qty += 1; else c.inv.push({ name: it.name, qty: 1, burden: it.burden }); };
route('POST', '/api/games/:id/table/loot/:mid/take/:idx', ({ p }) => {
  writer(); if (curRole() !== 'player') throw E.forbidden('Players take loot.'); const mem = DB.members.find((m) => m.user.id === curUser().id); if (!mem || !mem.characterId) throw E.conflict('Choose a character first.', 'no_character');
  const m = lootMsg(p.mid), it = m.loot.items[+p.idx]; if (!it) throw E.notFound('No such item.'); if (it.takenBy) throw E.conflict('Someone already took that.', 'already_taken');
  const c = DB.chars[mem.characterId]; it.takenBy = { userId: curUser().id, characterId: c.id, name: c.name }; addItem(c, it); emit('reveal', { id: m.id }); sheetPush(); return { message: msgOut(m) };
});
route('POST', '/api/games/:id/table/loot/:mid/untake/:idx', ({ p }) => {
  gmOnly(); const m = lootMsg(p.mid), it = m.loot.items[+p.idx]; if (!it) throw E.notFound('No such item.'); if (!it.takenBy) throw E.conflict('Nobody has taken that.');
  const c = DB.chars[it.takenBy.characterId]; if (c) { const i = c.inv.findIndex((x) => x.name === it.name && x.burden === it.burden); if (i >= 0) { if (c.inv[i].qty > 1) c.inv[i].qty -= 1; else c.inv.splice(i, 1); } }
  it.takenBy = null; emit('reveal', { id: m.id }); sheetPush(); return { message: msgOut(m) };
});
route('POST', '/api/games/:id/table/characters/:cid/give', ({ p, b }) => {
  writer(); const from = charAt(p.cid); if (from.ownerId !== curUser().id) throw E.forbidden('Only the owner can give items away.'); const to = charAt(b.toCharacterId, { ownerOrGm: false });
  if (to.c.id === from.c.id) throw E.bad('Choose another character.', 'toCharacterId'); const it = from.c.inv[b.itemIndex]; if (!it) throw E.notFound('No such item.');
  if (it.qty > 1) it.qty -= 1; else from.c.inv.splice(b.itemIndex, 1); addItem(to.c, it); system(`${from.c.name} gives ${it.name} to ${to.c.name}.`); sheetPush(); return { ok: true };
});

// ----- pictures: kept in this page as data URLs
route('POST', '/api/assets', async ({ q, raw }) => {
  const blob = raw instanceof Blob ? raw : null; if (!blob) throw E.bad('Send the picture as a file.', 'body');
  const url = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(blob); });
  const id = nid('ast'); DB.assets[id] = { url, purpose: q.purpose }; return { asset: { id, url, purpose: q.purpose } };
});

// ------------------------------------------------------------------ fetch and EventSource shims
const realFetch = window.fetch.bind(window);
window.fetch = async function (input, init = {}) {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  if (!url.pathname.startsWith('/api/')) return realFetch(input, init);
  const method = (init.method || 'GET').toUpperCase(), q = Object.fromEntries(url.searchParams);
  let b = {}, raw = null; const body = init.body;
  if (typeof body === 'string' && body) { try { b = JSON.parse(body); } catch { b = {}; } } else if (body instanceof Blob) raw = body;
  const send = (status, data) => new Response(status === 204 ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const path = decodeURIComponent(url.pathname);
  for (const r of routes) {
    if (r.method !== method) continue; const m = r.re.exec(url.pathname); if (!m) continue;
    const p = {}; r.keys.forEach((k, i) => { p[k] = decodeURIComponent(m[i + 1]); });
    try { await new Promise((ok) => setTimeout(ok, 15)); return send(200, await r.fn({ p, b, q, raw })); }
    catch (e) { if (e instanceof ApiErr) return send(e.status, { error: { code: e.code, message: e.message, details: e.details || null } }); console.error(e); return send(500, { error: { code: 'internal', message: 'Something went wrong in the prototype.' } }); }
  }
  return send(404, { error: { code: 'not_found', message: `The prototype does not answer ${method} ${path}.` } });
};
class FakeEventSource {
  constructor(u) { this.url = u; this._h = {}; this.onopen = null; this.onerror = null; this.readyState = 0; sources.add(this); setTimeout(() => { this.readyState = 1; if (this.onopen) this.onopen({}); this._fire('hello', { role: curRole(), userId: curUser().id, session: DB.game.session, epoch: DB.state.epoch, seq: DB.seq }); }, 20); }
  addEventListener(t, f) { (this._h[t] = this._h[t] || []).push(f); }
  _fire(t, d) { (this._h[t] || []).forEach((f) => { try { f({ data: JSON.stringify(d) }); } catch (e) { console.error(e); } }); }
  close() { this.readyState = 2; sources.delete(this); }
}
window.EventSource = FakeEventSource;

// ------------------------------------------------------------------ prototype bar: who am I looking as, reset, about
DB = seed();
function bar() {
  const el = document.createElement('div'); el.className = 'protobar'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'Prototype controls');
  const opts = VIEWS.map(([k, l]) => `<option value="${k}" ${k === view ? 'selected' : ''}>${l}</option>`).join('');
  el.innerHTML = `<span class="pb-tag">Prototype</span><label class="pb-l">View as <select id="pb-view" aria-label="View the table as">${opts}</select></label>
    <button type="button" class="pb-b" id="pb-reset" title="Put the sample table back the way it started">Reset</button><button type="button" class="pb-b" id="pb-about" aria-expanded="false">About</button>
    <span class="pb-v" title="${BUILD.built}">v${BUILD.version}${BUILD.built ? ' · built ' + BUILD.built : ''}</span>
    <div class="pb-pop" id="pb-pop" hidden><b>This is the app's real game table.</b> The screens, tools and rules are the same code that runs in the app. Only the server is replaced by a small stand-in inside this page, so nothing is saved and a reload resets the table. This build is v${BUILD.version}${BUILD.built ? ', built ' + BUILD.built : ''}. Pop-out windows, pictures saved to your account and real-time play with other people need the app. Switching "View as" shows what each role sees: players never get hidden tokens, NPC tokens standing in fog, NPC hit points or other players' whispers.</div>`;
  document.body.prepend(el);
  el.querySelector('#pb-view').addEventListener('change', (e) => { view = e.target.value; resync(); });
  el.querySelector('#pb-reset').addEventListener('click', () => { DB = seed(); resync(); });
  const ab = el.querySelector('#pb-about'), pop = el.querySelector('#pb-pop');
  ab.addEventListener('click', () => { pop.hidden = !pop.hidden; ab.setAttribute('aria-expanded', String(!pop.hidden)); });
}
if (document.body) bar(); else document.addEventListener('DOMContentLoaded', bar);
document.documentElement.classList.add('proto');
