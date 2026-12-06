// Site search (command palette and Search page). Everything here is filtered for the asking visitor with the same rules as the pages
// themselves: pages open to them, games they may see in the listing, their own characters, published help and news tiles.
// Rulebook hits are official section titles that link out; nothing from the book is copied (never paraphrase the rulebook).
import { RULES_URL } from '../defaults.js';
import * as D from '../defaults.js';
import { monUrl, rulebookSections } from './content.js';

const GUEST_PAGES = ['home', 'games', 'rulebook', 'compendium', 'help'];
const SIGNED_IN_PAGES = ['home', 'games', 'characters', 'create', 'rulebook', 'compendium', 'homebrew', 'friends', 'account', 'help', 'faq', 'worldmap'];
const PER_GROUP = 8;

export function register(app) {
  const r = app.router; const db = app.db;
  const has = (text, q) => String(text || '').toLowerCase().includes(q);
  const clip = (s, n = 90) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
  const lines = (items) => String(items || '').split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((p) => p[0]);

  r.get('/api/search', { auth: 'guest' }, (ctx) => {
    app.rateLimit(ctx, 'search', 240, 60 * 1000);
    // Strip control characters, collapse spaces, cap the length. Fewer than 2 characters is an empty answer, not an error.
    const q = String(ctx.query.q || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (q.length < 2) return { q, groups: [] };
    const needle = q.toLowerCase(); const user = ctx.user; const groups = [];
    const add = (group, results) => { if (results.length) groups.push({ group, results: results.slice(0, PER_GROUP) }); };

    const pageKeys = user ? SIGNED_IN_PAGES.concat(user.staff ? ['staff'] : []) : GUEST_PAGES;
    add('Page', pageKeys.filter((k) => has(D.PAGE_TITLES[k], needle)).map((k) => ({ title: D.PAGE_TITLES[k], href: `#/${k}`, note: user || GUEST_PAGES.includes(k) ? 'Page' : 'Sign in to use this page' })));

    if (user) {
      add('Character', db.all('SELECT id, name FROM characters WHERE owner_id = ? ORDER BY name', user.id).filter((c) => has(c.name, needle)).map((c) => ({ title: c.name, href: `#/sheet/${c.id}`, note: 'Your character' })));
    }

    const games = db.all('SELECT g.*, u.display_name AS gm_name, u.restricted AS gm_restricted FROM games g JOIN users u ON u.id = g.gm_id ORDER BY g.name')
      .filter((g) => (has(g.name, needle) || has(g.gm_name, needle)) && app.listingVisible(g, user));
    add('Game', games.map((g) => ({ title: g.name, href: `#/room/${g.id}`, note: `GM ${g.gm_name}` })));

    add('Rulebook', rulebookSections(db).sections.filter((s) => has(s.title, needle)).map((s) => ({ title: s.title, href: `${RULES_URL}#${s.anchor}`, note: 'Official rulebook' })));

    // The Compendium group reads the one Compendium source: official and staff-approved monsters and NPCs, never homebrew (v0.4.6).
    add('Compendium', app.compendium.compendiumEntries({ category: 'monsters' }).entries.filter((e) => has(e.name, needle)).map((e) => ({ title: e.name, href: `#/compendium?q=${encodeURIComponent(e.name)}`, note: e.source === 'official' ? `${e.type}, rank ${e.rank}` : `${e.type}, staff approved` })));

    // Help and news come from the published FAQ and news tiles, exactly as this visitor would receive them.
    const help = []; const news = [];
    for (const key of ['help', 'home']) {
      if (!pageKeys.includes(key)) continue;
      for (const t of app.liveTiles(key, user)) {
        if (t.type !== 'faq' && t.type !== 'news') continue;
        for (const [a, b, c] of lines(t.cfg && t.cfg.items)) {
          if (!has(a, needle) && !has(b, needle) && !has(c, needle)) continue;
          if (t.type === 'faq') help.push({ title: a, href: '#/help', note: clip(b || 'Help') });
          else news.push({ title: b || a, href: '#/home', note: a });
        }
      }
    }
    add('Help', help); add('News', news);
    return { q, groups };
  });
}
