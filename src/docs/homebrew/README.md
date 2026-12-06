# LyrianVTT · Homebrew builders, compendium merger and table compendium · integration package

**For:** the LyrianVTT build team (Lead, Anvil, Prism, Wayfinder, Gremlin)
**Built against:** app v0.3.10 (`lyrianvtt-app-0.3.10.zip`), official data pack 0.13.3
**Design:** the LyrianVTT Homebrew Builders design canvas (link in `docs/SPEC.md`). It holds ten boards: the workspace shell, the seven builders, the shared ability editor and the prop types.
**Date:** 2026-12-02 · **Owner:** Kode

**Scope:** the seven homebrew builders, the compendium merger (one Compendium side and one Homebrew side, never mixed) and a **limited table update**: the table compendium panel for every role, placing tokens and props, and container loot. Prop type behaviours (HB-17) wait for the next phase.

**Main coder: start with `docs/LEAD-COMPENDIUM-MERGER.md`.**

This package replaces the v0.3.3 free-text homebrew editor (`public/js/homebrewstudio.js`) with seven structured builders: Race, Class, Breakthrough, Monster, NPC, Equipment and Prop. It also adds a shared ability editor whose output the table can turn into macros.

## What is in here

| Path | What it is | Who uses it |
|---|---|---|
| `docs/LEAD-COMPENDIUM-MERGER.md` | **Directions for the main coder:** the five places the compendium and homebrew leak today (with file locations), the target, 6 steps in order, the tests to change, and the pitfalls. | Lead, Anvil, Prism |
| `docs/DECISIONS.md` | Every owner decision from the design session, word for word where it matters. **These are rules, not suggestions.** | everyone |
| `docs/SPEC.md` | What each builder holds and does, the shared shell, the ability editor, props at the table. | everyone |
| `docs/DECISION-SHEET.md` | Kode's answers to the 22 choices (D1 to D22). | everyone |
| `docs/TICKETS.md` | 23 build tickets (HB-00 to HB-22); HB-17 is the next phase with owner, files, depends-on and acceptance checks. | Lead assigns |
| `docs/MIGRATION.md` | Migration 14: new tables and columns, and how v0.3.3 entries are carried over. | Anvil |
| `docs/TEST-PLAN.md` | API, browser and regression tests to add, mapped to tickets. | Anvil, Gremlin |
| `src/public/js/rules/homebrew-v2.js` | **Working code.** Shared pure rules: vocabulary, ranges, the class track, NPC class levels, ability to macro, validation, prop copies, container loot, prop reach, gathering, compendium categories, region suggestions and table-safe copies. No imports, browser and server. | Anvil, Prism |
| `tests/api/homebrew-v2-rules.test.js` | 14 tests for that module. They check it against `server/basics.js`, `server/dice.js` and all 188 official classes, so it cannot drift. | Anvil |
| `data/*.json` | Lists the builders need that the app does not have yet: ranges, damage types, the class track, and 88 prop types in 13 categories. | Anvil |

## How to apply

1. Copy `src/public/js/rules/homebrew-v2.js` to `public/js/rules/` and `tests/api/homebrew-v2-rules.test.js` to `tests/api/`. Copy `data/*.json` to `server/data/homebrew/`.
2. Run `node --disable-warning=ExperimentalWarning --test tests/api/homebrew-v2-rules.test.js`. It passed 14 of 14 against v0.3.10, and the full app suite stayed at 364 of 364 with it added when this package was made.
3. Work through `docs/TICKETS.md` in its order. Each ticket says which earlier ones it needs.
4. Nothing here touches existing files. The first ticket that edits app code is HB-01.

## Version

Kode chose to **stay on 0.3.x** (D4b). This ships as **0.3.11**, a normal save that raises the last number.

## Decisions

All 22 were answered on 2026-12-02. See `docs/DECISION-SHEET.md`; the ones that changed something are listed at the end of `docs/DECISIONS.md`. Nothing is open.
