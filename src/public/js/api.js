// api.js: the only module that talks to the server. Cookie auth (HttpOnly session cookie, same origin),
// typed errors, timeouts, and an offline state that the shell shows as a banner with a Retry button.
// All endpoint strings live here, so a contract change touches one file.
import { state } from './state.js';
import { errCopy } from './copy.js';
import { seatToken, dropSeat } from './testseat.js';

export class ApiError extends Error {
  constructor({ status = 0, code = 'error', message = 'Something went wrong.', fields = null, offline = false }) {
    super(message);
    this.name = 'ApiError';
    this.status = status; this.code = code; this.fields = fields; this.offline = offline;
  }
  get unauthorized() { return this.status === 401; }
  get forbidden() { return this.status === 403; }
  get notFound() { return this.status === 404; }
  get invalid() { return this.status === 400 || this.status === 422; }
  get conflict() { return this.status === 409; }
  get limited() { return this.status === 429; }
}

const TIMEOUT_MS = 15000;
let csrf = null;
export const setCsrf = (t) => { csrf = t || null; };

function qs(q) {
  if (!q) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') p.set(k, v);
  const s = p.toString();
  return s ? '?' + s : '';
}

export async function request(method, path, { body, query, raw, headers, timeout = TIMEOUT_MS, signal } = {}) {
  const url = path + qs(query);
  const h = Object.assign({ Accept: 'application/json' }, headers || {});
  let payload;
  if (body !== undefined) {
    if (body instanceof Blob || body instanceof ArrayBuffer) payload = body;
    else { payload = JSON.stringify(body); h['Content-Type'] = 'application/json'; }
  }
  if (method !== 'GET' && csrf) h['X-CSRF-Token'] = csrf;
  // Dev Tools test seat: this tab acts as its seat. Dev Tools itself always talks as the real signed-in account.
  const seat = path.startsWith('/api/dev/test-mode') ? null : seatToken();
  if (seat) h['X-Test-Seat'] = seat;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  if (signal) signal.addEventListener('abort', () => ctl.abort(), { once: true });
  let res;
  try {
    res = await fetch(url, { method, headers: h, body: payload, credentials: 'same-origin', signal: ctl.signal });
  } catch (e) {
    clearTimeout(timer);
    if (signal && signal.aborted) throw new ApiError({ code: 'aborted', message: 'Cancelled.', offline: false });
    state.set({ net: 'offline' });
    throw new ApiError({ code: 'offline', offline: true, message: errCopy('offline') });
  }
  clearTimeout(timer);
  if (state.get('net') !== 'ok') state.set({ net: 'ok' });
  if (seat && res.status === 401) { dropSeat(); location.reload(); }   // the seat ended (Exit Test Mode or sign-out): back to the real view
  if (raw) return res;
  let data = null;
  const ct = res.headers.get('content-type') || '';
  if (res.status !== 204) {
    try { data = ct.includes('json') ? await res.json() : await res.text(); } catch { data = null; }
  }
  if (!res.ok) {
    const e = (data && data.error) || {};
    if (res.status >= 500) state.set({ net: 'error' });
    throw new ApiError({ status: res.status, code: e.code || 'http_' + res.status, message: errCopy(e.code || (res.status >= 500 ? 'internal' : ''), e.message || res.statusText), fields: e.details || null });
  }
  return data;
}
const get = (p, query, o) => request('GET', p, { query, ...o });
const post = (p, body, o) => request('POST', p, { body: body ?? {}, ...o });
const put = (p, body, o) => request('PUT', p, { body: body ?? {}, ...o });
const patch = (p, body, o) => request('PATCH', p, { body: body ?? {}, ...o });
const del = (p, body, o) => request('DELETE', p, body === undefined ? o : { body, ...o });

const E = encodeURIComponent;
export const api = {
  health: () => get('/api/health'),
  // session and shell
  me: () => get('/api/me'),
  site: () => get('/api/site'),
  signInDev: (displayName) => post('/api/auth/dev-signin', { displayName }),
  // v0.5.20: real accounts. signInDev above exists only in a test start.
  signUp: (displayName, password) => post('/api/auth/signup', { displayName, password }),
  signInPassword: (displayName, password) => post('/api/auth/signin', { displayName, password }),
  changePassword: (current, next) => post('/api/account/password', current ? { current, next } : { next }),
  claimAdmin: (code) => post('/api/auth/claim-admin', { code }),
  // v0.5.21: a forgotten password
  resetPassword: (displayName, code, password) => post('/api/auth/reset', { displayName, code, password }),
  newRecoveryCode: (current) => post('/api/account/recovery-code', current ? { current } : {}),
  makeResetCode: (name) => post('/api/staff/reset-code', { name }),
  // v0.5.22: link or unlink Google or Discord on the signed-in account
  linkStart: (provider) => post('/api/account/link/' + E(provider)),
  unlink: (provider) => del('/api/account/link/' + E(provider)),
  signOut: () => post('/api/auth/signout'),
  signOutOthers: () => post('/api/auth/signout-others'),
  account: () => get('/api/account'),
  patchAccount: (b) => patch('/api/account', b),
  exportAccount: () => get('/api/account/export'),
  clearAccount: () => post('/api/account/clear-data', { confirm: true }),
  deleteAccount: () => del('/api/account', { confirm: true }),
  savePrefs: (b) => put('/api/me/prefs', b),
  notifications: () => get('/api/notifications'),
  readNote: (id) => post('/api/notifications/' + E(id) + '/read'),
  readAllNotes: () => post('/api/notifications/read-all'),
  // pages
  page: (key, preview) => get('/api/pages/' + E(key), preview ? { preview: 1 } : undefined),
  // games
  games: (q) => get('/api/games', q),
  game: (id) => get('/api/games/' + E(id)),
  createGame: (name) => post('/api/games', { name }),
  patchGame: (id, b) => patch('/api/games/' + E(id), b),
  joinGame: (id) => post('/api/games/' + E(id) + '/join'),
  leaveGame: (id, characterSave) => post('/api/games/' + E(id) + '/leave', characterSave ? { characterSave } : {}),
  joinByCode: (code) => post('/api/games/join-by-code', { code }),
  invitations: () => get('/api/invitations'),
  answerInvite: (id, accept) => post('/api/invitations/' + E(id) + '/' + (accept ? 'accept' : 'decline')),
  spectate: (id) => post('/api/games/' + E(id) + '/spectate'),
  // reference
  rulebook: () => get('/api/rulebook'),
  compendium: (q) => get('/api/compendium', q),
  search: (q) => get('/api/search', { q }),
  // community
  support: (b) => post('/api/support', b),
  mySupport: () => get('/api/support/mine'),
  report: (b) => post('/api/reports', b),
  lfg: () => get('/api/lfg'),
  postLfg: (b) => post('/api/lfg', b),
  removeLfg: (id) => del('/api/lfg/' + E(id)),
  // generic escape hatch for the pages added in v0.2
  get, post, put, patch, del,
  enc: E,
  upload: (purpose, blob) => post('/api/assets', blob, { query: { purpose }, timeout: 60000 }),
};
