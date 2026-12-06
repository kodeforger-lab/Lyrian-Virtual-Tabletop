// Do the docs still point at things that exist? Pure functions, so they can be tested without touching the disk.
// Looks only at what a person would copy or open: `npm run <name>` and `server/...`, `public/...`, `scripts/...`, `docs/...`,
// `tests/...`, `team/...` paths written in backticks.
// Not looked at: CHANGELOG.md (history may name things since retired), globs and placeholders, and folders the app makes or fills later.
const GENERATED = [/^public\/art\/official(\/|$)/, /^data(\/|$)/, /^tests\/e2e\/(out|shots)(\/|$)/];

export function findDocProblems(text, file, { scripts = {}, exists = () => true } = {}) {
  const out = [];
  for (const m of text.matchAll(/npm run ([a-z][a-z0-9:-]*)/g)) {
    if (!Object.prototype.hasOwnProperty.call(scripts, m[1])) out.push(`${file}: "npm run ${m[1]}" is not a script in package.json`);
  }
  for (const m of text.matchAll(/`((?:server|public|scripts|docs|tests|team)\/[A-Za-z0-9_./-]+)`/g)) {
    if (/\.\.\./.test(m[1])) continue;                 // "server/routes/..." is a placeholder, not a path
    const p = m[1].replace(/[.,;:]+$/, '');
    if (GENERATED.some((g) => g.test(p))) continue;
    if (!exists(p)) out.push(`${file}: \`${p}\` does not exist`);
  }
  return out;
}
