# Test plan: homebrew builders

## Already here (HB-01)
`tests/api/homebrew-v2-rules.test.js`: 14 tests, all passing against v0.3.10, and the full app suite still passes with them added (364 of 364). They also cover per-prop reach, gathering (tool, class or check, uses), a friend-shared parent race, region suggestions from habitat, and table copies without private fields.
- Basic attacks equal `server/basics.js` for every Focus and Power from 0 to 9.
- All 188 official classes follow the 8-level track.
- Every formula the module builds is accepted by `server/dice.js` at the lowest and highest stats.
- compileAbility and resolveSheetAbility.
- checkAbility: a custom range only warns; a custom keyword needs its meaning; unreadable dice block the save.
- Vocabulary spelling and range parsing.
- Stat bonus lines and locked ancestry bonuses.
- Class track rules.
- NPC levels: 8 per class, 20 total, automatic class abilities, Heart and Soul picks owed.
- Prop copies with their own contents, and the private-loot rules for take, show and claim.

## API tests to add (Anvil)

| File | Covers | Ticket |
|---|---|---|
| `tests/api/homebrew-kinds.test.js` (update) | v2 round trip for all 7 kinds; a field from another kind refused; Race, Class and Equipment refuse a token | HB-03 |
| `tests/api/homebrew-abilities.test.js` | a homebrew ability on a sheet rolls the right numbers; follows a Power change without re-saving; Two-Handed; choose-to-pay | HB-04 |
| `tests/api/homebrew-race.test.js` | locked ancestry bonuses; official, own and foreign parents; joint share and joint submit | HB-05 |
| `tests/api/leveling.test.js` (extend) | homebrew class level-up; Heart offers only the ticked stats; the official step has no homebrew | HB-06 |
| `tests/api/homebrew-npc.test.js` | 11 class abilities for the sample; lowering a level removes them; 21 levels refused; the secret is stripped for friends | HB-07 |
| `tests/api/props.test.js` | copies are independent; GM-only edit and reset; hidden props not sent; a locked prop will not open; open, take, show, claim; two claims at once leave one winner; works in preparation mode and live | HB-08 |
| `tests/api/persistence.test.js` (extend) | migration 14 on a v0.3.10 database; v1 entries still list and open | HB-02 |

## QA (Gremlin)
- `tests/qa/privacy.test.mjs`: as a second player and as a spectator, read the raw SSE bytes and REST bodies for hidden props, for another player's private loot, and for an NPC's secret. All three must be absent.
- `tests/qa/authz.matrix.test.mjs`: add the 7 prop routes to the matrix (guest, outsider, spectator, player, GM, staff).
- `tests/qa/fuzz.test.mjs`: fuzz `roll` objects and custom keyword and range strings through `POST /api/homebrew`. Expect 400 or 200, never 500.
- Browser flows (new file `tests/e2e/flows/test_v25_homebrew_builders.py`):
  1. Make one entry of each kind with the keyboard only.
  2. An ancestry under a homebrew race, with its bonuses locked.
  3. A class whose Heart is limited to two stats, levelled in level-up.
  4. An NPC with 3 classes; change a level and watch the automatic abilities.
  5. The prop loot flow from HB-16 with three browsers.
- Audit at the five sizes (1440, 1280, 1024, 820, 390): no horizontal scroll, touch targets of at least 36px, one h1 per route.

## Compendium merger (HB-18 to HB-22)
These are listed in `docs/LEAD-COMPENDIUM-MERGER.md` section 3:
- the no-leak test (catalog);
- the approved copy appears once and per category (content, homebrew-kinds);
- search never lists homebrew under Compendium (discovery);
- a player's table homebrew has no private fields (catalog, privacy);
- the place routes answer 403 to players;
- e2e: card over the page with Escape; test ids renamed; every category on both sides at 390 and 1440.
