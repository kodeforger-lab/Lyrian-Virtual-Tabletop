// staff.js: the staff area (#/staff/:tab), laid out as the Staff Codex (v0.4.0).
// Bookmark ribbons pick a group (Overview, Moderate, Publish, World, Team); the chapter row lists that group's sections.
// Three roles share one area: Admins see everything, Moderators the moderation tools, Web Page Editors the content tools.
// Nobody sees a locked tab: a section a role cannot use is simply not listed, and the server refuses it anyway.
import { html } from '../ui.js';
import { state, staffRole } from '../state.js';
import { navigate } from '../router.js';
import { icon } from '../symbols.js';

// r: which roles see it (a = Admin, e = Web Page Editor, m = Moderator). No r = every staff role.
const TABS = [
  { k: 'overview', l: 'Overview', g: '', m: () => import('../staff/moderate.js'), f: 'overview' },
  { k: 'reports', l: 'Reports', g: 'Moderate', r: 'am', m: () => import('../staff/moderate.js'), f: 'reports' },
  { k: 'support', l: 'Support', g: 'Moderate', r: 'am', m: () => import('../staff/moderate.js'), f: 'support' },
  { k: 'alerts', l: 'Alerts', g: 'Moderate', r: 'am', m: () => import('../staff/moderate.js'), f: 'alerts' },
  { k: 'accounts', l: 'Accounts', g: 'Moderate', r: 'am', m: () => import('../staff/moderate.js'), f: 'accounts' },
  { k: 'modtools', l: 'Mod tools', g: 'Moderate', r: 'am', m: () => import('../staff/modtools.js'), f: 'modtools' },
  // The web editor belongs to its own integration; this area only links to it. v0.4.4 (owner's decision): Web Page Editors get it too.
  // They edit drafts; going live is asked of an Admin from inside the editor.
  { k: 'editor', l: 'Web editor', g: 'Publish', r: 'ae', m: () => import('../staff/editor.js'), f: 'editor', wide: 1 },
  { k: 'content', l: 'Content', g: 'Publish', r: 'ae', m: () => import('../staff/content.js'), f: 'content' },
  { k: 'submissions', l: 'Entry review', g: 'Publish', r: 'ae', m: () => import('../staff/review.js'), f: 'review' },
  { k: 'history', l: 'History', g: 'Publish', r: 'ae', m: () => import('../staff/history.js'), f: 'history' },
  { k: 'announce', l: 'Site announcement', g: 'Publish', r: 'ae', m: () => import('../staff/announce.js'), f: 'announce' },
  { k: 'connections', l: 'Connections', g: 'Publish', r: 'a', m: () => import('../staff/publish.js'), f: 'connections' },
  { k: 'worldmap', l: 'World map', g: 'World', r: 'a', m: () => import('../staff/world.js'), f: 'world' },
  { k: 'roster', l: 'Roster', g: 'Team', m: () => import('../staff/team.js'), f: 'roster' },
  { k: 'audit', l: 'Audit log', g: 'Team', m: () => import('../staff/team.js'), f: 'audit' },
];
// Older addresses keep working.
const ALIAS = { banner: 'announce', rollouts: 'content', icons: 'editor' };
const GROUPS = [['', 'Overview', 'windows'], ['Moderate', 'Moderate', 'report'], ['Publish', 'Publish', 'publish'], ['World', 'World', 'locate'], ['Team', 'Team', 'gm']];
const ROLE = { admin: ['Admin', 'v'], editor: ['Web Page Editor', 'au'], moderator: ['Moderator', 't'] };
const letter = () => ({ admin: 'a', editor: 'e', moderator: 'm' }[staffRole()] || 'm');

export default function staff(ctx) {
  const visible = () => TABS.filter((t) => !t.r || t.r.includes(letter()));
  const raw = ctx.route.params.tab || 'overview';
  const want = ALIAS[raw] || raw;
  const tab = visible().find((t) => t.k === want) || TABS[0];
  let T = null, err = null;
  const S = {
    reload: async () => { try { await T.load(); err = null; } catch (e) { err = e; } ctx.update(); },
    update: () => ctx.update(), site: () => state.get('site'), go: (p) => navigate('/staff/' + p), ctx,
    query: () => ctx.route.query || {},
  };
  const href = (k) => `#/staff/${k === 'overview' ? '' : k}`;
  const ribbons = () => {
    const have = new Set(visible().map((t) => t.g));
    return html`<nav class="cx-ribbons" aria-label="Staff groups">${GROUPS.filter(([g]) => have.has(g)).map(([g, label, ic]) => {
      const first = visible().find((t) => t.g === g);
      return html`<a class="cx-ribbon" href="${href(first.k)}" data-testid="sgrp-${label.toLowerCase()}" ${g === tab.g ? html`aria-current="true"` : ''}>${icon(ic, 20)}<span>${label}</span></a>`;
    })}</nav>`;
  };
  const chapters = () => {
    const list = visible().filter((t) => t.g === tab.g);
    return html`<nav class="cx-chapters" aria-label="${tab.g || 'Overview'} sections">${list.map((t, i) => html`${i ? html`<span class="cx-gem" aria-hidden="true"></span>` : ''}<a class="cx-chap" href="${href(t.k)}" data-testid="stab-${t.k}" ${t.k === tab.k ? html`aria-current="page"` : ''}>${t.l}</a>`)}</nav>`;
  };
  const roleChip = () => { const [name, cls] = ROLE[staffRole()] || ['Staff', '']; return html`<span class="chip ${cls}" data-testid="staff-level">${name}</span>`; };
  return {
    title: () => 'Staff: ' + tab.l,
    layoutPage: null,
    async load() {
      const mod = await tab.m();
      T = mod[tab.f](S);
      this.events = T.events || {};
      await T.load();
    },
    render() {
      return html`<div class="wrap stf codex ${tab.wide ? 'wide' : ''}">
        <div class="cx-band" aria-hidden="true"><span class="cx-rule"></span>${icon('expertise', 16)}<span class="cx-title">Staff Codex</span>${icon('expertise', 16)}<span class="cx-rule r"></span></div>
        <div class="cx-head"><div class="grow"><div class="eyebrow">${tab.g || 'Staff area'}</div><h1 data-testid="page-title" tabindex="-1">${tab.l}</h1></div>${roleChip()}</div>
        ${chapters()}
        <div class="cx-body"><section class="cx-page stf-main" aria-label="${tab.l}" data-testid="staff-panel">${err ? html`<div class="note bad" role="alert">${err.message}</div>` : T.view()}</section>${ribbons()}</div>
      </div>`;
    },
    events: {},
    unmount() { if (T && T.unmount) T.unmount(); },
    after(root) { if (T && T.after) T.after(root); },
  };
}
