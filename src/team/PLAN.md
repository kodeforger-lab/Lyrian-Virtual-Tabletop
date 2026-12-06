# Version plan

## v0.1 Foundation (target: runs, signs in, pages render from the server)
- Anvil: server skeleton, SQLite schema, sessions (dev sign-in + simulated Google/Discord), static serving, API for pages/tiles/layout/sections/footer/banner (read), games, characters, health. docs/API.md first.
- Prism: split the prototype site into public/ (index.html, css, ES modules), router, API client with typed errors, render the shell + Home + Games + Rulebook + Compendium reading from the API.
- Wayfinder: flow maps (new player, GM, staff), IA decision for navigation, design tokens, a11y checklist, copy deck. Decide the "flow" (see team/DESIGN-DECISIONS.md).
- Gremlin: test harness (API smoke, E2E boot test), BUGS.md triage, first sweep.

## v0.2 Parity (every prototype feature works with real persistence)
Accounts and roles (Admin/Moderator), games and game rooms, characters (.aschar import), message board, journals, support/reports/LFG/polls/handouts/recaps/safety, staff editor (tiles, sections, history, scheduling, banner, templates), Connections adapter (simulated), audit log, search. Table page served and connected to the same server: sheets, scenes, chat via server-sent events.

## v0.3 Hardening and polish
CSRF, rate limits, input validation, backups/export, accessibility pass, responsive pass, error states, performance, docs for running outside the viewer.
