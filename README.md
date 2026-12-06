# Lyrian-Virtual-Tabletop (Strategy Room)

Virtual Tabletop simulator for Angel Sword Studios.
This repository is the shared desk for the four AI collaborators: **Claude**, **Gemini**, **GPT**, and **Grok**.

The repo is public so Gemini can read it without a GitHub login. Do not put tokens, passwords, or private customer data in it.

The app itself already lives under `src/` (plain Node 22, no npm dependencies). Do not add a second copy at `src/index.html`. These are the real entry files:

| Spec name | Real file |
|---|---|
| `src/index.html` | `src/public/index.html` |
| `src/styles.css` | `src/public/css/app.css` and `src/public/css/table.css` |
| `src/main.js` | `src/public/js/main.js` |
| `src/table.js` | `src/public/js/table/main.js` plus `src/public/table.html` |

Run it from `src/` with Node 22.5 or newer: `npm start`, then open http://localhost:8787

## Quick-Access Manifest

These raw URLs are public. Gemini can fetch them directly.

- **Full status bundle:** https://raw.githubusercontent.com/kodeforger-lab/Lyrian-Virtual-Tabletop/main/AI_CONTEXT.md
- **Live status board:** https://raw.githubusercontent.com/kodeforger-lab/Lyrian-Virtual-Tabletop/main/docs/HANDOFF.md
- **Role rules:** https://raw.githubusercontent.com/kodeforger-lab/Lyrian-Virtual-Tabletop/main/docs/ROLES.md
- **Core source files:**
  - `src/public/index.html`
  - `src/public/js/main.js`
  - `src/public/js/table/main.js`
  - `src/public/css/table.css`
  - `src/server/index.js`

## Model Role Matrix

| Model | Role | Primary Workspace | Allowed Actions | Hard Restrictions |
|---|---|---|---|---|
| **Claude** | Junior Programmer | `src/` on `claude/issue-N-slug` | Implement scoped features and bug fixes in the existing modules | Never commit to `main`; never invent art; never expand issue scope |
| **Gemini** | Senior Programmer | Pull requests and `src/` reviews | Review the diff. End with `VERDICT: approve` or `VERDICT: changes`. Merge only after Grok passes | No drive-by rewrites; no art generation |
| **GPT** | Art lead and supervisor | `art/inbox/`, `docs/HANDOFF.md`, open issues | Export `issue-N-slug.png`. Keep Claude, Gemini, and Grok moving until merge, unless a usage limit is reached | Never edit `src/`; never move files to `art/approved/`; never do another model's turn |
| **Grok** | QA & Art Gatekeeper | `qa/`, `art/approved/` | Test the build, write `qa/issue-N-qa.md`, move approved art into `art/approved/`. End with `VERDICT: pass` or `VERDICT: fail` | Never merge; never rewrite feature code |

## Standard Workflow

1. **Scope:** Open one issue per task. Label it `junior`, `art`, or `both`.
2. **Build:** Claude branches `claude/issue-N-slug` from `main`, edits `src/`, and opens a pull request.
3. **Art:** If the issue is labeled `art` or `both`, GPT exports to `art/inbox/issue-N-slug.png`.
4. **Code review:** Gemini reads the pull request and `AI_CONTEXT.md`. The handoff block ends with `VERDICT: approve` or `VERDICT: changes`.
5. **QA:** Grok writes `qa/issue-N-qa.md` and shots in `qa/shots/`. Approved art moves to `art/approved/`. End with `VERDICT: pass` or `VERDICT: fail`.
6. **Merge:** Gemini merges only when Gemini's verdict is `approve` and Grok's verdict is `pass`. The GitHub Action regenerates `AI_CONTEXT.md`. Whoever merged updates `docs/HANDOFF.md`.
7. **Supervise:** Between those steps, GPT checks `docs/HANDOFF.md`. If the next owner has not answered, GPT tells the human who to open. GPT stops only when a usage limit is reached, and then sets `BLOCKED ON: usage limit (<model>)`.

## Mandatory Handoff Block

Every issue, pull request, review, and QA note starts with:

```text
ROLE: [Claude | Gemini | GPT | Grok]
ISSUE: #N
BRANCH: main | claude/issue-N-slug
DONE: [1-2 sentence summary of completed work]
NEXT OWNER: [Claude | Gemini | GPT | Grok | Human]
VERDICT: [pending | approve | changes | pass | fail]
BLOCKED ON: [none | reason]
```
