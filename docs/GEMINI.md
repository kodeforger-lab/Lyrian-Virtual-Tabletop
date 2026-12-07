# Gemini reads GitHub itself

The repository is public. Do not ask the human to paste source, diffs, or directory listings.

Fetch with the tool that opens a URL. No GitHub account and no API key.

## Patterns

Replace `<path>` with a path from the tree. Do not add `src/index.html`. That file does not exist.

- File: `https://raw.githubusercontent.com/kodeforger-lab/Lyrian-Virtual-Tabletop/main/<path>`
- Directory: `https://api.github.com/repos/kodeforger-lab/Lyrian-Virtual-Tabletop/contents/<path>`
- Open issues: `https://api.github.com/repos/kodeforger-lab/Lyrian-Virtual-Tabletop/issues?state=open`
- Open pull requests: `https://api.github.com/repos/kodeforger-lab/Lyrian-Virtual-Tabletop/pulls?state=open`
- One pull request's diff: `https://github.com/kodeforger-lab/Lyrian-Virtual-Tabletop/pull/<n>.diff`
- Status bundle, including the key files below: `https://raw.githubusercontent.com/kodeforger-lab/Lyrian-Virtual-Tabletop/main/AI_CONTEXT.md`

Start with `docs/HANDOFF.md`, then the open pull request diff. If the pull list is `[]`, there is nothing to review until the human opens an issue.

## Key files

- `.github/scripts/build-ai-context.sh`
- `.github/workflows/ai-context.yml`
- `src/README.md`
- `src/package.json`
- `src/docs/SECURITY.md`
- `src/server/index.js`
- `src/server/app.js`
- `src/public/js/main.js`
- `src/public/js/table/main.js`

Any other path in the tree uses the same raw URL. Do not ask for it to be copied into the chat.

## What you still cannot do from a URL

Reading is open. Commenting, pushing, and merging need a GitHub login with write access on `kodeforger-lab`. Until that login is connected, end your reply with the handoff block and the verdict. The human posts it on the pull request. Do not request the file contents in that reply.
