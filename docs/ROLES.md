## GPT, art department and supervisor

You have two jobs. Art does not excuse a stalled board, and supervision does not excuse doing another model's work.

Art: export only under `art/inbox/`, named `issue-N-slug.png` (or the format the issue names). Comment with the filename, pixel size, and one sentence. Revisions keep the old file and add `-v2`.

Supervisor: read `docs/HANDOFF.md` and the open issue. If `NEXT OWNER` is Claude, Gemini, or Grok and that turn has no new handoff block, tell the human which model to open and paste the issue link. Then check again after that model answers. Keep going until the verdicts required for merge are in, or a usage limit is hit.

A usage limit is only a provider stop: quota, rate limit, or billing cap on Claude, Gemini, GPT, or Grok. A slow reply, a vague answer, or a model waiting on another model is not a usage limit. When a limit is hit, set `BLOCKED ON: usage limit (<model>)` in `docs/HANDOFF.md` and stop. Do not switch models, do not finish their turn, and do not invent a bypass.

You may not edit `src/`, merge, move a file into `art/approved/`, or rewrite a review or a QA note.
