// modbundle.mjs: packs ES modules into one script without a bundler dependency. Each module becomes a function that runs once on first
// __req(id); `import ... from` becomes a destructuring of __req(); `import('x.js')` becomes a resolved promise of the same. Used by the
// prototype builders so the artifacts run the app's own source, not a copy of it.
import fs from 'node:fs'; import path from 'node:path';

export function bundleModules({ root, entries, patch = {}, extra = {}, overrides = {}, nodeCrypto = true }) {
  const idOf = (f) => path.relative(root, f);
  const mods = new Map(); const order = [];
  const abs = (p) => path.resolve(root, p);
  const over = Object.fromEntries(Object.entries(overrides).map(([k, v]) => [abs(k), abs(v)]));
  function load(f) {
    if (mods.has(f)) return; mods.set(f, null);
    const id = idOf(f);
    let src = fs.readFileSync(over[f] || f, 'utf8');
    for (const [a, b] of patch[id] || []) { const n = src.split(a).length - 1; if (n !== 1) throw new Error(`patch for ${id} matched ${n} times: ${a}`); src = src.replace(a, b); }
    if (nodeCrypto && /node:crypto/.test(src)) src = src.replace(/^import crypto from 'node:crypto';/m, "const crypto = { randomInt(a, b) { const n = b - a, lim = Math.floor(0x100000000 / n) * n, u = new Uint32Array(1); let x; do { globalThis.crypto.getRandomValues(u); x = u[0]; } while (x >= lim); return a + (x % n); } };");
    const deps = []; const names = [];
    src = src.replace(/^import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"];?[ \t]*$/gm, (_, clause, spec) => {
      const dep = path.resolve(path.dirname(f), spec); deps.push(dep);
      const key = JSON.stringify(idOf(dep)); const parts = [];
      let rest = clause.trim(); const ns = /^\*\s+as\s+([\w$]+)$/.exec(rest);
      if (ns) return `const ${ns[1]} = __req(${key});`;
      const def = /^([\w$]+)\s*(?:,\s*)?(.*)$/.exec(rest); if (def && !rest.startsWith('{')) { parts.push(`const ${def[1]} = __req(${key}).default;`); rest = def[2].trim(); }
      const nm = /^\{([\s\S]*)\}$/.exec(rest); if (nm) parts.push(`const { ${nm[1].split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.replace(/\s+as\s+/, ': ')).join(', ')} } = __req(${key});`);
      return parts.join(' ');
    });
    src = src.replace(/^import\s+['"][^'"]+['"];?[ \t]*$/gm, '');
    // import('./x.js') with a literal path: the module is already in the bundle
    src = src.replace(/\bimport\(\s*(['"])([^'"]+)\1\s*\)/g, (_, q, spec) => { const dep = path.resolve(path.dirname(f), spec.replace(/\?.*$/, '')); deps.push(dep); return `Promise.resolve().then(() => __req(${JSON.stringify(idOf(dep))}))`; });
    src = src.replace(/^export\s+(async\s+function|function|class|const|let|var)\s+([\w$]+)/gm, (_, kind, name) => { names.push(name); return `${kind} ${name}`; });
    let dflt = '';
    src = src.replace(/^export\s+default\s+(async\s+)?function\s*([\w$]*)\s*\(/m, (_, a, name) => { if (!name) throw new Error(`anonymous default export in ${id}`); dflt = name; return `${a || ''}function ${name}(`; });
    src = src.replace(/^export\s*\{([^}]*)\};?[ \t]*$/gm, (_, list) => { for (const s of list.split(',').map((x) => x.trim()).filter(Boolean)) names.push(s.split(/\s+as\s+/).pop()); return ''; });
    for (const n of extra[id] || []) names.push(n);
    if (/^export\s/m.test(src)) throw new Error(`unhandled export syntax in ${id}`);
    if (/\bimport\s*\([^()]*\)(?!\s*\{)|import\.meta/.test(src.replace(/^\s*\/\/.*$/gm, ''))) throw new Error(`dynamic import or import.meta in ${id}`);
    for (const dep of deps) load(dep);
    mods.set(f, `__def(${JSON.stringify(id)}, function () {\n${src}\nreturn { ${[...new Set(names)].join(', ')}${dflt ? `${names.length ? ', ' : ''}default: ${dflt}` : ''} };\n});`); order.push(f);
  }
  for (const e of entries) load(abs(e));
  const code = `const __mods = {}, __cache = {};
function __def(id, fn) { __mods[id] = fn; }
function __req(id) { if (!(id in __cache)) { if (!__mods[id]) throw new Error('missing module ' + id); __cache[id] = {}; __cache[id] = __mods[id](); } return __cache[id]; }
${order.map((f) => mods.get(f)).join('\n')}
${entries.map((e) => `__req(${JSON.stringify(idOf(abs(e)))});`).join('\n')}`;
  return { code: code.replace(/<\/script/gi, '<\\/script'), ids: order.map(idOf) };
}
