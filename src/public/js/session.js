// session.js: loads who is signed in and the site-wide shell data in one call (GET /api/site). The session itself is an
// HttpOnly cookie the browser holds; nothing secret is read or stored here. The csrf value is kept in memory only.
import { signedIn } from './state.js';
import { api, setCsrf } from './api.js';
import { state } from './state.js';

export async function refreshAll() {
  const s = await api.site();
  const me = s.me || null;
  setCsrf(me && me.csrf);
  const slots = {};
  for (const sl of s.slots || []) slots[sl.id] = sl;
  state.set({
    session: { user: me, devAuth: !!s.devAuth, signIn: s.signIn || {}, apiVersion: s.apiVersion },
    site: { banner: s.banner || null, footer: s.footer || null, slots, links: s.links || [], icons: s.icons || [], version: s.apiVersion || '', appVersion: s.appVersion || '', build: s.build || '', nav: s.nav || null, customPages: s.customPages || [] }, // v0.3.11: nav (site menu), customPages
    unread: s.unread || 0,
    notes: [],
  });
  return s;
}
export async function loadNotes() {
  if (!state.get('session') || !state.get('session').user) return [];
  try { const n = await api.notifications(); state.set({ notes: n.notifications || [], unread: n.unread || 0 }); return n.notifications || []; } catch { return []; }
}

/** State-aware Play button (UX-P03). Computed from my games until GET /api/me/next is served. */
export async function refreshPlay() {
  if (!signedIn()) { if (state.get('play')) state.set({ play: null }); return; }
  try {
    const r = await api.games({ mine: 1, limit: 50 });
    const mine = (r.games || []).filter((g) => g.me && g.me.role !== 'spectator');
    const live = mine.find((g) => g.session === 'on' && g.me.ready) || mine.find((g) => g.session === 'on' && g.me.role === 'gm');
    const id = (g) => encodeURIComponent(g.id);
    let p;
    if (live) p = { label: live.me.role === 'gm' ? 'Go to the table' : 'Enter the table', href: 'table.html?game=' + id(live), live: true, game: live.id };
    else { const last = mine.find((g) => g.last) || mine[0]; p = last ? { label: 'Open game room', href: '#/room/' + id(last), live: false, game: last.id } : { label: 'Find a table', href: '#/games', live: false }; }
    const old = state.get('play');
    if (!old || old.label !== p.label || old.href !== p.href) state.set({ play: p });
  } catch { /* the offline bar already says so */ }
}
