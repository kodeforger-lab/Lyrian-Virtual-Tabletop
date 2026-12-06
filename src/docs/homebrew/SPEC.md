# Homebrew builders: specification

Design canvas: https://claude.ai/artifact/N4zDk9PSKUz2sgNTEUFpo7 (private to Kode, who can share it with the team). Boards: Main (workspace), Race, Class, Breakthrough, Monster, NPC, Equipment, Prop, Ability (shared ability editor), PropTypes, Decisions (answered), Compendium page, Table compendium. In Play mode the tabs, level buttons, loot buttons and pick-or-type fields work.

Rules referred to as `H.*` are in `public/js/rules/homebrew-v2.js` (this package). The server runs every check again; the browser only shows them early.

---

## 1. The shared shell (every builder)

- **Kind tabs** along the top: Race, Class, Breakthrough, Monster, NPC, Equipment, Prop. An entry keeps its kind once saved (as now).
- **Section rail** on the left. A section ticks when it has what the builder needs to use it, not when every field is filled.
- **Form** in the middle. **Live preview** on the right, drawn in the official stat-block style, with the Homebrew badge always shown.
- **Bottom bar:** who can see it (Only me / All friends / Chosen friends), then the review chip (Draft / With staff / Approved / Changes asked), then Duplicate, Delete, Send to staff and Save. These four use symbols the app already has: duplicate, trash, send, save.
- **Separation** (DECISIONS, standing rule): whenever a builder picks another entry (a parent race, a class, an item in a container), it shows a Compendium list and a Homebrew list side by side, or a "From: Compendium | Homebrew" switch that changes which list is offered. Never one merged list.

## 2. Race

| Field | Notes |
|---|---|
| Name, summary | |
| Image | upload at the top beside the name. **No token.** |
| What it is | **New main race** or **New ancestry**. |
| Main race it belongs to (ancestry) | two pickers: "Main race from the compendium" and "Or one of your homebrew main races". |
| Attributes | main race: +1 main stat, +1 sub stat, or "player's choice". Ancestry: **locked** to the parent's pair (`H.ancestryBonuses`) and shown with a lock. More than +1/+1 is allowed but flagged for the GM. |
| Skill points | "+5 skill points in either ..." chosen from the rulebook skill list (builder-data `SKILLS`), with "any non-crafting skill" as a tick box. |
| Proficiencies | text (languages). |
| Race abilities | ability rows (section 6). |
| Ancestry traits | three, like official ancestries. |
| Lore | text. |

The parent may be official, the maker's own homebrew main race, or one a friend shared (D2b). The parent's stat pair is copied in at save. An own parent is shared together with the ancestry. When the ancestry goes to staff, its parent must go too; for a friend's parent, the friend is asked to send it.

## 3. Class

The **level track** is a row of 8 buttons, Lv1 to Lv8. Clicking one opens that level's editor. The kinds are fixed (`H.CLASS_TRACK`, `H.checkClassTrack`).

| Level | Kind | Editor |
|---|---|---|
| 1 | Key ability | name, benefits 1 to 3, benefit 4 "on mastery" |
| 2, 4, 6 | Ability | the ability editor (section 6) |
| 3 | Skill points | tick the skills the +5 points may go into, grouped by stat. "Any point can be exchanged for 2 expertise" is fixed text. |
| 5 | Heart | tick the sub stats offered. The app writes `H.statBonusLine` ("You gain +1 to Presence or Cunning."). Ticking all five is allowed but flagged. |
| 7 | Soul | tick the main stats offered, same as Heart. |
| 8 | Ultimate | the ability editor |

Other fields:
- Name, summary, and an **image (no token)**.
- Tier 1 to 3, which sets the unlock cost: 100, 200 or 300 EXP.
- Difficulty 1 to 5, and role 1 and role 2 from the official roles.
- Unlock requirements, as chips: Class and level, Ability learned, or "GM confirms" free text. Requirements are optional at tier 1.
- Guide text and lore.

**The level-up preview** shows what a player sees reaching the selected level, for example "Lv 4 → 5 · 100 EXP" with a Heart dropdown that offers only the ticked stats. The level-up builder must use these same stat lists.

Homebrew classes are still chosen on the character's Additions card, in the Homebrew list (v0.3.6). They are not mixed into the official class step.

## 4. Breakthrough

| Field | Notes |
|---|---|
| Name, EXP cost | 0 to 300 in steps of 25 (0 shows as Free). Repeatable tick box. |
| When it can be taken | Any time, Character creation only (never offered by level-up), or Restricted: GM approval (the GM approves before it is saved). |
| Requirements | rows of Race, Ancestry, Breakthrough, Class level, or GM confirms (text). The first four are checked by the builder. |
| Effect | text. |
| Granted ability | optional, using the ability editor. |

The preview shows a requirement check against the maker's own characters.

## 5. Monster and NPC

### 5.1 The top section on both
**Token art** (round upload, drag-and-drop), **Name** and **Token size** (`H.TOKEN_SIZES`: Tiny, Small, Medium, Large, Huge, Gargantuan) sit at the top together. A separate stat-block portrait goes lower down.

### 5.2 Monster
- **Rank:** Grunt, Heroic or Boss.
- **Family:** the families used in the official types; a Summon tick box.
- **Danger:** the DORD list. Recommended party.
- **Resources:** HP, Mana, AP, RP, Initiative, Evasion and Guard (written "normal / against heavy"), Speed.
- **Stats:** the 4 main and 5 sub stats.
- **Attacks:** Light and Heavy accuracy and damage, which fill the GM quick-roll buttons. Notable skills, strong against, weak against (damage types, pick or type).
- **Abilities:** always-on abilities, as name and text.
- **Active actions:** the ability editor.
- **Text:** strategy, running the monster, appearance, lore.
- **Habitat and region:** the region is picked from the world map's revealed regions.

### 5.3 NPC
- **Name, token and identity:** role or trade, faction, disposition.
- **Race and ancestry:** the playable races, with the Compendium and Homebrew lists kept separate.
- **Roleplay:** voice, wants, signature line, and a **secret (GM only)**. The secret is never sent to friends the entry is shared with.
- **World location:** region and point of interest from the world map (nothing under fog), status, notes.
- **Classes and stats:** Roleplay only, or Combat-ready. Combat-ready has:
  - Class rows. Each row has From (Compendium or Homebrew, which sets the class list), Class, Level 1 to 8, a Lv5 Heart pick and a Lv7 Soul pick (which show "Reached at 5" or "Reached at 7" until then), and remove. A **+** adds a class.
  - A "Class levels N of 20" bar, which turns red past 20 (`H.checkClassLevels`).
  - Main and sub stats. Derived stats are worked out with the rulebook formulas.
  - Stats use the character builder's GM override, so they are not held to an EXP budget.
- **Abilities from classes:** filled in automatically from the levels (`H.npcClassAbilities`). Key abilities are passive; the rest carry macros. Lowering a level removes them.
- **NPC special abilities:** the ability editor, marked NPC on the stat block.
- **Relationships:** name and tie.
- **Portrait and lore.**

## 6. The shared ability editor (every builder)

The pencil on any ability row, and "Set up the roll", open it.

| Field | Pick-or-type list | Notes |
|---|---|---|
| Name | | |
| Mana, AP, RP | | whole numbers. **"The player chooses one to pay"** becomes `choice: true`, the tick box on the sheet (only when 2 or more costs are set). |
| Range | `data/ranges.json` | a plain distance ("35ft") is measurable; custom text is kept and flagged, and never blocks a save. |
| Keywords | the 92 in `clean/keywords.json` | chips; a custom keyword is gold and dashed and needs a one-line meaning (O-1). |
| Roll | | **No roll**: chat line. **A basic attack**: Light, Heavy, Precise or Double Heavy, plus extra accuracy, extra damage and damage type. **My own dice**: 1d20 + stat + bonus to hit; N dice of dN + stat + bonus; damage type; 1 to 4 times. |
| Damage type | `data/damage-types.json` | note that the rulebook word is Frost, not Ice. |
| Requirement, effect | | text. |

**Macro check:** each part shows a tick. Only dice the server cannot read block the save.

**How it reaches the table** (`H.compileAbility`, `H.resolveSheetAbility`):
- The saved record is the sheet's ability record (`server/characters.js abilitySchema`) plus new optional fields: `range`, `keywords`, `damageType`, `effect`, `requirement` and `roll`.
- `roll` is stored **structured**, not as numbers. `withBasics()` runs `resolveSheetAbility(rec, sheet.main)` each time, so the to-hit and damage follow the character's current stats, the same way the basic moves do.
- A basic-attack roll uses `H.basicAttacks`. A test keeps it equal to `server/basics.js`, so Two-Handed (`dmg2`) and Double Heavy (`times: 2`) keep working through the existing `/table/abilities/use` route.

## 7. Equipment

| Field | Notes |
|---|---|
| Name and image | **No token.** The image is used in the shop, in inventories, and on the map. |
| Type, sub-type | the official lists from `item_details`. |
| Kind | Weapon, Armor or shield, or Other gear. This changes the combat fields: weapon group (pick or type from `WEAPON_GROUPS`), damage type, range and activation cost; or weight class, Guard bonus and Block value (fed to `armorBlock`); or uses, activation cost and shell size or fuel. |
| Equip slot | `EQUIP_SLOTS`. Two hands drives the Two-Handed check. |
| Cost (Clim), burden, crafting points and type | |
| **On the map** | "The GM can scatter this item on the Props layer"; size on the map; picked up by the fastest click or handed out by the GM only; visible or hidden until found. Picking it up moves the item, with its active mods, into that character's inventory. |
| Mods | A and B slots, each with name, points and effect; "Also takes the standard mods for" a group. Players see all mods; the GM sets which are active (as for official equipment, 2026-11-24). |

## 8. Props (new kind) and the Props layer

### 8.1 The entry
- A **top-down image**, with width and depth in feet.
- A **category and type**, picked or typed from `data/prop-types.json` (13 categories, 88 types). The type fills in the defaults below; the maker can change any of them.
- Tags for the table's search.
- **Kind:** Scenery, Container or Hazard/trigger.
- **On the map:** blocks movement; blocks sight (shown to the GM for fog); starts hidden; players can click it, from 5ft, 10ft or anywhere; gives off light with a radius; locked (needs a key or a Roguecraft check).
- **Contents** (Container only): items picked from the Compendium or Homebrew list, with quantity and the active mods set by the GM, plus Clim. This is the **starting stock** only.
- **Trigger** (Hazard): goes off when a token steps on it, when a player uses it, or when the GM triggers it; spotted with a check; its roll comes from the ability editor.
- **Text:** what players read when they click it, plus a GM-only note.

A prop is **never a token**: no bars, no initiative, no sheet. It sits on a **Props layer** below Tokens. The GM can rotate and resize a placed prop.

### 8.2 Placed copies (`H.placeProp`, `H.setCopyContents`, `H.isEdited`)
- Each placement is its own record with its own contents, starting from the template's stock.
- In exploration planning, and in play, the GM clicks a placed container to open a **GM-only edit card**. On it the GM can add or remove items (from separate lists), change quantity and mods, "Fill from the loot generator", reset to the starting stock, and tick Locked or Hidden.
- An edit never changes the template or any other copy. The map marks copies whose contents differ from their starting stock.
- After a copy is opened, the card shows what is left, and the GM can still add or remove items.

### 8.3 Opening a container (`H.openContainer`, `H.decideLoot`, `H.lootFor`)
1. The opener's chat shows "You open the X. Inside:" with each item, and **Take** or **Show party** on each one, plus Take all and Show all.
2. **Take:** the item goes straight into the opener's inventory with its set mods.
3. **Show party:** the item is posted to the party's chat (the opener's scene chat when the party is split) with **Claim**; the fastest click takes it.
4. Nobody but the opener sees an item before it is decided. The GM always sees everything, including what was taken and by whom.
5. Hidden props are never sent to players (the same rule as hidden tokens, `shared.js`). A locked prop refuses to open.

### 8.4 Interaction rules (decided)
- **Reach is set per prop:** 5ft (the default), 10ft or anywhere on the map (`H.withinReach`, D5). It is measured from the prop's edge. From too far away, a player gets only the description card.
- No GM-approval step: GMs set props up, and players use them as they are set (D6).
- After use, a hazard is spent or resets, as the GM chose (D7).
- Locks: the server rolls the Roguecraft check against the set number; a retry needs the GM's leave (D8).
- A GM click opens the GM edit card and never fires the prop (D9).
- Links between placed copies are built now: a lever opens a portcullis, a console controls a turret (D10).

### 8.5 Type settings (the Prop board's Type settings section)
Choosing one of these types opens its settings.

**Doors and gates** (wooden door, iron door, gate, portcullis, secret door, trapdoor)
- Starts open or closed. While closed it blocks movement and sight (each a tick box).
- Who can open it: players beside it, GM only, or a linked lever or switch (D11).
- Lock: none, a key (a named item in an inventory), a Roguecraft check with its number, or either.
- A secret door is found by a Perception check or a GM reveal (D13).
- Opening or shutting changes it for everyone, and chat says who did it (D12).
- Placed-copy state: `open` (boolean).

**Slowing terrain** (mud or shallow water, vines, debris)
- Each 5ft inside costs extra: 10ft (half speed) by default, or 15ft or a custom amount. The rulebook's own rule replaces this default if the data has one (D14).
- The area is the prop's footprint.
- Exceptions by size or family (D15).
- Effect on entering: none, or a roll from the ability editor.
- While measuring, **the line changes colour where it crosses slowing terrain** and counts the extra cost (D16). This needs `public/js/table/map.js` to know the terrain props of the scene.

**Gathering spots** (ore vein, herb patch, fishing spot, lumber stand)
- Who can gather: a matching class (picked from the class list, for example Miner or Forager), a skill check (skill and number), or either (D17).
- Number of uses: once, a set number, or until the GM refills it (D19).
- How long it takes, as text for out-of-combat use.
- An optional **tool that must be in the gatherer's inventory**, such as a Pickaxe (D17).
- What comes out is the Contents list for this placed copy. It goes **straight into the gatherer's inventory**, with no Take or Show party step (D18, `H.gatherFrom`).

**Turrets and machines** (artifice turret, cannon, fire jet)
- Joins initiative, with a bonus; it appears in the GM's tracker with a prop marker (D20).
- Its actions come from the ability editor; the GM presses them on its turn.
- It can be broken if it has HP and Guard; broken, it becomes wreckage, which is scenery (D21).
- A player can take control through a linked console, with a check (D22).
- It is still a prop: it has no character sheet and does not move.

## 9. Workspace page (`#/homebrew`)

Seven kind cards with one-line descriptions. The intro text says races, classes and equipment take an image but never make a token. Below that are three explainers: what every builder shares, who sees it, and the route to the compendium.

## 10. Compendium page (`#/compendium`): board "11 · Compendium page"

How to build it is in `docs/LEAD-COMPENDIUM-MERGER.md`. What it shows:
- **Side switch:** "Compendium · official and staff-approved" and, when signed in, "Homebrew · yours and shared by friends". The two sides are never mixed.
- **Categories on the left** (`H.COMPENDIUM_CATEGORIES`), each with its count. Data pack 0.13.3 has:

  | Category | Official count | Filters |
  |---|---|---|
  | Monsters | 84 | rank (All, Grunt, Heroic, Boss, Summons); region with counts; sort A to Z, Danger, Type or Region |
  | NPCs | 0 | empty state until staff approve some |
  | Races | 5, plus 44 ancestries | main races or ancestries |
  | Classes | 188 | tier |
  | Breakthroughs | 90 | cost band, creation only, restricted |
  | Equipment | 208 | the 9 official types |
  | Props | 0 | the 13 prop categories; empty state until staff approve some |

- **Tiles:** a plain portrait frame, the name and a line under it. Monsters have the **small** star chart (Focus, Power, Agility, Toughness) and chips for type and danger. Approved entries carry a green "Staff-approved" tag; homebrew entries a violet "Homebrew" tag.
- **The card:** clicking a tile opens a translucent, blurred, gold-glow card **over the page**. Clicking outside, Escape or the close button closes it. It is not a new window. It shows the full entry: official wording as written, or the maker's text.
- **Regions:** each monster's region is suggested from its habitat text (`H.regionFromHabitat`; 49 of 84) and confirmed by staff.
- **The rest of the page:** one source link for the whole page; the staff media slot `comp-head` at the top; the Submit button opens the chooser (merger step 4.5).

## 11. Table compendium: board "12 · Table compendium (GM)" (the limited table update)

- A **Compendium** panel at the table for every role. Tabs: Monsters, NPCs, Props, and Shop (GM) or Equipment (players and spectators).
- **GM:** a Compendium side and a Homebrew side (own entries and friends' shares). Each row has a plus that places it (a token, a prop on the Props layer, or a shop send or scatter). This works in planning and in play.
- **Players and spectators:** the Compendium side and a **"GM's homebrew"** side, which lists all the homebrew the table GM can see (the GM's own entries and what friends share with the GM, marked "shared with the GM by ..."), to read only. They have **no place controls** anywhere. NPC secrets and GM notes are never sent to them (`H.entryForTable`).
- **Opening a row:** clicking it opens the translucent card over the live map. The GM's card ends with the place button; other roles' cards say "Look up only".
- **In this integration:** the panel, placing tokens and props, the Props layer with per-copy contents and container loot (HB-08, HB-16).
- **Not in this integration:** HB-17 (doors, slowing terrain, gathering, turrets, links), which is the next phase.
