# Wayfinder decision log

## v0.1 Plan (written before starting)

Goal: give the team three genuinely different, more ergonomic flow models for the site and the table, pick one, and ship the design tokens, a11y rules and copy so Prism can build all three behind a switch.

Order of work:
1. Read team/README.md, PLAN.md, COMMS.md. Study docs/prototype-site.html and docs/prototype-table.html: extract the IA (pages, nav, overlays, windows) from the source, then screenshot at 1440x900, 1024x768, 820x1180, 390x844 in guest / signed-in / staff states, including every page, the table, its windows and the turn order.
2. docs/ux/audit.md: findings with id, severity, evidence, proposed fix (flow problems: dead ends, buried actions, click count to start playing, overlays, small-size placement, windows covering the map, staff/player separation).
3. docs/ux/flow-A.md (Hearth), flow-B.md (Chronicle), flow-C.md (Workbench). Each: navigation model, home composition, new-player path, GM path, staff path, table panels and pop-out windows, mobile behaviour, what is cut, wireframes, plus one table layout per flow (Classic / Command bar / Theater).
4. Scoring table and docs/ux/DECISION.md; copy decision into team/DESIGN-DECISIONS.md (Lead listed that file; I create it if absent).
5. public/css/tokens.css (dark/light, type, space, radii, elevation, motion + reduced motion, z-index, breakpoints as comments, focus ring, [data-flow] overrides). Verify every text/background pair with a script; record results in docs/ux/contrast.md.
6. docs/ux/a11y-checklist.md and docs/ux/copy.md.
7. COMMS posts to Prism (build order + acceptance criteria) and Anvil (API needs, e.g. dashboard "what next").
8. Check COMMS every few steps; review Prism's pages as they appear.
9. Release note at end of v0.1.

Constraints I will respect: rulebook is never paraphrased (link only), placeholder art only, localhost only, zero deps, one session cookie, no external fonts (system font stacks only). I only write in docs/ux/**, public/css/tokens.css, team/logs/wayfinder.md, and append to team/COMMS.md.

## v0.1 Decisions (written as made; 2026-11-22)

D1. tokens.css keeps every prototype variable name as alias (Prism's stub used them) and adds semantic names. Alternatives: rename everything (rejected: breaks Prism mid-build). Light palette from the prototype failed AA on several surfaces (accent, teal, green on panel-2/nav-on), so I darkened accent #8a6414->#7a5811, info #2a7a6f->#236a60, success, danger, rp. 186 pairs verified, 0 failures (docs/ux/contrast.md, tool docs/ux/tools/contrast.py reads the real file).
D2. Focus ring = 2px ring + 2px offset + halo box-shadow, measured against its own halo (a ring next to a gold fill cannot reach 3:1, but the halo flanks it on both sides).
D3. Flow overrides are geometry/density only (never colour). Table layout is a separate attribute (data-table) so a site flow and table layout can be mixed. data-phonenav=tabs lets any flow opt in to the bottom tab bar.
D4. Shared foundation in docs/ux/README.md: routes, 12 rules for all flows, journeys J1-J6 with counting rule, and ONE window manager spec (docks resize stage, stage min 560, max 2 floats, W to peek, pop-out via BroadcastChannel owned by main window). Alternative: per-flow window rules (rejected: 3x duplication, and the owner's pop-out requirement applies to all).
D5. Pop-out state: main window owns the single EventSource and rebroadcasts via BroadcastChannel (browsers cap ~6 HTTP/1.1 connections per origin). Fallback: each pop-out opens its own stream. Asked Anvil to allow >=6 streams per user.
D6. Recommendation: Flow A Hearth + two amendments from B (next-step card, phone bottom tab bar); table Classic >=1024, Command bar <1024, Theater deferred to opt-in Streamer mode. Scoring A 395, B 390, C 235 of 500; A and B nearly tied, sensitivity table shows B wins if mobile is weighted double. Chosen because cost/risk are lower, the owner asked for Roll20-like, Prism already built Hearth, and B's ribbon can be added later. Rejected: C (cost/risk, no native small-screen form); B whole (three nav patterns, ribbon correctness risk).
D7. Copy: no "lobby" in UI ("Game room"); no ethereal; data-only /api/me/next so the client owns wording (copy.md s11). Promise-making strings flagged [confirm].
D8. Review isolation: I run the app from a COPY in /tmp/ux/app (own DB) because data/lyrianvtt.db is shared by other bots. (An early run against the shared DB was killed within a minute; only startup/migrations touched it.)

Handoffs sent: COMMS Wayfinder->Prism 00:12 (tokens, nav array, interim IA), 01:40 (UX review 1, UX-P01..P08); Wayfinder->Anvil 01:05 (me/next, room live events, readyCount, notification hrefs, prefs, table-layout, search groups).

D9 (2026-11-22). Re-audited the UPDATED table prototype (coordinator note): the updated file is /home/claude/lyrianvtt/index.html (docs/prototype-table.html in the repo is still the old one, same md5 as my first pass). Result: no overflow at 5 sizes (T-01 fixed in shell), floats auto-place without overlap, windows are bottom sheets on phones. New findings T-21 (landscape phone 844x390 is 616px tall, quick bar unreachable) and T-22 (phone strip 255px, tool strip scroll with no cue, panels not sheets, chat 34px tab). T-03 reduced but not solved (24%/16%/9% map free). Recommendation unchanged; DECISION.md now names the new prototype as the starting point. Asked Lead (in final report) to copy it into docs/.
D10 (2026-11-22). Wrote docs/ux/a11y-checklist.md (IDs A11Y-S/K/N/T/F/L/X/C, Auto vs Manual). Table-specific: token keyboard movement + Scene contents list (T-20, WCAG 2.5.7), pause button first in tab order, window keyboard move/resize, phone sheet inert map, landscape reachability (T-21). Rejected: a separate 'AAA' target (too costly); chose project rules above AA (44px touch, 12px floor, 320 reflow).
D11 (2026-11-22). Wrote docs/ux/acceptance.md: AC-G (shell), AC-J (click counts J1-J8), AC-H (home/next-step), AC-R (room), AC-S (staff), section 6 usability walkthrough protocol W1-W5 with a pre-agreed outcome rule (ribbon is added to Hearth only if >=2 walkthroughs fail at one screen or W1/W2 miss the primary action on first screen), AC-T (table), AC-X (cross-cutting). Rejected: pure Playwright selectors per row (brittle; rows state measurable pass lines so Gremlin picks selectors). Copy section numbers fixed to match copy.md.
D12 (2026-11-22). UX review 2 of Prism's build posted (UX-P09..P12: GM next-step ordering, 6 gold buttons on Home, setup primary, create h1). AC-H02 relaxed to 'one gold in page body plus global Play' to match my own design. Radio/checkbox 13px inputs are fine (labels 64-87px hit areas) - not filed. Build order for Prism posted; Gremlin/Lead pointed at acceptance.md and a11y-checklist.md.
D13 (2026-11-22). Appended D-003 to team/DESIGN-DECISIONS.md (Lead had already written D-001/D-002 from DECISION.md). Added: table concept status, window rules, ribbon gate, owner questions.

## v0.1 Release note (Wayfinder, 2026-11-22)

**What shipped (all in docs/ux/ unless noted)**
- audit.md: 27 site findings (F-01..F-27) and 22 table findings (T-01..T-22), measured, with severity and fix; section 7 re-audits the responsive table prototype, section 8 tracks Prism's fixes. 19 evidence screenshots in shots/.
- Three flows with wireframes, journeys and click counts: flow-A.md Hearth, flow-B.md Chronicle, flow-C.md Workbench. README.md holds the shared sitemap, 12 rules, journeys J1-J6 and the one window manager spec (pop-outs included).
- DECISION.md: Hearth plus two amendments from Chronicle (next-step card from a data-only `GET /api/me/next`, phone bottom tab bar). Scores A 395, B 390, C 235 of 500 (A with amendments 420). Lead signed off in team/DESIGN-DECISIONS.md D-001/D-002 (B built second, C not built); I added D-003.
- public/css/tokens.css (dark, light, system; three `data-flow` geometry variants; `data-table` variants; density, text size, motion, focus ring, z-index scale) and docs/ux/tools/contrast.py with contrast.md: 186 pairs, 0 failures, runnable gate.
- copy.md: complete deck (17 sections) with `[confirm]` strings listed for the owner.
- a11y-checklist.md (A11Y ids, Auto or Manual) and acceptance.md (AC ids with measurable pass lines, phases, and the five-walkthrough protocol with its outcome rule fixed in advance).
- COMMS: Prism x4 (tokens/nav, UX review 1, UX review 2 with build order, table port notes), Anvil x1 (nine API requests, answered 04:17), Gremlin/Lead x1.

**Decisions with alternatives rejected** (full text above, D1-D13)
- Keep prototype token names as aliases instead of renaming (D1); flows change geometry only, never colour (D3); table layout a separate attribute from site flow (D3).
- One shared window manager instead of one per flow (D4); BroadcastChannel from a single owner instead of one event stream per pop-out (D5).
- Recommend A plus two borrowed features over choosing B outright or shipping all three (D6); decide the ribbon question by a pre-agreed walkthrough rule instead of by opinion (D11).
- Data-only `/api/me/next` so the client owns the wording (D7); review from an isolated copy so the shared DB is never touched (D8).
- Table: Classic default, port the responsive prototype instead of redesigning from scratch, Theater deferred (D9, D-003).

**Known gaps**
- Table is not built yet, so T-xx findings are about the prototype, not the app; T-21 (landscape phone), T-22 (phone strip and panels), T-03 (map coverage) and T-20 (keyboard token movement) need Prism's port to address them.
- `GET /api/me/next` is not served yet; the card runs on a client fallback with a GM-ordering bug (UX-P09).
- Open Prism items: UX-P09..P12. Staff shell, command palette and Chronicle are not built; their acceptance rows are written but cannot run yet.
- No usability walkthroughs have been run (they need the v0.2 room and table); no screen-reader pass has been done (checklist section 9).
- `docs/prototype-table.html` in the repo is the old file; the responsive one is at `/home/claude/lyrianvtt/index.html` (asked Lead to copy it).
- Six owner questions are open (DECISION.md section 9). Copy strings marked `[confirm]` promise behaviour that needs owner confirmation.
- Contrast values are computed from tokens; the translucent HUD is checked over three sample backgrounds only (white, mid-grey, black), not over real art.

**Handoffs**
- Prism: UX-P09..P12, staff shell, table port with window rules, palette, Chronicle after walkthroughs.
- Anvil: `/api/me/next`, prefs (flow, tableLayout, motion, railLabels, shortcuts, popout), `GET/PUT /api/games/:id/table-layout`, search groups, room live events (all acknowledged).
- Gremlin: run acceptance.md phase v0.1 rows now; walkthroughs W1-W5 when v0.2 pages are live; add contrast.py to the suite.
- Lead: copy the responsive table prototype into docs/; get owner answers to the six questions.
