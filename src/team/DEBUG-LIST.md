# Debug listing (HELD)

> Note (v0.4.1): this list is from v0.2.7 and is no longer worked. Its line numbers in `table/main.js` and `server/routes/table.js` are from before those files were split (v0.3.7); the code now lives in `public/js/table/` and `server/routes/table/`. Current corrections are in `CORRECTIONS.md`.

Status: **held. Nothing in this list has been run, fixed or changed.** It starts when the owner approves the next build order (section F is the proposal). Version of record: v0.2.7. Prepared Sun 2026-11-22 23:20 PST; ten owner items (lobby, table, exposition planner) added 23:40 as section B2 and G-08. Each B2 item was checked against the code; D-08 was reproduced in a browser, the rest are traced to file and line and are not yet reproduced as tests.

Owner rules that bind every item: only the app is changed (prototypes are retired); the rulebook is never paraphrased; a new button, symbol or glyph is shown on a sheet and approved before it is installed (style A, the original gold rings, is approved for buttons; any worded button needs a `text-button:` line in `docs/ux/BUTTON-STYLES.md`); hidden things never reach players; hosting is not approved, so localhost only.

## A. How it runs once approved

1. Baseline first, before touching anything (section D). The numbers must match; if they do not, stop and report that before any fix.
2. Section B in order. For each item: reproduce, fix or verify, turn the matching test on (or write it), re-run the three suites, then log it in `BUGS.md` and `team/COMMS.md`.
3. After every build step in the approved order, run the per-step gate (section D).
4. The tester (Gremlin) runs only after all builders post `UPDATE COMPLETE`. The four bots are stopped by the usage limit until 9:10am PST; until they resume, the Lead runs this list.
5. One report per sweep: counts, evidence file for each item, and what is still blocked and on which decision.

## B. Defects, in the order they would be worked

Severity is proposed (the tester assigns the final one, per `BUGS.md`).

| ID | Sev | Item | Evidence | Pass line |
|---|---|---|---|---|
| D-01 | major | **BUG-025: scene, token, fog and map events of a scene that is not live are sent over SSE to players and spectators.** REST already filters them; the live stream does not. Breaks "hidden things never reach players", and the GM preview and split-party features sit on top of it. | `tests/qa/gamecontent.test.mjs:331`, flagged `todo` | The `todo` flag is removed and the test passes. Raw SSE bytes for a player and a spectator contain none of the canary strings (scene name, token name, fog, map id) while the scene is not live, and the right ones arrive when it goes live. |
| D-02 | major | **BUG-026: map, token and portrait uploads are public capability URLs.** Only handouts are protected (decision D23). Anyone holding the URL of an unrevealed scene's map can fetch it. | `tests/qa/gamecontent.test.mjs:320`, flagged `todo` | The `todo` flag is removed and the test passes. A guest, an outsider and another GM get 404 for the map of a scene that is not live; members get it only through a scene they may see. |
| D-03 | minor | **BUG-027: the focus-clearance check is flaky at 390x844 on #games** (about 1 run in 3, passes alone). The CSS fix is in (`scroll-padding` in `public/css/app.css`); the test samples at 30 ms during smooth scrolling. | `tests/e2e/flows/test_v02_regress.py::test_bug027_*`, `_covered_focus` | Add a settle delay (about 450 ms) to `_covered_focus`; 10 consecutive full runs pass. |
| D-04 | minor | **The bug table stops at BUG-024.** BUG-025, 026, 027, 028 (fixed by the Lead) and 031 (closed as a notice) exist only in `team/COMMS.md` and tests. BUG-029 and BUG-030 are not named anywhere in the repo. | `BUGS.md`, `team/COMMS.md`, `tests/` | Every BUG id found in the repo has a row in `BUGS.md` with its true status. For 029 and 030: find what they were in `team/logs/gremlin.md`, or retire the numbers and say so. |
| D-05 | minor | **Fixes still marked "Gremlin to verify":** BUG-003, 005, 010, 020, 022, 023, 024. And BUG-007, 008, 009, marked fixed (v0.2) while the last verification log still says "not testable yet". | `BUGS.md` verification log ends at v0.1 | Each one re-checked with evidence (the five audit sizes 1440, 1280, 1024, 820, 390 for the layout ones; `privacy.test.mjs` and `dice.test.mjs` running, not skipping, for 007 to 009) and flipped to `verified` or reopened with a repro. |
| D-06 | hold | **BUG-012: dev sign-in is on by default** and "Mara" is a full admin session. Fine on localhost; a gate before any hosted build. | `BUGS.md` | Not worked now. Becomes a blocker the moment hosting is approved: opt-in dev auth and no claimable seeded staff outside dev mode. |

### B2. Added by the owner, Sun 2026-11-22 23:40 (game table lobby, setup, table, exposition planner)

Type: `bug` is broken against what the owner asked for; `change` is a design change the owner has now ordered. D-11 to D-15 depend on D-01 and D-02 (the planner builds scenes that are not live yet).

| ID | Type | Item | Evidence | Pass line |
|---|---|---|---|---|
| D-07 | change | **"Game room" must read "game table" everywhere.** | 29 lines in 16 files: page and tab titles (`public/js/config.js`, `nav.js`, `view.js`, `pages/room.js`), hover names and links (`components.js`, `session.js`, `table/main.js`, `table/panels.js`), notices (`next.js`, `copy.js`, `pages/home.js`, `pages/setup.js`), server messages (`server/common.js`, `routes/table.js`, `migrations.js`) and the seeded site copy (`server/defaults.js`, stored in the database, so editing the seed does not change an existing site). Also 3 lines in `docs/API.md` and 1 API test. The level-up page is titled "Game lobby". | No user-facing "game room" anywhere: UI, titles, hover and spoken names, toasts, errors, notices, seeded and stored site copy, API messages, docs. A guard test fails on the phrase in strings under `public/js` and `server`, the way the button guard works. The URL path `#/room/<id>` is not user-facing and stays unless you say otherwise (renaming breaks saved links). |
| D-08 | bug (minor) | **Ticking "Accepting players" in Table setup wipes what the GM just typed.** | Reproduced in a browser: type description "Typed, not saved" and 7 seats, tick the box, and the fields snap back to the saved "Saved description" and 5. Saved values survive; the API is unaffected (checked). The box saves at once and the page redraws from the server copy, discarding unsaved typing in the listing form. A new game starts with "A new campaign." and 5 seats, so a GM who types and ticks sees those defaults return, which looks like a clear. `pages/setup.js`: `change: open`, `save()`, `ctx.update()`. The other instant-save controls on the page (visibility, spectators, campaign settings, banner presets) use the same path and are not yet tested. | After typing in the listing form, ticking or unticking any instant-save control changes nothing the GM typed, and Save still stores it. A browser test covers each instant-save control. |
| D-09 | bug | **The banner saved in Table setup does not show in the lobby.** | The lobby has no banner zone at all: `pages/room.js` never draws one. A banner appears only on games-list cards and the join view for non-members (`components.js`, `listing()`) and on the setup page. Owner direction 2026-11-16: the listing banner is the same image as the lobby banner. | GM, players and spectators see the saved banner at the top of the lobby, preset or upload, at every width with no horizontal scroll; a staff-removed banner shows the generic one; the image has a spoken description; a change in setup shows on the lobby's next load. A browser test sets a preset and then an upload and finds each in the lobby. |
| D-10 | change | **Table safety is an icon-only button at the game table and is not in the lobby at all.** | The lobby has a whole "Table safety" tile with the worded button "Pause or change this" (`pages/room.js:63`, dialog `:143`); the table header has the same words (`table/main.js:96`, dialog `:248`). My earlier rule kept these as words ("must read unmistakably"); this replaces it. | No safety button or tile in the lobby. At the table, one round gold-ring icon button with a hover name and a spoken name, for players and GM (not spectators, as now). The two `text-button:` lines (`pages/room.js#pause-dlg`, `table/main.js#pausedlg`) are removed and the guard test still passes. The new symbol is shown on a sheet and approved before it is installed, and it must not look like the session Pause symbol. The signal dialog and what the GM receives still work. |
| D-11 | bug | **The Exposition planner is not an offline table.** | The link is `table.html?game=<id>&prep=1` (`pages/setup.js`), but the table page reads only `game` and ignores `prep`, so it opens the normal live table. With the session off the table tells players they can look around and read the chat (`table/main.js:166`). Promised in the owner's 2026-11-16 direction and in the prototype text ("opens the game table for you alone ... Players cannot join until you start the session", `docs/prototype-site.html:845`). | Opening the planner starts a GM-only preparation mode. No player or spectator can enter it or receive any of its scenes, tokens, fog, zones or maps over REST or SSE (raw bytes checked as in `privacy.test.mjs`). The GM can build scenes, set fog, zones, scale and overlay, place props and monsters, and preview; none of it reaches players until a scene is made live. The table shows a clear "Preparing" state. |
| D-12 | bug | **The planner asks the GM to go back to the lobby and start the session.** | `table/main.js:166` shows the GM "No session running. Start the session when your players are ready." with a "Back to the game room" link. In the planner there is no session to start; preparing is the point. | In the planner there is no start-the-session prompt. The way out is a round back symbol to Table setup. Starting the session stays in the lobby. |
| D-13 | change | **The quick dice roll hotbar is useless and is not the original design.** | The table's bottom strip (`table/main.js`, `stripHtml` and `dice()`) gives players and GMs seven generic pills (1d4, 1d6, 1d8, 1d10, 1d12, 1d20, 2d10). The prototype's strip (`lyrianvtt/index.html`, around line 789) was the character's own: portrait, name, bars, the pinned abilities as buttons showing their roll on hover and lit when the GM pings them, New turn, and Open/Close sheet; the GM's was the scene planner. The app's strip has no portrait slot, no ping highlight and no Open sheet button. | The strip matches the prototype's. Pinned abilities still roll their own formula on the server; a GM ping lights the ability; Open/Close sheet is back. The generic dice pills are removed or moved according to your answer below. |
| D-14 | bug | **No compendium at the table or in the planner.** | Nothing under `public/js/table` refers to it. The prototype had a Compendium panel in the rail for everyone and a Compendium tab in GM Controls (`lyrianvtt/index.html` lines 695, 843, 854). Data today: the official data holds 84 monsters only (`server/data/monsters.json`: name, rank, type, summon, danger, no art); there is no official NPC or prop data; homebrew accepts Monster and NPC only, not props (`server/routes/staffcontent.js`). | In the planner, and for the GM in live play, a Compendium tab with its own submenu for each of: props, official monsters, official NPCs, homebrew monsters, homebrew NPCs, homebrew props. Each lists and searches; clicking places it on the scene at the size its description gives. Official art is a placeholder until you supply it. Official NPCs, official props and homebrew props are blocked on the data decisions in section E. |
| D-15 | change | **"Place token on scene" does not belong in the planner.** | The GM's rail has an "Add token" tool (`table/main.js:77`, `table/map.js:76`). Players have "Place my token" in their sheet window (`table/panels.js:26`, hidden for the GM). | In the planner no tool or button places a player's character token. Players keep "Place my token" in live play. The GM places things in the planner from the compendium (D-14). |

Questions that change the work (answer before the item starts):
1. **D-07:** does the "Game lobby" label on the level-up page also become "Game table"?
2. **D-10:** the rest of the lobby's safety tile (Session zero, the private note to the GM, and the GM's list of received signals) stays in the lobby, or moves?
3. **D-13:** drop the generic dice pills for good, or keep them as a small optional menu?
4. **D-15:** keep the GM's "Add token" rail tool in live play for quick drops, or retire it in favour of the compendium?

## C. Known gaps (need a decision before they count as defects)

| ID | Gap | What decides it |
|---|---|---|
| G-01 | **Level-ups do not save per campaign.** Grants from two tables add up on one character (`team/COMMS.md` v0.2.3). The owner's 2026-11-14 decision is a save per campaign, and sharing a progress save into a campaign needs that GM's agreement. | Build item (F4). |
| G-02 | Level-up sheet mode cannot unlock new classes; equipment, Clim and breakthrough purchases are not in level-ups. | Whether they belong in level-ups or stay in the creation builder. |
| G-03 | **Import keeps** name, race line, effective stats, derived stats, class levels, breakthroughs, skills, inventory, class EXP and the vault id. **It drops** the portrait, the demon house and mixed-house choices (the race line shows only "Demon"), equipment slots and per-class details. | What the sheet should show for each; the art slot waits on supplied art. |
| G-04 | Original-design features not rebuilt: Measure tool, Tokens, Scenes, Compendium, Journal and Audio panels, the richer GM Controls tabs, the 29 status symbols. | Build items (F3). Status symbols wait on the 26-keyword decision. |
| G-05 | Symbols drawn but with no `icon('...')` call naming them in `public/js` (scan, to confirm before acting): expand, unlock, link, pin, unpin, signin, signout, and the four original ones that belong to G-04 (measure, audio, compendium, tokens). | Use each one or retire it. |
| G-06 | The 17 sidebar and top-bar site icons are not signed off (`pending-site-icons:` in `docs/ux/BUTTON-STYLES.md`). | Owner picks keep or replace for each. |
| G-07 | A file over 1 MB, or a character over 900 KB, is refused (the message names why). The one official export seen has a 178 KB portrait. | Check a second official export before changing the limits. |
| G-08 | **Saved expositions (new, owner request 23:40).** A GM keeps a running list of the expositions they have prepared; loads any of them into any of their game tables; shares one with other GMs; and submits one to Angel Sword staff to be added to the Lore as a pre-made exposition for new GMs. Nothing like it exists: scenes belong to one game, and the only prep state is a notes text and two checklist flags (`/api/games/:id/prep`). | Needs a design first. Depends on D-11 to D-15 (a planner that builds them) and on D-01 and D-02 (sharing means other people can fetch the maps). Open: what an exposition holds (scenes with maps, tokens, fog, zones, scale and overlay, notes); whether it counts toward the storage allowance (limits are not set); who reviews staff submissions (Moderators accepting submissions is undecided; Trusted GM entries already have priority); the image rules for shared maps. You wrote "expedition" in this item and "exposition" elsewhere; I used "exposition", the planner's name. |

## D. Gate: baseline and per-step checks

Commands, from the app folder:

- API: `npm test`. Baseline **184/184**.
- QA: `LVTT_QA_VERSION=0.2 node --disable-warning=ExperimentalWarning --test --test-concurrency=1 --test-timeout=120000 --test-force-exit tests/qa/*.test.mjs`. Baseline **1118 tests, 1116 pass, 0 fail, 2 todo**. The todo count may only go down (D-01, D-02).
- Browser: `cd tests/e2e && python3 -m pytest -q --tb=short -p no:cacheprovider flows`. Baseline **63 passed, 2 skipped**.
- Contrast: `python3 docs/ux/tools/contrast.py` (186 pairs, 0 failures when last recorded at v0.1; re-run for the current number).

Also, after each step:

- No request leaves localhost and no console error on any page (the e2e gate).
- Every button has a hover name and a spoken name; no new worded button without a `text-button:` line; no emoji or typed arrows (`tests/qa/buttons.test.mjs`).
- By hand at 390 px: nothing wraps or overflows, icon-only rows (staff editor, moderation) are still clear, and the keyboard tab order reaches every control.
- Import: the Characters page and the API both accept `tests/fixtures/official-export-misen.aschar.json`; importing it twice updates one character; a 400 KB portrait still imports.
- Private data: a player and a spectator see no GM-only roll, whisper, token, scene or handout in the SSE bytes or in any REST body (`privacy.test.mjs`).
- Wording: the phrase "game room" appears in no string under `public/js` or `server` (guard test, D-07).
- Lobby and setup: the saved banner shows in the lobby; typing in the listing form survives every instant-save control; no safety button or tile in the lobby (D-08 to D-10).
- Planner: in preparation mode a player and a spectator get zero bytes of it, the GM sees no start-the-session prompt and no player-token tool, and the compendium tab places things (D-11 to D-15).

## E. Blocked on owner decisions

Work that touches these waits; the rest of the list does not.

- API link and sign-in method; Patreon credentials; hosting and tech stack approval (hosting is not approved).
- Saved IP versus the rulebook; the 26 status keywords; unstated IP costs.
- Official art; the official builder link; the real footer text.
- Whether Moderators may accept submissions; anonymous versus named safety signal.
- The six open questions in `docs/ux/DECISION.md` section 9.
- For D-14: where official NPCs and official props come from (the official data has 84 monsters and nothing else), and whether homebrew props exist. Update 2026-11-23: the 84 official monsters (stats, abilities, actions, lore) are now copied into the app and served by `GET /api/official/monster/:name`; there is still no official NPC or prop data.
- For G-08: storage allowance for saved expositions, and who reviews staff submissions.
- The four questions under B2 (D-07, D-10, D-13, D-15).

## F. Proposed build order (for approval; reorder or strike freely)

Revised 23:40 for the ten new items. What changed from the first draft: step 2 is new (the lobby fixes are small and visible, so they come right after the leaks), and the planner work moved into step 4 together with the panels it needs.

1. **D-01 and D-02.** Close the privacy leaks first. The planner (D-11) builds scenes that are not live, so it must not be built on top of those channels.
2. **Lobby and setup fixes: D-07, D-08, D-09, D-10.** Small and user-visible. D-10 needs the new safety symbol shown on a sheet and approved first; D-07 needs your answer to question 1.
3. **D-03 to D-05.** Bookkeeping and verification, so the bug table and the test baseline are true before the table work starts.
4. **The table and the exposition planner, together:** preparation mode (D-11, D-12, D-15), the Compendium tab (D-14, partly blocked on data), the strip back to the prototype's (D-13), then the other original panels one per step (Tokens, Scenes with the load zone and split party, Measure, Journal, Audio, GM Controls tabs). New symbols go on a sheet first. Per-step gate after each.
5. **G-08: saved expositions**, after step 4 and after the open questions in G-08 are answered.
6. **G-01: per-campaign level-up saves**, with the GM's agreement for sharing a progress save into a campaign.
7. **G-03: import fidelity** (demon house and mixed house on the sheet, equipment), once you say what the sheet should show.
8. **G-06: site icons**, once each is signed off.

Open question from earlier, still unanswered: schedule the four bots to resume after the 9:10am PST reset, working under the button rule.
