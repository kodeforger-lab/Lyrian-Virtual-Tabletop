// Staff area: dashboard, roster (admin/moderator), audit log, support + report handling, block alerts, restrictions, lobby-banner removal.
// Capability is enforced here by route auth level ('admin' vs 'staff'/'mod'), never only in the UI.
import { v } from '../lib/validate.js';
import { E } from '../lib/http.js';
import { iso, parseJson, jstr, nameKey, nameProblem, newId } from '../lib/util.js';
import { userPub, getUserPub, notify, audit, listLimit } from '../common.js';
import { PAGE_KEYS, PAGE_TITLES } from '../defaults.js';
import { restrictUser, liftRestriction, warnUser, logAction, untilText, ROLE_NAMES, WARN_TEMPLATES, kvGet, kvSet } from '../moderation.js';

const DAY = 86400000;

export function register(app) {
  const r = app.router;
  const db = app.db;
  const thresholdOf = () => { const k = db.get("SELECT value FROM site_kv WHERE key = 'alert_threshold'"); return k ? Number(k.value) : 5; };
  const alertRows = () => {
    const since = app.clock.now() - 30 * DAY;
    return db.all('SELECT b.blocked_id AS id, COUNT(*) AS n, u.display_name, u.restricted FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.at >= ? AND u.deleted_at IS NULL GROUP BY b.blocked_id HAVING n >= ? ORDER BY n DESC', since, thresholdOf());
  };

  // ---------- dashboard ----------
  // How much is waiting for staff. Shared by the dashboard and the "what next" card (me.js).
  const attention = () => {
    const extra = (app.staffCounters || []).reduce((a, f) => ({ ...a, ...f() }), { submissions: 0, rollouts: 0 });
    return {
      reports: db.get("SELECT COUNT(*) AS n FROM reports WHERE status != 'Resolved'").n,
      submissions: extra.submissions, alerts: alertRows().length, rollouts: extra.rollouts,
      support: db.get("SELECT COUNT(*) AS n FROM tickets WHERE status = 'Received'").n,
      escalated: db.get("SELECT COUNT(*) AS n FROM reports WHERE escalated = 1 AND status != 'Resolved'").n,
      appeals: db.get("SELECT COUNT(*) AS n FROM mod_appeals WHERE status = 'waiting'").n,
      held: db.get("SELECT COUNT(*) AS n FROM mod_held WHERE status = 'waiting'").n,
      restricted: db.get('SELECT COUNT(*) AS n FROM users WHERE restricted = 1 AND deleted_at IS NULL').n,
      announcement: kvGet(app, 'banner_queued', null) ? 1 : 0,
    };
  };
  app.staffAttention = attention;
  r.get('/api/staff/dashboard', { auth: 'staff' }, (ctx) => {
    const slots = db.all('SELECT id, name, w, h, live FROM slots ORDER BY rowid');
    const empty = slots.filter((s) => !s.live);
    return {
      attention: attention(), role: ctx.user.staff,
      pageHealth: db.all('SELECT key, draft IS NOT NULL AS d FROM pages ORDER BY rowid').map((p) => ({ key: p.key, title: PAGE_TITLES[p.key], draft: !!p.d })),
      mediaHealth: { empty: empty.length, total: slots.length, slots: empty.map((s) => ({ id: s.id, name: s.name, w: s.w, h: s.h })) },
    };
  });

  // ---------- roster ----------
  // v0.4.0: three roles. A Web Page Editor is stored as staff_level 'moderator' + staff_role 'editor' (see migration 14).
  const LEVELS = ['admin', 'editor', 'moderator'];
  const roleOf = (u) => u.staff_role || u.staff_level;
  const rosterOut = () => db.all("SELECT id, display_name, staff_level, staff_role, staff_since FROM users WHERE staff_level IS NOT NULL AND deleted_at IS NULL AND test_ws IS NULL ORDER BY CASE COALESCE(staff_role, staff_level) WHEN 'admin' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, display_name")
    .map((u) => ({ user: userPub(u), level: roleOf(u), levelName: ROLE_NAMES[roleOf(u)], since: iso(u.staff_since) }));
  const setRole = (id, level) => db.run('UPDATE users SET staff_level = ?, staff_role = ? WHERE id = ?', level === 'admin' ? 'admin' : 'moderator', level, id);
  const adminCount = () => db.get("SELECT COUNT(*) AS n FROM users WHERE staff_level = 'admin' AND deleted_at IS NULL AND test_ws IS NULL").n;
  r.get('/api/staff/roster', { auth: 'staff' }, (ctx) => ({ roster: rosterOut(), roles: LEVELS.map((k) => ({ key: k, name: ROLE_NAMES[k] })), you: { level: ctx.user.staff, canManage: ctx.user.staff === 'admin' } }));
  r.post('/api/staff/roster', { auth: 'admin', schema: v.obj({ name: v.str({ min: 2, max: 40, pattern: /^[\p{L}\p{N} _.'\-]+$/u, check: nameProblem }), level: v.oneOf(LEVELS) }) }, (ctx) => db.tx(() => {
    // Staff are added from accounts that already exist. A typo never creates a new account with staff tools (fixed in v0.4.0).
    const u = db.get('SELECT * FROM users WHERE name_key = ? AND deleted_at IS NULL AND test_ws IS NULL', nameKey(ctx.body.name));
    if (!u) throw E.notFound(`No account is called "${ctx.body.name}". Staff are added from existing accounts: they sign in once first.`);
    if (u.staff_level) throw E.conflict('That person is already on the staff roster.', 'conflict');
    setRole(u.id, ctx.body.level); db.run('UPDATE users SET staff_since = ? WHERE id = ?', app.clock.now(), u.id);
    audit(app, ctx.user, 'Added a staff member', `${u.display_name} as ${ROLE_NAMES[ctx.body.level]}`);
    notify(app, u.id, 'staff', `You were added to the staff as ${ROLE_NAMES[ctx.body.level]}.`, { href: '#/staff', ref: { type: 'staff', id: u.id } });
    return { entry: rosterOut().find((x) => x.user.id === u.id) };
  }));
  r.patch('/api/staff/roster/:userId', { auth: 'admin', schema: v.obj({ level: v.oneOf(LEVELS) }) }, (ctx) => db.tx(() => {
    const u = db.get('SELECT * FROM users WHERE id = ? AND staff_level IS NOT NULL', ctx.params.userId);
    if (!u) throw E.notFound('No such staff member.');
    if (u.id === ctx.user.id) throw E.forbidden('You cannot change your own level.');
    if (u.staff_level === 'admin' && ctx.body.level !== 'admin' && adminCount() < 2) throw E.conflict('There must always be at least one Admin.', 'last_admin');
    setRole(u.id, ctx.body.level);
    audit(app, ctx.user, 'Changed a staff level', `${u.display_name} to ${ROLE_NAMES[ctx.body.level]}`);
    return { entry: rosterOut().find((x) => x.user.id === u.id) };
  }));
  r.del('/api/staff/roster/:userId', { auth: 'admin' }, (ctx) => db.tx(() => {
    const u = db.get('SELECT * FROM users WHERE id = ? AND staff_level IS NOT NULL', ctx.params.userId);
    if (!u) throw E.notFound('No such staff member.');
    if (u.id === ctx.user.id) throw E.forbidden('You cannot remove yourself.');
    if (u.staff_level === 'admin' && adminCount() < 2) throw E.conflict('There must always be at least one Admin.', 'last_admin');
    db.run('UPDATE users SET staff_level = NULL, staff_role = NULL, staff_since = NULL WHERE id = ?', u.id);
    // Staff access ends now: their other sessions keep working as a normal user because role is read from the user row each request.
    audit(app, ctx.user, 'Removed a staff member', u.display_name);
    return { ok: true };
  }));

  // ---------- audit ----------
  r.get('/api/staff/audit', { auth: 'staff' }, (ctx) => {
    const { limit } = listLimit(ctx.query, 40);
    const rows = ctx.user.staff === 'admin'
      ? db.all('SELECT * FROM audit ORDER BY at DESC, id DESC LIMIT ?', limit)
      : db.all('SELECT * FROM audit WHERE who_id = ? ORDER BY at DESC, id DESC LIMIT ?', ctx.user.id, limit);
    return { entries: rows.map((a) => ({ at: iso(a.at), who: { id: a.who_id, name: a.who_name }, level: a.level, action: a.action, detail: a.detail })) };
  });

  // ---------- support requests ----------
  const ticketOut = (t) => ({ id: `T-${t.n}`, kind: t.kind, text: t.text, status: t.status, by: t.by_name, owner: t.owner_id ? getUserPub(db, t.owner_id) : null, at: iso(t.at) });
  r.get('/api/staff/support', { auth: 'mod' }, (ctx) => {
    const { limit, offset } = listLimit(ctx.query, 100);
    const st = ['Received', 'In progress', 'Resolved'].includes(ctx.query.status) ? ctx.query.status : null;
    const rows = st ? db.all('SELECT * FROM tickets WHERE status = ? ORDER BY n DESC LIMIT ? OFFSET ?', st, limit, offset) : db.all('SELECT * FROM tickets ORDER BY n DESC LIMIT ? OFFSET ?', limit, offset);
    return { tickets: rows.map(ticketOut) };
  });
  const triage = v.obj({ status: v.oneOf(['Received', 'In progress', 'Resolved']), claim: v.bool() }, { partial: true });
  r.patch('/api/staff/support/:id', { auth: 'mod', schema: triage }, (ctx) => db.tx(() => {
    const n = Number(/^T-(\d+)$/.exec(ctx.params.id)?.[1]);
    const t = n && db.get('SELECT * FROM tickets WHERE n = ?', n);
    if (!t) throw E.notFound('No such request.');
    if (ctx.body.status) db.run('UPDATE tickets SET status = ? WHERE n = ?', ctx.body.status, n);
    if (ctx.body.claim) db.run('UPDATE tickets SET owner_id = ? WHERE n = ?', ctx.user.id, n);
    if (ctx.body.status && ctx.body.status !== t.status && t.user_id) notify(app, t.user_id, 'staff', `Your support request T-${n} is now "${ctx.body.status}".`, { href: '#/help', ref: { type: 'support', id: String(n) } });
    audit(app, ctx.user, 'Updated a support request', `T-${n}`);
    return { ticket: ticketOut(db.get('SELECT * FROM tickets WHERE n = ?', n)) };
  }));

  // ---------- reports ----------
  const TYPES = ['Bug', 'Player or GM', 'Illicit content', 'Chat'];
  const OUTCOMES = ['', 'Action taken', 'Warning sent', 'No rule broken', 'Duplicate', 'Needs more information'];
  const PRIO = { 'Illicit content': 3, Chat: 2, 'Player or GM': 2, Bug: 1 };
  const recordOf = (uid) => {
    if (!uid) return null;
    const u = db.get('SELECT id, display_name, restricted, restricted_until, restricted_reason, staff_level FROM users WHERE id = ?', uid); if (!u) return null;
    return { user: userPub(u), staff: !!u.staff_level, reports: db.get('SELECT COUNT(*) AS n FROM reports WHERE target_id = ?', uid).n,
      warnings: db.get("SELECT COUNT(*) AS n FROM mod_actions WHERE user_id = ? AND kind = 'warning'", uid).n,
      restricted: !!u.restricted, until: u.restricted && u.restricted_until ? iso(u.restricted_until) : null, reason: u.restricted ? u.restricted_reason : '',
      watched: !!db.get('SELECT 1 AS x FROM mod_watch WHERE user_id = ? AND until > ?', uid, app.clock.now()) };
  };
  const reportOut = (x, full = false) => {
    let game = null;
    if (x.game_id) {
      // Listing fields only, even for private games. Never chat, whispers, journals or GM notes: only the copy the reporter attached.
      const g = db.get('SELECT id, name, gm_id, settings FROM games WHERE id = ?', x.game_id);
      if (g) game = { id: g.id, name: g.name, gm: getUserPub(db, g.gm_id), bannerRemoved: !!parseJson(g.settings, {}).bannerRemoved };
    }
    const chat = parseJson(x.chat, []);
    const out = { id: `R-${x.n}`, type: x.type, by: x.by_name, about: x.about, text: x.text, status: x.status, owner: x.owner_id ? getUserPub(db, x.owner_id) : null, game, at: iso(x.at),
      priority: PRIO[x.type] || 1, escalated: !!x.escalated, outcome: x.outcome || '', target: x.target_id ? getUserPub(db, x.target_id) : null, chatLines: chat.length };
    if (!full) return out;
    const related = x.target_id ? db.all('SELECT n, status FROM reports WHERE target_id = ? AND n != ? ORDER BY n DESC LIMIT 10', x.target_id, x.n).map((y) => ({ id: `R-${y.n}`, status: y.status })) : [];
    const log = db.all('SELECT kind, text, by_name, at FROM mod_actions WHERE report_n = ? ORDER BY at, rowid', x.n).map((a) => ({ kind: a.kind, text: a.text, by: a.by_name, at: iso(a.at) }));
    return { ...out, chat: chat.map((c) => ({ ...c, at: iso(c.at) })), related, record: recordOf(x.target_id), log };
  };
  const reportOr404 = (id) => { const n = Number(/^R-(\d+)$/.exec(id)?.[1]); const x = n && db.get('SELECT * FROM reports WHERE n = ?', n); if (!x) throw E.notFound('No such report.'); return x; };
  r.get('/api/staff/reports', { auth: 'mod' }, (ctx) => {
    const { limit, offset } = listLimit(ctx.query, 100);
    const where = []; const args = [];
    if (['Received', 'In progress', 'Resolved'].includes(ctx.query.status)) { where.push('status = ?'); args.push(ctx.query.status); }
    if (TYPES.includes(ctx.query.type)) { where.push('type = ?'); args.push(ctx.query.type); }
    if (ctx.query.mine === '1') { where.push('owner_id = ?'); args.push(ctx.user.id); }
    if (ctx.query.escalated === '1') { where.push('escalated = 1'); }
    // Queue order: open first, highest priority first, then the oldest waiting.
    const rows = db.all(`SELECT * FROM reports ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY CASE status WHEN 'Resolved' THEN 1 ELSE 0 END, CASE type WHEN 'Illicit content' THEN 0 WHEN 'Bug' THEN 2 ELSE 1 END, at, n LIMIT ? OFFSET ?`, ...args, limit, offset);
    return { reports: rows.map((x) => reportOut(x)) };
  });
  r.get('/api/staff/reports/:id', { auth: 'mod' }, (ctx) => ({ report: reportOut(reportOr404(ctx.params.id), true), templates: Object.entries(WARN_TEMPLATES).map(([name, text]) => ({ name, text })) }));
  const rtriage = v.obj({ status: v.oneOf(['Received', 'In progress', 'Resolved']), claim: v.bool(), outcome: v.oneOf(OUTCOMES), escalate: v.bool(), note: v.str({ min: 1, max: 1000 }) }, { partial: true });
  r.patch('/api/staff/reports/:id', { auth: 'mod', schema: rtriage }, (ctx) => db.tx(() => {
    const x = reportOr404(ctx.params.id); const n = x.n; const b = ctx.body;
    if (b.status) db.run('UPDATE reports SET status = ? WHERE n = ?', b.status, n);
    if (b.claim) db.run('UPDATE reports SET owner_id = ? WHERE n = ?', ctx.user.id, n);
    if (b.outcome !== undefined) { db.run('UPDATE reports SET outcome = ? WHERE n = ?', b.outcome, n); logAction(app, { userId: x.target_id, reportN: n, kind: 'outcome', text: `Outcome: ${b.outcome || 'not decided'}`, by: ctx.user }); }
    if (b.escalate !== undefined) {
      db.run('UPDATE reports SET escalated = ? WHERE n = ?', b.escalate ? 1 : 0, n);
      logAction(app, { userId: x.target_id, reportN: n, kind: 'escalate', text: b.escalate ? 'Handed to an Admin for a decision.' : 'Taken back from the Admins.', by: ctx.user });
      if (b.escalate) for (const a of db.all("SELECT id FROM users WHERE staff_level = 'admin' AND deleted_at IS NULL AND test_ws IS NULL")) notify(app, a.id, 'staff', `${ctx.user.displayName} handed report R-${n} to the Admins.`, { href: '#/staff/reports', ref: { type: 'report', id: `R-${n}` } });
    }
    if (b.note) logAction(app, { userId: x.target_id, reportN: n, kind: 'note', text: b.note, by: ctx.user });
    if (b.status && b.status !== x.status) logAction(app, { userId: x.target_id, reportN: n, kind: 'status', text: `Marked ${b.status.toLowerCase()}.`, by: ctx.user });
    if (b.status && b.status !== x.status && x.by_id) notify(app, x.by_id, 'staff', `Your report R-${n} is now "${b.status}".`, { ref: { type: 'report', id: `R-${n}` }, href: '#/help' });
    audit(app, ctx.user, 'Decided on a report', `R-${n}`);
    return { report: reportOut(db.get('SELECT * FROM reports WHERE n = ?', n), true) };
  }));

  r.post('/api/staff/games/:id/banner', { auth: 'mod', schema: v.obj({ removed: v.bool() }) }, (ctx) => db.tx(() => {
    const g = db.get('SELECT * FROM games WHERE id = ?', ctx.params.id);
    if (!g) throw E.notFound('That game does not exist.');
    const st = { ...parseJson(g.settings, {}), bannerRemoved: ctx.body.removed, bannerHeld: false };
    db.run('UPDATE games SET settings = ? WHERE id = ?', jstr(st), g.id);
    db.run("UPDATE mod_held SET status = ?, decided_by = ?, decided_at = ? WHERE kind = 'banner' AND ref_id = ? AND status = 'waiting'", ctx.body.removed ? 'removed' : 'allowed', ctx.user.id, app.clock.now(), g.id);
    notify(app, g.gm_id, 'staff', ctx.body.removed ? `Staff removed the banner from "${g.name}".` : `Staff restored the banner of "${g.name}".`, { gameId: g.id });
    audit(app, ctx.user, ctx.body.removed ? 'Removed a banner' : 'Restored a banner', g.name);
    return { ok: true, bannerRemoved: ctx.body.removed };
  }));

  // ---------- restrictions and warnings ----------
  const userOr404 = (id) => { const u = db.get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', id); if (!u) throw E.notFound('No such user.'); return u; };
  const reportN = (id) => (id ? Number(/^R-(\d+)$/.exec(id)?.[1]) || null : null);
  // Restricting needs a reason; days is a whole number of days, or null for "until lifted".
  r.post('/api/staff/users/:id/restrict', { auth: 'mod', schema: v.obj({ restricted: v.bool(), days: v.opt(v.nul(v.int({ min: 1, max: 365 }))), reason: v.opt(v.str({ min: 3, max: 300 })), reportId: v.opt(v.str({ max: 20 })) }) }, (ctx) => db.tx(() => {
    const u = userOr404(ctx.params.id);
    if (u.staff_level) throw E.forbidden('Staff accounts cannot be restricted this way.');
    if (!ctx.body.restricted) { if (u.restricted) liftRestriction(app, ctx.user, u); return { ok: true, restricted: false }; }
    if (!ctx.body.reason) throw E.badRequest('Give a reason for the restriction.', [{ field: 'reason', message: 'is required' }]);
    const until = restrictUser(app, ctx.user, u, { days: ctx.body.days ?? null, reason: ctx.body.reason, reportN: reportN(ctx.body.reportId) });
    return { ok: true, restricted: true, until: until ? iso(until) : null, untilText: untilText(until) };
  }));
  r.post('/api/staff/users/:id/warn', { auth: 'mod', schema: v.obj({ text: v.str({ min: 5, max: 1000 }), template: v.opt(v.str({ max: 60 })), reportId: v.opt(v.str({ max: 20 })) }) }, (ctx) => db.tx(() => {
    const u = userOr404(ctx.params.id);
    if (u.staff_level) throw E.forbidden('Staff accounts cannot be warned this way.');
    app.rateLimit(ctx, 'warn', 30, 60 * 1000);
    warnUser(app, ctx.user, u, ctx.body.text, { template: ctx.body.template || '', reportN: reportN(ctx.body.reportId) });
    return { ok: true };
  }));

  // ---------- accounts: every active account, and its moderation record ----------
  r.get('/api/staff/accounts', { auth: 'mod' }, (ctx) => {
    const q = String(ctx.query.q || '').trim().slice(0, 40); const { limit, offset } = listLimit(ctx.query, 50);
    const where = ['u.deleted_at IS NULL', 'u.test_ws IS NULL']; const args = [];
    if (q) { where.push("u.name_key LIKE ? ESCAPE '\\'"); args.push(`%${nameKey(q).replace(/[\\%_]/g, (c) => '\\' + c)}%`); }
    if (ctx.query.restricted === '1') where.push('u.restricted = 1');
    const rows = db.all(`SELECT u.id, u.display_name, u.created_at, u.restricted, u.restricted_until, u.restricted_reason, u.restricted_by, u.restricted_at, u.staff_level, u.staff_role,
      (SELECT MAX(s.last_seen) FROM sessions s WHERE s.user_id = u.id) AS seen,
      (SELECT COUNT(*) FROM game_members m WHERE m.user_id = u.id AND m.role IN ('gm','player')) AS tables,
      (SELECT COUNT(*) FROM reports x WHERE x.target_id = u.id) AS reports,
      (SELECT COUNT(*) FROM mod_actions a WHERE a.user_id = u.id AND a.kind = 'warning') AS warnings
      FROM users u WHERE ${where.join(' AND ')} ORDER BY u.restricted DESC, u.display_name LIMIT ? OFFSET ?`, ...args, limit, offset);
    return { accounts: rows.map((u) => ({ user: userPub(u), joined: iso(u.created_at), lastActive: iso(u.seen), tables: u.tables, reports: u.reports, warnings: u.warnings,
      staff: u.staff_level ? ROLE_NAMES[u.staff_role || u.staff_level] : null,
      restriction: u.restricted ? { until: u.restricted_until ? iso(u.restricted_until) : null, reason: u.restricted_reason, by: getUserPub(db, u.restricted_by), at: iso(u.restricted_at) } : null })),
      restrictedTotal: db.get('SELECT COUNT(*) AS n FROM users WHERE restricted = 1 AND deleted_at IS NULL').n };
  });
  r.get('/api/staff/accounts/:id', { auth: 'mod' }, (ctx) => {
    const u = userOr404(ctx.params.id);
    const timeline = [
      ...db.all('SELECT n, type, by_name, text, status, at FROM reports WHERE target_id = ?', u.id).map((x) => ({ at: x.at, kind: 'report', by: x.by_name, text: `Reported (${x.type}, R-${x.n}, ${x.status}): ${x.text}` })),
      ...db.all('SELECT kind, text, by_name, at FROM mod_actions WHERE user_id = ?', u.id).map((a) => ({ at: a.at, kind: a.kind, by: a.by_name, text: a.text })),
    ].sort((a, b) => b.at - a.at).slice(0, 100).map((x) => ({ ...x, at: iso(x.at) }));
    const seen = db.get('SELECT MAX(last_seen) AS t FROM sessions WHERE user_id = ?', u.id).t;
    return { account: { ...recordOf(u.id), joined: iso(u.created_at), lastActive: iso(seen), tables: db.get("SELECT COUNT(*) AS n FROM game_members WHERE user_id = ? AND role IN ('gm','player')", u.id).n,
      restrictedBy: u.restricted ? getUserPub(db, u.restricted_by) : null, restrictedAt: u.restricted ? iso(u.restricted_at) : null }, timeline, templates: Object.entries(WARN_TEMPLATES).map(([name, text]) => ({ name, text })) };
  });
  r.post('/api/staff/accounts/:id/notes', { auth: 'mod', schema: v.obj({ text: v.str({ min: 1, max: 1000 }) }) }, (ctx) => {
    const u = userOr404(ctx.params.id);
    logAction(app, { userId: u.id, kind: 'note', text: ctx.body.text, by: ctx.user });
    return { ok: true };
  });

  // ---------- site announcement: Web Page Editors queue it, an Admin makes it live ----------
  r.get('/api/staff/announcement', { auth: 'editor' }, () => ({ queued: kvGet(app, 'banner_queued', null) }));
  r.post('/api/staff/announcement/queue', { auth: 'editor', schema: v.obj({ text: v.str({ min: 1, max: 160 }), link: v.opt(v.str({ max: 300, pattern: /^(https?:\/\/[^\s]+|#[A-Za-z0-9_\-/]*)?$/ })), tone: v.oneOf(['info', 'event', 'maint']), start: v.opt(v.nul(v.iso())), end: v.opt(v.nul(v.iso())) }) }, (ctx) => {
    const q = { ...ctx.body, by: { id: ctx.user.id, name: ctx.user.displayName }, at: iso(app.clock.now()) };
    kvSet(app, 'banner_queued', q);
    audit(app, ctx.user, 'Queued a site announcement', ctx.body.text.slice(0, 40));
    for (const a of db.all("SELECT id FROM users WHERE staff_level = 'admin' AND deleted_at IS NULL AND test_ws IS NULL")) if (a.id !== ctx.user.id) notify(app, a.id, 'staff', `${ctx.user.displayName} queued a site announcement for you to make live.`, { href: '#/staff/announce', ref: { type: 'staff', id: 'announcement' } });
    return { queued: q };
  });
  r.post('/api/staff/announcement/decide', { auth: 'admin', schema: v.obj({ decision: v.oneOf(['live', 'return']), note: v.opt(v.str({ max: 300 })) }) }, (ctx) => db.tx(() => {
    const q = kvGet(app, 'banner_queued', null); if (!q) throw E.notFound('Nothing is queued.');
    db.run("DELETE FROM site_kv WHERE key = 'banner_queued'");
    if (ctx.body.decision === 'live') {
      const cur = db.get("SELECT version FROM site_kv WHERE key = 'banner'");
      const val = jstr({ on: true, text: q.text, link: q.link || '', tone: q.tone, start: q.start || null, end: q.end || null });
      db.run("INSERT INTO site_kv (key, value, version, updated_at) VALUES ('banner', ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, version = excluded.version, updated_at = excluded.updated_at", val, (cur ? cur.version : 0) + 1, app.clock.now());
      audit(app, ctx.user, 'Published the site banner', q.text.slice(0, 40));
    } else audit(app, ctx.user, 'Sent back a queued announcement', q.text.slice(0, 40));
    if (q.by && q.by.id !== ctx.user.id) notify(app, q.by.id, 'staff', ctx.body.decision === 'live' ? 'Your site announcement is live.' : `Your site announcement was sent back.${ctx.body.note ? ' ' + ctx.body.note : ''}`, { href: '#/staff/announce', ref: { type: 'staff', id: 'announcement' } });
    return { ok: true };
  }));

  // ---------- block alerts (blockers are never named) ----------
  r.get('/api/staff/alerts', { auth: 'mod' }, () => ({
    threshold: thresholdOf(),
    items: alertRows().map((a) => ({ user: { id: a.id, displayName: a.display_name }, blocks: a.n, days: 30, restricted: !!a.restricted })),
  }));
  r.put('/api/staff/alerts/threshold', { auth: 'admin', schema: v.obj({ threshold: v.int({ min: 1, max: 999 }) }) }, (ctx) => {
    db.run("INSERT INTO site_kv (key, value, version, updated_at) VALUES ('alert_threshold', ?, 1, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", String(ctx.body.threshold), app.clock.now());
    audit(app, ctx.user, 'Changed the alert threshold', String(ctx.body.threshold));
    return { threshold: ctx.body.threshold };
  });
  void PAGE_KEYS; void newId;
}
