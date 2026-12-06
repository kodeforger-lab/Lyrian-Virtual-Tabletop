# Design decisions (Lead sign-off log)

## D-001 Site flow  (2026-11-22 04:20, Lead)
Source: docs/ux/DECISION.md (Wayfinder). Sign-off: **A "Hearth" is the default shell, with the two amendments** (next-step card on Home driven by `GET /api/me/next`; bottom tab bar on phones).
- **B "Chronicle" is built as a second renderer** behind `data-flow="chronicle"` because it scored within 5 points of A and wins when mobile or learnability is weighted up. It reuses the same nav array, so the cost is one renderer plus the ribbon component. Prism builds it after the v0.2 pages, not before.
- **C "Workbench" is NOT built.** It scored 47% and was the only flow where a half-finished version is worse than none (tab manager = accessibility trap). Its two good ideas are kept as features inside A: the split live preview beside the editor, and the pop-out windows at the table.
- The flow switch is a user setting (Account > Display), default hearth, so the owner can compare A and B on the same data.
Alternatives rejected: ship all three flows at once (triples the QA surface); pick B outright (three navigation patterns, a ribbon state machine whose wrong state tells users the wrong thing).
What A and B lose: A has no persistent "what next" bar outside Home; B hides Library/Community one menu down and has no command palette (palette is added to both because it is cheap).

## D-002 Table layout  (2026-11-22 04:20, Lead)
The table prototype (docs/prototype-table.html) now has a responsive shell: Menu button and compact header under 1180px, tool rail becomes a top bar under 820px, windows become bottom sheets on phones (one at a time), automatic non-overlapping window placement on larger screens (manual drags are respected, "Reset window positions" re-tidies), compact player strip on phones, turn-order window, true pop-out windows. Prism ports this behaviour into public/table.html. Wayfinder's three table concepts (Classic, Command bar, Theater) are reviewed against this version; Classic stays the default (matches the owner's Roll20-like direction), the others are documented, not built, unless time remains after v0.3.


## D-003 Table concepts, window rules and decision gates  (2026-11-22 13:10, Wayfinder)
Source: docs/ux/DECISION.md, docs/ux/audit.md section 7, docs/ux/acceptance.md section 6 and 7. Scores for the site flow were A 395, B 390, C 235 (A with amendments 420 of 500).
- **Table concepts reviewed against the responsive prototype** (file `/home/claude/lyrianvtt/index.html`; `docs/prototype-table.html` in the repo is still the old one). Classic is the default at >= 1024; below that the tool strip on top plus bottom sheets (this is Command bar's phone behaviour already present in the prototype). Theater is deferred as opt-in "Streamer mode". The prototype fixes horizontal overflow (T-01) and window-on-window overlap; it still leaves T-03 (24% free map at 1440 with three panels), T-21 (landscape phone 844x390 unreachable quick bar) and T-22 (phone strip height, panels not sheets).
- **Window rules (shared by all layouts, docs/ux/README.md section 4):** docks resize the stage (min 560x320), at most two floating windows (a third closes the oldest unpinned), positions remembered per user and device, GM can save a table default, hold W to peek, always-visible initiative ribbon and "Pause or change this", pop-outs only from a user gesture with the main window owning the one event stream (BroadcastChannel to pop-outs).
- **Gate for adding Chronicle's persistent ribbon to Hearth:** decided in advance in docs/ux/acceptance.md section 6 (five walkthroughs; added if two or more fail at the same screen, or if W1 or W2 miss the primary action on the first screen).
- **Open owner questions** (DECISION.md section 9): message-board scrolling in the one-screen room, moderator/admin capability split, table in same window vs new tab, phone tab bar (accepted by Lead), Streamer mode schedule, "Play" vs "Enter game" wording.
Alternatives rejected: build all three table layouts (triples QA); keep three overlapping floating windows with free placement only (map covered, T-03).
