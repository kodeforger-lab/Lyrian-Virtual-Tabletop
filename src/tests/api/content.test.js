import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.js';

let t; let guest;
before(async () => { t = await startApp(); guest = t.client(); });
after(async () => { await t.stop(); });

test('rulebook serves section titles and link-outs only, never rule text', async () => {
  const r = await guest.get('/api/rulebook');
  assert.equal(r.status, 200);
  assert.equal(r.body.sections.length, 204, 'every h2 to h6 heading of the official book');
  assert.deepEqual([2, 3, 4, 5, 6].map((l) => r.body.sections.filter((s) => s.level === l).length), [14, 25, 17, 56, 92]);
  assert.equal(r.body.version, '0.13.3');
  assert.match(r.body.url, /^https:\/\/rpg\.angelssword\.com\//);
  for (const s of r.body.sections) {
    assert.deepEqual(Object.keys(s).sort(), ['anchor', 'index', 'level', 'title', 'url']);
    assert.ok(s.url.startsWith(r.body.url + '#'));
    assert.ok(s.title.length <= 80, 'titles, not paragraphs');
  }
  assert.ok(r.body.version);
});

test('the rulebook locator keeps all 56 headings it had before, with the same anchors, and adds the 148 smaller ones', async () => {
  const fs = await import('node:fs');
  const old = JSON.parse(fs.readFileSync(new URL('../../server/data/rulebook.json', import.meta.url), 'utf8')).sections;
  const now = (await guest.get('/api/rulebook')).body.sections;
  assert.equal(old.length, 56);
  let at = 0;
  for (const o of old) {
    const k = now.findIndex((s, i) => i >= at && s.title === o.title && s.level === o.level && s.anchor === o.anchor);
    assert.ok(k >= 0, 'still listed, in order: ' + o.title);
    at = k + 1;
  }
  // the first small heading is "1. Choose a race": its anchor keeps the non-breaking space the book has in it, as "-nbsp-"
  const first = now.find((s) => s.level === 5);
  assert.equal(first.title, '1. Choose a race');
  assert.equal(first.anchor, '1--nbsp-choose-a-race');
  assert.ok(now.every((s) => s.anchor === s.anchor.toLowerCase() && /^[a-z0-9-]+$/.test(s.anchor)), 'anchors are lower-case letters, digits and dashes');
  assert.ok(now.every((s) => s.title === s.title.trim() && !/[<>]|&nbsp;|\u00a0/.test(s.title)), 'titles are plain text, trimmed');
  // the same heading can appear twice in the book (Initiative, Surprise, ...): both stay listed, and share the anchor
  assert.equal(now.filter((s) => s.title === 'Initiative').length, 2);
  assert.equal(new Set(now.filter((s) => s.title === 'Initiative').map((s) => s.anchor)).size, 1);
});

test('searching the site finds the smaller rulebook headings too, as links to the official page', async () => {
  const r = (await guest.get('/api/search?q=' + encodeURIComponent('choose a race'))).body;
  const hits = (r.groups.find((g) => g.group === 'Rulebook') || { results: [] }).results;
  assert.ok(hits.some((x) => x.title === '1. Choose a race' && x.href.endsWith('#1--nbsp-choose-a-race')), JSON.stringify(hits));
});

test('rulebook title filter is case-insensitive and bounded', async () => {
  const all = (await guest.get('/api/rulebook')).body.sections;
  const pick = all[5].title;
  const hit = (await guest.get('/api/rulebook?q=' + encodeURIComponent(pick.toUpperCase()))).body.sections;
  assert.ok(hit.some((s) => s.title === pick));
  assert.equal((await guest.get('/api/rulebook?q=zzzznotatitle')).body.sections.length, 0);
  assert.equal((await guest.get('/api/rulebook?q=' + 'a'.repeat(5000))).status, 200);
});

test('compendium: 84 official monsters with link-outs, filter/sort/type', async () => {
  const r = await guest.get('/api/compendium');
  assert.equal(r.status, 200);
  assert.equal(r.body.total, 84);
  assert.ok(r.body.types.length > 3);
  const e = r.body.entries[0];
  assert.equal(e.source, 'official');
  assert.match(e.officialUrl, /^https:\/\/rpg\.angelssword\.com\/.+/);
  assert.deepEqual(Object.keys(e).sort(), ['danger', 'id', 'name', 'officialUrl', 'rank', 'region', 'source', 'summon', 'type'].sort());
  const sorted = r.body.entries.map((x) => x.name);
  assert.deepEqual(sorted, [...sorted].sort((a, b) => a.localeCompare(b)));
  const type = r.body.types[0];
  const byType = (await guest.get('/api/compendium?type=' + encodeURIComponent(type))).body;
  assert.ok(byType.total > 0 && byType.entries.every((x) => x.type === type));
  const q = (await guest.get('/api/compendium?q=' + encodeURIComponent(e.name.slice(0, 3).toLowerCase()))).body;
  assert.ok(q.entries.some((x) => x.name === e.name));
  const danger = (await guest.get('/api/compendium?sort=danger')).body.entries;
  const ord = ['F', 'F (B)', 'F+', 'E', 'D', 'D+', 'C', 'EX'];
  for (let i = 1; i < danger.length; i++) assert.ok(ord.indexOf(danger[i - 1].danger) >= ord.indexOf(danger[i].danger), 'danger sorts high to low');
  assert.equal((await guest.get('/api/compendium?sort=__proto__')).status, 200, 'unknown sort falls back');
});

test('monster link slugs are safe', async () => {
  for (const e of (await guest.get('/api/compendium')).body.entries) assert.match(e.officialUrl.replace(/^https:\/\/[^/]+\//, ''), /^[A-Za-z0-9\-_/]+$/);
});
