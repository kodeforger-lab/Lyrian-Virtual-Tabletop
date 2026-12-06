// v0.3.7: the table code is split by topic. These tests keep it that way: each topic file holds only its own routes, nothing is
// registered twice or lost, and on the browser side only context.js owns the shared values.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const DIR = 'server/routes/table/';
const TOPIC = {
  'expedition.js': /\/expedition/,
  'links.js': /\/props\/(search|:pid\/(check|travel))$/,
  'props.js': /\/props(\/|$)/,
  'actions.js': /\/tokens\/:tid\/(actions\/use|pool)$/,
  'loot.js': /\/loot|\/characters\/:cid\/give$/,
  'characters.js': /\/table\/characters\/|\/new-turn$/,
  'initiative.js': /\/initiative/,
  'chat.js': /\/table\/(chat|roll|reveal|abilities|ping)/,
  'tokens.js': /\/tokens|\/groups/,
  'layouts.js': /\/table-layout$|\/table\/my-layout$/,
  'compendium.js': /\/table\/homebrew$/,
};
const routesIn = (file) => [...fs.readFileSync(DIR + file, 'utf8').matchAll(/^\s*r\.(get|post|put|patch|del|add)\((?:'(GET|POST)', )?'([^']+)'/gm)].map((m) => `${(m[2] || m[1]).toUpperCase()} ${m[3]}`);

test('the table routes live in server/routes/table/, one file per topic, and the old single file is gone', () => {
  assert.equal(fs.existsSync('server/routes/table.js'), false);
  assert.deepEqual(fs.readdirSync(DIR).sort(), ['actions.js', 'characters.js', 'chat.js', 'compendium.js', 'expedition.js', 'index.js', 'initiative.js', 'layouts.js', 'links.js', 'loot.js', 'props.js', 'scenes.js', 'shared.js', 'tokens.js']);
  assert.match(fs.readFileSync('server/app.js', 'utf8'), /'\.\/routes\/table\/index\.js'/);
});

test('every table route is registered exactly once, in the file for its topic; shared.js and index.js register none', () => {
  const seen = new Map(); let total = 0;
  for (const file of fs.readdirSync(DIR)) {
    const routes = routesIn(file);
    if (file === 'shared.js' || file === 'index.js') { assert.deepEqual(routes, [], `${file} must not register routes`); continue; }
    assert.ok(routes.length > 0, `${file} registers routes`);
    for (const r of routes) {
      assert.equal(seen.has(r), false, `${r} is in ${seen.get(r)} and ${file}`); seen.set(r, file); total += 1;
      const path = r.split(' ')[1]; const home = Object.keys(TOPIC).find((k) => TOPIC[k].test(path)) || 'scenes.js';
      assert.equal(file, home, `${r} belongs in ${home}`);
    }
  }
  assert.equal(total, 77);   // 0.5.0: token actions (2) and the Props layer (8); 0.5.4: search, check, travel; 0.5.5: the expedition planner (11)
  void 53;   // the 49 table routes from before the split, plus my-layout (GET, PUT, DELETE) in 0.4.0
});

test('no table file is large again: the server files stay under 24 KB and the browser page file under 20 KB', () => {
  for (const file of fs.readdirSync(DIR)) assert.ok(fs.statSync(DIR + file).size < 24000, `${file} is ${fs.statSync(DIR + file).size} bytes`);
  assert.ok(fs.statSync('public/js/table/main.js').size < 20000);
});

test('in the browser, the shared table values are declared in context.js and changed only by setCtx', () => {
  const ctx = fs.readFileSync('public/js/table/context.js', 'utf8');
  for (const name of ['store', 'ui', 'act', 'chan']) {
    assert.match(ctx, new RegExp(`^export let ${name};$`, 'm'));
    for (const f of ['main.js', 'view.js', 'dialogs.js', 'winctl.js']) {
      const src = fs.readFileSync('public/js/table/' + f, 'utf8');
      assert.doesNotMatch(src, new RegExp(`(^|[;{(]\\s*)${name} = `, 'm'), `${f} must not assign ${name}`);
      assert.doesNotMatch(src, new RegExp(`\\blet [^;]*\\b${name}\\b`), `${f} must not redeclare ${name}`);
    }
  }
  assert.match(fs.readFileSync('public/js/table/main.js', 'utf8'), /setCtx\(\{ store: st \}\)/);
});

test('v0.4.1: no file of the table page imports another in a circle', () => {
  const dir = 'public/js/table/'; const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'));
  const deps = new Map(files.map((f) => [f, [...fs.readFileSync(dir + f, 'utf8').matchAll(/^import [^;]*? from '\.\/([\w-]+\.js)';/gm)].map((m) => m[1])]));
  const state = new Map(); const trail = [];
  const walk = (f) => { if (state.get(f) === 2) return; assert.notEqual(state.get(f), 1, `import circle: ${[...trail, f].join(' -> ')}`); state.set(f, 1); trail.push(f); for (const d of deps.get(f) || []) walk(d); trail.pop(); state.set(f, 2); };
  for (const f of files) walk(f);
  for (const f of files) if (f !== 'main.js') assert.equal((deps.get(f) || []).includes('main.js'), false, `${f} must not import main.js`);
});
