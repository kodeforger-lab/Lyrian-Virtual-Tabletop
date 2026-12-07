// v0.5.23: the owner's art packs. Five illustrated table banners beside the eight colour ones, and bundled pictures for the home page's
// slots that show only while staff have published nothing there and have not cleared the slot on purpose.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApp, unique, PNG_1x1 } from './helpers.js';
import { ART_BANNERS, COLOR_BANNERS, PRESET_BANNER_IDS, SLOT_FALLBACKS, artBannerUrl, artBannerThumb } from '../../public/js/rules/banners.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public');
let t; let admin; let editor;
before(async () => { t = await startApp(); admin = t.client(); await admin.signIn('Mara'); editor = t.client(); await editor.signIn('Sol'); });
after(async () => { await t.stop(); });
const slotOf = async (c, id) => (await c.get('/api/slots')).body.slots.find((s) => s.id === id);
const siteSlot = async (c, id, q = '') => { const s = (await c.get('/api/site' + q)).body.slots; return (Array.isArray(s) ? s.find((x) => x.id === id) : s[id]); };

test('every bundled picture is a real WebP file of this site, within the size the packs promise, and nothing points anywhere else', () => {
  const webp = (rel, maxKb) => { const f = path.join(PUBLIC, rel); assert.ok(fs.existsSync(f), rel); const b = fs.readFileSync(f); assert.equal(b.subarray(0, 4).toString('latin1'), 'RIFF', rel); assert.equal(b.subarray(8, 12).toString('latin1'), 'WEBP', rel); assert.ok(b.length <= maxKb * 1024, `${rel} is ${Math.round(b.length / 1024)} KiB`); };
  assert.deepEqual(ART_BANNERS.map((b) => b.id), ['mirane-steamwatch', 'stonane-ridgewatch', 'maple-hill-ruins', 'swallowfield-harvest', 'mothergreen-night-departure'], 'Mirane Steamwatch first');
  for (const b of ART_BANNERS) { assert.match(artBannerUrl(b.id), /^\/art\/banners\/[a-z-]+\.webp$/); webp(artBannerUrl(b.id), 300); webp(artBannerThumb(b.id), 24); assert.ok(b.name && b.mood && b.x >= 0 && b.x <= 100 && b.y >= 0 && b.y <= 100); }
  assert.deepEqual(COLOR_BANNERS, ['marsh', 'cavern', 'coast', 'ice', 'ruins', 'forest', 'desert', 'night'], 'the colour banners keep their ids');
  assert.equal(new Set(PRESET_BANNER_IDS).size, 13);
  assert.deepEqual(Object.keys(SLOT_FALLBACKS).sort(), ['home-a', 'home-b', 'home-c', 'home-hero', 'home-hero-in']);
  webp(SLOT_FALLBACKS['home-hero'].url, 260); webp(SLOT_FALLBACKS['home-hero-in'].url, 120); for (const k of ['home-a', 'home-b', 'home-c']) webp(SLOT_FALLBACKS[k].url, 80);
  for (const f of Object.values(SLOT_FALLBACKS)) assert.match(f.url, /^\/art\/home\/[a-z-]+\.webp$/);
});

test('the pictures are served by the site itself', async () => {
  const real = await startApp({ publicDir: PUBLIC }); const t = real;   // the test helper's own public folder is empty
  try {
  for (const u of [artBannerUrl('mirane-steamwatch'), artBannerThumb('maple-hill-ruins'), SLOT_FALLBACKS['home-hero'].url, SLOT_FALLBACKS['home-hero-in'].url, SLOT_FALLBACKS['home-b'].url]) {
    const r = await fetch(t.base + u); assert.equal(r.status, 200, u); assert.equal(r.headers.get('content-type'), 'image/webp'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  }
  const out = await fetch(t.base + '/art/banners/%2e%2e/%2e%2e/%2e%2e/server/app.js'); assert.ok(out.status !== 200 || !(await out.text()).includes('createApp'), 'no way out of the public folder');
  } finally { await real.stop(); }
});

test('a GM saves an illustrated banner by its id; a player cannot; unknown ids and extra fields are refused; colour banners still work', async () => {
  const gm = t.client(); await gm.signIn(unique('ArtGm')); const pl = t.client(); await pl.signIn(unique('ArtPl'));
  const g = (await gm.post('/api/games', { name: unique('Art Table') })).body.game; assert.deepEqual(g.banner, { kind: 'preset', preset: 'forest' }, 'a new table starts as it always did');
  for (const b of ART_BANNERS) { const r = await gm.patch(`/api/games/${g.id}`, { banner: { kind: 'preset', preset: b.id } }); assert.equal(r.status, 200, r.text); assert.deepEqual(r.body.game.banner, { kind: 'preset', preset: b.id }); }
  assert.deepEqual((await gm.get(`/api/games/${g.id}`)).body.game.banner, { kind: 'preset', preset: 'mothergreen-night-departure' }, 'kept after a reload');
  for (const bad of [{ kind: 'preset', preset: 'made-up-banner' }, { kind: 'preset', preset: '../hero-guest' }, { kind: 'preset', preset: 'mirane-steamwatch', url: 'https://example.com/x.webp' }, { kind: 'preset' }]) assert.equal((await gm.patch(`/api/games/${g.id}`, { banner: bad })).status, 400, JSON.stringify(bad));
  assert.ok([403, 404].includes((await pl.patch(`/api/games/${g.id}`, { banner: { kind: 'preset', preset: 'mirane-steamwatch' } })).status)); assert.equal((await t.client().patch(`/api/games/${g.id}`, { banner: { kind: 'preset', preset: 'mirane-steamwatch' } })).status, 401);
  assert.equal((await gm.patch(`/api/games/${g.id}`, { banner: { kind: 'preset', preset: 'night' } })).body.game.banner.preset, 'night');
});

test('a home page slot shows its bundled picture until staff publish their own; the published one always wins', async () => {
  const fresh = await startApp();
  try {
    const a = fresh.client(); await a.signIn('Mara'); const guest = fresh.client();
    for (const id of Object.keys(SLOT_FALLBACKS)) { const s = await siteSlot(guest, id); assert.equal(s.live, null, id); assert.deepEqual(s.fallback, { ...SLOT_FALLBACKS[id], bundled: true }, id); }
    assert.equal((await siteSlot(guest, 'games-head')).fallback, null, 'a slot with no bundled picture has none');
    assert.equal((await slotOf(a, 'home-hero-in')).name, 'Home banner, signed in'); assert.equal((await slotOf(guest, 'home-hero')).plain, undefined, 'staff-only detail');
    // a draft is seen only in an explicit preview, and never replaces the bundled picture for visitors
    const up = await a.upload('slot', PNG_1x1); const img = { assetId: up.body.asset.id, x: 50, y: 50, z: 100, nw: 1, nh: 1, alt: '' };
    assert.equal((await a.put('/api/slots/home-hero/draft', img)).status, 200);
    assert.ok((await siteSlot(guest, 'home-hero')).fallback, 'the draft is not live'); assert.equal((await siteSlot(guest, 'home-hero')).live, null);
    // published: the bundled picture is no longer offered at all
    assert.equal((await a.post('/api/slots/home-hero/publish', {})).status, 200);
    const live = await siteSlot(guest, 'home-hero'); assert.equal(live.live.assetId, up.body.asset.id); assert.equal(live.fallback, null);
    assert.ok((await siteSlot(guest, 'home-hero-in')).fallback, 'the other slots are untouched');
  } finally { await fresh.stop(); }
});

test('a slot staff clear on purpose stays plain; only an Admin clears it or brings the bundled picture back, and never over a published one', async () => {
  const fresh = await startApp();
  try {
    const a = fresh.client(); await a.signIn('Mara'); const e = fresh.client(); await e.signIn('Sol'); const guest = fresh.client(); const pl = fresh.client(); await pl.signIn(unique('SlotPl'));
    for (const c of [guest, pl, e]) assert.ok([401, 403].includes((await c.raw('DELETE', '/api/slots/home-a')).status));
    assert.equal((await a.raw('DELETE', '/api/slots/home-a')).status, 200);
    assert.equal((await siteSlot(guest, 'home-a')).fallback, null, 'plain, not the bundled picture'); assert.equal((await slotOf(a, 'home-a')).plain, true); assert.equal((await slotOf(a, 'home-a')).hasBundled, true);
    for (const c of [guest, pl, e]) assert.ok([401, 403].includes((await c.post('/api/slots/home-a/bundled', {})).status));
    assert.equal((await a.post('/api/slots/home-a/bundled', {})).status, 200); assert.ok((await siteSlot(guest, 'home-a')).fallback);
    assert.equal((await a.post('/api/slots/games-head/bundled', {})).status, 409); assert.equal((await a.post('/api/slots/nope/bundled', {})).status, 404);
    // publish, then remove: plain. Bringing the bundled one back is refused while a picture is published.
    const up = await a.upload('slot', PNG_1x1); await a.put('/api/slots/home-b/draft', { assetId: up.body.asset.id, x: 50, y: 50, z: 100, nw: 1, nh: 1, alt: '' }); await a.post('/api/slots/home-b/publish', {});
    const has = await a.post('/api/slots/home-b/bundled', {}); assert.equal(has.status, 409); assert.equal(has.body.error.code, 'has_live');
    await a.raw('DELETE', '/api/slots/home-b'); const gone = await siteSlot(guest, 'home-b'); assert.equal(gone.live, null); assert.equal(gone.fallback, null, 'an intentional removal does not bring an image back');
    // publishing again clears the "plain" choice, so a later version's fallback rule starts fresh
    await a.put('/api/slots/home-b/draft', { assetId: up.body.asset.id, x: 50, y: 50, z: 100, nw: 1, nh: 1, alt: '' }); await a.post('/api/slots/home-b/publish', {}); assert.equal((await slotOf(a, 'home-b')).plain, false);
    assert.equal(fresh.app.db.get("SELECT COUNT(*) AS n FROM audit WHERE action = 'Published media' AND detail LIKE '%bundled picture shown again'").n, 1);
  } finally { await fresh.stop(); }
});
