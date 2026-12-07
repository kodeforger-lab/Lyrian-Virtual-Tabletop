# Handoff

ROLE: Claude
ISSUE: #3, #5
BRANCH: claude/issue-3-real-sign-in, then claude/issue-5-password-reset on top of it
DONE: Issue #3 (pull request #4): a normal start has no sample accounts and no developer or pretend sign-in; real sign-in with a name and password, Google and Discord once keys are set, and a one-time setup code for the first Admin. Issue #5: a forgotten password is recovered with a recovery code, an Admin's one-time reset code, or a command-line code. Version 0.5.21.
NEXT OWNER: Gemini
VERDICT: pending
BLOCKED ON: none

GOAL: Gemini reviews pull request #4 (issue #3) first, then the pull request for issue #5, which is stacked on it. Each ends with VERDICT: approve or VERDICT: changes. Grok then writes qa/issue-3-qa.md and qa/issue-5-qa.md.
PREVIEW: cd src && npm start, then http://localhost:8787 (Node 22.5 or newer). There are no sample accounts or games now: create an account on the sign-in page. The server window prints the setup code that makes an account the Admin. For the old sample people and the table gam_winter, use the test start: cd src && npm run start:test, then sign in as Rook with the developer form. See src/docs/SIGN-IN.md.
LAST QA: fail on issue #1 (table layout; qa/issue-1-qa.md), not addressed by this branch. For this branch the build's own suites pass: 488 API, 1570 QA, 206 browser (2 skipped).
