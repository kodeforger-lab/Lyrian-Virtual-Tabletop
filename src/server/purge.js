// v0.5.20: a normal start removes every pretend account. Before this version nobody could sign in for real: every account was a sample
// person, a developer sign-in, a pretend Google or Discord sign-in, or a disposable test seat. They are erased the same way a person
// deleting their own account is (app.eraseAccount), so tables and site pictures staff made are handled by the same rules. Site pages,
// links, icons, world maps and the rules data are not accounts and are left alone.
export function fakeAccounts(db) {
  return db.all(`SELECT * FROM users u WHERE u.deleted_at IS NULL AND (u.test_ws IS NOT NULL OR (
      NOT EXISTS (SELECT 1 FROM credentials c WHERE c.user_id = u.id)
      AND NOT EXISTS (SELECT 1 FROM identities i WHERE i.user_id = u.id AND i.simulated = 0)))`);
}

export function purgeFakeAccounts(app, userFromRow) {
  const db = app.db; const rows = fakeAccounts(db);
  const samples = db.get("SELECT COUNT(*) AS n FROM content_records WHERE id LIKE 'ctn_sample_%'").n;
  if (!rows.length && !samples) return { accounts: 0 };
  let backup = null;
  if (rows.length && app.config.dbFile !== ':memory:' && db.backupBefore) { try { backup = db.backupBefore('before-removing-test-accounts'); } catch (e) { app.log('Could not copy the database before removing test accounts:', e.message); } }
  const ids = rows.map((r) => r.id); const marks = ids.map(() => '?').join(',');
  db.tx(() => {
    if (ids.length) {
      // What the samples filed, and what sample staff were recorded doing, go with them.
      db.run(`DELETE FROM tickets WHERE user_id IN (${marks})`, ...ids);
      db.run(`DELETE FROM reports WHERE by_id IN (${marks})`, ...ids);
      db.run(`DELETE FROM audit WHERE who_id IN (${marks})`, ...ids);
      // Seats first, so a table whose every member is pretend is removed and not closed "for its players".
      db.run(`DELETE FROM game_members WHERE role != 'gm' AND user_id IN (${marks})`, ...ids);
      for (const r of rows) app.eraseAccount(userFromRow(r), { quiet: true });
      db.run('DELETE FROM test_workspaces');
      // A tombstone row is kept only where something that stays still points at it (a picture on a page, a line of table chat).
      for (const id of ids) { try { db.run('SAVEPOINT rm'); db.run('DELETE FROM users WHERE id = ?', id); db.run('RELEASE rm'); } catch { db.run('ROLLBACK TO rm'); db.run('RELEASE rm'); } }
    }
    db.run("DELETE FROM content_records WHERE id LIKE 'ctn_sample_%'");
  });
  return { accounts: ids.length, backup };
}
