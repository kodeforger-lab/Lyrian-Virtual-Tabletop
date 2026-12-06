# Flow A: "Hearth"

Hub-and-spoke. Home is a personal dashboard (the hearth you return to); every other page is a spoke reached from a persistent left sidebar grouped Play / Library / Community / Account. A command palette (Ctrl+K) jumps anywhere. Table layout: **Classic** (rail left, chat right, strip bottom), upgraded with the shared window rules.

`<html data-flow="hearth" data-table="classic">`. Shared sitemap, rules, window manager: `README.md`. Evidence IDs refer to `audit.md`.

**Who it suits**: people who return often and know what they want (most players and GMs after the first week); also the lowest build risk because it is the layout most sites and the prototype already resemble.

## 1. Navigation model

**Structure**: one persistent left sidebar (the map of the site), one slim top bar (search/palette, notifications, account, state-aware primary button), content in the middle. Depth is two levels at most: group, then page.

```
Sidebar (>= 1024 px, 248 px)         Top bar (56 px)
+--------------------------+         +-------------------------------------------------------------+
| LyrianVTT                |         | [=]  [ Search or jump to          Ctrl K ]  [Enter the table]  (bell 3)  (You) |
|                          |         +-------------------------------------------------------------+
| [house] Home             |
|                          |         Primary button (state aware, same as the Home card):
| PLAY                     |           guest:           Sign in
|  Tables                  |           player, live:    Enter the table  (live dot + word "Live")
|  Characters              |           player, no live: Open game room
|  Schedule                |           GM, ready:       Start session
|                          |           no game:         Find a table
| LIBRARY                  |
|  Rulebook                |
|  Compendium              |         Bell: opens a popover with the 5 latest items, each a link
|  Homebrew      (when built)        or with its action (Accept, Open); footer "All notices".
|                          |
| COMMUNITY                |         Account avatar: menu (Account, Safety and blocks, Report a
|  Friends       (when built)        problem, Staff area [staff only], Sign out).
|  Looking for group       |
|  Help and support        |
|                          |
| ACCOUNT                  |
|  Settings and storage    |
|  Safety and blocks       |
|                          |
|  - - - - - - - - - - -   |
| STAFF AREA  (staff only) |   violet band, own chrome (see section 5)
+--------------------------+
```

- **Active page** is marked with a left bar and `aria-current="page"`. Group headings are non-interactive labels (`<h2>` inside `<nav aria-label="Main">`), not collapsible: nothing is hidden.
- **Command palette**: Ctrl+K (Cmd+K) or "/" or the search field. One input; results grouped Go to / Games / Characters / Rulebook chapters / Compendium / Actions; Enter opens; Esc closes; fully keyboard and screen-reader operable (combobox pattern). Actions include "Report a problem", "Toggle theme", "Pause or change this" (at the table). This is how power users skip the sidebar.
- **Contextual pages** (game room, setup, sheet, level-up) are never in the sidebar. They are reached from Home cards, Tables, Characters, notifications, or the palette. While in one, the sidebar highlights its parent (Tables for a game room) and the page header has a breadcrumb ("Tables / The Sunken Archive").
- **Back**: browser back works everywhere (hash routes); in-page "Back to Tables" links are real links.
- **Persistent "state-aware Play" button** in the top bar answers "how do I get into the game" from any page, in one click (audit F-05, F-06).

### Breakpoints

| Width | Sidebar | Top bar | Notes |
|---|---|---|---|
| >= 1280 | full, 248 px, labels | search field, bell, avatar, primary button | content max 70 rem, centred |
| 1024-1279 | full, 248 px | same; search field shrinks to icon + "Ctrl K" hint | content fills |
| 600-1023 | icon rail 72 px; names appear on focus/hover and in the Menu | search icon | rail items are 44 px; Menu button opens the full sidebar as a drawer |
| < 600 (390) | **slide-over drawer** from the left (Menu button), 85% width | 56 px: Menu, brand, bell, avatar; primary button as a sticky 48 px bar above the safe area | one row of chrome only (audit F-03). Recommended amendment: `data-phonenav="tabs"` gives a bottom tab bar (see DECISION.md) |

## 2. Home / dashboard composition

The content column is a 12-column grid, cards in the order below. The first card is **always the next step** (server decides, copy.md section 11). Heights are content-driven; at 1440x900 the next-step card and the row under it are fully above the fold (audit F-13).

### Guest

```
+-----------------------------------------------------------------------------+
| (hero, 240 px max)  A table for the Lyrian Chronicles                       |
| Bring a character from the official builder, join a game, play with dice    |
| the server rolls for everyone.             [ Sign in ]  [ Look at open tables ]
+-----------------------------------------------------------------------------+
| OPEN PUBLIC TABLES                                         See all tables   |
| [banner] Marsh Crossing One-Shot   GM Velka · 2 of 5 · Accepting  [Join] [Ask to spectate]
| [banner] Dune Runners ...                                                   |
+-----------------------------------------------------------------------------+
| HOW IT WORKS     1 Sign in    2 Bring a character    3 Join a table         |
+-----------------------------------------------------------------------------+
Guest sees: Library (Rulebook, Compendium), Community (Looking for group, Help), Tables (Find only).
Join / Ask to spectate -> sign-in dialog -> returns and completes the action (README rule 1).
```

### Signed-in player

```
+--- NEXT STEP ---------------------------------------------------------------+
| The session for The Sunken Archive is running.                              |
| GM Rook · 3 of 5 here · you play Misen Tenga          [ Enter the table ]   |
|                                              Change character · Open game room
+-----------------------------------------------------------------------------+
| YOUR GAMES            | INVITATIONS              | NOTICES                      |
| The Sunken Archive    | Velka invited you to     | Velka invited you ...  [Open]|
|  live  GM Rook  [Open]| Marsh Crossing  [Accept] | Membership ends in 9 days    |
| Ashes of the Ninth    |                [Decline] | Rulebook roll-out applied    |
|  GM You   [Set up]    |                          |                  All notices |
+-----------------------------------------------------------------------------+
| YOUR CHARACTERS   (cards, one row)                                          |
| [MIsEN TENGA · Fae Selkie · HP 60 Mana 11 · Level-up ready  [Open level-up]]  [+ Add]
+-----------------------------------------------------------------------------+
| SCHEDULE  Sat 6:00 PM  Session 5: the third reading room   Yes | Maybe | No  |
+-----------------------------------------------------------------------------+
| (slim banner slot, max 160 px, staff-editable media slot)                   |
+-----------------------------------------------------------------------------+
```

First visit adds a collapsible **"Get ready" checklist** card above Your games with the five journey steps (Sign in, Bring a character, Find a table, Mark yourself ready, Enter the table) plus the two onboarding items the API already tracks (`GET /api/me/onboarding`: display settings, table safety). It disappears once all are done or when the player dismisses it.

### GM additions

- Next-step card for a GM prefers GM states (copy.md section 11): "3 of 4 players are ready in Ashes of the Ninth Bell. [Start session]".
- A **"You run" card** above Your games: each game as a row: session state, players ready (n of m), spectate requests (n), and two buttons: **Set up the table** (`#/setup/:id`) and **Start session** / **Go to the table**.
- Prep checklist inside a game's room (not on Home): scene prepared, handouts, session zero, invite link.

### Staff additions

- Home gets a **Staff queue** card (violet edge) with counts from `GET /api/staff/dashboard`: reports, submissions, alerts, roll-outs, support, each a link to that area. If empty: "The queue is empty."
- Top bar shows a violet **Staff** chip beside the avatar when the person is in the staff area, not on player pages.

## 3. Paths

### J1: new player (guest on Home to inside a live game)

1. Sign in (icon in the top bar or the hero button).
2. Continue with Google.
3. Home: "Bring a character to start playing." Choose the `.aschar` file from the card (the button *is* the file chooser). Character imported; card changes to "Find a table to join."
4. Find a table.
5. Join (on the table card).
6. Game room: character already chosen (only one), pinned bar says **I am ready**.
7. Enter game (turns on when the GM starts; if the session is already live, step 6 *is* Enter game and the count is 6).

**7 interactions (6 if live). With intent-preserving join: Join (1) > Google (2) > choose file (3) > I am ready or Enter (4-5) = 5.**
Decision points where the user chooses with no guidance: 0 (the card names the next step every time), but the sidebar offers 10 other places at every step; a new player may wander. The card returns them.

### J2: returning player, session live

Any page > **Enter the table** in the top bar (or the Home card). **1 interaction.** The character is remembered per game; if the player has two characters and the last is unavailable the click opens the game room with the picker.

### J3: GM, prepared game, start session

Home > **Start session** on the "You run" card (1) > **Go to the table** (2). **2 interactions.** If no scene is prepared the card shows "Set up the table" instead and Start is secondary.

### J4: GM, new game with defaults to session started

1. Tables > **Create a game** (sidebar "Tables", button in the Yours tab).
2. Name it + **Create** (typing counts one; Enter submits, so 1-2).
3. Game room (GM): next-step card "Set up the table" is *optional*; the pinned bar already offers **Start session** (private, 5 seats, no scene yet is allowed and warned: "No scene is prepared yet. Players will see an empty map.").
4. Start session.
5. Go to the table.

**5 interactions.** Adding the usual setup (visibility, banner, seats) is another 3-4, done in `#/setup/:id` (may scroll, owner rule).

### J5: moderator, top report

1. Avatar menu > **Staff area** (or the "Staff queue" Home card link) (1).
2. Staff home lands on **Moderate** with the queue sorted by age: open the first report (2).
3. Set status / Pick up (3).

**3 interactions.** Reports, support, submissions, alerts, accounts are all one level under the Moderate group.

### J6: admin, publish an edit to one page

1. Staff area (1) > Publish > **Web editor** (2) > choose page (3) > ... edit ... > **Publish** (4, counted at the click).
**4 interactions** to reach Publish. The editor panel opens beside the live preview on desktop (not over it).

## 4. Table: Classic

The Classic layout the owner already knows (Roll20-like), repaired with the shared rules (README section 4) and the audit fixes.

```
1440 x 900 (desktop), player, Misen Tenga's turn is next
+-------------------------------------------------------------------------------------------------+
| LyrianVTT  The Sunken Archive · Marsh crossing   (Session running)  [Pause or change this] [Menu]|48
+-------------------------------------------------------------------------------------------------+
| Round 2  [> Marsh Stalker] [Misen Tenga] [Rook] [Bog Imps x2] [+1]                  (GM: [<][Next >]) |44
+------+------------------+----------------------------------------+------------------+-----------+
| TOOLS| (left dock)      |                                        | (right dock)     | CHAT      |
| Move |  Compendium      |                  MAP                   |  Character sheet |  340      |
| Meas |  300 px          |           (stage >= 560)               |  380 px          | All Rolls |
| Draw |                  |                                        |  Combat Stats .. | Talk Whisp|
| Eras |  (only one       |                                        |                  |           |
| Fog* |   left panel     |                                        |  (if the stage   | 12:01 GM  |
|      |   at a time)     |                                        |   would drop     | Mist hangs|
| PANELS                  |                                        |   below 560 it   | ...       |
| Sheet|                  |                                        |   floats instead)|           |
| Order|                  |                                        |                  | [Message ]|
| Comp |                  |                                        |                  | [Send]    |
| Tokn |                  |                                        |                  |           |
| Jrnl |                  |                                        |                  |           |
| Scen |                  |                                        |                  |           |
| Audio|                  |                                        |                  |           |
| [ ? ]|                  |                                        |                  |           |
+------+------------------+----------------------------------------+------------------+-----------+
| MT  HP 28/60  Mana 2/11  RP 6/8  AP 4/4  Shield 0/20   [Light Attack] [Save] [Initiative] [Open sheet] |112
+-------------------------------------------------------------------------------------------------+
```

At 1440 only **one** of {left panel, sheet dock} fits with chat open (64 + 340 + 380 = 784, leaves 656 for the stage; adding the 300 px panel leaves 356, under the 560 minimum), so the second one floats. The user is told why, once (copy.md).

**Rail**: 64 px wide, 44x44 buttons, grouped with visible separators: **Tools** (Move, Measure, Draw, Eraser, Fog*) | **Panels** (Character sheet, Turn order list, Compendium, Tokens, Journal, GM journal*, Scenes, Audio) | footer (Help `?`, Labels toggle). `*` = GM only. A **Labels** toggle widens the rail to 168 px and shows word labels beside the icons (default **on** until the user turns it off; the owner's iconic look is preserved either way with hover names). "Clear selected tokens" (trash) moves out of the tool group to the token menu and the GM toolbar so it cannot be hit by accident (T-07).

**Docks**
- Left: one panel at a time (Compendium, Tokens, Journal, Scenes, Audio, GM Controls). GM Controls defaults to the left dock, not a window over the map (T-05).
- Right: character sheet, between the stage and the chat. Chat stays a full-height right column, collapsible to a 34 px tab with the unread count (owner: collapsible chat, chat not buried inside the tool tabs).
- Bottom strip: player quick bar (bars + pinned abilities + Open sheet). GM: scene planner, collapsible to a 40 px bar (T-06).

**Windows**: the Turn order *list* opens as a float anchored under the ribbon (it never lands on the map centre). GM Controls can float or pop out. Max two floats (README 4.2).

**Pop-out**: every window/dock header has **New window**. Shift+click on a rail button opens the panel directly in a new window. Sheet and GM Controls are the common ones; mechanics in README 4.3.

**Session and safety**: top bar always shows the session chip and **Pause or change this**. GM: the chip expands on hover/focus/tap to Pause / Resume / Stop (the owner's "auto-hide upper left" is kept, with a visible hint) (T-12, T-13).

**Compact (1024x768)**: rail 64, stage, one right dock; chat 288 px collapses to a tab when the sheet opens (sheet and chat share the right dock as a tab strip). Left panels float.

**Tablet and phone**: Classic cannot hold; below 1024 the table switches to the shared tablet/phone layouts (README 4.4): top toolbar + stage + bottom sheets, with the same ribbon and the same safety control. This is a requirement of this flow, not an option (T-01).

**GM view**: rail adds Fog (with brush popover), GM Controls, GM journal; right dock can show any player's sheet (picker at the top); scene planner strip bottom; spectator: rail shows only Turn order, Compendium, Audio; read-only banner.

## 5. Staff path and separation

- Sidebar bottom: **STAFF AREA** section visible only to staff, with a violet band. Clicking it switches the whole shell to the **staff shell**: header band `--staff-bg` with "Staff area" and the level chip (Admin or Moderator), a different sidebar with the three groups **Moderate / Publish / Team**, and a "Back to the site" link at the top.
- Moderators see Moderate (Reports, Support, Submissions, Alerts, Accounts) and Team (own audit entries). Admins also see Publish (Web editor, Icons and links, Content, Roll-outs, History, Banner, Connections) and the full roster/audit. Unusable tools are not shown (F-15).
- Web editor: two-column (preview left, editor right) at >= 1280; under 1024 it shows the read-only preview and Publish/Discard only, with "Editing is available on a larger screen" (editing on a phone is out of scope for v0.x).
- Staff never see private game chat, whispers, journals or GM notes (listing only); the staff shell says so on the games view.

## 6. Mobile behaviour

- **Site (390)**: top bar 56 px (Menu, brand, bell, avatar) + sticky primary button bar 48 px at the bottom (state-aware, hidden when not relevant). Sidebar is a slide-over drawer (focus trapped, Esc closes, returns focus to Menu). Cards stack in the order of section 2. Tables and long lists become cards. The cookie notice is an in-flow bar that reserves space.
- **Table (390)**: shared phone layout: top bar (name, session chip, safety, menu), ribbon, stage, bottom bar [Map] [Chat] [Sheet] [Order] [More]; tools in a floating vertical group on the map's left edge; panels are bottom sheets (85vh). Pop-out is not offered.
- Landscape phone (844x390): stage + right drawer for chat/sheet; the bottom bar becomes a left rail.

## 7. Responsive summary

| Size | Site | Table |
|---|---|---|
| 1440x900 | sidebar 248, top bar, 12-col dashboard | Classic, one left or right dock beside chat |
| 1024x768 | sidebar 248, narrower content | Classic compact: rail + stage + one right dock (chat and sheet share) |
| 820x1180 | icon rail 72 + Menu drawer | tablet layout: toolbar + bottom sheets |
| 390x844 | drawer + sticky primary bar | phone layout: bottom bar + sheets |

## 8. Strengths and weaknesses

**Strengths**
- Everything is visible at all times (discoverability), the sidebar is the site's table of contents.
- One dashboard answers "what do I do now" for player, GM and staff.
- Lowest implementation cost: standard shell, one card list, a palette.
- Classic table matches the owner's Roll20-like preference and the existing prototype.
- Easy to test: static structure, predictable focus order.

**Weaknesses**
- A new player sees ten destinations before they have a reason to use them; guidance relies on the card, not on the shell.
- A sidebar costs 248 px of width on laptops (it collapses under 1024).
- Dashboard cards can grow into a junk drawer unless Staff and GMs curate the card list.
- Phone navigation is a drawer unless the bottom-bar amendment is taken.

## 9. What I would cut in Hearth

- The "Prototype controls" footer, Player/GM switch, staff checkbox (all flows).
- Sound toggle in the header; "Arrange this page" bars; staff "Edit this page" on every page.
- Theme switch in the table's top bar (moves to the table menu and Account; one global setting).
- The six-knob Layout popover (becomes three presets + reset).
- Hover-only names as the only label.
- Free-floating windows as the *default* for GM Controls and the sheet.
- Page-level tab strips of 13 items (staff).
- Nav items for unbuilt pages.
- Dashboard widgets beyond: next step, games, invitations, notices, characters, schedule.

## 10. Build list for Prism (if chosen), in order

1. `renderNav('hearth')`: sidebar from the nav array; collapse rules; drawer; skip link; `aria-current`.
2. Top bar: palette trigger, bell with live count, avatar menu, state-aware primary button.
3. Command palette (combobox, `GET /api/search`, client-side pages and actions).
4. Home: next-step card (`GET /api/me/next`), cards by role.
5. Game room one-screen layout with pinned action bar.
6. Staff shell with violet chrome and grouped nav.
7. Table Classic layout + window manager (README 4) + ribbon; phone/tablet table layouts.

Acceptance criteria (excerpt; full list in `acceptance.md`): at 1440x900, 1024x768, 820x1180 and 390x844 there is no horizontal scroll and no overlapping chrome; the primary action of Home and the game room is visible without scrolling; the sidebar is keyboard-reachable in 1 Tab from the skip link; J2 is 1 interaction; J1 is at most 7; all controls >= 44 px under `pointer: coarse`.
