// next.js: the "next step" card for Home (copy.md section 11, DECISION.md amendment). The server decides the state through
// GET /api/me/next when it is served; until then the same states are worked out here from my games, characters and invitations.
// Rendering is data -> sentence, so the card and the top-bar Play button always agree.
import { html } from './ui.js';
import { api } from './api.js';
import { signedIn, isStaff } from './state.js';
import { soft } from './components.js';

const tbl = (id) => 'table.html?game=' + encodeURIComponent(id);
const room = (id) => '#/room/' + encodeURIComponent(id);

/** Sentence and button for each state key. p = params from the server (or the fallback). */
export const NEXT_COPY = {
  guest: () => ['Sign in to join a game, or look at the open tables first.', 'Sign in'],
  live_enter: (p) => [`The session for ${p.game.name} is running.`, 'Enter the table'],
  live_choose_character: (p) => [`The session for ${p.game.name} is running. Choose a character to join.`, 'Choose a character'],
  invitation: (p) => [`${p.from ? p.from.displayName : 'Someone'} invited you to ${p.game.name}.`, 'View invitation'],
  session_soon: (p) => [`${p.game.name} meets ${p.when}.`, 'Open game room'],
  save_pending: (p) => [`Save ${p.character.name} before you go.`, 'Save character'],
  level_up: (p) => [`${p.character.name} has ${p.exp} EXP and ${p.ip} IP to spend.`, 'Open level-up'],
  no_character: () => ['Bring a character to start playing.', 'Import or create a character'],
  no_game: () => ['Find a table to join.', 'Find a table'],
  continue_game: (p) => [`Pick up where you left off in ${p.game.name}.`, 'Open game room'],
  gm_live: (p) => [`Your session for ${p.game.name} is running.`, 'Go to the table'],
  gm_players_ready: (p) => [`${p.n} of ${p.m} players are ready in ${p.game.name}.`, 'Start session'],
  gm_no_scene: (p) => [`${p.game.name} has no prepared scene yet.`, 'Set up the table'],
  gm_no_game: () => ['Run a game of your own.', 'Create a game'],
  staff_queue: (p) => [`${(p.counts && p.counts.reports) || 0} reports and ${(p.counts && p.counts.submissions) || 0} submissions need a decision.`, 'Open the queue'],
  staff_empty: () => ['The queue is empty.', null],
};
export const JOURNEY = [['signin', 'Sign in'], ['character', 'Bring a character'], ['table', 'Find a table'], ['ready', 'Mark yourself ready'], ['enter', 'Enter the table']];

/** Normalised { state, params, primary:{action,href}, journey? } from the server, or worked out locally. */
export async function loadNext(games, invites) {
  if (!signedIn()) return { state: 'guest', params: {}, primary: { action: 'signin', href: '' } };
  const srv = await soft(api.get('/api/me/next'));
  if (srv && srv.state) return srv;
  const mine = games.filter((g) => g.me && g.me.role !== 'spectator');
  const live = mine.find((g) => g.session === 'on' && g.me.role === 'gm');
  const liveP = mine.find((g) => g.session === 'on' && g.me.role === 'player');
  const chars = ((await soft(api.get('/api/characters'))) || {}).characters || [];
  const game = (g) => ({ id: g.id, name: g.name });
  let out;
  if (live) out = { state: 'gm_live', params: { game: game(live) }, primary: { action: 'go', href: tbl(live.id) } };
  else if (liveP) out = liveP.me.ready ? { state: 'live_enter', params: { game: game(liveP) }, primary: { action: 'go', href: tbl(liveP.id) } } : { state: 'live_choose_character', params: { game: game(liveP) }, primary: { action: 'room', href: room(liveP.id) } };
  else if (invites.length) out = { state: 'invitation', params: { game: invites[0].game, from: invites[0].from }, primary: { action: 'invites', href: '#invitations' } };
  else if (!chars.length) out = { state: 'no_character', params: {}, primary: { action: 'characters', href: '#/characters' } };
  else if (!mine.length) out = { state: 'no_game', params: {}, primary: { action: 'games', href: '#/games' } };
  else { const last = mine.find((g) => g.last) || mine[0]; out = { state: 'continue_game', params: { game: game(last) }, primary: { action: 'room', href: room(last.id) } }; }
  if (isStaff() && out.state !== 'gm_live') {
    const d = await soft(api.get('/api/staff/dashboard'));
    const a = d && d.attention;
    if (a) { const counts = { reports: a.reports || 0, submissions: a.submissions || 0 }; if (counts.reports + counts.submissions > 0) out = { state: 'staff_queue', params: { counts }, primary: { action: 'queue', href: '#/staff/reports' } }; }
  }
  const entered = mine.some((g) => g.last);
  if (!entered && out.state !== 'continue_game') out.journey = { steps: JOURNEY.map(([key]) => ({ key, done: key === 'signin' || (key === 'character' && chars.length > 0) || (key === 'table' && mine.length > 0) })), current: null };
  return out;
}

export function nextCard(n) {
  const f = NEXT_COPY[n.state] || NEXT_COPY.continue_game;
  let text, btn;
  try { [text, btn] = f(n.params || {}); } catch { return ''; }
  const href = n.primary && n.primary.href;
  const j = n.journey && n.journey.steps;
  const cur = j ? (n.journey.current || (j.find((s) => !s.done) || {}).key) : null;
  return html`<section class="card hi next" aria-labelledby="next-h" data-testid="next-step" data-state="${n.state}"><div class="row"><div class="grow"><h2 id="next-h" class="eyebrow">Your next step</h2><p class="next-text" data-testid="next-text">${text}</p></div>${btn ? (n.state === 'guest' ? html`<button type="button" class="pill gold" data-act="menu" data-v="acct" data-testid="next-primary">${btn}</button>` : href === '#invitations' ? html`<button type="button" class="pill gold" data-act="toinv" data-testid="next-primary">${btn}</button>` : html`<a class="pill gold" href="${href}" data-testid="next-primary">${btn}</a>`) : ''}</div>
    ${j ? html`<ol class="journey" aria-label="Get ready">${JOURNEY.map(([k, l]) => { const s = j.find((x) => x.key === k) || {}; return html`<li class="${s.done ? 'done' : k === cur ? 'cur' : ''}" ${k === cur ? html`aria-current="step"` : ''}><span class="sr">${s.done ? 'Done: ' : k === cur ? 'Next: ' : 'Later: '}</span>${l}</li>`; })}</ol>` : ''}</section>`;
}
