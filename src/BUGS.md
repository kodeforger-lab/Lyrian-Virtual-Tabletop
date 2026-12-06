# BUGS

Written by Gremlin only. Owners flip `status` to `fixed (vX.Y)` and reply in team/COMMS.md; Gremlin flips to `verified` or reopens with evidence.
Severity: blocker (cannot ship: security, data loss, crash, core flow dead) / major (feature broken or leaks, workaround exists) / minor (edge case, cosmetic, a11y) / nit.
Type: `bug` = defect in the real build. `guard` = defect found in the prototype baseline that must NOT be carried over; stays `open` until the real build is tested and shown not to have it.
Found-in: version where first seen. Evidence files live in tests/e2e/out/ (JSON) and tests/e2e/shots/.

| ID | Sev | Owner | Status | Type | Title |
|---|---|---|---|---|---|
| BUG-001 | major | Prism | verified | guard | External font request on every page load (fonts.googleapis.com) |
| BUG-002 | minor | Prism | verified | guard | Site and table link to each other through claude.ai artifact URLs |
| BUG-003 | major | Prism | fixed in public/table.html (Lead spot-check: no horizontal scroll at 1440/1024/390; Gremlin to verify at all five audit sizes) | guard | Table prototype overflows horizontally below 1163 px (page scroll at 1024, 820, 390) |
| BUG-004 | minor | Prism | verified (residual: BUG-023) | guard | Touch targets under 36 px at <= 820 px (footer links 34, FAQ summaries 22, table buttons 21-31) |
| BUG-005 | minor | Prism | fixed (table has one h1 and a main landmark; site residual BUG-024 fixed; Gremlin to verify) | guard | Pages with no h1 (room, setup, sheet, staff) and table with no h1 or main landmark |
| BUG-006 | minor | Prism | verified | guard | Visually hidden file inputs (left:-9999px) take keyboard focus with no visible focus target |
| BUG-007 | major | Anvil | fixed (v0.2) | guard | Dice parser silently rewrites formulas instead of rejecting them |
| BUG-008 | major | Anvil | fixed (v0.2) | guard | Hidden rolls, whispers and pings are filtered in the client; every client holds every message |
| BUG-009 | major | Anvil | fixed (v0.2) | guard | Client is the authority for roll totals, role (GM/player), and staff state |
| BUG-010 | minor | Prism | fixed in public/table.html (Lead spot-check: pop-out is table-window.html with its own connection and survives an opener reload; Gremlin to verify) | guard | Pop-out windows are about:blank documents driven by the opener; they die when the opener reloads |
| BUG-011 | minor | Anvil | fixed (v0.1) | bug | `DATA_DIR` is ignored; the database path comes from `LYRIANVTT_DB` and defaults to ./data |
| BUG-012 | minor | Anvil | fixed (v0.1) mitigated; production default off | bug | Dev sign-in is ON by default and a dev sign-in as "Mara" is a full admin session |
| BUG-013 | minor | Anvil | fixed (v0.1) | bug | Validator accepts Object.prototype names (`constructor`, `toString`, `__proto__` ...) as known fields |
| BUG-014 | major | Anvil | fixed (v0.1) | bug | Tiles hidden on every device (`layout.hide`) are still delivered with their full content to guests |
| BUG-015 | minor | Anvil | fixed (v0.1) | bug | `javascript:` and `data:` links accepted in tile item lines and footer link lines (links API and banner reject them) |
| BUG-016 | minor | Anvil | fixed (v0.1) | bug | Display-name uniqueness ignores look-alikes (fullwidth, Cyrillic, modifier letters) so staff and GM names can be impersonated |
| BUG-017 | nit | Anvil | fixed (v0.1) | bug | Tile `span` accepts 1-2 although docs/API.md says 3..12 |
| BUG-018 | nit | Anvil | fixed (v0.1) | bug | Validation runs before authorization/lookup on game-scoped write routes (outsider gets 400 instead of 403/404) |
| BUG-019 | minor | Anvil | fixed (v0.1) | bug | Private-game invite codes are 6 characters and there is no attempt limit (v0.3 limiter pending) |
| BUG-020 | minor | Prism | fixed (v0.2, applied by Lead while Prism was stopped; Gremlin to verify) | bug | Search page shows "0 results" when the search request fails (error swallowed) |
| BUG-021 | minor | Anvil | fixed (v0.2) | bug | v0.2 endpoints the v0.1 pages already call answer 404 (/api/events, /api/search, /api/reference/*): console errors on every signed-in Home |
| BUG-022 | minor | Prism | fixed (v0.2, applied by Lead while Prism was stopped; Gremlin to verify) | bug | "Try again" cannot recover from a failed lazy page import; only a full reload does |
| BUG-023 | minor | Prism | fixed (v0.2, CSS from UX-P04; Gremlin to re-measure) | bug | Segmented controls (Games filter, Account theme/text size) are 33 px high on touch; `.pill.sm` is 32 px at <= 820 px with a fine pointer |
| BUG-024 | minor | Prism | fixed (v0.2, applied by Lead; Gremlin to verify) | bug | `#/create` has no h1 (and room/sheet not-found states for staff); Games list jumps h1 to h3 |

---

### BUG-001 | major | owner Prism | open | guard | found in baseline (prototype), v0.1
**External font request on every page load.**
Repro: open docs/prototype-site.html or docs/prototype-table.html with network logging (tests/e2e/out/prototype_site_audit.json `external_requests_on_load`).
Expected: zero requests to any origin other than the app (team/README hard constraint: no external network calls at runtime).
Actual: `https://fonts.googleapis.com/css2?family=Cinzel...&family=Outfit...` requested on load. Offline the page renders with fallback fonts and the request fails (console/network error).
Check in real build: the E2E audit records every non-local request as `external-request`; it must be empty on every page. Prism confirmed system fonts only in COMMS.

### BUG-002 | minor | owner Prism | open | guard | found in baseline, v0.1
**Cross navigation uses claude.ai artifact URLs.** Site `TABLE_URL = https://claude.ai/artifact/557M...` and table "Back to lobby" `https://claude.ai/artifact/KXbB...`.
Expected: Play opens the local table route; Back to lobby returns to the local game room.
Actual: both leave the app for claude.ai, which does not exist outside the viewer. Real build must link to its own routes (checked by the external-request and external-link scans).

### BUG-003 | major | owner Prism | open | guard | found in baseline, v0.1
**Table layout is not responsive below ~1163 px.** `header.top` is 1163 px wide at 1024 (page scrolls horizontally, 252 off-screen elements), 1028 px at 820 and 390.
Repro: prototype-table.html at 1024x768 / 820x1180 / 390x844, any role. Evidence: tests/e2e/out/prototype_table_audit.json (`page-hscroll`, `offscreen-x`).
Expected: no horizontal page scroll at any of the five audit viewports (1440, 1280, 1024, 820, 390); header controls wrap or collapse into a menu.
Actual: horizontal scroll and clipped text (`div.camp` 118>92) at 1024; unusable header at 820/390.

### BUG-004 | minor | owner Prism | open | guard | found in baseline, v0.1
**Touch targets below 36 px at <= 820 px wide.** Site: footer links `a.fl` 34 px high (about 190 occurrences across pages), `<summary>` FAQ rows 22 px, rulebook index buttons `button.l2` 34 px, checkbox. Table: `.btn.sm` 21 px, `.pill` 31 px, number inputs `input.nin` 46x16, +/- buttons 68x18.
Expected: >= 36 px (ideally 44) in both dimensions for every control on touch widths (Wayfinder a11y rule).
Actual: see counts; worst offenders are the table sheet/GM buttons and FAQ summaries.

### BUG-005 | minor | owner Prism | open | guard | found in baseline, v0.1
**Missing h1 / landmarks.** Site pages `room`, `setup`, `sheet`, `staff` render no `<h1>`. Table prototype has no `<h1>` and no `<main>` landmark.
Expected: exactly one h1 and one main landmark per route (agreed in COMMS 2026-11-22).

### BUG-006 | minor | owner Prism | open | guard | found in baseline, v0.1
**Hidden file inputs take focus invisibly.** `input#imp` (characters, create) and `input#hb-tok` (homebrew) are moved to `left:-9999px` and are tabbable; keyboard focus lands on an off-screen element and the visible label gets `tabindex=0` as well (two stops for one control, one of them invisible).
Expected: one visible, focusable control that shows a focus ring and opens the file chooser with Enter/Space.

### BUG-007 | major | owner Anvil | fixed (v0.2) | guard | found in baseline, v0.1
**Dice parser silently rewrites what the player typed.** Table prototype `roll()` results (tests/e2e/out/prototype_table_audit.json `notes.dice_parser`):
`0d6` rolls 1d6; `1d1` and `1d0` roll 1d2; `00d6` rolls 1d6; `999d999` rolls 50d999 (count clamped to 50, sides to 1000) and the message label still shows the typed formula; `9999999999d6` rolls 50d6; `1d20+` and `1d20-+3` accepted; `1d20--3` evaluates as 1d20 - 3 (a sign is swallowed); `2d` evaluates as 2.
Expected: the server (owner requirement: dice are decided server-side) rejects formulas it cannot evaluate exactly as written with `400 validation_failed`, or states the limits in docs/API.md and rejects over-limit input rather than clamping. Result detail must show the formula that was actually rolled.
Test: tests/qa/dice.test.mjs (runs against the real server once /table/roll exists).

### BUG-008 | major | owner Anvil | fixed (v0.2) | guard | found in baseline, v0.1
**Privacy is filtered in the client.** In the table prototype a player's client holds hidden GM rolls and whispers between other people (`msgs.some(m=>m.hidden)` true, foreign whisper canary present in memory); only the renderer hides them.
Expected (owner requirement 2026-11-14 and API.md 12.1): hidden rolls reach nobody but the GM until revealed; whispers only the two participants; hidden tokens and unrevealed handouts only the GM; enforced when the event is fanned out and in every REST response (snapshot, chat history, initiative, scenes).
Test: tests/qa/privacy.test.mjs inspects raw SSE bytes and REST bodies as a second player and as a spectator.

### BUG-009 | major | owner Anvil | fixed (v0.2) | guard | found in baseline, v0.1
**Client is the authority.** In the prototypes: any client can post a roll with `total:9999` (`post({type:'roll',total:9999})`), flip `S.role` to `gm` (`setRole('gm')`), and sign-in / staff state is a localStorage flag (`lyrianvtt_in`) or a checkbox.
Expected: totals only from the server (`POST /table/roll` takes a formula, never a total), role and staff level only from the session, localStorage holds no auth flag (README: one session cookie, secrets never stored in browser).
Test: tests/qa/security.authz.test.mjs (forged totals, extra body keys, role fields in bodies).

### BUG-010 | minor | owner Prism | open | guard | found in baseline, v0.1
**Pop-outs are `about:blank` documents written by the opener** (`window.open('')`, `document.write`, cloned styles). Observed: popup url is `about:blank` (not addressable, cannot be reopened or placed by bookmark), and the popup was closed when the opener reloaded.
Expected: pop-out windows are same-origin routes (for example `#/room/<id>/popout/sheet`) that load their own state, subscribe to the table SSE themselves and survive an opener reload; opening twice focuses the existing window.

### BUG-011 | minor | owner Anvil | open | bug | found v0.1
**`DATA_DIR` is ignored.** Requested in COMMS (Gremlin -> Anvil, 2026-11-21 23:53, item 1). `server/app.js` reads `LYRIANVTT_DB` (a file path) and otherwise writes `<repo>/data/lyrianvtt.db`.
Repro: `PORT=18999 DATA_DIR=/tmp/x node server/index.js` prints `db: /home/claude/lyrianvtt-app/data/lyrianvtt.db`; /tmp/x is never created.
Expected: `DATA_DIR` honoured (create if missing; DB at `$DATA_DIR/lyrianvtt.db`; uploads, if any, under it), or docs/API.md documents `LYRIANVTT_DB`. README says "DB file: data/lyrianvtt.db" and the plan promised PORT/DATA_DIR.
Impact: a test or second instance started with only DATA_DIR silently shares the developer's real database. Harness now sets LYRIANVTT_DB as well, so QA is not blocked.

### BUG-012 | minor | owner Anvil | open | bug | found v0.1
**Dev sign-in defaults to ON.** `devAuth: opts.devAuth ?? process.env.LYRIANVTT_DEV_AUTH !== '0'`. A plain `node server/index.js` accepts `POST /api/auth/dev-signin {"displayName":"Mara"}` and returns the seeded admin session; `Dev` and `Sol` give moderators.
Verified off-by-env works: `LYRIANVTT_DEV_AUTH=0` gives 404 on dev-signin and `devAuth:false` in /api/health (tests/qa/security.test.mjs "dev sign-in is 404 when the server is not in dev mode" passes).
Expected before any non-localhost hosting: opt-in (`LYRIANVTT_DEV_AUTH=1`) rather than opt-out, and the seeded staff must not be claimable by display name outside dev mode. Fine for the current localhost-only prototype; schedule for v0.3 hardening.

### BUG-013 | minor | owner Anvil | open | bug | found v0.1
**Unknown-key rejection can be bypassed with inherited property names.** `server/lib/validate.js:78` uses `!(k in schema.shape)`; every name on Object.prototype counts as a known field.
Repro: `PATCH /api/account {"displayName":"x","constructor":"y"}` -> 200 (also `toString`, `valueOf`, `hasOwnProperty`, `isPrototypeOf`, `__defineGetter__`, `propertyIsEnumerable`, `toLocaleString`, `__lookupGetter__`); `POST /api/games {"name":"k","constructor":1}` -> 200; `PUT /api/pages/setup/draft` with raw body `{"doc":{"__proto__":{"polluted":1},"tiles":[]}}` -> 200. A made-up key such as `nonsense` correctly gives 400.
Expected: 400 validation_failed `is not a known field` for all of them. Fix: `Object.hasOwn(schema.shape, k)`.
Impact: nothing is assigned today, but the "unknown keys are rejected" guarantee in docs/API.md section 1 does not hold, and any later `Object.assign`/spread of the body would be exposed.
Test: tests/qa/security.test.mjs "unknown keys are rejected", tests/qa/publish.test.mjs "script-ish strings ... __proto__".

### BUG-014 | major | owner Anvil | open | bug | found v0.1
**Hidden tiles leak.** Staff hide a tile on desktop, tablet and phone (`layout.<device>.hide` contains the tile id), publish, and the guest page payload (`GET /api/pages/help`, no cookie) still contains the tile's title and cfg text.
Repro: tests/qa/publish.test.mjs "layout.hide: content of a tile hidden on every device is not delivered to guests".
Expected: content that no device shows is not delivered to non-staff (filter tiles hidden on all three devices in the same place `aud` filtering happens), or docs/API.md states plainly that "hide" is cosmetic and must not be used for secrets.
Why major: the prototype treats Hide as "not shown to visitors" and staff will use it to park drafts of announcements; the owner requirement "hidden things never reach players" is the same rule applied to handouts and tokens.

### BUG-015 | minor | owner Anvil | open | bug | found v0.1
**Unsafe URL schemes are stored.** `PUT /api/pages/help/draft` accepts a `links` tile with `cfg.items = "Evil | javascript:alert(1) | n\nEvil2 | data:text/html,<script>alert(1)</script>\nEvil3 | //evil.example"` (200). `PUT /api/footer/draft` accepts `javascript:` and `data:text/html` in column items, `legal` and `contact`. `POST /api/links` and `PUT /api/banner` correctly return 400 for the same values, so validation is inconsistent.
Expected: the same http/https/#page/@linkId rule on every link-bearing field. Prism's `safeUrl()` neutralises these at render time (to be confirmed by tests/e2e/flows E2E "unsafe links render inert"), so this is defence in depth.
Test: tests/qa/security.test.mjs "footer and tile link lines".

### BUG-016 | minor | owner Anvil | open | bug | found v0.1
**Look-alike display names are accepted.** Names are case-insensitive unique and zero-width/bidi characters are rejected, but fullwidth `Ｍａｒａ`, Cyrillic `Mаra` / `Mаrа` / `Rооk`, and modifier letters `ᴹᵃʳᵃ` each create a separate account that reads exactly like staff "Mara" or GM "Rook" in chat, member lists and the roster. Simulated sign-in correctly disambiguates ("Mara (google)").
Expected: uniqueness check on a normalised skeleton (NFKC, strip combining/zero-width, fold common Cyrillic/Greek look-alikes), or restrict names to Latin script.
Test: tests/qa/security.test.mjs "display-name impersonation".

### BUG-017 | nit | owner Anvil | open | bug | found v0.1
**Tile `span` range.** docs/API.md `Tile.span?: 3..12`; the server accepts `span: 2` (200). 13 and non-numbers are rejected.

### BUG-018 | nit | owner Anvil | open | bug | found v0.1
**Validation before authorization.** As a signed-in non-member, `POST /api/games/<id>/session {}`, `PUT /api/games/<id>/me/character {}`, `PUT .../me/ready {}`, `POST .../members/<uid>/save-decision {}`, `POST .../spectate-requests/<rid> {}` answer 400 validation_failed instead of 403/404. With a valid body they answer correctly (IDOR tests pass), so no data is exposed; it only lets an outsider probe schemas. Prefer authn -> authz/lookup -> validation.

### BUG-019 | minor | owner Anvil | open | bug | found v0.1
**Invite code strength.** Codes are 6 characters (`SL67VP`), about 2^31 combinations, the only secret protecting a private game; 300 consecutive wrong `join-by-code` guesses are all answered with no delay or lock-out (limiter is a v0.3 item). Suggest 10+ characters from an unambiguous alphabet, plus the v0.3 limiter on `join-by-code` per user and per IP.

### BUG-020 | minor | owner Prism | open | bug | found v0.1
**Search hides failures.** `#/search?q=wolf` while `GET /api/search` answers 404 renders "0 results. Nothing matches "wolf"" as if the site had no such monster (the compendium has several wolves). A failed request must show the error state with Retry, not an empty result.
Repro: tests/e2e/flows/test_v01_shell.py::test_search_page_finds_pages_and_compendium_and_escapes_the_query (also the 404 in every audit of `search?q=wolf`). The endpoint itself is [0.2] (BUG-021).

### BUG-021 | minor | owner Anvil (or Prism: tolerate 404 until v0.2) | fixed (v0.2) | bug | found v0.1
**Front end calls endpoints that do not exist yet.** Signed-in Home requests `GET /api/events`; Search requests `GET /api/search`; Create/Sheet request `GET /api/reference/create-options` and `/api/reference/interlude-actions`. All are tagged [0.2] in docs/API.md and answer 404. Result: a console error and a failed request on those pages (125 http-errors in the v0.1 audit), so the console-error gate cannot go green for v0.1.
Expected: land the endpoints, or the client skips them until `health.apiVersion` / feature flags say they exist.

### BUG-022 | minor | owner Prism | open | bug | found v0.1
**Retry does not recover.** Go offline, click a nav link whose page module is not loaded yet: the error card appears ("This page could not load"). Go back online and press Try again, or navigate away and back: still the error card; only a full reload fixes it (Chrome caches the failed module import for the document).
Repro: tests/e2e/flows/test_v01_shell.py::test_offline_navigation_shows_an_error_state_with_retry_and_recovers.
Expected: retry re-imports with a cache-busting query (`import('./pages/x.js?r=' + Date.now())`) or reloads the document; offline navigation should also show the net banner.

### BUG-023 | minor | owner Prism | open | bug | found v0.1
**Touch target sizes.** With touch emulation at 390 px: segmented-control buttons (`.seg button`) are 33 px high (All / Public / Friends only; Dark / Light / Match my device; text size). Without touch emulation (a narrow desktop window, fine pointer) `.pill.sm` links and buttons are 32 px high at 390 and 820 px (1454 occurrences in the v0.1 audit), because the 44 px target size is only applied under `pointer: coarse`.
Expected: >= 36 px (plan threshold) at widths <= 820 px regardless of pointer type; 44 px under coarse pointers.

### BUG-024 | minor | owner Prism | open | bug | found v0.1
**Headings.** `#/create` renders no h1 for signed-in users and staff; the not-found style states for `#/room/<private id>` and `#/sheet/<id>` shown to staff also have no h1. Games list cards use `h3` directly under the h1 (`heading-skip h1->h3`).

---
## Verification log (Gremlin)
- 2026-11-22, v0.1 build after Anvil 04:17 and Prism 12:30 posts. Re-ran tests/qa (smoke, authz matrix, security, publish, fuzz) and tests/e2e flows/audit.
- BUG-001 verified: static scan of public/ finds no off-origin loads; every guest route in test_v01_shell.py::test_no_request_leaves_localhost_on_any_guest_page makes only same-origin requests (audit gate `external-request` empty in all 4 states x 5 viewports).
- BUG-002 verified: no `claude.ai` or `fonts.googleapis` string anywhere under public/.
- BUG-004 verified for coarse pointers (touch emulation at 390: 1454 -> 39 small targets, all segmented controls); remaining cases are BUG-023.
- BUG-006 verified: `#/characters` has one visually-hidden file input (1x1) as its only stop; its label shows a 2 px outline via :focus-within.
- BUG-011 verified: server started with only DATA_DIR (nested missing directory) creates it and the DB (security.test.mjs "BUG-011").
- BUG-012 verified for the stated scope: NODE_ENV=production gives devAuth:false and dev-signin 404. Default for a hosted build stays a v0.3 gate.
- BUG-013 verified: `constructor`, `toString`, `__proto__` and 6 more inherited names are 400 on PATCH /api/account, POST /api/games, PUT page draft.
- BUG-014 verified: guest GET of a tile hidden on all devices no longer contains its content (publish.test.mjs).
- BUG-015 verified: tile items and footer lines with javascript:/data: now 400 (E2E test_unsafe_links... passes through the refusal branch).
- BUG-016 verified: fullwidth and modifier-letter names resolve to the existing account, Cyrillic look-alikes are 400; `Sol`/`Dev` map to the seeded moderators only.
- BUG-017 verified (span 2 rejected). BUG-018 verified: outsider with `{}` on session/ready/character/save-decision/spectate-requests gets 404.
- BUG-019 verified: invite codes are 10 chars; 40 wrong join-by-code guesses reach 429 with Retry-After.
- Still open and not testable yet: BUG-003, BUG-007, BUG-008, BUG-009, BUG-010 (table, dice and privacy; tests/qa/privacy.test.mjs is written and skips until `/table` exists).
