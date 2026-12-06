// bundle_table.mjs: packs the APP's real game-table front end (public/js/table/*) plus a stand-in server (proto/table_mock.js)
// into one self-contained HTML file. Nothing in the table UI is re-implemented: when the app's table code changes, rerun this.
//   node prototype/bundle-table.mjs [outFile]      (npm run proto:table)
import fs from 'node:fs'; import path from 'node:path';
import { bundleModules } from './lib/modbundle.mjs';
const APP = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), ROOT = APP;
const OUT = process.argv[2] || path.join(APP, 'prototype/dist/table.html');
const pkgv = JSON.parse(fs.readFileSync(APP + '/package.json', 'utf8')).version;
const VERSION = pkgv;
const d = new Date(); const pad = (n) => String(n).padStart(2, '0');
const BUILT = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

const ENTRIES = [APP + '/prototype/table-mock.js', APP + '/public/js/table/main.js'];
const EXTRA = { 'public/js/table/map.js': ['ROWS'], 'public/js/table/windows.js': ['STEP'] };   // `export const A = 1, B = 2;`
const PATCH = {
  'public/js/table/main.js': [
    // pop-out windows are separate browser pages of the app; a prototype page cannot open them
    // the prototype has one sample table, so no ?game= is needed
    ["const gameId = q.get('game');", "const gameId = q.get('game') || 'gam_proto';"],
    ['function popout(k) {', "function popout(k) { say('Pop-out windows open in their own browser window in the app. In this prototype they stay in the table.'); return;"],
  ],
};
const { code: bundle, ids } = bundleModules({ root: APP, entries: ENTRIES.map((e) => path.relative(APP, e)), patch: PATCH, extra: EXTRA });
const order = ids;
const css = (f) => fs.readFileSync(path.join(APP, 'public/css', f), 'utf8');
const PCSS = `
html.proto,html.proto body.tbl{overflow:hidden}
html.proto #app{height:calc(100% - 34px)}
html.proto .tapp{height:calc(100vh - 34px);height:calc(100dvh - 34px)}
@media (max-width:560px){.protobar{gap:6px;padding:0 6px}.protobar .pb-l{font-size:0}.protobar .pb-l select{font-size:13px}.protobar .pb-v{display:none}}
.protobar{position:relative;z-index:120;display:flex;align-items:center;gap:10px;height:34px;padding:0 10px;overflow-x:auto;white-space:nowrap;background:#0a0b12;border-bottom:1px solid var(--line-strong);font:13px/1 var(--font-body)}
.protobar .pb-tag{padding:3px 8px;border-radius:50px;border:1px solid var(--accent);color:var(--accent);font-size:11px;letter-spacing:.12em;text-transform:uppercase}
.protobar .pb-l{display:flex;align-items:center;gap:6px;color:var(--text-muted,#a89c8a)}
.protobar select,.protobar .pb-b,.protobar .pb-a{font:inherit;color:var(--text);background:var(--surface-1);border:1px solid var(--line-strong);border-radius:8px;padding:5px 9px;min-height:26px;cursor:pointer;text-decoration:none}
.protobar .pb-v{margin-left:auto;color:var(--text-muted,#a89c8a);font-size:12px}
.protobar .pb-pop{position:fixed;top:36px;left:10px;z-index:300;width:min(460px,calc(100vw - 20px));white-space:normal;padding:12px 14px;border-radius:10px;background:var(--surface-1);border:1px solid var(--line-strong);box-shadow:0 8px 30px rgba(0,0,0,.5);font:13px/1.5 var(--font-body);color:var(--text)}
.protobar .pb-pop[hidden]{display:none}
`;
const html = `<!doctype html>
<html lang="en" data-theme="dark" data-flow="hearth" data-motion="auto" data-table="classic">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>LyrianVTT Table Prototype</title>
<style>
${css('tokens.css')}
${css('app.css').replace(/@import url\("tokens.css"\);?/, '')}
${css('table.css')}
${PCSS}
</style>
</head>
<body class="tbl">
<div id="app" aria-live="off"><div class="tnote"><h1>Opening the table</h1><p class="sub">One moment.</p></div></div>
<div id="over"></div>
<div id="toast" role="status" aria-live="polite" data-testid="toast"></div>
<div id="announce" class="sr" role="status" aria-live="polite"></div>
<script>
window.__PROTO_BUILD = ${JSON.stringify({ version: VERSION, built: BUILT })};
${bundle}
</script>
</body>
</html>
`;
fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, html);
console.log(`bundled ${order.length} modules, ${(html.length / 1024).toFixed(0)} KB -> ${OUT} (v${VERSION}, ${BUILT})`);
console.log(order.join(', '));
