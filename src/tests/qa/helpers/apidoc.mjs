// Parses docs/API.md tables into endpoint records so the authz matrix and fuzzers follow the contract automatically.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './server.mjs';

const LEVEL = { guest: 0, user: 1, member: 2, spectator: 2, gm: 3, staff: 4, mod: 4, admin: 5 };
export const levelOf = (l) => LEVEL[l] ?? null;

export function parseApi() {
  const md = readFileSync(join(ROOT, 'docs', 'API.md'), 'utf8').split('\n');
  const out = [];
  let section = '', secTag = null;
  for (const line of md) {
    const h = line.match(/^## (\d+)\.?\s+(.*)$/);
    if (h) { section = h[1]; secTag = /\[0\.2\]/.test(h[2]) ? '0.2' : /\[0\.1/.test(h[2]) ? '0.1' : null; continue; }
    if (!line.startsWith('|') || /^\|\s*-/.test(line) || /^\|\s*Method/.test(line) || /^\|\s*Label/.test(line)) continue;
    const cells = line.replace(/\\\|/g, '\u0001').split('|').slice(1, -1).map((c) => c.replace(/\u0001/g, '|').trim());
    if (cells.length < 2) continue;
    const eps = [...cells[0].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    if (!eps.length) continue;
    const tagM = cells[0].match(/\[(0\.\d)\]/g);
    const tag = tagM ? tagM[tagM.length - 1].slice(1, -1) : secTag || '0.1';
    const access = cells[1].replace(/\(.*?\)/g, '').split(/[\/,]|\bor\b/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    const recs = [];
    for (const raw of eps) {
      if (raw.includes('...')) continue;
      const m = raw.match(/^([A-Z\/]+)\s+(\S+)/);
      if (!m) continue;
      let path = m[2].replace(/\\/g, '');
      if (path.startsWith('/table')) path = '/api/games/:id' + path;
      if (!path.startsWith('/api')) continue;
      // expand "publish|retire|restore" alternatives
      const alts = path.includes('|') ? path.split('/').map((seg) => seg.split('|')) : null;
      let paths = [path];
      if (alts) { paths = ['']; for (const seg of alts) { const next = []; for (const p of paths) for (const a of seg) next.push(p + '/' + a); paths = next; } paths = paths.map((p) => p.replace(/^\//, '')); }
      for (const p of paths) for (const method of m[1].split('/')) recs.push({ method, path: p, tag, section, row: cells[0].slice(0, 80) });
    }
    // access: positional when counts match, otherwise the shared label set
    const positional = access.length === eps.filter((e) => !e.includes('...')).length;
    recs.forEach((r, i) => { r.access = positional && access[i] ? [access[i]] : access; r.positional = positional; });
    out.push(...recs);
  }
  return out;
}

/** The strictest role floor we can assert for denial tests; null when guests are allowed or the cell is ambiguous. */
export function floor(r) {
  const lv = r.access.map(levelOf).filter((x) => x !== null);
  if (!lv.length) return null;
  const min = Math.min(...lv);
  return min;
}
const DUMMY = { id: 'gam_0000000000', sid: 'scn_0000000000', mid: '0', tid: 'tok_0000000000', userId: 'usr_0000000000', key: 'home', version: '1', rid: 'req_0000000000', postId: 'pst_0000000000', cid: 'chr_0000000000', gid: 'grp_0000000000', zid: 'zon_0000000000', vid: 'sav_0000000000', idx: '0', name: 'x', provider: 'google', page: 'home' };
export const fill = (path, ids = {}) => path.replace(/:(\w+)/g, (_, k) => ids[k] ?? DUMMY[k] ?? 'x_0000000000');
