// modtools.js (v0.4.0): the six moderation tools in the staff area (Moderate › Mod tools), for Admins and Moderators.
// Word filter, picture check, watchlist, public table sweep, appeals, spam guard. Players reach only their own restriction and appeal.
import { v } from '../lib/validate.js';
import { E } from '../lib/http.js';
import { iso, parseJson, jstr, nameKey, newId } from '../lib/util.js';
import { userPub, getUserPub, notify, audit } from '../common.js';
import { kvGet, kvSet, filterTerms, checkText, FILTER_ACTS, pictureSettings, watch, watchThreshold, liftRestriction, logAction, untilText, SPAM_KINDS, spamSettings, spamHits } from '../moderation.js';

const DAY = 86400000;

export function register(app) {
  const r = app.router; const db = app.db; const now = () => app.clock.now();
  const userName = (id) => (db.get('SELECT display_name FROM users WHERE id = ?', id) || {}).display_name || 'someone';
  const heldOr404 = (id) => { const h = db.get('SELECT * FROM mod_held WHERE id = ?', id); if (!h) throw E.notFound('Nothing is held under that id.'); return h; };
  const decided = (h, status, user) => db.run('UPDATE mod_held SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?', status, user.id, now(), h.id);
  const gameSettings = (gid) => { const g = db.get('SELECT * FROM games WHERE id = ?', gid); return g ? { g, st: parseJson(g.settings, {}) } : null; };
  const saveSettings = (gid, st) => db.run('UPDATE games SET settings = ? WHERE id = ?', jstr(st), gid);

  r.get('/api/staff/modtools/summary', { auth: 'mod' }, () => ({
    filter: db.get("SELECT COUNT(*) AS n FROM mod_held WHERE kind != 'banner' AND status IN ('waiting','flagged')").n,
    pictures: db.get("SELECT COUNT(*) AS n FROM mod_held WHERE kind = 'banner' AND status = 'waiting'").n,
    watch: db.get('SELECT COUNT(*) AS n FROM mod_watch WHERE until > ?', now()).n,
    sweep: sweepRows(true).length,
    appeals: db.get("SELECT COUNT(*) AS n FROM mod_appeals WHERE status = 'waiting'").n,
    spam: Object.values(spamHits(app)).filter((x) => typeof x === 'object').reduce((a, o) => a + Object.keys(o).length, 0),
  }));

  // ---------------------------------------------------------------- 1. word filter
  const heldOut = (h) => ({ id: h.id, kind: h.kind, where: { lfg: 'LFG post', game: 'Table name or description', banner: 'Table banner' }[h.kind] || h.kind, text: h.text, terms: h.terms, status: h.status, by: getUserPub(db, h.user_id), at: iso(h.at), refId: h.ref_id });
  r.get('/api/staff/filter', { auth: 'mod' }, () => {
    const hits = kvGet(app, 'mod_term_hits', {});
    return { terms: filterTerms(app).map((x) => ({ ...x, hits: hits[x.t] || 0 })), held: db.all("SELECT * FROM mod_held WHERE kind != 'banner' AND status IN ('waiting','flagged') ORDER BY at DESC LIMIT 100").map(heldOut) };
  });
  r.put('/api/staff/filter', { auth: 'mod', schema: v.obj({ terms: v.arr(v.obj({ t: v.str({ min: 2, max: 60 }), act: v.oneOf(FILTER_ACTS) }), { max: 300 }) }) }, (ctx) => {
    kvSet(app, 'mod_terms', ctx.body.terms.map((x) => ({ t: x.t.toLowerCase(), act: x.act })));
    audit(app, ctx.user, 'Changed the word filter', `${ctx.body.terms.length} words and phrases`);
    return { terms: filterTerms(app) };
  });
  r.post('/api/staff/filter/test', { auth: 'mod', schema: v.obj({ text: v.str({ max: 500, trim: false }) }) }, (ctx) => {
    const low = ctx.body.text.toLowerCase(); const hits = filterTerms(app).filter((x) => low.includes(x.t));
    const act = hits.some((h) => h.act === 'hide') ? 'hide' : hits.some((h) => h.act === 'hold') ? 'hold' : hits.length ? 'flag' : null;
    return { act, terms: hits.map((h) => h.t) };
  });
  r.post('/api/staff/held/:id', { auth: 'mod', schema: v.obj({ decision: v.oneOf(['allow', 'remove']) }) }, (ctx) => db.tx(() => {
    const h = heldOr404(ctx.params.id); const allow = ctx.body.decision === 'allow';
    if (h.kind === 'lfg') {
      if (allow) db.run('UPDATE lfg SET held = 0 WHERE id = ?', h.ref_id);
      else { db.run('DELETE FROM lfg WHERE id = ?', h.ref_id); if (h.user_id) notify(app, h.user_id, 'staff', 'Staff removed your LFG post because it broke the posting rules.', { href: '#/games' }); }
    }
    if (h.kind === 'game' && h.ref_id) {
      const x = gameSettings(h.ref_id);
      if (x) { saveSettings(h.ref_id, { ...x.st, filterHeld: !allow }); if (!allow) notify(app, x.g.gm_id, 'staff', `Staff asked you to change the name or description of "${x.g.name}". It stays out of public listings until you do.`, { gameId: x.g.id }); }
    }
    decided(h, allow ? 'allowed' : 'removed', ctx.user);
    audit(app, ctx.user, allow ? 'Allowed held text' : 'Removed held text', `${h.kind}: ${h.text.slice(0, 40)}`);
    return { ok: true };
  }));

  // ---------------------------------------------------------------- 2. picture check
  r.get('/api/staff/pictures', { auth: 'mod' }, () => ({
    settings: pictureSettings(app),
    pictures: db.all("SELECT * FROM mod_held WHERE kind = 'banner' ORDER BY CASE status WHEN 'waiting' THEN 0 ELSE 1 END, at DESC LIMIT 60").map((h) => {
      const x = h.ref_id ? gameSettings(h.ref_id) : null; const b = x ? parseJson(x.g.banner, {}) : {};
      const age = h.user_id ? db.get('SELECT created_at FROM users WHERE id = ?', h.user_id) : null;
      return { ...heldOut(h), game: x ? { id: x.g.id, name: x.g.name } : null, url: b.kind === 'asset' ? `/api/assets/${b.assetId}` : null, accountAgeDays: age ? Math.floor((h.at - age.created_at) / DAY) : null };
    }),
  }));
  r.put('/api/staff/pictures/settings', { auth: 'mod', schema: v.obj({ on: v.bool(), days: v.int({ min: 1, max: 60 }) }) }, (ctx) => {
    kvSet(app, 'pic_hold', ctx.body); audit(app, ctx.user, 'Changed the picture check', `${ctx.body.on ? 'on' : 'off'}, ${ctx.body.days} days`);
    return { settings: pictureSettings(app) };
  });
  r.post('/api/staff/pictures/:id', { auth: 'mod', schema: v.obj({ decision: v.oneOf(['allow', 'remove']) }) }, (ctx) => db.tx(() => {
    const h = heldOr404(ctx.params.id); if (h.kind !== 'banner') throw E.notFound('That is not a picture.');
    const allow = ctx.body.decision === 'allow'; const x = h.ref_id ? gameSettings(h.ref_id) : null;
    if (x) {
      saveSettings(x.g.id, { ...x.st, bannerHeld: false, ...(allow ? {} : { bannerRemoved: true }) });
      notify(app, x.g.gm_id, 'staff', allow ? `The banner of "${x.g.name}" is live.` : `Staff removed the banner from "${x.g.name}". Your table shows a generic banner until you pick another.`, { gameId: x.g.id });
    }
    decided(h, allow ? 'allowed' : 'removed', ctx.user);
    audit(app, ctx.user, allow ? 'Allowed a picture' : 'Removed a picture', x ? x.g.name : h.id);
    return { ok: true };
  }));

  // ---------------------------------------------------------------- 3. watchlist
  r.get('/api/staff/watch', { auth: 'mod' }, () => ({
    threshold: watchThreshold(app),
    items: db.all('SELECT w.*, u.display_name FROM mod_watch w JOIN users u ON u.id = w.user_id WHERE w.until > ? ORDER BY w.at DESC', now()).map((w) => ({
      user: userPub({ id: w.user_id, display_name: w.display_name }), why: w.why, until: iso(w.until), by: w.by_id ? getUserPub(db, w.by_id) : null,
      reports30: db.get('SELECT COUNT(*) AS n FROM reports WHERE target_id = ? AND at >= ?', w.user_id, now() - 30 * DAY).n })),
  }));
  r.put('/api/staff/watch/threshold', { auth: 'mod', schema: v.obj({ n: v.int({ min: 2, max: 50 }) }) }, (ctx) => { kvSet(app, 'watch_threshold', ctx.body.n); audit(app, ctx.user, 'Changed the watchlist threshold', String(ctx.body.n)); return { threshold: ctx.body.n }; });
  r.post('/api/staff/watch', { auth: 'mod', schema: v.obj({ name: v.str({ min: 1, max: 40 }), days: v.opt(v.int({ min: 1, max: 365 })) }) }, (ctx) => {
    const u = db.get('SELECT id, display_name, staff_level FROM users WHERE name_key = ? AND deleted_at IS NULL AND test_ws IS NULL', nameKey(ctx.body.name));
    if (!u) throw E.notFound(`No account is called "${ctx.body.name}".`);
    if (u.staff_level) throw E.forbidden('Staff accounts are not put on the watchlist.');
    watch(app, u.id, 'Added by staff', ctx.body.days || 30, ctx.user); logAction(app, { userId: u.id, kind: 'watch', text: 'Put on the watchlist.', by: ctx.user });
    return { ok: true };
  });
  r.post('/api/staff/watch/:id/extend', { auth: 'mod' }, (ctx) => {
    const w = db.get('SELECT * FROM mod_watch WHERE user_id = ?', ctx.params.id); if (!w) throw E.notFound('That account is not on the watchlist.');
    db.run('UPDATE mod_watch SET until = ? WHERE user_id = ?', Math.max(w.until, now()) + 30 * DAY, w.user_id);
    return { ok: true };
  });
  r.del('/api/staff/watch/:id', { auth: 'mod' }, (ctx) => { db.run('DELETE FROM mod_watch WHERE user_id = ?', ctx.params.id); logAction(app, { userId: ctx.params.id, kind: 'watch', text: 'Taken off the watchlist.', by: ctx.user }); return { ok: true }; });

  // ---------------------------------------------------------------- 4. public table sweep (listing only, never inside a table)
  function sweepRows(flaggedOnly) {
    const rows = db.all("SELECT g.id, g.name, g.description, g.gm_id, g.max, g.session, g.vis, g.settings, g.banner, u.display_name AS gm_name, u.restricted AS gm_restricted FROM games g JOIN users u ON u.id = g.gm_id WHERE g.vis = 'public' OR g.settings LIKE '%\"delistedByStaff\":true%' ORDER BY g.name LIMIT 300");
    return rows.map((g) => {
      const st = parseJson(g.settings, {}); const flags = [];
      const rep = db.get('SELECT COUNT(*) AS n FROM reports WHERE game_id = ? AND at >= ?', g.id, now() - 7 * DAY).n; if (rep) flags.push(`${rep} report${rep === 1 ? '' : 's'} this week`);
      if (db.get('SELECT 1 AS x FROM mod_watch WHERE user_id = ? AND until > ?', g.gm_id, now())) flags.push('GM is watched');
      if (st.filterHeld) flags.push('Word filter hit'); if (st.bannerHeld) flags.push('Banner waiting'); if (st.bannerRemoved) flags.push('Banner removed');
      if (g.gm_restricted) flags.push('GM restricted'); if (st.delistedByStaff) flags.push('Taken out of public listings');
      const seats = db.get("SELECT COUNT(*) AS n FROM game_members WHERE game_id = ? AND role IN ('gm','player')", g.id).n;
      return { id: g.id, name: g.name, description: g.description, gm: { id: g.gm_id, displayName: g.gm_name }, seats: `${Math.max(0, seats - 1)} / ${g.max}`, session: g.session, delisted: !!st.delistedByStaff, bannerRemoved: !!st.bannerRemoved, flags };
    }).filter((x) => !flaggedOnly || x.flags.length);
  }
  r.get('/api/staff/sweep', { auth: 'mod' }, (ctx) => ({ tables: sweepRows(ctx.query.flagged === '1') }));
  r.post('/api/staff/sweep/:id/delist', { auth: 'mod', schema: v.obj({ delisted: v.bool() }) }, (ctx) => db.tx(() => {
    const x = gameSettings(ctx.params.id); if (!x) throw E.notFound('That game does not exist.');
    // Taking a table out of public listings makes it friends only. Players already at the table stay.
    saveSettings(x.g.id, { ...x.st, delistedByStaff: ctx.body.delisted });
    db.run('UPDATE games SET vis = ? WHERE id = ?', ctx.body.delisted ? 'friends' : 'public', x.g.id);
    notify(app, x.g.gm_id, 'staff', ctx.body.delisted ? `Staff took "${x.g.name}" out of public listings. It is friends only for now; everyone already seated stays.` : `"${x.g.name}" is back in public listings.`, { gameId: x.g.id });
    audit(app, ctx.user, ctx.body.delisted ? 'Took a table out of public listings' : 'Put a table back in public listings', x.g.name);
    return { ok: true };
  }));
  r.post('/api/staff/sweep/:id/note', { auth: 'mod', schema: v.obj({ text: v.str({ min: 3, max: 500 }) }) }, (ctx) => {
    const x = gameSettings(ctx.params.id); if (!x) throw E.notFound('That game does not exist.');
    notify(app, x.g.gm_id, 'staff', `A note from LyrianVTT staff about "${x.g.name}": ${ctx.body.text}`, { gameId: x.g.id });
    logAction(app, { userId: x.g.gm_id, kind: 'note', text: `Sent the GM a note about "${x.g.name}": ${ctx.body.text}`, by: ctx.user });
    audit(app, ctx.user, 'Sent a GM a note', x.g.name);
    return { ok: true };
  });

  // ---------------------------------------------------------------- 5. appeals
  // The player side: see your own restriction and appeal it once.
  r.get('/api/me/restriction', { auth: 'user' }, (ctx) => {
    const u = db.get('SELECT restricted, restricted_until, restricted_reason, restricted_at FROM users WHERE id = ?', ctx.user.id);
    if (!u || !u.restricted) return { restricted: false };
    const a = db.get('SELECT status, reply, at FROM mod_appeals WHERE user_id = ? AND restricted_at = ?', ctx.user.id, u.restricted_at);
    return { restricted: true, until: u.restricted_until ? iso(u.restricted_until) : null, untilText: untilText(u.restricted_until), reason: u.restricted_reason, appeal: a ? { status: a.status, reply: a.reply, at: iso(a.at) } : null };
  });
  r.post('/api/me/appeal', { auth: 'user', schema: v.obj({ text: v.str({ min: 10, max: 1000 }) }) }, (ctx) => db.tx(() => {
    const u = db.get('SELECT restricted, restricted_at, restricted_by FROM users WHERE id = ?', ctx.user.id);
    if (!u || !u.restricted) throw E.conflict('Your account is not restricted.', 'not_restricted');
    if (db.get('SELECT 1 AS x FROM mod_appeals WHERE user_id = ? AND restricted_at = ?', ctx.user.id, u.restricted_at)) throw E.conflict('You have already appealed this restriction.', 'already_appealed');
    db.run('INSERT INTO mod_appeals (id, user_id, restricted_at, restricted_by, text, at) VALUES (?,?,?,?,?,?)', newId('apl'), ctx.user.id, u.restricted_at, u.restricted_by, ctx.body.text, now());
    for (const s of db.all("SELECT id FROM users WHERE staff_level IS NOT NULL AND COALESCE(staff_role, staff_level) IN ('admin','moderator') AND id != COALESCE(?, '') AND deleted_at IS NULL AND test_ws IS NULL", u.restricted_by)) notify(app, s.id, 'staff', `${ctx.user.displayName} appealed their restriction.`, { href: '#/staff/modtools?tool=appeals', ref: { type: 'staff', id: 'appeal' } });
    return { ok: true };
  }));
  r.get('/api/staff/appeals', { auth: 'mod' }, (ctx) => ({
    appeals: db.all("SELECT a.*, u.display_name, u.restricted, u.restricted_until, u.restricted_reason FROM mod_appeals a JOIN users u ON u.id = a.user_id ORDER BY CASE a.status WHEN 'waiting' THEN 0 ELSE 1 END, a.at DESC LIMIT 100").map((a) => ({
      id: a.id, user: userPub({ id: a.user_id, display_name: a.display_name }), text: a.text, status: a.status, reply: a.reply, at: iso(a.at),
      restrictedBy: getUserPub(db, a.restricted_by), reason: a.restricted_reason, until: a.restricted && a.restricted_until ? iso(a.restricted_until) : null, stillRestricted: !!a.restricted,
      canDecide: a.status === 'waiting' && a.restricted_by !== ctx.user.id, decidedBy: a.decided_by ? getUserPub(db, a.decided_by) : null })),
  }));
  r.post('/api/staff/appeals/:id', { auth: 'mod', schema: v.obj({ decision: v.oneOf(['lift', 'shorten', 'keep']), reply: v.str({ min: 3, max: 1000 }), days: v.opt(v.int({ min: 1, max: 365 })) }) }, (ctx) => db.tx(() => {
    const a = db.get('SELECT * FROM mod_appeals WHERE id = ?', ctx.params.id); if (!a) throw E.notFound('No such appeal.');
    if (a.status !== 'waiting') throw E.conflict('That appeal was already decided.', 'conflict');
    if (a.restricted_by === ctx.user.id) throw E.forbidden('You placed this restriction, so another staff member decides the appeal.', 'own_restriction');
    const u = db.get('SELECT * FROM users WHERE id = ?', a.user_id); const d = ctx.body.decision;
    if (d === 'lift' && u.restricted) liftRestriction(app, ctx.user, u, 'Lifted after an appeal.');
    if (d === 'shorten' && u.restricted) { const until = now() + (ctx.body.days || 7) * DAY; db.run('UPDATE users SET restricted_until = ? WHERE id = ?', until, u.id); logAction(app, { userId: u.id, kind: 'restrict', text: `Shortened after an appeal: now ${untilText(until)}.`, by: ctx.user }); }
    db.run('UPDATE mod_appeals SET status = ?, reply = ?, decided_by = ?, decided_at = ? WHERE id = ?', { lift: 'lifted', shorten: 'shortened', keep: 'kept' }[d], ctx.body.reply, ctx.user.id, now(), a.id);
    notify(app, u.id, 'staff', `Staff answered your appeal: ${ctx.body.reply}`, { href: '#/account', ref: { type: 'appeal', id: a.id } });
    logAction(app, { userId: u.id, kind: 'appeal', text: `Appeal ${{ lift: 'accepted: restriction lifted', shorten: 'partly accepted: restriction shortened', keep: 'declined: restriction kept' }[d]}. Reply: ${ctx.body.reply}`, by: ctx.user });
    audit(app, ctx.user, 'Decided an appeal', `${u.display_name}: ${d}`);
    return { ok: true };
  }));

  // ---------------------------------------------------------------- 6. spam guard
  r.get('/api/staff/spam', { auth: 'mod' }, () => {
    const cfg = spamSettings(app); const hits = spamHits(app);
    return { newHalf: cfg.newHalf, kinds: Object.entries(SPAM_KINDS).map(([k, d]) => ({ key: k, name: d.name, unit: d.unit, help: d.help, on: cfg.limits[k].on, n: cfg.limits[k].n, hitsToday: hits[k] ? Object.keys(hits[k]).length : 0 })) };
  });
  r.put('/api/staff/spam', { auth: 'mod', schema: v.obj({ newHalf: v.bool(), limits: v.map(v.obj({ on: v.bool(), n: v.int({ min: 1, max: 999 }) }), { maxKeys: 10, keyMax: 20 }) }) }, (ctx) => {
    const val = { newHalf: ctx.body.newHalf }; for (const k of Object.keys(SPAM_KINDS)) if (ctx.body.limits[k]) val[k] = ctx.body.limits[k];
    kvSet(app, 'spam_limits', val); audit(app, ctx.user, 'Changed the spam guard');
    return { ok: true };
  });
  void checkText; void userName;
}
