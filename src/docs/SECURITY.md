# Security notes

Where LyrianVTT stands on network and web security, what was tightened in v0.2.12, and what is still open. Hosting is not approved: the app binds to `127.0.0.1` only and refuses any other address. Everything below is written for that situation plus the day hosting is approved.

## What protects it now

| Risk | What stops it | Where it is tested |
|---|---|---|
| A web page on another site reaching the local app through a name that points at 127.0.0.1 (DNS rebinding). With dev sign-in on, such a page could have signed in as the staff Admin | Every request must carry a `Host` that is `localhost`, `127.0.0.1` or `[::1]` (or a name listed in `LYRIANVTT_ALLOWED_HOSTS`); anything else gets `421 bad_host`, pages included (v0.2.12) | `tests/api/netsec.test.js`, `tests/qa/security.test.mjs` |
| A change asked for by another site (CSRF) | Session cookie is `HttpOnly; SameSite=Lax`; mutating requests need a matching `Origin`, and a `Sec-Fetch-Site` of anything but same-origin is refused even with no `Origin` (v0.2.12); only JSON bodies are accepted, so a cross-site form cannot send one; no CORS headers, so other sites cannot read answers | `security.test.mjs` (CSRF-ish), `netsec.test.js` |
| Account and sign-in flooding | 40 sign-ins per 10 minutes per address; a user keeps their 20 newest sign-ins; a sign-in ends after 90 days however busy; expired ones are removed in the background (v0.2.12) | `netsec.test.js` |
| Guessing a session or invite code | Session tokens are 32 random bytes, stored only as a SHA-256 hash; a pre-set cookie is never adopted; invite codes are 10+ characters with a forced rate limit | `security.test.mjs` |
| Script injection | `script-src 'self'`, no inline scripts, `object-src 'none'`, `base-uri 'none'`, framing refused; stored text comes back as JSON and is escaped by the page templates; links accept only safe schemes | `security.test.mjs` |
| Hostile files | Uploads are checked by their first bytes (PNG, JPEG, WebP, GIF only), capped at 5 MB, served with a fixed type and `nosniff`; static files cannot escape `public/` and dot-files are never served | `security.test.mjs` |
| Oversized or slow requests | Body limits (256 KB JSON, larger per route where needed), header timeout 15 s, request timeout 60 s, at most 100 headers, 1,000 requests per connection, 1,000 connections, 8 live table connections per user and 400 in all (v0.2.12) | `security.test.mjs`, `netsec.test.js` |
| Reading what you may not | Every route declares who may call it; private games answer 404; hidden rolls and GM-only data are filtered per viewer, including on live connections; staff levels are enforced on the server | `authz.matrix.test.mjs`, `privacy.test.mjs` |
| SQL injection | Every query is parameterised; search wildcards are escaped | `security.test.mjs` |
| The new rules-version download talking to the wrong place or sending too much | It only asks the feed's own address (a test copy may use a loopback address); it never follows a redirect; one reply over 32 MB, 256 MB in all, or a list asking for more than 2,000 records is refused; a reply with replacement characters is asked for again; any failure leaves the old version in use. Only an Admin can start it, with a second confirmation | `netsec.test.js`, `rollin*.test.js` |
| A live-table connection that stops reading, so the server keeps queuing events for it | The connection is cut once more than 1 MB is waiting to be sent; the browser reconnects and the table resyncs it (v0.2.13) | `tests/api/hub.test.js` |
| Private data in backups | Backups (`data/backups/`, made by `npm run backup`, before an update, and daily) hold the same private data as the database, so they get the same care: they sit outside `public/`, which the web server never serves, and the credential key is a separate file, so a copy of the `.db` alone cannot decrypt the stored credential. Do not zip the whole `data/` folder to share it | `tests/api/ops.test.js`, `tests/api/autobackup.test.js` |
| Secrets | The stored connection credential is encrypted at rest (AES-256-GCM) with a key from `LYRIANVTT_SECRET` or a `0600` file next to the database, and is never returned or logged | `staffcontent.test.js` |
| Browser protections on every answer | `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy: same-origin`, `X-Permitted-Cross-Domain-Policies: none`; `Strict-Transport-Security` once `LYRIANVTT_SECURE_COOKIE=1` | `netsec.test.js` |
| Dependencies | None at run time (Node's own modules only), so there is no package supply chain to attack | |

## Changed in v0.2.12

- Host check (`421 bad_host`). Found by trying it: a request with `Host: evil.example` and a matching `Origin` signed in as Mara and received a session.
- `Sec-Fetch-Site` check on every change.
- Sign-in rate limit. Found by trying it: 150 new accounts from one address were all created.
- Session limits (20 per user, 90 days at most) and a background clean-up of expired ones.
- A cap of 400 live table connections for the whole server.
- Two more browser headers, and HSTS when cookies are marked secure.
- Slow-connection limits on the HTTP server.
- Download client: no redirects, size limits, record-count limit.

## Still open (not changed, and why)

1. **No encryption in transit.** Plain HTTP on localhost is fine for one computer. Hosting needs HTTPS in front of it, `LYRIANVTT_SECURE_COOKIE=1`, and `LYRIANVTT_ALLOWED_HOSTS=<the site name>`.
2. **Closed in 0.5.20: the developer sign-in and the pretend providers.** A normal start has neither, has no sample accounts, and no setting can add them; they remain only in the test start the suites use (`docs/SIGN-IN.md`). What is still open in their place: a forgotten password is recovered with a recovery code or a staff-issued reset code, not by email (0.5.21), so an Admin who is talked into making a code for the wrong person hands over that account; Google and Discord sign-in were tested against a stand-in, not the real services; and a password account has no second factor.
3. **The CSRF token is checked only when sent.** The cookie, Origin and Sec-Fetch-Site rules cover browsers today. Making the token required (planned for v0.3) means every client, including the pop-out windows and the test helpers, must send it.
4. **`style-src 'unsafe-inline'`.** Pages use style attributes, so inline styles are allowed. Scripts are not, so injected markup cannot run code, but it could restyle the page. Removing it is a front-end refactor.
5. **Rate limits are kept in memory and keyed by the connecting address.** They reset on restart. Behind a proxy every visitor would share one address, so hosting needs trusted-proxy handling first.
6. **Other programs on the same computer can reach the app**, and the database and its key file are protected only by the operating system's file permissions. The app is not a defence against someone who already controls the computer.
7. **Sign-in lockout is kept in memory.** Ten wrong passwords lock a name for 15 minutes and sign-ins are limited per address, but both counts reset when the server restarts, and failed sign-ins are not written to a log.
8. **Rules-version downloads trust the feed's content once it passes the checks above.** The checks cannot tell a legitimate rules change from a malicious one. That is why the roll-in shows what changed by name, keeps the old version, and sends differing staff edits to a person.

## Before hosting

- [x] Real sign-in: name and password, and Google and Discord with the provider's state check and PKCE; dev sign-in and the simulated providers gone from a normal start (0.5.20).
- [ ] Google and Discord sign-in tried against the real services with the owner's keys; a way to recover a forgotten password.
- [ ] HTTPS, HSTS, secure cookies, the site name in `LYRIANVTT_ALLOWED_HOSTS`.
- [ ] Trusted-proxy handling for rate limits and real client addresses.
- [ ] CSRF token required on every change.
- [ ] Decide on `style-src` and remove inline styles if possible.
- [ ] Backups: a daily copy exists on the same computer (v0.2.13). Still needed before hosting: a copy kept on another machine, with the key kept apart from it.
- [ ] An outside review, and a plan for who reads security reports.

## Checking it yourself

```
npm test                                   # includes tests/api/netsec.test.js (11 tests)
LVTT_QA_VERSION=0.2 node --disable-warning=ExperimentalWarning --test --test-concurrency=1 --test-timeout=120000 --test-force-exit tests/qa/security.test.mjs
curl -i -H 'Host: evil.example' http://127.0.0.1:8787/api/health      # expect 421
```
