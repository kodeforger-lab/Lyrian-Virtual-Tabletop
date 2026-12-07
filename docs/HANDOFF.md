# Handoff

ROLE: Human
ISSUE: #1
BRANCH: main
DONE: Pull request #2 merged the LyrianVTT import onto main. There is no open pull request. Gemini was not given the diff before the merge.
NEXT OWNER: Human
VERDICT: pending
BLOCKED ON: none

GOAL: Gemini reads the public repo itself using docs/GEMINI.md. Do not paste source into its chat. Open the next issue when there is a request to build or a bug to fix.
PREVIEW: cd src && npm start, then http://localhost:8787 (Node 22.5 or newer).
LAST QA: none in this repository. The imported suites were reported passing before import (476 API, 1552 QA, 203 browser).
