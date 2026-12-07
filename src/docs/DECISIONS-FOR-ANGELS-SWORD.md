# Decisions for Angel's Sword: Read Me

Written 2 December 2026 against LyrianVTT 0.5.11.

**Who this is for:** the Angel's Sword staff. LyrianVTT is a fan-built virtual tabletop for Angel's Sword: The Lyrian Chronicles. It works today on one computer only. Before it can be put online for players, a number of choices belong to you and not to the builder. This file lists every one of them in one place.

**How to use it:** each choice has a number (AS-1 and so on), what the app does today, the choice to make, and what is needed from you. Write your answer on the "Answer" line and send the file back, or answer by number in a message ("AS-4: b").

**Nothing here is switched on.** The app is not hosted anywhere, links no Patreon account and sends no email. It asks Angel's Sword's servers for one thing only, a new rules version, and only when an Admin presses the buttons for it (AS-10). Each of those waits on an answer below.

## The short list

| # | Area | The choice | Blocks going online? |
|---|---|---|---|
| AS-1 | Permission | May this app be hosted for the public at all, and under what name | Yes |
| AS-2 | Permission | May the official wording be stored and shown inside the app | Yes |
| AS-3 | Permission | Official art, the logo and the game's name | Yes |
| AS-4 | Hosting | Who runs the server and pays for it | Yes |
| AS-5 | Hosting | The site's address | Yes |
| AS-6 | Sign-in | Which sign-in services, and who owns their developer accounts | Yes |
| AS-7 | Patreon | Whether to link Patreon, and with whose Patreon developer keys | No |
| AS-8 | Patreon | What each tier gives | No |
| AS-9 | Patreon | What happens when a pledge ends | No |
| AS-10 | Official data | Whether the app may read the official feed, and how often | No |
| AS-11 | Official data | Who approves a new rules version before players see it | No |
| AS-12 | Official data | Addresses for entries, and data the feed does not carry | No |
| AS-13 | Storage | Picture and file sizes | No |
| AS-14 | Storage | A storage limit per person or per game | Yes |
| AS-15 | Storage | Limits on characters, games and saved expeditions | No |
| AS-16 | Storage | How long things are kept | Yes |
| AS-17 | Backups | Where the off-site copy lives and who can restore it | Yes |
| AS-18 | Privacy | Terms, privacy notice and minimum age | Yes |
| AS-19 | Privacy | Who may see the world map without signing in | No |
| AS-20 | Staff | Who holds Admin, Moderator and Web Page Editor | Yes |
| AS-21 | Staff | Who answers reports, appeals and support requests, and how fast | Yes |
| AS-22 | Staff | Who approves homebrew into the compendium | No |
| AS-23 | Security | Outside review and who receives security reports | Yes |
| AS-24 | Security | Outside video and chat frames on pages | No |
| AS-25 | Contact | Email, announcements and the public contact | No |
| AS-26 | Rules | Rules numbers the app and the rulebook disagree on | No |
| AS-27 | Permission | The winged sword used as the "friend is here" mark on the world map | No |

## 1. Permission

### AS-1. May this app be hosted for the public
**Today:** the app refuses to listen on anything but the computer it runs on. Its own notes say "Hosting is not approved".
**The choice:** (a) not hosted, stays a private tool; (b) hosted as an unofficial fan site with a clear notice; (c) hosted as an official Angel's Sword service.
**Needed from you:** the answer, and if (b) or (c), the wording of the notice or the official name to use.
**Answer:**

### AS-2. Official wording inside the app
**Today:** a copy of the rules data for version 0.13.3 is stored with the app and shown word for word in the character builder, the compendium and class and item cards. It was taken on 10 November 2026 from an unofficial fan data pack (by VerboseBard) built from your open feed, and compared with the live feed on 23 November 2026: identical. The rulebook itself is only linked, never retold. The app's notes call this copy "temporary, local use only".
**The choice:** (a) the copy may stay and be shown to the public; (b) it may be shown only to signed-in players; (c) remove it and link out to your site for all wording.
**Needed from you:** the answer, and the credit line you want shown.
**Answer:**

### AS-3. Art, logo and name
**Today:** official art is not shipped with the app. The person running it fetches it once with a script (1,058 small pictures) and the app then shows it from its own copy. The project owner's note of 23 November 2026 says the site owner allows the art to be reused; please confirm that covers a hosted copy. The rulebook symbol in the app is a stand-in drawing because no logo file was supplied. The app is called LyrianVTT.
**The choice:** whether official art may be served from a hosted copy, whether the real logo may be used, and whether the name is acceptable.
**Needed from you:** the logo file if allowed, and any rules for using the art.
**Answer:**

### AS-27. The winged sword as the friend mark
**Today:** on the world map, a town with one of the viewer's friends or party members in it shows a small blue winged sword. It is a copy of the sword on your site icon, taken from a screen capture of rpg.angelssword.com on 6 December 2026, at 120 pixels.
**The choice:** (a) allow it as it is; (b) allow it and send a clean original file to replace the capture; (c) do not allow it, and the app draws its own mark.
**Needed from you:** the answer, and for (b) the file (SVG, or PNG at 256 pixels or more, on a clear background).
**Answer:**

## 2. Hosting

### AS-4. Who runs the server
**Today:** one program (Node 22.5 or later, nothing else to install) and one database file. No hosting account exists.
**The choice:** (a) Angel's Sword runs it on its own account; (b) the builder runs it and you are given access; (c) a third party.
**Needed from you:** the answer, who pays, and one named person who can restart it.
**What it takes before going online** (from the app's security notes): HTTPS in front of it, real sign-in, handling for a proxy so rate limits see real addresses, the request token required on every change, an off-site backup, and an outside review. None of these is done.
**Answer:**

### AS-5. The site's address
**Today:** none. The app only answers on a name it has been told to trust.
**The choice:** a name under your own domain (for example a "table" or "vtt" name under angelssword.com) or a separate one.
**Needed from you:** the name, and who controls its DNS.
**Answer:**

## 3. Sign-in

### AS-6. Sign-in services
**Today (0.5.20):** people sign in with a name and a password. Real Google and Discord sign-in are built and switched off until keys are supplied. The pretend sign-ins and the sample accounts are gone from the site.
**The choice:** which services to offer (Google, Discord, Patreon, others), and whose developer accounts hold the keys. The keys decide what name players see on the consent screen ("Angel's Sword wants to...").
**Needed from you:** the list, and the client ID and secret for each, given to whoever runs the server and never put in the app's files or in chat.
**Answer:**

## 4. Patreon

Your Patreon page is linked from the app's menus (`patreon.com/c/angelsswordrpg/membership`). Starter text on one page already says "Support on Patreon: Extra slots and storage", which promises something not yet decided. It will be reworded to match your answers.

### AS-7. Link Patreon accounts
**Today:** the Patreon button answers "Patreon linking is not available yet." Nothing is connected.
**The choice:** (a) no linking, the page is only a link; (b) players link their Patreon account and the app reads their tier.
**Needed from you if (b):** a Patreon API client created from the Angel's Sword creator account (client ID, secret, and the redirect address once AS-5 is known), and the campaign it reads.
**Answer:**

### AS-8. What each tier gives
**Today:** nothing differs between a patron and anyone else.
**The choice:** for each tier, what it unlocks. Things the app could vary: storage (AS-14), number of characters and games (AS-15), animated maps, a badge by the name. Also decide what stays free for everyone.
**Needed from you:** a table of tier names and benefits.
**Answer:**

### AS-9. When a pledge ends
**The choice:** when someone stops pledging and is over the free limits: (a) everything stays readable but nothing new can be added until they are under the limit; (b) a grace period, then (a); (c) extra content is removed after notice.
**Needed from you:** the answer and the length of any grace period. The app already lets every account export everything it owns.
**Answer:**

## 5. Official data (the API link)

### AS-10. Reading the official feed
**Today:** the app works from an installed copy. The feed that copy came from is `clio-proxy.angelssword.com/api/ttrpg`. The app never calls it by itself. An Admin can press "check" in the staff area, which sends one request asking for the latest version number and remembers the answer for 24 hours, and then, after a second confirmation, "roll in", which downloads that version. The old version is kept.
**The choice:** (a) never call the feed; a person installs each new version by hand; (b) as today, only on an Admin's press of the button; (c) it may also check on a schedule.
**Needed from you if (b) or (c):** permission in writing, how often is acceptable, whether a key or token should be sent, and a contact for when the feed changes shape.
**One thing to pass to whoever maintains the feed:** on 23 November 2026 about one request in four came back with a damaged character (a curly quote replaced by three "unknown character" marks, seen in the class list and in the Cowfolk ancestry). A second request returned clean text each time.
**Answer:**

### AS-11. Approving a new rules version
**Today:** when a new official text differs from a text staff have edited in the app, the app does not overwrite it. It lists the difference and waits for a person to choose "keep ours" or "take theirs", and the old version is kept for rolling back.
**The choice:** who makes that call, and whether a new rules version reaches players at once or only after someone at Angel's Sword signs it off.
**Answer:**

### AS-12. Addresses and missing data
**Today:** a monster's card links to its own page on your site. For races, classes, breakthroughs and equipment the app knows no page of their own, so those link to the rulebook. The data has no official NPCs or props, and monsters placed on a map have no actions.
**Needed from you:** the page addresses for those kinds if they exist, and whether NPC, prop and monster action data will be published.
**Answer:**

## 6. Storage

Everything, pictures included, is kept in the one database file.

### AS-13. Picture and file sizes
**Today (0.5.11):** every picture is stored up to 3840 pixels wide (4K). Largest stored file: table map and world map 24 MB; web page pictures and handouts 16 MB; game banner 12 MB; token and portrait 8 MB; icon 512 KB; sound file 4.9 MB; animated map (GIF or MP4) 20 MB. These sizes were chosen by the builder.
**The choice:** keep them, or set others. Larger pictures cost disk space and download time for players on slow connections.
**Answer:**

### AS-14. A storage limit
**Today:** none. One person could upload without end. This must be settled before the app is online.
**The choice:** a total per person, per game, or both; whether Patreon tiers raise it (AS-8); and what the person sees when full.
**Needed from you:** the numbers. For scale: 100 table maps at the largest size is 2.4 GB.
**Answer:**

### AS-15. Other limits
**Today:** 100 characters per account; 30 saved expeditions per GM; 150 props on a scene; 12 world maps; 20 sign-ins per account, each lasting at most 90 days; 400 people connected to live tables at once across the whole server.
**The choice:** keep or change each, and which ones a Patreon tier may raise.
**Answer:**

### AS-16. How long things are kept
**Today:** nothing is removed on a timer: games, chat logs, uploaded pictures and staff history stay until someone deletes them. A person can export, clear or delete their own account at any time.
**The choice:** how long to keep an unused account, a finished game, table chat, moderation records and pictures no longer used anywhere.
**Answer:**

## 7. Backups

### AS-17. The off-site copy
**Today:** the app makes one safe copy of the database each day and keeps the newest seven, on the same computer. A copy holds every account and sign-in record, so it is as private as the live database. The key that locks saved credentials is kept apart from it on purpose.
**The choice:** where a second copy lives (another machine or storage account), how many days are kept, who can reach it, and who is able to restore.
**Needed from you:** the place and two named people.
**Answer:**

## 8. Privacy and legal

### AS-18. Terms, privacy notice and age
**Today:** the footer has About, Contact and Legal entries with placeholder text. The app stores a display name, the sign-in identity, characters, games, chat, uploads and reports.
**The choice:** the terms of use, the privacy notice, the minimum age, and whether these are Angel's Sword's documents or the fan site's own. This depends on AS-1.
**Needed from you:** the texts, or the name of who writes them.
**Answer:**

### AS-19. The world map without signing in
**Today:** a visitor who is not signed in can open the world map and sees it with the staff's fog painted in. The original instruction said signed-in people only.
**The choice:** (a) public; (b) signed-in only.
**Answer:**

## 9. Staff

### AS-20. Who holds each role
**Today:** three roles exist. Admin: everything, including publishing pages, uploading world maps and the official connection. Moderator: reports, restrictions, appeals. Web Page Editor: edits page drafts and approves homebrew, and asks an Admin to publish.
**Needed from you:** the names for each role, and who may grant or remove a role.
**Answer:**

### AS-21. Reports, appeals and support
**Today:** players can report someone (with the chat log attached), appeal a restriction and send a support request. Each lands in the staff area and nowhere else.
**The choice:** who reads them, how quickly, and the conduct rules they are judged against.
**Answer:**

### AS-22. Approving homebrew
**Today:** players' homebrew stays in its own list and is never mixed with the compendium. A piece enters the compendium only when staff approve it, and the approved copy cannot be changed by its maker afterwards.
**The choice:** whether Angel's Sword wants a say in what is approved, or leaves it to the site's staff; and whether approved fan content may carry any "official" wording.
**Answer:**

## 10. Security

### AS-23. Review and reports
**Today:** the app has its own security tests but no outside review, and nobody is named to receive a security report.
**Needed from you:** whether a review is required before launch and who arranges it, and an address for security reports.
**Answer:**

### AS-24. Outside frames
**Today:** staff-built pages may show frames from YouTube, Vimeo, Twitch and Discord. Nothing loads from them until a visitor presses the tile's button. No other outside site is allowed.
**The choice:** keep these four, drop some, or add others (for example your own site).
**Answer:**

## 11. Contact

### AS-25. Email and announcements
**Today:** the app sends no email. Notices appear inside the app only. A site-wide announcement is written by staff and made live by an Admin.
**The choice:** whether the app should send email at all (it would need a sending account and a "from" address), who may post announcements in Angel's Sword's name, and the public contact shown in the footer.
**Answer:**

## 12. Rules questions for the studio

### AS-26. Numbers that differ
These are places where the app and the rulebook, as read on 23 November 2026, do not agree, or where the book is silent. The app will follow whatever you say.
- Highest skill: the app allows 20; the rulebook says 15, with 5 more at 5,000 Spirit Core.
- Starting skill points: the app gives 18; the rulebook gives 10 plus 5 racial.
- "20 class levels before Ascension": not in the rulebook text; the gate it describes is 9,999 EXP before a Skybound Trial.
- Mirane's 4,000 starting Clim comes from the fan pack's notes, not the book.
- Measured distance on the map is a straight line; is there a rule for diagonals.
- Vision: the book has no vision chapter. The table uses: at Night a character sees nothing without a light, darkvision or nightvision; Low Moonlight gives 30 ft; Full Moon gives 90 ft; cover and smoke block sight. Confirm or correct.
- Whether a failed search or lock check may be tried again; the table allows one try per character until the GM resets it.
**Answer:**

## Where the detail is

| File | What it holds |
|---|---|
| `CORRECTIONS.md` | The builder's own open questions on how the app looks and behaves (the K numbers). Those are for the project owner, not for Angel's Sword. |
| `docs/SECURITY.md` | What is protected today and the checklist before hosting |
| `docs/OPERATIONS.md` | Backups, restore, starting and stopping |
| `docs/OFFICIAL-DATA.md` | What was copied from the official data and how it was compared |
| `docs/API.md` | Every address the app answers on |
