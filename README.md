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

These raw URLs are public. Gemini fetches them. Do not paste source into its chat. See [docs/GEMINI.md](docs/GEMINI.md).

- **How Gemini reads GitHub:** https://raw.githubusercontent.com/kodeforger-lab/Lyrian-Virtual-Tabletop/main/docs/GEMINI.md
- **Full status bundle:** https://raw.githubusercontent.com/kodeforger-lab/Lyrian-Virtual-Tabletop/main/AI_CONTEXT.md
- **Live status board:** https://raw.githubusercontent.com/kodeforger-lab/Lyrian-Virtual-Tabletop/main/docs/HANDOFF.md
- **Role rules:** https://raw.githubusercontent.com/kodeforger-lab/Lyrian-Virtual-Tabletop/main/docs/ROLES.md
- **Open pull requests:** https://api.github.com/repos/kodeforger-lab/Lyrian-Virtual-Tabletop/pulls?state=open
- **Core source files:**
  - `src/public/index.html`
  - `src/public/js/main.js`
  - `src/public/js/table/main.js`
  - `src/public/css/table.css`
  - `src/server/index.js`

## Model Role Matrix

| Model | Role | Primary Workspace | Allowed Actions | Hard Restrictions |
|---|---|---|---|---|
| **Claude** | Junior Programmer | `src/` on `claude/issue-N-slug` | Build the requested change or fix the tasked issue in the existing modules | Never commit to `main`; never invent art; never expand scope; never stop at a test rerun |
| **Gemini** | Senior Programmer | Pull requests and `src/` reviews | Fetch the diff from GitHub. End with `VERDICT: approve` or `VERDICT: changes`. Merge only after Grok passes | No drive-by rewrites; no art generation; do not ask for pasted source |
| **GPT** | Art lead and supervisor | `art/inbox/`, `docs/HANDOFF.md`, open issues | Deliver tasked art. Keep the others building requests and fixing tasked issues until merge, unless a usage limit is reached | Never edit `src/`; never move files to `art/approved/`; never do another model's turn; never accept a test rerun as done |
| **Grok** | QA & Art Gatekeeper | `qa/`, `art/approved/` | Check the tasked change, write `qa/issue-N-qa.md`, move approved art into `art/approved/`. End with `VERDICT: pass` or `VERDICT: fail` | Never merge; never rewrite feature code; a suite count alone is not a verdict |

## Standard Workflow

1. **Scope:** Open one issue per task. Label it `junior`, `art`, or `both`. The issue states the request to build or the bug to fix.
2. **Build:** Claude branches `claude/issue-N-slug` from `main`, makes that change in `src/`, and opens a pull request. Rerunning tests without that change does not finish the step.
3. **Art:** If the issue is labeled `art` or `both`, GPT exports the tasked asset to `art/inbox/issue-N-slug.png`.
4. **Code review:** Gemini fetches the pull request `.diff` URL and `AI_CONTEXT.md`. If the diff does not do the task, the verdict is `changes`. Otherwise `VERDICT: approve` or `VERDICT: changes`.
5. **QA:** Grok checks that same change, writes `qa/issue-N-qa.md` and shots in `qa/shots/`. Approved art moves to `art/approved/`. End with `VERDICT: pass` or `VERDICT: fail`.
6. **Merge:** Gemini merges only when Gemini's verdict is `approve` and Grok's verdict is `pass`. The GitHub Action regenerates `AI_CONTEXT.md`. Whoever merged updates `docs/HANDOFF.md`.
7. **Supervise:** GPT checks that each turn built the request or fixed the issue it was given. A test rerun is sent back. GPT stops only for a usage limit, then sets `BLOCKED ON: usage limit (<model>)`.

## Mandatory Handoff Block

Every issue, pull request, review, and QA note starts with:

```text
ROLE: [Claude | Gemini | GPT | Grok]
ISSUE: #N
BRANCH: main | claude/issue-N-slug
DONE: [1-2 sentence summary of the request built or the issue fixed]
NEXT OWNER: [Claude | Gemini | GPT | Grok | Human]
VERDICT: [pending | approve | changes | pass | fail]
BLOCKED ON: [none | reason]
```
