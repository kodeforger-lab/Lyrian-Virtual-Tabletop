// Version numbers: every saved build goes up by one in the last number, a large milestone moves the middle number and resets the last
// (docs/VERSIONING.md). The number lives in package.json only, and the newest changelog entry must name it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { bump, parseVersion, changelogProblem, withVersion } from '../../scripts/lib/versioning.mjs';
import { startApp } from './helpers.js';

const NODE = ['--disable-warning=ExperimentalWarning'];
const run = (dir, ...args) => spawnSync(process.execPath, [...NODE, 'scripts/version.mjs', ...args, '--dir', dir], { encoding: 'utf8', timeout: 30000 });
const folder = (version, changelog) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvtt-ver-'));
  fs.writeFileSync(path.join(dir, 'package.json'), `{\n  "name": "x",\n  "version": "${version}",\n  "private": true\n}\n`);
  if (changelog !== undefined) fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), changelog);
  return dir;
};

test('a saved build raises the last number; a large milestone raises the middle number and starts the last over (the owner\'s own examples)', () => {
  assert.equal(bump('0.1.0', 'save'), '0.1.1');
  assert.equal(bump('0.1.1', 'milestone'), '0.2.0');
  assert.equal(bump('0.2.13', 'save'), '0.2.14');
  assert.equal(bump('0.2.99', 'save'), '0.2.100', 'numbers are numbers, not digits');
  assert.equal(bump('0.9.7', 'milestone'), '0.10.0');
  assert.equal(bump('1.4.2', 'milestone'), '1.5.0', 'the first number is never moved by the script');
  assert.deepEqual(parseVersion(' 0.2.14 '), [0, 2, 14]);
  for (const bad of ['0.2', '0.2.x', 'v0.2.14', '0.2.14-beta', '', '1..2']) assert.throws(() => parseVersion(bad), /not a version like 0\.2\.14/, bad);
  assert.throws(() => bump('0.2.14', 'major'), /Unknown kind/);
});

test('the changelog check wants the newest entry to be the version in package.json', () => {
  const log = (v) => `# Changelog\n\n## v${v} Something (2026-11-24)\ntext\n\n## v0.2.12 Older\n`;
  assert.equal(changelogProblem('0.2.14', log('0.2.14')), null);
  assert.match(changelogProblem('0.2.15', log('0.2.14')), /newest entry is v0\.2\.14 but package\.json says 0\.2\.15: add a "## v0\.2\.15" entry/);
  assert.match(changelogProblem('0.2.14', '# Changelog\n\nnothing here'), /no "## vX\.Y\.Z" heading/);
  assert.equal(changelogProblem('0.2.14', '# Changelog\n\n## v0.2.14\n'), null, 'a heading with no title still counts');
  assert.match(changelogProblem('0.2.1', log('0.2.14')), /newest entry is v0\.2\.14/, '0.2.1 is not 0.2.14');
});

test('only the version line of package.json is rewritten', () => {
  const before = '{\n  "name": "x",\n  "version": "0.2.13",\n  "scripts": { "a": "node \\"version\\"" }\n}\n';
  assert.equal(withVersion(before, '0.2.14'), before.replace('0.2.13', '0.2.14'));
  assert.throws(() => withVersion('{ "name": "x" }', '0.1.0'), /no "version" line/);
});

test('npm run version:save / version:milestone change package.json and nothing else; --dry and a bad number change nothing', () => {
  const dir = folder('0.2.14', '# Changelog\n\n## v0.2.14 Now\n');
  try {
    const file = path.join(dir, 'package.json');
    const original = fs.readFileSync(file, 'utf8');
    assert.match(run(dir, 'show').stdout, /LyrianVTT 0\.2\.14\s*$/);
    const dry = run(dir, 'save', '--dry');
    assert.equal(dry.status, 0); assert.match(dry.stdout, /Would change 0\.2\.14 to 0\.2\.15.*Nothing was changed/);
    assert.equal(fs.readFileSync(file, 'utf8'), original);
    const save = run(dir, 'save');
    assert.equal(save.status, 0, save.stderr);
    assert.match(save.stdout, /Version 0\.2\.14 -> 0\.2\.15 \(a saved build\)/);
    assert.match(save.stdout, /"## v0\.2\.15" entry at the top of CHANGELOG\.md/);
    assert.match(save.stdout, /lyrianvtt-app-0\.2\.15\.zip/);
    assert.equal(fs.readFileSync(file, 'utf8'), original.replace('0.2.14', '0.2.15'), 'only the number changed');
    assert.match(run(dir, 'show').stdout, /Note: CHANGELOG\.md's newest entry is v0\.2\.14 but package\.json says 0\.2\.15/, 'show reminds you when the changelog is behind');
    const mile = run(dir, 'milestone');
    assert.match(mile.stdout, /Version 0\.2\.15 -> 0\.3\.0 \(a large milestone\)/);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).version, '0.3.0');
    // a number that is not a version, or a command that does not exist, changes nothing and says why
    const kept = fs.readFileSync(file, 'utf8');
    const unknown = run(dir, 'major');
    assert.equal(unknown.status, 1); assert.match(unknown.stderr, /Unknown command "major"/);
    fs.writeFileSync(file, kept.replace('0.3.0', 'banana'));
    const bad = run(dir, 'save');
    assert.equal(bad.status, 1); assert.match(bad.stderr, /Version not changed: "banana" is not a version/);
    assert.match(fs.readFileSync(file, 'utf8'), /banana/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('this app\'s own number is a real version, the newest changelog entry names it, and the running app reports it', async () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.doesNotThrow(() => parseVersion(pkg.version));
  assert.equal(changelogProblem(pkg.version, fs.readFileSync('CHANGELOG.md', 'utf8')), null);
  const t = await startApp();
  try {
    const h = await (await fetch(t.base + '/api/health')).json();
    assert.equal(h.appVersion, pkg.version);
  } finally { await t.stop(); }
});
