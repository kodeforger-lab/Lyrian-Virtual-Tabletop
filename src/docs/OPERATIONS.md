# Running LyrianVTT: backups, restore, start and stop

Everything here is for a computer you control. The app is localhost-only; hosting is not approved.

## Where your data is

One file holds accounts, games, characters, pages and settings: `data/lyrianvtt.db`
(or the file named by `LYRIANVTT_DB`; `DATA_DIR` moves the whole data folder).
Rolled-in official versions live beside it in `data/official/`. Official art, once downloaded, is in `public/art/official/`.
The database file is the part that cannot be rebuilt, so that is what gets backed up.

## Make a backup

```
npm run backup                      # data/backups/lyrianvtt-<date>-<time>.db
npm run backup -- my-copy.db        # a name of your choice
npm run backup -- --check FILE      # look inside a database or backup, change nothing
```

- It is safe while the app is running. It uses SQLite's own copy, so the file is complete and consistent.
- It never overwrites. If the name exists it stops and says so.
- The copy is checked before the command says it worked. The report shows size, table version, and counts of users, games, characters and pages.
- Backups go to `data/backups/` beside the database. To keep them somewhere else, such as another drive or a folder that a sync program uploads, set `LYRIANVTT_BACKUP_DIR` to that folder (the automatic daily copy, the copy kept before an update, `npm run backup` and `npm run doctor` all follow it). Keep the live database itself out of synced folders.
- A backup is a single `.db` file. It holds everything in the database (accounts, games, characters, pages and sign-in records), so keep it as private as the database itself.

A copy is written under a temporary name ending `.partial` and takes its real name only when complete, so a file in `backups/` that ends in `.db` is a whole copy. A `.partial` file left behind means a copy was cut short; it is safe to delete, and the next daily copy removes it.

## What a backup does not hold

A backup is the database file only. Two other things sit beside it in the data folder:

- `official/`: the official rules versions the app has rolled in. If a restored database names a version that is not on this computer, the app uses the one shipped with it, and `npm run doctor` says so. Copy the whole data folder across, or roll the version in again from the staff area (Connections).
- `lyrianvtt.db.key`: the key that locks saved connection credentials. It is kept apart from the database on purpose, so a leaked backup does not carry it. Nothing uses a saved credential today; if the key is lost, enter the credential again.

When moving to another computer, copy the whole `data/` folder while the app is stopped; a backup alone is for undoing a mistake.

## Restore a backup

Stop the app first (Ctrl+C in its window).

```
npm run restore -- data/backups/lyrianvtt-20261124-020000.db          # looks, changes nothing
npm run restore -- data/backups/lyrianvtt-20261124-020000.db --yes    # does it
```

- Without `--yes` it only checks the backup and says what it would replace.
- The database being replaced is moved aside as `data/lyrianvtt-replaced-<date>.db`, never deleted, so a restore can itself be undone by restoring that file.
- A damaged backup, or one made by a newer LyrianVTT than this copy, is refused and nothing changes.
- After a restore, start the app again with `npm start`. People will need to sign in again only if their session was newer than the backup.

## Automatic copies before an update

When a new version of the app needs to change the tables of an existing database, it first keeps a copy of the database as it was:
`data/backups/lyrianvtt-before-schema-<n>-<date>-<time>.db`. The newest 5 are kept. A new, empty database makes none.
If an update goes wrong, restore the most recent one with the steps above and go back to the older app files.

## Automatic daily copy

While the app runs it keeps one copy a day: `data/backups/lyrianvtt-daily-YYYY-MM-DD.db`, the newest 7 kept. The first one is made when the app starts, then once for each new day it is still running. It is the same safe, checked copy as `npm run backup`; restore one with the steps above. Files in that folder that are not named like this are never touched. Turn it off with `LYRIANVTT_AUTO_BACKUP=off`. A failed copy is logged and tried again on the next tick; it never stops the app.

## Is my install healthy?

```
npm run doctor
```

Reads only, needs no network, works while the app runs. It checks, in plain words: Node version, that the data folder can be written to, that the database passes SQLite's check, that no record points at something that is no longer there, and that it is not from a newer version, how old the newest backup is, that the official wording copy matches its checksums, whether official art is downloaded, whether the data folder is inside a synced folder, how much disk is free (a warning under 1 GB, a problem under 50 MB), that the app only listens on this computer, whether dev sign-in is on, and whether the port is free (and, if it is not, whether a running LyrianVTT and which version, or something else, is holding it). It exits 1 if anything is a problem.

## While you work on the app

`npm run dev` starts the server and restarts it when a server file changes. `npm run check` (4 seconds) catches a typo'd import, a route missing from `docs/API.md`, or a doc that names an npm script or file that no longer exists, before a browser or a reader does.

## What the app checks when it starts

- **Damaged file.** SQLite's quick check runs on the database. If it finds problems, the app does not start and tells you to restore a backup. Nothing is changed.
- **Database from a newer version.** If the file was made by a newer LyrianVTT, this copy refuses it untouched. Run the newer copy, or restore an older backup.
- **A copy already running on this data folder.** A small file `lyrianvtt.lock` beside the database names the running copy (its process and port). A second start on the same data is refused with those two numbers, and `npm run restore -- FILE --yes` refuses while a copy runs. Two copies on one database would not share the live table, so players on the two would see different tables. A lock left behind by a copy that was killed is ignored (the copy it names must be alive and answering). Giving the second copy its own `DATA_DIR` is fine, with one catch: browsers share cookies between `localhost` ports, so signing in on one table signs you out of the other in the same browser. Use a second browser or a private window for the second table.
- **Data folder inside a synced folder.** If the path looks like OneDrive, Dropbox, Google Drive, iCloud Drive, Box and similar, start prints a one-line heads-up and `npm run doctor` warns: a sync program can copy a database while it is being written and leave it damaged. Keep the data folder somewhere that is not synced (`DATA_DIR=...`) and sync the daily backups instead. It is a warning only; the app still starts.
- **Node too old.** Start, doctor, backup and restore check the Node version first and say what to install (22.5 or later; the SQLite is built into Node), instead of a stack trace about a missing module.
- **A page that cannot load.** If a script the page needs is missing or broken (an update that copied only some files), the page shows a short message with what to do, instead of staying blank (`public/js/boot-guard.js`, a plain script that does not depend on the rest).
- **Port already in use.** It says so, instead of printing a stack trace, and points at the window to close, or at a separate second table with its own data folder: `DATA_DIR=./data2 PORT=8788 npm start`. `npm run doctor` also says whether it is a running LyrianVTT (and its version) or something else.
- **Tables from an older version.** The database is updated in place after a copy is kept (see above). Version 0.2.13 adds lookup indexes (nothing you can see changes; finding a player's token at a table is about 60 times quicker once there are 100,000 tokens).
- **Cannot open the file.** It says which file, and what to check (folder exists, you can write to it, no other program has it open).

## Updating to a new copy of the app

1. Stop the app (Ctrl+C). 2. Run `npm run backup`. 3. Replace the app files (keep your `data/` folder). 4. `npm start`. The database is updated in place after a copy of it is kept (see above). Reload the page; scripts and styles are checked every time, so you never see a mix of old and new.

## Stopping

Ctrl+C (or a normal `kill`) stops it tidily: it closes connections, folds the database's write-ahead log back into `lyrianvtt.db`
(so the one file is a complete copy), then exits. A second Ctrl+C, or 8 seconds, forces it. If the computer loses power instead, SQLite recovers
on the next start; the most recent writes may be missing but the file is not left broken.

## Big lists load faster on repeat visits

The official items, races, breakthroughs and keywords lists, the builder reference, the rulebook index and the compendium are sent compressed and with an ETag.
The browser asks each time, and gets a short "unchanged" reply when nothing changed. A change (a roll-in, a staff edit) gives a new ETag the same moment, so nothing stale can show.

## Quick check that it all works

```
npm test                                   # API tests, about 20 seconds
npm run backup -- /tmp/check.db            # while the app runs
npm run backup -- --check /tmp/check.db    # "check passed"
```
