#!/usr/bin/env node
// For whoever runs the server: make a one-time password reset code for one account, straight in the database.
// Use it when the Admin is the one locked out, or before there is an Admin. It can run while the site is running.
//   npm run reset-code -- "Account Name"
// The code works once, for one hour, on the sign-in page under "I forgot my password". It is printed here and stored only as a hash.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { requireNode } from '../server/lib/nodecheck.js';
requireNode('LyrianVTT');
const { defaultDbFile } = await import('../server/lib/dbtools.js');
const { Db } = await import('../server/db.js');
const { nameKey } = await import('../server/lib/util.js');
const { makeResetCode } = await import('../server/resetcodes.js');

const name = process.argv.slice(2).join(' ').trim();
if (!name) { console.error('Say which account: npm run reset-code -- "Account Name"'); process.exit(2); }
const file = defaultDbFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
if (!fs.existsSync(file)) { console.error(`There is no database at ${file}. Start the site once first.`); process.exit(1); }
const db = new Db(file);
try {
  db.migrate();
  const u = db.get('SELECT id, display_name FROM users WHERE name_key = ? AND deleted_at IS NULL AND test_ws IS NULL', nameKey(name));
  if (!u) { console.error(`No account is named "${name}".`); process.exitCode = 1; }
  else {
    const now = Date.now(); const made = db.tx(() => { const m = makeResetCode(db, u.id, 'operator', now, 1);
      db.run('INSERT INTO audit (at, who_id, who_name, level, action, detail) VALUES (?,?,?,?,?,?)', now, null, 'Server operator', 'Operator', 'Made a password reset code from the command line', u.display_name); return m; });
    console.log(`\nA one-time reset code for ${u.display_name}:\n\n    ${made.code}\n\nOn the sign-in page choose "I forgot my password" and enter the account's name, this code and a new password.\nIt works once and runs out in one hour.\n`);
  }
} finally { db.close(); }
