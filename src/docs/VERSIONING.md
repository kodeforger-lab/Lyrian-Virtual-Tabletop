# Version numbers

Every saved build of LyrianVTT has its own number, written three numbers with dots: `0.2.14`.

| What happened | What changes | Example |
|---|---|---|
| A build is saved (any change, large or small, even docs only) | the **last** number goes up by one | `0.2.14` to `0.2.15` |
| A **large milestone** is reached | the **middle** number goes up by one and the last goes back to 0 | `0.2.15` to `0.3.0` |
| The owner decides the app is ready to be called 1.0 | the **first** number goes up | `0.9.4` to `1.0.0` |

The first number stays 0 until the owner says otherwise. What counts as a large milestone is the owner's call: the builder may suggest one, but never moves the middle number alone.

## Where the number shows

- The page footer: "LyrianVTT v0.2.14 · build 2026-11-24 06:40".
- `/api/health` and `/api/site` (`appVersion`), and the first line of `npm run doctor`.
- The name of the saved zip: `lyrianvtt-app-0.2.14.zip`. A zip is never saved over another one's name.
- The newest entry at the top of `CHANGELOG.md` (`## v0.2.14 ...`).

The number is kept in one place, `package.json`; everything above reads it from there.

## Saving a build

```
npm run version:save          # 0.2.14 -> 0.2.15 (add --dry after -- to preview: npm run version:save -- --dry)
npm run version:milestone     # 0.2.15 -> 0.3.0, only when the owner has agreed it is a milestone
npm run version:show          # what the number is now
```

Then write the `## vX.Y.Z` entry at the top of `CHANGELOG.md`. `npm run check` (and so `npm test`) fails while the newest entry does not match the number in `package.json`, so a build cannot be saved under a number the history does not know. A test report should always say which number was tested.
