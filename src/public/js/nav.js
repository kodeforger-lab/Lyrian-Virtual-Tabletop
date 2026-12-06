// nav.js: the site's navigation as ONE data array, rendered by renderNav(flow). Hearth (left sidebar) is built; the other
// flows from docs/ux (chronicle, workbench) only re-arrange this same array. Pages that are not built yet are not listed.
import { html, raw, icons } from './ui.js';
import { signedIn, isStaff, can, state } from './state.js';

export const NAV = [
  { route: 'home', label: 'Home', icon: 'home', group: '', aud: 'guest' },
  { route: 'games', label: 'Games', icon: 'games', group: 'Play', aud: 'guest' },
  { route: 'characters', label: 'Characters', icon: 'characters', group: 'Play', aud: 'user' },
  { route: 'rulebook', label: 'Rulebook', icon: 'rulebook', group: 'Library', aud: 'guest' },
  { route: 'compendium', label: 'Compendium', icon: 'compendium', group: 'Library', aud: 'guest' },
  { route: 'worldmap', label: 'World map', icon: 'compendium', group: 'Library', aud: 'guest' },
  { route: 'homebrew', label: 'Homebrew', icon: 'homebrew', group: 'Library', aud: 'user' },
  { route: 'friends', label: 'Friends', icon: 'friends', group: 'Community', aud: 'user' },
  { route: 'faq', label: 'FAQ', icon: 'help', group: 'Community', aud: 'guest' },
  { route: 'help', label: 'Help and support', icon: 'help', group: 'Community', aud: 'guest' },
  { route: 'account', label: 'Account', icon: 'account', group: 'Account', aud: 'user' },
  { route: 'staff', label: 'Staff area', icon: 'staff', group: 'Staff', aud: 'staff' },
];
// Routes whose page module is complete. v0.1 ships these; v0.2 adds the rest. Dead ends are never shown (audit F-14).
export const READY = new Set(['home', 'games', 'rulebook', 'compendium', 'help', 'account', 'characters', 'room', 'setup', 'staff', 'homebrew', 'friends', 'faq', 'worldmap']);
const parentOf = (n) => ({ room: 'games', levelup: 'games', setup: 'games', sheet: 'characters', create: 'characters' }[n] || n);

const visible = (n) => READY.has(n.route) && (n.aud === 'guest' || (n.aud === 'user' && signedIn()) || (n.aud === 'staff' && isStaff()) || (n.aud === 'gm' && can('gm')));

// v0.3.11: staff arrange the menu in the web editor (order, labels, groups, hidden, their own pages). The server sends it with /api/site;
// the editor's preview sends the draft as previewNav. With nothing stored, the built-in order above is used. Staff area always comes last.
const META = Object.fromEntries(NAV.map((n) => [n.route, n]));
export function navItems() {
  const s = state.get('site') || {}; const stored = state.get('previewNav') || s.nav;
  if (!stored || !stored.length) return NAV.filter(visible);
  const out = [];
  for (const it of stored) {
    if (it.hidden) continue;
    if (it.route.startsWith('p/')) { if (it.aud === 'in' && !signedIn()) continue; out.push({ route: it.route, label: it.label, icon: 'rulebook', group: it.group, aud: 'guest', custom: true }); continue; }
    const m = META[it.route]; if (!m || !visible(m)) continue;
    out.push({ ...m, label: it.label || m.label, group: it.group ?? m.group });
  }
  return out.concat(NAV.filter((n) => n.group === 'Staff' && visible(n)));
}
const isCur = (n, cur) => (n.custom ? location.hash.replace(/\?.*$/, '') === '#/' + n.route : cur === n.route);

export function renderNav(flow, current) {
  const cur = parentOf(current);
  const items = navItems();
  const groups = [...new Set(items.map((n) => n.group))];
  return html`${groups.map((g) => html`${g ? html`<div class="nav-group ${g === 'Staff' ? 'staff' : ''}" role="presentation">${g}</div>` : ''}${items.filter((n) => n.group === g).map((n) => html`<a class="nav ${n.group === 'Staff' ? 'staff' : ''}" href="#/${n.route}" data-testid="nav-${n.route.replace('/', '-')}" ${raw(isCur(n, cur) ? 'aria-current="page"' : '')} title="${n.label}">${icons[n.icon]}<span class="nl">${n.label}</span></a>`)}`)}${playLink('nav nav-play')}`;
}

/** The state-aware Play button: "Enter the table" when a session I am ready for is live, else "Open game room", else "Find a table". */
export function playInfo() { return state.get('play') || { label: 'Find a table', href: '#/games', live: false }; }
export function playLink(cls, testid = 'nav-play') {
  if (!signedIn() || !READY.has('games')) return '';
  const p = playInfo();
  return html`<a class="${cls}" href="${p.href}" data-testid="${testid}" title="${p.label}">${icons.play}<span class="nl">${p.label}</span></a>`;
}
const TAB_ICON = { '': 'home', Play: 'games', Library: 'rulebook', Community: 'friends', Account: 'account' };
/** Phone bottom tab bar: one tab per sidebar group, same labels, same order (DECISION.md amendment). */
export function renderTabs(current) {
  const cur = parentOf(current);
  const items = navItems().filter((n) => n.group !== 'Staff');
  const groups = [...new Set(items.map((n) => n.group))];
  const tab = (g) => { const first = items.find((n) => n.group === g); return { g, label: g || 'Home', route: first.route, on: items.filter((n) => n.group === g).some((n) => isCur(n, cur)) }; };
  const tabs = groups.map(tab);
  return html`${tabs.map((t) => html`<a href="#/${t.route}" data-testid="tab-${t.label.toLowerCase()}" ${raw(t.on ? 'aria-current="page"' : '')}>${icons[TAB_ICON[t.g] || 'home']}<span>${t.label}</span></a>`)}${signedIn() ? '' : html`<button type="button" data-act="menu" data-v="acct" data-testid="tab-signin">${icons.person}<span>Sign in</span></button>`}`;
}
