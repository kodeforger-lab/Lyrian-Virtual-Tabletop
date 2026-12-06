# Decision: which flow (v0.1)

Date: 2026-11-22. Author: Wayfinder. Decider: Lead (Claude), with the owner (Kode) free to overrule. Status: **recommended**, pending Lead sign-off.

## 1. Recommendation in one paragraph

Build **Flow A "Hearth"** as the site shell (left sidebar grouped Play / Library / Community / Account, personal dashboard, command palette), with two named amendments taken from B and nothing taken from C: (1) the **next-step card** at the top of Home, driven by `GET /api/me/next`, which is B's ribbon idea at the cost of one component instead of a global bar; (2) the **bottom tab bar on phones** (`data-phonenav="tabs"`). For the table, ship **Classic** at 1024 px and up and the **Command bar** layout below 1024 px, both under one shared window manager (README section 4) with an always-visible initiative ribbon, a labelled rail, a persistent "Pause or change this", and pop-out windows. **Theater** (auto-hiding translucent HUD) is deferred to an opt-in "Streamer mode" after v0.3.

## 2. How the three were scored

Scores are 1 to 5 (5 is best; for cost and risk 5 means cheap and low risk). Weights sum to 100. The scores come from the flow documents; the reasoning for each is in the cell notes below the table.

| Criterion (weight) | A Hearth | B Chronicle | C Workbench |
|---|---|---|---|
| Clicks to first game (15) | 4 | 5 | 3 |
| Discoverability of features (10) | 5 | 3 | 3 |
| Learnability for a newcomer, fewest wrong turns (10) | 3 | 5 | 2 |
| Mobile fit (15) | 3 | 5 | 2 |
| Implementation cost (15, 5 = cheap) | 4 | 3 | 1 |
| Risk: schedule, accessibility, correctness (15, 5 = low) | 4 | 3 | 1 |
| Fit to the owner's stated direction (10) | 5 | 3 | 4 |
| Staff vs player separation and staff workflow (10) | 4 | 4 | 4 |
| **Weighted total (of 500)** | **395 (79%)** | **390 (78%)** | **235 (47%)** |
| A with the two amendments | 420 (84%) | | |

The amended row raises A's learnability from 3 to 4 (next-step card) and mobile from 3 to 4 (bottom tab bar), and lowers nothing: the card is one component, the tab bar is one CSS switch (`--tabbar-h`). I show it separately so the adjustment is visible and can be challenged.

### Click counts (interactions, counting rule in README section 3)

| Journey | Prototype | A | B | C |
|---|---|---|---|---|
| J1 guest to inside a live game, new player with a file | 10 | 7 (6 live; 5 with intent-preserving join) | 6 (5 live; 5) | 8 (7 live; 6) |
| J1 unguided decisions (places with 3+ options and no hint) | n/a | 0 on the path, 10 other destinations visible | **0** | 2 |
| J2 returning player, session live | 3 | **1** | **1** | **1** |
| J3 GM starts a prepared session | 4 | **2** | **2** | **2** |
| J4 GM new game to started session | 7+ | 5 | 4 (6 with all prep) | 4 |
| J5 moderator, top report | 4 | 3 | **2** (repeats per item) | 3 |
| J6 admin, to the Publish click | 6 | 4 | 4 | 4 (with live preview beside) |

### Notes on the cells

- **Clicks**: the differences are small and mostly in J1 and J4. B wins J1 because inline steps remove page changes; C loses because each step opens another tab.
- **Discoverability**: A shows every destination all the time and adds a palette; B hides Library and Community items one menu down and has no palette; C hides things in flyouts and tabs.
- **Learnability**: B's ribbon removes wrong turns completely; A's card does it only on Home; C asks newcomers to understand tabs inside a browser tab.
- **Mobile**: B's bottom tab bar and phone-first Command table are native. A is a drawer unless amended. C has three separate fallbacks (card switcher, bottom bar, sheets) and no native small-screen form.
- **Cost**: A is a standard shell (and is already built by Prism, see 6); B needs three navigation patterns and a correct state machine; C needs a tab manager, dock, split view, restore, and a full-bleed chrome mode.
- **Risk**: C is the only one where an unfinished version is worse than none (a half-working tab manager is an accessibility trap). B's risk is a wrong ribbon telling users the wrong thing.
- **Owner fit**: A keeps the Roll20-like layout the owner asked for (rail left, chat right, strip bottom, collapsible chat, iconic buttons with hover names). C fits pop-outs and streamers best but needs auto-hide, which the owner's "tool switching that hides the map is a failure" note argues against by instinct. B replaces the rail with a toolbar and the chat with a drawer.
- **Staff**: all three get the same violet shell and grouped nav. B adds queue mode (needs one more endpoint), C adds the split editor. Equal enough that this criterion does not decide.

### Sensitivity: when the answer changes

| If we weight ... | Result |
|---|---|
| Mobile at 30 instead of 15 | B 465, A 440: **B wins** |
| Cost and risk at 5 each instead of 15 | B 330, A 335, tie |
| Learnability at 30 instead of 10 | B 430, A 435, tie |
| Mobile 30 and learnability 30 | B 505, A 470: B wins |
| Defaults (above) | A 395, B 390: tie, A edges |

The honest reading: **A and B are close; C is not competitive in v0.x.** The choice between A and B depends on how phone-heavy and newcomer-heavy the audience is. We do not have usage data (and the project forbids telemetry), so the recommendation takes the option that is cheaper to be wrong about: A plus the two amendments gets most of B's phone and newcomer value for a small fraction of its cost, and leaves B's ribbon as an add-on if v0.2 walkthroughs show newcomers stalling (section 7).

## 3. Reasons for A with amendments

1. **Lowest risk with most of the value.** Hearth is the standard, well understood shell. One persistent sidebar means no one is ever lost, and J2 and J3 are as short as in any other flow (1 and 2 interactions).
2. **It matches what the owner asked for.** Roll20-like table with a tool rail left, chat right (collapsible), strip bottom, and a clear split between GM and player. The owner's collapsible-chat and iconic-button-with-hover-name notes are kept literally.
3. **The best ideas in B are separable.** The next-step data (`/api/me/next`) is the same for a card or a ribbon. Taking the card now and the ribbon later is cheap; taking B whole is not.
4. **Mobile is solved without B's full model.** The sidebar groups map one-to-one to bottom tabs (Home, Play, Library, Community, Account), so the amendment is a CSS switch plus a bar component, not a second IA.
5. **C's strengths are real but narrow** (staff editing beside the live page, multi-monitor GMs). The editor gets a two-column layout inside a normal page, and pop-outs are in every flow, so the two things C does best are retained without a tab manager.
6. **Reversibility.** The nav is one data array rendered by `renderNav(flow)`. Switching flows later changes the renderer, not the pages. Gremlin's tests target `data-testid` and routes, which do not change.

## 4. Amendments in detail

| Amendment | From | What | Cost | Acceptance |
|---|---|---|---|---|
| Next-step card | B | First card on Home from `GET /api/me/next` (copy.md section 11); same button as the top-bar Play button; first-visit "Get ready" checklist | one component, one endpoint | every state key renders; button equals the server's `primary.action`; no scroll needed at 1440x900 |
| Phone bottom tab bar | B | `<html data-phonenav="tabs">` under 600 px: Home, Play, Library, Community, Account; 64 px, labelled; the slide-over drawer remains for the full list | one component, one token | tab targets 64 px tall, labels visible, bar never covers the sticky primary action (that bar sits above it) |

If either amendment is refused, A still stands as specified in `flow-A.md`.

## 5. The table

| Width | Layout | Notes |
|---|---|---|
| >= 1280 | **Classic**: rail left (64 px, labels on by default), chat right (340, resizable, collapsible), strip bottom, docks beside the rail and between stage and chat | window manager README section 4 |
| 1024-1279 | **Classic compact**: chat 288 and sheet share the right dock | |
| 600-1023 | **Command bar tablet**: toolbar, ribbon, map, bottom sheets | |
| < 600 | **Command bar phone**: bottom bar + sheets | |
| any desktop | switch in Menu: Classic / Command bar (3 presets, no six-knob popover) | GM can save the table default |

Always, in every layout: the **initiative ribbon** (T-02), a **persistent Pause or change this** (T-13), labelled rail or toolbar (T-07), docks resize the stage (T-04), **GM Controls docked, not floating over the centre** (T-05), keyboard-movable tokens and windows (T-20), 44 px targets on touch (T-08), no text under 12 px (T-09).

**Starting point**: the updated table prototype already has the phone/tablet shell (tool strip on top, bottom-sheet windows, auto-placement; see audit section 7). Prism should start from it and add what it lacks: landscape phones (T-21), phone panels as bottom sheets and a smaller strip (T-22), the ribbon, the safety control, window limits and keyboard access.

**Pop-outs** (owner requirement) are in every layout: sheet and GM controls are the common ones; mechanics, fallbacks and state sharing in README 4.3.

**Theater is deferred.** Reasons: auto-hide and translucency carry the highest accessibility cost (contrast over arbitrary maps, discoverability, keyboard and touch reach) and need the pop-out sync work first. When pop-outs are solid and Gremlin has the visual contrast scan, build it as opt-in "Streamer mode" (HUD pinned by default, auto-hide opt-in). Tokens for it already exist (`[data-table="theater"]`, `--hud-bg`).

## 6. Evidence from the build so far

Prism built the Hearth shell first (sidebar, top bar, drawer on phones) from the interim guidance. My review (`team/COMMS.md`, Wayfinder -> Prism 01:40) found no horizontal overflow at any of the four sizes, one h1 per route, a one-row phone header, and a drawer that returns focus. That does not prove A is better, but it shows the cost side of the scores is real: the shell, drawer, tokens and nav array were done in under an hour; the flows B and C need components that do not exist yet (ribbon, tab bar, tab manager, dock, split).

## 7. What the other two lose, explicitly

### If B "Chronicle" is not chosen we lose

- **The ribbon on every page.** A newcomer who skips Home never sees a prompt except the top-bar Play button and the sidebar. This is the largest loss, and the main reason to keep B's ribbon as an optional later add.
- **Journey steps inline on Home.** A's card names the next step but the step happens on its own page (one more page change in J1: 7 vs 6).
- **The context rail** (recap, next sessions, inbox always one glance away). Replaced by Home cards and the bell popover; recap is a card on the game room.
- **Queue mode for staff** ("Review next" loop). Staff use the grouped list instead; add later with `GET /api/staff/queue/next` if staff ask.
- **Phone-first Command bar as the desktop table** and the five-tab top navigation. We keep Command bar on tablets and phones and the bottom tab bar, so the mobile loss is small.
- **A calmer single narrow column on Home.** Hearth's dashboard is denser.

### If C "Workbench" is not chosen we lose

- **Page tabs and workspace restore** (returning to exactly the pages you had open).
- **Split view in general** (rulebook beside a sheet). We keep a purpose-built two-column Web editor with a live preview.
- **Flyouts and the dock** as a way to keep inbox/recap beside any page; Hearth uses the bell popover and Home cards.
- **Theater as the default table**: full-bleed map with translucent, auto-hiding HUD. Streamers and multi-monitor GMs keep pop-outs but lose the most immersive single-window layout until "Streamer mode" ships.
- **Lowest chrome per page** (44 px bar, 14 px type). Power users who wanted density can choose Compact density later (`data-density`).

## 8. Risks of the recommendation and mitigations

| Risk | Mitigation |
|---|---|
| Newcomers wander the sidebar | Next-step card + first-visit checklist + state-aware Play button. Review in v0.2 usability walkthroughs; if two or more of five walkthrough participants stall at Home, add B's ribbon (flow-B section 1) behind `data-flow`. |
| Dashboard becomes a junk drawer | Fixed card list in flow-A section 2; additions need a COMMS request to Wayfinder. |
| Sidebar steals width on laptops | Collapses to an icon rail under 1024 with a Menu button (UX-P02 asks Prism for the button). |
| Classic table is cramped at 1024 | Compact rules: one right dock shared by chat and sheet; panels float; pop-out recommended. Verified by acceptance checks at 1024x768. |
| Amendment (phone tabs) adds a second mobile pattern next to the drawer | The tab bar is the primary phone navigation; the drawer opens from the "More" item only. |

## 9. Open questions for the owner

1. The game room must fit one screen. The **message board** is a feed. Is a feed that scrolls inside its own view acceptable (as chat is), or should it paginate? Default in the spec: it scrolls inside its own Board view and the Overview shows the latest five posts without scrolling.
2. **Moderators see no Publish group** (page and content tools). Confirm that is the intended split between the two staff levels, given "access level determines which capabilities each sees".
3. Should the table open in the **same window** (recommended) rather than a new tab, given pop-outs are separate windows by design?
4. Is the **phone bottom tab bar** amendment accepted?
5. Should **Streamer mode** (Theater) be scheduled after v0.3, or dropped?
6. The "Play" label: the owner's word is "Enter game" in the room and "Play" in the header. Spec uses state-aware wording ("Enter the table", "Open game room"). Confirm.

## 10. Implementation order and checkpoints

1. v0.1: nav array + Hearth shell (done), tokens (done), cookie notice in flow, tablet Menu button (UX-P01, P02).
2. v0.1/v0.2: `/api/me/next` + next-step card + top-bar Play; game room one-screen with pinned action bar; sign-in return and intent.
3. v0.2: staff shell (violet, grouped, capability-based); table Classic + window manager + ribbon; tablet/phone table; pop-outs; command palette; phone tab bar.
4. v0.2 checkpoint: five usability walkthroughs (acceptance.md section 6). Outcome decides whether B's ribbon is added.
5. v0.3: accessibility pass against `a11y-checklist.md`, responsive pass at the four sizes, Gremlin re-runs the acceptance checklists.
