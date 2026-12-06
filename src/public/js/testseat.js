// testseat.js: Dev Tools test seats (build brief, ticket 14). A tab opened from Dev Tools carries its seat in the address fragment
// (never sent to the server). It is moved into this tab's own storage, so each tab or window keeps its own seat and reloads keep it.
// api.js adds the seat to every request; the server decides whether it is valid. Nothing here grants anything.
const KEY = 'lvtt.testseat';
const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; } };

const m = /^#seat=([0-9a-f]{48})&label=([^&]{1,40})$/.exec(location.hash);
if (m) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ token: m[1], label: decodeURIComponent(m[2]) })); } catch { /* storage off: no seat */ }
  history.replaceState(null, '', location.pathname + location.search + (location.pathname.endsWith('table.html') ? '' : '#/home'));
}

export const seatToken = () => { const s = read(); return s ? s.token : null; };
export const seatLabel = () => { const s = read(); return s ? s.label : null; };
export const seatQuery = () => { const t = seatToken(); return t ? '?seat=' + t : ''; };
export const dropSeat = () => { try { sessionStorage.removeItem(KEY); } catch { /* nothing to drop */ } };

// Every test seat is marked on screen, on every page, so it is never mistaken for the real account.
function mark() {
  const label = seatLabel();
  if (!label || document.getElementById('testseat')) return;
  const bar = document.createElement('div');
  bar.id = 'testseat'; bar.className = 'testseat'; bar.setAttribute('role', 'status'); bar.dataset.testid = 'testseat-banner';
  const text = document.createElement('span'); text.textContent = `Test seat: ${label}. Test data only.`;
  const tools = document.createElement('a'); tools.href = 'devtools.html'; tools.textContent = 'Dev Tools'; tools.dataset.testid = 'testseat-tools';
  bar.append(text, tools);
  document.body.append(bar);
}
if (document.body) mark(); else document.addEventListener('DOMContentLoaded', mark);
