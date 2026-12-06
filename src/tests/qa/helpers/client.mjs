// Tiny cookie-jar HTTP client over fetch. One Client = one browser session (or none = guest).
export class Client {
  constructor(base) { this.base = base; this.jar = new Map(); this.csrf = null; this.noCsrf = false; }
  cookieHeader() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '); }
  rememberCookies(res) {
    const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of sc) {
      const [pair] = c.split(';'); const i = pair.indexOf('=');
      const k = pair.slice(0, i).trim(), v = pair.slice(i + 1).trim();
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(c) || v === '') this.jar.delete(k); else this.jar.set(k, v);
    }
    return sc;
  }
  /** returns {status, headers, body (parsed JSON or text), raw, setCookie[]} */
  async req(method, path, { body, headers = {}, raw, redirect = 'manual', noCookie = false, timeoutMs = 10000 } = {}) {
    const h = { ...headers };
    let data = raw;
    if (body !== undefined) { data = JSON.stringify(body); h['content-type'] ||= 'application/json'; }
    if (!noCookie && this.jar.size) h.cookie = this.cookieHeader();
    if (this.csrf && method !== 'GET' && method !== 'HEAD' && !this.noCsrf) h['x-csrf-token'] ||= this.csrf;
    const res = await fetch(this.base + path, { method, headers: h, body: data, redirect, signal: AbortSignal.timeout(timeoutMs) });
    const setCookie = this.rememberCookies(res);
    const text = await res.text();
    let parsed = text;
    try { parsed = JSON.parse(text); } catch {}
    return { status: res.status, headers: res.headers, body: parsed, raw: text, setCookie };
  }
  get(p, o) { return this.req('GET', p, o); }
  post(p, body, o = {}) { return this.req('POST', p, { ...o, body }); }
  put(p, body, o = {}) { return this.req('PUT', p, { ...o, body }); }
  patch(p, body, o = {}) { return this.req('PATCH', p, { ...o, body }); }
  del(p, o) { return this.req('DELETE', p, o); }
}

/** Sign-in adapter (contract: docs/API.md 3). Dev sign-in creates the account on first use. Staff come from the seeded roster
 *  (Mara = admin; Dev, Sol = moderators), never from a client-chosen role. Sends X-CSRF-Token on mutating calls. */
export async function signIn(base, displayName) {
  const c = new Client(base);
  const r = await c.post('/api/auth/dev-signin', { displayName });
  if (r.status >= 300) throw new Error(`dev sign-in failed ${r.status}: ${r.raw.slice(0, 200)}`);
  c.me = r.body && r.body.user;
  await refreshSession(c);
  return c;
}
export async function refreshSession(c) {
  const s = await c.get('/api/me');
  if (s.status === 200 && s.body && s.body.user) { c.csrf = s.body.user.csrf || null; c.me = s.body.user; }
  return s;
}
let _n = 0;
export const uniq = (p = 'qa') => `${p}-${Date.now().toString(36)}${(_n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
export const SEED = { admin: 'Mara', mods: ['Dev', 'Sol'], players: ['Rook', 'Velka', 'Isolde', 'Thane', 'Ilya', 'Bram', 'Marn'] };
