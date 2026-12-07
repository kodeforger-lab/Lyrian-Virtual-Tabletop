# Buttons and symbols: the owner's rule

**Rule (owner, Sun 2026-11-22, second message 20:46).** The app uses the original design's buttons: round, gold-ringed, a drawn symbol, the name shown
on hover and spoken to screen readers (style A of the five presented). Any worded button gets a symbol unless the words are the only way to say it.
Those few stay plain text pills and are listed below with the reason. Only the app is changed; the old prototypes are retired.
**Before any new button style, symbol, emoji or text glyph is added, five visual styles are presented and one is approved.**

`tests/qa/buttons.test.mjs` enforces this: it fails on a symbol that is not listed here, on an icon(...) that names no symbol, on a round button
without a name, on a worded button that is not on the list below, and on an emoji, arrow, star or check mark typed into the source.

## The look (style A, original rings)

- Round, 1.5px gold-toned ring on the dark surface; the symbol is gold line work (angular, 1.5 stroke, mitred joins, square caps, one small filled diamond at most).
- Sizes: 42px on the table rail, 38px normal, 32px small (`sm`), 28px for window headers and steppers (`xs`). 44px on touch.
- Gold fill = the main action of the group (`gold`); red ring = destructive (`danger`); pressed = gold fill; an open window or chat = teal ring.
- The name appears on hover and on keyboard focus (`data-tip`, drawn by `public/js/tips.js`), on a long press on touch, and is always the accessible name (`aria-label`).
- Where a word is needed it is a plain pill, as in the original design. Status marks (Not met, Met, Mastered, locked) put a symbol in front of the words.

## Approved symbols

All of them live in `public/js/symbols.js`. The first group is the original table set from the approved design; the rest were drawn in the same
language and shown on the owner's styles sheet (version 1, 2026-11-22) before they were installed.

approved-symbols: addtoken, alignc, alignl, alignr, audio, autoalign, back, band, breakabove, character, chat, check, claim, close, collapse, compendium, connect, copy, dice, download, draw, duplicate, earlier, edit, enter, eraser, expand, expertise, fit, fog, footer, fullscreen, fwd, gm, gmjournal, grant, gridguides, guide, hide, inspector, journal, later, layers, layout, letter, levelup, line, link, live, locate, locked, mastered, measure, mediaslots, menu, merge, met, minus, move, narrower, newversion, newwindow, next, order, pagesadd, pause, pin, play, plus, prev, publish, redo, refresh, reply, report, reset, retire, reveal, roll, rulebook, save, scenes, schedule, send, settings, shorter, signin, signout, sitelinks, split, stop, taller, tokens, trash, undo, unlock, unmet, unpin, wider, windows, zone, zoomin, zoomout

0.4.0 (2026-12-01): dice is the d20 in style C Faceted and settings the outline cog, both chosen by the owner. rulebook (a tome with a
winged sword) is provisional: it stands in for the Angel Swords logo until the owner sends the logo file, and five versions go to the owner first.

0.5.1 (2026-12-02): layers, pagesadd, gridguides, inspector, band, mediaslots, sitelinks and footer are the eight toolbar and layer symbols drawn on the owner's own web editor board ("Forge Grimoire A + C"), redrawn to this set's line rules.

Original table set: move, measure, draw, eraser, fog, character, gm, compendium, tokens, scenes, audio, journal, gmjournal, chat, letter, trash, order.
Original but not in the app yet (these are features, not symbols): measure, compendium, tokens, scenes (as a panel), audio, journal, gmjournal, and the 29 status symbols of the original table design.

## Site icons

The one approved site symbol is the signed-in person mark in the top bar. The others were installed before the rule and wait for the owner's sign-off.

approved-site-icons: person

pending-site-icons: search, bell, menu, close, sound, chev, home, games, characters, rulebook, compendium, homebrew, friends, help, account, staff, play

## Buttons that stay words, and why

95 buttons. Everything else in the app is a symbol button. Menu rows (the account menu), tabs, filters, chips, option cards, links that name a place
(Go home, Find a table, Account page) and the dice and ability names are not buttons that carry an action word, so they are not on this list.

text-button: builder/views.js#more | carries a live cost or count (EXP, IP, how many more)
text-button: builder/views.js#cunlock | carries a live cost or count (EXP, IP, how many more)
text-button: builder/views.js#clevel | carries a live cost or count (EXP, IP, how many more)
text-button: builder/views.js#cdown | carries a live cost or count (EXP, IP, how many more)
text-button: builder/views.js#more | carries a live cost or count (EXP, IP, how many more)
text-button: components.js#enter | the label is a state, a filter, a number or a confirm answer decided at run time
text-button: components.js#spectate | the label is a state, a filter, a number or a confirm answer decided at run time
text-button: components.js#menu | sign-in and account linking: the provider or the account is named in the words
text-button: next.js#menu | the label is a state, a filter, a number or a confirm answer decided at run time
text-button: next.js#toinv | the label is a state, a filter, a number or a confirm answer decided at run time
text-button: pages/account.js#signoutothers | sign-in and account linking: the provider or the account is named in the words
text-button: pages/account.js#Link Patreon | sign-in and account linking: the provider or the account is named in the words
text-button: pages/account.js#export | account-level data action on a card with no other words; the exact words matter before it is pressed
text-button: pages/account.js#clear | account-level data action on a card with no other words; the exact words matter before it is pressed
text-button: pages/account.js#delete | account-level data action on a card with no other words; the exact words matter before it is pressed
text-button: pages/compendium.js#ctype | the label is a state, a filter, a number or a confirm answer decided at run time
text-button: pages/compendium.js#other | v0.4.7: the three kinds of site suggestion in the submit chooser; the kind's name is the choice
text-button: pages/compendium.js#close | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: pages/home.js#menu | sign-in and account linking: the provider or the account is named in the words
text-button: pages/invite.js#menu | sign-in and account linking: the provider or the account is named in the words
text-button: pages/room.js#${es.act || 'none'} | the label is a state, a filter, a number or a confirm answer decided at run time
text-button: pages/room.js#rm-char | removes someone's character from the table: a consequential action next to a name, the words must be on it
text-button: pages/room.js#leave | leaves the table: a consequential action, the words must be on it
text-button: pages/room.js#save-ok | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: pages/room.js#save-no | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: pages/room.js#pause-dlg | table safety signal: must read unmistakably, never an unnamed symbol
text-button: pages/room.js#arc | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: pages/room.js#lv-mode | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: pages/room.js#close | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: pages/room.js#lv | the label is a state, a filter, a number or a confirm answer decided at run time
text-button: pages/setup.js#rotate | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: pages/sheet.js#spendip | carries a live cost or count (EXP, IP, how many more)
text-button: pages/account.js#${u.nameSignIn ? 'Change password' : 'Set password'} | sign-in and account linking: the words say which of the two it does
text-button: pages/account.js#link | sign-in and account linking: the provider or the account is named in the words
text-button: pages/account.js#unlink | sign-in and account linking: the provider or the account is named in the words
text-button: pages/account.js#Make this account the Admin | a rare consequential action: gives this account full control of the site
text-button: pages/signin.js#${isNew ? 'Create my account' : isReset ? 'Set my new password' : 'Sign in'} | sign-in and account linking: the words say which of the two it does
text-button: pages/signin.js#Sign in as this name | sign-in and account linking: the provider or the account is named in the words
text-button: shell.js#mute | the label is a state, a filter, a number or a confirm answer decided at run time
text-button: shell.js#Sign in for testing | sign-in and account linking: the provider or the account is named in the words
text-button: staff/editor.js#sload | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: staff/editor.js#sover | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: staff/editor.js#nudge | the label is a state, a filter, a number or a confirm answer decided at run time
text-button: staff/editor.js#nudge | the label is a state, a filter, a number or a confirm answer decided at run time
text-button: staff/publish.js#rodec | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: staff/publish.js#rodec | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: table/panels.js#mapmatch | names a one-press action on the map picture that no symbol says clearly
text-button: pages/friends.js#menu | sign-in and account linking: the provider or the account is named in the words
text-button: pages/homebrew.js#menu | sign-in and account linking: the provider or the account is named in the words
text-button: death.js#Confirm death | the one irreversible action in the app: it must be spelled out, never a symbol
text-button: death.js#close | the safe way out of the death dialog says exactly what it does
text-button: pages/room.js#die | irreversible: spelled out, never a symbol
text-button: pages/sheet.js#die | irreversible: spelled out, never a symbol
text-button: pages/sheet.js#unplace | no symbol says "take this character off the world map"
text-button: pages/worldmap.js#wmedit | staff-only switch between viewing and editing the maps
text-button: pages/worldmap.js#wmnoart | staff-only: removes a map picture
text-button: pages/account.js#Send appeal | from the staff area package (0.4.3): sends the player's one appeal; the words are the action
text-button: staff/moderate.js#pick | from the staff area package (0.4.3): a related report's number and status; the words are the link
text-button: staff/editor.js#askback | v0.4.4: "Send back" for an Admin, "Withdraw the request" for the editor who asked; the words are the choice (approved by the owner, Wed 2026-12-02)
text-button: staff/editor.js#Ask an Admin to publish | v0.4.4: a Web Page Editor's stand-in for Publish; a symbol would read as publishing (approved by the owner, Wed 2026-12-02)
text-button: table/books.js#place | v0.4.6: "Place a token" on the GM's entry card; it says what will happen (a hidden token in the middle of the scene)
text-button: table/books.js#placeprop | the GM's control on a prop's (or map-ready equipment's) card at the table; it says where the copy goes, which no symbol does yet (awaiting the owner's look, K-30)
text-button: table/books.js#close | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: tiles2.js#t2embed | from the web editor package (0.4.2): names which outside site will load; nothing loads until it is pressed
text-button: tiles2.js#t2exload | from the web editor package (0.4.2): says what loading a premade exposition does (a hidden handout)
text-button: tiles2.js#t2roll | from the web editor package (0.4.2): the button's words are the move being rolled
text-button: tiles2.js#t2spectate | from the web editor package (0.4.2): "Watch" or "Ask to watch" is the choice
text-button: tiles2.js#t2vote | from the web editor package (0.4.2): the button's words are the poll option
text-button: pages/worldmap.js#wmfogall | staff-only: covers or reveals a whole map; the words are the choice
text-button: pages/worldmap.js#wmmine | the owner's wording: "Re-share / Move Here" on a player's own entry
text-button: pages/worldmap.js#reshare | the owner's wording: shares the same place again
text-button: pages/worldmap.js#Move Here | the owner's wording: moves the character to the map being looked at
text-button: pages/worldmap.js#wmplace | "Drop a sighting" and its "Cancel": the words say what the next click on the map will do
text-button: pages/worldmap.js#wmsheet | the phone's "Layers" switch, beside "Drop a sighting"; shown on the owner's design draft C
text-button: pages/worldmap.js#wmsel | carries a live name: "Open <town>" on an NPC's card
text-button: pages/worldmap.js#wmmovehere | carries a live name: "Move <character> here"
text-button: pages/worldmap.js#wmsightvote | the owner's wording: "It is no longer there" and "Take back my vote"
text-button: pages/worldmap.js#wmsightdel | a rare consequential action: removes a sighting for everyone
text-button: pages/worldmap.js#Drop it here | a choice between two outcomes: drops the sighting or closes without dropping
text-button: pages/worldmap.js#close | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: pages/sheet.js#reshare | shares the same place again from the sheet; no symbol says that
text-button: homebrewstudio.js#hbkind | a row of six choices; each word is the kind's name
text-button: table/settings.js#tpreset | the label is a state, a filter, a number or a confirm answer decided at run time: the Default, Combat and Minimal layout choices
text-button: table/units.js#unitgroup | two rolls for a whole group side by side ("Attack, all" and "Damage, all"): the words are what tell them apart
text-button: table/view.js#use | the label is the name of the thing (a die, an ability, a person)
text-button: table/panels.js#use | the label is the name of the thing (a die, an ability, a person): the six basic moves on the quick action bar, each with its cost
text-button: table/view.js#keephere | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: table/planner.js#psave | the owner asked for these words on it ("just save scene"): it marks the scene prepared
text-button: table/dialogs.js#close | a choice between two outcomes, or a rare consequential action: the words are the choice
text-button: table/dialogs.js#go | the label is the name of the thing (a die, an ability, a person)
text-button: table/main.js#Use ${a.name} | the label is the name of the thing (a die, an ability, a person)
text-button: ui.js#close | the label is a state, a filter, a number or a confirm answer decided at run time
text-button: ui.js#yes | the label is a state, a filter, a number or a confirm answer decided at run time
text-button: homebrewstudio.js#hbrandstats | two buttons sit side by side in the same form and do different things; the words tell Random stats from Random abilities (v0.5.16, on the owner's word)
text-button: homebrewstudio.js#hbrandabil | as hbrandstats

## How a new button gets in

1. Say what the button does and where it sits.
2. Look for an approved symbol that already means it (`public/js/symbols.js`) and use it with its name: `<button class="ib sm" ${named('Save')}>${icon('save')}</button>`.
3. If none fits, draw one in the same language and show it to the owner on five styles (`docs/ux/build-button-styles.mjs` makes the sheet). The pick is written below.
4. Only then add the symbol and its name to the approved list above.
5. If the words really are the only way to say it, add the button to the list above with the reason.

## Approved styles

- Style A, original rings: approved by the owner, Sun 2026-11-22 20:46, for every button group (table tools, zoom, windows, builder steps, status marks, everything else).


## Window resize corner (0.3.12)
The small gold mark in the bottom-right corner of a table window is a drag handle, not a symbol button: it has no symbol, only the corner mark shown in the Open Map panel frames. It is a `<button>` so it can take the keyboard (arrow keys resize) and has the spoken name "Resize <window>: drag, or use the arrow keys". The window's other edges and corners resize too, with no visible mark.
