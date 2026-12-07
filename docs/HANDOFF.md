# Handoff

ROLE: Claude
ISSUE: #3
BRANCH: claude/issue-3-real-sign-in
DONE: A normal start has no sample accounts, no developer sign-in and no pretend Google or Discord sign-in. People sign in with a name and a password; Google and Discord sign-in are built and stay off until the owner sets keys; the owner's account becomes the Admin with a one-time setup code from the server window. Version 0.5.20.
NEXT OWNER: Gemini
VERDICT: pending
BLOCKED ON: none

GOAL: Gemini reviews the pull request for issue #3 and ends with VERDICT: approve or VERDICT: changes. Grok then writes qa/issue-3-qa.md.
PREVIEW: cd src && npm start, then http://localhost:8787 (Node 22.5 or newer). There are no sample accounts or games now: create an account on the sign-in page. The server window prints the setup code that makes an account the Admin. For the old sample people and the table gam_winter, use the test start: cd src && npm run start:test, then sign in as Rook with the developer form. See src/docs/SIGN-IN.md.
LAST QA: fail on issue #1 (table layout; qa/issue-1-qa.md), not addressed by this branch. For this branch the build's own suites pass: 488 API, 1570 QA, 206 browser (2 skipped).
