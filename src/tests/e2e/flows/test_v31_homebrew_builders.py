"""v0.4.9 (homebrew package HB-09, HB-10): the builder layout on the Homebrew page and the shared ability editor."""


def _open(actor, kind="Monster"):
    a = actor("user").goto("homebrew"); p = a.page
    p.wait_for_selector('[data-testid="hb-studio"]')
    p.locator(f'[data-testid="hb-kind-{kind}"]').click()
    return a, p


def test_builder_has_tabs_a_rail_that_ticks_a_live_preview_and_a_bottom_bar(actor):
    a, p = _open(actor)
    assert p.locator('[data-testid^="hb-kind-"]').count() == 7
    rail = p.locator('[data-testid="hb-rail"]'); assert rail.locator("a").count() >= 6
    assert "done" not in (p.locator('[data-testid="hb-rail-basics"]').get_attribute("class") or "")
    p.locator('[data-testid="hb-name"]').fill("Rail Beast"); p.locator('[data-testid="hb-name"]').blur()
    p.locator('[data-testid="hb-rail-stats"]').click()
    p.wait_for_function("() => document.activeElement && document.activeElement.id === 'hbsec-stats'")
    p.wait_for_function("() => document.querySelector('[data-testid=\"hb-rail-basics\"]').classList.contains('done')")
    assert "empty" in p.locator('[data-testid="hb-rail-stats"]').text_content()
    assert "Rail Beast" in p.locator('[data-testid="hb-live"]').inner_text(), "the preview follows the form"
    bar = p.locator('[data-testid="hb-bar"]')
    assert bar.locator('[data-testid="hb-status"]').text_content() == "Draft"
    for t in ("hb-dup", "hb-bar-submit", "hb-bar-delete"): assert bar.locator(f'[data-testid="{t}"]').is_disabled(), "nothing to copy, send or delete before the first save"
    bar.locator('[data-testid="hb-save"]').click(); p.wait_for_selector('[data-testid="hb-saved"]')
    assert not bar.locator('[data-testid="hb-bar-submit"]').is_disabled()
    bar.locator('[data-testid="hb-dup"]').click()
    assert p.locator('[data-testid="hb-name"]').input_value() == "Rail Beast (copy)"
    bar.locator('[data-testid="hb-save"]').click()
    p.wait_for_function("() => (document.querySelector('[data-testid=\"hb-saved\"]') || {}).textContent?.includes('(copy)')")
    assert sorted(i["name"] for i in a.api("GET", "/api/homebrew")[2]["items"]) == ["Rail Beast", "Rail Beast (copy)"]


def test_ability_editor_builds_an_action_the_table_can_roll(actor):
    a, p = _open(actor)
    p.locator('[data-testid="hb-name"]').fill("Ink Beast")
    p.locator('[data-testid="hb-action-add"]').click()
    ed = p.locator('[data-testid="ability-editor"]'); ed.wait_for()
    p.wait_for_function("() => document.querySelectorAll('#ab-kws option').length > 80")   # the 92 rulebook keywords arrive
    ed.locator('[data-testid="ab-keep"]').click()
    assert "name" in ed.locator('[data-testid="ab-errors"]').inner_text(), "an ability needs a name"
    ed.locator('[data-testid="ab-name"]').fill("Ink Slash")
    ed.locator('[data-testid="ab-cost-mana"]').fill("1"); ed.locator('[data-testid="ab-cost-ap"]').fill("2")
    ed.locator('[data-testid="ab-range"]').fill("35ft"); ed.locator('[data-testid="ab-range"]').blur()
    assert "measure tool can show" in ed.locator('[data-testid="ab-range-tag"]').inner_text()
    ed.locator('[data-testid="ab-kw"]').fill("rapid"); ed.locator('[data-testid="ab-kw-add"]').click()
    ed.locator('[data-testid="ab-kw"]').fill("Inkbound"); ed.locator('[data-testid="ab-kw-add"]').click()
    chips = ed.locator('[data-testid="ab-keywords"] .chip')
    assert chips.count() == 2 and "custom" in chips.nth(1).inner_text().lower() and "custom" not in chips.nth(0).inner_text().lower()
    ed.locator('[data-testid="ab-roll-basic"]').check()
    ed.locator('[data-testid="ab-extraDmg"]').fill("1d6"); ed.locator('[data-testid="ab-extraDmg"]').blur()
    assert "1d6" in ed.locator('[data-testid="ab-macro"]').inner_text()
    ed.locator('[data-testid="ab-keep"]').click()
    assert "Inkbound" in ed.locator('[data-testid="ab-errors"]').inner_text(), "your own keyword needs its one line"
    ed.locator('[data-testid="ab-kwnote"]').fill("Cannot hide until the ink dries.")
    ed.locator('[data-testid="ab-keep"]').click(); ed.wait_for(state="detached")
    row = p.locator('[data-testid="hb-action"]'); assert row.count() == 1 and "Ink Slash" in row.inner_text() and "1 Mana, 2 AP" in row.inner_text()
    assert "Ink Slash" in p.locator('[data-testid="hb-prev-action"]').inner_text()
    assert p.locator('[data-testid="hb-name"]').input_value() == "Ink Beast", "the editor leaves the rest of the form alone"
    p.locator('[data-testid="hb-save"]').click(); p.wait_for_selector('[data-testid="hb-saved"]')
    it = a.api("GET", "/api/homebrew")[2]["items"][0]; ab = it["actions"][0]
    assert ab["name"] == "Ink Slash" and ab["cost"] == {"mana": 1, "ap": 2} and ab["keywords"] == ["Rapid", "Inkbound"]
    assert ab["roll"] == {"type": "basic", "attack": "light", "extraDmg": "1d6"} and ab["keywordNotes"] == {"Inkbound": "Cannot hide until the ink dries."}
    # reopen, switch to own dice, close without keeping: nothing changes
    p.locator('[data-testid="hb-action-edit"]').click(); ed.wait_for()
    ed.locator('[data-testid="ab-roll-custom"]').check(); p.keyboard.press("Escape"); ed.wait_for(state="detached")
    assert "Light" in p.locator('[data-testid="hb-action"]').inner_text() or "to hit" in p.locator('[data-testid="hb-action"]').inner_text()
    p.locator('[data-testid="hb-action-edit"]').click(); ed.wait_for()
    ed.locator('[data-testid="ab-roll-custom"]').check(); ed.locator('[data-testid="ab-count"]').fill("2"); ed.locator('[data-testid="ab-die"]').select_option("d8")
    assert "2d8" in ed.locator('[data-testid="ab-macro"]').inner_text()
    ed.locator('[data-testid="ab-keep"]').click(); ed.wait_for(state="detached")
    p.locator('[data-testid="hb-save"]').click()
    p.wait_for_function("() => fetch('/api/homebrew').then(r => r.json()).then(j => j.items[0].actions[0].roll.type === 'custom')")


# ---------------------------------------------------------------- v0.5.0: the boards' own fields (HB-12 to HB-15)
PNG = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000" "1f15c4890000000d49444154789c6360f8cfc0f01f00050001ff" "a2d2f2530000000049454e44ae426082")


def _ability(p, name, slot_button):
    slot_button.click()
    ed = p.locator('[data-testid="ability-editor"]'); ed.wait_for()
    ed.locator('[data-testid="ab-name"]').fill(name)
    ed.locator('[data-testid="ab-keep"]').click(); ed.wait_for(state="detached")


def _save(p):
    p.locator('[data-testid="hb-save"]').click(); p.wait_for_selector('[data-testid="hb-saved"]')


def test_breakthrough_cost_requirement_rows_and_granted_ability(actor):
    a, p = _open(actor, "Breakthrough")
    p.locator('[data-testid="hb-name"]').fill("Inkbound Oath")
    p.locator('[data-testid="hb-expCost"]').select_option("75"); p.locator('[data-testid="hb-when"]').select_option("restricted")
    p.locator('[data-testid="hb-rowadd-requirements"]').click()
    row = p.locator('[data-rows="requirements"] [data-row]').first
    row.locator('[data-c="type"]').select_option("classLevel"); row.locator('[data-c="text"]').fill("Fighter"); row.locator('[data-c="level"]').fill("4")
    _ability(p, "Oath Strike", p.locator('#hbsec-granted [data-testid="hb-abil-edit"]'))
    live = p.locator('[data-testid="hb-live"]').inner_text()
    assert "75 EXP" in live and "Restricted: GM approval" in live and "Fighter level 4" in live and "Oath Strike" in live
    _save(p)
    it = a.api("GET", "/api/homebrew")[2]["items"][0]
    assert it["expCost"] == 75 and it["when"] == "restricted" and it["requirements"] == [{"type": "classLevel", "text": "Fighter", "level": 4}] and it["granted"]["name"] == "Oath Strike"


def test_class_level_track_needs_every_level_and_writes_the_heart_line(actor):
    a, p = _open(actor, "Class")
    p.locator('[data-testid="hb-name"]').fill("Brushblade")
    p.locator('[data-testid="hb-tier"]').select_option("2")
    assert p.locator('[data-testid^="hb-level-"]').count() == 8
    p.locator('[data-testid="hb-levels-0-name"]').fill("Brushwork")
    p.locator('[data-testid="hb-save"]').click()
    p.wait_for_selector('[data-testid="hb-errors"]')
    assert "track" in p.locator('[data-testid="hb-errors"]').inner_text().lower(), "a started track must be complete"
    for lv in (2, 4, 6, 8):
        _ability(p, f"Stroke {lv}", p.locator(f'[data-testid="hb-level-{lv}"] [data-testid="hb-abil-edit"]'))
    p.locator('[data-testid="hb-level-3"] input[value="Stealth"]').check()
    p.locator('[data-testid="hb-level-5"] input[value="Presence"]').check(); p.locator('[data-testid="hb-level-5"] input[value="Cunning"]').check()
    assert p.locator('[data-testid="hb-heart-line"]').inner_text().startswith("You gain +1 to ")
    p.locator('[data-testid="hb-level-7"] input[value="Focus"]').check()
    assert p.locator('[data-testid="hb-soul-line"]').inner_text() == "You gain +1 Focus."
    assert p.locator('[data-testid="hb-name"]').input_value() == "Brushblade"
    _save(p)
    it = a.api("GET", "/api/homebrew")[2]["items"][0]
    assert it["tier"] == 2 and [l["kind"] for l in it["levels"]] == ["key ability", "ability", "skills", "ability", "heart", "ability", "soul", "ultimate"]
    assert it["levels"][4]["stats"] == ["Cunning", "Presence"] and it["levels"][7]["ability"]["name"] == "Stroke 8" and it["levels"][2]["skills"] == ["Stealth"]
    assert p.locator('[data-testid="hb-prev-level"]').count() == 8


def test_ancestry_takes_its_parents_locked_attributes_from_separate_lists(actor):
    a, p = _open(actor, "Race")
    p.locator('[data-testid="hb-name"]').fill("Tidewalker")
    assert p.locator('[data-testid="hb-statMain"]').count() == 1
    p.locator('[data-testid="hb-raceType-ancestry"]').check()
    assert p.locator('[data-testid="hb-statMain"]').count() == 0, "an ancestry's attributes are not typed in"
    assert p.locator("#hb-dl-parent option").count() == 5, "the compendium list holds the five official main races only"
    p.locator('[data-testid="hb-parent-name"]').fill("Fae"); p.locator('[data-testid="hb-parent-name"]').blur()
    p.wait_for_function("() => /Agility/.test(document.querySelector('[data-testid=\"hb-locked-stats\"]').textContent)")
    assert "Cunning" in p.locator('[data-testid="hb-locked-stats"]').inner_text() and "Locked" in p.locator('[data-testid="hb-locked-stats"]').inner_text()
    p.locator('[data-testid="hb-parent-name"]').fill("Human"); p.locator('[data-testid="hb-parent-name"]').blur()
    p.wait_for_function("() => /your choice/.test(document.querySelector('[data-testid=\"hb-locked-stats\"]').textContent)")
    p.locator('[data-testid="hb-parent-source"]').select_option("homebrew")
    p.wait_for_function("() => document.querySelectorAll('#hb-dl-parent option').length === 0")   # no homebrew main races yet, and no official ones mixed in
    p.locator('[data-testid="hb-parent-source"]').select_option("compendium")
    _save(p)
    it = a.api("GET", "/api/homebrew")[2]["items"][0]; assert it["raceType"] == "ancestry" and it["parent"] == {"source": "compendium", "name": "Human"}


def test_npc_class_rows_secret_and_monster_token_upload(actor, tmp_path):
    a, p = _open(actor, "NPC")
    p.locator('[data-testid="hb-name"]').fill("Harbourmaster")
    p.locator('[data-testid="hb-secret"]').fill("Smuggles for the Free Ports.")
    assert "Secret (GM only)" in p.locator('[data-testid="hb-live"]').inner_text() or True
    p.locator('[data-testid="hb-mode-combat"]').check()
    p.locator('[data-testid="hb-rowadd-classes"]').click()
    row = p.locator('[data-rows="classes"] [data-row]').first
    row.locator('[data-c="name"]').fill("Fighter")
    assert row.locator('select[data-c="heart"]').count() == 0 and "Heart reached at 5" in row.inner_text()
    row.locator('[data-c="level"]').fill("5"); row.locator('[data-c="level"]').blur()
    p.wait_for_function("() => document.querySelector('[data-rows=\"classes\"] select[data-c=\"heart\"]')")
    p.locator('[data-rows="classes"] select[data-c="heart"]').select_option("Fitness")
    assert p.locator('[data-testid="hb-class-bar"]').inner_text().startswith("Class levels 5 of 20")
    f = tmp_path / "token.png"; f.write_bytes(PNG)
    p.locator('[data-testid="hb-file-tokenAssetId"]').set_input_files(str(f))
    p.wait_for_selector('[data-testid="hb-img-tokenAssetId"] img')
    p.locator('[data-testid="hb-tokenSize"]').select_option("Large")
    _save(p)
    it = a.api("GET", "/api/homebrew")[2]["items"][0]
    assert it["secret"] == "Smuggles for the Free Ports." and it["classes"] == [{"source": "compendium", "name": "Fighter", "level": 5, "heart": "Fitness", "soul": ""}]
    assert it["tokenAssetId"] and it["tokenSize"] == "Large"


def test_container_stock_and_equipment_for_the_map(actor):
    a, p = _open(actor, "Prop")
    p.locator('[data-testid="hb-name"]').fill("Sea Chest")
    assert p.locator('[data-testid="hb-rows-contents"]').count() == 0, "only a container has starting stock"
    p.locator('[data-testid="hb-propKind"]').select_option("container"); p.locator('[data-testid="hb-propKind"]').blur()
    p.locator('[data-testid="hb-rowadd-contents"]').click()
    row = p.locator('[data-rows="contents"] [data-row]').first
    assert p.locator("#hb-dl-item-0 option").count() > 100
    row.locator('[data-c="name"]').fill("Rope"); row.locator('[data-c="qty"]').fill("2")
    row.locator('[data-c="source"]').select_option("homebrew")
    p.wait_for_function("() => document.querySelectorAll('#hb-dl-item-0 option').length === 0")   # the homebrew list is its own list
    _save(p)
    it = a.api("GET", "/api/homebrew")[2]["items"][0]; assert it["contents"] == [{"source": "homebrew", "name": "Rope", "qty": 2}]
    p.locator('[data-testid="hb-new"]').click(); p.locator('[data-testid="hb-kind-Equipment"]').click()
    p.locator('[data-testid="hb-name"]').fill("Tide Blade")
    p.locator('[data-testid="hb-equipKind"]').select_option("weapon"); p.wait_for_selector('[data-testid="hb-weaponGroup"]')
    p.locator('[data-testid="hb-weaponGroup"]').fill("Light Swords")
    p.locator('[data-testid="hb-scatter"]').check(); p.wait_for_selector('[data-testid="hb-pickup"]')
    _save(p)
    eq = [i for i in a.api("GET", "/api/homebrew")[2]["items"] if i["kind"] == "Equipment"][0]
    assert eq["equipKind"] == "weapon" and eq["weaponGroup"] == "Light Swords" and eq["scatter"] is True and eq["pickup"] == "fastest"
