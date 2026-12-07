// Seeds a fresh database from the prototype's sample data. Runs once per seed version (flag in meta).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { jstr, newId, inviteCode } from './lib/util.js';
import * as D from './defaults.js';
import { defaultSheet, charData } from './characters.js';
import { simulatedOfficialText } from './connections.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(here, 'data', f), 'utf8'));

export function seedIfNeeded(db, clock, { samples = false } = {}) {
  const has = (k) => !!db.get('SELECT value FROM meta WHERE key = ?', k);
  let fresh = false;
  // A database made before v0.5.20 got the base data and the samples together under 'seed_v01'.
  if (!has('seed_v01') && !has('seed_base')) { db.tx(() => { seedBase(db, clock.now()); db.run("INSERT INTO meta (key, value) VALUES ('seed_base', '1')"); }); fresh = true; }
  // v0.5.23: a slot added in a later version (the signed-in home banner) is added to a database that was seeded before it existed.
  for (const s of D.SLOTS) db.run('INSERT OR IGNORE INTO slots (id, name, w, h) VALUES (?,?,?,?)', s.id, s.name, s.w, s.h);
  if (!samples) return fresh;
  if (!has('seed_v01')) db.tx(() => { seedSamples(db, clock.now()); db.run("INSERT INTO meta (key, value) VALUES ('seed_v01', '1')"); });
  // v0.2 samples are added to databases that were seeded by v0.1 as well.
  if (!has('seed_v02')) db.tx(() => { seedV02(db, clock.now()); db.run("INSERT INTO meta (key, value) VALUES ('seed_v02', '1')"); });
  return fresh;
}

// Sample content records so the roll-out screen has its three cases from the first run: already matching, replaced, needs a decision.
function seedV02(db, now) {
  const sample = (id, kind, name, dice, cost, text, lastRollout) => {
    const live = { name, dice, cost, text };
    db.run("INSERT OR IGNORE INTO content_records (id, kind, title, data, status, version, updated_by, updated_at) VALUES (?,?,?,?,'Published',1,'Mara',?)", id, kind, name, JSON.stringify({ dice, cost, text, live, lastRollout, hist: [{ at: new Date(now).toISOString(), by: 'Mara', action: 'published', version: 1 }] }), now - 86400000 * 6);
  };
  sample('ctn_sample_a', 'Ability', 'Sample Strike', '1d20+3', '1 AP', simulatedOfficialText('Sample Strike'), undefined);
  sample('ctn_sample_b', 'Scenery', 'Sample Hedge Maze', '', '', 'Earlier official wording (sample).', 'Earlier official wording (sample).');
  sample('ctn_sample_c', 'Rule', 'Sample Rest Rule', '', '', 'Staff edited wording (sample).', 'Earlier official wording (sample).');
}

// What every install needs before anyone signs in: the starter pages, footer, links, icons, picture slots, and the reference lists.
function seedBase(db, now) {
  // ----- pages, footer, links, icons, slots -----
  for (const key of D.PAGE_KEYS) {
    const doc = D.emptyDoc();
    doc.tiles = D.DEFAULT_TILES[key] || [];
    doc.blocks = D.DEFAULT_BLOCKS[key] || [];
    db.run('INSERT INTO pages (key, title, live, version, live_at) VALUES (?,?,?,1,?)', key, D.PAGE_TITLES[key], jstr(doc), now);
    db.run('INSERT INTO page_history (page_key, version, doc, footer, by_name, by_level, at) VALUES (?,?,?,?,?,?,?)', key, 1, jstr(doc), null, 'Original build', '', now);
  }
  db.run("INSERT INTO site_kv (key, value, version, updated_at) VALUES ('footer_live', ?, 1, ?)", jstr(D.DEFAULT_FOOTER), now);
  for (const l of D.DEFAULT_LINKS) db.run('INSERT INTO links (id, label, type, url, icon, style, new_tab) VALUES (?,?,?,?,?,?,?)', l.id, l.label, l.type, l.url, l.icon, l.style, l.newTab);
  for (const i of D.DEFAULT_ICONS) db.run("INSERT INTO icons (id, name, kind, spec) VALUES (?,?,'built',?)", i.id, i.name, jstr(i.spec));
  for (const s of D.SLOTS) db.run('INSERT OR IGNORE INTO slots (id, name, w, h) VALUES (?,?,?,?)', s.id, s.name, s.w, s.h);

  // ----- official reference data (titles and names only) -----
  const rb = readJson('rulebook.json');
  rb.sections.forEach((s, i) => db.run('INSERT INTO rulebook_sections (idx, level, title, anchor) VALUES (?,?,?,?)', i, s.level, s.title, s.anchor));
  db.run("INSERT INTO meta (key, value) VALUES ('rulebook_version', ?)", rb.version);
  const mon = readJson('monsters.json');
  for (const m of mon.monsters) db.run('INSERT INTO compendium_official (name, rank, type, danger, summon, region, source_version) VALUES (?,?,?,?,?,?,?)', m.name, m.rank, m.type, m.danger, m.summon ? 1 : 0, 'Unassigned', mon.version);

  db.run("INSERT INTO site_kv (key, value, version, updated_at) VALUES ('alert_threshold', '5', 1, ?)", now);
}

// Sample people, games and staff history. TESTS ONLY (v0.5.20): a normal start never calls this.
function seedSamples(db, now) {
  const ago = (ms) => now - ms;
  // ----- users (sample people from the prototype; staff roster) -----
  const users = [
    ['usr_mara', 'Mara', 'admin'], ['usr_dev', 'Dev', 'moderator'], ['usr_sol', 'Sol', 'moderator'],
    ['usr_rook', 'Rook', null, 1], ['usr_velka', 'Velka'], ['usr_isolde', 'Isolde'], ['usr_thane', 'Thane'],
    ['usr_ilya', 'Ilya'], ['usr_bram', 'Bram'], ['usr_marn', 'Marn'], ['usr_corvin', 'Corvin'], ['usr_quill', 'Quill'],
  ];
  for (const [id, name, staff, trusted] of users) {
    db.run('INSERT INTO users (id, display_name, name_key, staff_level, staff_since, trusted_gm, created_at) VALUES (?,?,?,?,?,?,?)',
      id, name, name.toLowerCase(), staff || null, staff ? ago(86400000 * 30) : null, trusted ? 1 : 0, ago(86400000 * 40));
    db.run("INSERT INTO identities (id, user_id, provider, subject, simulated, created_at) VALUES (?,?,'dev',?,1,?)", newId('idn'), id, name.toLowerCase(), now);
  }
  const befriend = (a, b) => { db.run('INSERT INTO friends (user_id, friend_id, since) VALUES (?,?,?)', a, b, now); db.run('INSERT INTO friends (user_id, friend_id, since) VALUES (?,?,?)', b, a, now); };
  befriend('usr_rook', 'usr_ilya'); befriend('usr_rook', 'usr_bram'); befriend('usr_velka', 'usr_marn');
  // Corvin is blocked by 7 accounts (staff alert sample). Blockers are never named by the API.
  for (const b of ['usr_ilya', 'usr_bram', 'usr_marn', 'usr_velka', 'usr_rook', 'usr_isolde', 'usr_thane']) db.run('INSERT INTO blocks (blocker_id, blocked_id, at) VALUES (?,?,?)', b, 'usr_corvin', ago(86400000 * 3));

  // ----- games -----
  const settings = jstr({ weight: true, approve: true, homebrew: false });
  const games = [
    ['gam_archive', 'The Sunken Archive', 'usr_rook', 'friends', 'A flooded library, a missing archivist, and something that reads back.', 5, 1, 'coast', 'request', ['usr_ilya', 'usr_bram']],
    ['gam_ashes', 'Ashes of the Ninth Bell', 'usr_quill', 'private', 'Your own campaign. Session four is prepared.', 4, 1, 'ruins', 'request', ['usr_ilya'], 'ABC123'],
    ['gam_marsh', 'Marsh Crossing One-Shot', 'usr_velka', 'public', 'A single evening. New players welcome.', 5, 1, 'marsh', 'request', ['usr_marn']],
    ['gam_glass', 'Court of Glass', 'usr_thane', 'public', 'Intrigue-heavy. Currently full.', 5, 1, 'night', 'request', ['usr_ilya', 'usr_bram', 'usr_marn', 'usr_corvin']],
    ['gam_winter', 'The Long Winter', 'usr_rook', 'friends', 'Survival in the northern ice. Friends of the GM only.', 4, 1, 'ice', 'request', []],
    ['gam_dune', 'Dune Runners', 'usr_isolde', 'public', 'Mid-campaign and not taking new players. Spectators welcome.', 6, 0, 'desert', 'open', ['usr_corvin', 'usr_velka']],
  ];
  for (const [id, name, gm, vis, desc, max, open, banner, spectate, players, code] of games) {
    db.run('INSERT INTO games (id, name, gm_id, vis, description, max, open, banner, spectate, session, settings, plan, invite_code, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, name, gm, vis, desc, max, open, jstr({ kind: 'preset', preset: banner }), spectate, 'off', settings, '', code || inviteCode(), ago(86400000 * 20));
    db.run("INSERT INTO game_members (game_id, user_id, role, ready, joined_at, last_at) VALUES (?,?,'gm',0,?,?)", id, gm, now, now);
    for (const p of players) db.run("INSERT INTO game_members (game_id, user_id, role, ready, joined_at, last_at) VALUES (?,?,'player',0,?,?)", id, p, now, now);
  }
  db.run("UPDATE game_members SET ready = 1 WHERE game_id = 'gam_archive' AND user_id = 'usr_ilya'");

  // ----- sample characters for sample players (a signed-in tester starts with none) -----
  const mk = (id, owner, name, line, main, derived, classes, extra = {}) => {
    const sheet = defaultSheet({ line, main, derived, classes, src: 'Sample character', ...extra });
    db.run('INSERT INTO characters (id, owner_id, vault, name, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', id, owner, null, name, charData(sheet), now, now);
  };
  mk('chr_thessaly', 'usr_ilya', 'Thessaly', 'Human · Medic', { Power: 2, Focus: 3, Agility: 3, Toughness: 4 }, { HP: 40, Mana: 9, RP: 6, AP: 4, Initiative: 3 }, [['Medic', 5]]);
  mk('chr_orrin', 'usr_bram', 'Orrin', 'Dwarf · Fighter', { Power: 6, Focus: 2, Agility: 3, Toughness: 6 }, { HP: 52, Mana: 4, RP: 6, AP: 4, Initiative: 3 }, [['Fighter', 6]]);
  db.run("UPDATE game_members SET character_id = 'chr_thessaly' WHERE game_id IN ('gam_archive','gam_ashes') AND user_id = 'usr_ilya'");
  db.run("UPDATE game_members SET character_id = 'chr_orrin' WHERE game_id = 'gam_archive' AND user_id = 'usr_bram'");

  // ----- support, reports, LFG, audit samples -----
  db.run("INSERT INTO tickets (n, user_id, by_name, kind, text, status, owner_id, at) VALUES (200,'usr_ilya','Ilya','Feedback','The tile layout on my phone is great. Could the Games filter stay at the top?','In progress','usr_dev',?)", ago(86400000 * 2));
  db.run("INSERT INTO tickets (n, user_id, by_name, kind, text, status, at) VALUES (201,'usr_marn','Marn','Question','How do I export all my saves before my Patreon ends?','Received',?)", ago(86400000));
  db.run("INSERT INTO reports (n, type, by_id, by_name, about, text, status, owner_id, at) VALUES (1042,'Bug','usr_ilya','Ilya','Map','Token jumps when I drag after drawing.','In progress','usr_dev',?)", ago(86400000 * 2));
  db.run("INSERT INTO reports (n, type, by_id, by_name, about, text, status, game_id, at) VALUES (1043,'Illicit content','usr_marn','Marn','Listing: Court of Glass','The banner image is not suitable.','Received','gam_glass',?)", ago(86400000));
  db.run("INSERT INTO reports (n, type, by_id, by_name, about, text, status, at) VALUES (1044,'Player or GM','usr_bram','Bram','GM Thane','Removed me mid-session and kept my character notes.','Received',?)", ago(3600000 * 5));
  const lfg = [['usr_ilya', 'Looking for a game', 'Evenings Pacific time. New to the system and happy to learn.', 0], ['usr_velka', 'Looking for players', 'Marsh Crossing one-shot. Two seats open Saturday.', 86400000], ['usr_bram', 'Looking for a game', 'Experienced player. Prefer long campaigns with interlude play.', 86400000 * 3]];
  for (const [u, k, t, off] of lfg) db.run('INSERT INTO lfg (id, user_id, kind, text, at) VALUES (?,?,?,?,?)', newId('lfg'), u, k, t, now - off);
  const aud = [[5.2e6, 'usr_mara', 'Mara', 'Admin', 'Published a page', 'Home'], [3.1e6, 'usr_dev', 'Dev', 'Moderator', 'Updated a support request', 'T-200'], [2.4e6, 'usr_sol', 'Sol', 'Moderator', 'Restricted an account', 'Marn, public games'], [9e5, 'usr_mara', 'Mara', 'Admin', 'Accepted a submission', 'Reed Lurker']];
  for (const [off, id, name, lvl, act, det] of aud) db.run('INSERT INTO audit (at, who_id, who_name, level, action, detail) VALUES (?,?,?,?,?,?)', now - off, id, name, lvl, act, det);
}
