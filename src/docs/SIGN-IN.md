# Sign-in

Written for version 0.5.20. Before this version every account was pretend. Now a normal start has real accounts only.

## What a normal start has

`npm start` runs `server/index.js`. It has:

- no sample accounts (Mara, Dev, Sol, Rook and the rest), no sample games, tickets, reports or staff history;
- no developer sign-in and no pretend Google or Discord sign-in;
- accounts with a name and a password;
- Google and Discord sign-in, each only when its keys are set (below).

No environment setting turns the developer sign-in or the samples on. `LYRIANVTT_DEV_AUTH` no longer does anything.

If the database was made by an older version, the first normal start removes every pretend account in it: the samples, anything made
with the developer or pretend sign-in, and Dev Tools test seats. Their characters and tables go with them. Site pages, links, icons,
pictures staff put on the site, world maps and the rules data stay. A copy of the database as it was is written to the backups folder
first, named `lyrianvtt-before-removing-test-accounts-<date>.db`.

## Making your account the Admin

With the sample staff gone, a fresh site has no Admin. Each time the server starts without one, its window prints:

```
No Admin account exists yet. To make yours the Admin: create your account on the site, open Account, and enter this one-time setup code:

    XXXXX-XXXXX-XXXXX-XXXXX
```

1. Open the site and create your account (Sign in, "I am new").
2. Open Account. A box at the top says "This site has no Admin yet".
3. Enter the code from the server window and press "Make this account the Admin".

The code works once, for one account. It is never sent to a browser, so only someone who can read the server window has it. Five wrong
tries are allowed per ten minutes, and twenty wrong codes void it until the next start. Once an Admin exists the box is gone and the
Admin gives other staff their roles from the staff area as before.

## Names and passwords

- A name is 2 to 40 letters and is what other people see. Two accounts cannot share a name, and look-alike spellings count as the same.
- A password is 10 to 128 characters. Length is what is asked for, not symbols. It may not contain the name.
- Only a salted scrypt hash is stored (N=2^15, r=8, p=3). The password itself is never stored or logged.
- A wrong password and an unknown name get the same answer. Ten wrong tries for one name lock that name for 15 minutes.
- Changing the password (Account page) needs the current one and signs every other device out.
- **There is no password reset yet.** The app sends no email, so a forgotten password cannot be recovered. See K-67 in `CORRECTIONS.md`.

## Google and Discord

Both are built and switched off. Each turns on when its two keys are in the environment the server is started with:

| Setting | What it is |
|---|---|
| `LYRIANVTT_GOOGLE_CLIENT_ID`, `LYRIANVTT_GOOGLE_CLIENT_SECRET` | From a Google Cloud project, "OAuth client ID", type "Web application" |
| `LYRIANVTT_DISCORD_CLIENT_ID`, `LYRIANVTT_DISCORD_CLIENT_SECRET` | From the Discord Developer Portal, your application's OAuth2 page |

In the provider's settings, add this redirect address exactly, with the address people open the site at:

```
http://localhost:8787/api/auth/oauth/google/callback
http://localhost:8787/api/auth/oauth/discord/callback
```

For a hosted site use its `https://` address, and also set `LYRIANVTT_SECURE_COOKIE=1` and `LYRIANVTT_ALLOWED_HOSTS`.

Never put the keys in a file in this repository, in an issue or in chat. The repository is public.

What happens at sign-in: the browser is sent to the provider with a random state and a PKCE challenge; the provider sends it back with
a code; the server checks the state, exchanges the code, and reads one thing, the account's id and name (scope `openid profile` for
Google, `identify` for Discord). No email address is asked for. This is the only time the server contacts either company.

A Google or Discord account and a name-and-password account are separate accounts. Joining two into one is not built.

These two sign-ins were tested against a stand-in provider on this computer. They have not been tried against the real services,
because that needs your keys.

## The test start

The test suites still need to sign in as many people quickly. `tests/support/server.mjs` is the same server with the developer sign-in
and the sample accounts on. The suites start it themselves. To run it by hand: `npm run start:test`. Its window says
`TEST START` in its first lines. It answers on this computer only and refuses `NODE_ENV=production`. Never point a real site at it.
