// Shared test harness: boots an isolated app (temp DB, random port, no background tick) and offers cookie-aware clients.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../server/app.js';

export async function startApp(opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvtt-'));
  const pub = path.join(dir, 'public');
  fs.mkdirSync(pub, { recursive: true });
  fs.writeFileSync(path.join(pub, 'index.html'), '<!doctype html><title>t</title><h1>app</h1>');
  fs.writeFileSync(path.join(pub, 'app.js'), 'console.log(1)');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'top secret');
  // The test suites sign in through the developer sign-in as the sample accounts. Only code can ask for those (v0.5.20); a normal start has neither.
  const app = await createApp({ dbFile: path.join(dir, 'test.db'), publicDir: pub, quiet: true, tickMs: 0, rateLimit: false, devAuth: true, samples: true, ...opts });
  await app.listen(0);
  const base = `http://127.0.0.1:${app.port}`;
  const stop = async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { app, base, dir, stop, client: (name) => new Client(base, name) };
}

export class Client {
  constructor(base, name) { this.base = base; this.name = name; this.cookie = null; this.csrf = null; this.user = null; }
  async raw(method, p, { body, headers = {}, rawBody, csrf = true } = {}) {
    const h = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (csrf && this.csrf && method !== 'GET' && !('x-csrf-token' in h)) h['x-csrf-token'] = this.csrf;
    let payload;
    if (rawBody !== undefined) payload = rawBody;
    else if (body !== undefined) { payload = JSON.stringify(body); h['content-type'] = h['content-type'] || 'application/json'; }
    const res = await fetch(this.base + p, { method, headers: h, body: payload });
    const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of sc) { const kv = c.split(';')[0]; if (kv.startsWith('lvtt_sid=')) this.cookie = kv.endsWith('=') ? null : kv; }
    let json = null; const text = await res.text();
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, body: json, text, headers: res.headers, setCookie: sc };
  }
  get(p, o) { return this.raw('GET', p, o); }
  post(p, body, o) { return this.raw('POST', p, { body: body ?? {}, ...o }); }
  put(p, body, o) { return this.raw('PUT', p, { body, ...o }); }
  patch(p, body, o) { return this.raw('PATCH', p, { body, ...o }); }
  del(p, o) { return this.raw('DELETE', p, o); }
  upload(purpose, buf, type = 'image/png') { return this.raw('POST', `/api/assets?purpose=${purpose}`, { rawBody: buf, headers: { 'content-type': type } }); }
  async signIn(name) {
    const r = await this.post('/api/auth/dev-signin', { displayName: name || this.name });
    if (r.status !== 200) throw new Error('sign-in failed: ' + r.text);
    this.csrf = r.body.user.csrf; this.user = r.body.user;
    return r.body.user;
  }
}

// A tiny valid PNG (1x1) and helpers for upload tests.
export const PNG_1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
export const unique = (p = 'T') => `${p}${Math.random().toString(36).slice(2, 8)}`;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, ms = 3000, step = 25) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await sleep(step); } return null; }

// Server-sent events reader. events: parsed frames {id,event,json}; raw: every byte received.
export async function openSse(client, p, headers = {}) {
  const ac = new AbortController();
  const res = await fetch(client.base + p, { headers: { cookie: client.cookie || '', accept: 'text/event-stream', ...headers }, signal: ac.signal });
  const out = { status: res.status, headers: res.headers, events: [], raw: '', closed: false, abort: () => ac.abort(), of: (type) => out.events.filter((e) => e.event === type) };
  if (res.status !== 200) { out.raw = await res.text(); out.closed = true; return out; }
  (async () => {
    const dec = new TextDecoder(); let buf = '';
    try {
      for await (const chunk of res.body) {
        const s = dec.decode(chunk, { stream: true }); out.raw += s; buf += s;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const frame = buf.slice(0, i); buf = buf.slice(i + 2);
          const f = { id: null, event: 'message', data: null };
          for (const line of frame.split('\n')) { if (line.startsWith('id:')) f.id = line.slice(3).trim(); else if (line.startsWith('event:')) f.event = line.slice(6).trim(); else if (line.startsWith('data:')) f.data = (f.data ? f.data + '\n' : '') + line.slice(5).trim(); }
          if (f.data !== null) { try { f.json = JSON.parse(f.data); } catch { f.json = null; } out.events.push(f); }
        }
      }
    } catch { /* aborted */ }
    out.closed = true;
  })();
  return out;
}

// A live table: GM, N players (each with a character, ready), a spectator and an outsider; session started.
export async function makeTable(t, { players = 2, charExtra = {}, start = true } = {}) {
  const mk = async (p) => { const c = t.client(); await c.signIn(unique(p)); return c; };
  const gm = await mk('Gm');
  const game = (await gm.post('/api/games', { name: 'Table ' + unique('') })).body.game;
  await gm.patch(`/api/games/${game.id}`, { vis: 'public', open: true, max: 8, spectate: 'open' });
  const ps = [];
  for (let i = 0; i < players; i++) {
    const c = await mk('Pl' + i);
    await c.post(`/api/games/${game.id}/join`, {});
    const ch = (await c.post('/api/characters', { name: `Hero ${i}${unique('')}`, main: { Power: 3, Focus: 3, Agility: 3, Toughness: 3 }, ...(i === 0 ? charExtra : {}) })).body.character;
    await c.put(`/api/games/${game.id}/me/character`, { characterId: ch.id, saveMode: 'new' });
    await c.put(`/api/games/${game.id}/me/ready`, { ready: true });
    ps.push({ c, char: ch, name: c.user.displayName });
  }
  const spec = await mk('Sp'); await spec.post(`/api/games/${game.id}/spectate`, {});
  const outsider = await mk('Out');
  if (start) await gm.post(`/api/games/${game.id}/session`, { action: 'start' });
  const base = `/api/games/${game.id}/table`;
  const snap = (await gm.get(base)).body;
  return { gm, game, gid: game.id, ps, spec, outsider, base, sid: snap.live[0] };
}
