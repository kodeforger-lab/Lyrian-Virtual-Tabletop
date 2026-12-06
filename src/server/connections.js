// Pluggable source of official rules data. The SIMULATED adapter works from sample data. The OFFICIAL adapter compares staff records with the
// official wording installed on this computer (server/data/official.js). Neither opens a network connection: the only things that ever talk to
// Angel's Sword are the admin's "Check for new version" and "Roll in" actions (server/routes/officialsync.js).
// ctx.installed() describes the installed copy; ctx.lookup(record) gives its wording for a staff record (string, or null when it has no match).
// Credentials are encrypted at rest (AES-256-GCM) with a server-side key and are never returned by any endpoint or written to any log.
import crypto from 'node:crypto';
import fs from 'node:fs';

export const ADAPTERS = [
  { id: 'simulated', label: 'Simulated official site', simulated: true },
  { id: 'official', label: 'Official data (installed copy)', simulated: false },
];

// Key: LYRIANVTT_SECRET (any string, hashed) if set; else a random key kept in a 0600 file next to the database; else (in-memory DB) per process.
export function loadSecret(dbFile) {
  if (process.env.LYRIANVTT_SECRET) return crypto.createHash('sha256').update(process.env.LYRIANVTT_SECRET).digest();
  if (!dbFile || dbFile === ':memory:') return crypto.randomBytes(32);
  const file = `${dbFile}.key`;
  try { const k = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex'); if (k.length === 32) return k; } catch { /* first run */ }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(file, key.toString('hex'), { mode: 0o600 });
  return key;
}
export function seal(key, plain) {
  const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}
export function unseal(key, blob) {
  const [ver, iv, tag, ct] = String(blob).split(':');
  if (ver !== 'v1') throw new Error('unknown credential format');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64')); d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
}

export const simulatedOfficialText = (name) => `Sample official text for "${name}" (simulated, not from the real site).`;

const NOT_AVAILABLE = 'No official data is installed on this computer. Roll in a version first, or switch to the simulated source to try the flow.';
const here = (ctx) => { const i = ctx && ctx.installed ? ctx.installed() : null; return i && i.version ? i : null; };
const adapters = {
  // ctx = { counts: {monsters, abilities, rulebook, compendium} } read from local tables by the caller.
  simulated: {
    test: () => ({ ok: true, message: 'The simulated source answered. No network was used.' }),
    sync: (cfg, ctx) => {
      const summary = {}; for (const k of ['monsters', 'abilities', 'rulebook', 'compendium']) if (cfg.pull && cfg.pull[k]) summary[k] = ctx.counts[k] || 0;
      return { ok: true, message: 'Simulated sync finished.', summary };
    },
    officialText: (record) => simulatedOfficialText(record.name),
  },
  official: {
    test: (cfg, ctx) => { const i = here(ctx); return i ? { ok: true, message: `Official data ${i.version} is installed on this computer. This button does not contact Angel's Sword; use "Check for new version" for that.` } : { ok: false, message: NOT_AVAILABLE }; },
    sync: (cfg, ctx) => { const i = here(ctx); return i ? { ok: true, message: `Nothing to pull: official data ${i.version} is installed. Use "Check for new version" to ask whether a newer one exists.`, summary: {} } : { ok: false, message: NOT_AVAILABLE }; },
    officialText: (record, ctx) => { if (!here(ctx)) throw Object.assign(new Error(NOT_AVAILABLE), { notAvailable: true }); return ctx.lookup(record); },
  },
};
export const adapterFor = (id) => adapters[id] || adapters.official;
