# Directions for the main coder: the compendium merger

**For:** Lead (integration), with Anvil and Prism · **Read before:** HB-18 to HB-22 · **App:** v0.3.10 · **Ships in:** 0.3.11

"Merger" means bringing everything the app calls *compendium* together into **one Compendium side**, kept entirely apart from **one Homebrew side**. Today the two leak into each other in five places. The rule comes from Kode, who restated it on 2026-11-27:

> "the homebrew content and compendium should always be separated for selection"

and, for the table on 2026-12-02:

> "table compendium for players and spectators should just not have a place option but should be able to look up an entry from the table"
> "The homebrew entries shown for the player and spectator are what the GM of the table has in their homebrew compendium for view but no controls"

Do the steps **in order**. Each step leaves the app working and the suite green.

---

## 0. The target, in one picture

```
COMPENDIUM SIDE (same for everyone, guests included)        HOMEBREW SIDE (depends on who is asking)
  official data pack copy  (server/data/official/...)          site:  your own entries + friends' current shares
+ approved_entries          (staff-approved copies)            table, GM:      same as site, with place controls
  never a row from the `homebrew` table                        table, player:  the table GM's own entries, read-only,
  never tagged "homebrew"                                                      private fields stripped (H.entryForTable)
                                                               always tagged "homebrew"; never in a compendium list
```

The **only** way content crosses from right to left is staff approval, which copies the entry into `approved_entries` (`promote()` already does this). After that, the Compendium side reads the **copy**, never the maker's live row.

`server/routes/catalog.js` (v0.3.6) already follows this rule for character additions and the GM shop. **Use it as the model.** Most of this merger means making `/api/compendium`, search, "used at my table" and the compendium page behave the way catalog.js already does.

---

## 1. Where the two sides leak today (v0.3.10)

| # | Where | What is wrong |
|---|---|---|
| L1 | `server/routes/staffcontent.js`, the block under "compendium: community and homebrew entries" (`app.compendiumSources.push((user) => { ... })`) | It pushes the **viewer's own homebrew**, friends' shares, "campaign" entries and staff-visible entries (Monsters and NPCs) into `GET /api/compendium` (`server/routes/content.js`). The compendium page then shows them in the official Monsters list with the text "your homebrew, only you see it here". **This is the main leak.** |
| L2 | The same block, first loop | "Community" entries are read from the **live `homebrew` row** of an accepted submission, while `promote()` also writes a copy to `approved_entries`. That gives two sources of truth: `/api/compendium` reads the row and `/api/compendium/approved` reads the copy. |
| L3 | `server/routes/search.js` (`for (const src of app.compendiumSources) ...`) | Site search lists the viewer's homebrew under "Compendium" results. |
| L4 | `visibleNames()` and `/api/compendium/used` in staffcontent.js | "Used at my table" accepts homebrew names and is keyed by **name**, so two entries with the same name (official and homebrew) collide. |
| L5 | `public/js/pages/compendium.js` `openSubmit` → `POST /api/submissions` | A second submit path. It creates `homebrew` rows with kinds the rest of the app does not know (`'New monster'`, `'Item or equipment'`) and free-text fields, beside the real homebrew submit (`POST /api/homebrew/:id/submit`). |

Not leaks, but in the same code: the page's **Approved** tab is a third list next to Monsters and Equipment; stat blocks open as a fold-down (`<details>`) inside the card rather than over the page; and official monsters show "Region: Unassigned" when the region can be suggested from their habitat text.

---

## 2. Steps

### Step 1 · Anvil · Stop the leak (L1, L3). Small and safe; do it first.
1. In `staffcontent.js`, delete the second half of the `compendiumSources` function: everything after `if (!user) return out;`. The source now returns only community entries.
2. In `search.js`, keep the loop, but it now only finds community entries (step 2 then switches those to `approved_entries`).
3. Add this test to `tests/api/catalog.test.js`. A signed-in user with a private homebrew Monster, a friend's shared NPC, and a "campaign" Monster at their table must see **none** of them in `GET /api/compendium`, in `GET /api/compendium?kind=npc`, or in `GET /api/search?q=<name>` under Compendium.
4. The browser needs no change yet: the page just stops showing those rows.

**Check:** `npm test` passes, with 364 tests plus your new one.

### Step 2 · Anvil · One source for approved content (L2)
1. Add a function `compendiumEntries({ category, q, type, sort })` in a new file `server/compendium.js`. It returns:
   - official entries for the category (monsters from `compendium_official`, equipment from the official items, classes, breakthroughs and races from the official copy);
   - **plus** `approved_entries` rows of that category's kind (`H.COMPENDIUM_CATEGORIES`, so Monster → monsters, Prop → props, and so on).

   Each entry carries `source: 'official' | 'staff_approved'`. Nothing comes from the `homebrew` table.
2. Point `GET /api/compendium` at it. Keep its query parameters and answer shape so `tests/api/content.test.js` passes unchanged. Add `category` (default `monsters`).
3. Delete `app.compendiumSources` and the community source. Search reads `compendiumEntries` too.
4. **Backfill** (in migration 14): any `submissions.status = 'accepted'` whose homebrew row has no `approved_entries` row gets one, through the same `promote()` logic. This covers submissions approved before v0.3.3 wrote copies.
5. `GET /api/compendium/approved` stays for compatibility, and the page stops using it (step 4).

**Check:** an approved Monster appears once in `/api/compendium` (as `staff_approved`, with no "homebrew" tag). Editing or deleting the maker's homebrew row does not change it. Approved Equipment, Race, Class, Breakthrough, NPC and Prop entries appear under their categories.

### Step 3 · Anvil · Used-at-my-table and regions (L4)
1. Key `compendium_used` by entry id (`off:<name>` or `ap:<approved id>`) instead of by name. Migration 14 rewrites the existing rows: every current `entry_id` that matches an official name becomes `off:<name>`; rows that match nothing are dropped.
2. `visibleNames` becomes "ids that `compendiumEntries` can return". Homebrew can never be marked "used".
3. Regions: add a `region_suggested` column to `compendium_official`. Fill it on seed and on each official roll-out with `H.regionFromHabitat(habitat)`; 49 of 84 match today.
   - The staff region route stays and sets the confirmed `region`.
   - The staff area lists the suggestions with a single "Confirm all suggestions" action, plus per-row edit.
   - Until staff confirm, the page shows the suggestion as "Region: Easter (suggested)".

### Step 4 · Prism · The compendium page (design board "11 · Compendium page")
1. Replace the Monsters / Equipment / Approved tabs with:
   - a **side switch**: "Compendium · official and staff-approved" and, when signed in, "Homebrew · yours and shared by friends";
   - a **category list on the left**, in the order of `H.COMPENDIUM_CATEGORIES`, each with its count.
2. The Compendium side reads `GET /api/compendium?category=`. The Homebrew side reads `GET /api/catalog?source=homebrew&kind=` (already correct). **Never** build one array from both responses. Write separate render paths, so that merging the two would mean writing deliberately wrong code.
3. Each category has its own filters:

   | Category | Filters |
   |---|---|
   | Monsters | rank, region with counts, sort |
   | Classes | tier |
   | Breakthroughs | cost band |
   | Equipment | the 9 official types |
   | Props | the 13 prop categories |

   NPCs and Props show the empty state until staff approve some.
4. Tiles open a **card over the page**: translucent, blurred, gold glow. Clicking outside it, Escape or the close button closes it. No `<details>`, no new window.
   - Focus moves into the card when it opens and back to the tile when it closes.
   - The rest of the page is `inert` while it is open.
   - Monster cards use `monsterBlock()` content inside the new frame.
5. The "Submit an entry" button (L5) now opens a small chooser:
   - the seven homebrew kinds → **the matching builder** (`#/homebrew?kind=...`);
   - Map, Lore piece, Mirane or Lyrian art → the existing `POST /api/submissions`.
6. Keep `data-testid="compendium-search"`. Replace `monster-details` with `compendium-tile` and `compendium-card`, and update `tests/e2e/flows/test_v15_official_data.py` and `test_v01_pages.py` in the same change (Gremlin owns them; post in COMMS).

### Step 5 · Anvil · One submit path (L5)
1. `SUB_KINDS` becomes `['Map', 'Lore piece', 'Mirane or Lyrian art']`: content suggestions that are not compendium entries. Remove `'New monster'`, `'Item or equipment'` and `'NPC'`. A homebrew kind sent here gets a 400 telling the client to use the homebrew builder.
2. Migration 14 converts the old rows: `homebrew.kind = 'New monster'` → `'Monster'`, `'Item or equipment'` → `'Equipment'`. Their free text moves to `description`, and their submissions stay as they are. They then open in the builders as v1 entries (MIGRATION.md section 3).
3. The staff queue lists both kinds of submission. They are told apart by kind.

### Step 6 · Anvil + Prism · The table compendium (limited table update; design board "12 · Table compendium (GM)")
1. A **Compendium** panel at the table, for every role. Tabs:
   - **Monsters, NPCs, Props:** read from `compendiumEntries`.
   - **Shop** (GM) or **Equipment** (players): the official items plus approved equipment.
2. Side switch:

   | Viewer | Second tab is called | What it lists | Controls |
   |---|---|---|---|
   | GM | Homebrew | `getAvailableContent(gm).homebrew` (own entries and friends' shares) | Place a token (Monsters, NPCs), place on the Props layer (Props), send or scatter (Shop) |
   | Player, spectator | GM's homebrew | **everything the table GM can see**: `getAvailableContent(gm).homebrew`, the GM's own entries **and** friends' current shares to the GM, of the four table kinds | none |

3. New route `GET /api/games/:id/table/homebrew` (members). Rules:
   - It returns `getAvailableContent(game.gm_id).homebrew`: the GM's own entries and everything friends currently share with the GM (Kode, 2026-12-02). Each entry is passed through `H.entryForTable(entry, { role })`, so secrets, GM notes and share lists are **never sent** to players or spectators.
   - It is worked out fresh on every request from the **GM's** friendships and shares. When a friend stops sharing with the GM, the entry disappears for the whole table at once. A friend-shared row says who shared it ("shared with the GM by Tamsin").
   - It answers `[]` when the table's settings have homebrew turned off.
4. Clicking a row opens the same translucent card over the map, with the map live behind it. Only the GM's card has the place button (`canPlace`).
5. The place routes (token, prop, scatter) already check `P.gm` server-side. A test confirms a player gets 403 from each, even though the browser never shows them the button.
6. **Out of scope for this integration** (HB-17, next phase): door states, slowing terrain in the measure tool, gathering, turrets in initiative, and prop links. The decisions for them are recorded and the tickets are ready, but do not start them in this round.

---

## 3. Tests that must change, and why

| Test | Change |
|---|---|
| `tests/api/content.test.js` "84 official monsters" | Still 84 official, plus any approved. Add `category`. |
| `tests/api/homebrew-kinds.test.js` approved checks | Keep them, and also assert the approved copy appears under `/api/compendium?category=<kind>`. |
| `tests/api/catalog.test.js` | Add the step 1 no-leak test. Add a test that a player's `GET /api/games/:id/table/homebrew` returns the GM's own entries **and** a friend's share to the GM, without `secret` or `gmNote`, and that the shared entry is gone right after the friend stops sharing. |
| `tests/api/discovery.test.js` | Search never lists homebrew under Compendium. |
| `tests/e2e/flows/test_v15_official_data.py`, `test_v01_pages.py` | New test ids (step 4.6); the card opens over the page and closes with Escape. |
| `tests/qa/privacy.test.mjs` (Gremlin) | Read a player's raw bytes from `/table/homebrew` and from the SSE stream: there must be no `secret` or `gmNote` in either. |

## 4. Pitfalls

- **Caching:** `/api/compendium` is `revalidate: true`. Before step 1 its answer depended on the user (homebrew). After it, the answer is the same for everyone. Make sure the ETag is not computed with user-specific data, or guests and users will invalidate each other's caches for no reason (`tests/api/revalidate.test.js`).
- **Approved entries are copies.** Never "fix" a missing approved entry by reading the maker's row. Backfill a copy instead (step 2.4).
- **Names are not ids.** Two entries may share a name across the two sides. Anything that keys by name (used-at-my-table, search links `#/compendium?q=`) must not join the sides by name.
- **The table side is a different list from the site side.** On the site, a player's Homebrew is their own and their friends'. At someone else's table, the second tab is everything the **GM** can see (the GM's own entries and the GM's friends' shares), never the player's own. Compute it from the GM's id, not the viewer's.
- **Hidden props and secrets** are filtered on the server, where the event is fanned out (`server/routes/table/shared.js`), never in the browser.
- The rulebook is never paraphrased. Card text for official entries is the official wording from the copy, shown in full.
