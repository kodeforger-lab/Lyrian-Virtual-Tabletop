// rules/tilelook.js (v0.5.13): the looks a staff tile can be given in the web editor, in one place for the browser and the server.
// Text styles are kept per text field of a tile (tile.tx), the border as tile.border, the picture behind the words as tile.bg.
export const TEXT_FIELDS = Object.freeze(['title', 'body', 'line', 'items']);
export const SIZES = Object.freeze({ xs: ['Tiny', '.8rem'], s: ['Small', '.9rem'], m: ['Normal', ''], l: ['Large', '1.2rem'], xl: ['Larger', '1.5rem'], xxl: ['Heading', '2rem'], huge: ['Banner', '2.8rem'] });
export const FONTS = Object.freeze({
  '': ['As the tile', ''], display: ['Display', 'var(--display)'], body: ['Plain', 'var(--body)'], serif: ['Book', "Georgia,'Times New Roman',serif"],
  script: ['Script', "'Segoe Script','Lucida Handwriting','Apple Chancery','Brush Script MT',cursive"], mono: ['Typewriter', 'var(--font-mono)'],
});
export const COLORS = Object.freeze({ '': ['As the tile', ''], bright: ['Bright', 'var(--text-bright)'], gold: ['Gold', 'var(--accent)'], teal: ['Teal', '#5bb5a6'], red: ['Red', 'var(--danger)'], muted: ['Muted', 'var(--text-muted)'] });
export const ALIGNS = Object.freeze({ '': 'As the tile', left: 'Left', center: 'Centre', right: 'Right', justify: 'Justified' });
export const COLS = Object.freeze([1, 2, 3, 4]);
export const HEX_RE = /^#[0-9a-f]{6}$/;
// Borders. Drawn in app.css as .bd-<key>; the drawings are this app's own.
export const BORDERS = Object.freeze({
  '': 'As the tile', none: 'No border', line: 'Gold line', double: 'Double line', blade: 'Blade corners', corners: 'Gilded corners', stars: 'Star corners',
  wings: 'Wing crest', halo: 'Halo', runes: 'Rune band', sword: 'Sword rest',
  // v0.5.14: fifteen more
  thorn: 'Thorn band', chain: 'Chain', scroll: 'Scroll', banner: 'Banner', arch: 'Arch', feather: 'Feathers', crown: 'Crown', gems: 'Gems', knots: 'Knot corners',
  moon: 'Moon and stars', sun: 'Sunrise', iron: 'Iron-bound', stitch: 'Stitched', pillars: 'Pillars', laurel: 'Laurel',
});
// v0.5.14: a separator drawn above a section band (app.css .sep-<key>). v0.5.15: SCROLLS is the mark of a page's scroll pips (.pips.sc-<key>).
// GAPS is the space left above a section, in pixels.
export const SEPARATORS = Object.freeze({ '': 'None', line: 'Gold line', double: 'Double line', diamond: 'Diamond', stars: 'Stars', runes: 'Rune band', sword: 'Sword', wings: 'Wings', thorns: 'Thorns' });
export const SCROLLS = Object.freeze({ '': 'None', diamond: 'Diamond', sword: 'Sword', wing: 'Wing', star: 'Star', halo: 'Halo', rune: 'Rune', feather: 'Feather', shield: 'Shield', flame: 'Flame' });
export const DIMS = Object.freeze([0, 25, 50, 75]);
/** The colour as CSS: a named colour or a six-figure hex. Anything else is no colour. */
export const cssColor = (c) => (COLORS[c] ? COLORS[c][1] : HEX_RE.test(String(c || '')) ? c : '');
export const GAPS = Object.freeze({ '': ['None', 0], sm: ['Small', 32], md: ['Medium', 72], lg: ['Large', 128] });
