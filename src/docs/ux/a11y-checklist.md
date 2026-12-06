# Accessibility checklist (WCAG 2.2 AA, project rules)

Owner: Wayfinder. Used by: Prism (build), Gremlin (automate), Lead (release gate).
Each item has an ID so bugs and tests can cite it (`A11Y-K03`). "Auto" = Gremlin can test it with Playwright/axe-style checks; "Manual" = a person with a keyboard or screen reader checks it once per version (record in `team/logs/gremlin.md`).
Project rules that go beyond AA: 44 px targets on touch, text never below 12 px, 320 px reflow, no information by colour alone, reduced motion respected, every drag has a keyboard or tap alternative.
Colour contrast is already verified by `docs/ux/tools/contrast.py` (186 pairs, 0 failures; results in `contrast.md`). Re-run it whenever `public/css/tokens.css` changes; it must stay at 0 failures.

## 1. Page structure and landmarks

| ID | Requirement | Test |
|---|---|---|
| A11Y-S01 | Every route has exactly one `h1`, and it is the first heading in `main`. Heading levels do not skip (no h1 then h3). Known open: `#/create` has no h1, games list goes h1 to h3 (BUG-024). | Auto |
| A11Y-S02 | Landmarks: one `header` (banner), one primary `nav` with `aria-label="Main"`, one `main` with `id="main"`, one `footer` (contentinfo). Extra navs (breadcrumbs, footer links, staff area menu) have distinct `aria-label`s. | Auto |
| A11Y-S03 | A "Skip to main content" link is the first focusable element, visible on focus, and moves focus to `main` (`tabindex="-1"`). On the table it also offers "Skip to the map". | Auto |
| A11Y-S04 | `document.title` changes on every route change to `<Page> - LyrianVTT`; on the table `<Game> - Table - LyrianVTT`; pop-out windows `<Panel> - <Game> - LyrianVTT`. | Auto |
| A11Y-S05 | On route change focus moves to the new `h1` (`tabindex="-1"`), and a polite live region announces the new page title. Browser Back restores the scroll position and puts focus on the control that opened the page when it still exists. | Auto |
| A11Y-S06 | `lang="en"` on `html`; any rulebook quotation in another language is not expected, but names such as "Lyrian" need no markup. | Auto |
| A11Y-S07 | Zoom 200% and text-size "Extra large" (125%): no clipped text, no horizontal scroll, no overlapping controls. At 320 px wide the page reflows to one column (the table is exempt for the map canvas only, which may scroll in two dimensions; all controls still reflow). | Auto + Manual |
| A11Y-S08 | The cookie notice is in the document flow (not fixed over content), has `role="region" aria-label="Cookie notice"`, comes before the footer in tab order, and never hides the sticky Play bar. | Auto |

## 2. Keyboard

| ID | Requirement | Test |
|---|---|---|
| A11Y-K01 | Every function works with the keyboard alone: links, buttons, menus, drawers, dialogs, tabs, the command palette, the table toolbar, windows and token movement. | Manual + Auto smoke |
| A11Y-K02 | Tab order follows the visual order: skip link, brand, top bar actions, navigation, main content, footer. No positive `tabindex`. Drawers that are closed are `inert` or `display:none` so their links are not in the tab order. | Auto |
| A11Y-K03 | Focus is always visible: 2 px `--focus` outline with 2 px offset plus the halo from `tokens.css` section 6, on every focusable element including ones inside windows, the map toolbar and the HUD. `outline:none` is not allowed without a replacement. Forced-colors mode shows a system outline. | Auto (computed style) + Manual |
| A11Y-K04 | Modals and drawers (phone navigation, Pause or change this, confirmation dialogs, character picker): `role="dialog"` or `alertdialog`, `aria-modal="true"`, labelled by its heading, focus moves in on open, Tab and Shift+Tab are trapped, Esc closes (except an in-flight destructive confirm that has its own Cancel), focus returns to the opener. Page behind is `inert`. | Auto |
| A11Y-K05 | Menus and tab lists use the arrow-key pattern: one tab stop, Left/Right (or Up/Down) move, Home/End jump, Enter or Space activates. Applies to: account menu, the Display setting segmented controls, the table tool strip, window tab strips, staff area tabs. | Auto |
| A11Y-K06 | Command palette: Ctrl+K and `/` (when not typing) open it; it is a labelled combobox/listbox (`aria-activedescendant`), arrows move, Enter opens, Esc closes and returns focus. The palette is an accelerator only: every item also exists in the normal navigation. | Auto |
| A11Y-K07 | Single-character shortcuts (for example `W` to peek at windows, `T` tool keys) can be turned off in Account > Display ("Keyboard shortcuts") and work only when focus is not in a text field (WCAG 2.1.4). Shortcut list is reachable from `?` and from a visible "Keyboard" button. | Auto |
| A11Y-K08 | No keyboard traps. Esc always leaves a transient state (peek, drawer, palette, tool, drag). The chat input and notes editor do not capture Tab (Tab leaves; the documented key to insert a tab character is not needed). | Auto |
| A11Y-K09 | Links that open a new tab or a pop-out say so in their name or `aria-describedby` ("opens in a new window"). The pop-out button never opens a window without a user gesture. | Auto |

## 3. Names, roles and states

| ID | Requirement | Test |
|---|---|---|
| A11Y-N01 | Every interactive element has an accessible name that matches its visible label (WCAG 2.5.3). Icon-only buttons have `aria-label`; the rail and tool strip also show names on focus/long-press (tooltips are not the only source). | Auto |
| A11Y-N02 | State is exposed: `aria-current="page"` on the current nav item, `aria-expanded` on disclosure buttons, `aria-pressed` on toggles (Ready, Pause, tool selected), `aria-selected` on tabs, `aria-busy` on loading regions. | Auto |
| A11Y-N03 | Role and status are never colour-only: role badges ("GM", "Moderator", "Admin", "Spectator") carry text; online/ready/offline dots have text or `aria-label`; HP/mana bars have a number; initiative current turn has text or an icon with a name plus the highlight. | Auto + Manual |
| A11Y-N04 | Staff pages are visibly separate (violet shell, "Staff" label in the header) and the label is real text, not only colour (F-xx, DECISION rule). | Auto |
| A11Y-N05 | Images: all art is placeholder; each has `alt` that says what it is for ("Placeholder portrait") or `alt=""` when purely decorative. Uploaded images require alt text from the uploader or default to the file's display name. | Auto |
| A11Y-N06 | Tables of data (roster, audit log, initiative list when shown as table) use `th scope`, a `caption` or `aria-label`; wide tables scroll inside a labelled, focusable (`tabindex="0"`) region with `role="region"`. | Auto |

## 4. Target size and touch

| ID | Requirement | Test |
|---|---|---|
| A11Y-T01 | Under `pointer: coarse` every button, link-as-button, segmented control, chip, checkbox/radio hit area and icon button is at least 44x44 CSS px (`--target-touch`). Exceptions: inline text links within a sentence. Known open: BUG-023 (`.seg button` 33 px), table rail/steppers (T-08). | Auto |
| A11Y-T02 | With a fine pointer, targets are at least 24x24 CSS px (WCAG 2.5.8) and have at least 8 px between neighbours when smaller than 44. | Auto |
| A11Y-T03 | No hover-only information or actions. Tooltips also appear on focus and on long-press; the table rail shows names via the "Labels" toggle (setting `railLabels`). | Auto |
| A11Y-T04 | Gestures have simple alternatives: pinch-zoom has +/- buttons, drag-to-move token has the keyboard/tap alternative (section 7), drag-to-reorder initiative has Move up / Move down buttons, window drag has a "Move window" mode (arrows) and fixed "Dock"/"Float" buttons (WCAG 2.5.7). | Auto + Manual |
| A11Y-T05 | The `touch-action` of the map is `none` only on the canvas; the page and panels scroll normally. A one-finger drag on a panel never moves the map. | Manual |

## 5. Forms and errors

| ID | Requirement | Test |
|---|---|---|
| A11Y-F01 | Every field has a visible `label` associated by `for`/`id` (no placeholder-only labels). Required fields say "required" in the label text and use `aria-required`. | Auto |
| A11Y-F02 | Helper text is linked with `aria-describedby`. Character counters announce politely at thresholds only (not on every key). | Auto |
| A11Y-F03 | Validation happens on submit (and on blur for fields already touched). Errors use the copy deck text (`copy.md` sections 6-7): say what is wrong and how to fix it, near the field, linked by `aria-describedby`, field gets `aria-invalid="true"`. | Auto |
| A11Y-F04 | On a failed submit, an error summary (`role="alert"` or focused heading) lists the errors as links to the fields, and focus moves to it. | Auto |
| A11Y-F05 | Server errors (API `error` code) are mapped by the table in `copy.md` section 6; unknown codes show the generic message plus a Try again button that works (BUG-022). Error text is never only red. | Auto |
| A11Y-F06 | `autocomplete` attributes on display name and similar fields; no `autocomplete="off"` on sign-in; paste is never blocked. | Auto |
| A11Y-F07 | No timeouts shorter than 20 hours except the session-expired flow, which warns before it logs out and keeps drafts (the character save uses `stale_draft` copy). | Manual |
| A11Y-F08 | Destructive actions use a confirmation dialog whose default focus is Cancel, whose confirm button names the action ("Delete character"), and which says what is lost (copy.md section 8). | Auto |
| A11Y-F09 | Secrets (sign-in codes, API tokens when they appear) are never placed in `aria-label`s or live regions and never logged. | Manual |

## 6. Live regions and announcements

| ID | Requirement | Test |
|---|---|---|
| A11Y-L01 | One polite live region (`role="status"`) and one assertive (`role="alert"`) exist at the app root and are reused; the toast component writes into them rather than creating new ones. | Auto |
| A11Y-L02 | Toasts: stay at least 6 s (or until dismissed when they contain an action), pause on hover/focus, are dismissible with Esc, never steal focus, never cover the table toolbar, and never hold the only copy of important information (it must also be in notifications). | Auto |
| A11Y-L03 | Saved/failed states announce politely ("Saved", "Could not save. Your changes are still here."). Loading states set `aria-busy` and announce when done, no spinner-only states. | Auto |
| A11Y-L04 | Table chat: new messages go into a log region (`role="log"`, `aria-live="polite"`, `aria-relevant="additions"`); the user can choose "Announce: all / mentions and whispers / none" (default mentions and whispers). Whispers and hidden rolls are announced only to the people allowed to see them. | Auto + Manual |
| A11Y-L05 | Dice results announce as one sentence ("Rook rolled 2d6+3: 4 and 5, total 12"), not per die. | Auto |
| A11Y-L06 | Turn changes announce politely ("Round 2. Velka's turn."), and "Your turn" is announced assertively once, to that player only. | Auto |
| A11Y-L07 | Connection state (live, reconnecting, offline) is text in the status area and announced on change; reconnect never moves focus. | Auto |

## 7. Table (canvas, windows, pop-outs)

| ID | Requirement | Test |
|---|---|---|
| A11Y-X01 | The map canvas has `role="application"` only while focused in token mode; otherwise it is a labelled group. A text alternative exists: "Scene contents" list (name, position as column and row, status) reachable from the tool strip, always in sync with the canvas. | Auto + Manual |
| A11Y-X02 | Tokens are reachable by keyboard (Tab into the map, then arrow keys cycle tokens, or `T` opens the Scene contents list). Selected token moves with arrow keys by one grid step (Shift = 5 steps), Enter confirms, Esc cancels. Moves announce ("Goblin 2 moved to D7"). Closes T-20 and 2.5.7. | Auto |
| A11Y-X03 | The tool strip is a toolbar (`role="toolbar"`, roving tabindex, arrow keys), with names on every button, `aria-pressed` for the active tool, and the hint line in a live region. | Auto |
| A11Y-X04 | The persistent "Pause or change this" button is the first control in the table top bar tab order (after skip links), always visible, at least 44 px, reachable by keyboard in one Tab from the Skip link on the table. | Auto |
| A11Y-X05 | Windows (sheet, turn order, compendium, GM controls, notes): each is `role="dialog"` (non-modal, `aria-modal="false"`) or `role="region"`, labelled by its title; header has Move, Dock/Float, Pop out, Close buttons with names; Esc closes the focused floating window and returns focus to its opener; opening a window focuses its heading; docked panels are `complementary` regions with labels. | Auto |
| A11Y-X06 | Window keyboard handling: with the window handle focused, arrow keys move by 16 px (Shift 64 px), Alt+arrows resize, Home snaps to the default position; position is clamped inside the viewport; limit of two floating windows is announced ("Closed the oldest window to make room"). | Auto |
| A11Y-X07 | Phone bottom sheets: `role="dialog"`, labelled, drag handle is also a button ("Expand" / "Collapse"), Esc/Close closes, only one at a time, content scrolls inside the sheet, map is `inert` while the sheet covers more than half of the screen. | Auto |
| A11Y-X08 | Pop-out windows are complete pages: their own `h1`, skip link, landmarks, skip to content, titled windows (A11Y-S04), closable from keyboard, and a placeholder in the main window that says "Opened in another window" with a "Bring back" button. | Auto |
| A11Y-X09 | The HUD (translucent overlays in Theater mode) meets 4.5:1 over white, mid-grey and black maps (measured, `contrast.md` HUD table); never carries the only copy of a state. | Auto (contrast script) |
| A11Y-X10 | Initiative ribbon: a list with the current turn marked by text ("Current turn") and the number; reachable with Tab; players can read all of it with a screen reader without opening a window. | Auto |
| A11Y-X11 | Reduced motion: with `prefers-reduced-motion` or Account > Display "Reduce motion", no animated pans, window slides, token tweens or dice rolling animation; the result appears at once. Auto-scroll of chat is the only movement kept (polite). | Auto |
| A11Y-X12 | Flashing: nothing flashes more than 3 times per second; the dice and critical-hit effects are static in reduced motion. | Manual |
| A11Y-X13 | Landscape phone (844x390) and 200% zoom: top bar, tool strip and quick bar remain reachable (scroll or collapse), no control is cut off (closes T-21). | Auto |

## 8. Motion, colour and text

| ID | Requirement | Test |
|---|---|---|
| A11Y-C01 | Normal text 4.5:1, large text and UI components/graphics 3:1 in both dark and light themes and with "Match device". Verified by `contrast.py`; new tokens must be added to the pair list in the script. | Auto |
| A11Y-C02 | `prefers-contrast: more` increases borders and focus ring (already in tokens.css); the app does not override it. | Manual |
| A11Y-C03 | Text size settings (Standard, Large 112.5%, Extra large 125%) scale all rem-based text; no text in px below 12; no `user-scalable=no` or `maximum-scale`. | Auto |
| A11Y-C04 | No text in images, except the logo and placeholder art. Rulebook text is linked, not paraphrased or screenshotted. | Manual |
| A11Y-C05 | Animations: nothing moves for more than 5 s without a pause control; carousels and auto-advancing content do not exist. | Manual |

## 9. Screen reader and device pass (manual, once per version)

Run on: NVDA + Firefox or Chrome (Windows), VoiceOver + Safari (iOS), TalkBack + Chrome (Android) if available; otherwise Chrome with ChromeVox-style reading of the accessibility tree through Playwright `page.accessibility`/aria snapshots, and say so in the report.
1. Sign in, hear the page title, land on the h1, find the next-step card by heading navigation.
2. Open a game room, hear whether the game is live and ready state, press the Enter the table button.
3. At the table, hear the initiative ribbon, move a token with the keyboard, send a chat message, roll a die, open the sheet window, close it, and press Pause or change this.
4. Trigger an error (offline, wrong field) and hear it once.
Record: date, tools, what failed, bug IDs.
