# Owner decisions for homebrew (Kode)

Made in the design session of 2026-12-02 unless a date says otherwise. Quotes are Kode's words. Where a decision changes something already built in v0.3.x, the change is named.

## Standing rules that already applied (unchanged)
- **2026-11-27:** "the homebrew content and compendium should always be separated for selection". Every picker keeps a Compendium list and a Homebrew list. They are never merged, filtered across or sorted together.
- **2026-11-22:** before any new button is installed, Kode chooses from 5 visual styles. Worded buttons get an icon unless text is needed.
- **2026-11-22:** use the original design symbols, not placeholders.
- The rulebook is never paraphrased. Homebrew text is the maker's own, and the app may write a homebrew stat line in rulebook style (see Class) because that line is not the rulebook.

## Marking
1. "anything homebrew is marked homebrew unless accepted by angel sword staff". The Homebrew badge stays on everything a player or GM makes until Angel Sword staff accept it. That includes an ancestry made under an official race, and items in a prop's contents.

## Race
2. A homebrew race may be **a new main race** or **an ancestry**. An ancestry may sit under an official main race (Chimera, Demon, Fae, Human, Youkai) or under the maker's own homebrew main race. The picker keeps those as two separate lists.
3. "ancestry have to follow main race stat bonuses". An ancestry's +1 main and +1 sub stat are locked to its main race's and cannot be edited on the ancestry. A Human parent keeps Human's "your choice".
4. *(assumption shown on the board, not contradicted)* An ancestry whose main race is homebrew is shared together with that race, and both go to staff together for review.

## Class
5. "class builder should have the same flow as the level up for the normal classes". It has 8 editable levels, plus "the preset stat bonus levels for selecting which stats would be gained when leveling that homebrew class". The track matches all 188 official classes: Lv1 key ability, Lv2 ability, Lv3 skill points, Lv4 ability, Lv5 Heart (+1 sub stat), Lv6 ability, Lv7 Soul (+1 main stat), Lv8 ultimate. The maker ticks which stats Heart and Soul offer. The kind of each level is fixed. *(Kode was asked whether Heart and Soul may move to other levels. No answer was given, so they stay fixed at 5 and 7, as in every official class.)*
6. Unlock cost follows tier (100, 200 or 300 EXP); each later level costs 100.

## NPC
7. "npc are of the player playable races and classes but may have created some npc special abilities". There is no "use a monster's stat block" option. That option was drafted and then removed.
8. "NPCs may have levels up to level 20 and multiple classes just like players". Each class can be 1 to 8, with 20 class levels in total.
9. "class abilities of NPCs will have to be automatically added just by setting the level of a class". Lowering a level removes them again.

## Images and tokens
10. Token art upload and token size sit at the top, beside the name, on Monster and NPC.
11. "for races, equipment, or classes an image maybe uploaded for the race and class but no token generation". Race, Class and Equipment take an image only.

## Abilities and vocabulary
12. "have a dropdown for rulebook required fill in ... like keywords if an official one from known list would like to be selected. otherwise user can type in one. i.e also ranges." Keywords, ranges, damage types and weapon groups are all pick-or-type fields.
13. "these homebrew abilities have to be understandable by the tabletops macro generator for the character sheet auto macros". Every ability saves a structured roll that compiles into the sheet's ability record (see SPEC section 6).

## Props
14. "need a homebrewed prop entities that will be placeable in the prop layer of the table top same as equipment that GMs may scatter onto the tabletop". This adds a Prop kind and a Props layer at the table. Equipment can also be scattered on that layer as a pickup.
15. "The container should give the loot to the chat where the player can choose to reveal what was inside to the party or take for themselves." Only the opener sees the contents. For each item they choose Take, or Show party (then the fastest click claims it). The GM always sees all of it.
16. "any containers that GMs select in the tabletop need to have whats editable inside during exploration planning still too". Each placed copy has its own contents, which the GM edits in the planner and in play. The template is never changed by that.
17. "build up types of props list". The list is 88 types in 13 categories (`data/prop-types.json`). Choosing a type fills in defaults, which the maker can change.

## Answers of 2026-12-02 (decision sheet D1 to D22)
The full table is in `docs/DECISION-SHEET.md`. The answers that change something:
- **D1a:** a custom keyword must carry a one-line meaning (as `checkAbility` already does).
- **D2b:** an ancestry may also sit under a homebrew main race **a friend shared** with the maker. The parent's stat pair is copied into the ancestry when it is saved, so the ancestry keeps working if the friend stops sharing. Sending it to staff asks the parent's owner to send the parent too.
- **D3a:** Heart and Soul stay fixed at levels 5 and 7.
- **D4b:** "Stay on 0.3.x". This work ships as **0.3.11** (a normal save raises the last number).
- **D5:** "all three in options list". Reach is a per-prop setting: 5ft (the default), 10ft or anywhere.
- **D6b:** no "GM approves first" option. "GMs are setting props up not players."
- **D16a:** the measure line also "changes color when crossing difficult terrain".
- **D17a:** the GM sets who can gather, and "may include required gathering tool in inventory of player".
- **D18b:** gathered materials go straight into the gatherer's inventory, with no Take or Show party step.
- Everything else is as recommended: D7a, D8a, D9a, D10a, D11a to D15a, D19a to D22a.

## Compendium and table (2026-12-02)
19. "the compendium cards should open an ethereal expanded description card of the compendium entry". This applies on the page and at the table: a translucent card over the page or the map, which closes when you click outside it.
20. "table compendium for players and spectators should just not have a place option but should be able to look up an entry from the table".
21. "The homebrew entries shown for the player and spectator are what the GM of the table has in their homebrew compendium for view but no controls". Confirmed the same day: "all the homebrew compendium accessible to the GM is viewable at the table to included whats shared with them". Players and spectators see **everything the GM can see**: the GM's own entries **and** entries friends currently share with the GM, read-only.
22. Kode asked for "the full homebrew and compendium updates with the limited table update", with directions for the main coder "about the compendium merger especially". This sets the scope above. HB-17 is the next phase.

Nothing is open now.
