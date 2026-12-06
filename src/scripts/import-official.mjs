#!/usr/bin/env node
// Copies one version folder of the Lyrian data pack into server/data/official/<version>/.
// Usage: node scripts/import-official.mjs <path to the pack's data/<version> folder>
//
// Every file the pack's manifest lists is checked against its SHA-256 first. Nothing is copied when one of them
// does not match. Only clean/, derived/ and extras/ are copied (the byte-for-byte raw/ responses are left behind).
// The wording is copied as it is. It is never edited, shortened or reworded here.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const src = process.argv[2];
if (!src) { console.error('Usage: node scripts/import-official.mjs <pack data/<version> folder>'); process.exit(2); }
const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, '..', 'server', 'data', 'official');
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const manifest = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8'));
const version = String(manifest.rulesVersion || '');
if (!/^\d+\.\d+\.\d+$/.test(version)) { console.error('The manifest has no usable rulesVersion.'); process.exit(1); }

const bad = []; const absent = []; let checked = 0;
for (const [rel, info] of Object.entries(manifest.files)) {
  const file = path.join(src, rel);
  if (!fs.existsSync(file)) { absent.push(rel); continue; }
  checked++;
  if (sha(file) !== info.sha256) bad.push(rel);
}
if (bad.length) { console.error('Hash mismatch, nothing copied:\n  ' + bad.join('\n  ')); process.exit(1); }
const copy = Object.keys(manifest.files).filter((rel) => /^(clean|derived|extras)\//.test(rel));
const missingCopy = copy.filter((rel) => !fs.existsSync(path.join(src, rel)));
if (missingCopy.length) { console.error('Files to copy are missing from the pack:\n  ' + missingCopy.join('\n  ')); process.exit(1); }

const dest = path.join(OUT, version);
fs.rmSync(dest, { recursive: true, force: true });
const copied = [];
for (const rel of copy) {
  const to = path.join(dest, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(src, rel), to);
  copied.push({ path: rel, bytes: manifest.files[rel].bytes, sha256: manifest.files[rel].sha256 });
}
fs.copyFileSync(path.join(src, 'manifest.json'), path.join(dest, 'manifest.json'));
fs.writeFileSync(path.join(dest, 'COPIED.json'), JSON.stringify({
  rulesVersion: version, source: manifest.source, pulledAtUtc: manifest.pulledAtUtc, copiedAtUtc: new Date().toISOString(),
  note: 'Copied word for word from the Lyrian data pack. Every file below was checked against the pack manifest before copying.', files: copied,
}, null, 2) + '\n');
console.log(`Copied ${copied.length} files for rules ${version} (${checked} manifest files verified, ${absent.length} not present in this folder, left behind).`);
