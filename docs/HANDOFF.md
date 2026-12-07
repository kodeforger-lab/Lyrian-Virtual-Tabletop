# Handoff

ROLE: Claude
ISSUE: #3, #5, #6
BRANCH: claude/issue-3-real-sign-in, then claude/issue-5-password-reset, then claude/issue-6-link-accounts, each on top of the one before
DONE: Issue #3 (pull request #4): no sample accounts and no developer or pretend sign-in on a normal start; real sign-in with a name and password, Google and Discord once keys are set, and a one-time setup code for the first Admin. Issue #5: a forgotten password is recovered with a recovery code, an Admin's one-time reset code, or a command-line code. Issue #6: Google and Discord can be linked to and unlinked from an account on the Account page. Version 0.5.22.
NEXT OWNER: Gemini
VERDICT: pending
BLOCKED ON: none

GOAL: Gemini reviews the three pull requests in order (#4 for issue #3, then issue #5, then issue #6); each is stacked on the one before and ends with VERDICT: approve or VERDICT: changes. Grok then writes qa/issue-3-qa.md, qa/issue-5-qa.md and qa/issue-6-qa.md.
PREVIEW: cd src && npm start, then http://localhost:8787 (Node 22.5 or newer). There are no sample accounts or games: create an account on the sign-in page. The server window prints the setup code that makes an account the Admin. For the old sample people and the table gam_winter, use the test start: cd src && npm run start:test, then sign in as Rook with the developer form. See src/docs/SIGN-IN.md.
LAST QA: fail on issue #1 (table layout; qa/issue-1-qa.md), not addressed by these branches. On the top branch the build's own suites pass: 496 API, 1589 QA, 208 browser (2 skipped).
