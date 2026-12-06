"""v0.3.0 official data: monster stat blocks in the compendium, the builder's 90 breakthroughs and 208 items, the rulebook's 204 headings.
All of it in a real browser; the console gate in conftest fails any flow that logs an error or makes a failing or off-origin request."""
from lib.waits import advance, try_until

MAIN = ["Power", "Focus", "Agility", "Toughness"]
SUB = ["Fitness", "Cunning", "Reason", "Awareness", "Presence"]


def place(page, tokens, keys):
    for tok, key in zip(tokens, keys):
        page.locator(f'[data-testid="token-{tok}"]').first.click()
        page.locator(f'[data-testid="slot-{key}"]').click()


def confirm_if_asked(page):
    try:
        page.locator('[data-testid="confirm-yes"]').click(timeout=700)
    except Exception:
        pass


def to_breakthroughs(p):
    p.locator('[data-testid="game-lyrian"]').click(); advance(p)
    p.locator('[data-testid="race-chimera"]').click(); advance(p)
    p.locator('[data-testid="anc-bearfolk"]').click(); advance(p)
    place(p, [5, 4, 4, 3], MAIN); advance(p)
    place(p, [5, 4, 3, 2, 1], SUB); advance(p)
    advance(p)
    assert p.locator('[data-testid="builder"]').get_attribute("data-step") == "bt"


def test_compendium_monster_stat_block_opens_with_the_full_official_entry(actor, srv):
    """v0.4.7: a tile opens the entry as a card over the page (not a fold-down); Escape, the close button and a click outside close it."""
    a = actor("guest", w=1440, h=900); p = a.page
    p.goto(f"{srv.url}/#/compendium")
    p.wait_for_selector('[data-testid="compendium-search"]')
    p.locator('[data-testid="compendium-search"]').fill("Acolyte")
    p.wait_for_function("() => document.querySelectorAll('[data-testid=\"compendium-tile\"]').length === 1")
    assert p.locator('[data-testid="compendium-card"]').count() == 0, "closed until asked for"
    tile = p.locator('[data-testid="compendium-tile"]'); tile.focus(); p.keyboard.press("Enter")
    p.wait_for_selector('[data-testid="compendium-card"]')
    p.wait_for_function("() => (document.querySelector('[data-testid=\"monster-block\"]') || {innerText: ''}).innerText.includes('Cure Touch')", timeout=8000)
    t = p.locator('[data-testid="monster-block"]').inner_text()
    for want in ("Grunt Humanoid", "Danger F", "HP", "30", "7 / 20", "5 / 16", "20ft", "+2 Accuracy, 2d4+3", "4d6+6", "Combat Healer", "Cure Touch", "Healing", "Spell", "Touch", "Strategy", "Running Monster", "Lore", "Can be found anywhere."):
        assert want.lower() in t.lower(), f"{want!r} missing from the stat block"
    assert "<" not in t and "&nbsp;" not in t, "plain text, no markup"
    # It is over the page, not a window: the page behind is inert, and focus is inside the card.
    assert len(a.ctx.pages) == 1
    assert p.evaluate("() => document.getElementById('view').closest('[inert]') !== null")
    assert p.evaluate("() => document.querySelector('[data-testid=\"compendium-card\"]').contains(document.activeElement)")
    p.keyboard.press("Escape")
    p.wait_for_function("() => !document.querySelector('[data-testid=\"compendium-card\"]')")
    assert p.evaluate("() => document.activeElement && document.activeElement.dataset.testid") == "compendium-tile", "focus returns to the tile"
    assert p.evaluate("() => document.querySelector('[inert]') === null")
    tile.click(); p.wait_for_selector('[data-testid="compendium-card"]')
    p.locator('[data-testid="compendium-card-close"]').click()
    p.wait_for_function("() => !document.querySelector('[data-testid=\"compendium-card\"]')")
    tile.click(); p.wait_for_selector('[data-testid="compendium-card"]')
    p.mouse.click(5, 5)                                                       # outside the card
    p.wait_for_function("() => !document.querySelector('[data-testid=\"compendium-card\"]')")
    assert p.locator('[data-testid="compendium-search"]').input_value() == "Acolyte"


def test_compendium_has_one_link_to_the_official_monsters_not_one_per_entry(actor, srv):
    a = actor("guest", w=1440, h=900)
    a.page.goto(f"{srv.url}/#/compendium")
    a.page.wait_for_function("() => document.querySelectorAll('[data-testid=\"compendium-tile\"]').length === 84")
    assert a.page.locator(".card:has([data-testid='compendium-search']) a, [data-testid='compendium-list'] a").count() == 1, "a single link to the sources, in the filter card"
    assert a.page.locator('[data-testid="compendium-list"] a').count() == 0, "none on the monster tiles"
    assert "Official entry" not in a.page.locator('[data-testid="compendium-list"]').inner_text()


def test_compendium_monster_whose_strategy_has_no_plain_text_twin_still_reads_clean(actor, srv):
    a = actor("guest", w=1440, h=900)
    a.page.goto(f"{srv.url}/#/compendium")
    a.page.wait_for_selector('[data-testid="compendium-search"]')
    a.page.locator('[data-testid="compendium-search"]').fill("Astral Tiger")
    a.page.wait_for_function("() => document.querySelectorAll('[data-testid=\"compendium-tile\"]').length === 1")
    a.page.locator('[data-testid="compendium-tile"]').click()
    a.page.wait_for_function("() => (document.querySelector('[data-testid=\"monster-block\"]') || {innerText: ''}).innerText.includes('Strategy')", timeout=8000)
    t = a.page.locator('[data-testid="monster-block"]').inner_text()
    assert "astral tiger" in t.lower() and "Strategy" in t
    assert "<p>" not in t and "<br" not in t


def test_builder_lists_the_new_breakthroughs_with_official_requirements(actor):
    a = actor("user"); p = a.page
    a.goto("create")
    to_breakthroughs(p)
    cards = p.locator('[data-testid="builder"] .bld-card.bt')
    p.wait_for_function("() => document.querySelectorAll('.bld-card.bt').length > 60")
    assert cards.count() == 88, "90 breakthroughs, minus the two hybrid races, which the Race step sets for you"
    p.locator('[data-testid="bt-search"]').fill("Wide Circuits")
    p.wait_for_function("() => document.querySelectorAll('.bld-card.bt').length === 4")
    ii = p.locator('[data-testid="bt-wide-circuits-ii"]').inner_text()
    assert "175 EXP" in ii and "Wide Circuits I" in ii and "Your maximum Mana is increased by 1." in ii
    p.locator('[data-testid="bt-search"]').fill("Summon Contract")
    p.wait_for_function("() => document.querySelectorAll('.bld-card.bt').length === 3")
    t = p.locator('[data-testid="bt-summon-contract-fortuna-lady-luck"]').inner_text()
    assert "Must be a summoner and have visited the eidolon." in t and "FREE" in t.upper()
    p.locator('[data-testid="bt-search"]').fill("Primary Stat")
    p.wait_for_function("() => document.querySelectorAll('.bld-card.bt').length === 1")
    t = p.locator('[data-testid="bt-primary-stat-training"]').inner_text()
    assert "400 EXP" in t and "Not applied by the builder" in t
    p.locator('[data-testid="bt-search"]').fill("Navy Seal")
    p.wait_for_function("() => document.querySelectorAll('.bld-card.bt').length === 1")
    t = p.locator('[data-testid="bt-navy-seal-selkie-"]').inner_text()
    assert "Selkie" in t and "Must be a Selkie." in t, "an ancestry the player does not have shows as not met, with the official sentence"
    assert p.locator('[data-testid="bt-navy-seal-selkie-"]').evaluate("e => e.classList.contains('unmet')")
    # Primary Stat Training costs 400 and is out of reach on the 300 EXP a new character has; with the GM-approval override on, two takes cost 400 + 500
    p.locator('[data-testid="bt-search"]').fill("Primary Stat")
    p.wait_for_function("() => document.querySelectorAll('.bld-card.bt').length === 1")
    p.locator('[data-testid="bt-primary-stat-training"] [data-act="btadd"]').click()
    p.wait_for_function("() => /costs 400 EXP; you have 300/.test(document.body.innerText)")
    assert "Nothing selected" in p.locator('.bld-side').inner_text()
    p.locator('[data-act="override"]').first.click()
    p.locator('[data-testid="bt-primary-stat-training"] [data-act="btadd"]').click()
    p.wait_for_function("() => /400 EXP/.test(document.querySelector('.bld-total').innerText)")
    p.locator('[data-testid="bt-primary-stat-training"] [data-act="btadd"]').click()
    p.wait_for_function("() => /900 EXP/.test(document.querySelector('.bld-total').innerText)")


def test_builder_equipment_has_the_seven_added_items_and_the_official_cost_wording(actor):
    a = actor("user"); p = a.page
    a.goto("create")
    to_breakthroughs(p)
    advance(p); confirm_if_asked(p)
    p.locator('[data-testid="cls-fighter"]').click()
    p.locator('[data-testid="cls-unlock"]').click()
    groups = p.locator('[data-testid="picks-dialog"] [data-act="wpick"]')
    for i in range(5):
        groups.nth(i).click()
    p.locator('[data-testid="picks-done"]').click()
    p.locator('[data-testid="class-dialog"] [data-act="close"]').first.click()
    advance(p); confirm_if_asked(p)
    p.locator('[data-testid="src-left"]').wait_for()
    advance(p); confirm_if_asked(p)
    assert p.locator('[data-testid="builder"]').get_attribute("data-step") == "equip"
    assert "208 total" in p.locator('[data-testid="builder"]').inner_text()
    for name in ("Ghostblade", "Polaris Pair", "Timeworn Katana", "Universal Weapon Mods", "Universal Armor Mods", "Universal Artifice Mods", "Universal Crafting Mods"):
        p.locator('[data-testid="eq-search"]').fill(name)
        try_until(p, "(n) => { const e = document.querySelector('[data-act=itemopen]'); return !!e && e.textContent.toLowerCase().includes(n.toLowerCase()); }", arg=name)
        assert p.locator(f'[data-testid="item-{name.lower().replace(" ", "-")}"]').count() == 1, name
    p.locator('[data-testid="eq-search"]').fill("Adjustable Lens")
    try_until(p, "() => { const e = document.querySelector('[data-act=itemopen]'); return !!e && /adjustable lens/i.test(e.textContent); }")
    p.locator('[data-act="itemopen"]').first.click()
    p.locator('[data-testid="item-cost-wording"]').wait_for()
    assert "original weapon + 3000" in p.locator('[data-testid="item-cost-wording"]').inner_text().lower()


def test_rulebook_page_lists_all_204_headings_and_the_smaller_ones_indent(actor):
    a = actor("guest"); a.goto("rulebook")
    p = a.page
    p.wait_for_selector(".rsec")
    assert p.locator(".rsec").count() == 204
    assert p.locator("#rbindex button.l6").count() == 92 and p.locator("#rbindex button.l5").count() == 56
    pad = p.evaluate("[2,3,4,5,6].map(l => parseFloat(getComputedStyle(document.querySelector('#rbindex button.l' + l)).paddingLeft))")
    assert pad == sorted(pad) and len(set(pad)) == 5, f"each level indents further: {pad}"
    p.fill('[data-testid="rulebook-search"]', "choose a race")
    p.wait_for_timeout(300)
    assert p.locator("mark").count() >= 1
    assert p.locator("#rbtext a").count() == 0, "no per-section links"
    assert p.locator(".rbsearch a, .rb a").count() == 1, "one link to the official rulebook for the whole page"
