# Flow C: "Workbench"

A windowed workspace. Open pages are **tabs** in a strip; a slim **activity bar** on the left opens sections; a **docked side panel** on the right keeps the inbox, the recap and rulebook search beside whatever page is open. Two pages can sit side by side. The workspace is restored when you come back. Table layout: **Theater** (map-first, translucent HUD, auto-hiding panels, pop-out windows by default).

`<html data-flow="workbench" data-table="theater">`. Shared sitemap, rules, window manager: `README.md`. Evidence IDs refer to `audit.md`.

**Who it suits**: GMs who run a lot at once, streamers, people with two monitors, and staff (who edit a page while looking at the live page). It treats the site as a tool you leave open all evening.

## 1. Navigation model

**Structure**: top bar (44 px), tab strip (40 px), activity bar (56 px, left), content, dock (360 px, right, collapsible). One page = one tab. The first tab is **Start** (pinned, cannot be closed).

```
+-----------------------------------------------------------------------------------------------+
| LyrianVTT  [ Search or jump to     Ctrl K ]                 [Enter the table] (bell) (theme) (You)|44
+---+-------------------------------------------------------------------------------------------+
|   | [Start] [Games x] [The Sunken Archive room x] [Characters x] [Rulebook x]  [+]   [tabs v] |40
| H +-----------------------------------------------------------------+-------------------------+
| P |                                                                 | DOCK                    |
| C |  page content (full width, 16 px padding, 14 px type)           | [Inbox][Recap][Rules]   |
| L |                                                                 |                         |
| M |  (optional second pane when "Open to the side" is used:)        | Velka invited you ...   |
|   |  +---------------------------+-----------------------------+   | [Accept]                |
| S |  | Character sheet           | Rulebook: chapter locator   |   |                         |
|   |  +---------------------------+-----------------------------+   |                         |
+---+-----------------------------------------------------------------+-------------------------+
 H Home/Start  P Play  C Characters  L Library  M Community  S Staff (violet, staff only)
```

- **Activity bar**: five icons (Start, Play, Characters, Library, Community) plus Staff for staff. Click an icon: a **flyout** lists that section's pages; choosing one opens it in a tab (or focuses it if already open). Names show on focus, hover, and always in the expanded bar (Alt+B toggles 56 px icons / 200 px icons with names; default expanded on first visit).
- **Tabs**: `role="tablist"`. Left/Right moves, Home/End jump, Delete closes the focused tab, `F2`-free (no rename). Middle-click or the x closes. Drag to reorder (keyboard alternative: tab menu > Move left / Move right). Overflow: the "tabs" button lists all open tabs. Max 8 open (opening a ninth closes the least-recently-used unpinned tab, with undo in the toast "Closed {tab}. Undo"). Pin keeps a tab and shrinks it to its icon.
- **Dock**: panels Inbox, Recap and schedule, Rulebook finder (search titles, open official page), Help. Toggle with the dock button or `]`. Collapsed it is a 40 px strip with unread count. Resizable 280 to 480 px. Under 1280 it becomes a drawer.
- **Split view** (>= 1280): tab menu > **Open to the side** puts a second tab in a right pane (divider drag or keyboard arrows). Two panes maximum. Useful: Character sheet next to the Rulebook locator; Web editor next to the live page.
- **Palette**: Ctrl+K opens anything into a tab ("Open ... in a new tab" and "Open to the side" are actions). It also lists open tabs.
- **Restore**: tabs, pins, dock state and split are saved per account (and per device) and restored on the next visit: "Welcome back. We reopened 3 tabs. [Start fresh]".
- **Deep links and Back**: every tab has its own hash route; the browser's Back button moves between *tab focus states* in this window, it does not undo tab opens. Copying the URL copies the focused tab's route. (Cost and risk: section 8.)

### Breakpoints

| Width | Activity bar | Tabs | Dock | Split |
|---|---|---|---|---|
| >= 1280 | 56 or 200 px | full strip | docked 360 | yes |
| 1024-1279 | 56 px | full strip | docked 288, collapsible | no (one pane) |
| 600-1023 | bottom bar 64 px (5 icons+labels) | **"Tabs (3)" button** opens a card switcher | drawer | no |
| < 600 (390) | bottom bar 64 px | "Tabs (3)" card switcher | bottom sheet | no |

## 2. Home / dashboard composition: the Start tab

```
+-----------------------------------------------------------------------------+
| CONTINUE                                                                    |
| The session for The Sunken Archive is running.        [ Enter the table ]   |
| GM Rook · 3 of 5 here · you play Misen Tenga                                |
+--------------------------------------+--------------------------------------+
| RECENT                               | PINNED                               |
|  The Sunken Archive (room)           |  Rulebook: Combat                    |
|  Misen Tenga (sheet)                 |  Compendium: Marsh Stalker           |
|  Compendium: Bog Imp                 |  [Pin this page]                     |
+--------------------------------------+--------------------------------------+
| START SOMETHING                                                             |
| [Find a table] [Create a game] [Import a character] [Open the rulebook]     |
+-----------------------------------------------------------------------------+
| YOU RUN (GM)   Ashes of the Ninth Bell   3 of 4 ready  [Start session] [Set up]
+-----------------------------------------------------------------------------+
```

- **Guest**: Start has three cards (Look at open tables, Read the rulebook, Browse the compendium) and a Sign in button. The Continue card is "Sign in to join a game, or look at the open tables first."
- **New player**: Continue card becomes **Get started** with three buttons that open tabs: *Bring a character*, *Find a table*, *Read the rules*. Each completes itself; the card ends when all three are done.
- **GM**: **You run** card (as in Hearth).
- **Staff**: Start shows the staff queue counts as a violet card; the Staff activity icon carries a count badge.
- The Start tab is the only dashboard. Every other tab is a full-width working page.

## 3. Paths

### J1: new player (guest on Home to inside a live game)

1. Sign in.
2. Continue with Google.
3. Start: **Bring a character** (opens the Characters tab).
4. Choose the file (imported).
5. **Find a table** (card button on Characters, or Start; opens the Games tab).
6. **Join** (the room opens in a new tab and takes focus; character is chosen).
7. **I am ready** (or **Enter game** if live, which implies ready).
8. **Enter game** (opens the Table tab, full window).

**8 interactions (7 if live).** With intent-preserving join: Join (1) > Google (2) > Bring a character (3) > file (4) > ready/Enter (5-6) = 6.
Unguided decisions: **2** (which tab to use after the Start tab's three buttons; whether to close tabs). Each step opens a *new* tab, so a first-time user must understand tabs to feel oriented.

### J2: returning player, session live

Top-bar **Enter the table** (1) from any tab. Or open the browser and the table tab is already restored; focus it (1). **1 interaction.**

### J3: GM, prepared game, start session

Start > **Start session** on the You-run card (1) > **Go to the table** (2). **2.** The room tab remains open beside the table tab for later.

### J4: GM, new game to session started

Start: **Create a game** (1) > name + Create (2) (room tab opens, GM view) > **Start session** (3) > **Go to the table** (4). **4 interactions.** (B and A are 4 and 5.)

### J5: moderator, top report

Staff activity icon (1) restores or opens the **staff workspace**: Reports tab, Support tab, and the dock showing the queue; open the first report (2); set status (3). **3.**

### J6: admin, publish an edit

Staff (1) > Web editor (2; opens beside a live preview in split view) > choose page (3) > ... > **Publish** (4). **4**, and this is where C is clearly best: the editor and the live page are side by side with no mode switch.

## 4. Table: Theater

Map first. Everything else is a translucent HUD that can hide, or a separate browser window. In the workbench the table is a tab that runs **full-bleed**: the tab strip and activity bar auto-hide (reveal at the top or left edge, or with Esc).

```
1440 x 900, player, HUD in Auto-hide mode (shown here with everything revealed)
+-------------------------------------------------------------------------------------------------+
|(Session running · Marsh crossing)(Menu)   [> Marsh Stalker][Misen Tenga][Rook][Bog Imps x2][+1]   [Pause or change this][Chat 3]|
|                                                                                                 |
|[Move]                                                                          +-----------------+
|[Meas]                                                                          | CHAT (overlay)  |
|[Draw]                       F U L L - B L E E D   M A P                         | Rook: I hold    |
|[Eras]                                                                          | GM: Mist hangs  |
| ...                                                                            | [Message ][Send]|
|[Sheet*]                                                                        | (pin open)      |
|[Order]                                                                          +-----------------+
|[More v]                                                                                          |
|                    +--------------------------------------------------------+                    |
|                    | MT  HP 28/60 Mana 2/11 RP 6/8 AP 4/4 [Light Attack][Save][Initiative]      |   |
|                    +--------------------------------------------------------+                    |
+-------------------------------------------------------------------------------------------------+
  * Sheet, GM controls, Compendium, Journal open as POP-OUT windows by default (second monitor),
    or as translucent floating panels if pop-outs are blocked or unwanted.
```

- **HUD elements**: top-left session chip and Menu; top-centre **initiative ribbon** (translucent chips, always visible, never auto-hides); top-right **Pause or change this** (always visible) and Chat toggle with unread badge; left tool rail; bottom-centre quick bar (player) or scene strip (GM); right chat overlay.
- **Auto-hide mode** (the Theater signature, opt-in; default is **Pinned** so nothing disappears for a new user): the rail slides to a 14 px handle, the quick bar slides down, chat fades to a three-line ticker. They return on pointer move to the edge, keyboard focus, `T` (tools), `Q` (quick bar), `C` (chat), a message arriving (chat ticker only), or a touch on the edge handle (24 px hit area). A **Pin** icon on each panel keeps it open. When a non-Move tool is active a small tool chip stays visible so the current mode is never hidden. Auto-hide is opt-in; it switches itself off while the user is navigating by keyboard (any panel holds focus-within and stays open) and under `prefers-reduced-motion`, and it is never applied to the ribbon or the safety button. Screen readers cannot be detected reliably, so hidden panels are only visually moved: they stay in the DOM and in the tab order and focusing them reveals them.
- **Translucency**: text-bearing HUD uses `--hud-bg` (alpha >= 0.85, verified for white, mid-grey and black maps in `contrast.md`). Pure decoration may use `--glass`. Backdrop blur is optional (`--table-hud-blur`) and off under `prefers-reduced-transparency` or `prefers-contrast: more` (HUD becomes opaque).
- **Windows**: the default for **sheet, GM controls, compendium, journal, turn order list** is **pop-out** (README 4.3). If the browser blocks pop-ups or the device is touch, they become translucent **floating panels** (max two, README 4.2) that can dock to an edge. A single-monitor player can Dock the sheet to the right (stage resizes, never under 560 px).
- **GM**: GM controls pop out by default; the scene planner slides up from the bottom edge and collapses to a 40 px chip (current scene, Preview, Go live). GM Controls groups: Party | Scene | Monsters | Table tools (Fog, Loot, Compendium, Status).
- **Chat** is a real right column only if the user docks it (then it behaves like Classic); otherwise an overlay.
- **Safety**: the top-right button never moves and never hides.

**Compact (1024x768)**: same HUD; chat overlay 288 px; pop-outs recommended.
**Tablet and phone**: Theater needs hover and a precise pointer. Below 1024 px or under `pointer: coarse`, the table switches to the shared tablet/phone layout (README 4.4) with the HUD **Pinned**; auto-hide is not offered on touch (it fails discoverability and reach). This is the main cost of C: it has no native small-screen form.

## 5. Staff path and separation

- **Staff** activity icon, violet, with a count badge. Opening it switches the workspace to the **staff profile**: tab strip band turns violet with "Staff area {level}"; tabs: Reports, Support, Submissions (restored from last time); dock shows the queue counts and the audit trail.
- **Flyout groups**: Moderate | Publish | Team (as in A and B). Moderators see no Publish group.
- **Web editor**: opens with a live-page preview in the second pane (split), page picker in the editor pane, **Test view** device buttons (Desktop / Tablet / Phone) kept from the prototype, Publish / Discard / Undo. Under 1280 px there is no split: the preview opens as a second tab.
- No private game chat, whispers, journals or GM notes (listing only).
- Staff work is also the strongest argument for C: two reports side by side, the editor beside the page, the audit log in the dock.

## 6. Mobile behaviour

- **Site**: the activity bar becomes a bottom bar (5 icons + labels); the tab strip becomes a **"Tabs (n)" button** at the top that opens a card switcher (title, close, reorder by buttons); the dock is a bottom sheet from the bell; no split; Start tab is the only dashboard. Behaviour is serviceable, not native; this is the weakest small-screen story of the three.
- **Table**: shared phone layout (bottom bar, bottom sheets). Pop-outs and auto-hide are off.
- Tab restore on phones restores only the last two tabs.

## 7. Responsive summary

| Size | Site | Table |
|---|---|---|
| 1440x900 | activity bar + tabs + content + dock, split available | Theater, pop-outs, auto-hide optional |
| 1024x768 | activity bar 56 + tabs + dock 288, no split | Theater, HUD pinned by default |
| 820x1180 | bottom bar + Tabs button + drawers | tablet layout (shared), HUD pinned |
| 390x844 | bottom bar + Tabs button | phone layout (shared) |

## 8. Strengths and weaknesses

**Strengths**
- Best for power users: staff (editor beside the page), GMs (several things at once), streamers and multi-monitor setups.
- Most map area at the table; pop-outs are the default.
- Workspace restore makes returning almost free (J2 is 1 and the page you left is still open).
- Lowest page-chrome overhead per page (44 px top bar, 14 px type, 16 px padding).

**Weaknesses**
- Steepest learning curve for newcomers: "tabs inside a tab" confuses people; each step opens another tab; J1 is the longest (8) with two unguided decisions.
- Highest build cost and risk: tab manager (roving tabindex, reorder, overflow, restore), dock, split panes, deep-link and Back semantics, pop-out sync, full-bleed table chrome auto-hide. Every one is an accessibility trap if done halfway.
- Auto-hiding HUD hurts discoverability, keyboard and low-vision users, and does not work on touch; translucency needs the contrast guard in section 4.
- No native phone/tablet form: three separate small-screen fallbacks to build and test (card switcher, bottom bar, sheets).
- More state to persist and reconcile (workspace per account and device), more edge cases for Gremlin.

## 9. What I would cut in Workbench

- The ribbon and any guided journey (Start tab only has a short "Get started" card).
- Sidebar groups as a persistent list (replaced by flyouts and the palette).
- Dashboard widgets beyond Continue, Recent, Pinned, Start, You run, Staff queue.
- Free-form drag of tabs between windows (no tab tear-off; pop-out is only for table panels).
- More than two panes; more than eight tabs.
- Auto-hide as the default (it is opt-in).
- Animated transitions beyond 120 ms fades (and none under reduced motion).
- Nav items for unbuilt pages; Sound toggle; Arrange bars; prototype controls.

## 10. Build list for Prism (if chosen), in order

1. Workspace manager: tab state model, router integration, restore, max-tab rule, undo.
2. Tab strip (tablist pattern), activity bar and flyouts, dock panels, palette.
3. Start tab; staff profile.
4. Split view (>= 1280) with keyboard-accessible divider.
5. Game room one-screen layout (still needs the pinned action bar).
6. Table Theater: HUD pieces, Pinned and Auto-hide modes, pop-out defaults, window manager (README 4), plus the shared phone/tablet layouts.
7. Mobile fallbacks (card switcher, bottom bar).

Acceptance criteria (excerpt): a keyboard user can open, focus, reorder and close tabs without a mouse; closing the last non-Start tab returns to Start; restore after reload reopens the same tabs; Theater HUD never auto-hides the safety button or the ribbon; with Auto-hide on, tabbing into any hidden panel reveals it and under `prefers-reduced-motion` nothing hides; text over the HUD passes contrast over white, grey and black maps; J2 is 1.
