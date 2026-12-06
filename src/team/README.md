# LyrianVTT build team

Goal: turn the two single-file prototypes (docs/prototype-site.html = site, docs/prototype-table.html = game table)
into a real, installable web app that runs with `node server/index.js` on a plain machine (no viewer, no sample-only state).

## Hard constraints (from the project owner, Kode)
- The rulebook is "the book of truth": never paraphrase it in the app, only link to it (https://rpg.angelssword.com/game/latest/rulebook).
- All art is placeholder until official art is supplied. Keep image slots.
- Hosting is unapproved: run on localhost only. No external network calls at runtime. No telemetry, one session cookie only.
- Zero npm dependencies (network installs are blocked). Node 22 only: `node:http`, `node:sqlite` (DatabaseSync), `node:crypto`, `node:test`.
- Official-site API sync is NOT possible yet (owner has not supplied the link). Build the Connections feature against a pluggable adapter with a simulated adapter.
- Patreon linking: disabled until credentials exist.
- Credentials/secrets are never stored in the browser. Never log secrets.

## Roles (names are permanent; use them in logs and COMMS)
| Bot | Role | Owns (only this bot edits these) |
|---|---|---|
| **Anvil** | Backend | server/**, db schema/migrations, docs/API.md, tests/api/** |
| **Prism** | Frontend | public/** (except public/css/tokens.css), build of pages/components |
| **Wayfinder** | UX | docs/ux/**, public/css/tokens.css, copy deck docs/ux/copy.md, flow specs, accessibility rules |
| **Gremlin** | QA / breaker | tests/**(except tests/api), BUGS.md, e2e runs, fuzzing; verifies fixes; never edits source |
| **Lead (Claude)** | integration, versions, CHANGELOG.md | team/PLAN.md, CHANGELOG.md, final merge |

If you need a change in someone else's area, do NOT edit it. Post a request in team/COMMS.md.

## Communication protocol
1. `team/COMMS.md` is the message board. Append only. Format:
   `### [vX.Y] FROM -> TO  (YYYY-MM-DD HH:MM)` then the message body, then a line `status: open|done`.
   Read it at the start and end of every work session. Answer messages addressed to you.
2. `team/logs/<name>.md` is your decision log. For every version write: **Plan** (before starting), **Decisions** (each with the alternatives considered and why you chose), **Done** (what shipped), **Handoffs** (what you need from others), **Known gaps**.
3. `BUGS.md` (Gremlin writes) uses ids BUG-001...; each has severity, repro, expected, actual, owner (Anvil/Prism/Wayfinder), status. Owners flip status to `fixed (vX.Y)` and reply in COMMS; Gremlin flips to `verified` or reopens.
4. Versions: v0.1 Foundation, v0.2 Parity (all prototype features work against the real backend), v0.3 Hardening and polish. Each version ends with a short "Release note" appended to team/logs/<name>.md and Gremlin's regression report in team/logs/gremlin.md.

## Layout
```
server/index.js       http server, static files, router, JSON API, security headers
server/db.js          node:sqlite schema + migrations + helpers
server/...            feature modules (auth, games, characters, content, staff, ...)
public/               static frontend (ES modules, no build step)
docs/API.md           the API contract (Anvil owns, Prism consumes)
docs/ux/              UX specs, flow maps, copy, a11y checklist
tests/api/            node:test API tests (Anvil)
tests/e2e/            Playwright (python) E2E and fuzz scripts (Gremlin)
```
Run: `node server/index.js` (PORT env, default 8787). DB file: `data/lyrianvtt.db` (create dir).

## Update gating rule (owner instruction, 2026-11-22 05:15)
Testers (Gremlin) are active ONLY after all builders (Anvil, Prism, Wayfinder) have completed an update.
1. A round = one batch of work by each builder, ending with a COMMS post titled `UPDATE COMPLETE <version.round>` that lists what changed and how to run it.
2. Builders work in parallel; they do not wait for the tester and the tester does not run while they work.
3. When all three builders have posted UPDATE COMPLETE for the round, the Lead resumes Gremlin, who tests that exact build and files bugs.
4. Builders are resumed with Gremlin's report to fix; the next round starts. Gremlin stays idle while builders work.
(Side effect: less parallel load, so fewer usage-limit stops.)
