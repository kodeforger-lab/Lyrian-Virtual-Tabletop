# Flow B: "Chronicle"

A guided journey. A thin **next-step ribbon** under the top bar tells you the one thing to do next, on every page, for everyone (guest, new player, returning player, GM, staff). Navigation is five top tabs. A collapsible **context rail** on the right holds the recap of the game you are in, your next sessions and your inbox. Phones get a **bottom tab bar**. Table layout: **Command bar** (top toolbar, collapsible drawers, initiative ribbon on top, sheet as a bottom drawer).

`<html data-flow="chronicle" data-table="command">`. Shared sitemap, rules, window manager: `README.md`. Evidence IDs refer to `audit.md`.

**Who it suits**: newcomers (the Lyrian rules and the VTT are both new to many players) and phone users; people who play one or two campaigns and want the site to tell them what is happening.

## 1. Navigation model

**Structure**: top bar with five section tabs, the ribbon beneath it, a content column, and an optional right context rail. Each section tab opens a **section page** with at most four sub-tabs. Depth is two levels (section, sub-tab); contextual pages (game room, sheet) hang off their section.

```
Top bar (60 px)
+-----------------------------------------------------------------------------------------------+
| LyrianVTT   Home  Play  Characters  Library  Community        [Search...]   (bell 3)   (You)   |
+-----------------------------------------------------------------------------------------------+
| RIBBON (56 px)                                                                                  |
| [Step 2 of 5]  Bring a character to start playing.        [ Choose character file ]    (x) (-) |
+-----------------------------------------------------------------------------------------------+
| content column (max 52 rem)                                          | CONTEXT RAIL (320 px)   |
|                                                                       | RECAP  The Sunken Archive |
|                                                                       | Last time: the third ...  |
|                                                                       | NEXT SESSIONS            |
|                                                                       | Sat 6 PM  Session 5      |
|                                                                       |  [Yes] [Maybe] [No]      |
|                                                                       | INBOX (3)                |
|                                                                       | Velka invited you [Accept]|
+-----------------------------------------------------------------------+-------------------------+
```

- **Sections and sub-tabs**
  - **Home**: your story (no sub-tabs).
  - **Play**: Your games | Find a table | Schedule.
  - **Characters**: list, import, create (sheet and level-up are contextual).
  - **Library**: Rulebook | Compendium | Homebrew (when built).
  - **Community**: Looking for group | Friends (when built) | Help and support.
  - **Account**: avatar menu: Settings and storage, Safety and blocks, Notifications, Report a problem, Staff area (staff only), Sign out.
- **Search** is a visible field in the top bar (results page `#/search`); no palette. `/` focuses it.
- **Ribbon** (the signature element)
  - One sentence and one button, from `GET /api/me/next` (copy.md section 11). Same data as Hearth's card.
  - Shows a **step indicator** ("Step 2 of 5") only while the new-player journey is incomplete; otherwise a status icon and word ("Session live", "Ready", "Waiting for the GM").
  - **(x)** snoozes this state until it changes (remembered); **(-)** collapses it to a 4 px line with a handle. It never takes focus, never blocks content, and is a `role="region" aria-label="Next step"`. When the state changes because of something that happened (the session started), a polite live announcement says it once.
  - On the page the ribbon points at (for example the game room when the next step is "I am ready"), it shows status instead of repeating the button.
  - Not shown at the table, in dialogs, or in the staff area (staff area has its own queue ribbon, section 5).
- **Context rail**: three collapsible sections (Recap, Next sessions, Inbox), remembered open/closed. Content follows the **active game** (the one you last opened or the one with a live session). Under 1280 px it is a drawer opened from the bell or a "Context" button; on phones it is the **Inbox tab**.
- **Breadcrumb** on contextual pages: "Play / Your games / The Sunken Archive".

### Breakpoints

| Width | Top bar | Ribbon | Context rail | Bottom bar |
|---|---|---|---|---|
| >= 1280 | five tabs + search field + bell + avatar | full width | docked 320 px, collapsible | none |
| 1024-1279 | five tabs + search icon | full width | drawer | none |
| 600-1023 | brand, five tabs as icons+labels, search icon | full width, button shortens ("Continue") | drawer | none |
| < 600 (390) | brand, search icon, bell, avatar (60 px) | 52 px, sentence clamps to 2 lines, button full-width below if needed | Inbox tab | **bottom tab bar 64 px**: Home, Play, Characters, Library, Inbox |

## 2. Home / dashboard composition

A single narrow column called **Your story**. Less to scan, one thing to do. No card grid.

### Guest

```
+----------------------------------------------------------------+
| RIBBON  Sign in to join a game, or look at the open tables first.   [Sign in]
+----------------------------------------------------------------+
| A table for the Lyrian Chronicles                              |
| (hero, 220 px max)                                             |
| 1 Sign in   2 Bring a character   3 Join a table   4 Play      |
+----------------------------------------------------------------+
| Open tables right now                                          |
| [banner] Marsh Crossing One-Shot  ... [Join] [Ask to spectate]  |
+----------------------------------------------------------------+
```

### New player (journey, signed in, no game yet)

```
+-----------------------------------------------------------------------+
| RIBBON  [Step 2 of 5] Bring a character to start playing. [Choose file]|
+-----------------------------------------------------------------------+
| Your first session                                                    |
|  (done)  1  Sign in                                                   |
|  (now)   2  Bring a character                                         |
|            [ Choose a character file ]  or  [ Create a character ]    |
|            The official builder makes the file. Where do I get one?  |
|  (next)  3  Find a table to join                                      |
|  (next)  4  Mark yourself ready                                       |
|  (next)  5  Enter the table                                           |
+-----------------------------------------------------------------------+
```

The current step expands in place with its own control, so the first two steps need no page change. Step 3 shows three recommended open tables inline with Join buttons.

### Returning player

```
+-----------------------------------------------------------------------+
| RIBBON  (Live) The session for The Sunken Archive is running. [Enter the table]
+-----------------------------------------------------------------------+
| The Sunken Archive                    Friends only · GM Rook · 3 of 5 |
| [banner 16:5]                                                         |
| Last time: the party found a key in the third reading room ...        |
| Next: Sat 6:00 PM  Session 5      [Yes] [Maybe] [No]                  |
| You play Misen Tenga     [Enter the table]   [Open game room]         |
+-----------------------------------------------------------------------+
| Your other games      Ashes of the Ninth Bell (you run)   [Open]       |
| Your characters       MIsEN TENGA  Level-up ready   [Open level-up]     |
+-----------------------------------------------------------------------+
```
Invitations and notices live in the rail's Inbox, not on Home, so Home stays about the story.

### GM

- Per game, a three-phase **Prepare / Gather / Play** strip on the game card and in the room: Prepare (scene ready, handouts, session zero) > Gather (invite link, seats, players ready n of m) > Play (Start session). The ribbon shows the current phase's next action.
- Spectate requests and save approvals appear in the Inbox with Accept / Decline.

### Staff

- Home shows the same story if the staff member also plays; the ribbon switches to the **queue**: "3 reports and 7 submissions need a decision. [Review next]". The Staff area (section 5) is its own tab.

## 3. Paths

### J1: new player (guest on Home to inside a live game)

1. Sign in.
2. Continue with Google.
3. Step 2 on Home: **Choose a character file** (the control is inline; imports on selection).
4. Step 3 expands with tables: **Find a table** is already open; click **Join** on one (so "Find a table" is not a separate click: 4).
5. Step 4: **I am ready** (inline on the joined-table card or in the room).
6. Step 5: **Enter the table** (when live).

Counting the inline steps honestly: Sign in (1), Google (2), file (3), Join (4), I am ready (5), Enter (6). **6 interactions (5 if the session is already live because Enter implies ready).** With intent-preserving join: Join (1) > Google (2) > file (3) > ready/Enter (4-5) = 5.
Decision points without guidance: **0**. The ribbon and the expanded step are the only prominent controls; wrong turns are rare. This is B's real advantage: not fewer clicks but fewer mistakes.

### J2: returning player, session live

Any page: ribbon **Enter the table**. **1 interaction.** (Snoozing the ribbon never removes the Home card or the bell.)

### J3: GM, prepared game, start session

Ribbon "3 of 4 players are ready in {game}. **Start session**" (1) > ribbon becomes "Your session is running. **Go to the table**" (2). **2 interactions.**

### J4: GM, new game to session started

1. Play > Your games > **Create a game** (1; Play opens on Your games).
2. Name + **Create** (2).
3. The GM strip: Prepare (optional; the ribbon says "Add a scene or start anyway"), Gather: **Copy invite link** is offered but not required (skip).
4. **Start session** (3).
5. **Go to the table** (4).
**4 interactions skipping optional prep; about 6 following all three phases** (scene, invite link, ready check). The guidance costs clicks on purpose; the GM can ignore it.

### J5: moderator, top report

Staff ribbon **Review next** (1) opens the oldest open report with its actions beside it; set status (2); the ribbon moves to the next item. **2 interactions** and the second repeats for each item (queue mode).

### J6: admin, publish an edit

Staff tab (1) > Publish > **Web editor** (2) > page (3) > ... > **Publish** (4). **4 interactions to Publish.** Same as A.

## 4. Table: Command bar

Optimised for tablets and phones first, scaled up to desktop. The map takes the whole window width; everything else is a labelled toolbar and drawers that **dock and resize the stage** (README 4).

```
1440 x 900 (desktop), player
+-------------------------------------------------------------------------------------------------+
| LyrianVTT  Marsh crossing  (Session running)                         [Pause or change this] [Menu] |56
+-------------------------------------------------------------------------------------------------+
| TOOLS: [Move] [Measure] [Draw] [Eraser]  | VIEW: [Sheet] [Order] [More v]            [Chat (3)]   |56 (toolbar, labelled)
+-------------------------------------------------------------------------------------------------+
| Round 2  [> Marsh Stalker] [Misen Tenga] [Rook] [Bog Imps x2] [+1]                               |44 (ribbon)
+----------------+------------------------------------------------------------+-------------------+
| (left drawer)  |                                                            | (right drawer)    |
| optional,      |                       M A P                                |  CHAT   340       |
| 300 px         |                                                            |  All Rolls Talk   |
| Compendium     |                                                            |  Whispers         |
| Tokens ...     |                                                            |                   |
|                |                                                            |  [Message ][Send] |
+----------------+------------------------------------------------------------+-------------------+
| BOTTOM DRAWER (sheet).  collapsed = quick bar:                                                   |
| MT  HP 28/60  Mana 2/11  RP 6/8  AP 4/4   [Light Attack] [Save] [Initiative]        [Open sheet ^]|64
+-------------------------------------------------------------------------------------------------+
Sheet open (bottom drawer, 46vh, resizes the stage; map refits above it):
+-------------------------------------------------------------------------------------------------+
| Misen Tenga     Combat | Stats | Skills | Inventory | Traits        [Float] [New window] [Close]  |
| (basic attacks, race, class abilities, roll buttons)                                              |
+-------------------------------------------------------------------------------------------------+
```

- **Toolbar** replaces the rail: icon + word buttons (the words drop below 1280 px and leave icons with names on focus/hover, because the toolbar is horizontal and space is tighter than in a rail). Groups are separated and labelled for screen readers (`role="toolbar"` with `aria-label`s). "More" holds Tokens, Compendium, Journal, Scenes, Audio and (GM) GM controls. Destructive tools (clear selected tokens) are in the token menu, not the toolbar.
- **Chat** is the right drawer (docked at >= 1280, collapsible with unread badge in the toolbar; below that it is a bottom sheet or a right drawer 360 px that docks if the stage stays >= 560).
- **Sheet** is the bottom drawer with three states: collapsed quick bar (always visible for players), open (46vh or what fits), hidden. Opening it resizes the stage height; if the stage would be under 320 px tall, the sheet floats instead and says why.
- **Panels** (Compendium, Tokens, Journal, Scenes, Audio) use one left drawer, one at a time, docked (stage must stay >= 560 px wide, else float).
- **GM**: the bottom drawer becomes the **scene planner / GM controls** drawer with tabs Party | Scene | Monsters | Table tools (collapsed state: current scene, Preview, Go live, session chip). GM can pin the sheet viewer to the right drawer to read a player's sheet beside the chat.
- **Windows and pop-out**: drawers can **Float** or **New window**; mechanics in README 4. Floats are secondary in this layout: the default is "dock or drawer".
- **Initiative ribbon** sits directly under the toolbar, full width, so it is the thing you see across the stage (T-02).

**Compact (1024x768)**: toolbar icon-only, chat as 288 px right drawer (collapsed by default on open of the sheet), sheet bottom drawer height `min(46vh, free height)`.
**Tablet (820x1180)**: this layout is native: toolbar, ribbon, map full width, chat and sheet as bottom sheets (46vh); two-finger pan/zoom; tools 44 px.
**Phone (390x844)**: top bar 48, ribbon 44, map, bottom bar 64 [Map] [Chat] [Sheet] [Order] [More]; tool group floats on the map's left edge; sheets 85vh.

## 5. Staff path and separation

- **Staff** is a sixth top tab, shown only to staff, in violet. Inside it the whole shell changes: violet header band with "Staff area" and the level chip; the ribbon becomes the queue ribbon: "{n} reports and {m} submissions need a decision. [Review next]".
- **Review next** (`GET /api/staff/queue/next`, API request marked P3) walks the queue in age order: item on the left, actions on the right, "Done, next" at the bottom. Moderate work becomes inbox-zero rather than tab browsing.
- Left sub-navigation inside Staff: Moderate (Reports, Support, Submissions, Alerts, Accounts) | Publish (Web editor, Icons and links, Content, Roll-outs, History, Banner, Connections) | Team (Roster, Audit log). Moderators do not see Publish.
- No private game chat, whispers, journals or GM notes anywhere in Staff (listing only).

## 6. Mobile behaviour

- **Bottom tab bar** (64 px + safe area): Home, Play, Characters, Library, Inbox. Active tab filled and labelled; Inbox has a count badge; Account and Staff are in the avatar menu. 44 px targets, labels always visible.
- **Ribbon** sits under the 60 px top bar, 52 px high, clamps to two lines, button on the right or full width on its own row below 360 px. Collapsible.
- **Journey steps** are one screen each (no wide stepper). The expanded current step is the entire Home screen for a new player.
- **Context rail** = the Inbox tab: Recap, Next sessions, Notifications as three stacked sections.
- **Table**: native (section 4). Landscape phone: map + right drawer; bottom bar turns into a left rail.

## 7. Responsive summary

| Size | Site | Table |
|---|---|---|
| 1440x900 | top tabs + ribbon + column + docked context rail | Command bar, right chat drawer docked, bottom sheet drawer |
| 1024x768 | tabs + ribbon + column; rail is a drawer | Command bar compact, icon toolbar |
| 820x1180 | tabs+icons, ribbon, drawer rail | tablet-native: toolbar, map, bottom sheets |
| 390x844 | top bar + ribbon + **bottom tab bar** | phone-native: bottom bar + sheets |

## 8. Strengths and weaknesses

**Strengths**
- Best for newcomers: the next step is always on screen; wrong turns are nearly impossible.
- Best phone behaviour (bottom tab bar is the platform's native pattern; table layout is already phone-first).
- Context rail keeps recap, schedule and inbox one glance away without a page.
- Queue mode turns staff moderation into a short loop.
- Command bar gives the labelled-buttons fix (T-07) for free.

**Weaknesses**
- The ribbon can become nagging for experienced users; snooze/collapse mitigate but add settings.
- Library and Community items are one menu deeper (Library > Compendium = 2 clicks) and there is no palette, so deep pages are less discoverable than in A.
- The ribbon depends on `GET /api/me/next` being right in every state; a wrong ribbon is worse than none (it tells the user to do the wrong thing). Needs the state machine in the backend and tests for every state (Gremlin).
- Three navigation patterns to build (top tabs, drawer rail, bottom bar) and keep accessible.
- Command bar at desktop gives up the Roll20-like rail the owner asked for (drawers and a toolbar instead).
- Narrow 52 rem content column wastes width on large monitors for list-heavy pages (compendium, staff tables).

## 9. What I would cut in Chronicle

- The sidebar and the command palette.
- Dashboard card grid on Home (Home is a story, not a control panel).
- Floating windows as the default (floats remain available).
- Free-form layout editing at the table (View menu has three presets only).
- The staff multi-tab strip (replaced by queue and grouped sub-nav).
- Nav items for unbuilt pages; Sound toggle; Arrange bars; prototype controls.
- Any ribbon on the table or in dialogs.

## 10. Build list for Prism (if chosen), in order

1. `renderNav('chronicle')`: top tabs, bottom tab bar (phones), section pages with sub-tabs.
2. Ribbon component (`GET /api/me/next`), snooze/collapse state, live announcement, tests for every state key.
3. Home: guest, journey (inline steps), returning (story card), GM phases.
4. Context rail (Recap, Next sessions, Inbox) with drawer behaviour and Inbox tab.
5. Game room one-screen with pinned bar.
6. Table Command layout: toolbar, ribbon, drawers, bottom sheet, phone bottom bar; window manager (README 4).
7. Staff shell: violet, queue ribbon, Review next.

Acceptance criteria (excerpt): ribbon visible without scrolling on every site page at all four sizes; the ribbon's primary button equals the next step the server returned; J1 at most 6 with 0 unguided decisions; J2 1; bottom tab bar items are 64 px tall and labelled; no horizontal scroll anywhere; Command table has no horizontal scroll at 320 px.
