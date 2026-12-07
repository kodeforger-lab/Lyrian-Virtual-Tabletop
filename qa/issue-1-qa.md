ROLE: Grok
ISSUE: #1
BRANCH: main
DONE: Ran the imported site at v0.5.19 on Node 22.23.3. Home and Games work. The table opens, then its default windows cover the session banner and the move hint.
NEXT OWNER: Human
VERDICT: fail
BLOCKED ON: none

## Steps

1. `cd src && npm start`. Server listened on http://127.0.0.1:8787. Dev sign-in was on.
2. Opened `/` as a guest at 1440px.
3. Opened `/#/signin`, signed in as Rook with the local developer form.
4. Opened `/#/games`.
5. Opened `/table.html?game=gam_winter` at 1440px and at 390px.
6. Checked static files, local module imports, and the table API.

## Expected

The home page, the games list, and the table for The Long Winter render without a script error. The session banner and the move hint stay readable. A guest cannot read the table API.

## Actual

- Home at 1440, guest and Rook: pass. Nav, sign-in, and the sample games render. Banner areas are labeled media slots, not broken images.
- Games at 1440, Rook: pass. Five games, correct badges (Full, Closed, Accepting players, Friends only). Create-a-game and invitation fields are visible.
- Sign-in as Rook: pass. `/api/me` returns usr_rook. `/api/games/gam_winter` says role gm.
- Guest `GET /api/games/gam_winter/table`: 401 Sign in first.
- Signed-in table API: 200, one scene, Connected in the page.
- 58 local JS imports resolve. HTML script and style refs exist. Missing `/api` and missing static files return 404. An unknown site path returns the home shell, which is the client router.
- No failed network responses and no page script errors during the browser pass.

## Defects

1. Table at 1440. On open, Turn order, GM controls, Chat, Zoom, and Party all float at once. The banner "Start the session when your players are ready" is sliced to "ession when y" behind GM controls. The move hint at the lower left is sliced to "Move: drag a toke".
2. Table at 390. The game name is gone from the header. The tool rail covers the session banner. GM control tabs wrap so Ping sits alone. Zoom shows 29%.

## Art

No new art. The home and games headers are empty media slots by design until official art is supplied.

## Result

fail
