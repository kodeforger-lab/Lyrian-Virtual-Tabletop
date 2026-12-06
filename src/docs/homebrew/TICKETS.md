# Build tickets: homebrew builders and compendium (HB-00 to HB-22)

Owners follow team/README.md: Anvil owns server/** and tests/api/**, Prism owns public/**, Wayfinder owns UX, tokens and the copy deck, Gremlin owns QA. The Lead merges and keeps CHANGELOG.md. "Done when" lines are the acceptance checks; Gremlin verifies them.

**Scope of this integration (0.3.11):** HB-00 to HB-16 and HB-18 to HB-22. **HB-17 is the next phase**: its decisions are recorded, but do not start it now.

Order: HB-00 and HB-01 first. Then the compendium merger, HB-18 to HB-21, in its own order (see docs/LEAD-COMPENDIUM-MERGER.md); step 1 is safe to do at once. Anvil then works HB-02 to HB-08 while Prism builds HB-09 to HB-11 against the API contract. Then HB-12 to HB-16.

---

### HB-00 · Wayfinder · Symbols for new buttons (blocks every Prism ticket that adds a button)
Kode's rule: before any new button is installed, present a choice of **5 visual styles** for approval, and use icons rather than words unless text is needed.
New symbols are needed for: image upload (drop zone), token upload, lock (a locked field), Take, Show party, Claim, Props layer tool, rotate prop, Fill from loot generator, Back to starting stock, and level buttons Lv1 to Lv8 (or confirm these stay as text).
Reuse the existing ones for: plus, minus, edit, save, send, trash, duplicate, link.
**Done when:** Kode has picked a style for each new symbol and they are in `public/js/symbols.js` (owned by Prism, on Wayfinder's request).

### HB-01 · Anvil · Land the shared rules and reference data
- Add `public/js/rules/homebrew-v2.js` and `tests/api/homebrew-v2-rules.test.js` from this package, and `server/data/homebrew/{ranges,damage-types,class-track,prop-types}.json`.
- New route `GET /api/reference/homebrew` (guest): `{ keywords, ranges, damageTypes, weaponGroups, classTrack, propTypes, tokenSizes, skills, roles }`. Keywords come from the official copy (`clean/keywords.json`) and weapon groups and skills from builder-data. Use `revalidate: true`, like the other reference routes.

**Done when:** the 11 tests pass in `npm test`; the route returns 92 keywords, 26 ranges, 12 damage types, 16 weapon groups and 88 prop types in 13 categories; it is documented in docs/API.md.

### HB-02 · Anvil · Migration 14
See MIGRATION.md.

**Done when:** a v0.3.10 database upgrades without loss, and every v0.3.3 entry opens in the new builders with its old text kept (MIGRATION.md section 3); the migration test is in `tests/api/persistence.test.js`.

### HB-03 · Anvil · Homebrew entry shapes v2 (all seven kinds)
- In `public/js/rules/homebrew.js`, `HB_KINDS` gains **Prop**, and `HB_FIELDS` is replaced by the v2 field sets in SPEC sections 2 to 8. Keep `hbKind`, the tags and `reviewStatus` as they are.
- In `server/routes/staffcontent.js`, write a strict schema per kind using `lib/validate.js`; the server runs `H.checkAbility` (with `parseDice = parseFormula`), `H.checkClassTrack` and `H.checkClassLevels`.
- Image fields: Race, Class, Equipment and Prop take `imageAssetId`. Monster and NPC take `tokenAssetId`, `portraitAssetId` and `tokenSize`. Refuse a token on Race, Class and Equipment (`H.TOKEN_KINDS`).
- Keep the v0.3.3 rules: friend sharing, blocks, the limit of 100 entries, rate limits, the approved-entry lock, and the Homebrew tag.

**Done when:** each kind round-trips through `POST/PATCH/GET /api/homebrew`; a field from another kind is refused with 400 naming the field; `tests/api/homebrew-kinds.test.js` is updated to the v2 sample shapes and passes.

### HB-04 · Anvil · Abilities the table can roll
- `server/characters.js abilitySchema` gains these optional fields: `range` (string up to 80), `keywords` (array of up to 12 strings up to 40), `damageType` (up to 30), `effect` (up to 2000), `requirement` (up to 300) and `roll` (the structured roll; validate it with `H.checkAbility`).
- In `server/basics.js withBasics()`, map the kept abilities through `H.resolveSheetAbility(rec, sheet.main)`.
- Optionally make `basicMoves` read `H.basicAttacks` for the four attacks. The test already proves they are equal.
- `/table/abilities/use` needs no change: it reads `dice`, `dmg`, `dmg2`, `times`, `say`, `costs` and `choice`.

**Done when:**
- A homebrew ability added to a sheet rolls at the table with the right numbers.
- Raising Power changes its damage without re-saving.
- A Heavy-based ability honours the Two-Handed box.
- A choose-one-to-pay ability needs exactly one pick (the existing check).

### HB-05 · Anvil · Race rules on the server
- An ancestry's bonuses always come from `H.ancestryBonuses(parent, ownerHomebrewRaces)`. A client that sends other bonuses for an ancestry gets a 400.
- The parent must be official, a homebrew main race the author owns, or one a friend currently shares with the author (D2b). Store a copy of the parent's stat pair on the ancestry when it is saved; if the share ends, the ancestry keeps its bonuses and shows "main race no longer shared".
- Sharing an ancestry also shares the author's own homebrew parent with the same people. Submitting the ancestry to staff submits an own parent with it, as one review. For a friend's parent, the friend gets a notice asking them to submit theirs, and staff see the link.

**Done when:** API tests cover an official parent, an own parent, a friend's shared parent (allowed), a parent from a non-friend (refused), the locked bonuses, bonuses kept after an unshare, and the joint submission.

### HB-06 · Anvil + Prism · Homebrew classes in level-up
- A homebrew class (from the Homebrew list on the Additions card) can be levelled in the level-up builder, using its own 8-level track.
- The same rules apply as for official classes: 8 per class, 20 total, unlock cost by tier, 100 EXP a level, GM-granted EXP only, and GM approval per the table setting.
- Heart and Soul offer **only the stats the class ticked**.
- Files: `server/leveling.js`, `public/js/rules/levelup.js`, `public/js/builder/levelviews.js`.
- This changes v0.3.6, where homebrew classes were additions only (DECISIONS 5).

**Done when:**
- Levelling a homebrew class from 4 to 5 asks for a Heart pick from its ticked stats.
- Its Lv2, Lv4 and Lv6 abilities appear on the sheet with working macros.
- The official class step still lists no homebrew classes.

### HB-07 · Anvil · NPCs built like characters
- The NPC entry stores race and ancestry (with separate sources), `classes: [{ source, classId, level, heart, soul }]`, main and sub stats, special abilities and roleplay fields. The secret is never sent to anyone but the owner (`hbOut` strips it for non-owners).
- Validate with `H.checkClassLevels` and `H.statPicksOwed`.
- Class abilities come from `H.npcClassAbilities`: official tracks from `derived/class_progression.json`, homebrew tracks from the class entry. Store references, not copies, so a class update reaches the NPC.
- Derived stats use the builder-data formulas (`RULES.derived`).
- When the GM places an NPC at the table, it gets a token with a sheet whose abilities include the class abilities and the special abilities, all with macros.

**Done when:**
- A Fighter 8 / Merchant 6 / homebrew 3 NPC lists 11 class abilities.
- Lowering Fighter to 2 leaves 6.
- 21 levels is refused.
- The secret is absent from a friend's view and from the staff submission view until it is submitted.

### HB-08 · Anvil · Props layer and container loot
New tables (see MIGRATION.md) and these routes:

| Route | Who | What |
|---|---|---|
| `GET /api/games/:id/scenes/:sid/props` | members | players never receive hidden props (filter where the event is fanned out, as for tokens) |
| `POST /api/games/:id/scenes/:sid/props` | GM | place a copy of a prop entry or a scatterable equipment entry; allowed in planner preparation mode and in live play |
| `PATCH .../props/:pid` | GM | move, rotate, resize, hidden, locked, contents (the GM edit card) |
| `POST .../props/:pid/reset` | GM | back to the starting stock |
| `DELETE .../props/:pid` | GM | remove the copy |
| `POST .../props/:pid/open` | player | within the prop's reach (`H.withinReach`, D5); `H.openContainer`; the loot goes privately to the opener and to the GM only |
| `POST .../props/:pid/loot/:key` | player | `{ choice: 'take' \| 'show' \| 'claim' }` via `H.decideLoot`; a shown item goes to the party chat of the prop's scene (split-party rule); take and claim add the item to the inventory with its set mods |

The GM can place only homebrew they can see (`canViewHomebrew`). SSE events: `prop` (scene list changes) and `loot` (private to the opener and the GM until shown).

**Done when:**
- Two copies of one crate have independent contents.
- A player's raw SSE bytes never contain a hidden prop or another player's private loot (extend `tests/qa/privacy.test.mjs`).
- Two players claiming the same shown item at once: exactly one wins.

### HB-09 · Prism · Builder shell and workspace page
- Replace `public/js/homebrewstudio.js` with a `public/js/homebrew/` folder: `shell.js` (tabs, rail, preview, bottom bar), one file per kind, `ability.js`, `vocab.js`.
- `pages/homebrew.js` becomes the workspace (seven cards).
- The Home page keeps a compact "recent homebrew" list that links into the builders.
- Follow the boards' layout. The tokens come from `tokens.css` (dark surfaces, gold accent, system fonts).

**Done when:** every kind opens, saves, reopens, shares and submits; the e2e test `test_v18_homebrew_friends.py` is updated and passes; there is one h1 and one main landmark per route.

### HB-10 · Prism · Pick-or-type field
- One component, `vocab.js`. It is an `<input list>` with a `<datalist>` from `/api/reference/homebrew`.
- Multi-value fields (keywords) become chips. Official values show as normal chips; custom ones are gold and dashed with a "custom" label, plus a one-line meaning field (O-1).
- Used for keywords, ranges, damage types, weapon groups, prop categories and prop types.

**Done when:** keyboard-only use works (Tab, type, arrow keys, Enter adds a chip); official values are stored in the official spelling (`H.classify`).

### HB-11 · Prism · Ability editor
- A dialog component with name, costs and the choose-to-pay box; range; keywords; the roll (No roll / Basic attack / My own dice); requirement and effect.
- Beside the form: "On the sheet" (the button as the sheet will show it, and what pressing it does, using the character's or a sample character's stats via `H.resolveRoll`) and the macro check (`H.checkAbility`).
- Used by Race, Class levels 2, 4, 6 and 8, Breakthrough, Monster actions, NPC special abilities, and Prop hazards.

**Done when:** each of the three roll types saves and then rolls at the table; an unreadable formula blocks the save with the field marked; a custom range only warns.

### HB-12 · Prism · Race and Breakthrough builders
SPEC sections 2 and 4. The ancestry parent uses two pickers (Compendium and Homebrew); the attribute fields lock with a lock icon; the image upload sits at the top with "No token is made from it".
**Done when:** switching the parent updates the locked bonuses and the preview; a Human parent shows "your choice".

### HB-13 · Prism · Class builder with the level track
SPEC section 3: eight level buttons (Lv5 and Lv7 outlined in gold), a per-level editor, `H.statBonusLine` wording, the level-up preview, and the tier unlock cost.
**Done when:** a class with an empty Heart or Soul cannot be saved (`H.checkClassTrack`), and the preview offers only the ticked stats.

### HB-14 · Prism · Monster and NPC builders
SPEC section 5. Token art and size sit at the top. The NPC class list has the From switch, levels, Heart and Soul cells and the 20-level bar; the automatic class-ability list is read-only; special abilities use the ability editor; the secret is marked GM only.
**Done when:** changing a level updates the bar, the Heart and Soul cells and the automatic abilities without a reload.

### HB-15 · Prism · Equipment and Prop builders
SPEC sections 7 and 8.1, plus the prop type picker (category and type, which fill in the defaults) and the "See all prop types" view.
**Done when:** choosing "Iron door" sets Scenery and blocks movement and sight; a Container's starting stock picks from separate Compendium and Homebrew item lists.

### HB-16 · Prism · Props at the table
- `public/js/table/`: a Props layer drawn below the tokens, added to `SNAP_LAYERS` for the GM.
- Compendium tab → Props, with Homebrew props and official props kept as separate lists. This follows debug item D-14.
- Placement, rotate and resize; the GM edit card (SPEC 8.2), with a mark on edited copies.
- The player's click opens the description card or the container. The private loot card has Take and Show party; the party chat card has Claim.

**Done when:** the full flow works in two browsers (a GM and two players): place a crate in the planner, edit its contents, go live, a player opens it, takes one item and shows one, and the other player claims it. The GM sees all of it, and the other player saw nothing before it was shown.

### HB-17 · Anvil + Prism · Prop type behaviours and links (D5 to D22) · NEXT PHASE, not in 0.3.11
SPEC sections 8.4 and 8.5. Build each choice as answered on the decision sheet, or as recommended until then.

**Anvil:**
- Copy state in `scene_props`: `open`, `uses_left`, `hp`, `broken`, `reach` (`5ft`, `10ft` or `anywhere`), `links` (JSON array of linked copy ids).
- Routes:

| Route | Who | What |
|---|---|---|
| `POST .../props/:pid/use` | player | doors, levers, consoles and hazards. Checks reach from the prop's setting (D5, `H.withinReach`; no GM approval, D6), lock and key or Roguecraft (D8), then applies the effect to this copy and to its linked copies. |
| `POST .../props/:pid/gather` | player | class, check or either, plus the required tool in the inventory (D17); uses (D19); the materials go straight into the gatherer's inventory (D18, `H.gatherFrom`) |
| `PATCH .../props/:pid/links` | GM | set links (D10) |

- Turrets: an initiative entry with `kind: 'prop'` (D20), HP and Guard damage, broken becomes scenery (D21).
- Scene payload: send terrain cost and exceptions so the measure tool can count them (D14 to D16).
- Hidden and secret rules as for tokens (D13).

**Prism:**
- Type settings in the Prop builder.
- At the table: door state drawn open or closed; the measure line changes colour over slowing terrain and shows the extra cost (D16); gather and use buttons on the description card; turret rows in the initiative tracker; GM link mode (click one copy, then the other).

**Done when:**
- A lever linked to a portcullis opens it for everyone, and chat names who pulled it.
- Dragging a token through mud turns the measure line a different colour inside the mud and shows the higher cost.
- With a Pickaxe required, a Miner without one is refused and a Miner with one gathers straight into their inventory; a non-Miner needs Survival 13; the vein is spent after one use.
- A turret appears in initiative, rolls its action from the GM's button, and turns into wreckage at 0 HP.
- `tests/api/props.test.js` covers each of these.

---
## Compendium merger and the limited table update (directions: docs/LEAD-COMPENDIUM-MERGER.md)

### HB-18 · Anvil · Stop homebrew leaking into the compendium and search (merger step 1)
Remove the homebrew half of `app.compendiumSources` in `staffcontent.js`; search stops listing homebrew under Compendium.
**Done when:** the no-leak test passes (own, friend-shared, campaign and staff-visible homebrew all absent from `/api/compendium` and from search), and the full suite is green.

### HB-19 · Anvil · One source for the compendium (merger steps 2 and 3)
- `server/compendium.js compendiumEntries()`: official data plus `approved_entries`, for all 7 categories. `/api/compendium` and search use it. Delete `compendiumSources`.
- Migration 14 backfills `approved_entries`.
- `compendium_used` is keyed by entry id.
- `region_suggested` is filled from `H.regionFromHabitat`, with a staff "Confirm all suggestions" action.

**Done when:**
- An approved entry appears once, under its category.
- Changing the maker's row does not change it.
- "Used at my table" refuses a homebrew id.
- 49 suggested regions show as "(suggested)" until staff confirm them.

### HB-20 · Prism · Compendium page (merger step 4, SPEC section 10, board 11)
- Side switch, category list, per-category filters, tiles with the small star chart.
- The card over the page: inert background, focus trap, Escape closes.
- The submit chooser.
- New test ids, agreed with Gremlin.

**Done when:**
- Every category shows on both sides.
- No list anywhere holds entries from both sides.
- The card opens and closes by mouse and by keyboard.
- The page has no horizontal scroll at 390 wide.

### HB-21 · Anvil · One submit path (merger step 5)
`SUB_KINDS` is cut to Map, Lore piece, and Mirane or Lyrian art; migration 14 converts the legacy 'New monster' and 'Item or equipment' rows.
**Done when:** a homebrew kind sent to `/api/submissions` gets a 400 that names the builder; the old rows open in the builders as v1 entries.

### HB-22 · Anvil + Prism · Table compendium panel for every role (merger step 6, SPEC section 11, board 12)
- `GET /api/games/:id/table/homebrew`: everything the GM can see (`getAvailableContent(gm).homebrew`, the GM's own entries and friends' current shares to the GM), passed through `H.entryForTable`; `[]` when the table has homebrew turned off.
- The panel with Compendium and Homebrew sides for the GM, and Compendium and "GM's homebrew" sides for players and spectators.
- Cards over the map. Place controls for the GM only.

**Done when:**
- A player can open any entry on both sides but has no place control, and the place routes answer 403 to a player.
- A player's raw response holds no `secret` or `gmNote`.
- A friend's share to the GM reaches the players, read-only, and disappears for them as soon as the friend stops sharing.
