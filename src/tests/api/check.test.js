// The static check (syntax, imports and exports, pages' file references, every route written down in docs/API.md) is part of the suite,
// so a route added without its doc line, or a typo'd import that only a browser would notice, fails `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('scripts/check.mjs passes', () => {
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/check.mjs'], { encoding: 'utf8', timeout: 90000 });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /All checks passed/);
});

test('the docs check finds a retired npm script and a missing file, and ignores history, globs and generated folders', async () => {
  const { findDocProblems } = await import('../../scripts/lib/docrefs.mjs');
  const here = new Set(['server/app.js', 'docs/API.md']);
  const opts = { scripts: { start: 'x', backup: 'y' }, exists: (p) => here.has(p) };
  const text = [
    'Run `npm run backup` then npm run start.', 'See `server/app.js` and `docs/API.md`.',
    'Gone: npm run proto and `server/old.js` and `tests/api/none.test.js`.',
    'Fine: `public/art/official/index.json`, `data/lyrianvtt.db`, `tests/api/*.test.js`, `server/routes/...`.',
  ].join('\n');
  const found = findDocProblems(text, 'X.md', opts);
  assert.deepEqual(found.map((f) => f.replace(/^X\.md: /, '')), [
    '"npm run proto" is not a script in package.json', '`server/old.js` does not exist', '`tests/api/none.test.js` does not exist',
  ]);
  assert.deepEqual(findDocProblems('npm run constructor', 'X.md', opts).length, 1, 'inherited names such as constructor are not scripts');
});
