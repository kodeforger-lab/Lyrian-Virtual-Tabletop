// pages/faq.js: frequently asked questions, on their own page (v0.3.5). Questions are grouped, searchable and open one at a time
// from the keyboard or pointer. Help and support (pages/help.js) keeps the ways to reach staff and links here.
import { html } from '../ui.js';
import { pageTitle } from '../components.js';

export const FAQ = [
  ['Getting started', [
    ['What is LyrianVTT?', 'A virtual tabletop for Angel\'s Sword: The Lyrian Chronicles. You make characters, join or run a game, and play at a shared table with a map, tokens, dice and chat.'],
    ['Do I need an account?', 'You can read the rulebook list, browse the compendium and look at open public tables as a guest. You need to sign in to keep characters, join a game, add friends or make homebrew.'],
    ['How do I join a game?', 'Open Games and choose an open public table, or enter the invite code a GM gave you. In the game room, pick a character and mark yourself ready.'],
    ['How do I run a game?', 'Open Games and create one. You become its GM. Use table setup to choose who can find it, then invite players by code or by name and start the session from the game room.'],
  ]],
  ['Characters', [
    ['How do I make a character?', 'Open Characters and start a new one. The builder walks through race, classes, stats, skills, breakthroughs and items, and checks each choice against the rules.'],
    ['Can I bring a character from the official builder?', 'Yes. Export it from the official character builder and import that file on the Characters page.'],
    ['What happens when a character dies?', 'Dropping to 0 HP does not end a character. Death is only recorded when the GM or the character\'s owner confirms it by typing the character\'s name. After that the character is Fallen: it can be read but not changed, it leaves the table, and its player can choose another character. This cannot be undone.'],
    ['What is a Fallen memorial?', 'A marker on the world map where a character died. The owner can turn it off for their own character at any time.'],
  ]],
  ['At the table', [
    ['Are the dice fair?', 'Every roll is made on the server and shown to the table. A GM can roll hidden and reveal it later; nobody can change a roll after it is made.'],
    ['Why can I not see part of the map?', 'The GM covers areas with fog and reveals them as play goes on. Creatures inside fog are not sent to your browser at all.'],
    ['How do I zoom and pan?', 'Turn the mouse wheel to zoom toward the pointer, or use the zoom bar at the bottom right of the map. Drag empty map to pan. Press F to fit the map to the window.'],
    ['Do tokens snap to the grid?', 'That is your own choice, per layer, under Snap in the zoom bar. Hold Alt while dragging to flip it for one move.'],
  ]],
  ['Homebrew and friends', [
    ['What is homebrew?', 'Content you make yourself: races, classes, breakthroughs, monsters, NPCs and equipment. It is always marked Homebrew so nobody mistakes it for official rules.'],
    ['Who can see my homebrew?', 'Only you, unless you share an entry with all your friends or with friends you choose. If you unfriend or block someone, they lose access at once.'],
    ['How does homebrew become official?', 'Submit an entry to staff from the Homebrew page. If staff approve it, an official copy appears in the compendium without the Homebrew mark, and you keep your own.'],
    ['Who can see when I am online?', 'Friends and people at your tables, and only if you allow it. Turn it off under Social and privacy on the Account page.'],
  ]],
  ['The world map', [
    ['What is the world map?', 'A live map of the setting kept by staff, with regional maps inside it. It is separate from any game table. It shows where characters last shared their position, and where characters fell.'],
    ['Who sets a location?', 'Only you, for your own living character, from the character sheet. Nothing a GM does at a table moves a marker.'],
    ['Who can see where my character is?', 'You choose on the character sheet: Private (only you, the default), Friends & Party (your friends and the people at your tables), or Public (everyone on the world map). A block always hides it from that person.'],
    ['Why is part of the map dark?', 'Staff cover regions that are not known yet with fog. Nothing under the fog is shown or listed, and the picture you are sent has the fog painted into it.'],
    ['Why does my character say "Shrouded Territory"?', 'Staff covered the place your character was in. Only you still see your marker. You can move the character to any revealed region from the sheet or the map.'],
  ]],
  ['Your data', [
    ['Can I get a copy of my data?', 'Yes. The Account page has an export of everything stored for you.'],
    ['Can I delete my data?', 'Yes. The Account page can clear your stored data or delete the account.'],
  ]],
];

export default function faq(ctx) {
  let q = '';
  const match = (text) => !q || text.toLowerCase().includes(q.toLowerCase());
  return {
    title: 'FAQ',
    tiles() {
      const groups = FAQ.map(([name, items]) => [name, items.filter(([a, b]) => match(a) || match(b))]).filter(([, items]) => items.length);
      const n = groups.reduce((t, [, items]) => t + items.length, 0);
      return [
        { id: 'faq:title', req: true, span: 12, html: pageTitle('FAQ', 'Frequently asked questions', 'Short answers about playing here.', html`<a class="pill sm" href="#/help" data-testid="faq-help">Help and support</a>`) },
        { id: 'faq:search', req: true, span: 12, html: html`<div class="card"><div class="row"><label class="f grow" for="faq-q">Search the questions<input id="faq-q" type="search" value="${q}" data-input="faqq" maxlength="60" autocomplete="off" data-testid="faq-q"></label><div class="row" role="group" aria-label="Jump to a section">${FAQ.map(([name], i) => html`<a class="chip" href="#/faq" data-act="faqjump" data-i="${i}">${name}</a>`)}</div></div><div class="sub" role="status" aria-live="polite" data-testid="faq-count">${q ? `${n} of ${FAQ.reduce((t, [, x]) => t + x.length, 0)} questions match.` : `${n} questions in ${groups.length} sections.`}</div></div>` },
        ...groups.map(([name, items]) => ({ id: 'faq:' + name.toLowerCase().replace(/[^a-z]+/g, '-'), span: 6, html: html`<section class="card" data-testid="faq-section" data-section="${FAQ.findIndex(([x]) => x === name)}"><h2 tabindex="-1">${name}</h2>${items.map(([a, b]) => html`<details class="modpick faqitem" data-key="${a}" ${q ? 'open' : ''} data-testid="faq-item"><summary>${a}</summary><p>${b}</p></details>`)}</section>` })),
        ...(n ? [] : [{ id: 'faq:none', span: 12, html: html`<div class="card" data-testid="faq-none"><div class="sub">No question matches that. Try another word, or <a href="#/help">ask staff</a>.</div></div>` }]),
      ];
    },
    events: {
      input: { faqq(el) { q = el.value.trim(); ctx.update(); const f = document.getElementById('faq-q'); if (f) { f.focus(); try { f.setSelectionRange(f.value.length, f.value.length); } catch { /* search inputs in some browsers have no selection */ } } } },
      click: { faqjump(el, e) { e.preventDefault(); const s = document.querySelector(`[data-section="${el.dataset.i}"] h2`); if (s) { s.scrollIntoView({ block: 'start' }); s.focus(); } } },
    },
  };
}
