// routes/officialsource.js (v0.5.6, split out of staffcontent.js): the connection to the official source, pulling its text in, and the
// roll-outs where a new official text meets a staff edit (keep ours, take theirs, or roll back). Community content (homebrew, submissions,
// approval) stays in staffcontent.js. Authority is in the route options, as before; every change to shared content runs inside db.tx.
import { v } from '../lib/validate.js';
import { E } from '../lib/http.js';
import { newId, iso, parseJson, jstr } from '../lib/util.js';
import { audit } from '../common.js';
import { ADAPTERS, adapterFor, loadSecret, seal } from '../connections.js';
import { officialTextFor, activeVersion } from '../data/official.js';

export function register(app) {
  const r = app.router; const db = app.db;
  const key = loadSecret(app.config.dbFile);
  const now = () => app.clock.now();
  // ---------------------------------------------------------------- connection to the official source
  const DEFAULT_CONN = { adapter: 'simulated', url: '', auth: 'none', pull: { monsters: true, abilities: true, rulebook: false, compendium: true }, keep: 'review', autoSync: false, state: 'Not connected', lastSync: null };
  const kvGet = (k) => { const row = db.get('SELECT value FROM site_kv WHERE key = ?', k); return row ? row.value : null; };
  const kvSet = (k, val) => db.run('INSERT INTO site_kv (key, value, version, updated_at) VALUES (?,?,1,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', k, val, now());
  const connCfg = () => ({ ...DEFAULT_CONN, ...parseJson(kvGet('connection'), {}) });
  const connLog = (kind, ok, note, user) => db.run('INSERT INTO connection_log (at, kind, ok, note, by_id) VALUES (?,?,?,?,?)', now(), kind, ok ? 1 : 0, String(note).slice(0, 300), user ? user.id : null);
  const connOut = () => { const c = connCfg(); return { config: { ...c, credentialSaved: !!kvGet('connection_credential') }, adapters: ADAPTERS, log: db.all('SELECT at, kind, ok, note FROM connection_log ORDER BY id DESC LIMIT 30').map((l) => ({ at: iso(l.at), kind: l.kind, ok: !!l.ok, message: l.note })) }; };
  r.get('/api/staff/connections', { auth: 'staff' }, () => connOut());
  r.put('/api/staff/connections', {
    auth: 'admin',
    schema: v.obj({ adapter: v.oneOf(ADAPTERS.map((a) => a.id)), url: v.str({ max: 200, pattern: /^(https?:\/\/[^\s]+)?$/ }), auth: v.oneOf(['none', 'token', 'basic']), credential: v.opt(v.nul(v.str({ min: 1, max: 500, trim: false }))),
      pull: v.obj({ monsters: v.bool(), abilities: v.bool(), rulebook: v.bool(), compendium: v.bool() }), keep: v.oneOf(['review', 'official', 'staff']), autoSync: v.bool() }),
  }, (ctx) => db.tx(() => {
    const b = ctx.body; const c = connCfg();
    const next = { ...c, adapter: b.adapter, url: b.url, auth: b.auth, pull: b.pull, keep: b.keep, autoSync: b.autoSync, state: c.adapter === b.adapter ? c.state : 'Not connected' };
    kvSet('connection', jstr(next));
    if (b.credential) kvSet('connection_credential', seal(key, b.credential));
    else if (b.credential === null) db.run("DELETE FROM site_kv WHERE key = 'connection_credential'");
    connLog('config', true, `Saved settings for the ${b.adapter} source.`, ctx.user);
    audit(app, ctx.user, 'Changed the connection', `${b.adapter}${b.credential ? ' (credential replaced)' : ''}`);
    return connOut();
  }));
  const countsNow = () => ({ monsters: db.get('SELECT COUNT(*) AS n FROM compendium_official').n, abilities: db.get("SELECT COUNT(*) AS n FROM content_records WHERE kind = 'Ability' AND status != 'Retired'").n, rulebook: db.get('SELECT COUNT(*) AS n FROM rulebook_sections').n, compendium: db.get('SELECT COUNT(*) AS n FROM compendium_official').n });
  const setState = (state, sync) => { const c = connCfg(); kvSet('connection', jstr({ ...c, state, ...(sync ? { lastSync: iso(now()) } : {}) })); };
  // what the adapters may look at: the installed official copy (no network)
  const adapterCtx = (extra = {}) => ({ installed: () => { const v = activeVersion(); return v ? { version: v } : null; }, lookup: (rec) => officialTextFor(rec.kind, rec.name), ...extra });
  app.connLog = connLog;
  r.post('/api/staff/connections/test', { auth: 'admin' }, (ctx) => {
    app.rateLimit(ctx, 'conn', 20, 60 * 1000);
    const res = adapterFor(connCfg().adapter).test(connCfg(), adapterCtx()); setState(res.ok ? 'Connected' : 'Not available');
    connLog('test', res.ok, res.message, ctx.user);
    return { ok: res.ok, message: res.message };
  });
  r.post('/api/staff/connections/sync', { auth: 'admin' }, (ctx) => {
    app.rateLimit(ctx, 'conn', 20, 60 * 1000);
    const cfg = connCfg(); const res = adapterFor(cfg.adapter).sync(cfg, adapterCtx({ counts: countsNow() })); setState(res.ok ? 'Connected' : 'Not available', res.ok);
    connLog('sync', res.ok, res.ok ? `Pulled ${Object.entries(res.summary).map(([k, n]) => `${n} ${k}`).join(', ') || 'nothing (no groups selected)'}.` : res.message, ctx.user);
    audit(app, ctx.user, 'Ran a sync', cfg.adapter);
    return res.ok ? { ok: true, summary: res.summary } : { ok: false, message: res.message };
  });

  // ---------------------------------------------------------------- roll-outs: official text meets staff edits
  const roOut = (x) => { const s = parseJson(x.summary, {}); return { id: x.id, record: s.record, recordId: x.record_id, staffText: s.staffText, officialText: s.officialText, outcome: x.status, at: iso(x.found_at), decidedAt: iso(x.decided_at) }; };
  r.get('/api/staff/rollouts', { auth: 'staff' }, () => ({ rollouts: db.all("SELECT * FROM rollouts ORDER BY CASE status WHEN 'decision_needed' THEN 0 ELSE 1 END, found_at DESC, rowid DESC LIMIT 100").map(roOut) }));
  // Compares every staff content record with the official wording from the given source. Used by the Roll-outs button and by "Roll in".
  // A record the source has no wording for is left alone and counted as `no_match`.
  const runRollout = (adapterId, user) => db.tx(() => {
    const cfg = connCfg(); const adapter = adapterFor(adapterId); const t = now(); const summary = { cleared: 0, rolled_out: 0, decision_needed: 0, kept: 0, no_match: 0 };
    const actx = adapterCtx();
    for (const c of db.all("SELECT * FROM content_records WHERE status != 'Retired' ORDER BY kind, title LIMIT 200")) {
      let official;
      try { official = adapter.officialText(c.title ? { name: c.title, kind: c.kind } : c, actx); } catch (e) { if (e.notAvailable) { connLog('rollout', false, e.message, user); throw E.conflict(e.message, 'not_available'); } throw e; }
      if (official === null || official === undefined) { summary.no_match += 1; continue; }
      const d = parseJson(c.data, {}); const staff = d.text || '';
      let outcome;
      if (staff === official) outcome = 'cleared';
      else if (d.lastRollout !== undefined && staff === d.lastRollout) outcome = 'roll_out_shown'; // an unedited copy of the previous roll-out is replaced
      else if (d.keptOfficial === official) outcome = 'kept';
      else if (cfg.keep === 'official') outcome = 'roll_out_shown';
      else if (cfg.keep === 'staff') outcome = 'kept';
      else outcome = 'decision_needed';
      if (outcome === 'roll_out_shown') { d.text = official; d.lastRollout = official; if (d.live) d.live.text = official; }
      if (outcome === 'cleared') d.lastRollout = official;
      if (outcome === 'kept' && cfg.keep === 'staff') d.keptOfficial = official;
      if (outcome !== 'decision_needed') db.run('UPDATE content_records SET data = ?, updated_at = ? WHERE id = ?', jstr(d), t, c.id);
      db.run("DELETE FROM rollouts WHERE record_id = ? AND status IN ('decision_needed','cleared','roll_out_shown','kept')", c.id);
      db.run('INSERT INTO rollouts (id, record_id, kind, summary, status, found_at) VALUES (?,?,?,?,?,?)', newId('ro'), c.id, c.kind, jstr({ record: c.title, staffText: staff, officialText: official }), outcome, t);
      summary[outcome === 'roll_out_shown' ? 'rolled_out' : outcome] += 1;
    }
    db.run('DELETE FROM rollouts WHERE id NOT IN (SELECT id FROM rollouts ORDER BY found_at DESC, rowid DESC LIMIT 200)');
    connLog('rollout', true, `Roll-out: ${summary.rolled_out} replaced, ${summary.cleared} already matched, ${summary.kept} kept, ${summary.decision_needed} need a decision${summary.no_match ? `, ${summary.no_match} have no official wording to compare` : ''}.`, user);
    audit(app, user, 'Ran a roll-out', `${summary.decision_needed} need a decision`);
    return summary;
  });
  app.runRollout = runRollout;
  r.post('/api/staff/rollouts/run', { auth: 'admin' }, (ctx) => {
    app.rateLimit(ctx, 'rollout', 10, 60 * 1000);
    return { ok: true, summary: runRollout(connCfg().adapter, ctx.user) };
  });
  r.post('/api/staff/rollouts/:id/decide', { auth: 'editor', schema: v.obj({ decision: v.oneOf(['keep', 'clear']) }) }, (ctx) => db.tx(() => {
    const x = db.get('SELECT * FROM rollouts WHERE id = ?', ctx.params.id); if (!x) throw E.notFound('No such roll-out.');
    if (x.status !== 'decision_needed') throw E.conflict('That roll-out was already decided.', 'conflict');
    const s = parseJson(x.summary, {}); const c = db.get('SELECT * FROM content_records WHERE id = ?', x.record_id); const d = c ? parseJson(c.data, {}) : null;
    if (c && ctx.body.decision === 'clear') { d.text = s.officialText; d.lastRollout = s.officialText; if (d.live) d.live.text = s.officialText; delete d.keptOfficial; }
    if (c && ctx.body.decision === 'keep') d.keptOfficial = s.officialText;
    if (c) db.run('UPDATE content_records SET data = ?, updated_at = ?, updated_by = ? WHERE id = ?', jstr(d), now(), ctx.user.displayName, c.id);
    db.run('UPDATE rollouts SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?', ctx.body.decision === 'keep' ? 'kept' : 'cleared', ctx.user.id, now(), x.id);
    audit(app, ctx.user, ctx.body.decision === 'keep' ? 'Kept a staff edit' : 'Used the official text', s.record || '');
    return { rollout: roOut(db.get('SELECT * FROM rollouts WHERE id = ?', x.id)) };
  }));
  void ADAPTERS;
}
