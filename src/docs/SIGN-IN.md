# Sign-in

Written for version 0.5.20; the forgotten password section is 0.5.21 and linking is 0.5.22. Before this version every account was pretend. Now a normal start has real accounts only.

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
- Changing the password does not change the recovery code (below).

## A forgotten password

The site sends no email, so there is no "email me a link". There are three ways back in. Each one ends with the person choosing their
own new password on the sign-in page under "I forgot my password"; nobody else ever sees or sets it.

1. **The recovery code.** Everyone is shown one when their account is made, once, with a button to copy it. Name, recovery code, new
   password. The Account page makes a new one at any time (it asks for the current password), which replaces the old one.
2. **A reset code from an Admin.** In the staff area, Team, "Password reset code": the Admin types the account's name and gets a code
   to pass on outside the site (Discord, in person). It works once, for 24 hours. Making a second code cancels the first. Every code
   made is in the audit log and the account gets a notice. The Admin should be sure who is asking: whoever holds the code gets the account.
3. **From the command line**, for whoever runs the server, when the Admin is the one locked out:

   ```
   npm run reset-code -- "Account Name"
   ```

   It prints a code that works once, for one hour, and can be run while the site is running.

After any reset every device signed in to the account is signed out, every unused reset code for it is cancelled, and a new recovery
code is shown. Wrong codes count against the name the same way wrong passwords do: ten, and the name is locked for 15 minutes.

Only a hash of each code is stored. A code is 20 random letters and digits.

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

### Linking Google or Discord to an account you already have

On the Account page, under Sign-in, each provider that is set up has a "Link" button. Pressing it sends you to the provider; when you
come back, that Google or Discord account signs in to the account you were signed in to, with its name and everything in it unchanged.

- "Unlink" takes it off again. The last way of signing in cannot be removed: an account with no password keeps its last link until a
  password is added.
- One Google account and one Discord account per site account.
- An outside account that already signs in to a different site account is refused. Two site accounts are never merged: to move a
  Google sign-in from one account to another, unlink it from the first (or delete that account) and then link it to the second.
- The account gets a notice each time something is linked or unlinked.

These two sign-ins were tested against a stand-in provider on this computer. They have not been tried against the real services,
because that needs your keys.

## The test start

The test suites still need to sign in as many people quickly. `tests/support/server.mjs` is the same server with the developer sign-in
and the sample accounts on. The suites start it themselves. To run it by hand: `npm run start:test`. Its window says
`TEST START` in its first lines. It answers on this computer only and refuses `NODE_ENV=production`. Never point a real site at it.
