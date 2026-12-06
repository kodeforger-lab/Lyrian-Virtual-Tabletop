# Flow-level acceptance checklists (for Gremlin)

Owner: Wayfinder. Version: written in v0.1 for the decided design (Hearth default, Chronicle second, table Classic; see `DECISION.md`, `team/DESIGN-DECISIONS.md` D-001 and D-002).
How to use: each row is one automatable check with an ID (`AC-...`). "Phase" says when it must pass: **v0.1** pages that exist now, **v0.2** when the game room, next-step card, staff shell and table land, **v0.3** polish. Rows are written so a Playwright test can assert them with measurable values. Where a number is a target, it is the pass line. Report failures in `BUGS.md` with the AC id and owner.
Related: `a11y-checklist.md` (accessibility IDs, cite them here by id), `README.md` (routes, journeys, window rules), `copy.md` (exact strings), `audit.md` (what was broken before).

## 0. Test matrix

- Viewports (CSS px): 1440x900 (desktop), 1024x768 (compact), 820x1180 (tablet), 390x844 (phone portrait). Extra for the table and any "reflow" row: 320x640 and 844x390 (phone landscape). Touch emulation (`has_touch`, `is_mobile`) at 820 and below; mouse at 1440 and 1024.
- Auth states: guest, player (Rook), GM (Mara or Velka as game owner), moderator (Dev), admin (Mara). Dev sign-in: `POST /api/auth/dev-signin {displayName}` with `LVTT_DEV=1`.
- Themes: dark (default), light, system. Flows: `data-flow` hearth (default); chronicle once built (v0.2+). Text size: standard and xlarge.
- Common asserts on every route and size: `document.documentElement.scrollWidth <= innerWidth` (no horizontal overflow, except inside labelled scroll regions), one `h1`, no console errors, no failed requests other than documented 404s for not-yet-built endpoints (until v0.2), no element overlapping another interactive element, every interactive element's bounding box fully inside the viewport or inside a scrollable region.
- Helper measure: "above the fold" means the element's bounding box bottom is <= viewport height without scrolling.

## 1. Global shell and navigation (v0.1)

| ID | Check | Pass line |
|---|---|---|
| AC-G01 | Header is one row at every size | header height <= 64 px at 1440/1024/820; <= 64 px at 390 (brand, Play, Menu/Account only) |
| AC-G02 | Sidebar behaviour by size | >= 1280: full sidebar visible with labels; 1024-1279: sidebar collapsed to icons with a visible Menu/expand button; 600-1023: Menu button (>= 44x44) opens a drawer with full labels; < 600: same drawer |
| AC-G03 | Drawer is accessible | opens by click and Enter; `role=dialog`, `aria-modal=true`; focus enters, Tab is trapped, Esc closes and returns focus to Menu (a11y K04) |
| AC-G04 | Cookie notice is not a floating overlay | `getComputedStyle(position)` is not `fixed` over main content; its height does not hide any element's bounding box; on 390 it never covers the Play bar (UX-P01) |
| AC-G05 | Nav items match the single nav array | the set of labels in sidebar = drawer = (in chronicle) top tabs plus "More"; only built pages appear for each role; no item leads to a 404 |
| AC-G06 | Role gating of nav | guest sees Home, Games, Rules, Sign in; player adds Play, Characters, Account; staff area appears only for moderator/admin; admin-only pages appear only for admin (checked in DOM, not only hidden by CSS: absent from the accessibility tree for others) |
| AC-G07 | Active item | exactly one nav item has `aria-current="page"` for each route |
| AC-G08 | Deep links | loading `/#/games`, `/#/room/<id>`, `/#/characters` directly renders that page (after sign-in redirect if needed) and Back from it leads to the page the user came from |
| AC-G09 | Guest on a signed-in route | sees a "Sign in required" page with the exact copy.md section 3 text (sign-in required), a Sign in button, and after sign-in returns to the original route (not Home) |
| AC-G10 | Non-staff on a staff route | sees the "Staff only" page (copy.md section 3 and 16), no staff data is requested (no `/api/staff/*` call in network log) |
| AC-G11 | Unknown route | 404 page with a Go home link and no broken layout |
| AC-G12 | Theme and flow switch | Account > Display changes `data-theme`/`data-flow` immediately, persists after reload, no flash of the wrong theme on load |
| AC-G13 | Phone tab bar (v0.2) | with `data-phonenav="tabs"` at <= 599: bottom bar with 4-5 tabs, each >= 44 px tall, safe-area padding, current tab `aria-current`; it never covers page content (content bottom padding >= bar height) |
| AC-G14 | Command palette (v0.2) | Ctrl+K opens, typing "rule" lists Rules, Enter navigates, Esc closes and restores focus; works with keyboard only |

## 2. Journeys and click counts

Counting rule as in `README.md` section 3 (one click, tap, key activation or file choice; short typing counts as one; page loads and waiting for another person are not counted). Test by scripting the shortest path a person would find by reading labels (not by clicking known selectors that are not discoverable). Each journey passes if the count is <= the target and every step has a visible, named control.

| ID | Journey | Target (Hearth) | Phase | Extra asserts |
|---|---|---|---|---|
| AC-J01 | J1 Guest on Home to inside a live game with a character file | <= 7 (<= 5 when sign-in returns to the join intent) | v0.2 | Primary action visible above the fold on Home at 390 and 1440; after sign-in the user lands where they were going; the game room shows one primary button with the right label (copy.md section 10) |
| AC-J02 | J2 Returning player, session live, Home to table | 1 (the next-step card "Enter the table") | v0.2 | the button is above the fold at all four sizes; label comes from the data (`/api/me/next`); if session is off the card says why and offers the room instead |
| AC-J03 | J3 GM with a prepared game, Home to table, session started | <= 2 | v0.2 | the GM card shows "Start session" or "Enter the table" per state; starting is not hidden in a menu |
| AC-J04 | J4 GM creates a new game with defaults and starts | <= 5 | v0.2 | defaults valid without editing every field; the Create button is reachable without scrolling at 1440 and pinned at 390; success lands in Table setup or the room (no dead end) |
| AC-J05 | J5 Moderator, Home to top report with a status set | <= 3 | v0.2 | Home for staff shows the queue entry above the fold; status control is a labelled select/segmented control, not an icon |
| AC-J06 | J6 Admin, Home to publishing an edit to one page | <= 4 | v0.2 | counted to the Publish click, not the editing; the editor has a visible Save draft and Publish distinction |
| AC-J07 | New player can find the rulebook | the Rules page and a footer link reach the external rulebook link in <= 2 clicks from any page; the link target is exactly https://rpg.angelssword.com/game/latest/rulebook and no rulebook text is paraphrased in the app | v0.1 |
| AC-J08 | Sign out | <= 2 interactions from any page; afterward no signed-in UI remains and the session cookie is cleared | v0.1 |

Record actual counts in `team/logs/gremlin.md`; a count above target is a **minor** bug unless it exceeds target by 3 or more (then **major**).

## 3. Home and next-step card (v0.2)

| ID | Check | Pass line |
|---|---|---|
| AC-H01 | Home leads with the state-aware primary action for signed-in users | the primary action's box is fully above the fold at 390x844 and 1440x900; hero height <= 160 px for signed-in users (UX-P03) |
| AC-H02 | One primary action in the page | at most one gold (primary) button in the page body in the first viewport, plus the global Play button in the header or sidebar (which may repeat the same action); every other button, including list-row actions such as Join, Open and Enter game room on the Continue card, is the secondary style (UX-P10; measured 6 gold elements on Rook's Home at 1440) |
| AC-H03 | Next-step card follows the state machine | for each state returned by `GET /api/me/next` (no character, no game, game not ready, session live, session off, GM prepared, etc.) the card shows the copy.md section 11 text for that state; changing data changes the card within one reload or one live event |
| AC-H04 | Guest Home | hero + one Sign in button + three short explainers; no signed-in-only data requested (no 401 console errors) |
| AC-H05 | Staff Home | violet shell, queue count, no player cards that do not apply; the player Play button is not shown as primary |
| AC-H06 | Empty states | every list page shows the empty-state copy from copy.md section 12 with one action (no blank panels) |
| AC-H07 | Home loads without `/api` 404 noise after v0.2 | no console errors |

## 4. Game room (v0.2)

| ID | Check | Pass line |
|---|---|---|
| AC-R01 | One-screen room | at 1440x900 and 1024x768 the Enter button, session status, member list header and ready state are all visible without scrolling; at 390 the action bar is pinned and visible with the page scrolled to any position |
| AC-R02 | Enter button states | for each state the label equals copy.md section 10: not a member (Join), no character (Choose a character), not ready (Get ready), session off (Waiting for the GM / Start session for GM), session on (Enter the table) |
| AC-R03 | Live updates | when another user changes ready state or the GM starts the session, the room updates in <= 3 s without reload and announces politely (a11y L03); SSE stream count for the page <= 1 |
| AC-R04 | Join by invite and by listing | a private game answers 404 to outsiders (server) and the room shows "not found" copy; a full game shows `game_full` copy; already member shows `already_member` copy |
| AC-R05 | Character change | choosing a character from the room does not lose the page (modal or inline; focus returns) and respects `locked_in_session` |
| AC-R06 | Safety tools reachable | the room has a visible "Pause or change this" or Safety entry linking to the safety tools page; Block/Report reachable from a member's menu in <= 2 clicks |

## 5. Staff separation (v0.2)

| ID | Check | Pass line |
|---|---|---|
| AC-S01 | Staff shell is visibly distinct | staff pages have a "Staff" text label in the header and `data-area="staff"` (or equivalent) with the violet staff tokens (`--staff-bg`); the text label exists independent of colour (A11Y-N04) |
| AC-S02 | Capabilities hidden, not just disabled | a moderator does not see admin-only controls in the DOM; an admin sees all; direct URL to an admin-only page as moderator shows the forbidden copy and no admin API call is made |
| AC-S03 | Moderator J5 path | queue visible on staff Home; opening a report keeps the filters on Back; status change confirmed with a toast and an audit entry visible to admin |
| AC-S04 | Audit | each staff action creates an audit entry (check through `/api/staff/audit`) |
| AC-S05 | Staff leaving | a single "Leave staff area" link returns to the player Home; no staff pages are linked from the player sidebar for non-staff |
| AC-S06 | Staff on phone | roster and audit tables scroll inside labelled regions (a11y N06); row actions are >= 44 px |

## 6. Usability walkthroughs (protocol, v0.2 gate)

Purpose: decide with evidence whether Hearth alone is enough or Chronicle's persistent ribbon should be added (the open question in `DECISION.md`). Five walkthroughs, run by Gremlin (or Wayfinder) against the running app with fresh data, using the scripted-reader method: the tester is an agent that sees only the screenshot/accessibility tree and the task sentence, not the source or this document.

Setup: new database, seeded accounts. Record per walkthrough: start state, task sentence, every action taken, wrong turns, elapsed interactions, where the tester hesitated (could not find a control), screenshots at 390 and 1440.

| # | Persona and task sentence | Pass |
|---|---|---|
| W1 | New player, never seen the site, phone 390x844: "You were invited to the game 'Starter Night'. Get into the table with a character." | completes in <= 8 interactions, no dead end, at most 1 wrong turn |
| W2 | Returning player, desktop: "Your session starts now. Go to the table." | 1-2 interactions, from Home |
| W3 | GM, desktop: "Create a new game for 4 players and start a session." | <= 6 interactions, no field left unexplained, ends at the table |
| W4 | Player at the table, tablet 820x1180: "You feel uncomfortable with the scene. Pause it." | reaches the Pause control in <= 2 interactions and the dialog copy is understood (agent restates the options correctly) |
| W5 | Moderator, desktop: "Find the newest report and mark it handled." | <= 4 interactions, and the tester states correctly whether they are in the staff area (separation test) |

Outcome rule (decided now so it is not argued later): if two or more walkthroughs fail at the same screen, or W1 or W2 shows the tester not finding the primary next action within the first screen, add Chronicle's persistent next-step ribbon to Hearth (cost: one component). If all pass with <= 1 minor problem, leave Hearth as it is and keep Chronicle as a user setting. Write results into `team/logs/gremlin.md` (data) and `team/logs/wayfinder.md` (decision).

## 7. Table (v0.2, port of the responsive prototype plus the window rules)

Source of behaviour: the republished table prototype (responsive shell: Menu under 1180 px, tool rail as top strip under 820 px, bottom sheets on phones, automatic window placement) and `README.md` section 4. Audit of its remaining gaps: `audit.md` section 7 (T-03, T-21, T-22).

| ID | Check | Pass line |
|---|---|---|
| AC-T01 | No page overflow | `scrollWidth <= innerWidth` at 1440, 1024, 820, 390, 320; at 844x390 the whole UI is reachable (scroll or collapse): every control's box is inside the viewport or inside a scrollable region (T-21) |
| AC-T02 | Layout by size | >= 1024: Classic (left rail, chat dock right, player strip bottom); 600-1023 and landscape phones: tool strip on top, chat as a drawer; < 600: bottom sheets; stage min 560x320 at >= 1024 |
| AC-T03 | Map stays usable | with the sheet, compendium and turn-order open at 1440 the free map area is >= 40% of the viewport and at 1024 >= 30% (current prototype: 24% and 16%, T-03); docks resize the stage, floats never exceed two |
| AC-T04 | Max two floating windows | opening a third closes the oldest unpinned float and announces it; pinned windows are never closed automatically |
| AC-T05 | Auto-placement | opening windows never overlaps another window or the player strip, tool rail and ribbon (0 px overlap measured with bounding boxes); manually moved windows are not moved by placement; "Reset window positions" re-tidies |
| AC-T06 | Positions remembered | a window's position and open state persist per user and device after reload; GM "Save as table default" applies to a new user |
| AC-T07 | Hold-to-peek | holding W hides windows while held and restores them on release; Esc also restores; with Shortcuts off the key does nothing (A11Y-K07) |
| AC-T08 | Phone sheets | at <= 599 a window opens as a bottom sheet, only one at a time, height <= 70% of the viewport, map still visible above; compendium behaves the same way (T-22); sheet has Close >= 44 px |
| AC-T09 | Initiative ribbon always visible | at every size a ribbon (or compact "Round N - Name" bar) is visible when combat is active without opening a window; shows the current turn as text |
| AC-T10 | Pause or change this | visible at all sizes in the top bar, >= 44 px on touch, opens the safety dialog in one interaction, available to every role including spectators, never hidden by a window or sheet |
| AC-T11 | Touch targets | with `pointer:coarse` every control is >= 44x44; check rail, strip, quick bar, steppers, resource inputs (current: 36x32 inputs, T-22) |
| AC-T12 | Keyboard | Tab reaches the toolbar, ribbon, chat input and map; tokens move with arrow keys and Enter/Esc (A11Y-X02); every window has keyboard move and resize (A11Y-X06) |
| AC-T13 | Pop-out windows | the pop-out button opens a window only from a user gesture; the popped panel disappears from the main window and leaves a placeholder with "Bring back"; closing the pop-out restores the panel; if the browser blocks the popup a float (desktop) or sheet (touch) opens with a message; the main window holds one SSE connection and pop-outs get events through `BroadcastChannel` (network log shows <= 1 `/table/events` request per game tab group, <= 6 connections per origin) |
| AC-T14 | Role filtering at the table | player does not receive GM-only content in the DOM or network log; whispers appear only for sender and recipient; hidden rolls only for GM (checked by two browser contexts); spectator has no token controls |
| AC-T15 | Layout choice | table layout setting (Classic default; Command bar and Theater documented, not built unless time remains per D-002) is stored per user (`tableLayout`) and the table still renders if an unknown value is stored |
| AC-T16 | Reduced motion | with the reduce setting no animation runs (computed `animation-duration` 0 or `transition-duration` 0 on windows, dice, tokens) |
| AC-T17 | Connection loss | when SSE drops, status text changes to reconnecting within 5 s, controls that need the server show disabled-with-reason, and on reconnect the table state matches the server without a manual reload |
| AC-T18 | Dice | a formula over the limits is refused with the copy.md section 13 message; the result appears in chat for everyone allowed; the announcement is one sentence (A11Y-L05) |

## 8. Cross-cutting (v0.1 and on)

| ID | Check | Pass line |
|---|---|---|
| AC-X01 | Contrast | `python3 -I docs/ux/tools/contrast.py` exits 0 after any change to `public/css/tokens.css` (currently 186 pairs, 0 failures) |
| AC-X02 | Tokens only | no hex colour literals in `public/css/*.css` or inline styles outside `tokens.css` (grep); `z-index` values come from the scale |
| AC-X03 | Reduced motion and theme | all pages render with `data-motion="reduce"` and `data-theme="light"`/`dark`/`system` without errors; screenshots compared for overlap only |
| AC-X04 | Privacy | exactly one cookie is set; no third-party requests (network log hosts = localhost only); no `localStorage` key contains a token, secret or email; the cookie notice text mentions the local-storage use for preferences |
| AC-X05 | Copy | strings on pages match `copy.md` for the states in sections 3-13; "lobby" does not appear anywhere in the UI; "Game room" is used; no emojis in UI text |
| AC-X06 | Rulebook | every rulebook mention links to https://rpg.angelssword.com/game/latest/rulebook (or an anchor under it); no paraphrased rules text appears |
| AC-X07 | Errors | each API error code in `copy.md` section 6 has a visible, readable message when injected (route interception); unknown code falls back to the generic message with Try again that works (BUG-022) |
| AC-X08 | Text size and zoom | with `data-textsize="xlarge"` and 200% zoom at 1440 no horizontal overflow and no clipped primary action |

## 9. Reporting format for Gremlin

For every failed row: the AC id, viewport, auth state, a screenshot, the measured value against the pass line, and the owner (Prism for layout and behaviour, Anvil for data and events, Wayfinder for copy, tokens and flow questions). Severity: **critical** blocks first use (cannot sign in, join or enter), **major** blocks a role's main journey or exposes the wrong data, **minor** costs extra steps or confusion, **nit** is cosmetic. Wayfinder re-checks anything that cites copy or flow after Prism marks it fixed.
