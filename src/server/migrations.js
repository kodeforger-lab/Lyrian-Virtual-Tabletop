// Ordered schema migrations. Each runs once, inside a transaction, and is recorded in schema_migrations.
// Rule: never edit a migration that has shipped; add a new one.
import { nameKey } from './lib/util.js';
export const MIGRATIONS = [
  {
    id: 1,
    name: 'v0.1 foundation: accounts, sessions, pages, games, characters, community, staff',
    up(db) {
      db.exec(`
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  email TEXT,
  staff_level TEXT CHECK (staff_level IN ('admin','moderator')),
  staff_since INTEGER,
  restricted INTEGER NOT NULL DEFAULT 0,
  trusted_gm INTEGER NOT NULL DEFAULT 0,
  prefs TEXT NOT NULL DEFAULT '{}',
  onboarding TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE TABLE identities (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('dev','google','discord')),
  subject TEXT NOT NULL,
  simulated INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  UNIQUE (provider, subject)
);
-- Only a sha256 of the cookie token is stored.
CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  game_id TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL
);
CREATE INDEX notifications_user ON notifications(user_id, at);

CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  owner_id TEXT,
  purpose TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  w INTEGER, h INTEGER,
  data BLOB NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE pages (
  key TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  live TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  live_at INTEGER NOT NULL,
  live_by TEXT,
  draft TEXT,
  draft_rev INTEGER NOT NULL DEFAULT 0,
  draft_at INTEGER,
  draft_by TEXT
);
CREATE TABLE page_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_key TEXT NOT NULL,
  version INTEGER NOT NULL,
  doc TEXT NOT NULL,
  footer TEXT,
  by_id TEXT, by_name TEXT, by_level TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX page_history_key ON page_history(page_key, version);
CREATE TABLE publish_schedule (
  id TEXT PRIMARY KEY,
  page_key TEXT NOT NULL,
  at INTEGER NOT NULL,
  by_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE site_kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
CREATE TABLE slots (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  w INTEGER NOT NULL, h INTEGER NOT NULL,
  live TEXT, draft TEXT,
  hist INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE icons (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('built','upload')),
  spec TEXT,
  asset_id TEXT
);
CREATE TABLE links (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('page','web')),
  url TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '',
  style TEXT NOT NULL DEFAULT '',
  new_tab INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE games (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  gm_id TEXT NOT NULL REFERENCES users(id),
  vis TEXT NOT NULL DEFAULT 'private' CHECK (vis IN ('public','friends','private')),
  description TEXT NOT NULL DEFAULT '',
  max INTEGER NOT NULL DEFAULT 5 CHECK (max BETWEEN 1 AND 12),
  open INTEGER NOT NULL DEFAULT 1,
  banner TEXT NOT NULL,
  spectate TEXT NOT NULL DEFAULT 'request' CHECK (spectate IN ('off','request','open')),
  session TEXT NOT NULL DEFAULT 'off' CHECK (session IN ('off','on','paused')),
  settings TEXT NOT NULL DEFAULT '{}',
  plan TEXT NOT NULL DEFAULT '',
  invite_code TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE TABLE game_members (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('gm','player','spectator')),
  ready INTEGER NOT NULL DEFAULT 0,
  character_id TEXT,
  save_mode TEXT NOT NULL DEFAULT 'new' CHECK (save_mode IN ('new','shared','master')),
  save_pending INTEGER NOT NULL DEFAULT 0,
  joined_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, user_id)
);
CREATE INDEX game_members_user ON game_members(user_id);
CREATE TABLE spectate_requests (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
  at INTEGER NOT NULL,
  UNIQUE (game_id, user_id)
);
CREATE TABLE invitations (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  from_id TEXT NOT NULL REFERENCES users(id),
  to_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
  at INTEGER NOT NULL
);
CREATE TABLE friends (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  since INTEGER NOT NULL,
  PRIMARY KEY (user_id, friend_id)
);
CREATE TABLE friend_requests (
  id TEXT PRIMARY KEY,
  from_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
  at INTEGER NOT NULL
);
CREATE TABLE blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE TABLE characters (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vault TEXT,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX characters_owner ON characters(owner_id);

CREATE TABLE tickets (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT, by_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Received' CHECK (status IN ('Received','In progress','Resolved')),
  owner_id TEXT,
  at INTEGER NOT NULL
);
CREATE TABLE reports (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL CHECK (type IN ('Bug','Player or GM','Illicit content')),
  by_id TEXT, by_name TEXT NOT NULL,
  about TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Received' CHECK (status IN ('Received','In progress','Resolved')),
  owner_id TEXT,
  game_id TEXT,
  at INTEGER NOT NULL
);
CREATE TABLE lfg (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('Looking for a game','Looking for players')),
  text TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  who_id TEXT, who_name TEXT NOT NULL, level TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE TABLE compendium_official (
  name TEXT PRIMARY KEY,
  rank TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL,
  danger TEXT NOT NULL,
  summon INTEGER NOT NULL DEFAULT 0,
  region TEXT NOT NULL DEFAULT 'Unassigned',
  source_version TEXT
);
CREATE TABLE rulebook_sections (
  idx INTEGER PRIMARY KEY,
  level INTEGER NOT NULL,
  title TEXT NOT NULL,
  anchor TEXT NOT NULL
);
INSERT INTO sqlite_sequence (name, seq) VALUES ('tickets', 200);
INSERT INTO sqlite_sequence (name, seq) VALUES ('reports', 1041);
`);
    },
  },
  {
    id: 2,
    name: 'display-name skeleton keys (look-alike protection)',
    up(db) {
      // name_key now folds look-alike characters. Re-key every account; if two old accounts collapse to one key, the later one keeps a unique suffix key.
      const seen = new Set();
      for (const u of db.all('SELECT id, display_name FROM users ORDER BY created_at, rowid')) {
        let k = nameKey(u.display_name); let n = 2;
        while (seen.has(k)) k = `${nameKey(u.display_name)}#${n++}`;
        seen.add(k);
        db.run('UPDATE users SET name_key = ? WHERE id = ?', k, u.id);
      }
    },
  },
  {
    id: 3,
    name: 'v0.2 schema: game-room content, community content, table',
    up(db) {
      db.exec(`
ALTER TABLE notifications ADD COLUMN ref_type TEXT;
ALTER TABLE notifications ADD COLUMN ref_id TEXT;
ALTER TABLE notifications ADD COLUMN href TEXT;
CREATE INDEX idx_members_user ON game_members(user_id);
CREATE INDEX idx_notifications_user ON notifications(user_id, at);

-- game room content
CREATE TABLE board_posts (id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, user_id TEXT NOT NULL, text TEXT NOT NULL, act TEXT NOT NULL DEFAULT '', pinned INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
CREATE INDEX idx_board_game ON board_posts(game_id, at);
-- kind: gm (GM private notes), me (a player journal, the GM can read), party (shared, optimistic revision)
CREATE TABLE journals (game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, kind TEXT NOT NULL, user_id TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '', rev INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (game_id, kind, user_id));
CREATE TABLE polls (id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, title TEXT NOT NULL, options TEXT NOT NULL, picked INTEGER, created_by TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE poll_votes (poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE, user_id TEXT NOT NULL, opt INTEGER NOT NULL, answer TEXT NOT NULL, PRIMARY KEY (poll_id, user_id, opt));
CREATE TABLE events (id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, title TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', starts_at INTEGER, created_by TEXT, created_at INTEGER NOT NULL);
CREATE INDEX idx_events_start ON events(starts_at);
CREATE TABLE event_rsvps (event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE, user_id TEXT NOT NULL, answer TEXT NOT NULL, PRIMARY KEY (event_id, user_id));
CREATE TABLE recaps (id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, n INTEGER NOT NULL, text TEXT NOT NULL, by_id TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE handouts (id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, title TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', asset_id TEXT, reveal TEXT NOT NULL DEFAULT 'hidden', created_at INTEGER NOT NULL);
CREATE TABLE game_docs (game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, kind TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (game_id, kind));
CREATE TABLE safety_signals (id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, user_id TEXT NOT NULL, anonymous INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE TABLE safety_notes (id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, user_id TEXT NOT NULL, text TEXT NOT NULL, reported INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
CREATE TABLE awards (id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, character_id TEXT NOT NULL, exp INTEGER NOT NULL DEFAULT 0, ip INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', by_id TEXT NOT NULL, at INTEGER NOT NULL);

-- community content and staff content tools
CREATE TABLE homebrew (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, region TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE submissions (id TEXT PRIMARY KEY, homebrew_id TEXT NOT NULL REFERENCES homebrew(id) ON DELETE CASCADE, by_id TEXT NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', decided_by TEXT, at INTEGER NOT NULL, decided_at INTEGER);
CREATE TABLE content_records (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, data TEXT NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, updated_by TEXT, updated_at INTEGER NOT NULL);
CREATE TABLE rollouts (id TEXT PRIMARY KEY, record_id TEXT, kind TEXT NOT NULL, summary TEXT NOT NULL, status TEXT NOT NULL, found_at INTEGER NOT NULL, decided_by TEXT, decided_at INTEGER);
CREATE TABLE templates (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL, by_id TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE connection_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, ok INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', by_id TEXT);
CREATE TABLE compendium_used (user_id TEXT NOT NULL, entry_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, entry_id));

-- game table
CREATE TABLE table_state (game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE, live TEXT NOT NULL DEFAULT '[]', split INTEGER NOT NULL DEFAULT 0, epoch INTEGER NOT NULL DEFAULT 1, layout TEXT, seq INTEGER NOT NULL DEFAULT 0);
CREATE TABLE table_scenes (id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, name TEXT NOT NULL, theme TEXT NOT NULL DEFAULT 'forest', overlay TEXT NOT NULL DEFAULT 'none', ft INTEGER NOT NULL DEFAULT 5, cell INTEGER NOT NULL DEFAULT 40, spawn TEXT, bg_asset TEXT, fog TEXT NOT NULL, marks TEXT NOT NULL DEFAULT '[]', zones TEXT NOT NULL DEFAULT '[]', saves TEXT NOT NULL DEFAULT '[]', groups TEXT NOT NULL DEFAULT '[]', init_on INTEGER NOT NULL DEFAULT 0, init_round INTEGER NOT NULL DEFAULT 1, init_turn INTEGER NOT NULL DEFAULT 0, pos INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX idx_scenes_game ON table_scenes(game_id, pos);
CREATE TABLE table_tokens (id TEXT PRIMARY KEY, scene_id TEXT NOT NULL REFERENCES table_scenes(id) ON DELETE CASCADE, game_id TEXT NOT NULL, name TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, r INTEGER NOT NULL DEFAULT 20, color TEXT NOT NULL DEFAULT '#c9a24b', npc INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, hp INTEGER, max INTEGER, character_id TEXT, owner_id TEXT, asset_id TEXT, grp TEXT, init INTEGER, ib INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT '[]');
CREATE INDEX idx_tokens_scene ON table_tokens(scene_id);
-- kind: talk | roll | system | loot | whisper. seq is the stable cursor used by ?after= and SSE ids.
CREATE TABLE chat_messages (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, epoch INTEGER NOT NULL DEFAULT 1, scene_id TEXT, kind TEXT NOT NULL, from_id TEXT, from_name TEXT NOT NULL, to_id TEXT, hidden INTEGER NOT NULL DEFAULT 0, text TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}', at INTEGER NOT NULL);
CREATE INDEX idx_chat_game ON chat_messages(game_id, seq);
`);
    },
  },
  {
    id: 4,
    name: 'safety_signal_kind',
    up(db) {
      // The table safety signal says what the player wants: pause the scene, change direction, or skip the topic. Existing rows read as a pause.
      db.exec("ALTER TABLE safety_signals ADD COLUMN kind TEXT NOT NULL DEFAULT 'pause'");
    },
  },
  {
    id: 5,
    name: 'builder_drafts',
    up(db) {
      // One saved character builder draft per account. The draft is the builder's own JSON; it is re-validated whenever it is used.
      db.exec('CREATE TABLE builder_drafts (owner_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL, updated_at INTEGER NOT NULL)');
    },
  },
  {
    id: 6,
    name: 'builder_media_slots',
    up(db) {
      // Art slots for the character builder. Official art arrives later; until then each slot shows a placeholder staff can fill in the media editor.
      const rows = [
        ['builder-guide', 'Builder guide portrait', 600, 900],
        ['builder-race-chimera', 'Builder race: Chimera', 900, 600],
        ['builder-race-demon', 'Builder race: Demon', 900, 600],
        ['builder-race-fae', 'Builder race: Fae', 900, 600],
        ['builder-race-human', 'Builder race: Human', 900, 600],
        ['builder-race-youkai', 'Builder race: Youkai', 900, 600],
        ['builder-race-special', 'Builder race: Special', 900, 600],
        ['builder-class', 'Builder class card', 600, 400],
        ['builder-item', 'Builder item card', 600, 400],
      ];
      for (const r of rows) db.run('INSERT OR IGNORE INTO slots (id, name, w, h) VALUES (?,?,?,?)', ...r);
    },
  },
  {
    id: 7,
    name: 'lookup indexes (foreign keys and the queries that run on every visit)',
    up(db) {
      // Nothing visible changes: the same rows come back, found without reading whole tables. Without an index on the child column of a
      // foreign key, SQLite reads the entire child table every time a game or an account is deleted, and the lookups below scan too.
      const q = (n) => `"${String(n).replace(/"/g, '""')}"`;
      const tables = db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((r) => r.name);
      const leading = (table) => db.all(`PRAGMA index_list(${q(table)})`).map((ix) => db.all(`PRAGMA index_info(${q(ix.name)})`).map((c) => c.name));
      for (const t of tables) {
        const fks = new Map();
        for (const fk of db.all(`PRAGMA foreign_key_list(${q(t)})`)) { if (!fks.has(fk.id)) fks.set(fk.id, []); fks.get(fk.id)[fk.seq] = fk.from; }
        for (const cols of fks.values()) {
          const have = leading(t).some((ix) => cols.every((c, i) => ix[i] === c));
          if (!have) db.exec(`CREATE INDEX IF NOT EXISTS ${q(`idx_${t}_${cols.join('_')}`)} ON ${q(t)} (${cols.map(q).join(', ')})`);
        }
      }
      // Lookups the app runs on its own (token moves at a table, queues, lists by owner or status).
      const more = [
        ['table_tokens', 'game_id, owner_id'], ['table_tokens', 'character_id'],
        ['game_members', 'character_id'], ['games', 'gm_id'],
        ['homebrew', 'owner_id'], ['homebrew', 'kind, created_at'],
        ['submissions', 'status'], ['submissions', 'by_id, at'],
        ['tickets', 'status, n'], ['tickets', 'user_id'],
        ['reports', 'status, type, n'], ['reports', 'by_id'],
        ['safety_signals', 'game_id, at'], ['safety_notes', 'game_id, at'], ['safety_notes', 'user_id, at'],
        ['board_posts', 'user_id, at'], ['journals', 'user_id'],
        ['friend_requests', 'to_id, status'], ['friend_requests', 'from_id, status'],
        ['invitations', 'to_id, status'], ['invitations', 'game_id, to_id'],
        ['awards', 'game_id, at'], ['recaps', 'game_id, n'],
        ['rollouts', 'status'], ['rollouts', 'record_id'],
        ['audit', 'who_id, at'], ['lfg', 'user_id'], ['templates', 'kind, at'], ['assets', 'owner_id'],
        ['sessions', 'created_at'], ['sessions', 'expires_at'],
      ];
      for (const [t, cols] of more) {
        if (!tables.includes(t)) continue;
        const want = cols.split(',').map((c) => c.trim());
        const have = new Set(db.all(`PRAGMA table_info(${q(t)})`).map((c) => c.name));
        if (!want.every((c) => have.has(c))) continue;     // a column this version does not have: skip, never fail the update
        db.exec(`CREATE INDEX IF NOT EXISTS ${q(`idx_${t}_${want.join('_')}`)} ON ${q(t)} (${want.map(q).join(', ')})`);
      }
    },
  },
  {
    id: 8,
    name: 'dev tools test mode: disposable seats',
    up(db) {
      // Nothing changes for normal accounts. test_ws marks an account as a disposable test seat so it stays out of live lists.
      db.exec('ALTER TABLE users ADD COLUMN test_ws TEXT');
      db.exec('CREATE TABLE test_workspaces (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE, seeding INTEGER NOT NULL DEFAULT 0, games TEXT NOT NULL DEFAULT \'[]\', created_at INTEGER NOT NULL)');
      db.exec('CREATE TABLE test_seats (token TEXT PRIMARY KEY, ws_id TEXT NOT NULL REFERENCES test_workspaces(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id), seat TEXT NOT NULL)');
      db.exec('CREATE INDEX idx_test_seats_ws ON test_seats (ws_id)');
      db.exec('CREATE INDEX idx_test_seats_user ON test_seats (user_id)');
    },
  },
  {
    id: 9,
    name: 'per-scene map size',
    up(db) {
      // Every existing scene keeps its 32 by 20 grid, so its stored fog still fits.
      db.exec('ALTER TABLE table_scenes ADD COLUMN cols INTEGER NOT NULL DEFAULT 32');
      db.exec('ALTER TABLE table_scenes ADD COLUMN rows INTEGER NOT NULL DEFAULT 20');
    },
  },
  {
    id: 10,
    name: 'homebrew of every kind, staff-approved entries, social preferences',
    up(db) {
      // Homebrew of the four new kinds lives in the existing homebrew table. Approved entries are copies staff accepted, kept apart from them.
      db.exec('CREATE TABLE IF NOT EXISTS approved_entries (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, region TEXT NOT NULL DEFAULT \'\', data TEXT NOT NULL, homebrew_id TEXT, approved_by TEXT REFERENCES users(id), approved_at INTEGER NOT NULL)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_approved_kind ON approved_entries (kind, approved_at)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_approved_by ON approved_entries (approved_by)');
      const cols = new Set(db.all('PRAGMA table_info(users)').map((c) => c.name));
      if (!cols.has('friend_policy')) db.exec("ALTER TABLE users ADD COLUMN friend_policy TEXT NOT NULL DEFAULT 'anyone'");
      if (!cols.has('default_homebrew_share')) db.exec("ALTER TABLE users ADD COLUMN default_homebrew_share TEXT NOT NULL DEFAULT 'friends'");
      if (!cols.has('show_online_status')) db.exec('ALTER TABLE users ADD COLUMN show_online_status INTEGER NOT NULL DEFAULT 1');
    },
  },
  {
    id: 11,
    name: 'world and regional maps, locations, permanent death',
    up(db) {
      db.exec("CREATE TABLE IF NOT EXISTS world_map_config (id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT 'The world', bg_asset_id TEXT, theme TEXT NOT NULL DEFAULT 'parchment', scale_label TEXT NOT NULL DEFAULT '', announcement TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 0, updated_by TEXT REFERENCES users(id), updated_at INTEGER NOT NULL DEFAULT 0)");
      db.exec('CREATE INDEX IF NOT EXISTS idx_world_map_by ON world_map_config (updated_by)');
      db.exec("CREATE TABLE IF NOT EXISTS regional_maps (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, parent_region TEXT NOT NULL DEFAULT '', bg_asset_id TEXT, theme TEXT NOT NULL DEFAULT 'parchment', world_x REAL NOT NULL DEFAULT 500, world_y REAL NOT NULL DEFAULT 500, description TEXT NOT NULL DEFAULT '', status_update TEXT NOT NULL DEFAULT '', landmarks_json TEXT NOT NULL DEFAULT '[]', sort_order INTEGER NOT NULL DEFAULT 0, updated_by TEXT REFERENCES users(id), updated_at INTEGER NOT NULL)");
      db.exec('CREATE INDEX IF NOT EXISTS idx_regional_maps_by ON regional_maps (updated_by)');
      const has = (t) => new Set(db.all(`PRAGMA table_info(${t})`).map((c) => c.name));
      const add = (t, col, def) => { if (!has(t).has(col)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${col} ${def}`); };
      // Every existing character is alive and has no place on the map until its owner chooses one.
      add('characters', 'life_status', "TEXT NOT NULL DEFAULT 'alive'"); add('characters', 'died_at', 'INTEGER'); add('characters', 'death_cause', "TEXT NOT NULL DEFAULT ''");
      add('characters', 'death_game_id', 'TEXT'); add('characters', 'death_region_id', 'TEXT'); add('characters', 'death_location_label', "TEXT NOT NULL DEFAULT ''"); add('characters', 'death_x', 'REAL'); add('characters', 'death_y', 'REAL');
      add('characters', 'show_memorial', 'INTEGER NOT NULL DEFAULT 1');
      add('characters', 'world_region_id', 'TEXT'); add('characters', 'world_location_label', "TEXT NOT NULL DEFAULT ''"); add('characters', 'world_x', 'REAL'); add('characters', 'world_y', 'REAL');
      add('characters', 'world_status_note', "TEXT NOT NULL DEFAULT ''"); add('characters', 'follow_session_location', 'INTEGER NOT NULL DEFAULT 0');
      add('games', 'world_region_id', 'TEXT'); add('games', 'world_location_label', "TEXT NOT NULL DEFAULT ''"); add('games', 'world_x', 'REAL'); add('games', 'world_y', 'REAL'); add('games', 'show_on_world_map', 'INTEGER NOT NULL DEFAULT 1');
      // The two new pages (FAQ, World map) get a layout record in a site that already has pages; a new site gets them from the seed.
      if (db.get('SELECT COUNT(*) AS n FROM pages').n) for (const [key, title] of [['faq', 'FAQ'], ['worldmap', 'World map']]) {
        if (db.get('SELECT 1 AS x FROM pages WHERE key = ?', key)) continue;
        const like = db.get("SELECT live FROM pages WHERE key = 'help'") || db.get('SELECT live FROM pages LIMIT 1');
        const doc = JSON.stringify({ ...JSON.parse(like.live), tiles: [], blocks: [] }); const at = Date.now();
        db.run('INSERT INTO pages (key, title, live, version, live_at) VALUES (?,?,?,1,?)', key, title, doc, at);
        db.run('INSERT INTO page_history (page_key, version, doc, footer, by_name, by_level, at) VALUES (?,?,?,?,?,?,?)', key, 1, doc, null, 'Original build', '', at);
      }
      // A fallen character cannot be changed by any route, present or future: the database itself refuses. Only the memorial switch stays free.
      db.exec("CREATE TRIGGER IF NOT EXISTS characters_fallen_frozen BEFORE UPDATE OF name, data, vault, owner_id, life_status, died_at, death_cause, death_game_id, world_region_id, world_location_label, world_x, world_y, world_status_note, follow_session_location ON characters WHEN OLD.life_status = 'dead' BEGIN SELECT RAISE(ABORT, 'character_dead'); END");
    },
  },
  {
    id: 12,
    name: 'world map fog of unknown regions, and when a character position was last shared',
    up(db) {
      const has = (t, c) => db.all(`PRAGMA table_info(${t})`).some((x) => x.name === c);
      const add = (t, c, def) => { if (!has(t, c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
      add('world_map_config', 'fog', "TEXT NOT NULL DEFAULT ''");
      add('regional_maps', 'fog', "TEXT NOT NULL DEFAULT ''");
      add('characters', 'world_updated_at', 'INTEGER');
    },
  },
  {
    id: 13,
    name: 'who may see a character on the world map (only me, friends and party, everyone)',
    up(db) {
      // Every existing character starts as "only me": nobody is shown on the map until its owner chooses to be.
      if (!db.all('PRAGMA table_info(characters)').some((x) => x.name === 'world_visibility')) db.exec("ALTER TABLE characters ADD COLUMN world_visibility TEXT NOT NULL DEFAULT 'private'");
    },
  },
  {
    id: 14,
    name: 'each person keeps their own arrangement of the game table panels, per table (0.4.0)',
    up(db) {
      db.exec('CREATE TABLE IF NOT EXISTS table_layouts (game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, layout TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (game_id, user_id))');
      db.exec('CREATE INDEX IF NOT EXISTS table_layouts_user ON table_layouts (user_id)');
    },
  },
  {
    id: 15,
    name: 'web editor, merged as 0.4.2 (it was migration 14 in the editor chat, where the build was called 0.3.11): pages staff create, site menu draft and live, site polls',
    up(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS custom_pages (
        slug TEXT PRIMARY KEY, title TEXT NOT NULL, aud TEXT NOT NULL DEFAULT 'all', status TEXT NOT NULL DEFAULT 'active',
        redirect_to TEXT, created_by TEXT, created_at INTEGER NOT NULL, removed_at INTEGER, removed_by TEXT)`);
      db.exec(`CREATE TABLE IF NOT EXISTS site_poll_votes (
        page_key TEXT NOT NULL, tile_id TEXT NOT NULL, user_id TEXT NOT NULL, opt INTEGER NOT NULL, at INTEGER NOT NULL,
        PRIMARY KEY (page_key, tile_id, user_id))`);
    },
  },
  {
    id: 16,
    name: 'merged as 0.4.3 (it was migration 14 in the staff chat): staff roles (admin, web page editor, moderator), timed restrictions, report chat logs, moderation tools',
    up(db) {
      const has = (t, c) => db.all(`PRAGMA table_info(${t})`).some((x) => x.name === c);
      const add = (t, c, def) => { if (!has(t, c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
      // staff_level keeps its old values (admin / moderator) so nothing that reads it changes; staff_role adds the Web Page Editor.
      // A Web Page Editor is stored as staff_level 'moderator' + staff_role 'editor'; userFromRow reads staff_role first.
      add('users', 'staff_role', 'TEXT');
      db.exec("UPDATE users SET staff_role = staff_level WHERE staff_level IS NOT NULL AND staff_role IS NULL");
      // A restriction from public games can end on its own (restricted_until) or last until lifted (NULL). Reason and who placed it are kept.
      add('users', 'restricted_until', 'INTEGER'); add('users', 'restricted_reason', "TEXT NOT NULL DEFAULT ''");
      add('users', 'restricted_by', 'TEXT'); add('users', 'restricted_at', 'INTEGER');
      // Reports gain the Chat type, the account the report is about, a frozen copy of the table chat the reporter attached,
      // an escalation flag and an outcome. SQLite cannot widen a CHECK, so the table is rebuilt; nothing references it.
      db.exec(`CREATE TABLE reports_v14 (
        n INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL CHECK (type IN ('Bug','Player or GM','Illicit content','Chat')),
        by_id TEXT, by_name TEXT NOT NULL, about TEXT NOT NULL, text TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Received' CHECK (status IN ('Received','In progress','Resolved')),
        owner_id TEXT, game_id TEXT, at INTEGER NOT NULL,
        target_id TEXT, chat TEXT NOT NULL DEFAULT '[]', escalated INTEGER NOT NULL DEFAULT 0, outcome TEXT NOT NULL DEFAULT '')`);
      db.exec('INSERT INTO reports_v14 (n, type, by_id, by_name, about, text, status, owner_id, game_id, at) SELECT n, type, by_id, by_name, about, text, status, owner_id, game_id, at FROM reports');
      db.exec('DROP TABLE reports');
      db.exec('ALTER TABLE reports_v14 RENAME TO reports');
      db.exec('CREATE INDEX IF NOT EXISTS idx_reports_status_type_n ON reports (status, type, n)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_reports_by_id ON reports (by_id)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_reports_target ON reports (target_id, at)');
      // Everything staff do to or note about an account: warnings, restrictions, lifts, notes, escalations. The account's moderation record.
      db.exec("CREATE TABLE IF NOT EXISTS mod_actions (id TEXT PRIMARY KEY, user_id TEXT, report_n INTEGER, kind TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', by_id TEXT, by_name TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL)");
      db.exec('CREATE INDEX IF NOT EXISTS idx_mod_actions_user ON mod_actions (user_id, at)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_mod_actions_report ON mod_actions (report_n, at)');
      // Watchlist: staff hear about the next report on these accounts. Nothing changes for the player.
      db.exec("CREATE TABLE IF NOT EXISTS mod_watch (user_id TEXT PRIMARY KEY, why TEXT NOT NULL, until INTEGER NOT NULL, by_id TEXT, at INTEGER NOT NULL)");
      // Appeals: one per restriction, decided by someone other than the staff member who restricted.
      db.exec("CREATE TABLE IF NOT EXISTS mod_appeals (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, restricted_at INTEGER NOT NULL, restricted_by TEXT, text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'waiting', reply TEXT NOT NULL DEFAULT '', decided_by TEXT, at INTEGER NOT NULL, decided_at INTEGER, UNIQUE (user_id, restricted_at))");
      db.exec('CREATE INDEX IF NOT EXISTS idx_mod_appeals_status ON mod_appeals (status, at)');
      // Public text the word filter held or flagged, and pictures waiting for a look.
      db.exec("CREATE TABLE IF NOT EXISTS mod_held (id TEXT PRIMARY KEY, kind TEXT NOT NULL, ref_id TEXT, user_id TEXT, text TEXT NOT NULL DEFAULT '', terms TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'waiting', at INTEGER NOT NULL, decided_by TEXT, decided_at INTEGER)");
      db.exec('CREATE INDEX IF NOT EXISTS idx_mod_held_status ON mod_held (status, kind, at)');
      // LFG posts the filter holds stay out of the board until staff allow them.
      add('lfg', 'held', 'INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    id: 17,
    name: 'compendium merger (homebrew package HB-19): every accepted submission has its approved copy',
    up(db) {
      // Before v0.3.3 an accepted submission was shown in the compendium by reading the maker's live homebrew row. The compendium now reads
      // only approved copies, so any accepted entry that never got a copy gets one here, once. The maker's row is left as it is.
      const KIND = { 'New monster': 'Monster', 'Item or equipment': 'Equipment', Monster: 'Monster', NPC: 'NPC', Race: 'Race', Class: 'Class', Breakthrough: 'Breakthrough', Equipment: 'Equipment', Prop: 'Prop' };
      const PRIVATE = ['vis', 'gameId', 'sharedWith', 'sharedMode', 'secret', 'gmNote', 'reviewNote', 'submissionId', 'officialRefId'];
      const rows = db.all("SELECT s.id AS sid, s.decided_by, s.decided_at, h.* FROM submissions s JOIN homebrew h ON h.id = s.homebrew_id WHERE s.status = 'accepted' AND NOT EXISTS (SELECT 1 FROM approved_entries a WHERE a.homebrew_id = h.id)");
      let n = 0;
      for (const h of rows) {
        const kind = KIND[h.kind]; if (!kind) continue;
        let d = {}; try { d = JSON.parse(h.data || '{}') || {}; } catch { d = {}; }
        const entry = { ...d, tags: (Array.isArray(d.tags) ? d.tags : []).filter((t) => t !== 'homebrew'), source: 'staff_approved', homebrewSourceId: h.id };
        for (const k of PRIVATE) delete entry[k];
        if (entry.text && !entry.description) entry.description = entry.text;
        n += 1;
        db.run('INSERT INTO approved_entries (id, kind, name, region, data, homebrew_id, approved_by, approved_at) VALUES (?,?,?,?,?,?,?,?)', `off_bf17_${String(n).padStart(4, '0')}_${String(h.id).slice(-8)}`, kind, h.name, h.region || '', JSON.stringify(entry), h.id, h.decided_by || null, h.decided_at || Date.now());
      }
    },
  },
  {
    id: 18,
    name: 'one submit path (homebrew package HB-21): older free-text submissions become ordinary homebrew entries of their real kind',
    up(db) {
      // 'New monster' and 'Item or equipment' were kinds only the old submit form knew. Each row keeps its id, owner, submission and status;
      // only its kind is corrected, and its free text also becomes its description so the homebrew screens can show it.
      for (const [from, to] of [['New monster', 'Monster'], ['Item or equipment', 'Equipment']]) {
        for (const h of db.all('SELECT id, data FROM homebrew WHERE kind = ?', from)) {
          let d = {}; try { d = JSON.parse(h.data || '{}') || {}; } catch { d = {}; }
          if (d.text && !d.description) d.description = d.text;
          d.legacyKind = from;
          db.run('UPDATE homebrew SET kind = ?, data = ? WHERE id = ?', to, JSON.stringify(d), h.id);
        }
      }
    },
  },
  {
    id: 19,
    name: 'homebrew at the table (HB-04, HB-08, HB-16): a token keeps a copy of the entry it was placed from; scenes get a props layer',
    up(db) {
      if (!db.all('PRAGMA table_info(table_tokens)').some((c) => c.name === 'entry')) db.exec('ALTER TABLE table_tokens ADD COLUMN entry TEXT');
      db.exec(`CREATE TABLE IF NOT EXISTS table_props (id TEXT PRIMARY KEY, scene_id TEXT NOT NULL REFERENCES table_scenes(id) ON DELETE CASCADE, game_id TEXT NOT NULL, name TEXT NOT NULL,
        x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL DEFAULT 5, h REAL NOT NULL DEFAULT 5, rot INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL DEFAULT 'scenery', hidden INTEGER NOT NULL DEFAULT 0,
        asset_id TEXT, data TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL DEFAULT 0);
        CREATE INDEX IF NOT EXISTS idx_props_scene ON table_props(scene_id);
        CREATE INDEX IF NOT EXISTS idx_props_game ON table_props(game_id);`);
    },
  },
  {
    id: 20,
    name: 'every page is drawn as tiles (v0.5.2): Sign in, Invitation, Level up and Page not found get a layout record',
    up(db) {
      if (!db.get('SELECT COUNT(*) AS n FROM pages').n) return;   // a new site gets them from the seed
      for (const [key, title] of [['signin', 'Sign in'], ['invite', 'Invitation'], ['levelup', 'Level up'], ['notfound', 'Page not found']]) {
        if (db.get('SELECT 1 AS x FROM pages WHERE key = ?', key)) continue;
        const doc = JSON.stringify({ tiles: [], blocks: [], sections: [], removed: [], layout: {} }); const at = Date.now();
        db.run('INSERT INTO pages (key, title, live, version, live_at) VALUES (?,?,?,1,?)', key, title, doc, at);
        db.run('INSERT INTO page_history (page_key, version, doc, footer, by_name, by_level, at) VALUES (?,?,?,?,?,?,?)', key, 1, doc, null, 'Original build', '', at);
      }
    },
  },
  {
    id: 21,
    name: 'dynamic lighting (v0.5.3): a scene keeps its lighting settings; a token keeps a light and vision the GM set by hand',
    up(db) {
      const has = (t, c) => db.all(`PRAGMA table_info(${t})`).some((x) => x.name === c);
      if (!has('table_scenes', 'light')) db.exec('ALTER TABLE table_scenes ADD COLUMN light TEXT');
      if (!has('table_tokens', 'light')) db.exec('ALTER TABLE table_tokens ADD COLUMN light TEXT');
      if (!has('table_tokens', 'vis')) db.exec('ALTER TABLE table_tokens ADD COLUMN vis TEXT');
    },
  },
  {
    id: 22,
    name: 'prop linking (v0.5.4): the table remembers which live scene is the master',
    up(db) { if (!db.all('PRAGMA table_info(table_state)').some((x) => x.name === 'master')) db.exec('ALTER TABLE table_state ADD COLUMN master TEXT'); },
  },
  {
    id: 23,
    name: 'expeditions (v0.5.5): a GM saves a named set of linked scenes to their account and loads one into a table as the active expedition',
    up(db) {
      const has = (t, c) => db.all(`PRAGMA table_info(${t})`).some((x) => x.name === c);
      db.exec(`CREATE TABLE IF NOT EXISTS expeditions (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, vis TEXT NOT NULL DEFAULT 'private' CHECK (vis IN ('private','friends')), data TEXT NOT NULL, scenes INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, from_id TEXT);
CREATE INDEX IF NOT EXISTS idx_expeditions_owner ON expeditions(owner_id, updated_at);`);
      for (const [t, c, d] of [['table_state', 'exp_id', 'TEXT'], ['table_state', 'exp_name', 'TEXT'], ['table_scenes', 'exp', 'TEXT'], ['table_scenes', 'prepared', 'INTEGER NOT NULL DEFAULT 0'], ['table_scenes', 'mapx', 'REAL'], ['table_scenes', 'mapy', 'REAL']]) if (!has(t, c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`);
    },
  },
  {
    id: 24,
    name: 'several world maps (v0.5.10): world maps keep an order, and every regional map belongs to one of them',
    up(db) {
      const has = (t, c) => db.all(`PRAGMA table_info(${t})`).some((x) => x.name === c);
      if (!has('world_map_config', 'sort_order')) db.exec('ALTER TABLE world_map_config ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0');
      if (!has('regional_maps', 'world_id')) db.exec("ALTER TABLE regional_maps ADD COLUMN world_id TEXT NOT NULL DEFAULT 'default'");
    },
  },
  {
    id: 25,
    name: 'the live world map (v0.5.19): 48-hour sightings with votes, the staff setting for them, and each NPC\'s hometown and last seen place',
    up(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS world_sightings (id TEXT PRIMARY KEY, world_id TEXT NOT NULL DEFAULT 'default', x REAL NOT NULL, y REAL NOT NULL, text TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_world_sightings ON world_sightings(world_id, created_at);
CREATE INDEX IF NOT EXISTS idx_world_sightings_owner ON world_sightings(owner_id);
CREATE TABLE IF NOT EXISTS world_sighting_votes (sighting_id TEXT NOT NULL REFERENCES world_sightings(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, at INTEGER NOT NULL, PRIMARY KEY (sighting_id, user_id));
CREATE INDEX IF NOT EXISTS idx_world_sighting_votes_user ON world_sighting_votes(user_id);
CREATE TABLE IF NOT EXISTS world_npc_places (entry_id TEXT PRIMARY KEY, home_region_id TEXT, seen_region_id TEXT, updated_by TEXT, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS world_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
    },
  },
  {
    id: 26,
    name: 'real sign-in (v0.5.20): a password hash per account. Google and Discord sign-ins use the identities table that was already there',
    up(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS credentials (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, hash TEXT NOT NULL, updated_at INTEGER NOT NULL);`);
    },
  },
  {
    id: 27,
    name: 'password reset without email (v0.5.21): one recovery code per account, and one-time reset codes made by an Admin or by whoever runs the server. Only hashes are stored',
    up(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS recovery_codes (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, hash TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reset_codes (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, hash TEXT NOT NULL, made_by TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_reset_codes_user ON reset_codes(user_id);`);
    },
  },
  {
    id: 28,
    name: 'bundled home page art (v0.5.23): a slot staff cleared on purpose stays plain, and the signed-in home banner gets its own slot',
    up(db) {
      // plain = 1: staff removed the picture on purpose, so the bundled one must not come back by itself.
      const has = (tb, c) => db.all(`PRAGMA table_info(${tb})`).some((x) => x.name === c);
      if (!has('slots', 'plain')) db.exec('ALTER TABLE slots ADD COLUMN plain INTEGER NOT NULL DEFAULT 0');
      // A slot that had a published picture taken away before this version was cleared on purpose.
      db.exec('UPDATE slots SET plain = 1 WHERE live IS NULL AND hist > 0');
      // The new slot row itself is added by seedIfNeeded, which makes sure every slot in server/defaults.js exists.
    },
  },
];
