# Official wording copy

Status: **temporary, local use only.** Owner decision 2026-11-23: "copy the text in for now and compare against the actual site for differences."
This replaces the earlier rule that no official lore, ability or breakthrough wording is stored in the app. Hosting is still not approved.

## What is copied

`server/data/official/<version>/` holds `clean/`, `derived/`, `extras/` and the manifest of the Lyrian data pack (rules 0.13.3, pulled 2026-11-10 from the open
official feed, `clio-proxy.angelssword.com/api/ttrpg`). The pack is an unofficial fan resource by VerboseBard. The game content belongs to Angel's Sword Studios:
credit them, do not host this copy without their agreement, and ask before any commercial use.

- The wording is copied **word for word**. Nothing in the app rewrites, shortens or paraphrases it.
- `scripts/import-official.mjs <pack data/<version> folder>` checks every file against the pack manifest (SHA-256) and copies only when all match.
- `COPIED.json` records what was copied and when. `verifyCopy()` in `server/data/official.js` re-checks the files; a test runs it.
- The text comes from the pack's own plain-text twins (`descriptionText` and so on). Where the pack has no twin the field is plain already and only markup is stripped.

## Where it shows

| Place | What shows |
|---|---|
| Builder, Breakthroughs step | each card's official wording (scrolls inside the card when long) |
| Builder, Race step | a panel under the cards for the chosen race: description, attributes, proficiencies, skills, ambition, race abilities |
| Builder, Ancestry step | the trait names on each card, and a panel for the chosen ancestry with its description and the full wording of its traits |
| Builder, Hybrid step | a panel for the chosen hybrid (the pack's hybrid breakthrough wording) |
| Class window (builder and level-up) | description, guide, and for each of the 8 levels the key ability, ability, skills, heart or soul text |
| Item window | the item's description |

Where a piece is not loaded, or the data has no match, the card keeps the old note ("Official wording syncs from the Angel Sword site"). No buttons or symbols were added.

API only, no screen yet: race house choices, keywords, monsters (stats, abilities, actions, lore), weapon and armor mods (`extras/`),
the rulebook, settings guide and patch notes (copied, not served). The rulebook page still shows locators and links out.

Not enforced: each class's level 3 text says which skills its points go to. The builder still allows any skill (its own note says so), because that is a rules change, not wording.

## Compared with the live site (2026-11-23)

Run in Chrome against the official feed, which is what the official site and builder load. The live version is still **0.13.3**.

- 17 list responses (classes, key abilities, abilities, items, breakthroughs, keywords, races, ancestries, monsters and their ability and action lists, rulebook, settings guide, patch notes, version list): **identical** to the pack, byte for byte.
- 529 detail records (188 classes, 208 items, 84 monsters, 5 races, 44 ancestries): **all identical** to the pack, record by record.
- The two mod files on the official builder (`items-mods.json`, `mod-descriptions.json`): **identical** (SHA-256).
- Nothing in the copy is missing from the live feed and nothing in the feed is missing from the copy.

**The live feed is not always clean.** In about 1 in 4 requests a response came back with a corrupted character: the class list had one closing curly quote
(in Still Stone Testament) replaced by three "�" characters, and the Cowfolk ancestry did the same on a few requests. A retry returned the clean text each time.
The copy has the correct characters. If the app ever syncs live, reject any response that contains U+FFFD and retry.

## Where the app's own tables follow the official data (v0.3.0)

Owner request 2026-11-24: bring the app's own tables up to the 0.13.3 pack, following the pack's AI-NOTES. Every official record is matched on its trimmed name and keeps its `ref` (the pack's `indexId`, which does not change between versions; the pack's `id` is never stored). Saved characters still store the breakthrough and item **names** they always did, so nothing already saved changes.

- **Items:** all 208 are in the builder (it had 201). Added: Ghostblade, Polaris Pair, Timeworn Katana and the four Universal Mods (Armor, Artifice, Crafting, Weapon). The builder keeps its own price for the 201 it had; where the official cost says more than a number (for example "Original Weapon + 3000" or "2000/4000/10000 Clim") that wording is kept as `costText` and shown on the item card, with the official burden. Added items whose official cost is "-" or blank have no price, like the other "Varies" items, so the player or GM enters one.
- **Breakthroughs:** all 90 are in the builder (it had 32). Each one keeps its official cost and official requirement sentence, word for word. The builder only **enforces** a requirement when its sentence is an exact, simple pattern: "Must be a/an X." or "X only." where X is an ancestry or primary race it knows; "Must have [the] X [breakthrough]." where X is one breakthrough (so "the Wide Circuits breakthrough" is Wide Circuits I); "can only be taken / must be chosen at character creation". Every other sentence ("Must be Centaur or Arachne Spiderfolk", "Must be a mastered Animal Summoner", "Must be a Sylph Fae") is shown as the official wording and left for the GM to confirm (the card shows it as a check, never blocks). From the wording the builder also reads: repeatable ("can be selected multiple times"), a cost that rises with each take (Primary Stat Training 400, +100 each time, to 700), "+1 maximum Mana" and "+1 in-combat Burden capacity" upgrades. Primary Stat Training and Universal Training give stat bonuses and skill points the builder does not add; they are marked "Not applied by the builder: the GM confirms this bonus." The Human-Chimera hybrid is the automatic Race-step breakthrough, like the Faerie-Chimera one. The hand-written entries keep their rules and only gain a `ref`.
- **Where this is built:** `server/data/builder-official.js`, called from `builderData()`. The builder's tables are rebuilt whenever the official version the app shows changes, so a staff roll-in reaches the builder as well.
- **Monsters:** the compendium shows each monster's whole official record in a "Stat block" dropdown on its card (opened on demand, from `GET /api/official/monster/:name`): all 41 pack fields, that is the stats, both attacks, strong and weak against, appearance, habitat, abilities and active actions (resolved through the pack's list records), strategy, running notes and lore. The test reads every one of the 84 records against the pack. Habitat is specific for 42 of 84 only (27 say "can be found anywhere", 15 are blank), so region sorting is partial whatever we do.
- **Rulebook locator:** 204 headings (the book's h2 to h6), in book order, from the official copy (the book is one HTML string, split on its headings). The 56 headings the app already had are reproduced exactly, titles, levels and anchors included, which also confirms the anchor rule used for the other 148: lower-case, tags dropped, entities left as written ("&amp;" gives "-amp-", a non-breaking space gives "-nbsp-"), every other character becomes "-". A heading repeated in the book (Initiative, Surprise, First Shot, Encounter Start Abilities, Interlude, Ranged Weapons) keeps both entries and the same anchor. The page lists headings only; there is one link to the official rulebook for the page, and none on a section. Not verified against the live site (no network here): the 148 new anchors follow that rule but have not been clicked.
- **AI-NOTES traps handled:** keywords hold more than keywords and use "-" for "none" (38 abilities, 7 monster actions): each part is trimmed and "-" is dropped (this was leaking into the served data before 0.3.0). Astral Tiger's strategy has no plain-text twin in the pack: the loader strips its markup itself. Numbers that are not numbers ("7 / 20", "+1", "20ft", "Original Weapon + 3000") are served as text. Slugs are never used as keys.
- **Not changed:** the 11 abilities the pack lists as orphaned, class levels beyond 8, the pack's `extras` (mod points and polarity), and the hand-written requirement labels of the 30 older breakthroughs (for example "Needs Light Armor Training"; the official sentence is shown for the new ones).
- **No NPC or prop data** exists in the pack, so official NPCs and props still have no source.
- **Rules numbers to confirm with the owner:** the app's maximum skill of 20 against the rulebook's 15 (with 5 more at 5,000 Spirit Core); 18 personal skill points against 10 starting points plus 5 racial; the app's "20 class levels before Ascension", which the rulebook text does not contain (it has no Ascension rule; the gate it describes is reaching 9,999 EXP before a Skybound Trial, as read on 2026-11-23). Mirane's 4,000 starting Clim is from the pack's fan notes, not the book.

## Official art (owner decision 2026-11-23)

Kode: "assets may be reused from the owner of the site." The art stays Angel's Sword Studios' property; this is permission to show it in the app, relayed by Kode (no written licence is stored here). Local use only, hosting still needs approval.

- The pictures are on the official CDN (`https://cdn.angelssword.com/ttrpg/assets/`): 529 records, each with a small (`sm`, 200x300, about 10 KB) and a large (`lg`, about 30 KB) webp, 1,058 files and about 21 MB in all: 188 classes, 208 items, 84 monsters, 5 primary races, 44 ancestries.
- The app never loads them from the CDN. Its Content-Security-Policy allows images from its own origin only and the app makes no outside requests at runtime. Instead `node scripts/fetch-official-art.mjs` saves them once into `public/art/official/<kind>/<indexId>-<sm|lg>.webp` and writes `public/art/official/index.json` (name, crop, size and SHA-256 per file; only files really on disk).
- The script only asks for plain file names under the official asset folder, accepts only `image/webp` that starts with the webp signature and is under 2 MB, writes each file whole or not at all, retries, stops after 10 failures in a row, and can be run again (files already there are kept; `--force` fetches again, `--sizes sm` fetches small only, `--dry-run` lists what it would fetch). **It needs network access and must be run on a computer that has it; it could not be run from the build sandbox.** Then restart the app.
- `GET /api/official/art` lists what is installed (always 200, `installed:false` before the script has run). Entries that do not match the expected folder layout or have no file on disk are dropped.
- Where it shows: class cards (small) and the class window (large); item cards (small) and the item window (large); race cards, only where the staff have not uploaded their own picture for that card (the staff picture wins). Pictures are decorative (empty `alt`; the name is already beside them), lazy-loaded, and cropped the way the data says (`imageAlignment`: top, middle, bottom).
- Not shown yet: monsters (the stat block does not show art), ancestry cards and the race, ancestry and hybrid panels. No cards or buttons were added.
- Without the script run, nothing changes on screen: the empty frames stay as they were.

## Checking the site without scraping or overloading it

Owner request 2026-11-23. The rules below come from the data pack's own notes (`AI-NOTES.md`, `README.md`, `BUGS-AND-TRICKS.md`, `lyrian_pull.py`) and from how the art script is built. Angel's Sword's servers are theirs: the feed is open today, but the pack's own warning is that they can change or close it at any time. If they ask us to stop, we stop and ask them what they would allow.

**What counts as scraping, and what we do instead**
- The app **never** contacts Angel's Sword on its own: no live sync, no hotlinked pictures, nothing on a timer, nothing triggered by a player, and the browser never talks to them (the page policy would block it and the e2e console gate fails on any outside request). Only two steps started by hand ever touch their servers: the art script, and, since v0.2.11, an **Admin** pressing Check or Roll in on the staff Connections page (next section). Those requests are made by the app's own server, one at a time and never by a visitor's browser.
- We read the **feed** (`https://clio-proxy.angelssword.com/api/ttrpg`, the same data the official site loads), never the site's HTML pages (they are empty shells) and never by crawling links. Requests carry an honest name (the art script sends `lyrianvtt-local-art-fetch/1.0 (owner-approved reuse)`).
- No sign-in, key, cookie or token is ever used or worked around.

**Request budget** (one request = one HTTP call to their servers)

| Step | Requests | When |
|---|---|---|
| App running, players using it | 0 | always |
| Has the rules version changed? `GET version/latest`. The staff **Check** button, or `python lyrian_pull.py --check` from the pack | 1 | our rule, stricter than the pack's: the app remembers the answer for a day (5 minutes after a failed check) and a repeat click does not ask again; compare `versionNumber` with the version in use. Same number: **stop here** |
| Take a new version. The staff **Roll in** button (after a check and a second confirmation), or the pack's `lyrian_pull.py` | about 545-550 (the 18 feed responses, one detail record per class, item, monster, race and ancestry, the 2 mod files, and the version check) | **once per new version**, never on a timer |
| Official art (`scripts/fetch-official-art.mjs`) | 1,058 picture files (about 21 MB) from `cdn.angelssword.com` | **once**; files already on disk are never fetched again. Run `--sizes sm` first (529 files). A new version adds only the new pictures |
| Look at one record that seems wrong | 1 (`{version}/class/{classId}` and so on) | on a report, not in bulk |

**Prefer no requests at all.** The pack is shared by VerboseBard, who refreshes it when the rules change. Importing a newer pack with `scripts/import-official.mjs` costs Angel's Sword nothing. Pull from their feed ourselves only when no newer pack exists and the owner wants the update now.

**How to pull, if we must**
1. Use the staff **Roll in** button, or the pack's `lyrian_pull.py`; never a hand-written loop. `server/official-sync.js` is a port of the pack's script and was checked against it byte for byte on version 0.13.3 (same files, same request pattern). Both check `version/latest` first and do nothing if we already have that version; ask at most 4 at a time; use a 30-second timeout and 3 retries with a growing wait; honour "slow down" replies (`Retry-After`, at most 2 minutes, and every worker waits); stop by themselves after 10 failures in a row; and leave the previous copy alone if anything fails.
2. Pull into a **new folder**, never over the current copy. Compare by `indexId` (added, removed, changed fields) and check the manifest SHA-256 for every file before using it. The in-app roll-in does both.
3. Do not run it on a timer, in a loop, from several computers at once, or again for the same version "just to be sure".
4. If a response is refused or slow (429, 503, `Retry-After`), stop and wait as asked. The art script does this too: it reads `Retry-After` (at most a minute) and every worker waits, it retries each file 3 times, and it stops after 10 failures in a row. Run it again later; nothing already saved is lost.

**Checking that our copy still matches, cheaply**
- Same version number means the content is meant to be the same. Do not re-pull a version to prove it.
- If you want evidence, fetch the 18 feed responses (about 18 requests) and compare them with `manifest.json`. The lists are summaries, so identical lists do not prove identical detail records; for a deeper check compare only the records in question, by `indexId`.
- The feed can serve a damaged copy of a record under the same version (the three "�" characters on 2026-11-23). Reject any response containing U+FFFD and retry that one record once or twice; do not re-pull everything.
- Record every check here: date, version, what was fetched and how many requests.

**What the 2026-11-23 comparison cost.** It was one full pass: about 18 feed responses, 529 detail records and the 2 mod files, plus the retries that the damaged responses needed (roughly 1 in 4 requests at the time). It was run once and should not be repeated for the same version. The art download will be 1,058 requests the first time and 0 after that.

## Check, then roll in, from the staff area (v0.2.11)

Owner request 2026-11-23: "a check for the version update and then after a check another confirmation to roll in the new version." Admins only (Staff area, Connections, "Official rules data"). Moderators can look at the status but cannot press either button.

**Step 1, Check for new version** (round button, circle arrow around a diamond). One request: `version/latest`. The result is shown ("Version X is available", "You have the latest version", "The feed reports an older version", or why the check failed) and remembered for 24 hours, or 5 minutes after a failure. Pressing it again inside that time is answered from the saved result and does not ask the site. A check never changes any data.

**Step 2, Roll in X** (round gold download button, hover name "Roll in 0.13.4"). It only appears when the last check found a newer version and is less than a day old. Pressing it opens a second confirmation that says what will happen: the version, the host, about 550 requests at 4 a time, that nothing changes until everything has arrived and passed its checks, that the version in use is kept, and that differing staff edits go to Roll-outs. Only "Roll in X" starts it; "Not yet" does nothing and asks nobody.

**What the roll-in does**
1. Asks `version/latest` again and refuses if the feed no longer reports the version that was confirmed.
2. Downloads into `<data folder>/official/<version>.partial`: the 18 feed responses, the detail records, the 2 mod files. Gently, as above.
3. Builds the clean and derived files, writes `manifest.json` with a SHA-256 for every file, and verifies them all. Any problem deletes the partial folder and stops. A reply containing U+FFFD (the damaged copy seen on 2026-11-23) is asked for again, up to 5 times, then counts as a failure. A legitimate record that really contains that character would therefore block a roll-in; if that ever happens, import the pack with `scripts/import-official.mjs` instead.
4. Only then renames the folder to `<version>`, records it as the version in use (`official_active` in `site_kv`), and starts using it. The previous version stays on disk untouched (there is no button to go back to it yet). A failure at any point changes nothing and says so.
5. Runs the staff roll-out on the new wording: staff edits that match the previous roll-out are replaced, edits that differ are kept and sent to the Roll-outs page for a decision (the "keep rule" on the same page decides how), and records with no official wording are skipped and counted.
6. Shows what changed (records added, removed or changed per kind, by name, and whether the rulebook, settings guide or patch notes changed), and writes the Connections log and the audit log.

**Limits.** One roll-in at a time; no check while one runs; each button is rate limited; nothing runs on a timer, so there is no automatic update. The result is the data copy only: it never edits the app's own rules code, so rule numbers that the new data changes still have to be reviewed by a person. Roll-ins keep the "official wording" as written by Angel's Sword; they do not paraphrase it.

**Tested against a stand-in.** The sandbox this was built in has no network, so every test (`tests/api/rollin*.test.js`, `tests/e2e/flows/test_v11_rollin.py`) runs against a stand-in feed made from the shipped 0.13.3 pack (`tests/api/feed-stub.js`, `tests/e2e/stubfeed.mjs`) on a loopback address. The first real check and roll-in should be run once by the owner on a computer with network access, and the result recorded here. To point a test copy at a stand-in set `LVTT_OFFICIAL_FEED=http://127.0.0.1:<port>` (loopback addresses only; anything else is ignored and the real feed is used).

## Refreshing the copy

Either use the in-app check and roll-in above, or import a pack by hand:

1. Get the new pack (VerboseBard's, so no requests to Angel's Sword; see the sections above if it has to be pulled from the feed) and unpack it in its own empty folder.
2. `node scripts/import-official.mjs <folder>/data/<version>`
3. `npm test` (the official tests check the files, the served text against the pack, and that every class, item and breakthrough in the builder has official wording).
4. Compare against the live feed again by `indexId` and record the result here.
5. `node scripts/fetch-official-art.mjs` (on a computer with network access) to pick up any new pictures.
