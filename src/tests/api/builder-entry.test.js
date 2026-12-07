import { test } from 'node:test';
import assert from 'node:assert/strict';
import { builderDataset } from '../../server/routes/builder.js';
import { emptyBuild } from '../../public/js/rules/build.js';

test('fresh builder ignores saved choices and stale positions until an explicit load', async () => {
  const stub = new Map();
  globalThis.document = { addEventListener() {} };
  globalThis.location = { search: '' };
  globalThis.localStorage = { getItem: k => stub.get(k) ?? null, setItem: (k,v) => stub.set(k,v), removeItem: k => stub.delete(k) };
  const { state } = await import('../../public/js/state.js');
  const { api } = await import('../../public/js/api.js');
  const { default: create } = await import('../../public/js/pages/create.js');
  const D = builderDataset(); const saved = { ...emptyBuild(), game: 'lyrian', race: 'Fae', ancestry: 'Pixie' };
  const urls = []; let puts = 0;
  const originalGet = api.get, originalPut = api.put;
  api.get = async (url) => {
    urls.push(url);
    if (url === '/api/reference/builder') return { data: D };
    if (url === '/api/builder/draft') return { draft: saved };
    return {};
  };
  api.put = async () => { puts++; return {}; };
  stub.set('lyrianvtt_builder.pos', '{"step":6,"maxStep":6,"rs":"race"}');
  const make = async () => { const view = create({ update() {} }); await view.load(); return view; };
  const wizard = v => String(v.tiles()[1].html);
  const game = v => wizard(v).match(/<button[^>]*data-testid="game-lyrian"[^>]*>/)[0];
  try {
    state.set({ session: { user: { id: 'user-fixture' } } });
    const first = await make();
    assert.match(wizard(first), /Choose your game/);
    assert.match(game(first), /aria-pressed="false"/);
    assert.doesNotMatch(wizard(first), /Choose your race|Character sheet/);
    assert.match(wizard(first), /data-testid="builder-resume"/);
    first.events.click.game({ dataset: { id: 'lyrian' } });
    assert.match(wizard(first), /Unsaved changes/);
    assert.equal(stub.has('lyrianvtt_builder.saved-draft:guest'), false);
    assert.equal(puts, 0);


    const another = await make();
    assert.match(game(another), /aria-pressed="false"/);
    another.events.click.loadsaved();
    assert.match(wizard(another), /Choose your game/);
    assert.match(game(another), /aria-pressed="true"/);
    await another.events.click.next();
    assert.match(wizard(another), /Choose your race/);
    assert.match(wizard(another).match(/<button[^>]*data-testid="race-fae"[^>]*>/)[0], /aria-pressed="true"/);


    state.set({ session: null });
    urls.length = 0;
    const guest = await make();
    assert.match(game(guest), /aria-pressed="false"/);
    assert.doesNotMatch(wizard(guest), /builder-resume/);
    assert.ok(!urls.includes('/api/builder/draft'));
    guest.events.click.game({ dataset: { id: 'lyrian' } });
    assert.equal(stub.has('lyrianvtt_builder.saved-draft:guest'), false, 'working copy is not autosaved');
    const reloaded = await make();
    assert.match(game(reloaded), /aria-pressed="false"/);
    assert.doesNotMatch(wizard(reloaded), /builder-resume/);
    guest.events.click.game({ dataset: { id: 'lyrian' } });
    await guest.events.click.savedraft();
    const fromSaved = await make();
    assert.match(game(fromSaved), /aria-pressed="false"/);
    assert.match(wizard(fromSaved), /builder-resume/);
    fromSaved.events.click.loadsaved();
    assert.match(game(fromSaved), /aria-pressed="true"/);
    await fromSaved.events.click.next();
    fromSaved.events.click.race({ dataset: { name: 'Fae' } });
    assert.equal(JSON.parse(stub.get('lyrianvtt_builder.saved-draft:guest')).race, '', 'edits after save are not persisted');
    assert.equal(puts, 0);
  } finally {
    api.get = originalGet; api.put = originalPut;
    delete globalThis.document; delete globalThis.localStorage; delete globalThis.location;
  }
});
