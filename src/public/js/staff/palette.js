// staff/palette.js (v0.5.1, the owner's board "Placeable tiles · Add tile drawer"): the drawer of everything that can be put on a page.
// Each card has a grip, the tile's name, a gold badge with the width it starts at on the 12-column grid, a small sketch and one line
// on what it is for. Click a card to set it up and add it at the insert line; drag a card onto the page to drop it where you want it.
// The last group, "Also placeable", holds the page's structure: a section band and the three kinds of block.
import { html } from '../ui.js';
import { TYPES } from '../tiles.js';

const GROUP_ORDER = ['Content', 'Support', 'Live data', 'Layout and media', 'Lyrian', 'For players', 'Community and site', 'Staff'];
const NOTE = {
  Content: 'Written by staff. Same for everyone who can see it.', Support: 'Two-way tiles: people send or post, staff and GMs manage.',
  'Live data': 'Fill themselves for whoever is looking. Signed-out visitors see a sign-in note.', 'Layout and media': 'Building blocks for richer pages: structure, wayfinding and media.',
  Lyrian: 'Tiles only this site needs.', 'For players': 'Help visitors start, return and learn.', 'Community and site': 'Shared content, table news and site notices.', Staff: 'Only on the staff page.',
};
const LABEL = { lfg: 'Looking for group' };
const STRUCT = [
  ['band', 'Section band', 'full width', 'Groups the tiles below it. Picture, darkness, colour, padding, full or boxed.', 'pic'],
  ['text', 'Text block', 'width %', "Free text in the page's block area.", 'text'],
  ['image', 'Image block', 'width %', 'A picture you frame on the page with handles, zoom and focal point.', 'pic'],
  ['tiles', 'Card group block', 'width %', 'A row of small cards, each with a title, text and link.', 'cards'],
];
/** A small sketch of a tile, drawn from the kind of fields it has (lines, text, a picture, live rows). Decorative. */
function sketch(x, kind) {
  const f = x ? x.f || [] : []; const k = kind || (f.includes('asset') ? 'pic' : f.includes('items') ? 'rows' : f.includes('body') ? 'text' : x && x.g === 'Live data' ? 'live' : f.includes('url') ? 'pic' : 'rows');
  const bar = (w) => html`<i class="pb" style="width:${w}%"></i>`;
  if (k === 'pic') return html`<span class="pv" aria-hidden="true"><i class="pp"></i>${bar(60)}</span>`;
  if (k === 'text') return html`<span class="pv" aria-hidden="true"><i class="ph"></i>${bar(95)}${bar(88)}${bar(60)}</span>`;
  if (k === 'cards') return html`<span class="pv row" aria-hidden="true"><i class="pc"></i><i class="pc"></i><i class="pc"></i></span>`;
  if (k === 'live') return html`<span class="pv" aria-hidden="true"><span class="row"><i class="pd"></i>${bar(55)}</span><span class="row"><i class="pd"></i>${bar(40)}</span></span>`;
  return html`<span class="pv" aria-hidden="true"><span class="row"><i class="pd"></i>${bar(70)}</span><span class="row"><i class="pd"></i>${bar(55)}</span><span class="row"><i class="pd"></i>${bar(62)}</span></span>`;
}
export const tileLabel = (k) => LABEL[k] || (TYPES[k] || {}).l || k;

/** host: { pageKey(), update(), pick(typeKey), structure(kind), insertNote() } */
export function palette(host) {
  let q = '';
  const offered = () => Object.entries(TYPES).filter(([, x]) => !x.staffOnly || host.pageKey() === 'staff');
  const hit = (k, x) => !q || `${tileLabel(k)} ${x.d} ${x.g}`.toLowerCase().includes(q);
  const card = (k, x) => html`<button type="button" class="pcard" draggable="true" data-drag="ptile" data-act="ppick" data-k="${k}" data-testid="pick-${k}" aria-label="${tileLabel(k)}, ${x.w === 12 ? 'full width' : 'starts ' + x.w + ' columns wide'}. ${x.d} Press Enter to set it up and add it, or drag it onto the page.">
    <span class="row"><span class="grip" aria-hidden="true"></span><b class="grow">${tileLabel(k)}</b><span class="sp">${x.w === 12 ? 'full width' : 'span ' + x.w}</span></span>${sketch(x)}<span class="sub">${x.d}</span></button>`;
  return {
    html() {
      const groups = [...new Set(GROUP_ORDER.concat(offered().map(([, x]) => x.g)))];
      const shown = offered().filter(([k, x]) => hit(k, x));
      const structs = STRUCT.filter(([, l, , d]) => !q || `${l} ${d} page structure`.toLowerCase().includes(q));
      return html`<div class="tpick pal" data-testid="tile-picker"><span class="lbl">Web editor · Add tile drawer</span><h3 class="pal-h">Placeable tiles</h3>
        <div class="sub">Drag any card onto the page, or click it to add it ${host.insertNote()}. The gold badge is the width it starts at on the 12-column grid.</div>
        <label class="f" for="tp-q">Search tiles<input id="tp-q" type="search" data-input="pq" value="${q}" placeholder="Name or purpose" data-testid="pal-search"></label>
        ${groups.map((g) => { const list = shown.filter(([, x]) => x.g === g); return list.length ? html`<div class="pal-g" data-testid="pal-group"><b>${g}</b><span class="sub">${NOTE[g] || ''}</span></div><div class="pal-grid">${list.map(([k, x]) => card(k, x))}</div>` : ''; })}
        ${structs.length ? html`<div class="pal-g" data-testid="pal-group"><b>Also placeable</b><span class="sub">Page structure, added from the same drawer.</span></div><div class="pal-grid">${structs.map(([k, l, w, d, sk]) => html`<button type="button" class="pcard" data-act="pstruct" data-k="${k}" data-testid="pick-struct-${k}"><span class="row"><span class="grip" aria-hidden="true"></span><b class="grow">${l}</b><span class="sp">${w}</span></span>${sketch(null, sk)}<span class="sub">${d}</span></button>`)}</div>` : ''}
        ${shown.length || structs.length ? '' : html`<div class="sub" data-testid="pal-none">No tile matches "${q}".</div>`}</div>`;
    },
    events: {
      click: { ppick: (el) => host.pick(el.dataset.k), pstruct: (el) => host.structure(el.dataset.k) },
      input: { pq(el) { q = el.value.trim().toLowerCase(); host.update(); const i = document.getElementById('tp-q'); if (i && document.activeElement !== i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } } },
      dragstart: { ptile(el, e) { e.dataTransfer.setData('application/x-lyrian-tile', el.dataset.k); e.dataTransfer.setData('text/plain', 'tile:' + el.dataset.k); e.dataTransfer.effectAllowed = 'copy'; } },
    },
  };
}
