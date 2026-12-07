# LyrianVTT

A virtual tabletop for *Angel's Sword: The Lyrian Chronicles*, built to replace Roll20 for its players and GMs.
Plain Node 22, **no npm dependencies**, SQLite through `node:sqlite`. Runs on one machine with one command.

> Status: **v0.2 (in progress)**. Runs and passes its own tests, but it has not had a full QA pass of the newest front end (table, staff editor).
> Hosting is not approved: it binds to localhost only. The rulebook is only ever linked, never paraphrased. Official wording is copied in for local use (see `docs/OFFICIAL-DATA.md`); official art is shown once `node scripts/fetch-official-art.mjs` has been run on a computer with network access, and is placeholder until then. A new rules version is brought in from the staff area (Connections: check, then a second confirmation to roll in); that is the only thing the app ever asks Angel's Sword for, and only when an Admin presses the buttons.

## Run it

```
node --version          # 22.5 or newer
npm start               # same as: node --disable-warning=ExperimentalWarning server/index.js
# open http://localhost:8787
```

Environment (all optional): `PORT` (default 8787), `DATA_DIR` (database folder, default ./data), `LYRIANVTT_DB` (exact database file),
`LYRIANVTT_GOOGLE_CLIENT_ID` and `_SECRET`, `LYRIANVTT_DISCORD_CLIENT_ID` and `_SECRET` (real sign-in keys; see `docs/SIGN-IN.md`), `LYRIANVTT_HOST` (non-loopback binds are refused). `LVTT_OFFICIAL_FEED` points the roll-in at a stand-in feed for tests (loopback addresses only). `LYRIANVTT_ALLOWED_HOSTS` adds host names the server will answer to (it answers only to localhost, 127.0.0.1 and [::1] otherwise). Security notes: `docs/SECURITY.md`.

Sign-in is real (0.5.20): create an account with a name and a password on the sign-in page. Google and Discord sign-in turn on when
their keys are set. A fresh install has no accounts and no sample games. To make your own account the Admin, enter the one-time setup
code that the server window prints at start on your Account page. All of it is in `docs/SIGN-IN.md`.

The test suites use a separate test start with a developer sign-in and sample accounts (`npm run start:test`, `docs/SIGN-IN.md`).
`LYRIANVTT_TEST_MODE=1` with that test start turns on Dev Tools test mode (`docs/TEST-MODE.md`).

## Test it

```
npm run check                              # 4 seconds: files parse, imports resolve, every route is in docs/API.md, docs name only things that exist
npm test                                   # API tests (node:test; includes the check above)
npm run test:all                           # all three suites, one line each; add -- --no-browser to skip the browser tests
npm run backup                             # safe copy of the database, even while the app runs (docs/OPERATIONS.md)
npm run doctor                             # is my install healthy? plain-words report, changes nothing
npm run dev                                # start the server and restart it when a server file changes
npm run restore -- FILE --yes              # put a backup back (stop the app first)
node --test --test-concurrency=1 tests/qa/*.test.mjs    # security, authz matrix, fuzz, privacy, publish integrity
python3 tests/e2e/run_all.py --version 0.2 # everything incl. browser audit (needs python playwright + Chrome)
```

## Layout

| Path | What |
|---|---|
| `server/` | HTTP server, router, SQLite schema + migrations, seed data, feature modules (`routes/`), live updates (SSE hub) |
| `public/` | Static front end (ES modules, no build step): the site (`index.html`, hash routes) and the table (`table.html`, `table-window.html` for pop-outs) |
| `docs/DECISIONS-FOR-ANGELS-SWORD.md` | Read Me for the Angel's Sword staff: every logistics choice that is theirs to make (permission, hosting, sign-in, Patreon, the official data link, storage, backups, privacy, staff, security) |
| `docs/API.md` | The API contract |
| `docs/OPERATIONS.md` | Backups, restore, what the app checks when it starts, how it stops |
| `docs/ux/` | UX audit, three flow concepts + decision, copy deck, accessibility checklist, acceptance checks, contrast report |
| `prototype/` | Retired prototype builders. History only |
| `docs/prototype-*.html` | The two hand-written design labs the app was first built from. History only; the original symbols were taken from them into the app |
| `tests/` | `api/` (backend), `qa/` (security, privacy, fuzz), `e2e/` (browser audit and flows) |
| `team/` | How the build team worked: roles, message board (`COMMS.md`), per-bot decision logs (`logs/`), design decisions |
| `BUGS.md`, `CHANGELOG.md` | Bug list with verification status, version history |
| `docs/VERSIONING.md` | How saved builds and large milestones are numbered (`npm run version:save`) |

## Prototypes are retired
Buttons (owner, 2026-11-22): round gold-ringed symbol buttons from `public/js/symbols.js`, with a hover name; words only where they are the only way to say it (`docs/ux/BUTTON-STYLES.md`, enforced by `tests/qa/buttons.test.mjs`). Only the app is changed (owner, 2026-11-22). The prototype artifacts are not updated, rebuilt or tested any more; the links already shared are frozen at v0.2.4 and will not match the app. `prototype/` and `docs/prototype-*.html` are kept as history only (`prototype/RETIRED.md`).

## Buttons, symbols and styles
The table's round gold-ringed buttons and their symbols are the original design (`public/js/table/icons.js`, hover names). A button with no approved symbol is a plain text button. **Before any new button, symbol or text glyph is added, five visual styles are presented to the owner and one is approved**: the rule, the approved lists and the process are in `docs/ux/BUTTON-STYLES.md`, and `tests/qa/buttons.test.mjs` fails if an unapproved symbol, emoji or arrow is typed into the app. The current five-style sheet is `docs/ux/button-styles.html` (`node docs/ux/build-button-styles.mjs`).

## Character builder

`#/create` follows the official builder step for step (Race, Stats, Breakthroughs, Classes, Skills, Equipment, Review) and its output is the same `.aschar` the Characters page imports. Numbers and prerequisites come from `server/data/builder-*` and `public/js/rules/build.js`, which the browser and the server share, so the server rebuilds every stat and budget from the player's choices before saving. Lore, ability and item wording is copied word for word from the Lyrian data pack (rules 0.13.3) and shown on the cards and windows (`docs/OFFICIAL-DATA.md`); mod wording is copied but not shown yet. Where a piece is missing the card says it syncs from the official site. Mechanics I could not confirm from the official builder are listed in `server/data/builder-data.js` under `RULES.unverified`.

## Level-up builder

`#/levelup/:gameId` continues a character inside the game lobby. Race, Stats, Breakthroughs and Equipment are locked; Classes and Skills work as in the creation builder, paid only from the EXP and IP the GM granted, with 8 levels per class and 20 in total. The creation builder's override is for planning; the level-up has a preview-only "what-if" that can never be saved. The GM chooses free leveling or approval per table (setup page) and sees, in the lobby, each player's held and granted points, pending requests, and a notice when a sheet runs ahead of what was granted. The rules are shared by the browser, the server and the single-file prototype (`public/js/rules/levelup.js`). API: docs/API.md section 7.6. Known gaps are listed in CHANGELOG v0.2.3.

## Rules the code keeps

- Rolls, hidden tokens, whispers, fog, handouts and anonymous safety signals are decided **on the server** per role; clients never receive what they may not see.
- Every route declares its required level (guest, user, GM of the game, moderator, admin); staff capabilities are enforced on the server, not only in the UI.
- One session cookie (HttpOnly, SameSite=Lax); no external network requests at runtime; system fonts only; user text is escaped before display.

## Still needed from the owner

Official API link and how it signs in; real footer text; Patreon credentials; hosting and stack approval; confirmation of the 26 status keywords, unstated interlude costs, saved-IP rule, and the Moderator/Admin split. See `docs/ux/DECISION.md` section 9 and the notes document. Also for the builder: the official wording and art, the class level 3 skill lists, per-class unlock choices beyond Fighter, and how leveling existing characters should work per campaign.
