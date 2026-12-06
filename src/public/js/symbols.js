// symbols.js: THE LyrianVTT symbol set, used by every button in the app (table, builder, level-up, staff, pages).
//
// Drawing rules (the original design): angular line work, 24 grid, stroke 1.5, mitred joins, square caps, and at most a small filled
// diamond as the signature mark. Inline SVG, no network, decorative: every icon button carries its name in aria-label and data-tip.
//
// RULE (owner, 2026-11-22): the buttons are the round gold-ringed buttons of the original design (style A). A worded button gets a symbol
// unless the words are the only way to say it; those few stay plain text pills and are listed, with the reason, in docs/ux/BUTTON-STYLES.md.
// tests/qa/buttons.test.mjs enforces both. Do not type an emoji or a glyph character into the app.
import { html, raw, esc } from './ui.js';

const dia = (x, y, r) => `<path d="M${x} ${+(y - r).toFixed(2)}l${r} ${r}-${r} ${r}-${r}-${r}z" fill="currentColor" stroke="none"/>`;
const P = (...d) => d.map((s) => `<path d="${s}"/>`).join('');
const LENS = 'M9 4h4l3 3v4l-3 3H9l-3-3V7z';
const EYE = 'M2.5 12L12 5.5 21.5 12 12 18.5z';
const HEX = 'M8.5 3.5h7l5 5v7l-5 5h-7l-5-5v-7z';

export const GLYPH = {
  // ---- the original table symbols (unchanged since the approved design) ----
  move: P('M12 3.5v17', 'M3.5 12h17', 'M9.5 6L12 3.5 14.5 6', 'M9.5 18l2.5 2.5 2.5-2.5', 'M6 9.5L3.5 12 6 14.5', 'M18 9.5l2.5 2.5-2.5 2.5') + dia(12, 12, 1.7),
  measure: P('M3.5 16.5l13-13 4 4-13 13z', 'M6.8 13.2l1.6 1.6', 'M9.4 10.6l2.4 2.4', 'M12 8l1.6 1.6', 'M14.6 5.4l2.4 2.4') + dia(18.6, 18.6, 1.5),
  draw: P('M4 20l1.2-4.8L15.5 4.9l3.6 3.6L8.8 18.8z', 'M13.2 7.2l3.6 3.6', 'M5.2 15.2l3.6 3.6') + dia(18.6, 18.6, 1.3),
  eraser: P('M14.5 4.5L20 10l-8.5 8.5H7L3.5 15z', 'M9 10l5.5 5.5', 'M13.5 18.5H20') + dia(19, 4.6, 1.2),
  fog: P('M2.8 11C5.4 7.2 8.4 5.4 12 5.4S18.6 7.2 21.2 11', 'M12 2.2v1.4', 'M6.2 3.9l.8 1.2', 'M17.8 3.9l-.8 1.2', 'M3.2 15.6c2-1.3 4-1.3 6 0s4 1.3 6 0 3.8-1.2 5.6-.2', 'M5.6 19.4c1.8-1.1 3.6-1.1 5.4 0s3.6 1.1 5.4 0c.7-.4 1.3-.6 2-.6') + dia(12, 10.4, 2.2),
  character: P('M6 3.5h12l1.5 1.5v14L18 20.5H6L4.5 19V5z', 'M7.5 17l2-3.4h5l2 3.4') + dia(12, 9, 2.4),
  gm: P('M3.5 5h17v14h-17z', 'M3.5 8.5h17', 'M8 16.8l-1-5 2.8 2 2.2-3.2 2.2 3.2 2.8-2-1 5z'),
  compendium: P('M6.5 3.5H18l1.5 1.5v14L18 20.5H6.5l-2-2v-13z', 'M8 3.5v17', 'M13.6 7l2.9 3.6-2.9 3.6-2.9-3.6z', 'M10.7 10.6h5.8', 'M12.4 20.5v-3.2l1.2 1 1.2-1v3.2'),
  tokens: P(HEX, 'M8 16.8l1.8-3.4h4.4l1.8 3.4') + dia(12, 9.4, 2.1),
  scenes: P('M3.5 5.5h17v13h-17z', 'M3.5 16.5l5-6 3.5 4 2.5-2.5 6 5') + dia(16.5, 8.9, 1.4),
  audio: P('M9 16.5V6l9-2v10.5', 'M9 9.5l9-2') + dia(6.9, 17.3, 2.2) + dia(15.9, 15.3, 2.2),
  journal: P('M12 6.5L9.5 5H3.5v13h6L12 19.5l2.5-1.5h6V5h-6z', 'M12 6.5v13', 'M6 9h3.5', 'M6 12h3.5', 'M14.5 14.5h3.5') + dia(16.3, 10, 1.4),
  chat: P('M5 4.5h14l2 2v7.5l-2 2h-7.5L7.5 20v-4H5l-2-2V6.5z', 'M7.5 8.75h9', 'M7.5 12h4.5') + dia(15.6, 12, 1.5),
  letter: P('M3 6h18v12.5H3z', 'M3 6l9 7 9-7') + dia(12, 13.2, 2.1),
  trash: P('M4.5 7h15', 'M9 7V4.5h6V7', 'M6.5 7l1 13h9l1-13', 'M10 10.5v6.5', 'M14 10.5v6.5'),
  order: P('M5 6.5h9', 'M5 12h12', 'M5 17.5h7') + dia(19, 6.5, 1.5) + dia(20, 17.5, 1.2),

  // ---- table tools ----
  line: P('M5 19L19 5') + dia(5, 19, 1.6) + dia(19, 5, 1.6),
  reveal: P(EYE) + dia(12, 12, 2.2),
  hide: P(EYE, 'M4.5 19.5L19.5 4.5'),
  zone: '<path d="M5 5h14v14H5z" stroke-dasharray="3 2.4"/>' + dia(12, 12, 1.8),
  addtoken: P(HEX, 'M12 8.5v7', 'M8.5 12h7'),
  zoomin: P(LENS, 'M14.5 14.5L20 20', 'M11 6.5v5', 'M8.5 9h5'),
  zoomout: P(LENS, 'M14.5 14.5L20 20', 'M8.5 9h5'),
  fit: P('M4 9V4h5', 'M20 9V4h-5', 'M4 15v5h5', 'M20 15v5h-5') + dia(12, 12, 1.8),
  fullscreen: P('M14 4h6v6', 'M20 4l-6 6', 'M10 20H4v-6', 'M4 20l6-6'),

  // ---- windows and chat ----
  newwindow: P('M14 4h6v6', 'M20 4l-9 9', 'M18 14v5H5V6h5'),
  collapse: P('M7 14l5-5 5 5', 'M6 19h12'),
  expand: P('M7 10l5 5 5-5', 'M6 5h12'),
  close: P('M6 6l12 12', 'M18 6L6 18'),
  menu: P('M4 7h16', 'M4 12h16', 'M4 17h16'),
  windows: P('M3.5 5.5h10v8h-10z', 'M10.5 10.5h10v8h-10z'),
  layout: P('M4 4.5h16v15H4z', 'M4 9.5h16', 'M10 9.5v10') + dia(15, 14.5, 1.3),

  // ---- steps, arrows, counters ----
  back: P('M19 12H6', 'M11 6.5L5.5 12l5.5 5.5'),
  next: P('M5 12h13', 'M13 6.5l5.5 5.5-5.5 5.5'),
  prev: P('M14.5 6l-6 6 6 6'),
  fwd: P('M9.5 6l6 6-6 6'),
  earlier: P('M12 19V6', 'M6.5 11.5L12 6l5.5 5.5'),
  later: P('M12 5v13', 'M6.5 12.5L12 18l5.5-5.5'),
  plus: P('M12 5v14', 'M5 12h14'),
  minus: P('M5 12h14'),
  check: P('M5 12.5l4.5 4.5L19 7.5'),
  levelup: P('M6.5 11.5L12 6l5.5 5.5', 'M6.5 18L12 12.5l5.5 5.5'),
  expertise: P('M12 3.5l8.5 8.5-8.5 8.5L3.5 12z', 'M12 8.5v7', 'M8.5 12h7'),
  guide: P('M19.5 4.5C13 5 8.5 9.5 7 16l-1 3.5 3.5-1C15.5 17 19 11.5 19.5 4.5z', 'M14 10l-8 9.5', 'M11.5 12.5l3 .5') + dia(18.4, 18.6, 1.3),

  // ---- state marks ----
  unmet: P('M12 3.5l8.5 8.5-8.5 8.5L3.5 12z', 'M12 8.5v4.5') + dia(12, 16.2, 1.1),
  met: P('M12 3.5l8.5 8.5-8.5 8.5L3.5 12z', 'M8.5 12l2.4 2.6 4.6-5'),
  mastered: P('M12 3l9 9-9 9-9-9z') + dia(12, 12, 3.4),
  locked: P('M6.5 11h11v9h-11z', 'M9 11V8a3 3 0 016 0v3') + dia(12, 15.5, 1.3),
  unlock: P('M6.5 11h11v9h-11z', 'M9 11V8a3 3 0 015.8-1') + dia(12, 15.5, 1.3),

  // ---- everyday verbs ----
  save: P('M4.5 4.5h12.5l2.5 2.5v12.5h-15z', 'M8 4.5v5h7v-5', 'M7.5 19.5v-6h9v6') + dia(12.2, 7, 0.9),
  edit: P('M11 5H5v14h14v-6', 'M18.5 3.8l1.7 1.7L12 13.7l-2.6.9.9-2.6z'),
  duplicate: P('M8.5 8.5h11v11h-11z', 'M4.5 15.5v-11h11'),
  // v0.5.1: the web editor's toolbar and layer tools, as drawn on the owner's board "Forge Grimoire A + C" (2026-12-02)
  layers: P('M12 3.5l8.5 4.7-8.5 4.7-8.5-4.7z', 'M3.5 13l8.5 4.7 8.5-4.7'),
  pagesadd: P('M6.5 3.5h8.5l3.5 3.5v13.5h-12z', 'M15 3.5v3.5h3.5', 'M12 11v6', 'M9 14h6'),
  gridguides: P('M3.5 3.5h17v17h-17z', 'M9 3.5v17', 'M15 3.5v17'),
  inspector: P('M3.5 4.5h17v15h-17z', 'M15 4.5v15'),
  band: P('M3.5 6h17', 'M3.5 12h17', 'M3.5 18h17'),
  mediaslots: P('M3.5 5.5h17v13h-17z', 'M3.5 16l4.5-4.5 4 4 3-3 5.5 5.5'),
  sitelinks: P('M10 14a4 4 0 006 0l3-3a4 4 0 00-6-6l-1 1', 'M14 10a4 4 0 00-6 0l-3 3a4 4 0 006 6l1-1'),
  footer: P('M3.5 4.5h17v15h-17z', 'M3.5 15h17', 'M7 17.5h3', 'M14 17.5h3'),
  copy: P('M8.5 8.5h11v11h-11z', 'M4.5 15.5v-11h11') + dia(14, 14, 1.3),
  link: P('M9 15l6-6', 'M7 11l-1.5 1.5a3.5 3.5 0 005 5L12 16', 'M17 13l1.5-1.5a3.5 3.5 0 00-5-5L12 8'),
  undo: P('M9 6.5L4.5 11 9 15.5', 'M5 11h9.5a4.5 4.5 0 010 9H10'),
  redo: P('M15 6.5l4.5 4.5-4.5 4.5', 'M19 11H9.5a4.5 4.5 0 000 9H14'),
  reset: P('M5 12a7 7 0 102.1-5', 'M4.5 3.5v5.5H10'),
  refresh: P('M19 12a7 7 0 11-2.1-5', 'M19.5 3.5v5.5H14'),
  newversion: P('M19 12a7 7 0 11-2.1-5', 'M19.5 3.5v5.5H14') + dia(12, 12, 2.2),
  send: P('M3.5 4.5L20.5 12 3.5 19.5 6 12z', 'M6 12h8.5'),
  reply: P('M10 6L4.5 11.5 10 17', 'M5 11.5h8a6 6 0 016 6v1'),
  publish: P('M12 16V4', 'M6.5 9.5L12 4l5.5 5.5', 'M4.5 15v5h15v-5'),
  download: P('M12 4v12', 'M6.5 10.5L12 16l5.5-5.5', 'M4.5 15v5h15v-5'),
  schedule: P('M12 3.5l8.5 8.5-8.5 8.5L3.5 12z', 'M12 8v4.5l3 1.5'),
  retire: P('M4.5 6h15v4h-15z', 'M6 10v9h12v-9', 'M10 14h4'),
  report: P('M6 21V4', 'M6 5h12l-2.5 4 2.5 4H6'),
  pin: P('M9 4h6l-1 6 3 3H7l3-3z', 'M12 13v7'),
  unpin: P('M9 4h6l-1 6 3 3H7l3-3z', 'M12 13v7', 'M4.5 19.5L19.5 4.5'),
  signin: P('M10 4.5h8.5v15H10', 'M3.5 12h10', 'M9.5 7.5L14.5 12l-5 4.5'),
  signout: P('M14 4.5H5.5v15H14', 'M10.5 12h10', 'M16 7.5l5 4.5-5 4.5'),
  locate: P('M12 3.5v5', 'M12 15.5v5', 'M3.5 12h5', 'M15.5 12h5', 'M12 8.5l3.5 3.5-3.5 3.5-3.5-3.5z'),
  connect: P('M9 3.5V9', 'M15 3.5V9', 'M6.5 9h11v3a5.5 5.5 0 01-11 0z', 'M12 17.5v3'),
  claim: P('M12 11.5V16', 'M8.5 13l3.5 3.5 3.5-3.5', 'M5 20h14') + dia(12, 7.6, 2.2),
  enter: P('M10 4.5h8.5v15H10', 'M3.5 12h10', 'M9.5 7.5L14.5 12l-5 4.5'),
  roll: P(HEX, 'M12 8l4 7H8z'),
  pause: P('M8.5 5v14', 'M15.5 5v14'),
  play: P('M8 5l11 7-11 7z'),
  stop: P('M6.5 6.5h11v11h-11z'),
  live: P('M7.4 7.2a6.5 6.5 0 000 9.6', 'M16.6 7.2a6.5 6.5 0 010 9.6', 'M4.2 4.6a10.6 10.6 0 000 14.8', 'M19.8 4.6a10.6 10.6 0 010 14.8') + dia(12, 12, 2.6),
  split: P('M3.5 5.5h17v13h-17z', 'M12 5.5v13') + dia(7.5, 12, 1.2) + dia(16.5, 12, 1.2),
  merge: P('M3.5 12h6', 'M20.5 12h-6', 'M7 9l3 3-3 3', 'M17 9l-3 3 3 3'),
  grant: P('M5 20h14', 'M8 16h8') + dia(12, 8.5, 3.2),

  // ---- editor: sizes, alignment, order ----
  narrower: P('M3.5 12h6', 'M20.5 12h-6', 'M7 8.5l3.5 3.5L7 15.5', 'M17 8.5L13.5 12l3.5 3.5'),
  wider: P('M3.5 12h7', 'M20.5 12h-7', 'M7 8.5L3.5 12 7 15.5', 'M17 8.5l3.5 3.5-3.5 3.5'),
  shorter: P('M12 3.5v6', 'M12 20.5v-6', 'M8.5 7L12 10.5 15.5 7', 'M8.5 17L12 13.5 15.5 17'),
  taller: P('M12 3.5v7', 'M12 20.5v-7', 'M8.5 7L12 3.5 15.5 7', 'M8.5 17l3.5 3.5 3.5-3.5'),
  alignl: P('M4 6h16', 'M4 10h9', 'M4 14h16', 'M4 18h9'),
  alignc: P('M4 6h16', 'M7.5 10h9', 'M4 14h16', 'M7.5 18h9'),
  alignr: P('M4 6h16', 'M11 10h9', 'M4 14h16', 'M11 18h9'),
  autoalign: P('M4 6h16', 'M4 12h6', 'M4 18h16') + dia(16, 12, 1.8),
  breakabove: P('M4 18h4', 'M10 18h4', 'M16 18h4', 'M12 14V6', 'M8.5 9.5L12 6l3.5 3.5'),
  // ---- 0.4.0 table: the dice menu (d20, style C Faceted, chosen 2026-12-01), Table settings (the cog, redrawn as one gear outline,
  // chosen 2026-12-01) and the Rulebook (a book with the Angel Sword winged sword on its cover: the owner's direction; provisional
  // until one of the five drafts is picked) ----
  dice: P('M12 2.5l8.5 4.75v9.5L12 21.5l-8.5-4.75v-9.5z', 'M12 7.5l4.5 7.75h-9z', 'M3.5 7.25L12 7.5l8.5-.25', 'M3.5 7.25l4 8', 'M20.5 7.25l-4 8', 'M7.5 15.25L12 21.5l4.5-6.25'),
  settings: P('M10.14 5.05 L10.58 2.51 L13.42 2.51 L13.86 5.05 L15.60 5.76 L17.71 4.28 L19.72 6.29 L18.24 8.40 L18.95 10.14 L21.49 10.58 L21.49 13.42 L18.95 13.86 L18.24 15.60 L19.72 17.71 L17.71 19.72 L15.60 18.24 L13.86 18.95 L13.42 21.49 L10.58 21.49 L10.14 18.95 L8.40 18.24 L6.29 19.72 L4.28 17.71 L5.76 15.60 L5.05 13.86 L2.51 13.42 L2.51 10.58 L5.05 10.14 L5.76 8.40 L4.28 6.29 L6.29 4.28 L8.40 5.76Z', 'M14.86 13.19 L13.19 14.86 L10.81 14.86 L9.14 13.19 L9.14 10.81 L10.81 9.14 L13.19 9.14 L14.86 10.81Z'),
  rulebook: P('M5.5 3.5h13v17h-13z', 'M8 3.5v17', 'M13.25 7v10', 'M11.75 9.5h3', 'M12.5 9.5L9.5 6.5v3.25l2.25 1.5', 'M14 9.5l3-3v3.25l-2.25 1.5') + dia(13.25, 18.6, 1),
};
GLYPH.gmjournal = GLYPH.journal + P('M17.2 2.4l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z');

/** Every symbol name the app may use. tests/qa/buttons.test.mjs compares this list to docs/ux/BUTTON-STYLES.md. */
export const SYMBOLS = Object.keys(GLYPH);

/** Which table button uses which original symbol (the rail). A table button not listed here has no symbol and stays a text pill. */
export const SYMBOL_OF = {
  select: 'move', draw: 'draw', erase: 'eraser', fogcover: 'fog', sheet: 'character', gm: 'gm', order: 'order', chat: 'chat',
  line: 'line', fogreveal: 'reveal', zone: 'zone', token: 'addtoken', zin: 'zoomin', zout: 'zoomout', zfit: 'fit',
};
export const hasSymbol = (id) => !!(SYMBOL_OF[id] || GLYPH[id]);

/** The inline svg for a symbol name (or a table button id). Returns an empty string when there is no such symbol. */
export const icon = (id, s = 22) => {
  const g = GLYPH[SYMBOL_OF[id] || id];
  return g ? raw(`<svg aria-hidden="true" focusable="false" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="miter" stroke-linecap="square">${g}</svg>`) : raw('');
};

/** Attributes that make a round symbol button speak: its name is the accessible name and the hover name. */
export const named = (label) => raw(`aria-label="${esc(label)}" data-tip="${esc(label)}"`);

/** A file chooser drawn as a round symbol button. The label is the button; the real input stays in the page, visually hidden, and speaks the name. */
export function fileBtn(id, label, { accept = 'image/*', data = '', cls = 'ib sm', testid = '', sym = 'publish' } = {}) {
  const c = String(cls).replace(/\bpill\b/, 'ib');
  return html`<label class="${/\bib\b/.test(c) ? c : 'ib ' + c} filebtn" for="${id}" data-tip="${label}">${icon(sym)}<input type="file" class="sr-file" id="${id}" accept="${accept}" aria-label="${label}" ${raw(data)} ${testid ? raw(`data-testid="${esc(testid)}"`) : ''}></label>`;
}
