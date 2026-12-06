// A stand-in for Angel's Sword's open data feed, built from the copy of the pack that ships with the app. No test ever contacts the real servers.
// The pack's clean/ files are the feed's raw answers plus plain-text twins, so putting the feed's raw answers back is exact:
// drop every field ending in "Text" (no raw record has one) and put the untrimmed name back from nameOriginal.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SHIPPED = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server', 'data', 'official', '0.13.3');
const rd = (rel) => JSON.parse(fs.readFileSync(path.join(SHIPPED, rel), 'utf8'));

export function rawFromClean(v) {
  if (Array.isArray(v)) return v.map(rawFromClean);
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === 'nameOriginal' || k.endsWith('Text')) continue;
      out[k] = k === 'name' && 'nameOriginal' in v ? v.nameOriginal : rawFromClean(x);
    }
    return out;
  }
  return v;
}

const LISTS = { classes: 'classes', 'key-abilities': 'key_abilities', 'true-abilities': 'true_abilities', items: 'items', monsters: 'monsters', 'monsters-abilities': 'monster_abilities', 'monsters-abilities-lists': 'monster_ability_lists', 'monsters-active-actions': 'monster_active_actions', 'monsters-active-actions-lists': 'monster_active_action_lists', 'primary-races': 'primary_races', ancestries: 'ancestries', breakthroughs: 'breakthroughs', keywords: 'keywords', rulebook: 'rulebook', 'settings-guide': 'settings_guide', 'patch-notes': 'patch_notes' };
const DETAILS = { class: ['class_details', 'classId', 'classes'], item: ['item_details', 'itemId', 'items'], monster: ['monster_details', 'monsterId', 'monsters'], 'primary-race': ['primary_race_details', 'primaryRaceId', 'primary_races'], ancestry: ['ancestry_details', 'ancestryId', 'ancestries'] };

// version: what the feed reports as latest and serves under. edit(data): change the records before they are served.
// failWhen(url, n): return true to make that request answer HTTP 500. gate: a promise every request waits for (to hold a roll-in open).
export function makeFeed({ version = '0.13.4', edit = null, failWhen = () => false, gate = null, status = 200 } = {}) {
  const data = {};
  for (const f of fs.readdirSync(path.join(SHIPPED, 'clean'))) data[f.replace(/\.json$/, '')] = rawFromClean(rd('clean/' + f));
  if (edit) edit(data);
  const feed = { asked: [], inflight: 0, maxInflight: 0, version, data, userAgents: new Set() };
  const byIndex = {};
  for (const [ep, [det, , list]] of Object.entries(DETAILS)) byIndex[ep] = new Map((data[det] || []).map((r) => [r.indexId, r]));
  feed.fetch = async (url, init = {}) => {
    feed.asked.push(String(url)); feed.userAgents.add((init.headers || {})['User-Agent']);
    feed.inflight++; feed.maxInflight = Math.max(feed.maxInflight, feed.inflight);
    try {
      if (gate) await gate;
      await new Promise((r) => setImmediate(r));
      if (failWhen(String(url), feed.asked.length)) return new Response('server error', { status: 500 });
      if (status !== 200) return new Response('x', { status });
      const u = new URL(url); const p = decodeURIComponent(u.pathname);
      const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
      if (p === '/api/ttrpg/version/latest') return json({ versionNumber: version, versionId: 'v-' + version, name: version });
      if (p === '/api/ttrpg/version/list') return json(data.versions);
      if (p.startsWith('/characterbuilder/data/')) { const fn = p.split('/').pop(); const file = path.join(SHIPPED, 'extras', fn); return fs.existsSync(file) ? new Response(fs.readFileSync(file), { status: 200 }) : new Response('nope', { status: 404 }); }
      const parts = p.replace('/api/ttrpg/', '').split('/');
      if (parts[0] !== version) return new Response('nope', { status: 404 });
      if (parts.length === 2 && LISTS[parts[1]]) return json(data[LISTS[parts[1]]]);
      if (parts.length === 3 && DETAILS[parts[1]]) {
        const [, idField, list] = DETAILS[parts[1]];
        const row = (data[list] || []).find((r) => r[idField] === parts[2]);
        const rec = row && byIndex[parts[1]].get(row.indexId);
        return rec ? json(rec) : new Response('nope', { status: 404 });
      }
      return new Response('nope', { status: 404 });
    } finally { feed.inflight--; }
  };
  return feed;
}

// The usual change for a new version: one ability's wording changes and one new item appears. Returns the names so tests can look for them.
export const NEW_ITEM = 'Stub Lantern of Testing';
export function bump(data, abilityName = 'Warning Shot') {
  const a = data.true_abilities.find((x) => x.name.trim() === abilityName);
  a.description = (a.description || '') + '<p>Updated wording for the stand-in feed.</p>';
  const idx = '99999999-9999-4999-8999-999999999999';
  data.items.push({ id: 'x1', indexId: idx, itemId: 'stub-lantern', name: NEW_ITEM, type: 'Gear', subType: '', cost: '10' });
  data.item_details.push({ id: 'x1', indexId: idx, name: NEW_ITEM, description: '<p>A lantern that only exists in tests.</p>', type: 'Gear', subType: '', cost: '10' });
  return { ability: abilityName, item: NEW_ITEM };
}
