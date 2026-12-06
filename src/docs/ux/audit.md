# UX audit of the prototypes (v0.1)

Owner: Wayfinder. Subject: `docs/prototype-site.html` (site) and `docs/prototype-table.html` (game table).
Status: v0.1 baseline, written 2026-11-22. Re-audited against the built app in v0.2 and v0.3 (section 6 tracks that).

## 1. Method

- Opened both prototypes in Chromium (Playwright, `/usr/bin/google-chrome`, no sandbox) at **1440x900, 1024x768, 820x1180 and 390x844**.
- Site states: guest, signed in as player, signed in as GM (game room view), staff Admin, staff Moderator. Every page in the prototype's page list was opened at every size (home, games, game room, table setup, characters, sheet, create, rulebook, compendium, homebrew, friends, account, staff with its tabs, help, search), plus the account menu, notifications menu, report dialog, stop-session dialog and the staff web editor.
- Table states: Player, GM, Spectator. Rail, docked sheet, turn order, compendium panel, GM Controls, Scenes panel, Layout popover, at all four sizes.
- Numbers below were measured in the DOM (element rectangles, scroll widths, font sizes), not eyeballed.
- Screenshots used as evidence are in `docs/ux/shots/` (named `proto-*`). Source line references are to the prototype HTML's inline script.
- Not audited: anything behind real data, audio, drag behaviour on a touch device (no touch hardware here), real screen reader output. Those move to the v0.2 walkthroughs (`docs/ux/acceptance.md`).

Severity scale: **Critical** blocks a core task for a whole class of users. **High** slows or derails a core task. **Medium** causes friction or confusion. **Low** polish.
"Cured by" says which flow concept (A Hearth, B Chronicle, C Workbench) fixes the finding structurally. "All" means it is a rule for every flow, not a design choice.

## 2. Findings at a glance

| ID | Sev | Area | Finding | Cured by |
|---|---|---|---|---|
| T-01 | Critical (old) / **fixed in shell** | Table | Original prototype overflowed below ~1100 px (map 934 px on a 390 px phone, chat off-screen). The updated prototype (`/home/claude/lyrianvtt/index.html`) has no horizontal overflow at 1440, 1024, 820, 390; residual problems are T-21 and T-22 | All (responsive table layouts) |
| F-01 | High | Site | "I am ready" / "Enter game" is below the fold at every size except 820x1180 (y=950 on a 900 px screen; y=1211 on a phone) | All |
| F-02 | High | Site | Cookie notice floats over content and controls and reserves no space | All |
| F-03 | High | Site | Phone header is 153 px of 844 (three rows) and the nav is clipped with no scroll cue | A drawer, B tab bar |
| F-04 | High | Site | A guest opening a member route sees Home under the wrong URL, with no explanation and no return after sign-in | All |
| F-05 | High | Site | Guest to first game is about 10 interactions over 6 page loads; returning player needs 3 to 4 | A card, B ribbon, C restore |
| T-02 | High | Table | Turn order is behind a rail icon and opens as a window over the map; only a small pill is always visible | All (initiative ribbon) |
| T-03 | High (partly fixed) | Table | Panels and windows still stack on the map. Updated prototype auto-places floats so they no longer overlap each other (0 px overlap measured), but with three open only 24% of the map is uncovered at 1440x900, 16% at 1024x768 and 9% at 844x390 | All (dock rules) |
| T-04 | High | Table | The docked sheet floats over the map instead of resizing the stage | All |
| T-05 | High | Table | GM Controls opens as a 370 px window in the middle of the map, with 8 tabs in two rows | C pop-out, all dock |
| T-07 | High | Table | 15 icon-only rail buttons identified by hover tooltips only; tools, panels, windows and a destructive "trash" look identical | All (labelled rail) |
| T-08 | High | Table | Touch targets: rail buttons 42x42, resource +/- buttons 78x18 | All |
| T-21 | High | Table (new) | Landscape phone (844x390): the app is 616 px tall in a 390 px viewport; the quick bar is below the fold and the body is `overflow:hidden`, so it cannot be reached | All |
| T-22 | Medium | Table (new) | Phone portrait: player strip is 255 px (30% of 844) and leaves a 439 px map; the tool strip scrolls (582 of 390 px, 11 icons, no scroll cue); chat is a 34 px edge tab; Compendium panel still covers 300 px of the map instead of being a bottom sheet; typed-number inputs are 36x32 | All |
| T-20 | High | Table | Tokens are not keyboard reachable (0 focusable) and windows cannot be moved by keyboard: dragging is the only way | All |
| F-06 | Medium | Site | "Play" button label never changes and goes to the room, not the table | A, B |
| F-07 | Medium | Site | Dead ends: "No game open", "No character open", "Table setup is for the GM ... switch the prototype bar", "Arrives in milestone 8" | All |
| F-09 | Medium | Site | Game room is one 2,900 px page (4,400 px on a phone) mixing roster, controls, journals, board, schedule, safety | All (one-screen room) |
| F-10 | Medium | Site | "Arrange this page" bar on room and setup, "Edit this page" on every page for staff: permanent noise | A, B |
| F-11 | Medium | Site | "Sound on" pill takes permanent header space for a rarely used setting | A, B |
| F-12 | Medium | Site | Notifications open a popover whose rows have no links or actions | All |
| F-13 | Medium | Site | Signed-in Home spends 325 px (36%) on a decorative slot before the "continue" card | A, B |
| F-15 | Medium | Staff | 13 flat tabs wrap to two rows; Moderators see Admin-only tabs (tagged, buttons greyed); staff area looks like the player site | All (staff shell) |
| F-17 | Medium | Site | Theme and text size do not carry to the table ("it is a separate page") | All |
| F-18 | Medium | Site | Account page repeats storage in two cards; export and delete sit side by side | All |
| F-23 | Medium | Site | Search is an icon that opens a page; no shortcut | A |
| F-25 | Medium | Site | Characters and Games are disconnected: you pick the character inside the room through a select | A, B |
| F-27 | Medium | Site | Table opens in a new browser tab and "Back to lobby" opens yet another page | All |
| T-06 | Medium | Table | GM scene planner strip takes 140-150 px of height permanently (map is 330 px tall at 1024x768) | All (collapsible strip) |
| T-10 | Medium | Table | Layout popover has six independent knobs | All (three presets) |
| T-12 | Medium | Table | GM session controls auto-hide with no visible hint | All |
| T-13 | Medium | Table | No "Pause or change this" control at the table; it exists only in the game room | All |
| T-14 | Medium | Table | Collapsed chat is a 34 px edge tab; on narrow screens it is the only access and it is off-screen | All |
| T-19 | Medium | Table | Player strip: 5 bars plus abilities overflow horizontally at 1024 and below | All |
| T-09 | Medium | Table | 22 text nodes at 11 px (chips, bar labels) | All (12 px floor) |
| F-19 | Medium | Site | 84 of 86 controls are shorter than 44 px (36-38 px pills) | All |
| F-16 | Low | Staff | Staff tables clip their action buttons at 390 ("Ed", "Re") | All |
| F-14 | Low | Site | Placeholder label ("MEDIA SLOT ...") collides with the hero eyebrow text | Prism |
| F-20 | Low | Site | No skip link in the prototype (the built app has one) | done in build |
| F-21 | Low | Site | Google Fonts loaded at runtime, forbidden by the project constraints | done (system fonts) |
| F-22 | Low | Site | `--fade:var(--fade)` in the site CSS refers to itself and is invalid | fixed in tokens.css |
| F-26 | Low | Site | Mixed vocabulary: Game room / lobby / table; Enter game / Enter game room / Go to the table / Watch the table | copy.md section 1 |
| T-11 | Low | Table | "Back to lobby" is an external link; no confirm for the GM with a running session | All |
| T-16 | Low | Table | Hint pill sits permanently over the map bottom edge and is clipped at 390 | All |

## 3. Measurements

| Measure | Value | Where |
|---|---|---|
| Table document width vs viewport | 1163 vs 1024; 1028 vs 820; 1028 vs 390 | `scrollWidth` of the table page |
| Table map width on a 390 px phone | 934 px (starts at x=60) | `#mapwrap` |
| Table chat position at 820 and 390 | left=994, width 34: off-screen | `#chat` |
| Map uncovered with sheet + order + compendium open (1440x900) | 32% | 8 px grid sample of the stage |
| Table rail button size | 42x42 | `.ib` |
| Table resource +/- button size | 78x18 | `#strip button` |
| Table text at 11 px | 22 nodes | computed font-size |
| Table tokens that can take keyboard focus | 0 | `svg.map` |
| Site controls shorter than 44 px | 84 of 86 | pills are 36-38 px tall |
| Site header height at 1440 / 390 | 59 px / 153 px | `#top` |
| Site nav width needed vs available at 390 | 679 px vs 362 px | `.navs` |
| Home hero slot height at 1440 | 325 px (36% of the viewport) | signed in |
| "Continue your last game" card top at 1440 | y = 495 | signed in |
| "I am ready" button top (viewport 1440x900 / 1024x768 / 820x1180 / 390x844) | 950 / 1035 / 975 / 1211 | game room, player |
| Game room content height (1024x768 / 390x844) | 2911 px / 4419 px | `#view.scrollHeight` |
| Landmarks in the site | header, nav Main, main, footer, 4 footer navs; no skip link | |
| Landmarks in the table | header, nav Tools, section, aside Chat | |

### Click counts in the prototype (baseline)

Counting rule: one interaction = one click, key activation, or one file choice. Typing a short value counts as one. Page loads are not counted.

| Journey | Interactions | Path |
|---|---|---|
| J1 Guest to inside a game, character file in hand | **10** over 6 page views | Sign-in icon, Continue with Google, Characters, Import from the official builder, choose file, Games, Join, choose character in the select, I am ready, Enter game (new tab; the last two wait for the GM) |
| J2 Returning player, session live | **3** (4 if the session is off) | Enter game room (Home card), choose character in the select, Enter game (new tab). I am ready first if the session is off |
| J3 GM, existing game, start a prepared session | **4** | Home, Open (Your games), Start session, Go to the table |
| J4 GM, new game to started session | **7+** | Find or create a game, name it, open room, Table setup (banner, visibility, seats), back to room, Start session, Go to the table |
| J5 Moderator handles the top report | **4** | Account menu, Staff area, Reports tab, set status |

## 4. Findings in detail

Each entry: what we saw, why it matters, proposed fix. IDs are stable; Prism and Gremlin should cite them.

### Site

**F-01 (High) The primary action of the game room is buried.**
The ready and enter buttons come after the roster, the character picker and a three-card "how is this character saved" question. At 1440x900 the "I am ready" button is at y=950, outside the viewport; on a phone it is at y=1211 on an 844 px screen and the page is 4,419 px long. The player's whole purpose on this page (get into the game) is the least reachable thing on it.
Fix: the game room is a "ready desk": roster + your character + a **pinned action bar** that always shows the one next action (copy.md section 10). The save-mode question collapses into a disclosure ("How this character is saved: A new separate save. Change") with a default that follows the GM's setting. Remember the last character per game so returning players skip the picker.

**F-02 (High) Cookie notice floats over the page.**
At 1440 it covers the lower half of the first table's card; at 390 it covers the guest sign-in card text. It reserves no space, so it hides controls that keyboard users can still focus.
Fix: render it as an in-flow region at the end of the layout that reserves its height; never over a primary action; dismiss remembers (localStorage) (copy.md section 4).

**F-03 (High) The phone header is three rows tall and clips its own nav.**
153 px of 844 (18%). Signed in, the nav needs 679 px and has 362 px; "Compendium", "Homebrew", "Friends" and "Help" cut off mid-word with no scroll cue or overflow menu.
Fix: A uses a slide-over sidebar with a single 56 px top bar; B uses a bottom tab bar (64 px) with a 60 px top bar. Never more than one row of chrome above content on a phone.

**F-04 (High) Member routes silently show Home to guests.**
Opening `#friends`, `#account` or `#characters` as a guest renders the Home page (h1 "Gather your party") under the wrong URL. The prototype code does `if(!OPEN.includes(p)&&!S.in)p='home'` (render function). No message, no sign-in prompt, and after signing in you are not returned to where you were going. Screen reader users hear a page that does not match the link they followed.
Fix: "Sign in to see this" page at the requested URL (copy.md section 3) with sign-in buttons that return to that URL.

**F-05 (High) Too many interactions to start playing.**
J1 is 10 interactions over 6 page views, with the character chosen in a `select` buried in the room. J2 (returning, session live) is 3 interactions and still ends with a new tab.
Targets for the new design: J1 at most 7, J2 at most 2, J3 at most 3, J4 at most 6 (counting rule above). See the flow documents for each flow's count.
Fix: next-step card/ribbon from the server (`GET /api/me/next`), remembered character, one-click enter from Home when the session is live.

**F-06 (Medium) The header "Play" button is not state aware.**
Signed in, it always reads "Play" and calls `A.play`, which opens the last game's *room* (line 529). If the session is live the player still needs the picker and Enter.
Fix: label it by state: "Enter the table" when live and ready, "Open game room" otherwise, with a live dot (and a word) when a session is running. It is the same control as the next-step card's button.

**F-07 (Medium) Dead ends.**
- Game room with no game: "No game open ... Go to Games".
- Sheet with no character: "No character open ... Go to Characters".
- Table setup as a player: "switch the prototype bar below to GM" (a prototype instruction on a player-facing page).
- Friends: "Arrives in milestone 8".
These are contextual pages (they need a game or a character) offered as if they were destinations, and unbuilt pages with a placeholder.
Fix: contextual pages are never in the main navigation; reached only from the thing they belong to. Unbuilt pages are not shipped in nav (Prism: v0.1 nav shows only built pages). Valid empty states follow the pattern in copy.md section 12.

**F-09 (Medium) The game room is too long.**
Roster, session controls, spectate requests, EXP grants, GM journal, message board, schedule, handouts, table safety and "session zero" all share one scrolling page: 2,911 px at 1024x768. The owner asked (2026-11-13) for lobby preparation and play in one window without scrolling, and noted scrolling inside a panel does not count.
Fix: the room's critical path (who is here, your character, ready/enter, safety) fits one screen at 1280x720 without scrolling. Secondary content gets its own **view** in a segmented control (Overview, Board, Journal, Handouts, Schedule, Setup for the GM) so no page contains more than one screen of primary content. The Board is a feed like chat; it paginates ("Latest 5, Open the board") rather than scrolling the room. **Open question for the owner**: is a feed that scrolls inside its own view acceptable (as chat is)? Listed in DECISION.md.

**F-10 (Medium) "Arrange this page" and "Edit this page" bars.**
Room and setup carry a permanent "Arrange this page for yourself only" row; staff see "Edit this page" on every page. Both take a row of vertical space on every visit and the first is a feature most players will never use.
Fix: move both into a "Page options" item in the account/page menu; staff editing is entered from the Staff area (Publish group), with a visible "Editing" state while active.

**F-11 (Medium) "Sound on" in the header.** A rarely changed setting occupies header space on every page and at 390 it forces a second row.
Fix: Account > Display and sound; at the table, a mute control in the table menu.

**F-12 (Medium) Notifications have no destination.**
The popover lists "Velka invited you to ..." with no link, and the invitation can only be accepted from Home.
Fix: each row is a link or has its action button (Accept, Open game room); "Mark all as read"; the bell badge has an accessible count; a full Notifications view exists in the Account group.

**F-13 (Medium) Home leads with decoration when signed in.**
The 325 px hero slot (36% of the screen) pushes the actual "Continue your last game" card to y=495; at 1024x768 the Your games / Invitations / Notices row starts at the fold.
Fix: signed-in Home leads with the next-step card; the media slot becomes a slim banner (max 160 px) lower or collapsible. Guests keep the full hero.

**F-15 (Medium) Staff area: flat, noisy, and not visibly separate.**
Thirteen tabs (Content, Web editor, Icons and links, Submissions, Roll-outs, Reports, Support, Alerts, History, Connections, Banner, Roster, Audit log) wrap to two rows at 1440. A Moderator sees seven Admin-only tabs tagged "ADMIN ONLY" with greyed buttons. Entry is under the player account menu. The chrome is identical to the player site, so staff cannot tell at a glance which mode they are in.
Fix (all flows): a staff shell with its own chrome (violet `--role-staff` header band and an always-visible "Staff area" label), tools grouped Moderate / Publish / Team, tools a user cannot use are **not shown** (matches the owner's rule 2026-11-21: same area, capability decides what each level sees). A Moderator sees one quiet line "Some tools are only for Admins".

**F-16 (Low) Staff tables clip at 390.** Edit and Retire buttons cut to "Ed" and "Re". Fix: under 600 px a row becomes a card with its actions below.

**F-17 (Medium) Preferences do not carry to the table.** The Account page says "The game table has its own switch in its top bar, because it is a separate page." In the real app both are same-origin; theme, text size, motion and labels should be one setting.

**F-18 (Medium) Account page duplicates and mixes.** "Stored on the site" and "Storage meter" show the same data twice; "Copy everything as an export" sits next to "Delete account".
Fix: one Storage card; a separated "Your data" section with export first and delete last, inside its own "Delete or clear" disclosure.

**F-19 (Medium) Touch size.** 84 of 86 interactive controls are 36-38 px tall. Fix: `--control-h` becomes 44 px under `pointer: coarse` (in tokens.css).

**F-23 (Medium) Search.** An icon that navigates to a page. Fix: Hearth command palette (Ctrl+K and "/"); Chronicle and Workbench: a visible search field in the top bar.

**F-25 (Medium) Characters and Games do not talk.** The Characters page has no "Use this character in a game", and the room asks for the character through a select every visit.
Fix: character card action "Play with this character" opens the game picker; the room stores the choice (`PUT /api/games/:id/me/character`) and shows it as a card, not a select.

**F-27 (Medium) New tabs.** "Enter game" opens the table with `target=_blank`; the table's "Back to lobby" is another external link. Players ping-pong between tabs and lose the sense of where the site is.
Fix: the table opens in the same window by default (route `#/table/<id>`), with "Leave table" back to the game room. New windows are only for pop-out panels (owner request).

### Table

**T-01 (Critical) The table does not fit on anything under ~1100 px.**
At 1024 the page is 1163 px wide; at 820 and 390 it is 1028 px wide (the layout assumes a 60 px rail + 934 px map + chat). On a 390 px phone the map is 934 px wide, the chat column is at x=994 (off-screen, only a 34 px tab), header buttons are clipped ("About this pro...") and the ability strip is cut mid-button. Chat, rolls and whispers are unreachable on phones and portrait tablets, and the body is `overflow:hidden` so the user cannot scroll to them.
Fix: three responsive table layouts (flow docs): rail + chat + strip at >=1280 and 1024 compact; toolbar + drawers on tablets; bottom bar + bottom sheets on phones. The table must never produce horizontal overflow at 320 px.

**T-02 (High) Turn order is hidden.**
Only a small "Turn: Marsh Stalker" pill is always visible. The full order needs the rail's "Turn order" icon, which opens a floating window that lands on top of the map (and over other panels). A player cannot glance to see "am I next?" and the GM keeps a window open to advance turns.
Fix: an always-visible **initiative ribbon** in every layout: current + next three as chips, scrolls horizontally, the GM's Previous / Next turn on its right end. The window remains for the full list and hidden entries.

**T-03 (High) Panels and windows stack on the map.**
With the Compendium panel (300 px), the docked sheet (380 px) and the Turn order window (300x242) open at 1440x900, 32% of the map is uncovered; the Turn order window lands on top of the Compendium list. Nothing prevents a fourth window.
Fix (window rules, docs/ux/README.md section 4): docked panels are grid columns that resize the stage; the stage has a minimum width; at most two floating windows; opening a third closes the oldest unpinned one; windows never open over the chat or the ribbon; hold **W** to hide all windows and peek at the map.

**T-04 (High) The docked sheet covers the map.** It is `position:absolute` at the stage's right edge, 380 px wide, so tokens near that edge are unreachable and the map does not refit. Fix: dock = grid column; map fits the remaining width and can still pan/zoom.

**T-05 (High) GM Controls opens in the middle of the map.**
A 370 px window, default position (290,130), with eight tabs in two rows (Party, Scene, Monsters, Status / Compendium, Fog, Loot, Table). The GM must drag it away before seeing the map. At 390 px it overflows. The owner wants the GM to have several true pop-out windows so focus stays on the map and chat.
Fix: GM Controls docks to the left (default) or opens as a pop-out; its eight tabs are grouped into four ("Party", "Scene", "Monsters", "Table tools" containing Fog, Loot, Compendium, Status).

**T-06 (Medium) Scene planner strip.** 140-150 px permanent height; at 1024x768 the map has 330 px. Fix: collapses to a 40 px bar (current scene, Preview, Go live), remembered per user.

**T-07 (High) The rail is 15 look-alike icons with hover-only names.**
Tools (Move, Measure, Draw, Eraser, Fog), a destructive Trash, then Character sheet, GM Controls, Turn order, Compendium, Tokens, Journal, GM Journal, Scenes, Audio. They behave in four different ways (select a tool, toggle a docked panel, open a window, clear selection) with the same button. Names exist only as hover tooltips (`data-tip`), which do not exist on touch.
Fix: group the rail with visible group separators (Tools / Panels / Windows), keep the owner's iconic buttons with hover names, add a **Labels** toggle (icon + word, rail widens from 64 to 160 px) that is on by default on the first visit for new users, put the destructive "Clear selected tokens" away from the tools and require its selection to be visible, and give each kind its own state style (tool = filled when active, panel/window = outlined with a dot when open). Keep the Lyrian custom icons the owner is commissioning; the fix does not depend on them.

**T-08 (High) Touch targets.** Rail 42x42; resource +/- buttons 78x18 (below even the 24 px WCAG 2.2 floor). Fix: 44x44 minimum on touch; resource steppers get 44 px height with wider tap area; typed entry remains (owner request 2026-11-16).

**T-09 (Medium) Small type.** 22 text nodes at 11 px (chips, bar labels), 5 at 12 px. Fix: 12 px floor (`--text-xs`), bar labels at 13 px.

**T-10 (Medium) Layout popover has six knobs** (rail left/right, chat left/right, chat width, strip top/bottom, docked sheet left/right, density). The idea is right (the owner likes arranging) but six toggles invite a broken layout. Fix: three presets (Classic, Command bar, Theater-lite) + "Reset" + drag the chat edge; GM can save a table default (kept from the prototype).

**T-11 (Low) "Back to lobby".** An external link to another page. Fix: "Leave table"; for a GM with a running session, a confirm that offers "Stop session" or "Leave it running".

**T-12 (Medium) GM session controls hide in the upper left** (owner request). With nothing visible, the GM cannot find them. Fix: a small status chip is always visible ("Session running"), the Pause and Stop controls appear on hover, focus or tap; keyboard accessible.

**T-13 (Medium) No safety control at the table.** "Pause or change this" exists in the game room only. Fix: persistent top-bar control, same position in all layouts (copy.md section 9).

**T-14 (Medium) Collapsed chat is a vertical edge tab** with an unread count. On narrow screens it is the only way in and it is off-screen. Fix per layout: right column, drawer with an unread badge in the toolbar, bottom-bar tab.

**T-16 (Low) Hint pill.** Permanent over the bottom of the map. Fix: shows when the tool changes, fades after 6 s, always available in a "?" in the rail footer.

**T-19 (Medium) The player strip overflows.** Five resource bars + five buttons in a 102-118 px row; abilities clip at 1024 and below. Fix: bars compress to number-first chips at <1280; pinned abilities scroll horizontally with a fade; "Open sheet" always visible.

**T-20 (High) Keyboard and drag.** Zero focusable tokens; the map is `role=img`; windows move only by dragging a title bar. WCAG 2.2 criterion 2.5.7 (Dragging Movements, AA) needs a single-pointer alternative; keyboard users cannot move a token at all.
Fix: tokens are focusable, arrow keys move (Shift = larger step, hold Alt for fine), Enter opens the token menu with "Move to ..." and "Measure from here"; windows have Move/Resize via a keyboard handle (focus title bar, arrows move, Shift+arrows resize); tool buttons are a roving-tabindex toolbar. Full list in `docs/ux/a11y-checklist.md`.

## 5. What works and should be kept

- The dark gold-on-ink look, display-serif headings and the compact chip language (role and status chips).
- Plain sentence-case copy and the "what you can do next" explanations (copy.md keeps most of it).
- Save-your-character-on-leave dialog with three clear outcomes.
- Test view for staff drafts (Desktop / Tablet / Phone preview) and the Draft / Live chips.
- The table's Layout popover idea and "Save as table default" for the GM.
- Pause or change this, anonymous option, Session zero list.
- Hidden rolls and whisper "Reply" button, per-scene chat tabs.
- `prefers-reduced-motion` already respected in both prototypes.
- Messages that say who can see what ("Only the GM sees this", "Your GM can read player journals").

## 6. Tracking (kept current)

| Version | Re-audit date | Notes |
|---|---|---|
| v0.1 | 2026-11-22 | Baseline from the prototypes (this document). Built-app review starts when Prism's pages exist. |
| v0.2 | | Walkthroughs against the running app; update status per ID: open / fixed in vX / verified. |
| v0.3 | | Responsive and accessibility pass; Gremlin verifies. |

## 7. Re-audit: current table prototype (responsive shell), 2026-11-22

The table prototype was updated after my first pass (file `/home/claude/lyrianvtt/index.html`, 132,651 bytes, saved 00:17; `docs/prototype-table.html` in the repo is still the old 121,315-byte file). Re-measured at 1440x900, 1024x768, 820x1180, 390x844 and 844x390 with touch emulation under 900 px. Screenshots are not copied to `shots/` (the file is outside the repo); numbers below are reproducible with `docs/ux/tools` style Playwright scripts.

What changed and is good:
- No horizontal overflow at any of the five sizes (scrollWidth equals viewport). T-01 is fixed for portrait sizes.
- At 820 and below the tool rail becomes a horizontal strip of 44 px buttons, secondary header buttons fold into a Menu button (44 px minimum), floating windows (sheet, GM Controls) become bottom sheets on phones, and floats are auto-placed without overlapping each other (measured 0 px overlap between the Turn order window and the Compendium panel at 1440).
- Chat is reachable as an edge tab at every size (it was off-screen before).

What remains or is new:
- **T-03 still stands in a smaller form.** Auto-placement avoids float-on-float overlap; it does not protect the map. Free map with sheet + order + compendium open: 24% at 1440, 16% at 1024, 9% at 844x390. The README section 4 rules (docks resize the stage, stage minimum, third float closes the oldest) are still needed.
- **T-21 (High, new): landscape phone.** At 844x390 the desktop shell applies (breakpoint is 820 px wide) and the app is 616 px tall in 390 px; the player strip is cut off. Fix: also switch on `max-height: 520px`, or treat landscape phones as the "tablet" band (README 4.4).
- **T-22 (Medium, new): phone portrait.** Strip is 255 px tall (bars wrap to two rows, abilities to two more); the tool strip scrolls with no scroll cue (582 of 390 px); Compendium and other panels are still left side panels (300 px of a 356 px map) while windows are bottom sheets, which is inconsistent; chat is a 34 px vertical tab; typed-number fields are 36x32.
- T-07: on desktop the rail is still 42x42 icons with hover names only; on phones the strip has no names at all.
- T-08: rail 42x42 and 78x18 steppers on desktop; 36x32 inputs on phone.
- T-02 (initiative ribbon), T-13 (safety control), T-20 (keyboard) are unchanged.
- The prototype's phone header (brand + Menu, then a full-width Player/GM/Spectator switch) is two rows (93 px) because of the prototype-only view switch; the real app drops that switch.

Consequence for the decision: the new prototype is a reasonable **starting point for the phone and tablet layouts** (tool strip on top, bottom-sheet windows, auto-placement). It does not change the recommendation: Classic >= 1024 with the window rules, Command bar layout below 1024, ribbon and safety control everywhere. Prism should reuse its `placeWins` idea (scan right to left, top to bottom, avoid fixed areas) inside the README 4.2 limits.

## 8. Status of site findings after Prism's build (review 2, 2026-11-22 13:05)

| Finding | Status | Evidence |
|---|---|---|
| F-02 floating cookie notice (UX-P01) | Fixed | `position: sticky` at the end of the page; reserves its space |
| F-06 / F-13 buried Play, oversized hero (UX-P03) | Fixed, one follow-up | Next-step card first, hero 115-144 px, Play button state-aware in sidebar, top bar and phone; follow-ups UX-P09 (GM ordering) and UX-P10 (six gold buttons) |
| F-17 table-switch sentence (UX-P05) | Fixed | sentence removed |
| F-19 touch targets (UX-P04) | Fixed on Home, Games, Characters, Room | 0 controls under 44 px at 820 and 390 with touch |
| Tablet icon-only rail without names (UX-P02) | Fixed | Menu button opens labelled drawer |
| Drawer semantics (UX-P07), nav landmark (UX-P06) | Fixed | dialog, inert page, `nav aria-label="Main"` |
| `#/create` without h1 (BUG-024, UX-P12) | Open | |
| `GET /api/me/next` | Not served yet (404); card uses client fallback | |
| Table (T-xx) | Not built yet; see section 7 for the prototype's remaining gaps | |
