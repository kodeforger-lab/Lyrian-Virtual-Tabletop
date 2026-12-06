// Builds docs/ux/button-styles.html: the five-style sheet the owner approves from (rule: docs/ux/BUTTON-STYLES.md).
// The approved symbols are read from the app's own public/js/table/icons.js and the installed site icons from public/js/ui.js, so the sheet
// shows what the app really has. Candidate drawings for buttons with no approved symbol are below; they are proposals, not app code.
//     node docs/ux/build-button-styles.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// approved symbols, straight from the app
const iconsSrc = read('public/js/table/icons.js').replace(/^import .*$/m, 'const raw = (x) => x;').replace(/export const /g, 'const ').concat('\nreturn { GLYPH };');
const { GLYPH } = new Function(iconsSrc)();
// installed site icons, straight from the app
const ui = read('public/js/ui.js'); const blk = ui.slice(ui.indexOf('export const icons = {')); const body = blk.slice(0, blk.indexOf('\n};'));
const SITE = [...body.matchAll(/^ {2}(\w+): raw\(I\('([^']*)'\)\)/gm)].map((m) => [m[1], m[2]]);

// candidate drawings in the approved vocabulary (angular line work, one small filled diamond)
const dia = (x, y, r) => `<path d="M${x} ${+(y - r).toFixed(2)}l${r} ${r}-${r} ${r}-${r}-${r}z" fill="currentColor" stroke="none"/>`;
const P = (...d) => d.map((s) => `<path d="${s}"/>`).join('');
const LENS = 'M9 4h4l3 3v4l-3 3H9l-3-3V7z';
const CAND = {
  line: P('M5 19L19 5') + dia(5, 19, 1.6) + dia(19, 5, 1.6),
  reveal: P('M2.5 12L12 5.5 21.5 12 12 18.5z') + dia(12, 12, 2.2),
  zone: '<path d="M5 5h14v14H5z" stroke-dasharray="3 2.4"/>' + dia(12, 12, 1.8),
  addtoken: P('M8.5 3.5h7l5 5v7l-5 5h-7l-5-5v-7z', 'M12 8.5v7', 'M8.5 12h7'),
  zoomin: P(LENS, 'M14.5 14.5L20 20', 'M11 6.5v5', 'M8.5 9h5'),
  zoomout: P(LENS, 'M14.5 14.5L20 20', 'M8.5 9h5'),
  fit: P('M4 9V4h5', 'M20 9V4h-5', 'M4 15v5h5', 'M20 15v5h-5') + dia(12, 12, 1.8),
  newwindow: P('M14 4h6v6', 'M20 4l-9 9', 'M18 14v5H5V6h5'),
  collapse: P('M7 14l5-5 5 5', 'M6 19h12'),
  back: P('M14 6l-6 6 6 6'),
  next: P('M10 6l6 6-6 6'),
  unmet: P('M12 3.5l8.5 8.5-8.5 8.5L3.5 12z', 'M12 8.5v4.5') + dia(12, 16.2, 1.1),
  met: P('M12 3.5l8.5 8.5-8.5 8.5L3.5 12z', 'M8.5 12l2.4 2.6 4.6-5'),
  mastered: P('M12 3l9 9-9 9-9-9z') + dia(12, 12, 3.4),
  locked: P('M6.5 11h11v9h-11z', 'M9 11V8a3 3 0 016 0v3') + dia(12, 15.5, 1.3),
};
const G = (k) => GLYPH[k] || CAND[k];
const FAMILIES = [
  ['Table tools', [['Move', 'move', 1], ['Line', 'line'], ['Hide with fog', 'fog'], ['Reveal fog', 'reveal'], ['Zone', 'zone'], ['Add token', 'addtoken']], 'Move and Hide with fog already have approved symbols (shown ringed in style A as they are in the app today).'],
  ['Zoom', [['Zoom in', 'zoomin'], ['Zoom out', 'zoomout'], ['Fit map', 'fit']], ''],
  ['Windows', [['New window', 'newwindow'], ['Collapse', 'collapse']], 'Close stays the word "Close", as in the original design.'],
  ['Builder steps', [['Back', 'back'], ['Next', 'next']], ''],
  ['Status marks', [['Not met', 'unmet'], ['Met', 'met'], ['Mastered', 'mastered'], ['Locked', 'locked']], 'Today these are words.'],
];
const svg = (inner, { s = 22, sw = 1.5, round = false } = {}) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linejoin="${round ? 'round' : 'miter'}" stroke-linecap="${round ? 'round' : 'square'}">${inner}</svg>`;
const hex = (inner, on) => `<svg class="hx" width="46" height="46" viewBox="0 0 48 48" aria-hidden="true"><path d="M24 3l18 10.5v21L24 45 6 34.5v-21z" fill="${on ? 'var(--accent)' : 'var(--surface-0)'}" stroke="${on ? 'var(--accent)' : 'var(--line-strong)'}" stroke-width="2"/><g transform="translate(12 12)" color="${on ? 'var(--accent-ink)' : 'var(--accent)'}">${svg(inner, { s: 24, sw: 1.7 })}</g></svg>`;
const STYLES = [
  ['A', 'Original rings', 'Round gold rings with the original angular symbols, and a hover name. Exactly how the approved table looks today.',
    (l, g, on) => `<button type="button" class="b A ${on ? 'on' : ''}" aria-label="${l}">${svg(G(g))}</button>`],
  ['B', 'Words only', 'Plain text buttons in the pill style. What the app shows today for these buttons. No symbols to learn; uses the most room.',
    (l, g, on) => `<button type="button" class="b B ${on ? 'on' : ''}">${l}</button>`],
  ['C', 'Symbol and word', 'A small original-style symbol beside the word in a pill. Easy to read, and the word never depends on a hover.',
    (l, g, on) => `<button type="button" class="b C ${on ? 'on' : ''}">${svg(G(g), { s: 16, sw: 1.6 })}<span>${l}</span></button>`],
  ['D', 'Hex seals', 'The symbol inside a hexagon, like the staff badge shapes. A little larger and heavier; gold fill when switched on.',
    (l, g, on) => `<button type="button" class="b D" aria-label="${l}">${hex(G(g), on)}</button>`],
  ['E', 'Quiet outlines', 'Thin rounded line symbols with no frame, muted until hovered, gold underline when on. The lightest look.',
    (l, g, on) => `<button type="button" class="b E ${on ? 'on' : ''}" aria-label="${l}">${svg(G(g), { s: 22, sw: 1.35, round: true })}</button>`],
];
const css = read('public/css/tokens.css');
const cap = (l) => `<span class="cap">${l}</span>`;
const cell = (st, [l, g, on]) => `<div class="cell">${st[3](l, g, !!on)}${st[0] === 'B' || st[0] === 'C' ? '' : cap(l)}</div>`;
const card = (st) => `<section class="style" id="style-${st[0]}"><h2><span class="letter">${st[0]}</span> ${st[1]}</h2><p class="sub">${st[2]}</p>${FAMILIES.map(([name, items, note]) => `<div class="fam"><h3>${name}</h3><div class="row">${items.map((it) => cell(st, it)).join('')}</div>${note ? `<p class="note">${note}</p>` : ''}</div>`).join('')}</section>`;
const html = `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Button style choices - LyrianVTT</title>
<style>${css}
*{box-sizing:border-box}body{margin:0;background:var(--surface-0);color:var(--text);font-family:var(--font-body,system-ui,sans-serif);line-height:1.5}
.wrap{max-width:1100px;margin:0 auto;padding:28px 20px 60px}
h1{font-family:var(--font-display);color:var(--text-bright);margin:.2em 0}
h2{font-family:var(--font-display);color:var(--text-bright);margin:0 0 4px;font-size:1.2rem;display:flex;align-items:center;gap:10px}
h3{margin:0 0 8px;font-size:.78rem;letter-spacing:.12em;text-transform:uppercase;color:var(--text-muted);font-weight:600}
.sub{color:var(--text-muted);margin:0 0 14px}.note{color:var(--text-muted);font-size:.8rem;margin:8px 0 0}
.how{background:var(--surface-1);border:1px solid var(--line-strong);border-radius:10px;padding:14px 18px;margin:16px 0 26px}.how b{color:var(--text-bright)}
.letter{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:50%;background:var(--accent);color:var(--accent-ink);font-size:1rem}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(480px,1fr));gap:18px}
.style{background:var(--surface-1);border:1px solid var(--line);border-radius:12px;padding:18px 20px}
.fam{margin-top:14px}.row{display:flex;flex-wrap:wrap;gap:14px 16px;align-items:flex-start}
.cell{display:flex;flex-direction:column;align-items:center;gap:6px;min-width:58px}.cap{font-size:.7rem;color:var(--text-muted);text-align:center;max-width:78px;line-height:1.2}
.b{display:inline-flex;align-items:center;justify-content:center;font:inherit;padding:0;background:none;border:0;cursor:default;transition:border-color .15s,box-shadow .15s,color .15s}
.A{width:42px;height:42px;border-radius:50%;border:1.5px solid var(--line-strong);background:var(--surface-0);color:var(--accent)}
.A.on{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
.B{border:1px solid var(--line-strong);border-radius:50px;padding:6px 13px;font-size:.8125rem;color:var(--text)}
.B.on{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
.C{gap:6px;border:1px solid var(--line-strong);border-radius:50px;padding:5px 12px 5px 9px;font-size:.8125rem;color:var(--text)}.C svg{color:var(--accent)}
.D{color:var(--accent)}.hx{display:block}
.E{width:38px;height:38px;color:var(--text-muted);border-bottom:2px solid transparent}.E.on{color:var(--accent);border-bottom-color:var(--accent)}
.site{margin-top:26px;background:var(--surface-1);border:1px solid var(--line);border-radius:12px;padding:18px 20px}
.site .row{gap:10px 14px}.site .cell{min-width:74px}.site svg{color:var(--accent)}
.ic{display:grid;place-items:center;width:42px;height:42px;border:1px solid var(--line-strong);border-radius:8px;background:var(--surface-0)}
.reply{margin-top:26px;background:var(--surface-1);border:1px solid var(--accent);border-radius:12px;padding:16px 20px}
code{background:var(--surface-2);padding:1px 6px;border-radius:4px}
</style></head><body><div class="wrap">
<h1>Button style choices</h1>
<p class="sub">Version 1 · for the buttons that have no approved symbol yet</p>
<div class="how"><b>How this works.</b> You asked that no new button is added until you have picked a style. These are the buttons the original design never had. Today they show as plain words (style B) and nothing else is installed. The symbols below are drawings in the original vocabulary: angular lines and one small filled diamond. The approved ones (Move, Draw, Eraser, Hide with fog, Character sheet, GM controls, Turn order, Chat) are the real ones from the app.</div>
<div class="grid">${STYLES.map(card).join('')}</div>
<section class="site"><h2>Already in the app, waiting for your yes or no</h2><p class="sub">These site icons were added before the rule. The signed-in person mark is from your original design. Tell me which to keep, and which to replace with one of the styles above.</p>
<div class="row">${SITE.map(([k, d]) => `<div class="cell"><span class="ic">${svg(d, { s: 22, sw: 1.7 })}</span>${cap(k === 'person' ? 'person (original)' : k)}</div>`).join('')}</div></section>
<section class="reply"><h2>How to answer</h2><p class="sub" style="margin:0">Reply with one letter for everything (<code>A</code>), or a letter per group, for example <code>Table tools A, Zoom C, Windows B, Builder E, Marks B</code>. For the site icons say <code>keep all</code>, or name the ones to replace. A change request is fine too, for example "A, but with a heavier line".</p></section>
</div></body></html>`;
fs.writeFileSync(path.join(ROOT, 'docs/ux/button-styles.html'), html);
console.log('wrote docs/ux/button-styles.html', Math.round(html.length / 1024) + ' KB;', SITE.length, 'site icons;', Object.keys(GLYPH).length, 'approved symbols');

// ---- design canvas output (docs/ux/build-button-styles.mjs --canvas <dir>): one artboard per style, so each can be commented on ----
const ci = process.argv.indexOf('--canvas');
if (ci > 0) {
  const out = path.resolve(process.argv[ci + 1]);
  const dark = css.slice(css.indexOf('[data-theme="dark"]{'));
  const vars = {}; for (const m of dark.slice(0, dark.indexOf('\n}')).matchAll(/(--[\w-]+):\s*([^;]+);/g)) vars[m[1]] = m[2].trim();
  for (const m of css.matchAll(/^\s*(--font-(?:display|body)):\s*([^;]+);/gm)) vars[m[1]] = m[2].trim();
  const lit = (t) => t.replace(/var\((--[\w-]+)(?:,[^)]*)?\)/g, (_, k) => vars[k] || 'currentColor');
  const sheetCss = html.match(/\.wrap\{[\s\S]*?(?=<\/style>)/)[0];
  const baseCss = lit(sheetCss.replace(/\.wrap\{[^}]*\}\n/, '').replace(/\.grid\{[^}]*\}\n/, '').replace(/\.reply\{[^}]*\}\n/, '') + '\nbody{margin:0}').replace(/^/, '*{box-sizing:border-box}\n');
  const dc = (title, w, h, inner) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<style>
${baseCss}
</style>
</helmet>
<div style="width: ${w}px; height: ${h}px; box-sizing: border-box; padding: 26px 28px; background: ${vars['--surface-1']}; color: ${vars['--text']}; font-family: ${vars['--font-body']}; line-height: 1.5; overflow: hidden">
${lit(inner)}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${w},"height":${h}}}'>
class Component extends DCLogic {
renderVals() {
return {};
}
}
</script>
</body>
</html>
`;
  fs.mkdirSync(path.join(out, 'project'), { recursive: true });
  const W = 560, H = 640, boards = {}, order = [];
  const place = (file, x, y, w, h, title) => { boards[file] = { x, y, w, h, title }; order.push(file); };
  const files = {};
  files['Main.dc.html'] = dc('How to choose', W, H, `<h2 style="margin:0 0 8px">Button style choices</h2><p class="sub">Version 1. For the buttons that have no approved symbol yet.</p>
<p>You asked that no new button is added until you have picked a style. These are the buttons the original design never had. Today they show as plain words (style B) and nothing else is installed.</p>
<p>The symbols are drawings in the original vocabulary: angular lines and one small filled diamond. Move, Hide with fog and the other approved symbols are the real ones from the app.</p>
<h3 style="margin-top:22px">How to answer</h3>
<p>Reply in chat with one letter for everything (<b>A</b>), or one per group: <b>Table tools A, Zoom C, Windows B, Builder steps E, Status marks B</b>. For the site icons say <b>keep all</b> or name the ones to replace. A change request is fine too, for example "A, but with a heavier line". You can also comment on any board.</p>`);
  place('Main.dc.html', 0, 0, W, H, 'How to choose');
  STYLES.forEach((st, i) => {
    const f = `Style-${st[0]}.dc.html`;
    files[f] = dc(`${st[0]} ${st[1]}`, W, H, `<h2><span class="letter">${st[0]}</span> ${st[1]}</h2><p class="sub">${st[2]}</p>${FAMILIES.map(([name, items, note]) => `<div class="fam"><h3>${name}</h3><div class="row">${items.map((it) => cell(st, it)).join('')}</div>${note ? `<p class="note">${note}</p>` : ''}</div>`).join('')}`);
    const k = i + 1; place(f, (k % 3) * 640, Math.floor(k / 3) * 760, W, H, `${st[0]} ${st[1]}`);
  });
  files['Site-icons.dc.html'] = dc('Site icons', 1840, 360, `<h2>Already in the app, waiting for your yes or no</h2><p class="sub">These site icons were added before the rule. The signed-in person mark is from your original design. Tell me which to keep, and which to replace with one of the styles.</p><div class="row">${SITE.map(([k, d]) => `<div class="cell"><span class="ic">${svg(d, { s: 22, sw: 1.7 })}</span>${cap(k === 'person' ? 'person (original)' : k)}</div>`).join('')}</div>`);
  place('Site-icons.dc.html', 0, 1520, 1840, 360, 'Site icons');
  for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(out, 'project', f), t);
  fs.writeFileSync(path.join(out, 'project', 'canvas.json'), JSON.stringify({ v: 3, createdOnFiles: { v: 1, at: new Date().toISOString().replace(/\.\d+Z$/, 'Z') }, title: 'Button style choices', launch: { view: 'canvas' }, pages: [], boards, order, notes: {}, designSystems: [] }, null, 1));
  console.log('canvas files in', out, Object.keys(files).join(', '));
}
