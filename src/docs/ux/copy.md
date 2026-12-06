# Copy deck (v0.1)

Owner: Wayfinder. Consumers: Prism (UI strings), Anvil (error `message` text should match section 6 where a code is listed), Gremlin (assertions may match these strings).
Where a string is used verbatim by tests, Gremlin should assert on `data-testid`, not on text, and only use text for smoke checks.

## 0. Voice rules

1. Plain language. Short sentences. Say what happened, what it affects, what to do next.
2. Sentence case everywhere (buttons, headings, tabs). Proper nouns keep capitals: Lyrian Chronicles, Angel's Sword, Patreon, Google, Discord.
3. No hype, no exclamation marks, no "Oops", no "Awesome", no emoji.
4. Buttons start with a verb and name the thing: "Start session", "Save character". Avoid bare "OK", "Submit", "Yes/No". Exception: "Got it" on a notice that only informs.
5. Errors never blame the user and never show codes or stack traces. Put the code in a collapsed "Details" line only for staff and for the report form.
6. Never paraphrase the rulebook. Where rules matter, link to the official page: "Official rulebook" (https://rpg.angelssword.com/game/latest/rulebook). Rule names and numbers on screen come from the server data, not from this deck.
7. Time is shown in the viewer's local time, with the zone on first mention in a view ("Sat, 6:00 PM PST"). Never relative-only for something that matters ("in 9 days" is fine next to a date).
8. Same word for the same thing everywhere (section 1). Do not use "lobby" in the UI; the owner's word for it in conversation is fine, the UI says "Game room".
9. Strings marked **[confirm]** make a promise about privacy, storage, deletion or staff powers. The owner (via Lead) should confirm them before release.
10. Screen-reader text is part of the copy: icon-only buttons always have an `aria-label` that is the same as the tooltip text in section 12.

## 1. Words and what they mean

| Word | Means | Do not say |
|---|---|---|
| Game | One campaign: its GM, players, scenes, journals and board | campaign (except "campaign page"), room, server |
| Game room | The page for one game between sessions: who is here, your character, ready, enter | lobby, hub |
| Table | The live play screen with the map | VTT, canvas, board (the "message board" is a different thing) |
| Table setup | The GM's preparation page: banner, listing, visibility, seats, settings | admin panel |
| Session | One evening of play. The GM starts, pauses and stops it | match, round (round is combat only) |
| Scene | A map with its tokens and fog | level, map file |
| Character | A player's character sheet | PC, avatar |
| Master sheet | The one copy of a character that carries between games | main save |
| Save | A copy of a character kept for one game | slot |
| Token | A piece on the map | miniature, pawn |
| Whisper | A private chat message | DM, PM |
| Hidden roll | A roll only the GM sees until the GM reveals it | secret roll, ethereal roll (the owner's internal word; do not use in the UI) |
| Staff | Angel's Sword people who run the site: Admin and Moderator | admin (alone, as a group name), mods |

## 2. Role labels (chips, menus, headings)

Role chips always contain the word. Colour is extra (tokens `--role-*`), never the only signal.

| Role | Chip text | Long description (tooltip / help) |
|---|---|---|
| Guest | Guest | You are browsing without an account. You can read the rulebook and compendium and look at open public tables. |
| Player | Player | You play a character at this table. |
| GM | GM | You run this game. Only you can start the session and see hidden rolls. |
| Spectator | Spectator | You watch this game. You cannot move tokens, roll or write on the map. |
| Moderator | Moderator | Staff who handle reports, support requests and restrictions. |
| Admin | Admin | Staff who run the pages, content, connections and the staff roster. |
| Trusted GM | Trusted GM | A GM staff trust. Their compendium submissions are reviewed first. |
| Staff area label | Staff area | Shown in the page header and sidebar of every staff page so it never looks like the player site. |

Accessible name examples: "Rook, GM", "Ilya, Player, ready", "Mara, Admin".

## 3. Sign in, account menu, sign-in required

**Sign-in dialog** (opened by the single person icon; the icon's accessible name is "Sign in")
- Heading: Sign in
- Body: You are browsing as a guest. Sign in to join a game, keep characters or ask to spectate.
- Buttons: Continue with Google · Continue with Discord
- Note: **[confirm]** We keep your sign-in email only to recognise you next time. We never post for you.
- Note: You stay signed in on this browser for 30 days after your last visit.
- Link: Report a problem
- Dev-only (visible only when the server runs with `LVTT_DEV=1`): "Developer sign-in. Testing only." with a name field and "Sign in for testing".

**Account menu** (signed in; the icon's accessible name is "Account menu, signed in as {name}")
- Signed in as {name}
- Account
- Report a problem
- Staff area (staff only, with the chip "Staff")
- Sign out

**Sign in required page** (a guest opens a member-only route; shown at that URL, never Home)
- Heading: Sign in to see this
- Body: {Page name} is for signed-in players. You can keep browsing the rulebook, compendium and open tables as a guest.
- Primary: Sign in (returns here afterwards)
- Secondary: Back to Home

**Staff only page** (signed in, not staff)
- Heading: This area is for staff
- Body: You are signed in as {name}. Staff pages are not available to player accounts.
- Button: Back to Home

**Signed out** (toast): You are signed out.
**Session expired** (banner): Your sign-in expired. Sign in again to keep working. What you typed is still on this page. [Sign in]

## 4. Cookie and storage notice

- Text: LyrianVTT uses one cookie to keep you signed in on this browser. Your display settings, such as theme and text size, are saved on this device. There are no advertising or tracking cookies. **[confirm]**
- Button: Got it
- Link: What is stored (opens Help > Privacy)
- Behaviour (UX): a region at the end of the page (`role="region" aria-label="Cookie notice"`), not a modal, never traps focus, and it reserves its own height so it never covers content or controls (prototype audit F-02).

## 5. Global banners and status

| Situation | Text | Action |
|---|---|---|
| Offline | You are offline. Changes are not saved until you reconnect. | none (auto) |
| Back online | You are back online. | auto-dismiss 4 s |
| Server unreachable | LyrianVTT cannot reach the server. We will keep trying. | Try now |
| Table reconnecting | Reconnecting to the table. Your rolls and messages will be sent when it is back. | none |
| Table reconnected | Reconnected. Anything you missed is in the chat. | auto-dismiss 4 s |
| Version changed | LyrianVTT was updated. Reload to use the new version. | Reload |
| Maintenance | LyrianVTT is being updated and will be back shortly. | none |
| Read only (spectator) | You are watching as a spectator. You can read everything players see and cannot move, roll or write. | none |
| Draft showing (staff) | Draft, not live. Players cannot see this yet. | Publish · Discard |
| Session paused | The GM paused the session. | none |
| Session stopped | The GM stopped the session. Your character and the board are saved. | Back to the game room |
| Simulated data | Sample data. Nothing is saved. | only in prototype builds |

## 6. Errors (map from API error codes)

Message text = headline. "Next" is the action line under it. Field errors attach to the field (`aria-describedby`) and also appear in an error summary at the top of the form.

| API code | Headline | Next |
|---|---|---|
| `unauthenticated` (401) | Sign in to do that. | You can keep browsing as a guest. [Sign in] |
| `forbidden` + `not_staff` | This area is for staff. | Back to Home |
| `forbidden` + `needs_admin` | That needs the Admin level. | You are signed in as a Moderator. Ask an Admin. |
| `forbidden` + `not_gm` | Only the GM of this game can do that. | |
| `forbidden` + `not_member` | You are not at this table. | Open the game room to join or ask to spectate. |
| `forbidden` + `bad_origin` / `bad_csrf` | That request did not come from this page. | Reload the page and try again. |
| `forbidden` + `restricted` | Your account is restricted from public games. | Private and friends-only games still work. **[confirm]** |
| `forbidden` + `blocked` | You cannot do that with this account. | (never say who blocked whom) |
| `not_found` (404) | We could not find that. | It may have been removed, or you may not have access. [Back] (same text for private games: never confirm they exist) |
| `validation_failed` (400) | Check the highlighted fields. | Each field names the problem (section 7). |
| `conflict` + `stale_draft` | Someone changed this while you were editing. | Reload to see their version. Your text is kept below so you can copy it. |
| `conflict` + `game_full` | That table is full. | Ask to spectate or look for another table. |
| `conflict` + `already_member` | You are already at this table. | Open the game room. |
| `conflict` + `locked_in_session` | That cannot change while a session is running. | Stop the session first. |
| `conflict` + `last_admin` | There must be at least one Admin. | Make someone else an Admin first. |
| `conflict` + `name_taken` | That name is taken. | Try another. |
| `conflict` + `already_taken` (loot) | Someone else already took that item. | |
| `conflict` + `session_not_live` | The session is not running yet. | Enter game turns on when the GM starts it. |
| `conflict` + `not_pending` | That request was already handled. | |
| `payload_too_large` (413) | That file is too large. | The limit is {limit}. Pick a smaller file. |
| `unsupported_media_type` (415) | That file type is not supported. | Use a PNG, JPG or WebP image. [confirm exact list with Anvil] |
| `rate_limited` (429) | You are doing that too quickly. | Wait a moment and try again. |
| `not_available` (501) | This is not connected yet. | Patreon linking and the official-site link open when the owner supplies access. |
| network failure | Could not reach the server. | Check your connection. [Try again] |
| `internal` (500) | Something went wrong on our side. | Try again. If it keeps happening, [Report a problem]. |
| unknown route | Page not found. | The link may be old. [Home] [Search] |

Error summary heading in forms: "There is a problem" (screen readers announce it; focus moves to it on submit).

## 7. Form field messages

| Field | Message |
|---|---|
| Required | Enter {field name}. |
| Display name length | Use 2 to 40 characters. |
| Game name | Use 1 to 60 characters. |
| Description (listing) | Use up to 200 characters. {n} left. |
| Chat message | Messages can be up to 500 characters. |
| Number out of range | Enter a number from {min} to {max}. |
| File not an image | That file is not an image. |
| Image too small for slot | This image is smaller than the slot needs ({w} x {h} px). It will look blurry. Use a larger image if you can. |
| Character file | That file is not a character export from the official builder. [Where do I get one?] |
| Invite link | That invite link is not valid. It may have been cancelled. Ask the GM for a new one. |

Helper text sits under the label, not as a placeholder. Placeholders are examples only ("Session 4, or an interlude action") and never carry required instructions.

## 8. Confirmations (dialog copy)

Every dialog: heading is a question or the action; body says the effect and whether it can be undone; the safe choice is first in tab order and named plainly; the destructive button names the thing. Escape closes (same as the safe choice).

| Action | Heading | Body | Buttons |
|---|---|---|---|
| Delete account | Delete account? | This removes your account and everything stored with it. It cannot be undone. Export your data first if you want a copy. **[confirm]** | Keep my account · Delete my account |
| Clear stored data | Clear stored data? | This removes your characters, campaigns and journals from the site. Export them first if you want to keep them. | Keep everything · Clear my stored data |
| Sign out everywhere else | Sign out other devices? | You stay signed in here. Other browsers will need to sign in again. | Cancel · Sign out other devices |
| Stop session | Stop the session? | The board is saved and every player is returned to the game room. | Keep playing · Stop session |
| Leave game (player) | Save your character? | You are leaving this game. Choose what happens to {name} as it stands at this table. | Keep as a separate save · Apply to the master sheet · Discard this campaign's progress · Stay in the game |
| Remove a player's character (GM) | Remove {name}'s character from the active roster? | They keep the character and are asked to save it. They can pick another character. | Cancel · Remove character |
| New arc | Start a new arc? | Saved IP are cleared for every player, following the rulebook's Interlude rule. Granted totals and saved EXP are kept. | Not yet · Start a new arc |
| Change game visibility to public | Make this game public? | Anyone, including guests, can find it and ask to join or spectate. You can lock it again at any time. | Keep it as it is · Make it public |
| Cancel an invite link | Cancel this invite link? | Anyone who has not used it yet will not be able to join with it. | Keep link · Cancel link |
| Block a player | Block {name}? | They cannot message you, send requests or invite you. You can unblock them in Account > Safety. They are not told. **[confirm]** | Cancel · Block {name} |
| Discard draft (staff) | Discard this draft? | The live page stays as it is. Your changes to the draft are lost. | Keep editing · Discard draft |
| Publish (staff) | Publish {page}? | Players will see this right away. The earlier version is kept in History. | Not yet · Publish |
| Retire a record (staff) | Retire {record}? | It stops appearing in the compendium. Sheets that use it keep working. You can restore it. | Cancel · Retire |
| Restrict account (staff) | Restrict {name} from public games? | They will not be able to host or join public games. Private and friends-only games are not affected. This is recorded in the audit log. **[confirm]** | Cancel · Restrict account |
| Remove a banner (staff) | Remove this banner? | The game shows a generic banner until the GM picks another. This is recorded in the audit log. | Cancel · Remove banner |
| Run a roll-out (staff) | Run the roll-out? | The official text replaces edits that match the previous roll-out. Edits that differ are kept and sent to you for a decision. | Not yet · Run roll-out |

Success toasts (live region, polite, 6 s): Saved. · Published. · Draft saved. · Link copied. · Report sent. Staff will see it. · Character imported. · Invite sent. · Session started. · Request sent. The GM will see it.

## 9. Safety tools

Placement: "Pause or change this" is one tap away at the table at all times (top bar, same place in every layout) and in the game room. Nobody has to explain.

**Table safety card** (game room and the table menu)
- Heading: Table safety
- Body: Anyone at the table can press this at any moment. The GM changes or skips the scene, and nobody has to explain.
- Primary: Pause or change this
- Checkbox: Keep my name from the GM
- Link: Session zero (what this table agreed on)

**Pause dialog**
- Heading: What do you need?
- Options (radio): Pause for a moment · Change direction · Skip this scene
- Checkbox: Send without my name
- Button: Send to the GM · Cancel
- Sent: The GM has been told. You do not need to say why.
- GM sees (anonymous): A player asked to {pause | change direction | skip this scene}.
- GM sees (named): {name} asked to {...}.

**Session zero rows** (labels from the prototype; value chips are words, not only colour): Fine · Ask first · Off limits.

**Block and report**
- Menu items on a name: Block {name} · Report {name}
- Report dialog heading: Report a problem. Type select: Bug · Player or GM · Illicit content.
- Player or GM: "Who is this about" + "What happened". Note: You can also block this account, which stops their messages, requests and invitations at once.
- Illicit content: "Where is it" + "What is wrong with it". Note: Staff can remove a banner and restrict the account from public games.
- Bug: "What happened", "What you expected", "Area" (Site · Map · Character sheet · Combat · A rule, monster or ability is wrong). Note: Sent with the report: this page, the site version, your browser and the time. Whispers, hidden rolls and journals are never attached.
- After sending: Report sent. Staff will see it.
- Outside a game, blocking is all that is needed; there is no report form for that case (owner rule, 2026-11-15, superseded in-game by the report dialog above).

## 10. Game room, lobby states and the Enter button

The Enter button is always visible without scrolling and says why when it is off.

| State | Button | Line under it |
|---|---|---|
| Player, no character chosen | Choose a character (opens the picker) | Pick the character you will play at this table. |
| Player, character chosen, session off | I am ready | Enter game turns on when the GM starts the session. Mark yourself ready to be brought in automatically. |
| Player, ready, session off | Not ready after all | You are ready. You will be brought to the table when the GM starts the session. |
| Player, waiting for GM to approve a shared save | (disabled) Waiting for the GM | Waiting for the GM to approve the save. |
| Player, session live | Enter game | The session is running. |
| Player, session paused | Enter game (paused) | The session is paused. You can enter and read the chat. |
| Spectator, session live | Watch the table | |
| Spectator, session off | (disabled) Watch the table | Available when the GM starts the session. |
| GM, session off | Start session | {n} of {m} players are ready. |
| GM, session live | Go to the table | Pause and Stop are at the top left of the table, for you only. |
| GM, session paused | Resume | |
| Anyone, spectate request pending | (disabled) Request sent | The GM will see it. |

Save mode question: "How is this character saved for this campaign?" Options: A new separate save (Progress here stays in this campaign.) · Share an existing save (Carries between campaigns on that save. Needs the GM to agree.) · Sync to the master sheet (Carries everywhere it is synced. Needs the GM to agree.)

## 11. Next step (Hearth hero card, Chronicle ribbon, Chronicle recap)

The server decides the state (`GET /api/me/next`, requested in team/COMMS.md). First matching row wins. One sentence, one button. The same strings are used by the card and the ribbon.

| Who | State | Text | Button |
|---|---|---|---|
| Guest | always | Sign in to join a game, or look at the open tables first. | Sign in |
| Player | session live, character chosen | The session for {game} is running. | Enter the table |
| Player | session live, no character | The session for {game} is running. Choose a character to join. | Choose a character |
| Player | invitation waiting | {name} invited you to {game}. | View invitation |
| Player | session soon (24 h), not ready | {game} meets {when}. | Open game room |
| Player | leave-save request pending | Save {character} before you go. | Save character |
| Player | level-up ready | {character} has {exp} EXP and {ip} IP to spend. | Open level-up |
| Player | no character | Bring a character to start playing. | Import or create a character |
| Player | has character, no game | Find a table to join. | Find a table |
| Player | otherwise | Pick up where you left off in {game}. | Open game room |
| GM | session live | Your session for {game} is running. | Go to the table |
| GM | players ready | {n} of {m} players are ready in {game}. | Start session |
| GM | no scene prepared | {game} has no prepared scene yet. | Set up the table |
| GM | no game | Run a game of your own. | Create a game |
| Staff | queue not empty | {n} reports and {m} submissions need a decision. | Open the queue |
| Staff | queue empty | The queue is empty. | (none) |

Journey steps shown in the new-player checklist (Hearth card, Chronicle ribbon): 1 Sign in · 2 Bring a character · 3 Find a table · 4 Mark yourself ready · 5 Enter the table.

## 12. Empty states

Pattern: one line saying what belongs here, one line saying how to get something here, one button. No illustrations needed.

| Place | Text | Button |
|---|---|---|
| Home, signed in, nothing yet | Nothing here yet. Bring a character and find a table to get started. | Find a table |
| Your games | You are not at any table yet. | Find or create a game |
| Invitations | No invitations right now. | |
| Notices | No new notices. | |
| Games, search no result | No tables match "{query}". Clear the search or change the filter. | Clear search |
| Games, none open | No open public tables right now. You can create your own or look for a group. | Create a game |
| Characters, none | You have no characters yet. Import one from the official builder or create one here. | Import from the official builder · Create a character |
| Character sheet, none open | Choose a character to open its sheet. | Go to Characters |
| Game room, no game open | No game open. Pick a game from Home or Games. | Go to Games |
| Table setup, not a GM | Table setup is for the GM of this game. | Back to the game room |
| Message board, empty | No posts yet. | |
| Journal, empty | Nothing written yet. Your GM can read player journals. | |
| Friends, none | You have no friends on the list yet. Search for a player by name. | Find a player |
| Compendium, no result | Nothing matches "{query}". The compendium holds the entries staff have added so far. | Clear search |
| Handouts, none | The GM has not shared any handouts. | |
| Schedule, none | No sessions are scheduled. | |
| Notifications, none | No new notices. | |
| Staff queue, empty | The queue is empty. | |
| Search no result | No results for "{query}". | Try the Rulebook or Compendium |
| Table, no tokens (player) | No tokens in this scene yet. | |
| Chat, empty | Rolls, whispers and messages appear here. | |

Never ship an empty-state for a page that is not built. Hide the nav item instead (audit F-14).

## 13. Table microcopy

**Tool and panel names** (tooltip = accessible name = label shown when labels are on; short, verb or noun, never longer than three words):
Move · Measure · Draw · Eraser · Fog of war (GM) · Clear selected tokens (GM) · Character sheet · GM controls (GM) · Turn order · Compendium · Tokens · Journal · GM journal (GM) · Scenes · Audio · Chat · Pause or change this · Layout · Menu · Full screen.

**Hints** (one line, bottom of the stage, dismissable): Move: drag a token anywhere. Nothing snaps to the grid. · Measure: click a start point, move, then click again to lock the line. · Draw: drag to draw. You can erase only your own marks. · Eraser: drag over marks to erase. · Fog: choose Reveal or Hide, then paint. (GM: Right-click a token or the map for scene options.)

**Initiative ribbon**
- Region label: Turn order
- Current: "{name}'s turn"; screen reader: "Round {n}. {name}'s turn. Next: {name}."
- Empty: No encounter running.
- GM controls: Previous · Next turn · Roll all
- Hidden entry (GM only): "(hidden)"

**Windows and pop-outs**
- Window buttons: Dock · Float · New window · Close · Minimise. Tooltips: "Dock to the side", "Float over the map", "Open in a new browser window", "Close", "Collapse to the title bar".
- Pop-out title bar: "{Panel} · {Game name} · LyrianVTT"
- Pop-out status line: Connected to {Game name}. Close this window to put the panel back.
- Popup blocked: Your browser blocked the new window. Allow pop-ups for this site and try again, or keep {panel} in this window. [Keep it here]
- Popped in: {Panel} is back in the table.
- Not enough room: There is not enough room to dock {panel} next to the map. Float it, open it in a new window, or close another panel. [Float] [New window]
- Hide windows: Hide windows (hold W to peek at the map) · Show windows
- Reset: Reset window positions · Standard layout · Use the table default · Save as table default (GM)

**Chat**
- Input placeholder (example only; label is "Message"): Message, /w name text, or /r 2d6+3
- Tabs: All · Rolls · Talk · Whispers
- Collapse: Collapse chat · Open chat, {n} unread
- Whisper header: "{from} to {to}" with button Reply
- Roll line: "{name} rolled {formula}: {result}" and for hidden rolls to the GM only: "Hidden roll: {result}. Reveal"
- Rolled by: Dice are rolled by the server. No one can change a result. **[confirm]** (shown once in Help and in the dice tooltip)
- Reveal confirm: Show this roll to the party?

**Session controls (GM, top left, auto-hide)**: Start session · Pause · Resume · Stop session · "Session running" · "Session paused" · "No session running".

**Split party and scenes**: Preview · Go live · Show · Split view · New scene · "Players see the scene they are in. At most two scenes are live."

## 14. Notifications (bell)

Categories shown as a chip: Social · Game · Patreon · Site · Staff. Examples:
- Social: {name} invited you to "{game}".
- Game: Session 5 of {game} starts {when}. · {name} asked to spectate {game}.
- Patreon: Your supporter membership ends in {n} days. · Storage expanded after your membership update.
- Site: Rulebook roll-out applied. {n} staff edits need a decision. (staff only)
- Staff: {n} new reports. · {n} accounts are over the block threshold.
- Empty: No new notices. · Mark all as read · Notification settings

## 15. Command palette (Hearth, Ctrl+K or "/")

- Trigger button label: Search or jump to (shows "Ctrl K" hint on keyboards)
- Placeholder (example): Find a page, game, character or rulebook chapter
- Groups: Go to · Games · Characters · Rulebook chapters · Compendium · Actions
- Actions: Report a problem · Pause or change this (only at the table) · Toggle theme · Sign out
- Empty: No results for "{query}".
- Hint row: Up and down to move, Enter to open, Esc to close.

## 16. Staff area

- Area label (always visible): Staff area
- Level chip: Admin · Moderator. Moderators see only what they can use; admin-only tools are not shown (no locked tabs). Footer line for Moderators: Some tools are only for Admins.
- Groups: Moderate (Reports, Support, Submissions, Alerts, Accounts) · Publish (Web editor, Icons and links, Content, Roll-outs, History, Banner, Connections) · Team (Roster, Audit log). Moderators see Moderate and Team (own entries).
- Queue banner: {n} need a decision. Review next.
- Draft banner: see section 5.
- Audit confirmation: Recorded in the audit log.
- Never show: private game chat, whispers, journals or GM notes. Private game listing shows only name, GM and player count. Say so on the page: Staff can see a private game's listing only: its name, GM and player count.

## 17. Strings that need owner confirmation before release

1. Sign-in email note (section 3) and cookie notice (section 4).
2. "They are not told" (Block).
3. Restrict from public games: what exactly it blocks (section 8).
4. "Dice are rolled by the server. No one can change a result." (needs Anvil to confirm the implementation matches).
5. Delete account wording and any retention period.
6. Allowed image types (Anvil).
