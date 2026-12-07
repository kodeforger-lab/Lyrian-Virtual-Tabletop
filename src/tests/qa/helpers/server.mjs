// Spawns `node server/index.js` on a free port with a temp DATA_DIR. Used by every tests/qa/*.test.mjs file.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync, existsSync, readFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const ENTRY = join(ROOT, 'server', 'index.js');
// v0.5.20: the developer sign-in and the sample accounts exist only in the test start. A test that asks for them off
// (LYRIANVTT_DEV_AUTH=0, or production without asking) gets the normal start, exactly as a person running npm start does.
export const TEST_ENTRY = join(ROOT, 'tests', 'support', 'server.mjs');
export const entryFor = (env) => (env.LYRIANVTT_DEV_AUTH === '0' || (env.NODE_ENV === 'production' && env.LYRIANVTT_DEV_AUTH !== '1') ? ENTRY : TEST_ENTRY);
export const serverExists = () => existsSync(ENTRY);

export function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
    s.on('error', rej);
  });
}

/** start({env}) -> {url, port, dataDir, proc, log(), stop(), restart()} */
export async function startServer({ env = {}, dataDir, timeoutMs = 20000, port } = {}) {
  if (!serverExists()) throw Object.assign(new Error('server/index.js missing'), { code: 'NOSERVER' });
  const own = !dataDir;
  dataDir = dataDir || mkdtempSync(join(tmpdir(), 'lvtt-qa-'));
  port = port || (await freePort());
  const logPath = join(dataDir, '_server.log');
  const launch = () => {
    const full = { ...process.env, PORT: String(port), DATA_DIR: dataDir, LYRIANVTT_DB: join(dataDir, 'lyrianvtt.db'), LYRIANVTT_HOST: '127.0.0.1', NODE_ENV: 'test', ...env };
    const proc = spawn(process.execPath, [entryFor(full)], {
      cwd: ROOT,
      env: full,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    proc.stdout.on('data', (d) => appendFileSync(logPath, d));
    proc.stderr.on('data', (d) => appendFileSync(logPath, d));
    return proc;
  };
  let proc = launch();
  let exited = null;
  const watch = (p) => p.on('exit', (c) => { if (p === proc) exited = c; });
  watch(proc);
  const url = `http://127.0.0.1:${port}`;
  const waitHealth = async () => {
    const t0 = Date.now();
    let last;
    while (Date.now() - t0 < timeoutMs) {
      if (exited !== null) throw new Error(`server exited early (code ${exited}). Log:\n${tail()}`);
      try { const r = await fetch(url + '/api/health'); if (r.status === 200) return; last = 'status ' + r.status; } catch (e) { last = String(e.cause?.code || e.message); }
      await new Promise((r) => setTimeout(r, 120));
    }
    throw new Error(`/api/health not 200 within ${timeoutMs}ms (${last}). Log:\n${tail()}`);
  };
  const tail = (n = 40) => { try { return readFileSync(logPath, 'utf8').split('\n').slice(-n).join('\n'); } catch { return ''; } };
  await waitHealth();
  const api = {
    url, port, dataDir, logPath,
    get proc() { return proc; },
    log: () => { try { return readFileSync(logPath, 'utf8'); } catch { return ''; } },
    tail,
    alive: () => exited === null,
    async stop() {
      if (exited === null) { proc.kill('SIGTERM'); await new Promise((r) => { const t = setTimeout(() => { proc.kill('SIGKILL'); r(); }, 5000); proc.on('exit', () => { clearTimeout(t); r(); }); }); }
      if (own) rmSync(dataDir, { recursive: true, force: true });
    },
    async restart() {
      if (exited === null) { proc.kill('SIGTERM'); await new Promise((r) => proc.on('exit', r)); }
      exited = null; proc = launch(); watch(proc); await waitHealth();
    },
  };
  return api;
}
