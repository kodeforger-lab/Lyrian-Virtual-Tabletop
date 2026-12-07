# LyrianVTT API contract

Owner: Anvil (backend). Consumers: Prism (frontend), Gremlin (QA). Contract version: **0.1.0** (see Changelog at the end).
Breaking changes bump the major or are announced in team/COMMS.md before they ship. Additive changes (new endpoints, new optional fields) bump the minor.
Tags: `[0.1]` ships in v0.1, `[0.2]` ships in v0.2. Both are specified now so the frontend can build ahead.

## 1. Conventions

- Base URL: same origin as the page, all endpoints under `/api`. JSON only (`Content-Type: application/json; charset=utf-8`), except `GET /api/assets/:id` (image bytes) and the SSE stream (`text/event-stream`).
- Request bodies must be JSON with `Content-Type: application/json`. Default body limit 256 KB. Larger limits: `POST /api/assets` 24 MB raw (0.5.11: every picture has room for a 4K picture, 3840 by 2160; each purpose keeps its own cap, listed with the route; an animated `map` 20 MB; the JSON form's base64 data stays at most 4.8 MB, so a large picture is sent as raw bytes), `POST /api/characters/import` 1 MB. Over the limit: `413 payload_too_large`.
- Unknown body keys are rejected (`validation_failed`). Strings are trimmed by the server where noted; length limits are in the "Limits" table.
- Times are ISO-8601 UTC strings (`2026-11-21T18:30:00.000Z`). Ids are opaque strings with a type prefix (`usr_`, `gam_`, `chr_` ...); never parse them.
- Lists: `?limit=` (default 100, max 200) and `?offset=` unless stated.
- Cache: API responses carry `Cache-Control: no-store`, assets are immutable and cached. Exception: the big read-only lists (`GET /api/official/items|races|breakthroughs|keywords`, `/api/reference/builder`, `/api/rulebook`, `/api/compendium`) carry `Cache-Control: private, no-cache`, an `ETag` made from the body, and `Vary: Accept-Encoding, Cookie`. Send `If-None-Match` to get `304` with no body; `Accept-Encoding: gzip` gets a compressed body (answers under 1 KB are never compressed; the compressed form has its own ETag ending `-gzip`). A changed answer always has a new ETag, so a browser can never show a stale list.
- Header `X-API-Version: 0.2.0` on every API response.
- Mutating requests (POST/PUT/PATCH/DELETE): if an `Origin` header is present it must match the request host, else `403 forbidden` (`code: bad_origin`). A `Sec-Fetch-Site` header other than `same-origin` or `none` is refused the same way (v0.2.12).
- Every request: the `Host` header must be this server, else `421` (`code: bad_host`).
- CSRF token: `Me.csrf` (also returned by `GET /api/me`). Send it on every mutating request as header `X-CSRF-Token`. In 0.1/0.2 the header is optional but, if sent, must match (else `403 bad_csrf`). **It becomes required in 0.3** (announced in COMMS first), so build the client to send it from day one.
- `Me.caps` lists what the caller may do, so the UI can hide controls: any of `staff`, `staff.mod` (moderator actions), `staff.admin` (admin actions), `gm` (runs at least one game). The server enforces regardless of what the UI shows.

### 1.1 Roles and access labels

| Label | Meaning |
|---|---|
| `guest` | Anyone, no cookie needed |
| `user` | Signed in (session cookie `lvtt_sid`, HttpOnly, SameSite=Lax, 30 days sliding) |
| `member` | user who is a member (GM or player) of that game |
| `gm` | user who is the GM of that game |
| `spectator` | user approved to spectate that game (read only) |
| `staff` | any staff account (Admin, Web Page Editor or Moderator) |
| `mod` | Moderator or Admin (users, reports, support, restrictions, moderation tools). A Web Page Editor gets `403 needs_mod` |
| `editor` | Web Page Editor or Admin (content, entry review, trusted GMs, announcement queue) [0.4.0]. A Moderator gets `403 needs_editor` |
| `admin` | Admin (pages, website, connections, roster, world map, making a queued announcement live) |

Admins can do everything a moderator can. Capability is enforced on the server, the UI hiding a button is not the control.
Staff are never given extra visibility into private games' chat, whispers, journals or GM notes (only listing: name, GM, player count).

### 1.2 Errors

All errors: `{"error":{"code":"...","message":"...","details":[...optional]}}`.

| HTTP | code | when |
|---|---|---|
| 400 | `bad_request` | malformed JSON, wrong content type handled as 415 |
| 400 | `validation_failed` | body/query failed the schema. `details:[{field,message}]` |
| 401 | `unauthenticated` | needs a session |
| 403 | `forbidden` | signed in but not allowed (role, ownership, level). Specific codes: `not_staff`, `needs_admin`, `not_gm`, `not_member`, `bad_origin`, `bad_csrf`, `restricted`, `blocked`, `friends_only`, `spectate_off`, `spectator_read_only` (table writes by a spectator) |
| 404 | `not_found` | missing, or hidden from you (private games answer 404, not 403) |
| 405 | `method_not_allowed` | path exists, method does not. Response has an `Allow` header |
| 409 | `conflict` | state conflict. Specific codes: `stale_draft`, `game_full`, `already_member`, `locked_in_session`, `last_admin`, `name_taken`, `already_taken` (loot), `session_not_live`, `not_pending`, `no_draft` (nothing to publish/schedule), `game_closed`, `gm_cannot_leave`, `bad_transition` (session start/pause/resume/stop in the wrong state), `no_character`, `save_pending`, `limit_reached` (limits per account or table), `insufficient` (a resource or IP cost cannot be paid), `poll_closed`, `not_available` (a roll-out needs a source that is not available), `session_not_live` (token moves while paused) | |
| 413 | `payload_too_large` | body over the limit |
| 415 | `unsupported_media_type` | non-JSON body, or an image type that is not allowed |
| 421 | `bad_host` | the `Host` header is not this server (`localhost`, `127.0.0.1`, `[::1]`, or a name listed in `LYRIANVTT_ALLOWED_HOSTS`). Stops DNS rebinding. Applies to every request, pages included |
| 429 | `rate_limited` | per client address, sliding window, with a `Retry-After` header (seconds). In force for support, reports, LFP posts, board posts, safety signals, search (240 per minute), submissions and homebrew writes, account export/clear/delete, connection tests and roll-outs. Join-by-code guessing (15 per 10 minutes per user, 200 per address) stays on even when the general limiter is off for load tests.; sign-ins (40 per 10 minutes per address, v0.2.12) |
| 501 | `not_available` | Patreon and the official API link do not exist yet |
| 503 | `busy` | the server already has its maximum number of live table connections (400); `Retry-After: 10` |
| 500 | `internal` | bug. Message is generic, details only in the server log |

### 1.3 Limits (server-enforced)

display name 2-40 chars; game name 1-60; description 200; chat text 500; board post 2000; journal 20000; report/support text 2000; LFG post 140; tile title 80, tile cfg text 4000; page doc max 100 blocks, 100 tiles, 40 sections, 200 KB; character name 60; ability list 60; asset: slot/section 3 MB, banner 2 MB, token/portrait 1 MB, icon 512 KB, block/handout 3 MB; fog grid fixed 32x20.

Dice (server-side, `POST /table/roll`, `/r` in chat, ability dice): a formula is 1-10 terms joined by `+` or `-`, at most 60 characters, each term `NdS` (N 1..50, S 2..1000) or a flat number 0..9999, at most 100 dice in total, no leading zeros, no leading, trailing or doubled operators. Anything else is rejected with `400 validation_failed` and `details[0].field = "formula"`; the server never clamps or rewrites what was typed. Other table limits: 30 scenes, 200 tokens per table, 500 marks per scene, 50 zones, 20 saves, 30 groups, 8 event streams per user, 100 homebrew entries and 20 pending submissions per account, 100 templates, 2000 content records.

## 2. Shared shapes

```
User (public):   { id, displayName }
Me:              { id, displayName, email|null, staff: null|"moderator"|"admin", caps:[string], csrf, restricted: bool, trustedGm: bool,
                   providers: [{provider:"name"|"google"|"discord"|"dev", simulated: bool}], nameSignIn: bool, adminSetup: bool, createdAt,   // "name": signs in with a name and password; adminSetup: the site has no Admin yet (0.5.20)
                   prefs: { notify:{invites,awards,sessions,mentions,patreon,site: bool}, theme:"dark"|"light"|"system", textSize:"normal"|"large"|"xl",
                            flow:"hearth"|"chronicle"|"workbench", tableLayout:"classic"|"command"|"theater", motion:"auto"|"reduce", railLabels: bool, shortcuts: bool,
                            popout:{sheet,gm,chat,order: bool} },
                   onboarding: { disp: bool, safe: bool } }
Game (listing):  { id, name, gm: User, vis:"public"|"friends"|"private", description, players, readyCount, max, open, banner: Banner, last: bool,
                   spectate:"off"|"request"|"open", session:"off"|"on"|"paused",
                   me: null | {role:"gm"|"player"|"spectator", ready: bool},
                   canJoin: bool, joinBlockedReason: null|"signin"|"full"|"closed"|"friends_only"|"restricted"|"private"|"blocked",   ("signin" = guest; null when you are already a member)

                   spectateStatus: null|"pending"|"approved"|"declined", createdAt }
Game (detail) = Game + { settings:{weight,approve,homebrew,draw,trade: bool, monsterHp:'hidden'|'bar'|'numbers', rollsHidden: bool}, plan (GM only), inviteCode (GM only) }   (0.4.0: draw, trade, monsterHp, rollsHidden are the GM's Table rules; defaults draw/trade true, monsterHp 'hidden', rollsHidden true)   (readyCount = ready players, last = the game you opened most recently)
Banner:          { kind:"preset", preset:"marsh"|"cavern"|"coast"|"ice"|"ruins"|"forest"|"desert"|"night" }
               | { kind:"asset", assetId, url, x, y, z, nw, nh, alt }  |  { kind:"removed" }   (removed by staff)
Character:       { id, ownerId, name, line, main:{Power,Focus,Agility,Toughness}, sub:{Fitness,Cunning,Reason,Awareness,Presence},
                   derived:{HP,Mana,RP,AP,Evasion,Guard,Save,Initiative,Potency,Speed}, classes:[[name,level]], bt:[string],
                   skills:{name:points}, inv:[{name,qty,burden,note?}], exp, expG, ip, ipG,
                   awards:[{exp,ip,note,by,at}], resources:{hp,mana,rp,ap,shield: {cur,max}}, abilities:[Ability], traits:[string], maxBurden,
                   src, vault|null, saves:[{name,where,gameId?}] (gameId is set for a table the character sits at, and opens its level-up at #/levelup/<gameId>), createdAt, updatedAt }
Ability:         { id, name, group:"Basic"|"Race"|"Class"|string, dice:"1d20+3"|"", dmg?:"2d4+5", mod:string, costs:[[ "ap"|"mana"|"rp"|"hp"|"shield", n ]], choice?: bool, pin?: bool }
Page doc:        { blocks:[Block], tiles:[Tile], layout:{desktop:Layout,tablet:Layout,phone:Layout}, sections:[Section] }
Block:           {id,t:"image"|"text"|"tiles", layer?:bool, ...}  image:{assetId?,src?,alt,ratio:"W/H" (whole numbers 1 to 9999),w?:20..100 (frame width, percent of the column; since 0.3.10),x?,y?:0..100 (focal point),z?:100..400 (zoom)} text:{head,body} tiles:{head,cards:[{title,text,assetId?}]}
Tile look (0.5.13, each optional on a tile; lists in `public/js/rules/tilelook.js`): tx:{title?,body?,line?,items?} each {size?:"xs"|"s"|"m"|"l"|"xl"|"xxl"|"huge", font?:"display"|"body"|"serif"|"script"|"mono", color?: "bright"|"gold"|"teal"|"red"|"muted" or "#rrggbb" (lower case), cols?:1..4, align?:"left"|"center"|"right"|"justify"}; border?: "none" (borderless, 0.5.14) or one of 24 drawn borders (`BORDERS` in that file); bg?:{asset:"ast_...", dim?:0..90}. Anything else is refused (400). Section (0.5.14): sep?: a separator drawn above the section ("line"|"double"|"diamond"|"stars"|"runes"|"sword"|"wings"|"thorns"); on the page's own entry (page:true) scroll?: the mark of the page's scroll pips (0.5.15: "diamond"|"sword"|"wing"|"star"|"halo"|"rune"|"feather"|"shield"|"flame"). Section spacing (0.5.15): pad also takes "xl"|"xxl"; gap?:"sm"|"md"|"lg" (space above); tall?:bool (fills the height of the screen).
Tile:            { id, type, title, style:"card"|"hi"|"plain", aud:"all"|"guest"|"in"|"gm"|"staff", span?:3..12, cfg:{body?,items?} }
Layout:          { order:[tileId], span:{tileId:1..12}, rows:{tileId:1..4}, hide:[tileId], start:{tileId:1..12} }
                 tileId is ANY string of 1-60 chars from [A-Za-z0-9_:-]. It is NOT checked against doc.tiles, so built-in tiles that are not stored
                 records (e.g. "home:hero", "games:search") and staff tiles ("x-<tile.id>") can be ordered, sized and hidden. Other characters: 400.
SlotImage:       { assetId, url:"/api/assets/<id>", x, y, z, nw, nh, alt }   (same fields as Banner kind "asset"; url is added by the server)
Section:         { id, name, page?:bool, assetId?, pos:"center"|"top"|"bottom", dark:0..80, color:"none"|"panel"|"gold"|"ink"|"teal"|"ember", pad:"none"|"sm"|"md"|"lg", fixed:bool, width:"full"|"box" }
Footer:          { org, tag, about, cols:[{h,items}] (exactly 3), contactH, contact, legal, copy, note }   (items/contact/legal are "Label | link" lines; link may be #page, https://..., or @linkId)
Notification:    { id, kind:"social"|"patreon"|"site"|"game"|"staff", text, gameId|null, ref:{type,id}|null, href:"#/route"|null, read: bool, at }   (href is a hash route the client can link to; ref.type is one of friend_request, invitation, game, character, submission, levelup, safety, report)
Message:         { id, seq, kind:"talk"|"roll"|"whisper"|"ping"|"loot"|"system", hidden: bool, text, epoch, scene: sceneId|null, at, from:{id|null,name,gm: bool}, to:{id,displayName}|null,
                   roll?:{formula,label,total,terms:[{kind:"dice",sign,count,sides,rolls:[n]}|{kind:"flat",sign,value}]}, loot?:{items:[{name,burden,takenBy:{userId,characterId,name}|null}],sample},
                   characterId?, skill?, abilityId? }   `text` is the finished line ("Mara (Athletics) rolled 1d20+3: 1d20[14] +3 = 17"); `scene` is set only while the table is split.
Token:           { id, sceneId, name, x, y, r, color, npc: bool, hidden: bool (always false for players), characterId|null, ownerId|null, assetUrl|null, group|null, init|null, ib, status:[string], hp?, max?, hpPct? }   (hp and max are present for player tokens, and for NPC tokens only for the GM, unless the Table rule monsterHp is 'numbers'. With monsterHp 'bar' players get hpPct instead: 0-100 rounded to the nearest 10, never the numbers. 0.4.0)
Scene:           { id, name, theme, overlay, cell, ft, spawn:{x,y}|null, bgUrl|null, bgType:"image"|"gif"|"video"|null (0.3.11), fog:"0101..." (640 chars, 32 x 20, 1 = fogged), marks:[Mark], tokens:[Token], initiative:{on,round,turn},  GM only: zones:[Zone], saves:[{id,name,at}], groups:[{id,name,...}] }
Mark:            { id, kind:string (a-z, 2-12), pts?:[[x,y]], a?:[x,y], b?:[x,y], w?, cap?, color?, by: display name, byId }
Zone:            { id, x, y, w, h, to: sceneId, label }   (GM only, never sent to players)
```

## 3. Health, session, account

| Method + path | Access | Request | Response |
|---|---|---|---|
| `GET /api/health` [0.1] | guest | | `{ok:true, apiVersion, appVersion, build, time, db:"ok", devAuth: bool, simulation: bool}`. Both are `false` on a normal start and `true` only in the test start (0.5.20). |
| `GET /api/me` [0.1] | guest | | `{authenticated:false, user:null}` or `{authenticated:true, user: Me}` |
| `GET /api/site` [0.1] | guest | | one call for the app shell: `{apiVersion, appVersion, build (ISO time of the newest file in the running build), me: Me|null, banner, footer: Footer, slots:[SlotLive], links:[Link], icons:[Icon], unread:n, devAuth}` |
| `GET /api/auth/providers` [0.1] | guest | | `{providers:[{id:"password",available:true},{id:"google",available,reason?},{id:"discord",available,reason?},{id:"patreon",available:false,reason}]}`. Google and Discord are available only when their keys are set (docs/SIGN-IN.md). The test start adds `{id:"dev",available:true,simulated:true}` [0.5.20]. |
| `POST /api/auth/dev-signin` [0.1] | guest | `{displayName}` | `{user: Me}` + `Set-Cookie`. TEST START ONLY (`tests/support/server.mjs`). On a normal start it is `404 not_found`, and no setting turns it on [0.5.20]. |
| `POST /api/auth/signup` [0.5.20] | guest | `{displayName (2 to 40), password (10 to 128)}` | `{user: Me}` + `Set-Cookie`. Creates an account. `409 name_taken` (look-alike spellings count). `400` with the reason when the password is too short, too uniform or contains the name. Only a salted scrypt hash is stored. Limited per address with the other sign-ins. |
| `POST /api/auth/signin` [0.5.20] | guest | `{displayName, password}` | `{user: Me}` + `Set-Cookie`. `401 bad_credentials` "That name and password do not match." for an unknown name and for a wrong password alike, after the same work. Ten wrong tries for one name: `429` for 15 minutes, for the right password too. |
| `POST /api/account/password` [0.5.20] | user | `{current?, next}` | `{ok:true, ended}`. Changes the password; `current` is required when the account has one (`403 bad_credentials` if wrong). An account that signs in with Google or Discord may set a first password without it. Every other sign-in of the account is ended (`ended` is how many). |
| `POST /api/auth/claim-admin` [0.5.20] | user | `{code}` | `{user: Me}` with `staff:"admin"`. Works only while the site has no Admin: the code is the one-time setup code printed in the server window at start. `409 admin_exists` once there is an Admin. `403 bad_code` for a wrong code; five tries per ten minutes per address, and twenty wrong codes void the code until the next start. The code is never sent to a browser. |
| `GET /api/auth/oauth/:provider/start` [0.5.20] | guest | provider `google\|discord` | `302` to the provider, with a short-lived `lvtt_oauth` cookie holding the state and the PKCE verifier. `404 not_available` while that provider has no keys. `404 not_found` for any other provider. |
| `GET /api/auth/oauth/:provider/callback` [0.5.20] | guest | `?code&state` from the provider | `302` to `/` + `Set-Cookie` when the state matches the cookie and the provider confirms the code. The server reads only the account id and name. Any other reply: `302` to `/#/signin?problem=provider`, no session, and the provider is not called. |
| `POST /api/auth/signout` [0.1] | user | | `{ok:true}` + clears cookie |
| `POST /api/auth/signout-others` [0.1] | user | | `{ok:true, ended:n}` |
| `GET /api/account` [0.1] | user | | `{user: Me, sessions:n, storage:{characters,campaigns,files,journals: {count,mb}}, patreon:{linked:false, available:false}}` |
| `PATCH /api/account` [0.1] | user | `{displayName?, email?}` | `{user: Me}` (`name_taken` 409) |
| `PUT /api/me/prefs` [0.2] | user | partial: `notify`, `theme`, `textSize`, `flow`, `tableLayout`, `motion`, `railLabels`, `shortcuts`, `popout`, `table` (see Me). 0.4.0 `table` = the game table's Look and Accessibility, partial: `{frame:'A'..'E', panel:'#rrggbb', trim:'#rrggbb', alpha:55-100, cb:'off'\|'rg'\|'by', shapes:bool, stillBg:bool}` | `{prefs}` |
| `GET /api/me/next` [0.2] | guest | | what to do next, data only (the client owns the wording): `{state, params, primary:{action,href}, secondary:[{action,href}] (0-2), journey:{steps:[{key,done}],current}\|null, waiting:n}`. States in priority order: `live_choose_character`, `live_enter` (a table you sit at has a session on or paused), `gm_live`, `gm_players_ready` (`params.n` of `params.m` ready), `invitation`, `session_soon` (an event within 24 h and you are not ready), `save_pending`, `staff_queue` (`params.counts`; moderators get no admin-only counts), `gm_no_scene` (the GM has no scene yet: open the table to prepare one), `level_up` (class EXP >= 100), `gm_no_game` (you posted "Looking for players" and have no table), `no_character`, `no_game`, `continue_game`; `staff_empty` replaces `no_character`/`no_game` for staff; `guest` for guests. `params` holds ids, names and numbers only (`game:{id,name}`, `character:{id,name}`, `from:User`, `when`, `exp`, `session`, `invitation`). `journey` (keys `signin,character,table,ready,enter`) is `null` once you have opened a table as player or GM. `waiting` counts the other things that also need you (invitations, level-ups, pending saves). Cheap enough to call on every page change. |
| `GET /api/me/onboarding` [0.2] | user | | `{items:[{key:"disp"\|"safe",label,done,href}], done:n, total:n}` |
| `POST /api/me/onboarding/:key` [0.2] | user | key `disp\|safe` | `{items...}` |
| `GET /api/account/export` [0.2] | user | | the account's own data: `{format:"lyrianvtt-export",version:1,exportedAt,account:{displayName,createdAt,prefs},characters,journals (own and GM journals),posts,safetyNotes,homebrew}`; never email, sessions or other people's data. `Cache-Control: no-store`; 5 per hour. |
| `POST /api/account/clear-data` [0.2] | user | `{confirm:true}` | deletes characters, homebrew (accepted community entries stay) and own journals; keeps the account and everything shared. `{ok,removed:{characters,homebrew,journals}}`. `409 locked_in_session` if your character is in a running session. |
| `DELETE /api/account` [0.2] | user | `{confirm:true}` (a JSON body on DELETE) | deletes the account: personal data is removed, sessions end, the cookie is cleared. Games you run with nobody else are deleted; games with players are closed (not open, private, session off) and the players are told. Chat lines stay as "Deleted user"; whispers and pings are deleted. `409 last_admin`, `409 locked_in_session`. The display name becomes free; a later account with the same name is a different account. |
| `GET /api/patreon/status` [0.1] | guest | | `{available:false, reason:"Patreon linking is not available yet."}` |
| `POST /api/patreon/link` [0.1] | user | | always `501 not_available` |
| `GET /api/notifications` [0.1] | user | `?unread=1` | `{notifications:[Notification], unread:n}` |
| `POST /api/notifications/:id/read` [0.1] | user | | `{ok:true}` |
| `POST /api/notifications/read-all` [0.1] | user | | `{ok:true}` |

Account deletion note: a GM's games are set closed + private and the user is replaced by "Deleted user"; nothing is silently lost for other players.

## 4. Pages, tiles, layout, sections, footer, banner, slots (web editor)

Page keys: `home games room setup characters sheet create rulebook compendium friends account staff homebrew help search faq worldmap`, and from v0.3.11 `p-<slug>` for each active page staff created (see `/api/custom-pages`).
A page document (`Page doc`) bundles blocks, tiles, per-device layout and sections; it is saved as a draft and published as one unit, with the footer optionally published with it. Players only ever see published (live) documents.

| Method + path | Access | Request | Response |
|---|---|---|---|
| `GET /api/pages` [0.1] | guest | | `{pages:[{key,title,version, hasDraft?, draftBy?, draftAt?}]}` (the last three for staff only; `draftBy` is the display name of whoever saved the draft) |
| `GET /api/pages/:key` [0.1] | guest | `?preview=1` (staff only: returns the draft if there is one) | `{key,title,version,isDraft,doc:Page doc,footer:Footer,slots:[SlotLive],banner:Banner|null}`. Tiles are filtered by `aud` for the caller (guest/in/gm/staff). |
| `GET /api/pages/:key/draft` [0.1] | staff | | `{draft:null}` or `{draft:{rev,doc,footerDraft:Footer\|null,navDraft:{items}\|null,updatedAt,updatedBy}}`. v0.3.11: when only the footer or menu has a draft, `doc` is the LIVE page and `onlyExtras:true` (it was `doc:null`, which broke the editor: WE-02). |
| `PUT /api/pages/:key/draft` [0.1] | editor | `{doc:{blocks?,tiles?,layout?,sections?,removed?}, baseRev?}` (parts omitted are copied from the current draft, or from live). `removed` (0.5.2) lists the ids of built-in parts taken off this page; they are not drawn until the id is taken out of the list again. On the `signin` page `signin:form` can be neither in `removed` nor in a `hide` list (`400`). `layout` is `{desktop, tablet, phone}`, each `{order[], span{}, rows{}, start{}, off{}, hide[]}`; `off` (0.5.1) is a tile's free-placement offset in columns, -11 to 11, a fraction allowed. | `{draft:{rev,...}}`. `409 stale_draft` if `baseRev` != current rev. |
| (tile settings) [0.3.11] | | A tile's `cfg` may hold `body, items` and now also `asset` (an asset id), `url` (Video: YouTube/Vimeo only; Approved embed: a Twitch channel or a Discord widget only; other tiles: https), `date` (ISO; only countdown, poll, announce, status), `pick` (callout: info/tip/warn; divider: diamond/line/knot; status: maint/outage/info; otherwise free text up to 80), `flag` (bool), `line` (up to 200). Gallery lines start with an asset id and card slider lines carry one in the fourth column; every id must exist. Polls need 2 to 8 options. 400 names the tile and field. Tile types: see `docs/TILES.md`. | |
| `DELETE /api/pages/:key/draft` [0.1] | editor | `?footer=1` and/or `?nav=1` also discard the site-wide footer / menu drafts | `{ok:true}`. v0.3.11: the footer draft is no longer discarded with a page draft unless asked (WE-12). |
| `POST /api/pages/:key/publish` [0.1] | admin | `{alsoFooter?:bool, alsoNav?:bool}` | `{key,version,publishedAt,footer,nav}`. v0.3.11: the footer and menu drafts go live ONLY when their flag is `true` (a missing flag used to publish the footer: WE-01). Scheduled publishes still take both. 409 `no_draft` when there is nothing to publish. |
| `GET /api/publish-requests` [0.4.4] | editor | | `{requests:[{key,title,by:{id,name},note,alsoFooter,alsoNav,at}]}` pages a Web Page Editor has asked the Admins to publish, oldest first |
| `POST /api/pages/:key/publish-request` [0.4.4] | editor | `{note?<=300, alsoFooter?, alsoNav?}` | `{request}`. A Web Page Editor edits drafts (since 0.4.4) but cannot publish; this asks the Admins, who are each sent a notice. One open request per page; asking again replaces it. 409 `no_draft` when there is nothing to publish. Publishing or discarding the draft closes the request. |
| `DELETE /api/pages/:key/publish-request` [0.4.4] | editor | | `{ok:true}`. The editor who asked withdraws it, or an Admin sends it back (the editor is told). The draft is kept. 403 for another editor, 404 when nothing is waiting. |
| `GET /api/pages/:key/history` [0.1] | staff | | `{versions:[{version,at,by:{id,name,level}|null}]}` newest first |
| `GET /api/pages/:key/history/:version/changes` [0.4] | editor | | `{version, previous, changes:[{change: added\|removed\|edited, what, name, fields?, before?, after?}]}` (what that published version changed, compared with the one before) |
| `POST /api/pages/:key/history/:version/restore` [0.1] | admin | | `{draft}` (loads that version into the draft; review, then publish) |
| `POST /api/pages/:key/schedule` [0.1] | admin | `{at: ISO future}` | `{schedule:{id,key,at}}`. Needs a draft. The server tick publishes whatever the draft holds at that time. |
| `GET /api/publish-schedule` [0.1] | staff | | `{items:[{id,key,at,by}]}` |
| `DELETE /api/publish-schedule/:id` [0.1] | admin | | `{ok:true}` |
| `GET /api/templates` [0.2] | staff | | `{templates:[{id,name,from,createdAt}]}` (`from` = the page it was saved from) |
| `POST /api/templates` [0.2] | editor | `{name, fromPage}` (saves the page's draft, else live) | `{template}` |
| `POST /api/pages/:key/apply-template` [0.2] | editor | `{templateId}` | `{draft}`: writes a DRAFT (never live) through the same checks as the editor. Every tile id gets a new suffix and layout keys follow (`<oldpage>:name` becomes `<thispage>:name`), so it can be applied twice without clashes. |
| `DELETE /api/templates/:id` [0.2] | admin | | `{ok:true}` |
| `GET /api/footer` [0.1] | guest | | `{footer:Footer}` |
| `GET /api/footer/draft` [0.1] | staff | | `{draft:Footer|null}` |
| `PUT /api/footer/draft` [0.1] | editor | `{footer:Footer}` | `{draft}` |
| `DELETE /api/footer/draft` [0.1] | editor | | `{ok:true}` |
| `POST /api/footer/publish` [0.1] | admin | | `{version}` |
| `GET /api/banner` [0.1] | guest | | `{banner:null}` or `{banner:{version,text,link,tone:"info"\|"event"\|"maint"}}` (only when active now) |
| `GET /api/banner/admin` [0.1] | staff | | `{banner:{on,version,text,link,tone,start,end,state:"off"\|"scheduled"\|"showing"\|"expired"}\|null}` |
| `PUT /api/banner` [0.1] | admin | `{text,link?,tone,start?,end?}` | `{banner}` (publishes; bumps `version` so dismissals reset) |
| `DELETE /api/banner` [0.1] | admin | | `{ok:true}` (take down) |
| `GET /api/slots` [0.1] | guest | | `{slots:[{id,name,w,h,live:SlotImage|null, hist:n, draft?:SlotImage (staff)}]}` |
| `PUT /api/slots/:id/draft` [0.1] | editor | `{assetId,x,y,z,nw,nh,alt}` (x,y 0-100 focal %, z zoom % >=100) | `{slot}` |
| `POST /api/slots/:id/publish` [0.1] | admin | | `{slot}` |
| `DELETE /api/slots/:id/draft` [0.1] | editor | | `{slot}` |
| `DELETE /api/slots/:id` [0.1] | admin | | `{slot}` (removes the live image) |
| `GET /api/icons` / `POST /api/icons` / `DELETE /api/icons/:id` [0.1] | guest / admin / admin | POST: `{name, kind:"built", spec:{shape,color,sym}}` or `{name, kind:"upload", assetId}` | Icon `{id,name,kind,spec?,assetId?,url?}`. SVG text is never stored. |
| `GET /api/links` [0.1] | guest | | `{links:[Link]}` |
| `POST /api/links` / `PUT /api/links/:id` / `DELETE /api/links/:id` [0.1] | admin | `{label,type:"page"\|"web",url,icon?,style?:""\|"gold",newTab?}` (web url must be http/https) | Link `{id,label,type,url,icon,style,newTab}` |
| `POST /api/assets` [0.1] | user | `{purpose, contentType:"image/png\|jpeg\|webp\|gif", data:<base64>}` purposes: `slot section block icon` (admin; also a Web Page Editor since 0.4.4, as is `audio`; `worldmap` stays admin only), `banner` (any user, caps apply), `token portrait handout` (user), `map` (user; also `video/mp4` since 0.3.11, H.264, AV1 or VP9 only, else 415; a GIF or MP4 map may be 20 MB). Largest stored file per purpose since 0.5.11 (`public/js/rules/uploads.js`, shared with the browser): `map` and `worldmap` 24 MB, `slot section block handout` 16 MB, `banner` 12 MB, `token portrait` 8 MB, `icon` 512 KB, `audio` 4.9 MB | `{asset:{id,url,bytes,w,h,contentType}}`. Magic bytes are checked; SVG refused (415). |
| `POST /api/assets?purpose=slot` [0.1] | user | raw bytes: body is the image, `Content-Type: image/png\|jpeg\|webp\|gif` (or `video/mp4`, `video/x-m4v` for a `map`), optional `X-Filename`. Same purposes, caps and response as the JSON form (no base64 overhead). | `{asset}` Since 0.4.2 also `purpose=audio` (admin only): raw bytes with `Content-Type: audio/mpeg\|ogg\|wav`, or the JSON form with that contentType, 4.9 MB max, sniffed as MP3 (ID3 or frame sync), Ogg or WAV; the answer has `w:0,h:0`; only for the Audio player tile. |
| `GET /api/assets/:id` [0.1] | guest | | image or video bytes. One byte range per request is answered with 206 and `Content-Range` (`Accept-Ranges: bytes`; 416 past the end), since 0.3.11. Unguessable id (capability URL). `Content-Type` fixed, `nosniff`, `Cache-Control: public, max-age=31536000, immutable`. |
| `GET /api/nav` [0.3.11] | guest | | `{items:[{route,label,group,hidden:false, aud?, live?}]}` the live site menu as this visitor gets it: hidden entries, unpublished pages and signed-in-only pages (for guests) left out. Built-in routes are those of `NAV_DEFAULT`; pages staff made are `p/<slug>`. Also sent as `nav` in `GET /api/site`; the editor preview gets the draft as `nav` in `GET /api/pages/:key?preview=1`. |
| `GET /api/nav/draft` [0.3.11] | staff | | `{draft:{items}\|null, items:[...] (draft or live, hidden kept), available:[{route,title,builtIn,live?}]}` |
| `PUT /api/nav/draft` [0.3.11] | editor | `{items:[{route,label (1-40),group:""\|Play\|Library\|Community\|Account,hidden?}]}` 1-60 | `{draft, items}`. 400 for an unknown route, a route twice, or Home hidden. The Staff area is never in the list (it always shows last, to staff). |
| `DELETE /api/nav/draft` [0.3.11] | editor | | `{ok:true}` |
| `POST /api/nav/publish` [0.3.11] | admin | | `{ok:true}`; 409 `no_draft`. A page publish can also take it live with `alsoNav:true`. |
| `GET /api/custom-pages` [0.3.11] | staff | | `{pages:[{slug,key:"p-<slug>",route:"p/<slug>",title,aud:"all"\|"in",status:"active"\|"removed",live,version,hasDraft,redirect,createdAt,removedAt,hasHistory}], starters:["guide","article","landing"]}` |
| `POST /api/custom-pages` [0.3.11] | editor | `{title (1-60), slug (a-z 0-9 -, 1-40), aud:"all"\|"in", start:"blank"\|"starter"\|"copy", starter?, copyFrom? (a page key), menu?:{after:route}, homeLink?:bool, footerCol?:0-2}` | `{page, touched:["menu","home","footer"]}`. The page starts as a draft (live version 0: guests get 404 until it is published). `menu` adds it to the menu draft after `after`, in that entry's group; `homeLink` adds a Call to action tile to Home's draft; `footerCol` adds a line to that footer column's draft. 400 for a bad or built-in slug, 409 `slug_taken` (also when a removed page that kept its history holds the address), 409 `limit_reached` at 60 pages. |
| `PATCH /api/custom-pages/:slug` [0.3.11] | admin | `{title?, aud?}` | `{page}` |
| `DELETE /api/custom-pages/:slug` [0.3.11] | admin | `{redirect: route of another page, keepHistory: bool}` | `{page}`. Off the menu (live and draft) at once; `/api/site` lists it as `{slug, removed:true, redirect}` so the app sends old links on. Without `keepHistory` the page and its versions are deleted and the address is free again. |
| `POST /api/custom-pages/:slug/restore` [0.3.11] | admin | | `{page}`; 409 `no_history` when it was removed without its history. Not put back in the menu. |
| `GET /api/site-polls/:key` [0.3.11] | guest | `?preview=1` (staff: the draft's polls) | `{polls:{<tileId>:{id,options,closed,closesAt,mine, counts?, total?}}}` counts only after voting, once closed, or for staff |
| `POST /api/site-polls/:key/:tileId/vote` [0.3.11] | user | `{option:0-7}` | `{poll}`. One vote per account, changeable until the poll's date (409 `poll_closed` after). Only polls on the live page. |
| `GET /api/rulebook/section/:anchor` [0.3.11] | guest | | `{version, section:{title,anchor,level,blocks:[{t:"h"\|"p"\|"li",text}], more}}` one section of the official rulebook in its official words (tags dropped, never summarised), up to 80 blocks. 404 for an unknown anchor. |
| `GET /api/official/classes` [0.3.11] | guest | | `{version, classes:[{name,tier,roles}]}` by tier, then name |
| `POST /api/dice/try` [0.3.11] | guest | `{move:"light"\|"heavy"\|"precise"}` | `{move,name,accuracy:{formula,total,text},damage:{...},note}` rolled on the server with a starting character (every main stat 2). 30 a minute. |

## 5. Games (lobby)

Visibility: `public` anyone can find and join (if open and seats free). `friends` appears in search for everyone signed in or not, only the GM's friends can join. `private` never listed (only members and, as a bare listing, staff); join by invite code. A GM whose account is restricted by staff has their public games shown as friends-only.

| Method + path | Access | Request | Response |
|---|---|---|---|
| `GET /api/games` [0.1] | guest | `?q=&vis=public\|friends&mine=1&open=1` | `{games:[Game]}` (guest sees listings with `canJoin:false`; `mine=1` needs a user) |
| `POST /api/games` [0.1] | user | `{name}` | `{game: Game detail}` (private, GM seat for you, 5 seats) |
| `GET /api/games/:id` [0.1] | guest (public/friends) / member | | `{game: Game detail}` (private and not a member: 404) |
| `PATCH /api/games/:id` [0.1] | gm | any of `{name,description,max(1-12, >= players),open,vis,spectate,banner:Banner(preset or asset),settings:{weight,approve,homebrew,draw,trade,monsterHp,rollsHidden},plan}` | `{game}` |
| `GET /api/games/:id/invite` [0.1] | gm | | `{code, link:"lyrianvtt/invite/CODE"}` |
| `POST /api/games/:id/invite/rotate` [0.1] | gm | | `{code}` (old code stops working) |
| `POST /api/games/join-by-code` [0.1] | user | `{code}` (a pasted `lyrianvtt/invite/CODE` link is accepted) | `{game}` (404 `not_found` for an invalid or rotated code) |
| `POST /api/games/:id/join` [0.1] | user | | `{game}`; `409 game_full`, `403 friends_only`/`restricted`/`blocked`, `409 already_member` |
| `POST /api/games/:id/leave` [0.1] | member (not the GM) | `{characterSave?:"keep"\|"sync_master"\|"discard"}` | `{ok:true}` (asks to save the character; GM cannot leave, delete or hand off instead) |
| `POST /api/games/:id/spectate` [0.1] | user | | `{status:"approved"\|"pending"}` (open: approved at once; request: pending; off: 403) |
| `GET /api/games/:id/spectate-requests` [0.1] | gm | | `{requests:[{id,user:User,status,at}]}` |
| `POST /api/games/:id/spectate-requests/:rid` [0.1] | gm | `{decision:"accept"\|"decline"}` | `{request}` |
| `GET /api/games/:id/members` [0.1] | member / spectator | | `{members:[{user:User,role,ready,character:{id,name,line}\|null,saveMode,savePending:bool}]}` (spectators are not listed to players) |
| `PUT /api/games/:id/me/character` [0.1] | member (player) | `{characterId\|null, saveMode:"new"\|"shared"\|"master"}` | `{member}` (shared/master set `savePending:true` until the GM approves; ready is cleared). While a session is on or paused the character is locked (`409 locked_in_session`), with one exception: a player who has no character yet may pick one with `saveMode:"new"`. |
| `POST /api/games/:id/members/:userId/save-decision` [0.1] | gm | `{decision:"approve"\|"deny"}` | `{member}` (deny makes the save `new`) |
| `PUT /api/games/:id/me/ready` [0.1] | member (player) | `{ready:bool}` | `{member}` (needs a character and no pending save) |
| `POST /api/games/:id/members/:userId/remove-character` [0.1] | gm | | `{ok:true}` (character leaves the active roster; the player gets a save-request notification) |
| `POST /api/games/:id/session` [0.1] | gm | `{action:"start"\|"pause"\|"resume"\|"stop"}` | `{session:"off"\|"on"\|"paused"}` (stop clears every ready flag; pushes an SSE `session` event to the table) |
| `GET /api/invitations` [0.1] | user | | `{invitations:[{id,game:{id,name},from:User,at}]}` |
| `POST /api/invitations` [0.1] | member | `{gameId,toUserId}` | `{invitation}` (notifies the target; blocked users cannot be invited) |
| `POST /api/invitations/:id/accept\|decline` [0.1] | user | | `{game}` / `{ok:true}` |
| `GET/POST /api/games/:id/awards`, `POST /api/games/:id/arc` [0.2] | member / gm / gm | award: `{exp,ip,note}` (ints 0-100000, at least one > 0) | grant goes to every player's active character; arc clears saved IP (granted totals are kept). |

## 6. Table game-room content (message board, journals, polls ...)  [0.2]

| Method + path | Access | Notes |
|---|---|---|
| `GET /api/games/:id/board` | member / spectator | `{posts:[{id,by:User,gm:bool,text,act,pinned,at}]}` pinned first |
| `POST /api/games/:id/board` | member (player or GM; spectators 403) | `{text,act?}` `act` is one of the interlude action names from `/api/reference/interlude-actions` or "" |
| `POST /api/games/:id/board/:postId/pin` | gm | `{pinned:bool}` |
| `DELETE /api/games/:id/board/:postId` | gm or author | |
| `GET/PUT /api/games/:id/journal/gm` | gm | `{text}`; returns `{text,rev,updatedAt}`. Never visible to anyone else, including staff. |
| `GET/PUT /api/games/:id/journal/me` | player | `{text}` returns `{text,rev,updatedAt}` (the GM can read it through `/journals`) |
| `GET/PUT /api/games/:id/journal/party` | player | `{text,rev,updatedAt}`; PUT needs `baseRev`, else `409 conflict`; an SSE `journal` event announces a new `rev` |
| `GET /api/games/:id/journals` | gm | `{journals:[{user:User,text,updatedAt}]}` player journals |
| `GET /api/games/:id/polls`, `POST /api/games/:id/polls` | player / gm | create `{title,options:[2-8 strings]}` |
| `POST /api/polls/:id/vote` | member | `{option:int,answer:"y"\|"m"\|"n"}` |
| `POST /api/polls/:id/pick` | gm | `{option}` creates a game event with that time |
| `GET /api/events` | user | next sessions across my games `{events:[{id,game:{id,name},title,label,startsAt|null,rsvp:{yes,maybe,no},mine}]}` |
| `GET /api/games/:id/calendar` | member / spectator | the game's own events, same shape (the path `/api/games/:id/events` is the SSE stream, see 12.1) |
| `POST /api/games/:id/events` | gm (or staff) | `{title,label,startsAt?}` |
| `POST /api/events/:id/rsvp` | member | `{answer:"Yes"\|"Maybe"\|"No"\|""}` |
| `GET/POST /api/games/:id/recaps` | member / gm | `{n,text(<=800)}` |
| `GET /api/games/:id/handouts` | member | players get revealed handouts only; the GM gets all with `reveal` |
| `POST /api/games/:id/handouts` | gm | `{title,text,assetId?}` hidden by default |
| `PATCH /api/handouts/:id`, `DELETE /api/handouts/:id` | gm | |
| `POST /api/handouts/:id/reveal` | gm | `{reveal:"hidden"\|"party"}`; `assetId` is only returned to players once revealed |
| `GET /api/games/:id/campaign` | as game visibility | `{tone,rules,schedule,pinned,description}` |
| `PUT /api/games/:id/campaign` | gm | |
| `GET /api/games/:id/session-zero` | member | `{topics:{name:"ok"\|"ask"\|"off"}}` |
| `PUT /api/games/:id/session-zero` | gm | `{topics:{...}}` (topic names from the fixed list in `GET /api/reference/safety-topics`) |
| `POST /api/games/:id/safety-signal` | member (not spectator) | `{anonymous:bool, kind?:"pause"\|"change"\|"skip"}` (default `pause`). An anonymous signal stores no user id at all. 6 per 10 minutes. The GM gets a notification and an SSE `safety` event |
| `GET /api/games/:id/safety-signals`, `DELETE /api/games/:id/safety-signals` | gm | list `{signals:[{id,kind,at,anonymous,by:User\|null}]}` / clear |
| `POST /api/games/:id/safety-note` | member | `{text,alsoReportToStaff:bool}` private note to the GM; also creates a `Player or GM` report if set |
| `GET /api/games/:id/safety-notes` | gm | `{notes:[{id,by:User,text,reported,at}]}` the private notes players sent |
| `GET/PUT /api/games/:id/prep` | gm | `{scenes:bool,loot:bool}` plus computed `handouts`, `sessionZero`, `playersReady` |
| `GET /api/games/:id/awards` | member | `{awards:[{exp,ip,note,at}]}`: a player sees awards for their own character, the GM sees all with `character:{id,name}` |
| `POST /api/games/:id/awards` | gm | `{exp?,ip?,note?, characterId?}` ints 0-100000, at least one above 0. Without `characterId` it goes to every seated player's character (`409 no_character` if nobody has one); players are notified. `{ok,awarded,exp?,ip?}` |
| `POST /api/games/:id/arc` | gm | `{}` clears every seated player's SAVED IP (the interlude rule); granted totals and saved EXP stay. `409 locked_in_session` during a session. `{ok,cleared}` |
| `GET /api/games/:id/me/level-up` [0.2] | player | The level-up builder's context for the character seated at this table: `{mode:"build"\|"sheet", why:""\|"no_build"\|"sheet_edited", caps:{perClass:8,total:20}, session, game:{id,name,approve}, character:{id,name,line,classes}, wallet:{exp,ip}, granted:{exp,ip}, base:Build\|null, sheet:{classes,skills,main}, pending:Request\|null, ahead:{exp,ip,caps}\|null}`. `wallet` is the character's saved EXP and IP: the only thing a level-up may spend. `409 no_character`, `409 save_pending`. See 7.6. |
| `POST /api/games/:id/me/level-up` [0.2] | player | Build mode `{build}` (the saved build with more levels, Soul stats and Lv 3 skill points; every saved choice unchanged; `override` must be false). Sheet mode `{levels:[{name,to,soul?}], skills?:{Skill:points}}`. With `settings.approve` off it is applied: `{approved:true,applied:[text],character:{id,name}}`. With it on (the default) nothing is spent: `{approved:false,request}` and the GM decides. `400 validation_failed` (override, a saved choice changed or lowered, more EXP or IP than granted, a class above Lv 8, more than 20 total levels, nothing changed), `409 conflict` (a request is already waiting), `409 locked_in_session` (session on or paused), `409 stale`, `409 no_character`. |
| `DELETE /api/games/:id/me/level-up` [0.2] | player | withdraws my waiting request. `{ok}`; `404` when there is none |
| `GET /api/games/:id/level-requests` | gm | `{requests:[{id,characterId,characterName,summary:[text],expCost,ipCost,at}]}` pending level-ups |
| `POST /api/games/:id/level-requests/:rid/decision` | gm | `{decision:"approve"\|"decline"}`. Approve re-checks the level-up against the character as it is now, then applies it and notifies the player. `400 validation_failed` if it no longer fits (the request stays open to decline), `409 locked_in_session`. `{ok,status}` |
| `GET /api/games/:id/leveling` [0.2] | gm | The lobby controls' leveling tile: `{approve, caps, players:[{user, character, saved:{exp,ip}, granted:{exp,ip}, tracked, ahead:{exp,ip,caps,unpaid}\|null, pending}], requests}`. `ahead` is set when a sheet holds EXP, IP or class levels beyond what was granted. |
| `POST /api/games/:id/leveling/:characterId/accept` [0.2] | gm | `{}` The GM agrees to what the player did on the sheet: the amount is recorded as granted (an award entry, `expG`/`ipG` up) and `ahead` clears; levels past the caps are accepted as a house rule. `409 nothing_to_accept`. `{ok,accepted:{exp,ip,caps}}` |
| `GET /api/reference/interlude-actions` | guest | `{actions:[{name,cost:number|null}]}` null = no cost stated on the official list. Names and costs only, no rule wording. |
| `GET /api/reference/safety-topics`, `GET /api/reference/create-options` | guest | sample option lists the prototype uses (marked `sample:true`) |

## 7. Characters

| Method + path | Access | Request | Response |
|---|---|---|---|
| `GET /api/characters` [0.1] | user | | `{characters:[Character]}` (mine) |
| `POST /api/characters` [0.1] | user | `{name,line?,main?,sub?,derived?,classes?,bt?,skills?,inv?}` (any sheet fields; defaults like the prototype) | `{character}` |
| `POST /api/characters/import` [0.1] | user | `{file:{format:"angelssword-character",version:1,character:{...}}}` the parsed `.aschar` JSON. Other envelope fields the official builder adds (`exportedAt`, `app`) are accepted and ignored | `{character, created:bool}`; same `vaultId` updates the existing character instead of duplicating. `400 validation_failed` for another format; version must be 1. Lists are capped (classes 12, breakthroughs 30, skills 30, inventory 40). |
| `GET /api/characters/:id` [0.1] | owner; GM of a game where it is the active character | | `{character}` |
| `PATCH /api/characters/:id` [0.1] | owner | any sheet fields | `{character}`. `409 locked_in_session` while it is the active character in a game whose session is on/paused (use the table endpoints then). |
| `DELETE /api/characters/:id` [0.1] | owner | | `{ok:true}` (409 `locked_in_session` as above; removed from game rosters) |
| `GET /api/characters/:id/export` [0.1] | owner | | `{format:"angelssword-character",version:1,character:{...}}` |
| `POST /api/characters/:id/spend-ip` [0.2] | owner | `{action}` an interlude action name | deducts the listed IP and returns `{character}`; `409 insufficient` if short, `409 conflict` if the official list states no cost (agree it with your GM), `409 locked_in_session`. IP is not a sheet field you can edit: it only changes through awards and spend-ip. |
| `GET /api/reference/builder` [0.2] | guest | | `{version, source, officialWording:"copied-for-now", data}`. `data` is everything the builder needs: rules numbers (token sets, EXP and IP budgets, unlock and level costs, skill points), 6 races with ancestries, houses and hybrids, 90 breakthroughs (since 0.3.0: each with `ref`, its rules where the builder can read them, and `btReq` holding the official requirement sentence), 188 classes (tier, difficulty, roles, parsed prerequisites), 208 items (type, category, cost, mod count, `ref`, and `costText` / `burden` where the official wording says more than the number), 21 skills, interlude actions. The tables are rebuilt when the official version changes. Lore, ability and mod wording is not included; see `officialWording`. |
| `GET /api/official/status` [0.2] | guest | | `{version, source, pulledAtUtc, copiedAtUtc, mode:"copied-for-now", origin:"pack"\|"feed", counts, credit}`. What the official wording copy in use is and where it came from (`pack` = shipped with the app, `feed` = rolled in by an admin) |
| `GET /api/official/breakthroughs` [0.2] | guest | | `{version, wording, breakthroughs:[{ref, name, base, cost, requirements, text, ability}]}` all 90, plain text. `ref` is the pack's indexId (since 0.3.0). `base` is the name without its "(Race)" tag |
| `GET /api/official/armor` [0.2] | guest | | `{version, wording, armor:[{name, kind:"armor"\|"shield"\|"greatshield"\|"plates", block, mods:[{name, points, slot, block, manual}]}]}` the armor, shield and plate entries with the Block value read from the official wording; `manual:true` marks a mod that changes Block in a way the app does not add up; mods include the universal armor mods |
| `GET /api/official/equipment` [0.2] | guest | | `{version, items:[{name, type, subType, cost, burden, text, universal:"weapon"\|"armor"\|"artifice"\|"", mods:[{name, points, slot, needs, text, fx}]}], universal:{weapon:{title, mods}, armor:{...}, artifice:{...}}}` every official item except the crafting lists, with the mods the rulebook lists for it (`slot` A, B, C or Frame; `needs` an alloy or polarity; `fx` what the mod does to Block: `{delta}`, `{zero}`, `{manual}` or `{}`); the universal mod lists that fit an item come once, under `universal`; official wording |
| `GET /api/official/items` [0.2] | guest | | `{version, wording, items:[{ref, name, type, subType, text, activationCost, cost, burden, shellSize, fuelUsage, craftingPoints, craftingType}]}` (`ref` since 0.3.0) |
| `GET /api/official/races` [0.2] | guest | | `{version, wording, races:[{name, text, attributes, proficiencies, skills, ambition, abilities, choices}], ancestries:[{name, primaryRace, text, traits}]}` |
| `GET /api/official/keywords` [0.2] | guest | | `{version, wording, keywords:[{name, text}]}` |
| `GET /api/reference/homebrew` [0.4.9] | user | | `{keywords:[{name, text}], ranges, damageTypes, basicAttacks, statRefs, skills, roles, weaponGroups, tokenSizes, mainStats, subStats, classTrack, races, ancestries, classes, items, breakthroughs, families, itemTypes}`: the lists the homebrew builders' pick-or-type fields read. Keyword wording is the official copy, word for word. |
| `GET /api/official/art` [0.2] | guest | | `{installed, count, rulesVersion, art:{class\|item\|monster\|race\|ancestry:{<name, trimmed and lower-case>:{sm?, lg?, align:"top"\|"center"\|"bottom"}}}, credit}`. `sm` and `lg` are same-origin paths under `/art/official/`. Always 200; `installed:false` until `scripts/fetch-official-art.mjs` has been run |
| `GET /api/official/class/:name` [0.2] | guest | | `{version, wording, class:{name, tier, difficulty, roles, requirements, text, guide, levels:[8 slots: key, ability, skills, ability, heart, ability, soul, ability]}}`. Names match trimmed and case-insensitive. `404 not_found` for an unknown class |
| `GET /api/official/monster/:name` [0.2] | guest | | `{version, wording, monster:{ref, name, stats, strategy, runningMonster, lore, abilities, actions}}` (all 41 pack fields; `keywords` of an action are trimmed tags with the "-" placeholder dropped). `404 not_found` for an unknown monster |
| `POST /api/builder/check` [0.2] | guest | `{build}` (the builder JSON, see 7.5); `?final=1` also requires a name | `{ok, errors:[{step,msg}], firstBadStep, summary}`. Recomputes everything server-side; client-sent derived numbers are ignored. `400 validation_failed` only when the body is not a build object. |
| `GET /api/builder/draft` [0.2] | user | | `{draft:Build\|null, updatedAt}` (the signed-in account's one saved draft, cleaned on read) |
| `PUT /api/builder/draft` [0.2] | user | `{build}` (body limit 80 KB) | `{ok, updatedAt}`; the draft is stored cleaned, not validated for completeness |
| `DELETE /api/builder/draft` [0.2] | user | | `{ok:true}` |
| `POST /api/characters/build` [0.2] | user | `{build, vaultId?}` | `{character, summary}`. Runs the final check; any error is `400 validation_failed` with `fields:[{field:step,message}]`. The sheet (stats, derived, classes, breakthroughs, skills, inventory, EXP carry-over, Clim) is built from the choices alone. A build with Override on is saved with a note that it needs GM approval. Deletes the account's draft. |

### 7.5 Builder JSON (`build`)

`{v:1, game, race, ancestry, house2, hybrid, base, hb:{main,sub}, main:{Stat:n}, sub:{Stat:n}, bt:[name], btPicks:{name:[text]}, classes:[{name,level,picks,soul,picksDone}], interlude:{job,train,other}, skills:{source:{Skill:n}}, xp:{source:{Skill:n}}, eq:[{name,qty,price?}], name, gender, override}`. Skill sources are `race`, `personal` and `c:<Class>` (a class at level 3 or more). The rules live in `public/js/rules/build.js`, which the browser and the server both import, so the two cannot disagree. Unknown keys are dropped; numbers are clamped; names must exist in the reference data.

### 7.6 Leveling at a table

Level-ups happen in the game lobby, as a continuation of the character builder, and spend only what the GM granted (the character's saved `exp` and `ip`). There is no override in a level-up: the creation builder's override is for planning and is never saved to a character at a table (`400` if a level-up carries it). Caps: **8 levels per class and 20 levels in total** before Ascension / Skybound Trials (the 20 is stated by the site owner and still to be confirmed against the rulebook; it is listed in `data.rules.unverified`).

- **Build mode.** A character made in the builder keeps its `build`. The level-up is a new build that may add levels, new classes (unlock EXP plus 1 IP), Soul stats and the 5 skill points a class gets at Lv 3. Race, stats, breakthroughs, equipment, interlude actions, saved class choices and saved skill points are locked. The change is applied to the sheet as a difference, so hand edits (notes, custom abilities, current HP) survive.
- **Sheet mode.** An imported or older sheet has no `build`, or has been edited so it no longer matches it (`why`). It can level existing classes (100 EXP a level), choose the Lv 7 Soul stat and place new Lv 3 skill points. New classes need a character made in the builder.
- **Free leveling or approval** is the table's `settings.approve`: off, a valid level-up just happens; on (the default), it waits for the GM.
- **Over-grant notice.** The server keeps a ledger (`lv`) of what has been paid for, moved only by creation, grants, level-ups, `spend-ip`, a new arc and a GM accepting edits. `PATCH /api/characters/:id` and re-imports do not move it, so EXP, IP or class levels added by hand show as `ahead`. The GM gets one notification per change in the amount ("is ahead of what you granted"), it appears in `GET /api/games/:id/leveling`, and the GM can accept it. Lowering a number is never flagged.

## 8. Compendium, homebrew, submissions, content, roll-outs, rulebook

| Method + path | Access | Request | Response |
|---|---|---|---|
| `GET /api/rulebook` [0.1] | guest | `?q=` | `{version:"0.13.3", url, sections:[{index,level,title,anchor,url}]}` titles and links only. Since 0.3.0 all 204 headings (levels 2 to 6) of the official book, read from the official copy; a database with no official copy falls back to its saved 56 |
| `GET /api/compendium` [0.1] | guest | `?q=&type=&kind=monster\|npc&sort=name\|danger\|type\|region` | `{total,types:[...],entries:[{id,name,rank,type,danger,region,summon,source:"official"\|"community"\|"homebrew",officialUrl?,text?,usedAt?}]}`. Official entries are the 84-ish names/rank/type/danger list with a link-out; `text` only for community/homebrew. Homebrew you may see (private mine, campaign you are in, friends) is merged in for signed-in users. Since 0.4.6: `?category=monsters\|npcs\|races\|classes\|breakthroughs\|equipment\|props` (default `monsters`; 400 for anything else) and the answer also has `category`, `categories:[{id,label}]` and `counts`. Every entry is `source:"official"` or `source:"staff_approved"` (an approved COPY, id `ap:...`); nothing is read from a person's homebrew, and the answer is the same for everyone. Since 0.4.7 also `version` (the official data pack's version). |
| `GET /api/compendium/used` [0.2] | guest | | `{items:[{name,count,mine}]}` (entry names; `mine` is false for guests) |
| `POST /api/compendium/used/:name` [0.2] | user | `{used:bool}` | toggles "I used this at my table" for an entry you can see; `{name,used,count}` |
| `GET/POST /api/homebrew` [0.2] | user | POST: `{kind:"Monster"\|"NPC",name,vis:"private"\|"campaign"\|"friends"\|"staff"` and optional `rank,type,danger,role,region,main,sub,derived,abilities:[{n,cost,dice,text}],notes,gameId,assetId}`. `vis:"campaign"` needs `gameId` of a table you sit at whose settings allow homebrew. `vis:"staff"` files a pending submission. There is no public option. | `{items}` / `{item:{id,kind,name,...,vis,status\|null,submissionId\|null,mine,assetUrl}}` Since 0.4.8 `kind` may be `Prop`, with `propCategory`, `propType` (picked or typed), `propKind:"scenery"\|"container"\|"hazard"`, `widthFt`, `depthFt` (1 to 200), `blocksMove`, `blocksSight`, `startsHidden`, `locked` (booleans), `reach:"5ft"\|"10ft"\|"anywhere"`, `light` (0 to 300), `playerText`, `gmNote`. `gmNote` is returned only to the entry's maker, and is not copied when staff approve the entry. |
| `PUT/DELETE /api/homebrew/:id` [0.2] | owner | PUT: any create field (partial). Moving away from `staff` withdraws a pending submission. `409 conflict` once staff accepted it. | `{item}` / `{ok:true}` |
| `GET /api/homebrew?scope=&kind=` [0.3.3] | user | `scope`: `mine` (default), `friends`, `all`. `kind`: one of the six kinds, as the stored name or a lower-case slug. | `{items}`. An item shared by a friend is returned only while the friendship stands and neither has blocked the other; for a friend's item `sharedWith`, `gameId`, `reviewNote` and `submissionId` are withheld. |
| homebrew fields [0.3.3] | | `kind` is now `Race`, `Class`, `Breakthrough`, `Monster`, `NPC` or `Equipment`. All kinds: `summary`, `description`, `tags` (normalised; `homebrew` is always kept), `sharedMode:"all_friends"\|"selected_friends"`, `sharedWith:[userId]` (current, unblocked friends only). Race: `size, speed, ancestry, traits:[{n,text}]`. Class: `archetype, resources, features:[{n,tier,text}]`. Breakthrough: `prerequisite, effect`. NPC adds `faction, location, locationNotes, locationStatus`. Equipment: `category, slot, burden (0 or more), rules`. A field that belongs to another kind is `400`. | items also carry `tags`, `review` (`draft`, `submitted`, `approved`, `rejected`), `reviewNote`, `officialRefId`, `owner`. |
| `PATCH /api/homebrew/:id` [0.3.3] | owner | same as PUT. An entry cannot change kind. Since 0.5.0 each kind also takes its builder-board fields (listed in `public/js/rules/homebrew.js HB_FIELDS`; `gmNote` and `secret` are returned to the maker only). Since 0.4.9 create and change also take `actions`: Monster and NPC only, up to 12: `[{name, cost:{mana,ap,rp}, choosePay, range, keywords[], keywordNotes{}, requirement, effect, roll}]`. `roll` is `{type:"none", say}`, `{type:"basic", attack:"light"\|"heavy"\|"precise"\|"double", extraAcc, extraDmg, damageType}` or `{type:"custom", toHit, hitStat, hitBonus, count, die, dmgStat, dmgBonus, damageType, times}`. `400` when the dice roller could not make the roll, when a keyword that is not in the rulebook has no line in `keywordNotes`, or when two actions share a name. | `{item}` |
| `POST /api/homebrew/:id/submit` [0.3.3] | owner | none | `{item}`. Files a staff submission without changing who the entry is shared with. `409` while one is waiting or after approval; a rejected entry can be sent again. |
| `POST /api/homebrew/random` [0.5.16] | user | `{what:"stats"\|"abilities", rank?:""\|"Grunt"\|"Heroic"\|"Boss"}` (no rank rolls a Grunt) | stats: `{rank,main:{Focus,Power,Agility,Toughness},derived:{HP,AP?,RP?},bands,total,source}`, rolled on the server inside the rulebook's Making Enemies bands (`public/js/rules/enemies.js`). abilities: `{rank,abilities:[{n,cost,dice,text}],actions:[ability],source}`, drawn from the official monster abilities and active actions, word for word; one too long for a field is left out, never cut. Saves nothing. |
| `POST /api/staff/homebrew/:id/approve` [0.3.3] | editor | `{note?}` | `{submission}`. Copies the entry into the official store without the `homebrew` tag (`source:"staff_approved"`, `homebrewSourceId`), sets the creator's `officialRefId`, and tells the author. The creator keeps their own entry. |
| `POST /api/staff/homebrew/:id/reject` [0.3.3] | editor | `{note?}` | `{submission}`. The note is shown to the author, who can revise and resubmit. |
| `GET /api/compendium/approved?kind=` [0.3.3] | guest | | `{entries}`: staff-approved entries of every kind. They never carry the `homebrew` tag and do not name the approving staff member. |
| `GET /api/catalog?kind=&source=` [0.3.6] | guest | `kind`: one of the six kinds. `source`: `compendium` or `homebrew` to ask for one side only. | `{compendium:{base:"/api/reference/builder", approved:[entry]}, homebrew:[entry]}`. Always two separate lists; an entry is never on both and a filter never moves one across. Compendium entries have `isOfficial:true` and no `homebrew` tag; homebrew entries have `isHomebrew:true`, the tag, `mine` and `owner`, and are the viewer's own plus what friends share right now. Guests get an empty homebrew list. |
| `GET/PUT /api/characters/:id/additions` [0.3.6] | owner | PUT: `{approvedIds:[id], homebrewIds:[id]}` (both required, up to 20 each). An id from the other side, an id the person cannot use, or a Monster or NPC is `400`. `409` for a fallen character or during a running session. | `{additions:{compendium:[entry + available], homebrew:[entry + available]}}`. An addition whose share was withdrawn comes back as `{id,kind,name,available:false}` with none of its content. Stored on the character as `additions:{approved,homebrew}`; the rules-checked build is not touched. |
| `POST /api/submissions` [0.2] | user | `{kind:"New monster"\|"Item or equipment"\|"Map"\|"Lore piece"\|"NPC"\|"Mirane or Lyrian art",name,region,text,type?,danger?}` | `{submission:{id,kind,name,type,danger,region,text,status:"pending"\|"accepted"\|"declined",by:User,trusted,note,at,decidedAt}}`; 10 per hour, 20 pending Since 0.4.7 `kind` is one of `Map`, `Lore piece`, `Mirane or Lyrian art` only. A compendium kind (Monster, NPC, Race, Class, Breakthrough, Equipment, Prop, or the old `New monster` and `Item or equipment`) answers 400 telling the client to use the homebrew builder; those are made in Homebrew and sent with `POST /api/homebrew/:id/submit`. |
| `GET /api/submissions` [0.2] | user (own) / staff (`?all=1&kind=&status=`) | | `{submissions:[...]}`; with `all=1` pending first, trusted GMs ahead, then oldest first |
| `PATCH /api/staff/submissions/:id` [0.2] | editor | `{name?,region?,text?}` | edit a pending submission before deciding (`409` once decided) |
| `POST /api/staff/submissions/:id/decision` [0.2] | editor | `{decision:"accept"\|"decline",note?}` | notifies the author (with the note). Accepted monsters and NPCs appear in the compendium as `community`; other kinds are recorded only. |
| `GET /api/staff/trusted-gms` [0.2] | staff | | `{gms:[{user:User,trusted,games}]}` people who run a game or are marked trusted |
| `PUT /api/staff/trusted-gms/:userId` [0.2] | editor | `{trusted:bool}` | trusted GMs sort first in the submissions queue |
| `PUT /api/staff/compendium/:name/region` [0.2] | editor | `{region}` | tags an official monster's region |
| `GET /api/content` [0.2] | guest | | published rule-data records `{records:[{id,kind,name,dice,cost,text}]}` (the last published snapshot, even while a newer draft exists) |
| `GET /api/staff/content` [0.2] | staff | | `{items:[{id,kind,name,dice,cost,text,status:"Draft"\|"Published"\|"Retired",version,updatedAt,updatedBy,hist:[{at,by,action,version}],published:{...}\|null}]}` |
| `POST /api/staff/content` [0.2] | editor | `{kind:"Ability"\|"Scenery"\|"Rule"\|"Monster"\|"Lore",name,dice?,cost?,text?}` | `{item}` saved as Draft |
| `PUT /api/staff/content/:id` [0.2] | editor | same fields, all optional | `{item}`; saves as Draft: editing a published record never changes what `GET /api/content` serves until it is published again (`409` for a retired record) |
| `POST /api/staff/content/:id/publish\|retire\|restore` [0.2] | editor | | `{item}`; publish bumps `version`; restore returns a retired record to Published (if it had been published) or Draft; `409` for a wrong state |
| `GET /api/staff/rollouts` [0.2] | staff | | `{rollouts:[{id,record,recordId,staffText,officialText,outcome:"cleared"\|"roll_out_shown"\|"decision_needed"\|"kept"\|"retired",at,decidedAt}]}` decisions first |
| `POST /api/staff/rollouts/run` [0.2] | admin | | runs a roll-out through the active adapter: `{ok,summary:{cleared,rolled_out,decision_needed,kept,no_match}}`. Official text equal to the staff text is `cleared`; staff text equal to the previous roll-out's text is replaced (`roll_out_shown`); anything else follows the connection's `keep` setting (`review` makes `decision_needed`). A record never rolled out is not overwritten. `409 not_available` with the official adapter. |
| `POST /api/staff/rollouts/:id/decide` [0.2] | editor | `{decision:"keep"\|"clear"}` | keep remembers the official text it was shown (so it does not ask again until that text changes); clear applies it. `{rollout}` |

## 9. Social, support, reports, LFG

| Method + path | Access | Request | Response |
|---|---|---|---|
| `GET /api/users/search?q=` [0.1] | user | min 2 chars | `{users:[User + {friend:bool, blocked:bool}]}` (never returns email; blocked-you users are omitted) |
| `GET /api/friends` [0.1] | user | | `{friends:[User + since, sharedHomebrew], incoming:[{id,from:User}], outgoing:[{id,to:User}], blocked:[{user,at}], prefs}` (`blocked` and `prefs` since 0.3.3) |
| `POST /api/friends/requests` [0.1] | user | `{userId}` | `{request}` (accepting a request that already points at you makes you friends) |
| `POST /api/friends/requests/:id/accept\|decline` [0.1] | user | | `{ok:true}` |
| `POST /api/friends/requests/:id/cancel` [0.3.3] | user | | `{ok:true}`. Only the sender, only while it is waiting. |
| `PATCH /api/account/social` [0.3.3] | user | `{friendPolicy?:"anyone"\|"friends_of_friends"\|"nobody", defaultHomebrewShare?:"none"\|"friends", showOnlineStatus?:bool}` | `{prefs}`. `friendPolicy` is enforced when someone sends a request (`403 requests_closed`); a request they sent you can always be answered. |
| `POST /api/me/presence` [0.3.4] | user | `{active?:bool, gameId?:string\|null}` (`active:false` when the tab is hidden; `gameId` is believed only if you are at that table) | `{presence:{status,activity}, shownToFriends}`. Presence is `online`, `away` or `offline`, kept in memory only. Others receive it as `presence` on `GET /api/friends` (also `me`), `GET /api/users/search` and `GET /api/games/:id/members`, and it is `null` unless the viewer is a friend or at a shared table, neither has blocked the other, and the person allows it. |
| `GET /api/world-map` [0.3.5] | guest | `?as=player` (admins only: answer as a player would be answered; then `preview:true`) | `{world:{title,bgUrl,theme,scaleLabel,announcement,version,updatedAt,fog}, regions:[{id,slug,name,parentRegion,bgUrl,theme,worldX,worldY,description,statusUpdate,landmarks:[{id,name,kind,x,y,note}],sortOrder,updatedAt,fog}], characters:[{id,name,owner,mine,regionId,locationLabel,x,y,note,sharedAt,shrouded,visibility? (owner and staff only)}], npcs, memorials, canEdit, preview, fogGrid:40}`. No `sessions` since 0.3.9. **Characters** follow the owner's choice on the sheet: `private` (owner only, the default), `friends` (a friend, or anyone at one of the same tables), `public` (everyone, signed in or not); a block either way always hides. **Fog** (`fog` is 1,600 characters, `1` covered, row by row): to everyone but an admin, a region whose world marker is covered is left out with everything in it, and inside a known region landmarks, other people's characters and memorials at a covered point are left out. The owner's own character in a covered place stays, as `{regionId:null (or the region, when only the point is covered), locationLabel:"Shrouded Territory", shrouded:true}` with no name, position or text of the covered place. **Pictures**: `bgUrl` is always `/api/world-map/image/...`, never a stored asset address; `null` when there is no picture, or when part of the map is covered and the picture cannot be repainted (not a plain PNG). Since 0.5.10 there can be several world maps: `?map=<id>` picks one (an unknown id answers with the first), the answer carries `worlds:[{id,title}]` and `world.id`, and every region carries `worldId`. A region is hidden from players by its own world map's fog only. |
| `PATCH /api/staff/world-map` [0.3.5] | admin | `{title?, bgAssetId?:id\|null (an uploaded picture with purpose `map`), theme?, scaleLabel?, announcement?}` | `{world}`; `version` goes up by one and connected tables receive a `world_map` event. Since 0.5.10 `mapId` says which world map (the first when left out). |
| `POST /api/staff/world-maps` [0.5.10] | admin | `{title}` | `{world}`. Another world map, with its own picture, fog and regional maps. Up to 12. |
| `DELETE /api/staff/world-maps/:id` [0.5.10] | admin | | `{ok:true}`. `409` for the first world map, and while any regional map is on it. |
| `PUT /api/staff/world-map/fog` [0.3.8] | admin | `{regionId?:id\|null (omit or null for the world map), op:"all"\|"set", value:bool (true covers), cells?:[[col,row]] on the 40 by 40 grid, needed for `set`}` | `{fog, covered}`. Fog of unknown regions. To everyone but an admin, `GET /api/world-map` then leaves out: a region whose world marker is covered and everything in it; inside a known region, landmarks, sessions, other people's characters and memorials at a covered point. Nobody but an admin can set a location in a covered place (404 for an unknown region, 400 for a covered point). 400 for `set` without cells or a cell off the grid, 404 unknown region. Since 0.5.10 `mapId` says which world map's fog (the first when left out); ignored with `regionId`. |
| `GET /api/world-map/image/:which` [0.3.9] | guest | `:which` is `world` or a regional map id; `?v=` the version from `bgUrl`; `?as=player` for an admin's preview | The map picture. An admin gets the stored picture. Everyone else gets it with every covered fog square painted over on the server (PNG), so the bytes hold no art under the fog. `Cache-Control: private, immutable` when `v` is the current version, `private, no-cache` otherwise (an old address answers with the current masked picture). 404 for no picture, an unknown region, or a covered picture that cannot be repainted. The stored picture's own address `GET /api/assets/:id` answers 404 to everyone but an admin while a world or regional map uses it. |
| `GET /api/world-map/events` [0.3.9] | guest | | Server-sent events for the world map page: `hello {at}`, then `world_map {at}` whenever fog, a map, a character position or a memorial changes. The event carries only a time; the page asks `GET /api/world-map` again and gets its own view. |
| `GET /api/world-map` additions [0.5.19] | guest | | Also: every entry of `characters` carries `rel` (`mine`, `friend`, `party` for someone at one of your tables, or `public`), which the page uses to count a town and to group its list; nothing new is revealed, since the same characters were already sent. Every entry of `npcs` carries `homeRegionId`, `seenRegionId`, `away`, and `regionId` is where the NPC is now (last seen region, else hometown). A hometown the viewer may not know of is `null`; an NPC whose current region is unknown is left out. `sightings:[{id,x,y,text,mine,by,hoursLeft,votes,votesToClear,voted,canVote,canRemove}]` for the world map asked for: never across a block, and never one under the fog unless it is the viewer's own or the viewer is staff. `sightingRules:{hours:48,max:3,votesToClear}` and `signedIn`. |
| `POST /api/world-map/sightings` [0.5.19] | user | `{mapId?, x, y (0 to 1000), text (1 to 80)}` | `{sighting}`. Drops a sighting on a world map; it stays 48 hours. `409 limit_reached` at three of your own. `400` under the fog (staff excepted). The owner is always the signed-in account. |
| `PUT /api/world-map/sightings/:id/vote` [0.5.19] | user | `{gone:bool}` | `{cleared, votes, votesToClear}`. Says a sighting is no longer there, or takes that back. One vote each. `409 own_sighting` on your own. At the staff's number the sighting is removed (`cleared:true`). `404` for a sighting the caller may not see. |
| `DELETE /api/world-map/sightings/:id` [0.5.19] | user | | `{ok:true}`. Its owner, or an admin (audited). `403` for anyone else. |
| `PATCH /api/staff/world-map/sightings` [0.5.19] | admin | `{votesToClear: 2 to 50}` | `{votesToClear, cleared}`. How many votes clear a sighting early (5 until set). Sightings that already have that many are removed at once; `cleared` is how many. |
| `PUT /api/staff/world-map/npcs/:id` [0.5.19] | admin | `{homeRegionId:id\|null, seenRegionId:id\|null}` | `{npc:{id,homeRegionId,seenRegionId,away}}`. An approved NPC's hometown and, while away from it, the region it was last seen in. Last seen in the hometown is stored as at home. Until staff set anything, the hometown is the region named on the NPC's entry. |
| `POST /api/staff/regional-maps` [0.3.5] | admin | `{name, parentRegion?, bgAssetId?, theme?, worldX?, worldY?, description?, statusUpdate?, landmarks?:[{id?,name,kind?,x,y,note?}]}` | `{region}` (up to 60 maps; a landmark sent without an id gets one). Sends a `regional_map` event. Since 0.5.10 `worldId` puts it on a world map (create), or moves it to another (`PATCH`); `404` for an unknown world map. |
| `PATCH /api/staff/regional-maps/:id` [0.3.5] | admin | any create field. `landmarks` replaces the whole list. | `{region}` |
| `POST /api/staff/regional-maps/order` [0.3.5] | admin | `{ids:[regionId]}` | `{regions}` in the new order |
| `DELETE /api/staff/regional-maps/:id` [0.3.5] | admin | | `{ok}`. Sessions, characters and memorials placed on it come off the map; nothing else about them changes. |
| `PATCH /api/characters/:id/world-location` [0.3.5] | owner | `{regionId?:id\|null, landmarkId?, locationLabel?, x?, y?, note?, visibility?:"private"\|"friends"\|"public", reshare?:bool}` (no `followSession` since 0.3.9) | `{location:{regionId,locationLabel,x,y,note,sharedAt,visibility,shrouded}}`. The only thing that puts a living marker on the world map. `sharedAt` moves when the place or note changes or `reshare` is true, not when `visibility` changes. A character in a place staff have since covered can still re-share, change visibility, and move to any revealed place. 404 for an unknown region, 400 for a covered point or `reshare` with no place, `409 character_dead` for a fallen character. |
| `PATCH /api/characters/:id/memorial` [0.3.5] | owner | `{show:bool}` | `{showMemorial}`. The one thing about a fallen character that can still change. |
| `POST /api/characters/:id/confirm-death` [0.3.5] | the owner, or the GM of a game the character is seated in | `{confirmName, cause?, gameId?}`. `confirmName` must be the character's exact name. | `{character:{id,name,lifeStatus:"dead",diedAt}}`. Permanent: there is no route that undoes it. Records when, why and where (the session's place, else the character's), removes the character's tokens from every scene, frees its seat in every game, posts a memorial line to the table chat and sends a `character_death` event. Reaching 0 HP never does this by itself. |
| `POST /api/games/:id/table/characters/:cid/confirm-death` [0.3.5] | as above, for a character seated in that game | `{confirmName, cause?}` | same |
| fallen characters [0.3.5] | | | Characters carry `lifeStatus`, `diedAt`, `deathCause`, `deathLocation`, `showMemorial` and `worldLocation`. Any change to a fallen character answers `409 character_dead`; a database trigger enforces this for every route, and a fallen character cannot be seated in a game. |
| `DELETE /api/friends/:userId` [0.1] | user | | `{ok:true}` |
| `GET /api/blocks` / `POST /api/blocks/:userId` / `DELETE /api/blocks/:userId` [0.1] | user | | block list. Outside a game blocking is all that exists (no form). Counts feed staff alerts without naming blockers. |
| `POST /api/support` [0.1] | guest | `{kind:"Question"\|"Bug"\|"Feedback"\|"Account or storage",text}` | `{ticket:{id,kind,status}}` ids like `T-201` |
| `GET /api/support/mine` [0.1] | user | | `{tickets:[{id,kind,text,status,at}]}` |
| `GET /api/staff/support` [0.1] | mod | `?status=` | `{tickets:[...{by,owner}]}` |
| `PATCH /api/staff/support/:id` [0.1] | mod | `{status?:"Received"\|"In progress"\|"Resolved",claim?:true}` | `{ticket}` |
| `POST /api/reports` [0.1, 0.4.0] | guest | `{type:"Bug"\|"Player or GM"\|"Illicit content"\|"Chat",about,text,gameId?,targetId?,chatIds?:[messageId],attachChat?}` | `{report:{id,status,chatLines}}` ids like `R-1042`. From a table, a signed-in member's report keeps a frozen copy of the last 25 lines that member could see (never other people's whispers, hidden rolls or the other half of a split party), with `chatIds` marked. Counted by the spam guard (`reports`) |
| `GET /api/staff/reports` [0.1, 0.4.0] | mod | `?status=&type=&mine=1&escalated=1` | `{reports:[{id,type,by,about,text,status,owner,game:{id,name,gm,bannerRemoved}\|null,priority,escalated,outcome,target:User\|null,chatLines}]}` open first, then illicit content, then oldest. A report about a private game exposes listing fields only |
| `GET /api/staff/reports/:id` [0.4.0] | mod | | `{report:{...,chat:[{id,at,who,kind,text,flag}],related:[{id,status}],record:{user,reports,warnings,restricted,until,reason,watched}\|null,log:[{kind,text,by,at}]}, templates:[{name,text}]}` |
| `PATCH /api/staff/reports/:id` [0.1, 0.4.0] | mod | `{status?,claim?,outcome?,escalate?:bool,note?}` | `{report}` (reporter is notified on status change; escalating tells every Admin; notes are staff-only) |
| `POST /api/staff/games/:id/banner` [0.1] | mod | `{removed:bool}` | remove or restore a lobby banner; the GM is notified |
| `POST /api/staff/users/:id/restrict` [0.1, 0.4.0] | mod | `{restricted:bool,days?:1-365\|null,reason (required when restricting),reportId?}` | `{ok,restricted,until,untilText}`. Public game restriction, timed (`days`) or until lifted (`null`). Ends on its own when timed. The user is notified and can appeal. Staff accounts: 403 |
| `POST /api/staff/users/:id/warn` [0.4.0] | mod | `{text,template?,reportId?}` | `{ok}` the account gets the message in its notifications; recorded on its moderation record |
| `GET /api/staff/accounts` [0.4.0] | mod | `?q=&restricted=1` | `{accounts:[{user,joined,lastActive,tables,reports,warnings,staff,restriction:{until,reason,by,at}\|null}],restrictedTotal}` every active account |
| `GET /api/staff/accounts/:id` [0.4.0] | mod | | `{account:{user,reports,warnings,restricted,until,reason,watched,joined,lastActive,tables,restrictedBy,restrictedAt},timeline:[{at,kind,by,text}]}` |
| `POST /api/staff/accounts/:id/notes` [0.4.0] | mod | `{text}` | `{ok}` staff-only note on the record |
| `GET /api/staff/alerts` [0.1] | mod | | `{threshold,items:[{user:User,blocks,days:30,restricted}]}` blockers are never named |
| `PUT /api/staff/alerts/threshold` [0.1] | admin | `{threshold:1-999}` | |
| `GET /api/lfg` [0.1] | guest | | `{posts:[{id,kind:"Looking for a game"\|"Looking for players",by:User,text,at,canRemove,held}]}` a post the word filter holds shows only to its author |
| `POST /api/lfg` [0.1, 0.4.0] | user | `{kind,text<=140}` | `{post}`. Word filter: `400 filtered` for a hidden word, `held:true` for a held one. Spam guard: `429 rate_limited` |
| `DELETE /api/lfg/:id` [0.1] | author or staff | | `{ok:true}` |

## 10. Staff area  [0.1 roster/dashboard, 0.2 rest]

| Method + path | Access | Request | Response |
|---|---|---|---|
| `GET /api/staff/dashboard` [0.1, 0.4.0] | staff | | `{attention:{reports,submissions,alerts,rollouts,support,escalated,appeals,held,restricted,announcement}, role, pageHealth:[{key,draft:bool}], mediaHealth:{empty,total,slots:[...]}}` |
| `GET /api/staff/announcement` [0.4.0] | editor | | `{queued:{text,link,tone,start,end,by,at}\|null}` |
| `POST /api/staff/announcement/queue` [0.4.0] | editor | `{text<=160,link?,tone,start?,end?}` | `{queued}` waits for an Admin; Admins are notified |
| `POST /api/staff/announcement/decide` [0.4.0] | admin | `{decision:"live"\|"return",note?}` | `{ok}` `live` publishes it as the site banner (shown on every page except the game table) |
| `GET /api/staff/content/log` [0.4.0] | staff | | `{entries:[{at,record,kind,action,by,version?}]}` every staff edit to content and every roll-out decision, newest first |
| `GET /api/staff/submissions/:id/similar` [0.4.0] | editor | | `{matches:[{name,source:"Official"\|"Staff-approved"\|"Community",score,compare:[{field,mine,theirs}]}]}` the duplicate check |
| `GET /api/staff/modtools/summary` [0.4.0] | mod | | `{filter,pictures,watch,sweep,appeals,spam}` counts for the six moderation tools |
| `GET /api/staff/filter` · `PUT /api/staff/filter` [0.4.0] | mod | `{terms:[{t,act:"hold"\|"hide"\|"flag"}]}` | `{terms:[{t,act,hits}],held:[...]}`. Checks public text only (table names and descriptions, LFG posts); never table chat |
| `POST /api/staff/filter/test` [0.4.0] | mod | `{text}` | `{act,terms}` |
| `POST /api/staff/held/:id` [0.4.0] | mod | `{decision:"allow"\|"remove"}` | `{ok}` |
| `GET /api/staff/pictures` [0.4.0] | mod | | `{settings:{on,days},pictures:[{id,status,game,url,by,accountAgeDays,at}]}` uploaded banners from accounts younger than `days` wait here |
| `PUT /api/staff/pictures/settings` [0.4.0] | mod | `{on,days:1-60}` | `{settings}` |
| `POST /api/staff/pictures/:id` [0.4.0] | mod | `{decision:"allow"\|"remove"}` | `{ok}` remove shows the generic banner |
| `GET /api/staff/watch` [0.4.0] | mod | | `{threshold,items:[{user,why,until,by,reports30}]}` |
| `PUT /api/staff/watch/threshold` [0.4.0] | mod | `{n:2-50}` | an account is watched after this many reports in 30 days, and for 30 days after a restriction ends |
| `POST /api/staff/watch` [0.4.0] | mod | `{name,days?}` | `{ok}` |
| `POST /api/staff/watch/:id/extend` [0.4.0] | mod | | `{ok}` +30 days |
| `DELETE /api/staff/watch/:id` [0.4.0] | mod | | `{ok}` |
| `GET /api/staff/sweep` [0.4.0] | mod | `?flagged=1` | `{tables:[{id,name,description,gm,seats,session,delisted,bannerRemoved,flags:[text]}]}` public listings only |
| `POST /api/staff/sweep/:id/delist` [0.4.0] | mod | `{delisted:bool}` | `{ok}` takes a table out of public listings (friends only) or puts it back; nobody seated is removed |
| `POST /api/staff/sweep/:id/note` [0.4.0] | mod | `{text}` | `{ok}` a note to the GM |
| `GET /api/me/restriction` [0.4.0] | user | | `{restricted,until,untilText,reason,appeal:{status,reply,at}\|null}` |
| `POST /api/me/appeal` [0.4.0] | user | `{text}` | `{ok}` once per restriction (409 `already_appealed`) |
| `GET /api/staff/appeals` [0.4.0] | mod | | `{appeals:[{id,user,text,status,reply,restrictedBy,reason,until,canDecide,...}]}` |
| `POST /api/staff/appeals/:id` [0.4.0] | mod | `{decision:"lift"\|"shorten"\|"keep",reply,days?}` | `{ok}` the staff member who restricted cannot decide (403 `own_restriction`) |
| `GET /api/staff/spam` · `PUT /api/staff/spam` [0.4.0] | mod | `{newHalf,limits:{lfg,invite,friend,whisper,report:{on,n}}}` | `{newHalf,kinds:[{key,name,unit,help,on,n,hitsToday}]}`. Over a limit: `429 rate_limited`. Staff are never limited |
| `GET /api/staff/roster` [0.1, 0.4.0] | staff | | `{roster:[{user:User,level:"admin"\|"editor"\|"moderator",levelName,since}], roles:[{key,name}], you:{level,canManage}}` |
| `POST /api/staff/roster` [0.1, 0.4.0] | admin | `{name,level:"admin"\|"editor"\|"moderator"}` | `{entry}`. The account must already exist (404 otherwise); no account is ever created here |
| `PATCH /api/staff/roster/:userId` [0.1] | admin | `{level}` | `409 last_admin` if it would leave no admin; you cannot change your own level (403 `forbidden`) |
| `DELETE /api/staff/roster/:userId` [0.1] | admin | | `{ok:true}` (`last_admin` guarded) |
| `GET /api/staff/audit` [0.1] | staff | `?limit=` | `{entries:[{at,who:{id,name},level,action,detail}]}`; admins see everyone, moderators only their own |
| `GET /api/staff/games` [0.2] | staff | `?q=` | all games incl. private, as a bare listing: `{games:[{id,name,gm:User,vis,players}]}` and nothing else |
| `GET /api/staff/queue/next` [0.2] | staff | | `{item:{type:"report"\|"support"\|"submission"\|"alert",id,href,at,age (ms)}\|null}` the oldest open item (submissions only for admins) |
| `GET /api/staff/connections` [0.2] | staff | | `{config:{adapter,url,auth:"none"\|"token"\|"basic",credentialSaved,pull:{monsters,abilities,rulebook,compendium},keep:"review"\|"official"\|"staff",autoSync,state,lastSync}, adapters:[{id,label,simulated}], log:[{at,kind,ok,message}]}`. The credential is never returned. `autoSync` is stored; nothing acts on it until a real source exists. |
| `PUT /api/staff/connections` [0.2] | admin | `{adapter:"simulated"\|"official",url ("" or http(s)),auth,credential? (string; null clears it),pull,keep,autoSync}` | credential stored AES-256-GCM encrypted with `LYRIANVTT_SECRET` or a 0600 key file next to the database; never returned, logged or audited. The `simulated` adapter works from local data with no network; `official` works from the official data installed on this computer, also with no network. |
| `POST /api/staff/connections/test\|sync` [0.2] | admin | | `{ok,message}` / `{ok,summary}` (or `{ok:false,message}`) and a log row. Neither contacts Angel's Sword: with the `official` source they only report the installed version (`ok:false` if none is installed) |
| `GET /api/staff/official` [0.2] | staff | | `{installed:{version,origin:"pack"\|"feed",pulledAtUtc,copiedAtUtc,counts}\|null, versions:[...], check:{checkedAt,ok,result:"newer"\|"up_to_date"\|"older"\|"error",latest,message,nextCheckAt,canRollIn}\|null, job:{id,state:"running"\|"done"\|"failed",version,step,done,total,requests,message,startedAt,failures?}\|null, last:{version,previous,at,requests,diff:{total,textsChanged,families:[{label,added,removed,changed,names}]},rollout}\|null, feed:{host}, canRollIn}`. Reading it never contacts anyone. `result` is worked out against the version in use, so it reads `up_to_date` once a roll-in is done |
| `POST /api/staff/official/check` [0.2] | admin | | step 1 of 2. One request to the feed's `version/latest`; returns the same body as `GET /api/staff/official` plus `asked:boolean`. The answer is remembered: another click within 24 hours (5 minutes after a failure) is answered from the saved result with `asked:false` and no request. A feed that is down, answers with a block page or reports a version the app cannot read gives `check.ok:false` with a plain `message` (still 200). 409 `busy` while a roll-in runs |
| `POST /api/staff/official/roll-in` [0.2] | admin | `{version, confirm:true}` | step 2 of 2. `202 {job}`; poll `GET /api/staff/official` for `job`. Refused with 400 unless `confirm` is `true`; 409 `not_checked` (no successful check), `check_again` (check older than a day), `version_mismatch` (not the version the check found), `not_newer`, `already_installed`, `busy` (one at a time); 501 when the app has no data folder. Downloads about 545 files from the open feed, 4 at a time with retries, honouring `Retry-After`, stopping after 10 failures in a row; builds the copy in a `.partial` folder, verifies every hash, then moves it into place, makes it the version in use and runs the staff roll-out on it. A failed or interrupted roll-in changes nothing. The previous version is kept. Audited and logged |
| `POST /api/dev/sample-character` [0.1] | user, dev mode only | | `{character}` the prototype sample character (Misen Tenga) so a fresh account has something to play with. 404 when dev auth is off. |
| `POST /api/dev/clock` [0.1] | admin, dev mode only | `{advanceMs}` or `{reset:true}` | `{now}` shifts the server clock (the "simulate one day" button). Also runs the scheduler tick. |
| `GET /api/dev/test-mode` [0.3.1] | the test operator only, test mode on; everyone else gets 404 | none | `{enabled, eligible, active, since, gameId, seats:[{seat,label,name,token,userId}], surfaces}`. Always answers as the real signed-in account, even from a seat tab. |
| `POST /api/dev/test-mode/activate` [0.3.1] | as above | none | Makes the disposable test table and the five seats (GM, Player A, Player B, Moderator, Admin) through the app's own routes, then returns the status. Calling it again changes nothing. |
| `POST /api/dev/test-mode/exit` [0.3.1] | as above | none | Removes the test table, characters and seat accounts and ends every seat. Returns the status. |

Web Page Editor and Admin (0.4.0; a moderator gets `403 needs_editor`): content records, roll-out decisions, submission decisions and edits, trusted GMs, monster region tags, announcement queue. Admin-only capabilities (others get `403 needs_admin`): page/footer/slot/banner/icon/link/template writes and publish, roster changes, content records, roll-outs, submissions decisions and edits, trusted GM changes, connections writes, alert threshold. Moderator-capable (admin too): reports, support, alerts list, restrictions, lobby-banner removal, listing view, own audit, read-only views of the rest.

## 11. Search  [0.2]

| Method + path | Access | Request | Response |
|---|---|---|---|
| `GET /api/search` [0.2] | guest | `?q=` | `{q, groups:[{group, results:[{title,href,note}]}]}`. Groups, in order: `Page`, `Character` (yours only), `Game`, `Rulebook`, `Compendium`, `Help`, `News`; a group is left out when empty, at most 8 results each. Fewer than 2 characters (after trimming) is `{q, groups:[]}` with 200, never an error; the query is cut to 60 characters and control characters are removed. 240 per minute per address. |

Pages are only those open to the visitor (guests: home, games, rulebook, compendium, help; staff also get `staff`). Games follow listing visibility (a private game is found only by its members). Rulebook hits are official section titles whose `href` is the official rulebook link with the section anchor (nothing from the book is copied). Compendium hits link to `#/compendium?q=<name>`. Help and News come from the published FAQ and news tiles exactly as that visitor receives them (audience and "hidden everywhere" rules apply).

## 12. Game table  [0.2]

All under `/api/games/:id/table`, requires `member` or `spectator` unless marked. Spectators are read-only. The server decides every dice result; clients never send totals.

| Method + path | Access | Request | Response |
|---|---|---|---|
| `GET /table` | member/spectator | | snapshot `{session,live:[sceneId],split,epoch,weight,rules:{weight,draw,trade,monsterHp,rollsHidden} (0.4.0),myLayout (0.4.0: your own saved panels, or null),me:{role,userId,characterId,tokenId},scenes:[Scene],characters:[Character],party:[{characterId,name,line,owner:User,hp:{cur,max}}],members:[{user,role,ready,characterId}],layout,seq}`. The GM gets every scene and sheet, a player only the live scenes and their own sheet, a spectator the live scenes and no sheets (`party` shows everyone's name and HP). Hidden tokens, NPCs standing in fog, NPC hit points, zones, saves and groups are removed per role. Opening it as a player or GM ends the new-player checklist. `seq` is the last chat sequence number. Outsiders get 404. |
| `GET /api/games/:id/table-layout` | member/spectator | | `{layout:{rail,chat,chatW,strip,dock,preset,panels}\|null}` the GM's default arrangement for everyone (also in the snapshot); 0.4.0 `panels` is the players' starting layout |
| `PUT /api/games/:id/table-layout` | gm | `{layout:{rail?,chat?,chatW?,strip?,dock?,preset?,panels?}}` plain values only (strings up to 30 characters, numbers, booleans; unknown keys 400); 0.4.0 `panels` = Panels (below), up to 6000 bytes | `{layout}` |
| `GET /api/games/:id/table/homebrew` [0.4.6] | member | | `{enabled, gm:{id,displayName}, entries:[{id,kind,name,...,from:"gm"\|"friend"\|"campaign",sharedBy,canPlace,readOnly}]}`. The table's Homebrew side, worked out from the **GM** on every request: the GM's own entries, what friends share with the GM now, and entries a current member shared with this campaign. For a player or spectator `canPlace` is false and `secret`, `gmNote`, `sharedWith`, `gameId`, `reviewNote`, `submissionId` are never sent. `enabled:false` and no entries when the table's settings have homebrew off. 404 for a non-member. |
| `POST /api/games/:id/table/tokens/:tid/actions/use` [0.5.0] | gm | `{actionId, picks?, hidden?, twoHanded?, allowShort?}`. The action is read from the copy the server made when the token was placed from an entry (`entryId` on the token create route); nothing about the roll comes from the request. `409 insufficient` when the token's pool is short, unless `allowShort`. A hidden token's rolls are hidden. | `{message, messages, pool, token}` |
| `PUT /api/games/:id/table/tokens/:tid/pool` [0.5.0] | gm | `{mana?, ap?, rp?, refill?}` for a token placed from an entry; `409` for any other token. | `{pool, token}` |
| `GET /api/games/:id/table/scenes/:sid/props` [0.5.0] | member | | `{props}` as this viewer may see them. Players never receive a hidden or fogged prop, a GM note, a container's contents, or another player's undecided loot. |
| `POST /api/games/:id/table/scenes/:sid/props` [0.5.0] | gm | `{x, y, entryId?, name?, kind?, widthFt?, depthFt?, hidden?}`. With `entryId` (a Prop, or Equipment its maker allows on the map, that this table can use) the server copies the settings and starting stock. A prop is never a token. | `{prop}` |
| `PATCH /api/games/:id/table/props/:pid` [0.5.0] | gm | Any of `{x, y, rot, widthFt, depthFt, hidden, locked, name, reach, playerText, gmNote, contents:[{source:"compendium"\|"homebrew", name, qty}], rearm}`. Changes this copy only. | `{prop}` Since 0.5.3 also `blocksSight` (cover or smoke); with lighting on, changing a sight-blocking prop re-sends the scene (`scene` event, `kind:"light"`). Since 0.5.4 (linking) also `group` (props with the same group move, hide and show together; `alone:true` changes this one only), `links:[{to:<prop id in the same scene>, do:"reveal"\|"hide"\|"unlock"\|"lock"\|"trigger"}]` (up to 8; done when a player uses the prop), `toScene` (a scene id, or `""`), `find:{skill,dc,within}` or `null` (a hidden prop found by a search), `lock:{skill,dc}` or `null` (a locked prop opened by a check), `locked` on any kind, and `retry:true` (everyone may try the checks again). `skill` is one of the rulebook's 21 skills. The GM's copy of a prop carries these and `foundBy:[{id,name}]`; a player's copy never carries `links`, `toScene`, `find`, `lock` or any target number, only `found:true` on a hidden prop they found and `lockSkill` on a locked prop with a check. |
| `POST /api/games/:id/table/props/:pid/reset` [0.5.0] | gm | Back to the starting stock, closed, loot cleared. | `{prop}` |
| `DELETE /api/games/:id/table/props/:pid` [0.5.0] | gm | | `{ok:true}` |
| `POST /api/games/:id/table/props/:pid/use` [0.5.0] | member | A player with a character at the table. Out of the prop's reach (5ft, 10ft or anywhere, counted from its edge): `{card, tooFar:true}` only. A container opens for the one who clicked (`opened`, with their private loot), or answers `locked` or `empty`. An item on the map is picked up (`picked`). A hazard set to go off on use rolls (`triggered`). `404` for a prop the viewer cannot see. | `{card:{name,kind,text}, ...}` Since 0.5.4: a locked prop of any kind answers `{locked:true, lockSkill?, tried?}`; using a prop does its links (`acted:true`) and, when it leads to a scene, sends `link_prompt` to the GM only (`asked:true`); nobody moves until the GM answers. |
| `POST /api/games/:id/table/props/:pid/loot` [0.5.0] | member | `{key, choice:"take"\|"show"\|"claim"}`. Only the opener takes or shows; a shown item goes to the first claimer (`409 already_taken` for the rest). An item nobody has shown answers `404` to everyone but its opener. | `{prop}` |
| `POST /api/games/:id/table/props/:pid/trigger` [0.5.0] | gm | Sets a hazard off: its rolls are made on the server and posted to chat. | `{messages, prop}` |
| `POST /api/games/:id/table/scenes/:sid/props/search` [0.5.4] | player | `{skill}` one of the rulebook's skills | `{total, message, found:[prop]}`. One roll on the server, `1d20 + sub stat + skill + highest expertise`, posted to chat, whether or not anything is there. Every hidden prop with a `find` for that skill, within its own distance of the player's token, is tried once per character. A found prop is sent to the finder only until the GM unhides it. `403` for the GM, `409` with no token in the scene. |
| `POST /api/games/:id/table/props/:pid/check` [0.5.4] | player | | `{success, total, message, prop}` or `{tooFar:true}`. Tries the check on a locked prop; once per character (`409 already_tried`) until the GM sends `retry`. Success unlocks it for everyone. `409` when there is nothing to try. |
| `POST /api/games/:id/table/props/:pid/travel` [0.5.4] | gm | `{tokenIds}` player tokens in the prop's scene | `{live, split, epoch, master, moved}`. Sends them to the prop's `toScene`. At most two scenes are live. Not split: if every player token goes the table moves there, otherwise it splits and the scene they left stays the master. Split: the view the prop is in becomes the new scene, even when it was the master, and every player token in it goes. `409` when the prop leads nowhere. |
| `GET /api/games/:id/table/expedition` [0.5.5] | gm | | `{expedition:{id\|null,name,vis,savedAt}, scenes:[{id,name,prepared,live,carried,mapx,mapy,layers:{map,light,tokens,props,loot},links:[{via:"zone"\|"prop",id,to,label,unplaced}]}]}`. The table's working scenes as the expedition map shows them. `layers` says which layers a scene uses; nothing counts progress. `carried`: a scene of the expedition that was active before, still live. |
| `PUT /api/games/:id/table/expedition` [0.5.5] | gm | `{name}` | the same view. Saves the table's scenes (settings, lighting, fog, load zones, props with their links and checks, monster and NPC tokens; never player tokens, loot already taken or who found what) to the GM's account under that name, and makes it this table's active expedition. Saving again updates the same one. Up to 30 per account. Since 0.5.9 the name is the save: the active expedition's own name updates it, any other name makes a new saved expedition and leaves the old one untouched, and a name already used by another of the GM's saves is `409 name_taken`. |
| `PATCH /api/games/:id/table/expedition/scenes/:sid` [0.5.5] | gm | any of `{mapx,mapy,prepared}` | the view. Where the scene sits on the expedition map (0 to 4000), and "Save scene" (`prepared`), allowed at any time. |
| `POST /api/games/:id/table/expedition/links` [0.5.5] | gm | `{from, to?\|newName?, via:"zone"\|"prop", both?}` | the view and `made` (the scene linked to). Makes a load zone or a prop that leads to `to` in the scene `from`, in the middle of its map and marked `unplaced`; `newName` makes a new scene and links it; `both` makes the way back too. |
| `PATCH /api/games/:id/table/expedition/zones/:zid` [0.5.5] | gm | `{sceneId, x?,y?,w?,h?, to?, label?}` | `{zone}`. Moves, sizes, renames or re-aims a load zone; moving it clears `unplaced`. `400` when `to` is its own scene. |
| `GET /api/games/:id/table/expedition/preview/:sid` [0.5.5] | gm | `?as=<a seated character's id>` (left out: a player with no token) | `{scene, as, hasToken}`. The scene tester: the scene exactly as that seat would be sent it, with fog, darkness, hidden things and cover applied. |
| `POST /api/games/:id/table/expedition/load` [0.5.5] | gm | `{expeditionId}` one of the GM's own | the view. Makes it the active expedition. What was active is saved first. Scenes that are live stay live (`carried`) until the GM takes a scene of the new expedition live; the rest of the old scenes leave the table. `409` when it is already active. |
| `GET /api/expeditions` [0.5.5] | user | | `{mine:[{id,name,vis,scenes,updatedAt,mine:true}], friends:[{...,mine:false,owner}]}`. Your saved expeditions, and those your friends share. The scenes themselves are not sent. |
| `PATCH /api/expeditions/:id` [0.5.5] | owner | `{name?, vis?:"private"\|"friends"}` | `{expedition}` |
| `DELETE /api/expeditions/:id` [0.5.5] | owner | | `{ok:true}`. A table running it keeps its working scenes. |
| `POST /api/expeditions/:id/copy` [0.5.5] | owner or a friend it is shared with | | `{expedition}`: a new private expedition of yours. |
| `GET /api/games/:id/table/my-layout` [0.4] | member/spectator | | `{layout:{panels,preset,lock}\|null}` your own arrangement at this table (also `myLayout` in the snapshot) |
| `PUT /api/games/:id/table/my-layout` [0.4] | member/spectator | `{layout:{panels:Panels, preset?:'default'\|'combat'\|'minimal'\|'custom', lock?:bool}}` up to 6000 bytes. Panels = `{<panel>:{open?,min?,pin?:bool, x?,y?:-4000..8000, w?:40..8000, h?:30..8000, ax?:'l'\|'r', ay?:'t'\|'b'}}` for panel in tools, order, chat, quick, units, gm, sheet, party, scenes, zoom, comp, journal, gmj, rules; unknown panel or key 400 | `{layout}` |
| `DELETE /api/games/:id/table/my-layout` [0.4] | member/spectator | | `{ok:true}`: back to the GM's starting layout |
| `GET /table/events` | member/spectator | `Last-Event-ID` header optional | SSE stream, see 12.1. Also reachable as `GET /api/games/:id/events` (the same stream, for the game room), which works while the session is off |
| `GET /api/games/:id/events` | member/spectator | `Last-Event-ID` header optional | the same SSE stream under a lighter name for the game room; works with the session off |
| `POST /table/scenes` | gm | `{name, theme?, overlay?, ft?, cell?, cols?, rows?, spawn?:{x,y}}` (only `name` is required; `cols` and `rows` are whole numbers 6 to 160, default 32 and 20) [0.3.2] | `{scene}` (carries `cols`, `rows`; `fog` is `cols x rows` characters) |
| `PATCH /table/scenes/:sid` | gm | `{name?,theme?,overlay?,ft?,cell?,cols?,rows?,spawn?,bgAssetId?}` | `{scene}`. Changing `cols`, `rows` or `cell` [0.3.2] happens in one step: fog keeps its top-left shape (new cells are clear), the spawn point and every token beyond the new edge are pulled onto it, and each seat is sent its own fresh view. Since 0.5.3 also `light:{on?,place?:"surface"\|"enclosed",sky?:"day"\|"night"\|"moon"\|"full"}` (dynamic lighting; a partial object changes only what it names). A scene is dark when `on` and it is enclosed, or on the surface under any sky but Day. In a dark scene a player is sent an NPC token or a prop only when it stands in light (any token's `light.ft`, or a prop's `light`, hidden ones not counted), within the viewer's own darkvision, within their nightvision when there is weak light (Low Moonlight or Full Moon on the surface, or any light burning), or within what the sky gives every character (Night 0 ft, Low Moonlight 30 ft, Full Moon 90 ft; nothing indoors); party tokens are always sent. Sight from the character's own abilities and breakthroughs (`VISION_ABILITIES` in `public/js/rules/lighting.js`) is added by the server. With `on`, by day too, a prop marked `blocksSight` (cover, smoke) hides from a player what lies beyond it on the straight line from their token, and stops light the same way. Every scene carries `light`. |
| `POST /table/scenes/:sid/duplicate` | gm | | `{scene}` a copy (NPC tokens only, same map size) |
| `DELETE /table/scenes/:sid` | gm | | `{ok}` (`409` while the scene is live) |
| `PUT /table/scenes/:sid/fog` | gm | `{cells:[bool x (cols x rows)]}` or `{op:"all",value:bool}` or `{op:"set",cells:[[x,y]...],value:bool}` | `{ok}` |
| `POST /table/scenes/:sid/marks` | gm/player | `{kind,pts?|a,b,w?,cap?}` | `{mark}` (`by` is the display name). 0.4.0: 403 `drawing_off` for players when the GM's Table rule draw is off |
| `DELETE /table/scenes/:sid/marks/:mid` | gm or author | | |
| `DELETE /table/scenes/:sid/marks` | gm | clear the board | |
| `POST /table/scenes/:sid/zones` | gm | `{x,y,w,h,to,label}` | `{zone}` |
| `DELETE /table/scenes/:sid/zones/:zid` | gm | | `{ok}` |
| `POST /table/scenes/:sid/saves` | gm | `{name}` snapshot of NPC tokens, fog and marks | `{save}` |
| `POST /table/scenes/:sid/saves/:vid/restore` | gm | | restores it; player tokens stay where they are, an auto-save is taken first, NPC tokens get new ids |
| `DELETE /table/scenes/:sid/saves/:vid` | gm | | `{ok}` |
| `POST /table/live` | gm | `{action:"golive",sceneId,replace?}` / `{action:"split",sceneId}` / `{action:"recombine",keep}` | `{live,split,epoch}`. At most two live scenes (with two live, `golive` must name which to `replace`). Split and recombine bump `epoch`; chat history of the old epoch stays under History. Players standing in a scene that stops being live follow into the new or kept scene (at its spawn point after `golive`). The `live` event carries ids only: refetch `GET /table`. Since 0.5.4 `{action:"master",sceneId}` names which live scene is the master (it must be live); every answer, the `live` event and the snapshot carry `master`. Recombining keeps the master as the master. |
| `POST /table/scenes/:sid/tokens` | gm (player: own character token once) | `{name,x,y,r?,color?,npc?,hidden?,hp?,max?,characterId?,assetId?,group?,entryId?}`. `entryId` (GM only, 0.5.0): a monster or NPC entry this table can use (homebrew the GM can see, or a staff-approved `ap:` entry); the server copies its hit points, Mana/AP/RP pools, token size and actions onto the token. | `{token}`; the GM's copy carries `entry:{ref,kind,name,pool,actions}`, which players are never sent Since 0.5.3 the GM may also send `lightFt` (0 to 600, or null for "what the character has equipped"), `lightOn`, `darkvision`, `nightvision` (0 to 600). Since 0.5.7 `entryId` may be any monster or NPC in the compendium, from the official source as well as staff-approved, or a homebrew entry this table may use. The same holds for `entryId` on `POST .../scenes/:sid/props`. |
| `PATCH /table/tokens/:tid` | gm any; player: own token `x,y` only | `{x?,y?,name?,hidden?,hp?,max?,init?,ib?,status?,group?}` | `{token}`. A token entering a load zone emits `zone_prompt` to the GM. Moves are blocked while the session is paused (409 `session_not_live`). Since 0.5.3 GM only: `lightFt` (null: use equipped items), `lightOn`, `darkvision`, `nightvision`; `403` for a player. A token carries `light:{ft}` for everyone when it is lit (the GM also gets `set`, `on`, `from`), and `vis:{dark,night,set}` for the GM and the token's own player only. In a dark scene a token change re-sends the scene (`scene` event, `kind:"light"`) so each viewer gets what they now see. |
| `DELETE /table/tokens/:tid` | gm | NPC tokens only | |
| `POST /table/tokens/:tid/send` | gm | `{sceneId}` | places at the scene's arrival point offset; players only to a live scene |
| `POST /table/scenes/:sid/groups` | gm | `{name,tokenIds:[2 or more]}` | `{group}` linked tokens share one initiative |
| `DELETE /table/scenes/:sid/groups/:gid` | gm | | `{ok}` |
| `GET /table/scenes/:sid/initiative` | member/spectator | | `{on,round,turn,order:[{id,name,init,group,hidden,current}]}` hidden units omitted for players |
| `POST /table/scenes/:sid/initiative/roll` | gm | | server rolls 1d4 + each initiative bonus (groups together); turn=0, round=1 |
| `POST /table/scenes/:sid/initiative/next` | gm | | advances `turn`; wrapping past the last unit increments `round` |
| `POST /table/scenes/:sid/initiative/prev` | gm | | goes back; wrapping before the first unit decrements `round` |
| `GET /table/chat` | member/spectator | `?epoch=&sceneId=&after=<seq>&limit=` | `{messages:[Message]}` filtered for you |
| `POST /table/chat` | member (not spectator) | `{text, scene?}`; server parses `/w name text` and `/r 2d6+3` | `{message}` |
| `POST /table/roll` | member (not spectator) | `{formula,label?,hidden?}` (`hidden` GM only) | `{message}` |
| `POST /table/reveal/:mid` | gm | | reveals a hidden roll to everyone |
| `POST /table/abilities/use` | player (own) / gm | `{characterId,abilityId,picks?:{ap:true,...},hidden?,twoHanded?}` | `{message,resources}` costs are deducted server-side; `409 conflict` (`insufficient`) for a player lacking a resource (GM may pass `allowShort:true`). The basic moves (light, heavy, double, precise, dodge, block, save, init) are worked out from the character's current stats and equipped items at the moment of use; `twoHanded:true` makes Heavy and Double Heavy roll the Two-Handed damage; Double Heavy posts two accuracy and two damage rolls for 4 AP |
| `POST /table/ping` | gm | `{characterId,abilityId?|skill?}` | ping message to that player only |
| `PATCH /table/characters/:cid/resources` | owner or gm | `{hp?:{cur?,max?},mana?,rp?,ap?,shield?}` | typed edit; announced in chat |
| `POST /table/characters/:cid/resources/adjust` | owner or gm | `{key,delta,why?}` | |
| `PATCH /table/characters/:cid/stats` | owner or gm | `{group:"main"\|"sub"\|"derived",key,value}` | announced in chat |
| `PATCH /table/characters/:cid/equip` | owner or gm | `{index, equip?, as?}` | `{inv, block}` marks an item Equipped and sets what it counts as (any official equipment name); one armor and one shield at a time, other equipment has no limit; `400` for an unknown name or an item that is not official equipment; `403` to change what an item counts as once the GM has set mods on it. Mods are not set here Since 0.5.3 an item that casts light or gives sight in the dark (Torch, Northi Lantern, an item with `light`, the vision items in `public/js/rules/lighting.js`) can be equipped too, and in a dark scene the change re-sends the scene. |
| `PATCH /table/characters/:cid/mods` | gm | `{index, mods:[name]}` | `{inv, block}` sets the active mods of an item a character carries (replaces the list; `[]` clears it); every name must be a mod the rulebook lists for that item or a universal mod that fits it, else `400` |
| `POST /table/characters/:cid/items` | gm | `{item, mods?:[name], qty?}` | `{inv, block}` the GM's shop: sends an official item (by its official name) with the chosen active mods into a character's items; `404` for an unknown item, `400` for a mod that does not fit; announced in chat; nothing is charged |
| `POST /table/characters/:cid/items/addition` [0.3.6] | gm | `{source:"compendium"\|"homebrew", id}` | `{inv}`. Sends one staff-approved or homebrew piece of Equipment; the id must be on the side named, and homebrew must be visible to the GM. The inventory item carries `source` (`official` or `homebrew`) and `ref`. |
| `PATCH /table/characters/:cid/armor` | owner or gm | `{value}` | `{armor}` the typed extra Block value (0 to 99) added on top of the equipped items |
| `POST /table/loot` | gm | `{items:[{name,burden}]}` | posts a loot message |
| `POST /table/loot/generate` | gm | | sample items (marked `sample:true`) until the rulebook generator data exists |
| `POST /table/loot/:mid/take/:idx` | player | | first request wins (409 `already_taken`); adds to the character inventory |
| `POST /table/loot/:mid/untake/:idx` | gm | | returns the item to the list |
| `POST /table/characters/:cid/give` | owner | `{itemIndex,toCharacterId}` | trade between players. 0.4.0: 403 `trade_off` for players when the GM's Table rule trade is off |
| `POST /table/new-turn` | owner | `{characterId}` | restores AP to max |

### 12.1 SSE

`GET /api/games/:id/table/events` (alias `GET /api/games/:id/events`) -> `Content-Type: text/event-stream`, `Cache-Control: no-cache`. Each event is `id: <n>`, `event: <type>`, `data: <json>`; a comment heartbeat `: ping` every 20 s. Members and spectators may open it from the game room at any time (also with the session off). A user can hold at most 8 streams (pop-out windows, reloads): opening a ninth closes the oldest. Outsiders get 404, guests 401.
First event: `hello` `{role,userId,session,epoch,seq}` (`role` is gm, player or spectator). A connection that sends `Last-Event-ID` also gets `resync` `{reason:"reconnect",seq}` right after: refetch `GET /table` and the chat after your last `seq`.

| Event | Payload | Who gets it |
|---|---|---|
| `message` | a Message, already filtered | everyone who may read it (whispers and pings: the two people; hidden rolls: the GM; per-scene chat while split: that scene's players and the GM) |
| `reveal` | `{id}` | everyone (a hidden roll was revealed; refetch the message) |
| `session` | `{session}` | all members and spectators |
| `live` | `{live,split,epoch}` | all; ids only, refetch `GET /table` |
| `scene` | `{kind:"meta"\|"fog"\|"marks"\|"saves"\|"zones"\|..., sceneId, scene?}` | each recipient in the form they may see. A `scene` object replaces the stored scene wholesale. `zones` events go to the GM only |
| `token` | `{sceneId,token}` or `{sceneId,removed:tokenId}` | each recipient only if they may see the token now; a removal only to those who could see it before, so a hidden token's id never reaches a player |
| `initiative` | `{sceneId,on,round,turn,order}` | all (hidden units omitted for players) |
| `character` | `{characterId, resources\|stats\|inv\|award\|arc ...}` | the owner and the GM get the full change; other players only the public part (name, line, HP); spectators the public part |
| `ping` | `{characterId,text,skill,abilityId}` | the GM and the target player |
| `zone_prompt` | `{zone,tokenId,sceneId}` | GM only (a token entered a load zone) |
| `member` | `{gameId}` or `{kind}` | members and spectators: a join, leave, ready, character or save change, or session zero changed. Refetch `GET /api/games/:id/members` |
| `game` | `{gameId}` | game settings changed |
| `board`, `journal`, `handout`, `safety` | `{gameId}` / `{kind:"party",rev}` / `{id,reveal,handout?\|removed}` / `{id,anonymous,kind}` | board: members; journal: players; handout: the GM always, players only once revealed; safety: GM only |

Privacy is applied once, when the event is built, per recipient: the same rules produce the REST bodies and the SSE payloads, and a payload a recipient may not see is never serialised for them.

### 12.2 Roll bodies and dice

All dice are rolled on the server (`crypto.randomInt`). `POST /table/roll` accepts exactly `{formula, label?, hidden?}`; extra keys such as `total`, `result`, `role` or `from` are `400 validation_failed`. `hidden:true` is GM only (403 for anyone else). The response `message.roll` carries the canonical formula (`d20 + 3` becomes `1d20+3`), every die face and the total. Grammar and limits: see 1.3. A formula the grammar cannot evaluate exactly as written is rejected, never adjusted.

## 13. Search order of precedence, misc

- `GET /api/health` is the only endpoint a monitor should hit.
- Test seats: a request with the header `X-Test-Seat: <token>` (or `?seat=<token>` on an event stream) acts as that disposable seat account, but only alongside the test operator's own session cookie. An unknown or ended seat answers 401. Seats get `403 test_seat` on any change to staff or site data, sign-in or account settings, the community feed, or a game outside their fixtures. See `docs/TEST-MODE.md`.
- Environment: `LYRIANVTT_TEST_MODE=1` turns Dev Tools test mode on (never in production; needs dev sign-in), `LYRIANVTT_TEST_OPERATOR` names the dev sign-in that may use it (default `Kode`). `PORT` (8787), `DATA_DIR` (database folder, created if missing) or `LYRIANVTT_DB` (exact file), `LYRIANVTT_HOST` (loopback only), `LYRIANVTT_DEV_AUTH` (`0`/`1`; on locally, off when `NODE_ENV=production` unless `1`), `LYRIANVTT_RATE_LIMIT=off` (or `LVTT_RATE_LIMIT=off`: switches the general limiter off for load runs; join-by-code guessing, account deletion and a few other security limits stay on), `LYRIANVTT_SECURE_COOKIE=1`, `LYRIANVTT_LOG_REQUESTS`, `LYRIANVTT_SECRET` (key for the stored connection credential; otherwise a random 0600 key file `<database>.key` is created next to the database).
- Static files: everything else is served from `public/` (SPA fallback to `index.html` for non-file paths that do not start with `/api`).
- Security headers on every response: CSP `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Permissions-Policy`.

## Changelog

- 0.1.0: initial contract (this document).
- 0.1.1 (implementation of v0.1 complete, 82 tests): `joinBlockedReason` gains `"signin"`; error codes added (`bad_csrf`, `no_draft`, `game_closed`, `friends_only`, `spectate_off`, `gm_cannot_leave`, `bad_transition`, `no_character`, `save_pending`, `limit_reached`); `429 rate_limited` now live with `Retry-After`; `405` sends `Allow`; layout ids are free-form strings (not validated against `doc.tiles`), map keys limited to `[A-Za-z0-9_:-]{1,60}`; `SlotImage` shape documented; `POST /api/dev/sample-character`; `GET /api/staff/audit` is the audit path.
- 0.2.1 (character builder): `GET /api/reference/builder`, `POST /api/builder/check`, `GET/PUT/DELETE /api/builder/draft`, `POST /api/characters/build`; migrations 5 (`builder_drafts`) and 6 (nine builder art slots); `/create` is open to guests (they can build and download an `.aschar`, saving needs sign-in).
- 0.2.0 (v0.2 implementation: 150 API tests): table API and SSE (section 12, including `GET/PUT /table-layout`, the `/api/games/:id/events` alias, `epoch`, filtering per recipient), strict server-side dice (1.3, 12.2), game-room content (section 6: board, journals, polls, calendar, recaps, handouts, campaign, session zero, safety signal with `kind`, safety notes, prep, awards for the whole table, `arc`, level-requests), `GET /api/me/next`, onboarding checklist, search groups, level-up and spend-ip (with GM approval), account export/clear/delete, homebrew, submissions with trusted GMs, compendium used and region tags, content records (draft vs published), roll-outs, the connection adapter (simulated and official placeholder, sealed credential), templates and apply-template, staff games and `queue/next`. Changed from 0.1: `GET /api/games/:id/events` is now the SSE alias (the calendar list is `/calendar`); notifications carry `href` and `ref`; `Me.prefs` gains `flow, tableLayout, motion, railLabels, shortcuts, popout`; `Me.onboarding` still has only `disp, safe`; `GET /api/pages` gives staff `draftBy`/`draftAt`; Game listing has `readyCount` and `last`; the scene `fog` is a 640-character string; Message `kind` replaces the old `type` names (`talk, roll, whisper, ping, loot, system`); a player with no character may pick one during a live session (`saveMode:"new"`). New error codes: `spectator_read_only`, `insufficient`, `poll_closed`, `not_available` (409).
- 0.2.13 (operations): no endpoint changes. The big read-only lists above gain `ETag`/`304` and gzip (section 1, Cache). The server answers `421` before anything else when the `Host` is not its own (since 0.2.12).
- 0.4.0 (staff area): three staff roles (`editor` access label); reports gain `Chat`, a target account, an attached chat copy, priority, escalation, outcome and notes; warnings; timed restrictions with a reason, ending on their own; account search and moderation records; the six moderation tools (word filter, picture check, watchlist, public table sweep, appeals, spam guard); entry review asks for changes and checks for duplicates; the content edit log; the site announcement queue. The roster no longer creates accounts. Migration 14.
