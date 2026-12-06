#!/usr/bin/env node
// Run all three test suites one after another and say, at the end, whether everything passed. About 6 minutes.
//   npm run test:all                  API tests, QA tests, then the browser tests
//   npm run test:all -- --no-browser  skip the browser tests (they need Python with Playwright, and Chrome)
// None of them contacts Angel's Sword; the roll-in tests use a stand-in on this computer.
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { summarizeTap, summarizePytest } from './lib/testsummary.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const skipBrowser = process.argv.includes('--no-browser');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];
const python = ['python3', 'python', 'py'].find((p) => { try { return spawnSync(p, ['--version']).status === 0; } catch { return false; } });

const steps = [
  { name: 'API tests', cmd: NODE[0], args: [NODE[1], '--test', '--test-concurrency=1', '--test-timeout=60000', '--test-force-exit', 'tests/api/*.test.js'], summarize: summarizeTap },
  { name: 'QA tests', cmd: NODE[0], args: [NODE[1], '--test', '--test-concurrency=1', '--test-timeout=120000', '--test-force-exit', 'tests/qa/*.test.mjs'], env: { LVTT_QA_VERSION: '0.2' }, summarize: summarizeTap },
];
if (!skipBrowser) {
  if (!python) steps.push({ name: 'Browser tests', skip: 'Python was not found. Install Python with Playwright and Chrome, or run with --no-browser.' });
  else steps.push({ name: 'Browser tests', cmd: python, args: ['-m', 'pytest', '-q', '--tb=short', '-p', 'no:cacheprovider', 'flows'], cwd: path.join(root, 'tests', 'e2e'), summarize: summarizePytest });
}

// Node 22 does not expand a glob on Windows shells, so pass the matching files rather than the pattern.
import fs from 'node:fs';
for (const s of steps) {
  if (!s.args) continue;
  const i = s.args.findIndex((a) => a.includes('*'));
  if (i < 0) continue;
  const dir = path.dirname(s.args[i]); const ext = path.extname(s.args[i]);
  s.args.splice(i, 1, ...fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith(`.test${ext}`)).sort().map((f) => `${dir}/${f}`));
}

const results = [];
for (const s of steps) {
  if (s.skip) { results.push({ name: s.name, status: 'skipped', text: s.skip }); console.log(`${s.name}: skipped (${s.skip})`); continue; }
  process.stdout.write(`${s.name}: running... `);
  const t0 = Date.now();
  const out = await new Promise((resolve) => {
    let buf = '';
    const c = spawn(s.cmd, s.args, { cwd: s.cwd || root, env: { ...process.env, ...(s.env || {}) } });
    c.stdout.on('data', (d) => { buf += d; }); c.stderr.on('data', (d) => { buf += d; });
    c.on('error', (e) => resolve(`${buf}\ncould not start: ${e.message}`));
    c.on('close', () => resolve(buf));
  });
  const r = s.summarize(out);
  const secs = Math.round((Date.now() - t0) / 1000);
  console.log(`${r.ok ? 'passed' : 'FAILED'} (${r.text}, ${secs} s)`);
  for (const f of r.failed) console.log(`    failed: ${f}`);
  results.push({ name: s.name, status: r.ok ? 'passed' : 'failed', text: r.text });
}
const failed = results.filter((r) => r.status === 'failed');
console.log(failed.length ? `\n${failed.length} of ${results.length} suites failed: ${failed.map((r) => r.name).join(', ')}.` : `\nEverything that ran passed${results.some((r) => r.status === 'skipped') ? ' (some suites were skipped)' : ''}.`);
process.exit(failed.length ? 1 : 0);
