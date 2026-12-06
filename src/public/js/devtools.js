// devtools.js: Dev Tools > Test Mode (build brief, ticket 14). A separate small page, shown only to the configured test operator.
// It always talks to the server as the real signed-in account, never as a seat, and the server decides everything.
import { request, setCsrf } from './api.js';

const host = document.getElementById('devtools');
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); for (const k of kids) n.append(k); return n; };
const TM = '/api/dev/test-mode';
let busy = false;

function seatLinks(st, s) {
  const frag = `#seat=${s.token}&label=${encodeURIComponent(s.label)}`;
  const links = [el('a', { href: '/' + frag, target: '_blank', rel: 'opener', textContent: `Open the site as ${s.label}` })];
  if (['gm', 'a', 'b'].includes(s.seat) && st.gameId) links.push(el('a', { href: `/table.html?game=${encodeURIComponent(st.gameId)}${frag}`, target: '_blank', rel: 'opener', textContent: 'Open the test table' }));
  if (['mod', 'admin'].includes(s.seat)) links.push(el('span', { className: 'blocked', textContent: 'Staff pages open read-only.' }));
  for (const a of links) if (a.tagName === 'A') a.dataset.testid = `seat-${s.seat}-${a.textContent.includes('table') ? 'table' : 'site'}`;
  return el('div', { className: 'seatrow' }, el('b', { textContent: s.label }), el('span', { className: 'sub', textContent: s.name }), ...links);
}

function draw(st, note) {
  const kids = [el('h1', { textContent: 'Dev Tools: Test Mode' })];
  if (!st) {
    kids.push(el('p', { textContent: 'Dev Tools is not available. It shows only for the test operator account, on a server started with test mode on.' }), el('a', { href: '/', textContent: 'Back to LyrianVTT' }));
    host.replaceChildren(...kids); return;
  }
  kids.push(el('p', { className: 'sub', textContent: 'Open the GM, two players, a Moderator and an Admin in separate tabs without signing out. Every seat uses disposable test data and the normal permission checks. Your own sign-in is not changed.' }));
  if (note) kids.push(el('p', { role: 'status', textContent: note }));
  const btn = (text, id, fn) => { const b = el('button', { type: 'button', className: 'btn', textContent: text }); b.dataset.testid = id; b.dataset.act = id; b.addEventListener('click', fn); b.disabled = busy; return b; };
  if (!st.active) kids.push(el('div', {}, btn('Activate Test Mode', 'tm-activate', () => run('activate', 'Test mode is on. The test table and five seats are ready.'))));
  else {
    kids.push(el('h2', { textContent: 'Seats' }), ...st.seats.map((s) => seatLinks(st, s)));
    kids.push(el('h2', { textContent: 'What can be tested today' }), el('ul', {}, ...st.surfaces.map((x) => el('li', { className: x.state === 'blocked' ? 'blocked' : '', textContent: `${x.state === 'ready' ? 'Ready' : x.state === 'blocked' ? 'Blocked' : 'Read-only'}: ${x.name}.${x.reason ? ' ' + x.reason : ''}` }))));
    kids.push(el('div', { className: 'row' }, btn('Reset test data', 'tm-reset', async () => { await run('exit'); await run('activate', 'Test data was reset. Open the seats again from the links below; older seat tabs have ended.'); }), btn('Exit Test Mode', 'tm-exit', () => run('exit', 'Test mode is off. The test data was removed and every seat tab has ended.'))));
  }
  kids.push(el('a', { href: '/', textContent: 'Back to LyrianVTT' }));
  host.replaceChildren(...kids);
}

async function run(action, note) {
  busy = true;
  try { draw(await request('POST', `${TM}/${action}`, { body: {}, timeout: 60000 }), note); }
  catch (e) { busy = false; draw(await status(), e.message || 'That did not work.'); return; }
  busy = false; if (note) draw(await status(), note);
}
async function status() { try { return await request('GET', TM); } catch { return null; } }

(async () => {
  try { const me = await request('GET', '/api/me', { headers: {} }); if (me && me.user) setCsrf(me.user.csrf); } catch { /* shown as not available below */ }
  draw(await status());
})();
