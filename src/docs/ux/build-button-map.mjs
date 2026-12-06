// Builds docs/ux/button-map.html: every symbol, and the words it replaced. Run: node docs/ux/build-button-map.mjs
// Reads public/js/symbols.js (the symbols), public/js/**/*.js (where each symbol is used) and docs/ux/BUTTON-STYLES.md (the buttons that keep words).
import fs from 'node:fs'; import path from 'node:path';
const read = (f) => fs.readFileSync(f, 'utf8');
const src = read('public/js/symbols.js').replace(/import \{[^}]*\} from '\.\/ui\.js';/, 'const raw=(s)=>({s:String(s)}); const esc=(s)=>String(s); const html=(s,...v)=>s.join("");');
fs.mkdirSync('/tmp/lvtt-sym', { recursive: true }); fs.writeFileSync('/tmp/lvtt-sym/symbols.mjs', src);
const { GLYPH } = await import('/tmp/lvtt-sym/symbols.mjs');
const svg = (k, s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="miter" stroke-linecap="square">${GLYPH[k]}</svg>`;

// where each symbol is used: the accessible name written next to every icon('x')
const used = {}; const add = (sym, label) => { (used[sym] ??= new Set()).add(label); };
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
for (const f of walk('public/js').filter((x) => x.endsWith('.js'))) {
  const s = read(f);
  for (const m of s.matchAll(/\$\{named\((["'])([^"']+)\1\)\}>\$\{icon\((["'])(\w+)\3\)\}/g)) add(m[4], m[2]);
  for (const m of s.matchAll(/\$\{named\(([^()]*(?:\([^()]*\)[^()]*)*)\)\}>\$\{icon\(([^()]*(?:\([^()]*\)[^()]*)*)\)\}/g)) {
    const labels = [...m[1].matchAll(/(['"])([^'"]{2,})\1/g)].map((x) => x[2]); const syms = [...m[2].matchAll(/(['"])(\w+)\1/g)].map((x) => x[2]);
    syms.forEach((sy, i) => labels.length && add(sy, labels[Math.min(i, labels.length - 1)]));
  }
}
for (const [k, v] of Object.entries({ move: 'Move', draw: 'Draw', eraser: 'Eraser', fog: 'Hide with fog', character: 'Character sheet', gm: 'GM controls', order: 'Turn order', chat: 'Chat', line: 'Line', reveal: 'Reveal fog', zone: 'Zone', addtoken: 'Add token', zoomin: 'Zoom in', zoomout: 'Zoom out', fit: 'Fit map' })) add(k, v);
add('unmet', 'Not met, To check'); add('met', 'Met'); add('mastered', 'Mastered'); add('locked', 'Locked step'); add('minus', 'Down one'); add('plus', 'Up one'); add('publish', 'Upload picture');

const groups = [
  ['Table tools', ['move', 'draw', 'line', 'eraser', 'fog', 'reveal', 'hide', 'zone', 'addtoken', 'zoomin', 'zoomout', 'fit', 'fullscreen', 'character', 'gm', 'order', 'chat']],
  ['Windows and navigation', ['newwindow', 'collapse', 'expand', 'close', 'menu', 'windows', 'layout', 'back', 'next', 'prev', 'fwd', 'earlier', 'later', 'enter', 'signin', 'signout']],
  ['Do something', ['plus', 'minus', 'check', 'save', 'edit', 'duplicate', 'copy', 'link', 'undo', 'redo', 'reset', 'refresh', 'send', 'letter', 'reply', 'publish', 'download', 'trash', 'retire', 'schedule', 'pin', 'unpin', 'report', 'locate', 'connect', 'claim', 'roll', 'play', 'pause', 'stop', 'live', 'split', 'merge', 'grant', 'levelup', 'expertise', 'guide', 'locked', 'unlock', 'journal', 'scenes']],
  ['Editor sizes and alignment', ['narrower', 'wider', 'shorter', 'taller', 'alignl', 'alignc', 'alignr', 'autoalign', 'breakabove']],
  ['Status marks (in front of words)', ['unmet', 'met', 'mastered']],
  ['Original set, not in the app yet', ['measure', 'compendium', 'tokens', 'audio', 'gmjournal']],
];
const inUse = new Set(); for (const f of walk('public/js').filter((x) => x.endsWith('.js') && !x.endsWith('symbols.js'))) for (const m of read(f).matchAll(/\bicon\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)) for (const q of m[1].matchAll(/(['"])(\w+)\1/g)) inUse.add(q[2]);
const card = (k) => `<div class="c"><div class="r">${svg(k, 26)}</div><b>${k}</b><span>${used[k] ? [...used[k]].slice(0, 7).join(' · ') : inUse.has(k) ? 'named per item' : 'drawn, ready for the next button'}</span></div>`;
const doc = read('docs/ux/BUTTON-STYLES.md');
const keep = [...doc.matchAll(/^text-button: (.+?) \| (.+)$/gm)].map((m) => [m[1], m[2]]);
const byWhy = new Map(); for (const [k, w] of keep) { (byWhy.get(w) ?? byWhy.set(w, []).get(w)).push(k.split('#').slice(1).join('#').replace(/\$\{[^}]*\}/g, '…')); }
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>LyrianVTT buttons: every symbol and the words it replaced</title>
<style>
:root{--bg:#0e1118;--s:#141821;--line:#4a4130;--gold:#dfb858;--text:#d9dde5;--mut:#9aa4b2}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 system-ui,sans-serif;padding:28px 32px;max-width:1180px}
h1{font-family:Georgia,serif;font-size:26px;margin:0 0 4px}h2{font-family:Georgia,serif;font-size:17px;color:var(--gold);margin:30px 0 10px;letter-spacing:.02em}
p{color:var(--mut);margin:4px 0 8px;max-width:78ch}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:10px}
.c{background:var(--s);border:1px solid #232a38;border-radius:10px;padding:10px 12px;display:grid;grid-template-columns:44px 1fr;grid-template-rows:auto auto;column-gap:10px;align-items:center}
.r{grid-row:1/3;width:42px;height:42px;border:1.5px solid var(--line);border-radius:50%;display:flex;align-items:center;justify-content:center;color:var(--gold);background:#0e1118}
.c b{font-size:13px;color:#fff}.c span{font-size:11.5px;color:var(--mut);grid-column:2}
.k{background:var(--s);border:1px solid #232a38;border-radius:10px;padding:10px 14px;margin:0 0 8px}.k b{color:var(--gold);font-weight:600}.k span{color:var(--text)}
</style><body>
<h1>Every symbol, and the words it replaced</h1>
<p>Style A, the original gold rings, on every button. Hover a button in the app to read its name. The small grey line under each symbol is the button names it carries today.</p>
${groups.map(([t, ks]) => `<h2>${t}</h2><div class="g">${ks.filter((k) => GLYPH[k]).map(card).join('')}</div>`).join('')}
<h2>Buttons that stay words (${keep.length}), and why</h2>
<p>Words stay only where they are the only way to say it. The full list, with each button's place in the code, is in docs/ux/BUTTON-STYLES.md.</p>
${[...byWhy].map(([w, ks]) => `<div class="k"><b>${w}</b><br><span>${[...new Set(ks)].join(' · ')}</span></div>`).join('')}
</body></html>`;
fs.writeFileSync('docs/ux/button-map.html', html);
console.log('wrote docs/ux/button-map.html', Object.keys(GLYPH).length, 'symbols;', keep.length, 'word buttons');
