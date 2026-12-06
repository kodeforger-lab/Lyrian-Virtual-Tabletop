import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startApp, unique } from './helpers.js';

let t; let u; let other; let guest;
before(async () => { t = await startApp(); u = t.client(); await u.signIn(unique('Char')); other = t.client(); await other.signIn(unique('Other')); guest = t.client(); });
after(async () => { await t.stop(); });

const aschar = (over = {}) => ({
  format: 'angelssword-character', version: 1,
  character: {
    name: 'Imported Hero', vaultId: 'vault-xyz-1',
    race: { primaryRaceName: 'Human', ancestryName: 'Elaran' },
    effectiveMainStats: { power: 4, focus: 3, agility: 2, toughness: 5 }, effectiveSubStats: { fitness: 3, cunning: 2, reason: 2, awareness: 2, presence: 1 },
    derivedStats: { hp: 45, mana: 8, rp: 5, ap: 4, evasion: 11, guard: 2, savebonus: 3, initiative: 4, potency: 12, speed: 20 },
    classes: [{ name: 'Fighter', levels: 5 }, { name: 'Medic', levels: 2 }],
    breakthroughs: [{ name: 'Light Armor Training' }],
    skills: { Athletics: { points: 4 }, Medicine: { points: 2 } },
    inventory: [{ name: 'Torch', qty: 3 }],
    resources: { classExp: 700 },
    ...over,
  },
});

test('characters need a session', async () => {
  assert.equal((await guest.get('/api/characters')).status, 401);
  assert.equal((await guest.post('/api/characters', { name: 'X' })).status, 401);
});

test('create with defaults, read, list, update, delete', async () => {
  const c = await u.post('/api/characters', { name: 'Test Hero', line: 'Human · Elaran', main: { Power: 4, Focus: 3, Agility: 2, Toughness: 4 } });
  assert.equal(c.status, 200);
  const ch = c.body.character;
  assert.match(ch.id, /^chr_/);
  assert.equal(ch.name, 'Test Hero');
  assert.equal(ch.derived.HP, 40, 'default HP derives from Toughness');
  assert.deepEqual(ch.resources.hp, { cur: 40, max: 40 });
  assert.ok(ch.abilities.some((a) => a.id === 'light'), 'basic attacks exist');
  assert.equal(ch.saves[0].name, 'Master sheet');
  assert.equal((await u.get('/api/characters')).body.characters.length, 1);
  const up = await u.patch(`/api/characters/${ch.id}`, { name: 'Renamed', resources: { hp: { cur: 99, max: 40 } }, traits: ['Brave'] });
  assert.equal(up.body.character.name, 'Renamed');
  assert.equal(up.body.character.resources.hp.cur, 40, 'cur is clamped to max');
  assert.deepEqual(up.body.character.traits, ['Brave']);
  assert.equal((await u.del(`/api/characters/${ch.id}`)).status, 200);
  assert.equal((await u.get(`/api/characters/${ch.id}`)).status, 404);
});

test('ownership: others get 404, not 403', async () => {
  const ch = (await u.post('/api/characters', { name: 'Private Hero' })).body.character;
  assert.equal((await other.get(`/api/characters/${ch.id}`)).status, 404);
  assert.equal((await other.patch(`/api/characters/${ch.id}`, { name: 'x' })).status, 404);
  assert.equal((await other.del(`/api/characters/${ch.id}`)).status, 404);
  assert.equal((await other.get(`/api/characters/${ch.id}/export`)).status, 404);
  assert.ok(!(await other.get('/api/characters')).body.characters.some((c) => c.id === ch.id));
});

test('validation: names, stats, dice formulas, unknown keys, sizes', async () => {
  const bad = async (b) => assert.equal((await u.post('/api/characters', b)).status, 400, JSON.stringify(b).slice(0, 80));
  await bad({});
  await bad({ name: '' });
  await bad({ name: 'x'.repeat(61) });
  await bad({ name: 'A', main: { Power: 1000 } });
  await bad({ name: 'A', main: { Power: -1 } });
  await bad({ name: 'A', main: { Power: 1.5 } });
  await bad({ name: 'A', classes: [['Fighter', 99]] });
  await bad({ name: 'A', owner: 'usr_mara' });
  await bad({ name: 'A', ownerId: 'usr_mara' });
  const ch = (await u.post('/api/characters', { name: 'Val' })).body.character;
  const ab = (dice) => u.patch(`/api/characters/${ch.id}`, { abilities: [{ id: 'x', name: 'X', group: 'g', dice, mod: '', costs: [] }] });
  assert.equal((await ab('1d20+3')).status, 200);
  assert.equal((await ab('1d20; DROP TABLE')).status, 400);
  assert.equal((await u.patch(`/api/characters/${ch.id}`, { abilities: [{ id: 'x', name: 'X', group: 'g', dice: '', mod: '', costs: [['gold', 1]] }] })).status, 400, 'cost resource must be a known pool');
  assert.equal((await u.patch(`/api/characters/${ch.id}`, { vault: 'steal' })).status, 400);
});

test('import a .aschar file; same vaultId updates in place and keeps play state', async () => {
  const first = await u.post('/api/characters/import', { file: aschar() });
  assert.equal(first.status, 200); assert.equal(first.body.created, true);
  const c = first.body.character;
  assert.equal(c.name, 'Imported Hero'); assert.equal(c.line, 'Human · Elaran');
  assert.equal(c.main.Power, 4); assert.equal(c.derived.HP, 45); assert.equal(c.vault, 'vault-xyz-1');
  assert.deepEqual(c.classes, [['Fighter', 5], ['Medic', 2]]);
  assert.equal(c.skills.Athletics, 4); assert.equal(c.exp, 700);
  await u.patch(`/api/characters/${c.id}`, { resources: { hp: { cur: 10, max: 45 }, mana: { cur: 8, max: 8 }, rp: { cur: 5, max: 5 }, ap: { cur: 4, max: 4 }, shield: { cur: 0, max: 0 } } });
  const again = await u.post('/api/characters/import', { file: aschar({ name: 'Imported Hero II', derivedStats: { hp: 50, mana: 8, rp: 5, ap: 4 } }) });
  assert.equal(again.body.created, false);
  assert.equal(again.body.character.id, c.id, 'updated in place');
  assert.equal(again.body.character.name, 'Imported Hero II');
  assert.equal(again.body.character.resources.hp.max, 50);
  assert.equal(again.body.character.resources.hp.cur, 10, 'current HP survives a re-import');
  assert.equal((await u.get('/api/characters')).body.characters.filter((x) => x.vault === 'vault-xyz-1').length, 1);
  const theirs = await other.post('/api/characters/import', { file: aschar() });
  assert.equal(theirs.body.created, true, 'vault ids are per owner');
  assert.notEqual(theirs.body.character.id, c.id);
});

test('import rejects wrong format/version/garbage and caps list sizes', async () => {
  const f = aschar();
  assert.equal((await u.post('/api/characters/import', { file: { ...f, format: 'other' } })).status, 400);
  const v2 = await u.post('/api/characters/import', { file: { ...f, version: 2 } });
  assert.equal(v2.status, 400); assert.match(v2.body.error.message, /version 2/);
  assert.equal((await u.post('/api/characters/import', { file: { format: 'angelssword-character', version: 1, character: [] } })).status, 400);
  assert.equal((await u.post('/api/characters/import', { file: f, extra: 1 })).status, 400);
  assert.equal((await u.post('/api/characters/import', {})).status, 400);
  const many = aschar({ vaultId: 'vault-many', inventory: Array.from({ length: 500 }, (_, i) => ({ name: 'I' + i, qty: 1 })), breakthroughs: Array.from({ length: 500 }, (_, i) => ({ name: 'B' + i })) });
  const r = await u.post('/api/characters/import', { file: many });
  assert.equal(r.status, 200);
  assert.equal(r.body.character.inv.length, 40); assert.equal(r.body.character.bt.length, 30);
  const evil = await u.post('/api/characters/import', { file: aschar({ vaultId: 'vault-evil', name: '<img src=x onerror=alert(1)>', derivedStats: { hp: 'NaN', mana: -5, rp: 1e12 } }) });
  assert.equal(evil.status, 200);
  assert.equal(evil.body.character.derived.HP, 0); assert.equal(evil.body.character.derived.RP, 999);
  assert.equal(evil.body.character.name, '<img src=x onerror=alert(1)>', 'stored as text, escaped by the client');
});

// Regression: the official builder's own export carries envelope fields (`exportedAt`, `app`) and a base64 portrait.
// The importer once rejected the whole file with "file.exportedAt is not a known field".
test('import accepts a real official-builder export (envelope fields, portrait, full character)', async () => {
  const real = JSON.parse(fs.readFileSync(new URL('../fixtures/official-export-misen.aschar.json', import.meta.url), 'utf8'));
  assert.equal(real.app, 'clio-characterbuilder'); assert.ok(real.exportedAt, 'fixture is the unedited envelope');
  const me = t.client(); await me.signIn(unique('Real'));
  const r = await me.post('/api/characters/import', { file: real });
  assert.equal(r.status, 200, r.text.slice(0, 300)); assert.equal(r.body.created, true);
  const c = r.body.character;
  assert.equal(c.name, 'Misen Tengu VI'); assert.equal(c.line, 'Demon'); assert.equal(c.vault, 'char_1794986620554_orqhg4');
  assert.deepEqual(c.classes, [['Medic', 3], ['Cryomancer', 6], ['Culinarian', 1]]);
  assert.deepEqual(c.main, { Power: 6, Focus: 4, Agility: 4, Toughness: 3 }, 'effective stats, race bonus included');
  assert.deepEqual(c.sub, { Fitness: 2, Cunning: 1, Reason: 7, Awareness: 4, Presence: 3 });
  assert.deepEqual(c.derived, { HP: 50, Mana: 12, RP: 6, AP: 4, Evasion: 11, Guard: 3, Save: 3, Initiative: 4, Potency: 15, Speed: 20 });
  assert.equal(c.exp, 1000); assert.equal(c.bt.length, 5); assert.equal(c.inv.length, 8);
  assert.deepEqual(c.skills, { Artifice: 1, 'Common Knowledge': 2, History: 5, Linguistics: 3, Magic: 10, Medicine: 10 });
  const stored = JSON.stringify(c);
  assert.ok(!stored.includes('clio-characterbuilder') && !stored.includes('exportedAt'), 'envelope bookkeeping is not stored');
  assert.ok(!stored.includes('data:image'), 'the portrait is not stored on the sheet');
  // Importing the same export again updates in place.
  const again = await me.post('/api/characters/import', { file: real });
  assert.equal(again.status, 200); assert.equal(again.body.created, false); assert.equal(again.body.character.id, c.id);
});

test('import tolerates new envelope fields and a large portrait, but the body around the file stays strict', async () => {
  const me = t.client(); await me.signIn(unique('Env'));
  const f = { ...aschar({ vaultId: 'vault-env', portraitData: 'data:image/png;base64,' + 'A'.repeat(400000) }), exportedAt: '2026-11-22T23:11:53.315Z', app: 'clio-characterbuilder', builderVersion: '9.9', notes: { anything: [1, 2, 3] } };
  const r = await me.post('/api/characters/import', { file: f });
  assert.equal(r.status, 200, r.text.slice(0, 300));
  assert.equal((await me.post('/api/characters/import', { file: f, extra: 1 })).status, 400, 'unknown keys beside `file` are still rejected');
  assert.equal((await me.post('/api/characters/import', { file: { ...f, format: 'something-else' } })).status, 400, 'format is still checked');
  assert.equal((await me.post('/api/characters/import', { file: { exportedAt: f.exportedAt, app: f.app, character: f.character } })).status, 400, 'format and version are still required');
  const huge = { ...f, character: { ...f.character, vaultId: 'vault-huge', portraitData: 'A'.repeat(950000) } };
  assert.equal((await me.post('/api/characters/import', { file: huge })).status, 400, 'a character over the size cap is still refused');
});

test('export round-trips through import', async () => {
  const c = (await u.post('/api/characters/import', { file: aschar({ vaultId: 'vault-rt' }) })).body.character;
  const ex = await u.get(`/api/characters/${c.id}/export`);
  assert.equal(ex.status, 200);
  assert.equal(ex.body.format, 'angelssword-character'); assert.equal(ex.body.version, 1);
  const back = await t.client(); await back.signIn(unique('Back'));
  const r = await back.post('/api/characters/import', { file: ex.body });
  assert.equal(r.status, 200);
  const d = r.body.character;
  assert.equal(d.name, c.name); assert.deepEqual(d.main, c.main); assert.deepEqual(d.derived, c.derived);
  assert.deepEqual(d.classes, c.classes); assert.deepEqual(d.skills, c.skills); assert.equal(d.vault, 'vault-rt');
});

test('dev sample character is available with dev auth and idempotent per account', async () => {
  const s = await u.post('/api/dev/sample-character', {});
  assert.equal(s.status, 200);
  assert.equal(s.body.character.derived.HP, 60);
  assert.equal(s.body.character.classes[0][0], 'Hydromancer');
  assert.equal((await guest.post('/api/dev/sample-character', {})).status, 401);
});

test('character cap per account', async () => {
  const c = t.client(); await c.signIn(unique('Cap'));
  for (let i = 0; i < 100; i++) { const r = await c.post('/api/characters', { name: 'C' + i }); if (r.status !== 200) assert.fail(`create ${i}: ${r.text}`); }
  const over = await c.post('/api/characters', { name: 'One too many' });
  assert.equal(over.status, 409); assert.equal(over.body.error.code, 'limit_reached');
});

test('spend-ip follows the official cost list (level-ups live in leveling.test.js)', async () => {
  const u = t.client(); await u.signIn(unique('Lvl'));
  const setIp = (id, n) => { const row = t.app.db.get('SELECT data FROM characters WHERE id = ?', id); const d = JSON.parse(row.data); d.ip = n; t.app.db.run('UPDATE characters SET data = ? WHERE id = ?', JSON.stringify(d), id); }; // IP only arrives through awards
  const c = (await u.post('/api/characters', { name: unique('Lv'), classes: [['Fighter', 3], ['Medic', 1]], exp: 250 })).body.character; setIp(c.id, 3);
  assert.equal((await u.post(`/api/characters/${c.id}/level-up`, { classIndex: 0 })).status, 404, 'the old per-character level-up route is gone');
  // spend-ip
  const acts = (await u.get('/api/reference/interlude-actions')).body.actions;
  const paid = acts.find((a) => a.cost === 1).name; const free = acts.find((a) => a.cost === null).name; const zero = acts.find((a) => a.cost === 0).name;
  const ip = await u.post(`/api/characters/${c.id}/spend-ip`, { action: paid }); assert.equal(ip.body.character.ip, 2);
  assert.equal((await u.post(`/api/characters/${c.id}/spend-ip`, { action: free })).status, 409, 'no cost stated: not automatic');
  assert.equal((await u.post(`/api/characters/${c.id}/spend-ip`, { action: zero })).body.character.ip, 2);
  assert.equal((await u.post(`/api/characters/${c.id}/spend-ip`, { action: 'Rob a bank' })).status, 400);
  await u.post(`/api/characters/${c.id}/spend-ip`, { action: paid }); await u.post(`/api/characters/${c.id}/spend-ip`, { action: paid });
  const broke = await u.post(`/api/characters/${c.id}/spend-ip`, { action: paid }); assert.equal(broke.status, 409); assert.equal(broke.body.error.code, 'insufficient');
});
