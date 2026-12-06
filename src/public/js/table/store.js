// table/store.js: the table's state, kept in step with the server. One snapshot (GET /table), chat, initiative per scene, and
// a server-sent-events stream. The server is the source of truth for every roll, resource and token; this store never invents results.
// Both the table page and every pop-out window create their own store, so a pop-out keeps working when the opener reloads.
import { api, request } from '../api.js';
import { seatQuery } from '../testseat.js';

/** A "prop" event (v0.5.0): one placed prop changed, or was removed, for this viewer. */
function applyPropEvent(sn, d) {
  if (d.removed) { sn.scenes.forEach((s) => { s.props = (s.props || []).filter((p) => p.id !== d.removed); }); return; }
  if (!d.prop) return;
  const s = sn.scenes.find((x) => x.id === d.prop.sceneId); if (!s) return;
  s.props = s.props || []; const i = s.props.findIndex((p) => p.id === d.prop.id); if (i >= 0) s.props[i] = d.prop; else s.props.push(d.prop);
}

const EVENTS = ['hello', 'message', 'reveal', 'session', 'scene', 'token', 'live', 'initiative', 'character', 'zone_prompt', 'ping', 'resync', 'prop', 'link_prompt'];

export function createStore(gameId) {
  const E = encodeURIComponent(gameId), base = `/api/games/${E}/table`;
  const st = { gameId, base, snap: null, chat: [], init: {}, conn: 'connecting', newMsgs: 0, zonePrompt: null, linkPrompt: null, pings: [], lastErr: '', game: null };
  const subs = new Set();
  const emit = (why) => subs.forEach((f) => { try { f(why, st); } catch (e) { console.error(e); } });
  let es = null, timer = 0, retried = false, closed = false;
  const scene = (id) => st.snap && st.snap.scenes.find((s) => s.id === id);

  async function loadChat() { const r = await api.get(base + '/chat', { epoch: st.snap.epoch, limit: 200 }); st.chat = r.messages || []; }
  async function loadInit(sid) { try { st.init[sid] = await api.get(`${base}/scenes/${encodeURIComponent(sid)}/initiative`); } catch { /* not started */ } }
  // v0.5.6: a snapshot is a photograph taken when it was asked for. Two can be in flight (only the newest may land), and stream
  // events can arrive while one is on its way (the photograph is then already old: it lands, and a fresh one is asked for).
  let loadSeq = 0, evN = 0;
  async function load() {
    const mine = ++loadSeq, seen = evN;
    const snap = await api.get(base);
    if (mine !== loadSeq) return;
    st.snap = snap;
    await Promise.all([loadChat(), ...st.snap.live.map(loadInit)]);
    if (mine !== loadSeq) return;
    emit('snap');
    if (evN !== seen) reloadSoon();
  }
  const reloadSoon = () => { clearTimeout(timer); timer = setTimeout(() => load().catch((e) => { st.lastErr = e.message; emit('err'); }), 120); };

  function onEvent(type, d) {
    evN += 1;
    const sn = st.snap; if (!sn) return;
    switch (type) {
      case 'hello': st.conn = 'live'; if (retried) { retried = false; reloadSoon(); } break;
      case 'message': if (!st.chat.some((m) => m.id === d.id)) { st.chat.push(d); st.newMsgs += 1; } break;
      case 'reveal': loadChat().then(() => emit('chat')); return;
      case 'session': sn.session = d.session; break;
      case 'scene': {
        const s = scene(d.sceneId);
        if (d.kind === 'layout') sn.layout = d.layout;
        else if (d.kind === 'tokens') return reloadSoon();
        else if (d.kind === 'fog' && s) s.fog = d.fog;
        else if (d.kind === 'marks' && s) { if (d.cleared) s.marks = []; else if (d.removed) s.marks = s.marks.filter((m) => m.id !== d.removed); else if (d.mark) s.marks.push(d.mark); }
        else if (d.kind === 'zones' && s) s.zones = d.zones;
        else if (d.kind === 'removed') sn.scenes = sn.scenes.filter((x) => x.id !== d.sceneId);
        else if (d.scene) { if (s) Object.assign(s, d.scene); else sn.scenes.push(d.scene); }
        break;
      }
      case 'token': {
        const s = scene(d.sceneId);
        if (d.removed) { sn.scenes.forEach((x) => { x.tokens = x.tokens.filter((t) => t.id !== d.removed); }); }
        else if (d.token) { sn.scenes.forEach((x) => { if (x.id !== d.token.sceneId) x.tokens = x.tokens.filter((t) => t.id !== d.token.id); }); const tt = (scene(d.token.sceneId) || s); if (tt) { const i = tt.tokens.findIndex((t) => t.id === d.token.id); if (i >= 0) tt.tokens[i] = d.token; else tt.tokens.push(d.token); } }
        else return reloadSoon();
        break;
      }
      case 'prop': applyPropEvent(sn, d); break;
      case 'live': return reloadSoon();
      case 'initiative': st.init[d.sceneId] = d; { const s = scene(d.sceneId); if (s) s.initiative = { on: true, round: d.round, turn: d.turn }; } break;
      case 'character': return reloadSoon();
      case 'zone_prompt': st.zonePrompt = d; break;
      case 'link_prompt': st.linkPrompt = d; break;
      case 'ping': st.pings.push(d); break;
      case 'resync': return reloadSoon();
      default: return;
    }
    emit(type);
  }
  function connect() {
    if (closed) return;
    es = new EventSource(base + '/events' + seatQuery());
    let last = 0;   // the hub numbers the events of one connection from 1; anything at or below the last number seen is a replay and is dropped
    for (const t of EVENTS) es.addEventListener(t, (e) => { const n = Number(e.lastEventId) || 0; if (n && n <= last) return; if (n) last = n; let d = {}; try { d = JSON.parse(e.data); } catch { /* ignore */ } onEvent(t, d); });
    es.onopen = () => { last = 0; st.conn = 'live'; emit('conn'); };   // a new connection numbers from 1 again
    es.onerror = () => { retried = true; st.conn = 'reconnecting'; emit('conn'); };
  }
  return {
    st, load, scene, subscribe(f) { subs.add(f); return () => subs.delete(f); }, emit,
    start() { connect(); }, loadChat, loadInit, reload: load,
    close() { closed = true; if (es) es.close(); clearTimeout(timer); },
    // API helpers: the server answers; the stream (or a reload) updates the screen.
    call: (method, path, body) => request(method, base + path, body === undefined ? {} : { body }),
  };
}
