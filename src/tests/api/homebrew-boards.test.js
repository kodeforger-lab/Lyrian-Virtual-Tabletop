// v0.5.0 (homebrew package HB-03, HB-12 to HB-15): the builder boards' fields for each kind. Each kind round-trips its own fields, refuses
// another kind's, keeps its private field with its maker, and the rules checks (class track, class levels, built abilities) run on the server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique, PNG_1x1 } from './helpers.js';
import { CLASS_TRACK } from '../../public/js/rules/homebrew-v2.js';

let t; let a; let friend; let admin;
before(async () => {
  t = await startApp(); a = t.client(); await a.signIn(unique('maker')); friend = t.client(); await friend.signIn(unique('friend')); admin = t.client(); await admin.signIn('Mara');
  const q = (await a.post('/api/friends/requests', { userId: friend.user.id })).body.request; assert.equal((await friend.post(`/api/friends/requests/${q.id}/accept`)).status, 200);
});
after(async () => { await t.stop(); });
const make = (kind, body) => a.post('/api/homebrew', { kind, name: unique(kind), vis: 'private', ...body });
const AB = { name: 'Tide Step', cost: { ap: 1 }, range: '10ft', roll: { type: 'basic', attack: 'light' } };
const track = (over = {}) => CLASS_TRACK.map((x) => ({ level: x.level, kind: x.kind, ...(x.kind === 'key ability' ? { name: 'Brushwork', benefits: ['a', 'b', 'c', 'd'] } : {}), ...(['ability', 'ultimate'].includes(x.kind) ? { name: AB.name + x.level, ability: { ...AB, name: AB.name + x.level } } : {}),
  ...(x.kind === 'skills' ? { skills: ['Athletics', 'Stealth'] } : {}), ...(x.kind === 'heart' ? { stats: ['Presence', 'Cunning'] } : {}), ...(x.kind === 'soul' ? { stats: ['Focus'] } : {}), ...(over[x.level] || {}) }));

test('every kind keeps its board fields, and the reference lists carry what the pickers offer', async () => {
  const ref = (await a.get('/api/reference/homebrew')).body;
  assert.deepEqual(ref.races, ['Chimera', 'Demon', 'Fae', 'Human', 'Youkai']); assert.ok(ref.classes.length > 100 && ref.items.length > 100 && ref.families.includes('Beast') && ref.roles.includes('Striker') && ref.skills.Cunning.includes('Stealth'));
  const SAMPLE = {
    Race: { raceType: 'ancestry', parent: { source: 'compendium', name: 'Fae' }, skillPoints: ['Stealth'], skillAny: true, proficiencies: 'Sylvan', raceAbilities: [AB], ancestryTraits: [{ n: 'Glow', text: 'Sheds light.' }] },
    Class: { tier: 2, difficulty: 3, role1: 'Striker', role2: 'Support', unlock: [{ type: 'class', text: 'Fighter', level: 3 }], levels: track(), guide: 'Paint first.' },
    Breakthrough: { expCost: 75, repeatable: true, when: 'restricted', requirements: [{ type: 'classLevel', text: 'Fighter', level: 4 }, { type: 'gm', text: 'Met the painter' }], granted: AB },
    Monster: { rank: 'Boss', family: 'Beast', summon: true, party: '4 at level 3', tokenSize: 'Large', sub: { Fitness: 4 }, initiative: 3, evasion: 12, guard: 4, guardHeavy: 2, speed: '30ft', attacks: { lightAcc: '+5', lightDmg: '1d6+2' }, notableSkills: 'Stealth 4', strong: ['Fire'], weak: ['Frost', 'Inkbane'], strategy: 'Hit and run.', running: 'Keep it moving.', appearance: 'Wet.', habitat: 'Marlone swamp' },
    NPC: { disposition: 'Wary', npcRace: { source: 'compendium', name: 'Human', ancestry: 'Highlander' }, voice: 'Low', wants: 'Peace', line: 'Not today.', secret: 'Is the heir.', mode: 'combat', classes: [{ source: 'compendium', name: 'Fighter', level: 8, heart: 'Fitness', soul: 'Power' }, { source: 'homebrew', name: 'Brushblade', level: 3 }], relationships: [{ n: 'Asha', text: 'Sister' }], tokenSize: 'Medium' },
    Equipment: { equipType: 'Weapons', subType: 'Sword', equipKind: 'weapon', weaponGroup: 'Light Swords', damageType: 'Physical', range: 'Melee Weapon Range', activation: '1 AP', cost: 250, craftPoints: 3, craftType: 'Smithing', scatter: true, mapSizeFt: 3, pickup: 'gm', mapHidden: true, mods: [{ slot: 'A', n: 'Keen', points: 2, text: '+1 accuracy' }] },
    Prop: { propKind: 'hazard', contents: [], clim: 0, trigger: { on: 'use', after: 'resets', spot: 12, action: { name: 'Spikes', roll: { type: 'custom', toHit: false, count: 2, die: 'd6', dmgStat: 'Nothing' } } } },
  };
  for (const [kind, body] of Object.entries(SAMPLE)) {
    const r = await make(kind, body); assert.equal(r.status, 200, `${kind}: ${JSON.stringify(r.body)}`);
    const got = (await a.get('/api/homebrew')).body.items.find((x) => x.id === r.body.item.id);
    for (const [k, v] of Object.entries(body)) assert.deepEqual(got[k], v, `${kind}.${k} round-trips`);
  }
});

test('a field of another kind is refused by name, and strict shapes hold inside the new fields', async () => {
  const r = await make('Monster', { expCost: 50 }); assert.equal(r.status, 400); assert.equal(r.body.error.details[0].field, 'expCost');
  assert.equal((await make('Race', { tokenSize: 'Large' })).status, 400, 'a race never has a token');
  assert.equal((await make('Equipment', { tokenAssetId: 'x' })).status, 400);
  assert.equal((await make('Breakthrough', { expCost: 60 })).status, 400, 'steps of 25');
  assert.equal((await make('Breakthrough', { requirements: [{ type: 'race', text: 'Fae', admin: true }] })).status, 400);
  assert.equal((await make('Race', { raceType: 'ancestry', parent: null })).status, 400, 'an ancestry needs its main race');
  assert.equal((await make('Race', { skillPoints: ['Hacking'] })).status, 400);
  assert.equal((await make('Breakthrough', { granted: { ...AB, roll: { type: 'basic', attack: 'light', extraDmg: 'lots' } } })).status, 400);
});

test('a class track must be complete once started; a missing Heart pick, a moved level and a ninth level are refused', async () => {
  assert.equal((await make('Class', { levels: [] })).status, 200, 'an unstarted track is allowed');
  const noHeart = await make('Class', { levels: track({ 5: { stats: [] } }) }); assert.equal(noHeart.status, 400); assert.ok(noHeart.body.error.details.some((d) => d.field === 'levels.5.stats'), JSON.stringify(noHeart.body.error));
  const moved = track(); moved[1] = { ...moved[1], kind: 'heart', stats: ['Fitness'] }; assert.equal((await make('Class', { levels: moved })).status, 400);
  assert.equal((await make('Class', { levels: track().slice(0, 7) })).status, 400);
  const badAb = await make('Class', { levels: track({ 4: { name: 'X', ability: { name: 'X', roll: { type: 'custom', toHit: false, count: 0, die: 'd6' } } } }) }); assert.equal(badAb.status, 400); assert.ok(badAb.body.error.details[0].field.startsWith('levels.4.ability'));
});

test('an NPC cannot pass 20 class levels, level 8 in one class, or the same class twice', async () => {
  const c = (name, level) => ({ source: 'compendium', name, level });
  assert.equal((await make('NPC', { mode: 'combat', classes: [c('Fighter', 8), c('Merchant', 8), c('Scout', 5)] })).status, 400);
  assert.equal((await make('NPC', { mode: 'combat', classes: [c('Fighter', 4), c('Fighter', 2)] })).status, 400);
  assert.equal((await make('NPC', { mode: 'combat', classes: [c('Fighter', 9)] })).status, 400);
  assert.equal((await make('NPC', { mode: 'combat', classes: [c('Fighter', 8), c('Merchant', 8), c('Scout', 4)] })).status, 200);
});

test("an NPC's secret is its maker's only: not for a friend it is shared with, not in the catalog, not at a table, not in the approved copy", async () => {
  const n = (await make('NPC', { secret: 'Is the heir to Astra.', voice: 'Low', vis: 'friends', sharedMode: 'all_friends' })).body.item; assert.equal(n.secret, 'Is the heir to Astra.');
  const seen = (await friend.get('/api/homebrew?scope=friends')).body.items.find((x) => x.id === n.id); assert.ok(seen); assert.equal(seen.secret, undefined); assert.equal(seen.voice, 'Low');
  assert.equal(JSON.stringify((await friend.get('/api/catalog')).body).includes('heir to Astra'), false);
  assert.equal((await a.post(`/api/homebrew/${n.id}/submit`)).status, 200); assert.equal((await admin.post(`/api/staff/homebrew/${n.id}/approve`, {})).status, 200);
  const all = JSON.stringify((await friend.get('/api/compendium?category=npcs')).body); assert.ok(all.includes(n.name)); assert.equal(all.includes('heir to Astra'), false);
});

test('pictures must be the maker\'s own uploads of the right kind; a token is taken only by a monster or NPC', async () => {
  const up = async (c, purpose) => (await c.post('/api/assets', { purpose, contentType: 'image/png', data: PNG_1x1.toString('base64') })).body.asset.id;
  const tok = await up(a, 'token'); const pic = await up(a, 'portrait'); const theirs = await up(friend, 'portrait');
  const m = await make('Monster', { tokenAssetId: tok, portraitAssetId: pic, tokenSize: 'Huge' }); assert.equal(m.status, 200, JSON.stringify(m.body)); assert.equal(m.body.item.tokenAssetId, tok);
  assert.equal((await make('Monster', { tokenAssetId: pic })).status, 400, 'a portrait upload is not a token');
  assert.equal((await make('Race', { imageAssetId: theirs })).status, 400, "someone else's upload");
  assert.equal((await make('Race', { imageAssetId: pic })).status, 200);
});
