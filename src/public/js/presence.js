// presence.js: tells the server this signed-in tab is here (v0.3.4). It checks in once a minute while the tab is in front, and once
// when the tab is hidden or shown, so "online" and "away" follow what the person is really doing. Guests never check in.
// Whether anyone may see the result is decided on the server, from the person's own setting, blocks and friendships.
// v0.5.6: a hidden tab runs no timer at all (it used to wake every minute to do nothing), and flicking between tabs cannot send more
// than one check-in every five seconds: the last state is sent once the five seconds are up.
import { request } from './api.js';

export const BEAT_MS = 60000, MIN_GAP_MS = 5000;
let timer = null, late = null, lastAt = 0, signed = () => false, gameId = null, stopped = false, started = false;
async function beat() {
  if (stopped || !signed()) return;
  if (document.documentElement.dataset.embed === '1') return;   // the web editor's canvas is a copy of a page, not a person looking at it
  lastAt = Date.now();
  try { await request('POST', '/api/me/presence', { body: { active: !document.hidden, gameId } }); }
  catch (e) { if (e && (e.status === 401 || e.status === 403)) { stopped = true; clearInterval(timer); timer = null; } /* signed out elsewhere: stop until the page loads again */ }
}
/** A check-in now, or as soon as five seconds have passed since the last one. */
function soon() { clearTimeout(late); const wait = MIN_GAP_MS - (Date.now() - lastAt); if (wait <= 0) beat(); else late = setTimeout(beat, wait); }
function onVisibility() {
  if (document.hidden) { clearInterval(timer); timer = null; } else if (!timer && !stopped) timer = setInterval(beat, BEAT_MS);
  soon();
}
/** isSignedIn: () => boolean. opts.gameId: the table this tab is showing, if any. */
export function startPresence(isSignedIn, opts = {}) {
  signed = isSignedIn; gameId = opts.gameId || null; stopped = false;
  if (started) { if (!timer && !document.hidden) timer = setInterval(beat, BEAT_MS); return; }
  started = true;
  if (!document.hidden) timer = setInterval(beat, BEAT_MS);
  document.addEventListener('visibilitychange', onVisibility);
  beat();
}
export const presenceNow = () => beat();
