# Prism decision log (frontend, public/**)

## v0.1 Plan (written 2026-11-21 before any code)

Source read: docs/prototype-site.html (1341 lines, one global scope: S state, R page renderers, A actions, TT tile types,
editor + roles + staff in the same file) and a map of docs/prototype-table.html (975 lines: chat, scenes SVG, fog, rail,
windows, pop-outs). Server and API.md do not exist yet; COMMS is empty. I build against a mock transport with the same
interface and swap it out when docs/API.md lands.

### Scope for v0.1
public/index.html, css/app.css (imports css/tokens.css; stub if Wayfinder has not posted it), js/{api,router,state,ui,
config}.js, js/pages/{home,games,rulebook,compendium,help,account,signin,search,notfound}.js, shell (header/nav, banner,
footer, toasts, cookie notice, search, sign-in menu), mock transport (js/mock.js, deleted when the real API is up).

### Decisions and alternatives (each is a real fork I considered)

1. Module split of the 230KB prototype
   - Chosen: flat core modules (api, router, state, ui, a11y helpers) + one module per page under js/pages/, one folder
     per big feature (js/staff/, js/editor/, js/table/). Pages are `{ id, title, load(ctx), view(data, ctx) }` objects
     registered in js/pages/index.js and loaded with dynamic `import()` so first paint only pulls the shell.
   - Rejected: (a) one big app.js (same maintenance problem as the prototype, no lazy load); (b) split by layer
     (renderers.js, actions.js, data.js) because every feature change then touches three files; (c) Web Components /
     custom elements per tile: a lot of boilerplate and shadow DOM fights the shared token CSS.
2. Routing
   - Chosen: hash router with canonical `#/games`, `#/room/<id>`, `#/invite/<code>`; legacy `#games` links (staff
     authored tile links, rulebook anchors) are normalised. Reason: needs no server fallback rules (Anvil's static
     server stays dumb), works in the editor test view and in pop-up windows, matches links staff already typed.
   - Rejected: History API (clean URLs, but needs index.html fallback in server/index.js, breaks when served from a
     sub-path, and forces me to intercept every link). Revisit in v0.3 if Anvil adds the fallback.
   - The game table is a separate document (table.html) because it needs its own window, its own layout and pop-outs.
3. State management without a framework
   - Chosen: `state.js` = one small observable store (`get/set/patch/subscribe`) for cross-page things only (session,
     site config, banner, theme, toasts, notifications). Page data lives in the page's own closure. Pages re-render by
     calling `view.render()`; a ~60 line DOM morph (`ui.morph`) patches the DOM so focus, caret, scroll, <details> and
     half-typed inputs survive a re-render.
   - Rejected: global mutable S like the prototype (renders everything on every change and loses focus; the prototype
     needs refocus() hacks); a signals library (no deps allowed, and overkill).
4. Rendering strategy
   - Chosen: tagged template `html` that escapes every interpolation by default. Only values wrapped by `raw()` or
     produced by another `html` call are trusted. Arrays are joined. Attributes are escaped by the same function.
     Result: the "escape all dynamic text" rule is structural, not something each author remembers.
     Events use delegation on data-act / data-go attributes with handler maps per page (no inline handlers, so a strict
     CSP can be added by Anvil in v0.3).
   - Rejected: string templates with manual esc() (prototype style; one forgotten esc = XSS; Gremlin will find it);
     component functions that build DOM nodes with createElement (safest, but 3x the code and slower to port 230KB);
     a mini JSX/virtual DOM (more machinery than the morph).
5. Tile/section/overlay editor with server-backed drafts
   - The prototype derives tile ids by scraping rendered headings, so ids change when copy changes. Not acceptable once
     layouts are stored in a DB. Chosen: every page declares its built-in tiles explicitly with a stable id
     (`home:open-tables`) and default span; staff-created tiles are server records (`x-<id>`). The layout record per
     page and device is `{order[], span{}, rows{}, start{}, hide[]}` exactly as the prototype, plus `sections[]`.
   - Editing flow: client holds a working copy; every change updates the local copy, pushes an undo snapshot and
     debounce-PUTs the draft to the server (so a reload keeps the draft; "Draft saved" is real). Test view renders the
     page from the draft at 3 widths inside a width-limited frame. Publish = server call that atomically moves draft to
     live and writes history; schedule = same with a timestamp. Undo/redo is client-only (session) by design; history
     (versions) is server-side. Templates and uploads (section backdrops, icons) go through the API.
   - Rejected: localStorage drafts (lost on another device, can't be audited, fails "server-backed"); editing the live
     DOM in place like the prototype (can't test view or publish atomically); full WYSIWYG contenteditable (a11y and
     escape risk, not in the prototype).
6. Fonts and assets: system serif/sans stacks only (prototype loaded Google Fonts, forbidden at runtime). Cinzel is
   approximated with `Georgia, 'Times New Roman', serif` + letter-spacing from tokens. Icons are inline SVG.
7. Sounds: keep the prototype's synthesized WebAudio tones (no files, no network), default off until the user opts in
   (autoplay/accessibility), stored as a UI preference in localStorage (not a secret).
8. Browser storage: localStorage holds only theme, sound, text size, cookie-notice ack, and a "my arrangement" layout
   for the room page. Never tokens, passwords or credentials. Session is an HttpOnly cookie set by the server.
9. Mock layer: js/mock.js implements `transport()` in memory with the same paths api.js will call; api.js picks it only
   when `?mock=1` or when /api/health fails and `config.allowMock` is true. It is deleted before v0.1 is released
   if the real API is up.

### Order of work
shell + tokens stub -> api/router/state/ui -> Home, Games, Rulebook, Compendium, Help, Account, Sign-in, Search ->
Playwright check at 1440/1024/390 -> COMMS note -> swap mock for real API when docs/API.md exists.

## v0.1 Release note (2026-11-22)

Shipped: public/index.html, css/app.css (imports Wayfinder's tokens.css; uses semantic token names only), js/{main,api,router,state,ui,view,layout,tiles,components,shell,nav,footer,session,sound,copy,dialogs,iconart,gameActions,config}.js and pages home, games, rulebook, compendium, help, account, signin, search, invite, notfound. Checked with Playwright at 1440, 1024 and 390 against the real server: no console errors, no horizontal overflow, one h1 per route, no non-local requests.

Decisions made while building (with the alternatives I rejected):
1. Hearth navigation (left sidebar, icon rail at 600-1023, slide-over drawer under 600) instead of my first draft (top nav with a collapsing menu). Reason: Wayfinder's interim IA decision; my own draft wrapped the header at 1100-1180px, which is one of the owner's measured problems. Rejected: keeping the top bar until DECISION.md (would have meant redoing every page's top offset later).
2. Nav is a data array + `renderNav(flow)`; `READY` set hides pages that do not exist yet. Rejected: stub "Arrives in v0.2" pages in the nav (audit F-14 dead ends).
3. Dropped my mock transport. API.md and the real server arrived before I needed it; I only used a scratch stub outside the repo (/home/claude/scripts/prism-stub.mjs) for two checks. Reason: a mock in public/ is code that can drift from the contract and ship by accident.
4. Page tiles: built-in tiles are declared in code with stable ids (`home:hero`); staff tiles come from the server (`x-<id>`). The layout engine (`layout.js`) arranges both on a 12 column grid per device. Rejected: scraping headings for ids (prototype), because layouts are persisted now.
5. `tile-cell` wrapper per tile so the editor toolbar (v0.2) sits in normal flow above the card and can never cover a heading (owner's measured problem).
6. Hero overlay is in normal flow with the placeholder label pinned top-left as a pill; the text can never overlay the label (owner's measured problem). Tables are wrapped in `.tablewrap` (scroll inside, page never overflows).
7. Error messages: a code -> sentence map from docs/ux/copy.md section 6 in `copy.js`, applied inside `api.js` so every toast and error card uses the approved wording; the server message is only a fallback.
8. Simulated Google/Discord sign-in opens a small dialog asking for a display name, because API.md's `/api/auth/sim/:provider` needs one. Rejected: silently inventing a name.
9. Text sizes keep the contract's values (normal/large/xl) in state and map to Wayfinder's `data-textsize` (standard/large/xlarge) on <html>.

Known gaps at v0.1: no Characters/Room/Setup/Homebrew/Friends/Staff pages yet (hidden from nav, routes exist as placeholders), `/api/events` not served yet so the schedule tile logs a 404 for signed-in users, command palette (Ctrl+K) and the Chronicle/Workbench nav flows are not built, hero "next step" card waits for `GET /api/me/next`.

## v0.2 decision log (written as I go)

10. **Characters, Create, Sheet, Room, Setup pages built against the real API** (`public/js/pages/*.js`). Endpoints the server did not serve yet when I built (reference/create-options, interlude-actions, board, awards, journals, safety, level-up, spend-ip) are wrapped in `soft()` (404/501 gives null) and the card says "X is not available on this server yet" instead of failing the page. Rejected: hard-coding the option lists in the client (would duplicate and drift from Anvil's data); failing the whole page (one missing endpoint would blank the room).
11. **Sheet edits save on `change` with PATCH, one field at a time**, status text "Saved" in a polite live region; a failed save reloads the sheet so the screen never shows a value the server refused (409 `locked_in_session` is shown as the server's sentence). Rejected: a global Save button (people lose edits on phones), debounced typing saves (partial numbers saved mid-type).
12. **Pictures are framed in the browser (`js/crop.js`) and the framed JPEG is uploaded**, x/y/z sent as 50/50/100. Rejected: uploading the original and storing focal/zoom (every place that shows the image would need background-size math for each ratio; `cover` is enough once the file has the right shape; it also keeps files under the 2 MB banner limit). Framing is three range sliders plus pointer drag so it is keyboard reachable. `imgStyle` now uses `cover` for z <= 100.
13. **Banner PATCH must not send `url`** (server derives it; found by test, `banner.url is not a known field`).
14. **DECISION.md accepted: Hearth + next-step card + phone bottom tab bar; table Classic >= 1024 and Command bar below.** Order I am following: UX-P01..P07 first, then next-step card / state-aware Play, then v0.2 pages, then staff + editor, then the table.
15. **Cookie notice becomes `position:sticky; bottom:0` at the end of the page** (UX-P01), not fixed, so it reserves its own space at the document end and sits above the phone tab bar. Rejected: moving it into the top of the shell (pushes every page down on every visit until dismissed).
16. **Tablet gets a Menu button that opens the full labelled sidebar as a drawer** (UX-P02); the icon rail stays. Rejected: widening the rail to labels at 600-1023 (steals 200 px from content on tablets).
17. **State-aware Play button** is computed client-side from `GET /api/games?mine=1` until `GET /api/me/next` exists; when `/api/me/next` answers, the next-step card and the Play button use the server's `primary`. Rejected: waiting for the endpoint (Home stays on the 325 px hero for signed-in users).
18. **Staff area is one page (`#/staff/:tab`) with one module per group** (`js/staff/{moderate,team,publish,editor}.js`); each tab returns `{load, view, events}` and the page binds only the current tab's events (the router makes a new instance per tab). Moderators get Overview, Moderate group and Team (own audit entries; roster read-only); admin-only tools are not rendered for them at all (no locked tabs, copy section 16), and a typed URL to an admin tab falls back to Overview. Rejected: showing disabled tabs (Wayfinder rule), one giant module (unreviewable).
19. **view.js event maps are now looked up lazily** (a Proxy over `inst.events`) so a page may set `events` inside `load()` (staff tabs need that). Rejected: reading `inst.events` once at bind time (broke tabs whose handlers depend on loaded data).
20. **Footer editing lives beside Icons and links** (same tab) because links use `@linkId` and icons; save draft / publish / discard use the footer endpoints, PUT body is `{footer:{...}}`.
21. **Staff tab headings**: the page h1 carries the tab name; tab bodies do not repeat it as an h2 (one h1 and no duplicate headings for screen readers).
22. **Web editor preview is the real page in a `srcdoc` iframe**, not a second renderer. The server sends `X-Frame-Options: DENY` and `frame-ancestors 'none'` (good posture, kept), so a URL iframe is blocked; a `srcdoc` document is not a network response, inherits the origin and loads the same modules. The framed app takes its route from `frameElement.dataset.route` (router `startHash`), shows "Draft, not live. Players cannot see this yet.", draws ghosts for hidden tiles and section-break markers in edit mode, blocks link clicks, and posts `lyrian-preview-painted` to the parent after each paint so the editor can read the tile list (`.tile-cell[data-tid]`). Rejected: a duplicate preview renderer (drifts from the real page, cannot test breakpoints), asking Anvil to relax framing (weakens security for one tool), reading tile ids by scraping headings (ids come from `data-tid`; headings are only labels).
23. **Per-device layouts**: the editor edits `layout.desktop|tablet|phone` for the width chosen in the toolbar and the preview iframe is sized to that width (1280/820/390, scaled to fit) so `device()` inside it is the real device. Controls: Earlier/Later, Narrower/Wider (+ range 3..12), Shorter/Taller (1..4 rows), Hide/Show (required tiles cannot hide), Position Left/Center/Right + -1/+1 column + Auto, grid guides, Locate, drag to reorder in the list. Dragging tiles inside the iframe was rejected (cross-document drag is unreliable and not keyboard reachable); the list has the same operations with buttons.
24. **Sections are break markers in `layout.order` (`sec-<id>`), as in the prototype**; tiles from a break to the next break render inside a band (`.secband`, full width or boxed) with colour, uploaded backdrop (framed 16:6, 3 MB), darkening, padding, fixed attachment. Rejected: absolutely positioned backdrops measured with JS (breaks on resize and in the editor); a section attribute on each tile (cannot be reordered with the arrange list). Server accepted built-in ids like `home:hero` and `sec-s1` in layout keys (tested by PUT), which answers the question I asked Anvil.
25. **Editor is full width on the staff page** (staff nav collapses to the select), two columns (preview left, panel right) from 1280 px, stacked 1024-1279, read-only preview with Publish/Discard under 1024 ("Editing is available on a larger screen", flow-A section on the editor).
26. **Game table is its own page (`public/table.html`) with its own module tree (`js/table/*`)**, not a route inside the SPA shell. Reason: the table needs the full viewport, no site header/sidebar, and pop-out windows must be plain documents; it still reuses `api.js`, `session.js`, `ui.js` (html/morph/bind/dialog) and `css/app.css` + `css/table.css`. Rejected: a `#/table` route (the shell chrome would steal 100+ px and the tab bar would collide with the strip on phones).
27. **The server is the only source of truth at the table.** `js/table/store.js` keeps one snapshot (`GET /table`), chat, initiative per scene and an SSE stream; every action (move, roll, resource change, fog, marks) is a request, and the screen changes when the event comes back (or after a reload when the stream is down). Rejected: optimistic local updates for rolls/resources (the table must never show a result the server did not decide). The token drag is the one exception: the element follows the pointer while dragging and snaps to its cell on release, then waits for the server.
28. **Classic layout only for v0.2 (rail | map | dock | chat); phones use Wayfinder's "Command" behaviour as the coordinator's prototype did: rail becomes a top bar (panel + chat buttons first via CSS `order`), windows become bottom sheets (only one at a time, opening one closes the chat), chat slides over the map.** DECISION.md allows Classic >= 1024 and a bottom bar below; I kept the prototype's top-bar rail because it was already tested at 390/667 and the owner's measured problem was sheets covering content, which one-at-a-time solves. Rejected: a bottom tool bar (competes with the Hearth tab bar and iOS home indicator, and the strip already sits at the bottom).
29. **Windows: docked column when the map keeps >= 560 px (viewport > 1100), floating otherwise, with automatic non-overlapping placement (right-to-left, top-to-bottom, narrower then shorter before giving up) and "not enough room" copy + New window when nothing fits.** Dragging a window pins it (floats). No resize handle: `morph` re-applies inline style, and a pop-out (the person's own OS window) is the way to get a bigger panel. Positions are kept in localStorage per game (`lvtt-wins-<id>`), UI preference only. Rejected: free-floating windows with overlap (owner's covered-content complaint), a drag-to-dock editor (cost, no value for v0.2).
30. **True pop-out = `window.open('table-window.html?game=..&panel=..', 'lvtt_<game>_<panel>')`.** The pop-out page has its own store and SSE (so it survives the opener reloading or closing), a BroadcastChannel `lvtt-table-<game>` (no secrets) tells the table the panel is "in a new window" (and rediscovers it after a reload with hello/here), and "Put it back in the table" / closing the window returns it. Blocked popup (`window.open` returns null): the window stays and shows the approved copy with [Keep it here]. Rejected: an iframe "pop-out" (not a real window), `postMessage` through `window.opener` (breaks when the opener reloads).
31. **Marks are `[x,y]` pairs on the wire** (server schema), the map accepts `{x,y}` or pairs when drawing; fog is sent as `{op:'set', cells:[[x,y]..], value}` for the painted cells only. Grid classes are `g-square|g-hex|g-none` because app.css already owns `.hex`. Phone default zoom is 0.6 centred on my token (fit is 0.3 and tokens would be 12 px); "Fit map" restores the whole board.
32. **Session controls (GM): Start/Pause/Resume/Stop in the top bar; "Pause or change this" is always in the top bar for players and GM (safety tool, copy section 9).** On phones the session chip becomes screen-reader-only (the banner and the buttons already say the state).
