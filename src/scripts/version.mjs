#!/usr/bin/env node
// The app's version number (see docs/VERSIONING.md).
//   npm run version:show                what the version is now
//   npm run version:save                a saved build: 0.2.14 -> 0.2.15
//   npm run version:milestone           a large milestone: 0.2.15 -> 0.3.0
//   --dry                               say what would change, change nothing
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bump, changelogProblem, parseVersion, withVersion } from './lib/versioning.mjs';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const dir = flag('--dir');
const dry = args.includes('--dry');
const kind = args.find((a) => !a.startsWith('--')) || 'show';
const root = dir ? path.resolve(dir) : path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgFile = path.join(root, 'package.json');

try {
  const text = fs.readFileSync(pkgFile, 'utf8');
  const now = JSON.parse(text).version;
  parseVersion(now);
  if (kind === 'show') {
    console.log(`LyrianVTT ${now}`);
    const p = fs.existsSync(path.join(root, 'CHANGELOG.md')) ? changelogProblem(now, fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8')) : null;
    if (p) console.log(`Note: ${p}`);
    process.exit(0);
  }
  if (kind !== 'save' && kind !== 'milestone') throw new Error(`Unknown command "${kind}". Use show, save or milestone.`);
  const next = bump(now, kind);
  if (dry) { console.log(`Would change ${now} to ${next} (${kind === 'save' ? 'a saved build' : 'a large milestone'}). Nothing was changed.`); process.exit(0); }
  fs.writeFileSync(pkgFile, withVersion(text, next));
  console.log(`Version ${now} -> ${next} (${kind === 'save' ? 'a saved build' : 'a large milestone'}).`);
  console.log(`Next: add a "## v${next}" entry at the top of CHANGELOG.md (npm run check fails until it is there), and name the saved zip lyrianvtt-app-${next}.zip.`);
} catch (e) {
  console.error(`Version not changed: ${e.message}`);
  process.exit(1);
}
