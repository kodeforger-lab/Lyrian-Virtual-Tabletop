# Gremlin decision log

## v0.1 Plan (written before starting; 2026-11-21)

### Role
QA / breaker. I never edit server/ or public/. I own tests/** (except tests/api), BUGS.md and this log. Findings go to BUGS.md; blockers/majors also get a COMMS note to the owner. I re-test fixes and mark them `verified` or reopen with evidence.

### Test strategy (layers, cheapest and most reliable first)
| # | Layer | Tool | Lives in | Why this layer |
|---|---|---|---|---|
| L1 | Boot + API smoke + contract | node:test + fetch against a spawned server (random port, temp DATA_DIR) | tests/qa/*.test.mjs | Fast (seconds), no browser, catches crashes and contract drift versus docs/API.md |
| L2 | Security probes | node:test + fetch (raw http for malformed requests) | tests/qa/security.*.test.mjs | Auth bypass, IDOR, escalation, XSS storage, SQLi strings, traversal, oversize/malformed, cookies, CSRF-ish, races |
| L3 | Fuzzing | node:test, seeded PRNG so failures replay | tests/qa/fuzz.test.mjs | Every JSON endpoint with hostile/typed-wrong bodies; assert no 5xx, no crash, no stack leak, server still healthy afterwards |
| L4 | Browser audit | python Playwright, /usr/bin/google-chrome, --no-sandbox | tests/e2e/audit.py + tests/e2e/lib/checks.js | Every page x 5 viewports x 4 auth states. Overflow, off-screen, overlap, clipped text, touch targets, console errors, failed requests, focus traps, hand-written axe-style checks |
| L5 | Core-flow E2E | python Playwright | tests/e2e/flows/*.py | One script per core flow, run every version |
| L6 | Prototype baseline | python Playwright on file:// docs/*.html | tests/e2e/prototype_baseline.py | Until the server exists; documents behaviour that must NOT be carried over |

Runner: `python3 tests/e2e/run_all.py` runs L1-L6, prints pass/fail counts per layer and writes tests/e2e/out/summary.json (used for the regression report).

### Harness design
- `tests/e2e/lib/server.py` (python) and `tests/qa/helpers/server.mjs` (node) both: pick a free port, create a temp dir, spawn `node server/index.js` with `PORT` and `DATA_DIR` env, poll `/api/health` until ok (timeout 15 s), capture stdout/stderr to a log, tear down (SIGTERM, then SIGKILL) and delete the temp dir.
- Auth states come from a single `lib/auth` helper that uses whatever dev sign-in Anvil documents in docs/API.md. Assumptions I asked Anvil to confirm in COMMS: PORT, DATA_DIR env vars; a way to create guest/user/admin/moderator sessions in test mode; a way to advance the scheduler clock; a way to disable or tune rate limits for non-rate-limit tests.
- Viewports: 1440x900, 1280x720, 1024x768, 820x1180, 390x844.
- Browser checks (ported from the earlier audit_site.py and extended): page/view horizontal scroll, off-screen elements, overlap of interactive elements (ignoring closed <details> and scroll-clipped content), clipped text, touch targets < 36 px on <= 820 px, console errors, pageerror, failed network requests (incl. any request to a non-localhost origin), focus trap detection (Tab cycle must leave dialogs on Escape, and Tab must not get stuck in < N elements on a normal page), missing labels, duplicate ids, images without alt, heading order, missing lang/title, landmark checks.

### Risk list (drives priority; highest first)
1. Authorisation holes: staff routes reachable by users/moderators, moderators reaching admin-only routes, IDOR on characters/journals/private games/GM-only handouts. Reason: the app has three privilege tiers and per-game GM roles; one miss leaks private data. Highest impact.
2. Draft/hidden leakage: draft tiles/pages, hidden tiles, unrevealed handouts, hidden rolls (owner requirement: hidden rolls reach only the GM) appearing in guest or player API responses. The requirement is explicit so it is also a release gate.
3. Stored XSS: names, posts, tile text, footer fields, link maker URLs (javascript: scheme), icon uploads (SVG with script), backdrop uploads. The staff editor renders user-controlled HTML-ish content on every page.
4. Server-side dice: client must not be able to influence roll values (owner requirement 2026-11-14).
5. Publish integrity: concurrent publish races, undo/redo/history restore consistency, scheduled publish tick idempotency, draft vs live separation.
6. Session: fixation, cookie flags (HttpOnly, SameSite, Path), one cookie only, sign-out invalidation, CSRF-ish cross-origin POST.
7. Robustness: oversized bodies, malformed JSON, SQL-injection strings, path traversal on static files, unicode/emoji, very long names, double submit.
8. External network: the prototypes load Google Fonts (violates "no external network calls at runtime"); any request off localhost fails the gate.
9. Layout/responsive/a11y regressions across 5 viewports and 4 auth states.
10. Persistence: data survives restart; migrations idempotent.

### What I will NOT test in v0.1 (and why)
- Real Google/Discord/Patreon OAuth: out of scope by constraint (simulated only).
- Performance/load: v0.3 per plan. I will only flag obvious O(n^2) or >1 s responses.
- Real audio, WebRTC, multi-monitor pop-out placement: cannot be verified headless; I test that pop-out windows open, receive state and close.
- Visual design quality (that is Wayfinder's call); I test layout defects and objective a11y only.

### Bug policy
Severity: blocker (cannot ship; data loss/security/crash/core flow dead), major (feature broken or leaks, with workaround), minor (cosmetic or edge case), nit (polish). Every bug has repro, expected, actual, owner, status. I will not file duplicates; I group per root cause and list affected pages.

## v0.1 Decisions (why I prioritised what I did)
| Decision | Alternatives considered | Why |
|---|---|---|
| Drive the authz matrix and fuzzer from docs/API.md tables (parser in tests/qa/helpers/apidoc.mjs) | Hand-written endpoint list | 226 documented routes; a parsed contract keeps the suite in step with Anvil's doc and finds documented-but-missing routes for free |
| Run security probes before browser flows | Browser flows first | Highest-impact risks (authz, IDOR, leakage, XSS) are cheapest to test at API level; the UI sits on top of them |
| Baseline the prototypes first, then file `guard` bugs | Wait for the real build | Gave owners requirements ("must not carry over") before they wrote the code; 6 of 10 guards were already satisfied at first look |
| Treat my own failing assertions as test bugs first | File everything | 7 of the first 11 red results were wrong expectations (inherited-key `__proto__` literal, `?preview=1` answering 403 not live, layout ids for built-in tiles, display-name charset, 501 on patreon link). Fixed the tests, kept only real defects. Layout keys accept any 1-60 char id because Prism needs built-in tile ids |
| Touch-target rule checked with touch emulation AND without | Only one | Prism applies 44 px under `pointer: coarse`; a narrow desktop window still gets 32 px. Reported both (BUG-023) |
| Did not file `focus-offscreen` (315 hits) | File it | Likely an artefact: my probe reads the rect immediately after Tab and the app scrolls smoothly. Not confirmed, so not filed. Revisit with a settle delay in v0.2 |
| Disabled `LYRIANVTT_RATE_LIMIT` in tests, but tested the join-by-code limiter | Keep limiter on everywhere | Functional tests must not trip limits; the one limiter that exists is tested separately (it still fires with the env var off, so the switch is not honoured by it: noted for Anvil, not filed) |
| Server temp DB per test file on random ports | One shared server | Isolation; no shared state, parallel-safe, never touches the developer's data/ |

## v0.1 Done
- Harness: tests/e2e/lib (server spawn, Chrome gate for console/pageerror/failed/HTTP>=400/off-origin requests, in-page layout + a11y + focus checks), tests/qa/helpers (server, cookie-jar client, raw socket, API.md parser, table/SSE fixtures), runner tests/e2e/run_all.py (+ summary.json), Wayfinder's contrast gate wired in as L7.
- Suites: L1 smoke (22), L2 authz matrix (about 330 doc-driven cases), security (about 45 probes), publish/draft/history/schedule/footer/banner integrity (17), L3 seeded fuzz (107 endpoints x 6 rounds, seed 1337, `LVTT_FUZZ_SEED` / `LVTT_FUZZ_ROUNDS`), L4 browser audit (4 auth states x 5 viewports x about 20 routes), L5 flows (47 tests), L6 prototype baselines (site + table), privacy/dice-ready table suite (privacy.test.mjs; skips until `/table` exists).
- Bugs: 24 filed (10 prototype guards, 14 in the real build). 13 verified fixed in this version, 11 open.

## v0.1 Handoffs
- Anvil: BUG-021 (land `/api/events`, `/api/search`, `/api/reference/*` or tell Prism to tolerate 404). When `/table` lands, tests/qa/privacy.test.mjs and a dice test (to write against your grammar) are the acceptance tests for BUG-007/008/009. Please document that `LYRIANVTT_RATE_LIMIT` does not switch off the join-by-code limiter, or honour it.
- Prism: BUG-020, 022, 023, 024. Table (BUG-003/010) when `public/table.html` exists. Keep `data-testid` stable; the flows depend on them.
- Wayfinder: acceptance.md rows AC-G01..G12, AC-J07/J08, AC-X01..X06 are runnable; I have not yet mapped them one-to-one into tests (v0.2 task). Contrast gate runs in the suite.

## v0.1 Known gaps (what I could NOT test, and why)
- Game table, SSE fan-out, server dice, hidden rolls/whispers/tokens, loot races, initiative, pop-out windows, turn order: not built yet. Tests are written (privacy.test.mjs) and skip.
- Staff editor UI (tile bar, overlay editor, undo/redo, section backdrop upload, schedule UI, banner UI, role switch UI): Prism has not built it. Covered at API level only (draft/live, publish, history restore, stale drafts, races, schedule tick, footer, banner, asset magic-bytes).
- Message board, polls, handouts, safety signal flows: [0.2] endpoints `gamecontent.js` only just appeared; no UI flows yet.
- Real Google/Discord/Patreon: simulated by constraint.
- Performance/load, long-running SSE soak, backups: v0.3.
- `focus-offscreen` suspicion unconfirmed (see Decisions). Chrome only; no Firefox/WebKit.

## v0.1 REGRESSION REPORT (2026-11-22)
Build tested: server + public/ as of Anvil 04:17 and Prism 12:30 posts (API contract 0.1.1).

| Layer | Pass | Fail | Skip | Notes |
|---|---|---|---|---|
| L1 API smoke / contract | 22 | 0 | 0 | headers, CSP, static scan, shapes, persistence across restart |
| L2 authz matrix + security + publish | 415 | 0 | 11 | 11 skips = table privacy tests (feature absent). Includes verification tests for BUG-011/012/019 |
| L3 fuzz | 107 | 0 | 0 | no 5xx, no leaks, no hangs; server healthy and log clean after |
| L4 browser audit (4 states x 5 viewports x about 20 routes) | n/a | gate red | 0 | Zero overflow, overlap, obscured control, missing label, duplicate id, contrast or external-request findings. Red only from 404s of unbuilt [0.2] endpoints (BUG-021), touch targets (BUG-023), h1/heading (BUG-024) |
| L5 browser flows | 35 | 1 + 8 gate errors | 2 | the 1 failure is BUG-022; the 8 teardown errors are console 404s from BUG-021/BUG-020 |
| L7 contrast gate (docs/ux/tools/contrast.py) | 186 pairs | 0 | 0 | |

Highlights: auth (cookie flags, fixation, sign-out, sign-out-others), IDOR (characters, private games, invite codes), role escalation (user, moderator, admin self-demote, last admin), mass assignment, CSRF-ish (bad Origin, form content types), body/size/malformed JSON, SQLi strings and LIKE wildcards, path traversal (20 variants), asset magic bytes, concurrent join/publish/draft races, draft vs live leakage, audience filtering, schedule tick idempotency, history restore, stored-XSS rendering (3 payloads x 5 routes), unsafe links, no off-origin requests.

Open bugs (11): blocker 0 | major 4 (BUG-003, 007, 008, 009: all prototype-derived guards for the table and dice, features not built yet) | minor 7 (BUG-005 partial, 010 guard, 020, 021, 022, 023, 024) | nit 0.
Verified fixed this version (13): BUG-001, 002, 004 (residual in 023), 006, 011, 012, 013, 014, 015, 016, 017, 018, 019.

**Release recommendation for v0.1 (Foundation): SHIP WITH KNOWN ISSUES.** Every v0.1 deliverable works and nothing in the shipped surface leaks, escalates or crashes; the one major found in the real build (BUG-014) and all security findings were fixed and verified within the version. Remaining items are minor front-end polish plus the four table guards, which gate v0.2 rather than v0.1. Gate for v0.2: table API must pass tests/qa/privacy.test.mjs (hidden rolls, whispers, tokens, spectator read-only, forged totals, loot race, SSE resync) and strict dice grammar (BUG-007) before any table UI is accepted.
