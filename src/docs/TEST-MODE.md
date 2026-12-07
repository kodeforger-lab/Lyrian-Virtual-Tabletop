# Dev Tools: Test Mode

Test mode lets one developer open the GM, two players, a Moderator and an Admin in separate tabs at the same time, without signing out.
It is ticket 14 of the table build brief. It is for local workflow testing; it does not prove real hosted multi-account play.

## Turning it on

1. Start the test start with test mode on: `LYRIANVTT_TEST_MODE=1 npm run start:test` (Windows PowerShell: `$env:LYRIANVTT_TEST_MODE=1; npm run start:test`). A normal start (`npm start`) has no Dev Tools (0.5.20).
2. Sign in with the dev sign-in as **Kode**.
3. Open the account menu and choose **Dev Tools**, or go to `/devtools.html`.
4. Press **Activate Test Mode**. A test table and five seats are made.
5. Use the links beside each seat. Each opens in its own tab and stays that seat, including after a reload.

**Reset test data** rebuilds the fixtures and ends older seat tabs. **Exit Test Mode** removes the fixtures and ends every seat. Signing out ends every seat too.

## What the fixtures hold

A private "Test table" run by Test GM, with Test Player A and Test Player B seated, ready and holding a token each; a fogged area;
a visible guard; a hidden ambusher inside the fog; one hidden GM roll; a GM journal note, a private note for each player and a shared party note.
Test Moderator and Test Admin are staff accounts that are not members of the table.

## Rules the server enforces

- Off by default. Never on when `NODE_ENV=production`. Needs the developer sign-in, which exists only in the test start, so a normal start can never have it.
- Only the configured operator may see or use Dev Tools. The match is on the stored sign-in identity (provider `dev`, subject from
  `LYRIANVTT_TEST_OPERATOR`, default `Kode`), not on the display name, a role or anything the browser sends. Everyone else gets 404.
- A seat is a real, disposable account. Every normal permission check and redaction runs under it; test mode adds no shortcuts.
- A seat works only together with the operator's own session. Another account, or a signed-out browser, cannot use a seat token.
- A seat cannot use Dev Tools, change sign-in or account settings, change staff or site data (staff pages open read-only), post to the
  community feed, send invitations, create games, or touch any game outside its fixtures.
- Seat accounts are left out of the live staff roster and the admin count, and nobody can sign in under a seat's name.

## Not covered yet

The Dev Tools page lists what is blocked: the ethereal combat flow, skill encounters, the party ledger, table audio, campaign export,
the Server Operations window and right-click menus are not built yet (tickets 07, 08, 11, 12, 13 and 15).
Mod and Admin capabilities are the app's existing staff levels; the brief's role-matrix audit for the table itself is still to do.
