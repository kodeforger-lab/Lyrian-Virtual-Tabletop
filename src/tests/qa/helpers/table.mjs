// Fixtures for table (v0.2) tests: a live game with a GM, N ready players, a spectator and an outsider, plus an SSE reader.
import { signIn, uniq } from './client.mjs';

export async function tableAvailable(gm, gid) {
  const r = await gm.get(`/api/games/${gid}/table`);
  return r.status === 200;
}

export async function makeTable(srv, { players = 3 } = {}) {
  const gm = await signIn(srv.url, uniq('gm'));
  const game = (await gm.post('/api/games', { name: 'QA table ' + uniq() })).body.game;
  await gm.patch(`/api/games/${game.id}`, { vis: 'public', open: true, max: 8, spectate: 'open' });
  const ps = [];
  for (let i = 0; i < players; i++) {
    const c = await signIn(srv.url, uniq('pl' + i));
    const j = await c.post(`/api/games/${game.id}/join`, {});
    if (j.status >= 300) throw new Error('join failed ' + j.raw);
    const ch = (await c.post('/api/characters', { name: `QA Hero ${i}` })).body.character;
    await c.put(`/api/games/${game.id}/me/character`, { characterId: ch.id, saveMode: 'new' });
    await c.put(`/api/games/${game.id}/me/ready`, { ready: true });
    ps.push({ c, char: ch, name: c.me.displayName });
  }
  const spec = await signIn(srv.url, uniq('spec'));
  await spec.post(`/api/games/${game.id}/spectate`, {});
  const outsider = await signIn(srv.url, uniq('out'));
  await gm.post(`/api/games/${game.id}/session`, { action: 'start' });
  return { gm, game, gid: game.id, ps, spec, outsider, base: `/api/games/${game.id}/table` };
}

/** Opens the SSE stream with the client's cookies. events: parsed frames; raw: all bytes as text. */
export async function openSse(client, path, { lastEventId } = {}) {
  const ac = new AbortController();
  const headers = { cookie: client.cookieHeader(), accept: 'text/event-stream' };
  if (lastEventId) headers['last-event-id'] = lastEventId;
  const res = await fetch(client.base + path, { headers, signal: ac.signal });
  const out = { status: res.status, headers: res.headers, events: [], raw: '', closed: false, abort: () => ac.abort() };
  if (res.status !== 200) { out.raw = await res.text(); return out; }
  const dec = new TextDecoder();
  (async () => {
    try {
      let buf = '';
      for await (const chunk of res.body) {
        const t = dec.decode(chunk, { stream: true });
        out.raw += t; buf += t;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const frame = buf.slice(0, i); buf = buf.slice(i + 2);
          const f = { id: null, event: 'message', data: null };
          for (const line of frame.split('\n')) {
            if (line.startsWith('id:')) f.id = line.slice(3).trim();
            else if (line.startsWith('event:')) f.event = line.slice(6).trim();
            else if (line.startsWith('data:')) f.data = (f.data ? f.data + '\n' : '') + line.slice(5).trim();
          }
          if (f.data !== null) { try { f.json = JSON.parse(f.data); } catch { f.json = null; } out.events.push(f); }
        }
      }
    } catch { /* aborted */ }
    out.closed = true;
  })();
  return out;
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, ms = 3000, step = 50) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await sleep(step); } return null; }
