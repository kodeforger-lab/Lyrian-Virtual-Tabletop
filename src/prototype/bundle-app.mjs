// bundle-app.mjs: the App Preview. Packs the app's whole front end (public/js, css, index.html) plus the stand-in server in prototype/app/
// into one self-contained HTML file. The pages, layout, rules and wording are the app's own; nothing is redrawn. Re-run after any app change.
//   python3 prototype/app/record.py      (only when the data or the seeded story should change)
//   node prototype/bundle-app.mjs [outFile]      (npm run proto:app)
import fs from 'node:fs'; import path from 'node:path';
import { bundleModules } from './lib/modbundle.mjs';
const APP = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = process.argv[2] || path.join(APP, 'prototype/dist/app.html');
const VERSION = JSON.parse(fs.readFileSync(APP + '/package.json', 'utf8')).version;
const d = new Date(); const pad = (n) => String(n).padStart(2, '0');
const BUILT = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const TAPE = fs.readFileSync(path.join(APP, 'prototype/app/tape.json'), 'utf8');

const { code, ids } = bundleModules({
  root: APP,
  entries: ['prototype/app/app-mock.js', 'public/js/main.js'],
  overrides: { 'server/lib/http.js': 'prototype/app/shims/http.js', 'server/lib/util.js': 'prototype/app/shims/util.js' },
  patch: {
    // a failed page load is retried at a cache-busting URL in the app; everything is already in this file
    'public/js/view.js': [["return await import('./pages/' + name + '.js?r=' + Date.now());", 'throw e;']],
    // the game table is its own page in the app; here it is the separate table prototype
    'public/js/pages/room.js': [["go() { location.href = 'table.html?game='", "go() { return window.__protoTable(); location.href = 'table.html?game='"]],
  },
});

// The preview bar sits above the app. The app's sticky and fixed offsets are written from the top of the window, so they are moved down by the bar's height.
const css = (f) => fs.readFileSync(path.join(APP, 'public/css', f), 'utf8');
const mustHave = (s, a) => { if (!s.includes(a)) throw new Error('css patch target missing: ' + a); };
let app = css('app.css').replace(/@import url\("tokens.css"\);?/, '');
for (const a of ['.top{position:sticky;top:0', 'min-height:100vh;display:flex', '.prevribbon{position:sticky;top:0']) mustHave(app, a);
app = app.replace('.top{position:sticky;top:0', '.top{position:sticky;top:var(--pxoff)').replace('.prevribbon{position:sticky;top:0', '.prevribbon{position:sticky;top:var(--pxoff)')
  .replace(/top:var\(--topbar-h\)/g, 'top:calc(var(--topbar-h) + var(--pxoff))').replace(/inset:var\(--topbar-h\) 0 0 0/g, 'inset:calc(var(--topbar-h) + var(--pxoff)) 0 0 0')
  .replace(/top:calc\(var\(--topbar-h\) \+ /g, 'top:calc(var(--topbar-h) + var(--pxoff) + ').replace(/calc\(100vh/g, 'calc(100vh - var(--pxoff)').replace('min-height:100vh;display:flex', 'min-height:calc(100vh - var(--pxoff));display:flex');
if (/[^-]100vh/.test(app.replace(/calc\(100vh - var\(--pxoff\)/g, ''))) throw new Error('an unpatched 100vh remains in app.css');
const bld = css('builder.css').replace('top:12px', 'top:calc(12px + var(--pxoff))');
const PCSS = `
:root{--pxoff:34px}
html[data-embed="1"]{--pxoff:0px}
html[data-embed="1"] #pxbar{display:none}
body{padding-top:var(--pxoff)}
#pxbar{position:fixed;top:0;left:0;right:0;height:var(--pxoff);z-index:650}
.protobar{display:flex;align-items:center;gap:10px;height:var(--pxoff);padding:0 10px;overflow-x:auto;white-space:nowrap;background:#0a0b12;border-bottom:1px solid var(--line-strong);font:13px/1 var(--font-body,system-ui)}
.protobar .pb-tag{padding:3px 8px;border-radius:50px;border:1px solid var(--accent);color:var(--accent);font-size:11px;letter-spacing:.12em;text-transform:uppercase}
.protobar .pb-l{display:flex;align-items:center;gap:6px;color:var(--text-muted,#a89c8a)}
.protobar select,.protobar .pb-b{font:inherit;color:var(--text);background:var(--surface-1);border:1px solid var(--line-strong);border-radius:8px;padding:5px 9px;min-height:26px;cursor:pointer}
.protobar .pb-v{margin-left:auto;color:var(--text-muted,#a89c8a);font-size:12px}
.protobar .pb-pop{position:fixed;top:36px;left:10px;z-index:660;width:min(460px,calc(100vw - 20px));white-space:normal;padding:12px 14px;border-radius:10px;background:var(--surface-1);border:1px solid var(--line-strong);box-shadow:0 8px 30px rgba(0,0,0,.5);font:13px/1.5 var(--font-body,system-ui);color:var(--text)}
.protobar .pb-pop p{margin:0 0 8px}.protobar .pb-pop a{color:var(--accent)}
@media (max-width:560px){.protobar{gap:6px;padding:0 6px}.protobar .pb-l{font-size:0}.protobar .pb-v{display:none}}
`;
const index = fs.readFileSync(path.join(APP, 'public/index.html'), 'utf8');
const body = /<body>([\s\S]*?)<script type="module"/.exec(index)[1];
const html = `<!doctype html>
<html lang="en" data-theme="dark" data-flow="hearth" data-motion="auto" data-phonenav="tabs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>LyrianVTT App Preview</title>
<style>
${css('tokens.css')}
${app}
${bld}
${PCSS}
</style>
</head>
<body>
<div id="pxbar"></div>
${body}
<script type="application/json" id="tape">${TAPE.replace(/<\/script/gi, '<\\/script')}</script>
<script>
window.__PROTO_BUILD = ${JSON.stringify({ version: VERSION, built: BUILT })};
${code}
</script>
</body>
</html>
`;
fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, html);
console.log(`bundled ${ids.length} modules, ${(html.length / 1024).toFixed(0)} KB -> ${OUT} (v${VERSION}, ${BUILT})`);
