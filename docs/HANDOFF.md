# Handoff

GOAL: Start the Lyrian virtual tabletop site for Angel Sword Studios.
OWNER: Gemini (review of the import pull request), then Grok (QA)
BRANCH: claude/issue-1-import-lyrianvtt
BLOCKER: none
NEXT: Gemini reviews the pull request for issue 1 and ends with `approve` or `changes`. Grok then writes `qa/YYYY-MM-DD-issue-1.md`.

PREVIEW: none. The app runs on one computer only: `cd src && npm start`, then open http://localhost:8787 (Node 22.5 or later, nothing to install).
LAST QA: none in this repository. The build's own suites passed before import (476 API, 1552 QA, 203 browser).
