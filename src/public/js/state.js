// state.js: a tiny observable store for cross-page things only (session, site data, theme, network state).
// Page-local data stays inside the page module.
import { LS } from './config.js';

const data = {
  play: null,            // { label, href, live } state-aware Play button
  session: null,          // { user, csrf, version, devSignin } once loaded
  site: { banner: null, footer: null, slots: {}, version: '' },
  net: 'ok',              // ok | offline | error
  theme: LS.get('theme') || 'dark',
  textSize: LS.get('ts') || 'normal',
  sound: LS.get('sound') === '1',
  cookieOk: LS.get('cookie') === '1',
  notes: [],
  unread: 0,
  route: { name: 'home', params: {}, query: {} },
};
const subs = new Set();
export const state = {
  get: (k) => data[k],
  all: () => data,
  set(patch) {
    const changed = [];
    for (const k of Object.keys(patch)) if (data[k] !== patch[k]) { data[k] = patch[k]; changed.push(k); }
    if (changed.length) subs.forEach((fn) => { try { fn(changed, data); } catch (e) { console.error(e); } });
  },
  subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
};
export const user = () => (data.session && data.session.user) || null;
export const signedIn = () => !!user();
export const staffRole = () => (user() && user().staff) || null;
export const isStaff = () => !!staffRole();
export const isAdmin = () => staffRole() === 'admin';
export const can = (cap) => { const u = user(); return !!(u && u.caps && u.caps.includes(cap)); };

export function applyTheme(m) {
  const mode = ['dark', 'light', 'system'].includes(m) ? m : 'dark';
  LS.set('theme', mode);
  const eff = mode === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : mode;
  document.documentElement.dataset.theme = eff;
  state.set({ theme: mode });
}
export function applyFlow() { document.documentElement.dataset.flow = LS.get('flow') || 'hearth'; if (!document.documentElement.dataset.motion) document.documentElement.dataset.motion = 'auto'; }
export function applyTextSize(s) {
  const v = ['normal', 'large', 'xl'].includes(s) ? s : 'normal';
  LS.set('ts', v);
  document.documentElement.dataset.textsize = { normal: 'standard', large: 'large', xl: 'xlarge' }[v];
  state.set({ textSize: v });
}
