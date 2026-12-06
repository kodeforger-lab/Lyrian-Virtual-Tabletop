// Is this Node new enough? Kept free of any import that needs the built-in SQLite, so it can run (and explain) on a Node that
// does not have it. The start script and the tools load everything else only after this passes.
export const MIN_NODE = [22, 5];
export function nodeProblem(version = process.versions.node) {
  const [maj, min] = String(version).split('.').map((n) => parseInt(n, 10));
  if (Number.isFinite(maj) && (maj > MIN_NODE[0] || (maj === MIN_NODE[0] && min >= MIN_NODE[1]))) return null;
  return `Node ${version} is too old. LyrianVTT needs Node ${MIN_NODE.join('.')} or later, because it uses the SQLite that comes built into Node. Get the current LTS version from https://nodejs.org, then run this again. (Check with: node --version)`;
}
// For the command-line entry points: say it plainly and stop, instead of a stack trace about a missing module.
export function requireNode(what = 'LyrianVTT') {
  const p = nodeProblem();
  if (p) { console.error(`${what} could not start.\n${p}`); process.exit(1); }
}
