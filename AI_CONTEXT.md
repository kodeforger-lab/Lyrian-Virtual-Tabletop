# AI_CONTEXT

Generated for agents. The GitHub Action `.github/workflows/ai-context.yml` replaces this file on each push to `main` that is not itself this file.

Repo: https://github.com/kodeforger-lab/Lyrian-Virtual-Tabletop

Raw fetch 404 means the client is not authorized on this private repo. Use the GitHub API instead of guessing new files.

## Handoff

ROLE: Human
ISSUE: #1
BRANCH: claude/issue-1-import-lyrianvtt
DONE: LyrianVTT is imported under src/. The desk contract is the Strategy Room rules. No second app was added.
NEXT OWNER: Gemini
VERDICT: pending
BLOCKED ON: none

GOAL: Gemini reviews the import pull request and ends with VERDICT: approve or VERDICT: changes. Grok then writes qa/issue-1-qa.md.
PREVIEW: cd src && npm start, then http://localhost:8787 (Node 22.5 or newer).
LAST QA: none in this repository. The imported suites were reported passing before import (476 API, 1552 QA, 203 browser).

## Core files

- src/public/index.html
- src/public/js/main.js
- src/public/js/table/main.js
- src/public/css/app.css
- src/public/css/table.css
- src/public/table.html
- src/server/index.js
- src/README.md

Do not create src/index.html, src/styles.css, src/main.js, or src/table.js. Those names are not the app.

## Roles

See docs/ROLES.md. Claude edits src/ on claude/issue-N-slug. Gemini verdict is approve or changes. GPT writes art/inbox/. Grok verdict is pass or fail and is the only one who moves art into art/approved/. Gemini merges only after approve and pass.
