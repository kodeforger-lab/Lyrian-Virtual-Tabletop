// The owner's button rule (docs/ux/BUTTON-STYLES.md), enforced on the source. No browser needed.
//   1. Buttons are the round gold-ringed symbol buttons of the original design (style A, owner pick 2026-11-22).
//   2. A worded button gets a symbol. Words stay only where they are the only way to say it, and each such button is listed with its reason.
//   3. Only symbols from public/js/symbols.js are used; no emoji, arrow, star or check mark is typed into the app.
//   4. Every symbol button speaks: it has an accessible name and a hover name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const doc = read('docs/ux/BUTTON-STYLES.md');
const list = (key) => {
  const m = doc.match(new RegExp('^' + key + ':\\s*(.+)$', 'm'));
  assert.ok(m, `docs/ux/BUTTON-STYLES.md must have a "${key}:" line`);
  return m[1].split(',').map((x) => x.trim()).filter(Boolean).sort();
};
const jsFiles = () => walk('public/js').filter((f) => f.endsWith('.js'));

// ------------------------------------------------------------------ the symbol set
const symbolNames = () => {
  const src = read('public/js/symbols.js');
  const block = src.slice(src.indexOf('export const GLYPH = {'));
  const body = block.slice(0, block.indexOf('\n};'));
  return [...body.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]).concat([...src.matchAll(/^GLYPH\.(\w+) =/gm)].map((m) => m[1])).sort();
};

test('the symbols are exactly the approved set', () => {
  assert.deepEqual(symbolNames(), list('approved-symbols'), 'a symbol was added or removed in public/js/symbols.js. A new symbol is shown to the owner first and then added to the approved list (docs/ux/BUTTON-STYLES.md).');
});

test('every table button that has a symbol points at an approved one', () => {
  const src = read('public/js/symbols.js');
  const map = src.match(/export const SYMBOL_OF = \{([^}]*)\}/);
  assert.ok(map, 'SYMBOL_OF missing');
  const approved = new Set(list('approved-symbols'));
  for (const m of map[1].matchAll(/(\w+):\s*'(\w+)'/g)) assert.ok(approved.has(m[2]), `${m[1]} uses ${m[2]}, which is not an approved symbol`);
});

test('every icon(...) in the app names a real symbol', () => {
  const approved = new Set(list('approved-symbols'));
  const table = new Set([...read('public/js/symbols.js').match(/export const SYMBOL_OF = \{([^}]*)\}/)[1].matchAll(/(\w+):/g)].map((m) => m[1]));
  const bad = [];
  for (const f of jsFiles()) {
    if (f.endsWith('symbols.js')) continue;
    for (const m of read(f).matchAll(/\bicon\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)) {
      for (const q of m[1].matchAll(/(['"])(\w+)\1/g)) if (!approved.has(q[2]) && !table.has(q[2])) bad.push(`${f}: icon(${m[1].trim()}) names "${q[2]}"`);
    }
  }
  assert.deepEqual(bad, []);
});

test('the site icons are the approved ones plus the ones waiting for sign-off, nothing new', () => {
  const src = read('public/js/ui.js');
  const block = src.slice(src.indexOf('export const icons = {'));
  const body = block.slice(0, block.indexOf('\n};'));
  const have = [...body.matchAll(/^ {2}(\w+): raw\(/gm)].map((m) => m[1]).sort();
  const allowed = [...list('approved-site-icons'), ...list('pending-site-icons')].sort();
  assert.deepEqual(have, allowed, 'a site icon was added or removed in public/js/ui.js. New icons need the owner to pick a style first (docs/ux/BUTTON-STYLES.md).');
});

// ------------------------------------------------------------------ buttons in the source
// Finds <button ...> and <a ...> elements in html`` templates. The open tag may contain ${...} expressions, so walk it by hand.
function elements(src, tag) {
  const out = []; let i = 0;
  while ((i = src.indexOf('<' + tag, i)) >= 0) {
    if (!/[\s>]/.test(src[i + tag.length + 1] || '')) { i += tag.length + 1; continue; }
    let j = i + tag.length + 1, d = 0;
    for (; j < src.length; j++) {
      if (src[j] === '$' && src[j + 1] === '{') { d = 1; j += 2; while (j < src.length && d) { if (src[j] === '{') d++; else if (src[j] === '}') d--; j++; } j--; continue; }
      if (src[j] === '>') break;
    }
    const close = src.indexOf('</' + tag + '>', j);
    if (j >= src.length || close < 0) break;
    out.push({ open: src.slice(i, j + 1), inner: src.slice(j + 1, close), line: src.slice(0, i).split('\n').length });
    i = close + tag.length + 3;
  }
  return out;
}
const klass = (open) => (open.match(/class="([^"]*)"/) || [])[1] || '';
const flat = (s) => s.replace(/\s+/g, ' ').trim();

test('every round symbol button has an accessible name and a hover name', () => {
  const bad = [];
  for (const f of jsFiles()) {
    for (const tag of ['button', 'a']) for (const e of elements(read(f), tag)) {
      if (!/(^|[\s"])ib(\s|")/.test(klass(e.open))) continue;
      const named = /\$\{named\(/.test(e.open) || (/aria-label=/.test(e.open) && /data-tip=/.test(e.open));
      const stepper = /\bxs\b/.test(klass(e.open)) && /aria-label=/.test(e.open); // + and - steppers carry a spoken name and need no hover name
      if (!named && !stepper) bad.push(`${f}:${e.line}: ${flat(e.open).slice(0, 110)}`);
    }
  }
  assert.deepEqual(bad, [], 'a round button without a name:\n' + bad.join('\n'));
});

test('a worded button is only allowed when its words are the only way to say it, and it is listed with a reason', () => {
  const want = [...doc.matchAll(/^text-button: (.+?) \| (.+)$/gm)].map((m) => m[1].trim()).sort();
  assert.ok(want.length > 20, 'the text-button list is missing from docs/ux/BUTTON-STYLES.md');
  const have = [];
  for (const f of jsFiles()) {
    const rel = f.replace(/^public\/js\//, '');
    for (const e of elements(read(f), 'button')) {
      const c = klass(e.open);
      if (!/\bpill\b/.test(c) || /\bicon\b/.test(c)) continue;
      const act = (e.open.match(/data-act="([^"]*)"/) || [])[1];
      have.push(`${rel}#${act || flat(e.inner)}`);
    }
  }
  have.sort();
  const missing = have.filter((k) => !want.includes(k)), stale = want.filter((k) => !have.includes(k));
  assert.deepEqual(missing, [], 'these buttons are plain words. Give them a symbol, or list them (with the reason the words are needed) in docs/ux/BUTTON-STYLES.md:\n' + missing.join('\n'));
  assert.deepEqual(stale, [], 'these are listed as text buttons but no longer exist in the source. Remove them from docs/ux/BUTTON-STYLES.md:\n' + stale.join('\n'));
});

// ------------------------------------------------------------------ no typed placeholders
// What counts as a typed placeholder: emoji and pictographs, arrows, stars, dingbats (warning sign, check mark, sparkle), geometric shapes.
// Allowed text marks: the middle dot, the multiplication sign for sizes and quantities, the ellipsis and the dashes.
const FORBIDDEN = /[\p{Extended_Pictographic}←-⇿☀-➿⬀-⯿■-◿]/u;
const ALLOWED_LINES = [
  "const dots = (n) => '●'.repeat(n) + '○'.repeat(5 - n);", // difficulty dots: a display, not a button
];
test('no emoji, arrow, star or check mark is typed into the app', () => {
  const files = [...walk('public/js'), ...walk('public/css'), 'public/index.html', 'public/table.html', 'public/table-window.html'].filter((f) => /\.(js|css|html)$/.test(f));
  const bad = [];
  for (const f of files) {
    const lines = read(f).split('\n');
    lines.forEach((line, i) => {
      const code = line.replace(/(^|\s)\/\/.*$/, '$1').replace(/\/\*.*?\*\//g, '');
      if (FORBIDDEN.test(code) && !ALLOWED_LINES.includes(line.trim())) bad.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(bad, [], 'placeholder glyphs found. Use a symbol from public/js/symbols.js (docs/ux/BUTTON-STYLES.md):\n' + bad.join('\n'));
});

test('no button is a typed + or - sign', () => {
  const bad = [];
  for (const f of jsFiles()) for (const e of elements(read(f), 'button')) if (/^\s*[+\-−]\s*$/.test(e.inner)) bad.push(`${f}:${e.line}`);
  assert.deepEqual(bad, [], 'use icon("plus") or icon("minus"):\n' + bad.join('\n'));
});
