#!/usr/bin/env node
// A quick safety net that needs no browser and no network (about 10 seconds):
//   1. every JavaScript file parses (node --check)
//   2. every relative import points at a file that exists, and every named import is really exported there
//      (the browser loads the page's modules without a bundler, so a typo only shows up as a blank page)
//   3. every file the HTML pages load exists
//   4. every route the server registers is written down in docs/API.md
//   5. the docs only name npm scripts and files that exist (README and docs/, not the changelog)
//   6. the newest CHANGELOG entry is the version in package.json (docs/VERSIONING.md)
//   node scripts/check.mjs            these six
//   node scripts/check.mjs --tests    and then the API tests
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findDocProblems } from './lib/docrefs.mjs';
import { changelogProblem } from './lib/versioning.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = (f) => path.relative(root, f);
const problems = [];
const note = (kind, msg) => problems.push(`${kind}: ${msg}`);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'data', 'out', '__pycache__', 'official', 'art'].includes(e.name)) continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f, out); else if (/\.(m?js)$/.test(e.name)) out.push(f);
  }
  return out;
}
const files = ['server', 'public/js', 'scripts', 'tests/api', 'tests/qa'].flatMap((d) => (fs.existsSync(path.join(root, d)) ? walk(path.join(root, d)) : []));
if (fs.existsSync(path.join(root, 'tests/e2e/stubfeed.mjs'))) files.push(path.join(root, 'tests/e2e/stubfeed.mjs'));

// 1. syntax
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) note('syntax', `${rel(f)}: ${(r.stderr || '').split('\n').find((l) => /Error/.test(l)) || 'does not parse'}`);
}

// 2. imports and exports
const strip = (src) => src;   // comments are left in: declarations are matched at the start of a line, so a commented-out one never matches
const exportsOf = (() => {
  const cache = new Map();
  return (file) => {
    if (cache.has(file)) return cache.get(file);
    const src = strip(fs.readFileSync(file, 'utf8'));
    const names = new Set(); let star = false;
    for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:const|let|var|function\*?|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
    // export const A = 1, B = 2;  (more names declared in one statement)
    for (const m of src.matchAll(/^export\s+(?:const|let|var)\s+([^;\n]*)/gm)) for (const d of m[1].matchAll(/,\s*([A-Za-z_$][\w$]*)\s*=/g)) names.add(d[1]);
    for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) for (const part of m[1].split(',')) { const p = part.trim().split(/\s+as\s+/); const n = (p[1] || p[0]).trim(); if (n) names.add(n); }
    if (/^export\s+default\b/m.test(src)) names.add('default');
    if (/^export\s*\*\s*from/m.test(src)) star = true;
    const r = { names, star };
    cache.set(file, r);
    return r;
  };
})();
function resolveRel(from, spec) {
  const base = path.resolve(path.dirname(from), spec);
  for (const c of [base, base + '.js', path.join(base, 'index.js')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  return null;
}
for (const f of files) {
  const src = strip(fs.readFileSync(f, 'utf8'));
  for (const m of src.matchAll(/(?:^|\n)\s*import\s+([^'";]*?)\s*from\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const target = resolveRel(f, m[2]);
    if (!target) { note('import', `${rel(f)} imports ${m[2]} which does not exist`); continue; }
    const clause = m[1];
    const named = /\{([^}]*)\}/.exec(clause);
    if (named && !/node_modules/.test(target)) {
      const ex = exportsOf(target);
      for (const part of named[1].split(',')) {
        const n = part.trim().split(/\s+as\s+/)[0].trim();
        if (n && !ex.names.has(n) && !ex.star) note('import', `${rel(f)} imports { ${n} } from ${m[2]} but ${rel(target)} does not export it`);
      }
    }
  }
  for (const m of src.matchAll(/import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)) if (!resolveRel(f, m[1])) note('import', `${rel(f)} dynamically imports ${m[1]} which does not exist`);
}

// 3. files the pages load
for (const page of ['index.html', 'table.html', 'table-window.html']) {
  const f = path.join(root, 'public', page);
  if (!fs.existsSync(f)) continue;
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/(?:src|href)=["'](\/[^"'#?]+)["']/g)) {
    if (m[1].startsWith('//')) continue;
    if (!fs.existsSync(path.join(root, 'public', m[1]))) note('page', `public/${page} loads ${m[1]} which does not exist`);
  }
}

// 4. routes written down
const { createApp } = await import(pathToFileURL(path.join(root, 'server/app.js')).href);
const app = await createApp({ dbFile: ':memory:', quiet: true, tickMs: 0 });
const doc = fs.readFileSync(path.join(root, 'docs/API.md'), 'utf8').replace(/\{[A-Za-z]+\}/g, ':x').replace(/:[A-Za-z]+/g, ':x');
const documented = new Set();
const METH = 'GET|POST|PUT|PATCH|DELETE';
for (const m of doc.matchAll(new RegExp('`((?:' + METH + ')(?:(?:\\\\?\\||/)(?:' + METH + '))*)\\s+(\\/[^`\\s]*)', 'g'))) {
  const methods = m[1].split(/\\?\||\//).map((x) => x.trim());
  const segs = m[2].split('?')[0].split('/');                  // a written `?q=` is not part of the path
  const last = segs.pop().split(/\\?\|/);                       // .../publish\|retire\|restore
  for (const meth of methods) for (const l of last) documented.add(`${meth} ${[...segs, l].join('/')}`);
}
for (const r of app.router.routes) {
  const p = r.path.replace(/:[A-Za-z]+/g, ':x');
  const short = p.replace('/api/games/:x', '');                  // the game table section writes /table/... without the prefix
  if (![p, short].some((x) => x && documented.has(`${r.method} ${x}`))) note('docs', `${r.method} ${r.path} is not written down in docs/API.md`);
}
const routeCount = app.router.routes.length;
await app.close();

// 5. the docs point at things that exist
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const docFiles = ['README.md', ...['docs', 'docs/ux'].flatMap((d) => (fs.existsSync(path.join(root, d)) ? fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.md')).map((f) => `${d}/${f}`) : []))];
for (const f of docFiles) {
  for (const msg of findDocProblems(fs.readFileSync(path.join(root, f), 'utf8'), f, { scripts: pkg.scripts, exists: (p) => fs.existsSync(path.join(root, p)) })) note('docs', msg);
}

// 6. the version and the changelog agree
const vp = changelogProblem(pkg.version, fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'));
if (vp) note('version', vp);

console.log(`Checked ${files.length} JavaScript files, the pages' file references, ${routeCount} routes against docs/API.md, and ${docFiles.length} docs for names that no longer exist; version ${pkg.version} has its changelog entry.`);
if (problems.length) {
  console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'}:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log('All checks passed.');
if (process.argv.includes('--tests')) {
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--test', '--test-concurrency=1', '--test-timeout=60000', '--test-force-exit', 'tests/api/*.test.js'], { cwd: root, stdio: 'inherit', shell: false });
  process.exit(r.status ?? 1);
}
