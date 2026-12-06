# Web editor tiles (v0.3.11)

Every tile staff can place with the web editor's Add tile drawer. Generated from `public/js/tiles.js` and `public/js/tiles2.js`.
"Width" is where a new tile starts on the 12-column grid. "Settings" are the fields its form shows (see the tile settings row in
`docs/API.md`). Staff tiles are offered only on the Staff area page. **New** marks the 40 tiles added in v0.3.11.

## Content

| Tile | Type key | Width | Settings | What it does |
|---|---|---|---|---|
| Text | `text` | 6 | body | A heading and a paragraph. For notices, rules and intros. |
| Steps | `steps` | 12 | items | A numbered how-it-works list. One step per line: Title \| Detail. |
| Link list | `links` | 6 | items | Buttons to other pages or the official sites. One per line: Label \| Link \| Note. |
| FAQ | `faq` | 6 | items | Questions that open to answers. One per line: Question \| Answer. |
| News and updates | `news` | 6 | items | What is new. One per line: Date \| Title \| Detail. |
| Call to action | `cta` | 6 | body, items | A short message with buttons. Buttons, one per line: Label \| Link. |
| Spotlight | `spotlight` | 6 | body, items | A featured game, creation or notice with a placeholder image slot. Items: Label \| Link. |
| Compendium highlights | `compendium` | 6 | items | Featured monsters by name, one per line. Links go to the compendium. |

## Layout and media

| Tile | Type key | Width | Settings | What it does |
|---|---|---|---|---|
| Hero banner **New** | `hero` | 12 | asset, body, items | Full-width art with a heading, a line and up to two buttons. For the top of a page. |
| Picture and text **New** | `split` | 12 | asset, line, body, items, flag | A picture on one side, text on the other. Flip sides with one switch. |
| Gallery **New** | `gallery` | 12 | items | A grid of pictures, each opening full size. Captions are optional. |
| Video **New** | `video` | 8 | url, asset, line | A trailer or how-to video from YouTube or Vimeo. Nothing loads from them until someone presses play. |
| Feature grid **New** | `features` | 12 | items | Two to six points, each with a Lyrian symbol, a title and a line. |
| Divider **New** | `divider` | 12 | pick | An engraved rule between parts of a page. |
| Tabs **New** | `tabs` | 12 | items | Several panels in one spot, switched by tabs. Keeps long pages short. |
| On this page **New** | `toc` | 3 | (none) | Jump links built from the page’s section bands (or its tiles when it has none). |
| Callout **New** | `callout` | 12 | pick, body | An info, tip or warning box. Always shows a word and a symbol, never colour alone. |
| Columns **New** | `columns` | 12 | items | Two to four text columns side by side. They stack on phones. |
| Icon checklist **New** | `checklist` | 6 | items | Short points, each with a tick or a Lyrian symbol. Good for "what you get" lists. |
| Comparison table **New** | `table` | 12 | items | Rows and columns typed like a spreadsheet. The first line is the header. Scrolls sideways on phones. |
| Announcement bar **New** | `announce` | 12 | body, items, date | A slim notice strip. Visitors can close it, and it can end on a date. |
| Card slider **New** | `slider` | 12 | items | A sideways-scrolling row of cards, each with a picture, title and link. Swipe on phones. |
| Site search **New** | `sitesearch` | 6 | line | One search box across the rulebook, the compendium and the site’s pages. |
| Panorama **New** | `panorama` | 12 | asset, line | A very wide scenery picture that pans slowly. It stays still for anyone who turns on reduced motion. |
| Audio player **New** | `audio` | 6 | asset, line | Plays a soundtrack or ambience sample (MP3, Ogg or WAV). Never plays on its own. |
| Approved embed **New** | `embed` | 6 | url | A Twitch stream or a Discord server widget. Other sites cannot be embedded. |

## Lyrian

| Tile | Type key | Width | Settings | What it does |
|---|---|---|---|---|
| Lore quote **New** | `quote` | 8 | body, line | A large pull quote from the lore, with its source. |
| Rulebook excerpt **New** | `ruleexcerpt` | 6 | line | One rulebook section in its official words, never shortened, with a link to it in the rulebook. |
| World map preview **New** | `mappreview` | 6 | (none) | A view of the live world map, fog included, opening the full map. |
| Countdown **New** | `countdown` | 6 | date, line, body | Counts down to a release, event or rulebook update, then shows a message. |
| Timeline **New** | `timeline` | 12 | items | Points in order, each with a title and a line. For lore history or the site roadmap. |
| Community links **New** | `community` | 6 | items | Round symbol links to Discord, Patreon and the official sites. |
| Featured monster **New** | `monster` | 4 | pick | One monster with its tags. Leave the name blank and it changes every week. |
| Class showcase **New** | `classes` | 12 | items | Official classes, each opening its place in the rulebook. List names to show only some. |
| Region spotlight **New** | `region` | 6 | pick | A region’s lore and its place on the world map, with monsters known to live there. |
| Try a roll **New** | `tryroll` | 4 | (none) | Try the table’s basic attacks. The server rolls them, so the results are real. |
| Fallen memorial **New** | `memorial` | 6 | (none) | Fallen characters whose players chose to share their memorial. |
| Watch a live table **New** | `watch` | 6 | (none) | Public games in session that allow spectators, with a button to watch or ask to watch. |

## For players

| Tile | Type key | Width | Settings | What it does |
|---|---|---|---|---|
| Continue where you left off **New** | `continue` | 6 | (none) | The visitor’s last table, character and rulebook chapter, one click to go back. |
| Start a character **New** | `startchar` | 6 | body | Two ways in: build a new character, or import a file from the official builder. |
| Support the project **New** | `supportus` | 6 | body, items | Links the official Patreon and lists only what support really unlocks. |
| Rules glossary **New** | `glossary` | 6 | (none) | An A to Z of the official game terms in their official words, each with a way into the rulebook. |
| Onboarding **New** | `onboard` | 6 | (none) | A first-steps checklist for new accounts. It hides itself once every step is done. |

## Support

| Tile | Type key | Width | Settings | What it does |
|---|---|---|---|---|
| Support request form | `support` | 6 | body | Anyone can send staff a question, bug or feedback. Requests land in the staff Support tab. |
| Looking for group board | `lfg` | 6 | body | Players post that they want a game or want players. Staff can remove posts. |
| Session schedule | `schedule` | 6 | body | Next sessions for your games with Yes, Maybe, No. GMs and staff can add sessions. |
| Handouts shelf | `handouts` | 6 | body | Notes, maps and lore the GM shares with the table. GMs and staff can add. |

## Live data

| Tile | Type key | Width | Settings | What it does |
|---|---|---|---|---|
| Open tables now | `opentables` | 6 | (none) | Public games with seats open. Updates as games change. |
| My characters | `mychars` | 6 | (none) | Your saved characters with a link to open them. |
| Storage meter | `storage` | 6 | (none) | How much of your allowance is used. Banners are free and not counted. |
| Recent activity | `activity` | 6 | (none) | Your latest table posts, awards and notices. |
| Level-up ready | `levelup` | 6 | (none) | Characters with granted EXP or IP to spend. |

## Community and site

| Tile | Type key | Width | Settings | What it does |
|---|---|---|---|---|
| Poll **New** | `poll` | 4 | items, date | A quick vote, one per account. Results show after voting or when it closes. |
| Session recap **New** | `recap` | 6 | (none) | The GM’s summary of the last session of each of your games. Only that table’s members see it. |
| Premade expositions **New** | `expositions` | 6 | (none) | Expositions staff approved for new GMs. A GM can load one into a table as a hidden handout. |
| Homebrew showcase **New** | `hbshowcase` | 6 | (none) | Homebrew staff approved. Always labelled Homebrew and kept apart from official content. |
| Site status **New** | `status` | 12 | flag, pick, body, date | A maintenance or outage notice staff switch on. Shows nothing while the switch is off. |

## Staff

| Tile | Type key | Width | Settings | What it does |
|---|---|---|---|---|
| Staff: needs attention | `attention` | 6 | (none) | Open reports, submissions, alerts, roll-out decisions and support requests in one place. |
| Staff: page health | `pagehealth` | 6 | (none) | Which pages have unpublished drafts. |
| Staff: media slots | `mediahealth` | 6 | (none) | Which fixed image slots are still empty. |

## Accepted by the server but not drawn by the app

`prefs safety prep campaign handoutlib usedcount featured` are in `TILE_TYPES` from earlier versions and still have no renderer, so they
are not offered. Safety and Prep belong at the game table, not on public pages. Either build them or remove them from `TILE_TYPES` (WE-16).
