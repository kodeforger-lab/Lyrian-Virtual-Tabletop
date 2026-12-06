// iconart.js: builds the staff-made badge icons (shape + color + symbol) as inline SVG data URLs. Pure drawing, no network.
const SHP = {
  circle: (c) => `<circle cx="24" cy="24" r="21" fill="${c}" stroke="#14161f" stroke-width="2"/>`,
  shield: (c) => `<path d="M24 4l17 6v13c0 10-8 17-17 21C15 40 7 33 7 23V10z" fill="${c}" stroke="#14161f" stroke-width="2"/>`,
  diamond: (c) => `<path d="M24 3l21 21-21 21L3 24z" fill="${c}" stroke="#14161f" stroke-width="2"/>`,
  hex: (c) => `<path d="M24 3l18 10.5v21L24 45 6 34.5v-21z" fill="${c}" stroke="#14161f" stroke-width="2"/>`,
  square: (c) => `<rect x="5" y="5" width="38" height="38" rx="8" fill="${c}" stroke="#14161f" stroke-width="2"/>`,
};
export const SYM = {
  star: 'M24 8l4.7 9.6 10.6 1.5-7.7 7.5 1.8 10.5L24 31.9l-9.4 5.2 1.8-10.5-7.7-7.5 10.6-1.5z',
  sword: 'M24 4l3 4v20h-6V8z M15 28h18v4H15z M21 32h6v10h-6z',
  book: 'M8 12h15v26H8z M25 12h15v26H25z',
  scroll: 'M14 10h20a4 4 0 010 8H14a4 4 0 010-8z M16 18h16v16H16z M12 34h24a3 3 0 010 6H12a3 3 0 010-6z',
  dice: 'M10 10h28v28H10z',
  flame: 'M24 5c2 7 10 11 10 20a10 10 0 01-20 0c0-5 3-8 5-12 2 2 3 4 3 7 2-4 2-9 2-15z',
  tower: 'M12 8h5v5h5V8h4v5h5V8h5v12H12z M15 20h18l-2 20H17z',
  key: 'M17 12a9 9 0 100 18 9 9 0 000-18z M25 19h17v5h-4v5h-5v-5h-8z',
  heart: 'M24 40S8 30 8 19a8 8 0 0116-4 8 8 0 0116 4c0 11-16 21-16 21z',
};
export const ICOL = { gold: '#d9b25a', teal: '#4fb7a8', ember: '#d9684a', violet: '#8b6fd1', ice: '#6fa6d6', ink: '#2a2f45' };
export const SHAPES = Object.keys(SHP);
export function buildIcon(shape, color, sym) {
  const col = ICOL[color] || ICOL.gold;
  const dots = sym === 'dice' ? `<circle cx="18" cy="18" r="2.6" fill="${col}"/><circle cx="24" cy="24" r="2.6" fill="${col}"/><circle cx="30" cy="30" r="2.6" fill="${col}"/>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">${(SHP[shape] || SHP.shield)(col)}<g transform="translate(6.5 6.5) scale(.73)"><path d="${SYM[sym] || SYM.star}" fill="#f6efdc" fill-rule="evenodd"/>${dots}</g></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}
/** icon record from the API -> image src (built icons are drawn here; uploads are served from /api/assets). */
export function iconSrc(i) {
  if (!i) return '';
  if (i.kind === 'upload') return i.url || (i.assetId ? '/api/assets/' + i.assetId : '');
  return i.spec ? buildIcon(i.spec.shape, i.spec.color, i.spec.sym) : '';
}
