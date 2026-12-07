# Handoff

ROLE: Claude
ISSUE: #9 (on top of #3, #5, #6)
BRANCH: claude/issue-9-art-packs, on top of claude/issue-6-link-accounts
DONE: Issue #9: the owner's three art packs are in the build. The home page has a bundled banner for guests and one for signed-in people plus three feature pictures, shown until staff publish their own; game tables can pick one of five illustrated banners. Version 0.5.23. Issues #3, #5 and #6 (pull requests #4, #7, #8) are unchanged and still wait for review.
NEXT OWNER: Gemini
VERDICT: pending
BLOCKED ON: none

GOAL: Gemini reviews the four stacked pull requests in order (#4, #7, #8, then the one for issue #9); each ends with VERDICT: approve or VERDICT: changes. Grok then writes the qa/issue-N-qa.md files.
PREVIEW: cd src && npm start, then http://localhost:8787 (Node 22.5 or newer). The home page shows the bundled art at once. There are no sample accounts or games: create an account on the sign-in page; the server window prints the setup code that makes an account the Admin. For the old sample people and the table gam_winter, use the test start: cd src && npm run start:test. See src/docs/SIGN-IN.md and src/public/art/README.md.
ART NOTE: the pictures came straight from the owner in this task, not through art/inbox/. Not installed: the pack's six tabletop line icons (they do not match the fixed gold-ring symbol set; owner decision K-70), the older v1 home banner, the section backgrounds and the PNG masters.
LAST QA: fail on issue #1 (table layout; qa/issue-1-qa.md), not addressed by these branches. On the top branch the build's own suites pass: 501 API, the QA suite, and the browser suite (2 skipped).
