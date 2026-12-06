# Migration 14: homebrew v2, props and container loot

Add migration 14 to `server/migrations.js` after 13 ("who may see a character on the world map"). Like the others, it must be safe to run on a database that already has some of it (use `IF NOT EXISTS`, and check the columns before an `ALTER`).

## 1. Homebrew entries

No new table: entries stay in `homebrew (id, owner_id, kind, name, data, region, ...)`. The change is in `data`:

- `data.v = 2` on every entry written by the new builders.
- `kind` may now also be `'Prop'`. The `KIND_SQL` list in `staffcontent.js` comes from `HB_KINDS`, so it follows automatically once HB-03 adds Prop.
- Image fields hold asset ids:

| Kinds | Fields | Asset purpose |
|---|---|---|
| Race, Class, Equipment, Prop | `imageAssetId` | `portrait` |
| Monster, NPC | `tokenAssetId` | `token` |
| Monster, NPC | `portraitAssetId` | `portrait` |

  The existing single `assetId` is read as `imageAssetId`, or as `tokenAssetId` for Monster and NPC.

## 2. Props at the table

```sql
CREATE TABLE IF NOT EXISTS scene_props (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  scene_id TEXT NOT NULL,
  source TEXT NOT NULL,              -- 'homebrew' | 'official' | 'approved'
  entry_id TEXT NOT NULL,            -- homebrew.id, approved_entries.id, or an official id
  entry_kind TEXT NOT NULL,          -- 'Prop' | 'Equipment'
  x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL, rotation REAL NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0, locked INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'closed',   -- closed | opened | spent
  contents TEXT NOT NULL DEFAULT '[]',    -- this copy's own contents (JSON); starts as the entry's starting stock
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS scene_props_scene ON scene_props(game_id, scene_id);

CREATE TABLE IF NOT EXISTS prop_loot (
  key TEXT PRIMARY KEY,
  prop_id TEXT NOT NULL REFERENCES scene_props(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  item TEXT NOT NULL,                     -- JSON: source, itemId or name, qty, active mods
  opened_by TEXT NOT NULL,                -- character id
  status TEXT NOT NULL,                   -- private | shown | taken
  taken_by TEXT,
  at INTEGER NOT NULL, decided_at INTEGER
);
CREATE INDEX IF NOT EXISTS prop_loot_prop ON prop_loot(prop_id);
```

- A claim must be one guarded update, so that exactly one of two simultaneous claims wins: `UPDATE prop_loot SET status='taken', taken_by=? WHERE key=? AND status='shown'`, then check that one row changed.
- The props of a scene go into board saves and scene saves, so they appear in the planner's saved board states and in campaign recovery. Recovery puts contents and state back as saved.
- Fallen characters: the `character_dead` trigger already stops changes to a fallen character's inventory, so a take or claim by a fallen character fails with 409.

## 3. Carrying over v0.3.3 entries

Migration 14 does not rewrite stored entries. The new builders open a v1 entry (no `data.v`) like this:

| Kind | v1 field | Becomes |
|---|---|---|
| Race | size, speed | kept under "Lore" as "Size: X. Speed: Y." (props for a token do not apply to races) |
| Race | traits[] | the ancestry traits (first three), or extra traits listed under Lore |
| Race | ancestry | lore |
| Class | archetype | role 1 when it matches an official role, otherwise the summary |
| Class | resources | the guide |
| Class | features[] (n, tier, text) | placed on the track by tier when it reads as a level number, otherwise listed under the guide for the maker to place. The class stays a **draft** until the track passes `H.checkClassTrack`. |
| Breakthrough | prerequisite, effect | one "GM confirms" requirement; effect as is |
| Monster, NPC | abilities[] (n, cost, dice, text) | ability rows. `cost` is parsed into numbers where it reads as "N AP", "N Mana" or "N RP". `dice` becomes a "My own dice" roll when `parseFormula` accepts it. Otherwise the text is kept and the row has No roll. |
| NPC | role, faction, location, locationNotes, locationStatus | identity and world location. Classes are empty, so the NPC opens as Roleplay only. |
| Equipment | category, slot, burden, rules | Kind (weapon, armor and shield become Weapon or Armor; the rest become Other); slot; burden; rules become the description |

The first save in the new builder writes `data.v = 2`. Entries staff already **approved** (`approved_entries`) keep their v1 data and show read-only. Staff can open them in the new builder from the staff area to bring them up to date.
