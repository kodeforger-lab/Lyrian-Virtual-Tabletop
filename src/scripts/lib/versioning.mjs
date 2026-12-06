// The app's version number, written MAJOR.MILESTONE.SAVE (for example 0.2.14). See docs/VERSIONING.md.
//   every saved build   -> the last number goes up        0.2.14 -> 0.2.15
//   a large milestone   -> the middle number goes up, the last goes back to 0        0.2.15 -> 0.3.0
// The first number stays 0 until the owner decides the app is 1.0. The one place the number is kept is package.json.
export const VERSION_RE = /^(\d+)\.(\d+)\.(\d+)$/;

export function parseVersion(v) {
  const m = VERSION_RE.exec(String(v).trim());
  if (!m) throw new Error(`"${v}" is not a version like 0.2.14 (three numbers with dots).`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function bump(version, kind) {
  const [a, b, c] = parseVersion(version);
  if (kind === 'save') return `${a}.${b}.${c + 1}`;
  if (kind === 'milestone') return `${a}.${b + 1}.0`;
  throw new Error(`Unknown kind "${kind}": use save or milestone.`);
}

// The newest CHANGELOG entry must be the version in package.json, so a build is never saved under a number the history does not know.
export function changelogProblem(version, changelog) {
  const m = /^## v(\d+\.\d+\.\d+)\b/m.exec(String(changelog));
  if (!m) return 'CHANGELOG.md has no "## vX.Y.Z" heading at all.';
  if (m[1] === version) return null;
  return `CHANGELOG.md's newest entry is v${m[1]} but package.json says ${version}: add a "## v${version}" entry at the top of CHANGELOG.md (or correct package.json).`;
}

// Change only the version line of package.json text, so the rest of the file stays exactly as it was.
export function withVersion(packageText, next) {
  if (!/"version"\s*:\s*"[^"]*"/.test(packageText)) throw new Error('package.json has no "version" line.');
  return packageText.replace(/("version"\s*:\s*")[^"]*(")/, `$1${next}$2`);
}
