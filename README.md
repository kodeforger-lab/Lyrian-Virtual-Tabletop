# Lyrian-Virtual-Tabletop

Start site build for VTT in support of Angel Sword Studios a private entity not associated to this account.

This repository is the only shared desk for the four models working on the site. They do not message each other. If it is not in an issue, a pull request, or `docs/HANDOFF.md`, it did not happen.

## Who does what

| Model | Role | Writes | Does not |
|---|---|---|---|
| Claude | Junior programmer | Feature branch and pull request | Merge, invent art, expand scope |
| Gemini | Senior programmer | PR review, then merge | Drive-by rewrites, art |
| GPT | Art | Files in `art/inbox/` | Layout code, self-approve |
| Grok | QA and second art pass | `qa/` reports and art notes | Merge, take over the feature |

Full rules: [docs/ROLES.md](docs/ROLES.md).

Current status: [docs/HANDOFF.md](docs/HANDOFF.md).

## Where files go

```text
art/inbox/       GPT drops exports. Not live.
art/approved/    Only after Grok marks the asset approve.
src/             Site code. Claude writes it. Gemini merges it.
qa/              QA reports.
qa/shots/        Screenshots named issue-N-short-name.png
docs/HANDOFF.md  One page: goal, owner, branch, blocker, next step.
```

Name every new file with the issue number: `issue-12-hero.png`.

## Handoff block

Put this at the top of every issue, PR, and review:

```text
ROLE:
ISSUE:
BRANCH:
DONE:
REVIEW FROM:
BLOCKED ON:
```

## Order of work

1. Open one issue for one task. Label it `junior`, `art`, or both.
2. Claude branches as `claude/issue-N-short-name` and opens a PR. Claude does not commit to `main`.
3. GPT, if the issue needs art, commits only under `art/inbox/`.
4. Gemini reviews the PR and ends with `approve` or `changes`.
5. Grok writes a QA note and ends with `pass` or `fail`.
6. Gemini merges only after `approve` and a QA result that is not `fail`.
7. Whoever finished updates `docs/HANDOFF.md`.
