"""v0.2.8 official wording: the builder shows the copied official text where it used to say the wording syncs from the Angel Sword site.
The console gate in conftest fails any flow that logs an error or makes a failing or off-origin request."""
import os
from lib.waits import advance, try_until
import pytest

MAIN = ["Power", "Focus", "Agility", "Toughness"]
SUB = ["Fitness", "Cunning", "Reason", "Awareness", "Presence"]
OLD = "Official wording syncs from the Angel Sword site."
SHOTS = os.path.join(os.path.dirname(__file__), "..", "out")


def place(page, tokens, keys):
    for tok, key in zip(tokens, keys):
        page.locator(f'[data-testid="token-{tok}"]').first.click()
        page.locator(f'[data-testid="slot-{key}"]').click()


def next_(page):
    advance(page)


def confirm_if_asked(page):
    try:
        page.locator('[data-testid="confirm-yes"]').click(timeout=700)
    except Exception:
        pass


def test_race_panel_shows_the_chosen_races_official_wording(actor):
    a = actor("user"); p = a.page
    a.goto("create")
    p.locator('[data-testid="game-lyrian"]').click(); next_(p)
    p.locator('[data-testid="race-demon"]').click()
    panel = p.locator('[data-testid="race-about"]')
    panel.wait_for()
    assert "Demon" in panel.inner_text()
    assert len(panel.locator(".official").all()) >= 3, "description, attributes and more are shown as written"
    # the primary-race cards no longer carry the old note once the wording is there (the Hybrid card has no official race record)
    for race in ("demon", "chimera", "fae", "human", "youkai"):
        card = p.locator(f'[data-testid="race-{race}"]')
        if card.count():
            assert OLD not in card.inner_text(), race
    os.makedirs(SHOTS, exist_ok=True)
    p.screenshot(path=os.path.join(SHOTS, "v08-race.png"), full_page=True)


def test_breakthrough_cards_and_class_and_item_windows_show_official_wording(actor):
    a = actor("user"); p = a.page
    a.goto("create")
    p.locator('[data-testid="game-lyrian"]').click(); next_(p)
    p.locator('[data-testid="race-chimera"]').click(); next_(p)
    p.locator('[data-testid="anc-bearfolk"]').click()
    about = p.locator('[data-testid="ancestry-about"]')
    about.wait_for()
    assert "Bearfolk" in about.inner_text() and len(about.locator(".official").all()) >= 2, "description and trait wording"
    assert "Traits sync from the official data." not in p.locator('[data-testid="anc-bearfolk"]').inner_text()
    p.screenshot(path=os.path.join(SHOTS, "v08-ancestry.png"), full_page=True)
    next_(p)
    place(p, [5, 4, 4, 3], MAIN); next_(p)
    place(p, [5, 4, 3, 2, 1], SUB); next_(p)
    next_(p)                                           # confirm stats -> breakthroughs
    assert p.locator('[data-testid="builder"]').get_attribute("data-step") == "bt"
    card = p.locator('[data-testid="bt-light-armor-training"]')
    card.locator(".official").wait_for()
    assert len(card.locator(".official").inner_text().strip()) > 20, "the breakthrough's wording is on its card"
    assert OLD not in card.inner_text()
    os.makedirs(SHOTS, exist_ok=True)
    p.screenshot(path=os.path.join(SHOTS, "v08-breakthroughs.png"), full_page=True)
    next_(p); confirm_if_asked(p)
    assert p.locator('[data-testid="builder"]').get_attribute("data-step") == "classes"

    # class window: the description and the level 2 ability wording arrive after the window opens
    p.locator('[data-testid="cls-fighter"]').click()
    win = p.locator('[data-testid="class-dialog"]')
    win.locator(".official").first.wait_for()
    text = win.inner_text()
    assert "Fighter's Journey" in text, "the key ability is named"
    assert "Charge" in text, "the level 2 ability is named"
    assert OLD not in text, "no row is left on the old note"
    p.screenshot(path=os.path.join(SHOTS, "v08-class.png"), full_page=True)
    win.locator('[data-act="close"]').first.click()
    # keep going to the equipment step to open an item window
    p.locator('[data-testid="cls-fighter"]').click()
    p.locator('[data-testid="cls-unlock"]').click()
    groups = p.locator('[data-testid="picks-dialog"] [data-act="wpick"]')
    for i in range(5):
        groups.nth(i).click()
    p.locator('[data-testid="picks-done"]').click()
    p.locator('[data-testid="class-dialog"] [data-act="close"]').first.click()
    next_(p); confirm_if_asked(p)                      # classes -> skills
    next_(p); confirm_if_asked(p)                      # skills -> equipment
    assert p.locator('[data-testid="builder"]').get_attribute("data-step") == "equip"
    p.locator('[data-testid="eq-search"]').fill("Adventurer's Kit")
    try_until(p, "() => { const e = document.querySelector('[data-act=itemopen]'); return !!e && /adventurer/i.test(e.textContent); }")
    p.locator('[data-act="itemopen"]').first.click()
    item = p.locator('[data-testid="item-dialog"]')
    item.locator(".official").first.wait_for()
    assert len(item.locator(".official").first.inner_text().strip()) > 20
    assert OLD not in item.inner_text()


@pytest.mark.allow_errors
def test_a_failed_official_request_leaves_the_old_note_and_breaks_nothing(actor):
    a = actor("user"); p = a.page
    p.route("**/api/official/**", lambda route: route.abort())
    a.goto("create")
    p.locator('[data-testid="game-lyrian"]').click(); next_(p)
    p.locator('[data-testid="race-chimera"]').click()
    assert OLD in p.locator(".bld-grid.races").inner_text(), "the old note stays when the wording cannot load"
    assert p.locator('[data-testid="race-about"]').count() == 0
    assert p.locator('[data-testid="bld-next"]').is_enabled(), "the builder still works"


# A real 1x1 webp as a stand-in for the official art, which is saved on this computer by scripts/fetch-official-art.mjs.
WEBP = bytes.fromhex("52494646") + bytes.fromhex("1a000000") + b"WEBPVP8L" + bytes.fromhex("0d0000002f000000100711118888fe0700")


def fake_art(p):
    import json as _json
    idx = {"installed": True, "count": 2, "rulesVersion": "0.13.3", "credit": "test", "art": {
        "class": {"acolyte": {"align": "top", "sm": "/art/official/class/1e259654-b060-4062-a134-51b5cae21bb1-sm.webp", "lg": "/art/official/class/1e259654-b060-4062-a134-51b5cae21bb1-lg.webp"}},
        "race": {"chimera": {"align": "center", "sm": "/art/official/race/0d45401a-6db2-4a99-8d1f-b8b3e917ee33-sm.webp", "lg": "/art/official/race/0d45401a-6db2-4a99-8d1f-b8b3e917ee33-lg.webp"}},
    }}
    p.route("**/api/official/art", lambda r: r.fulfill(status=200, content_type="application/json", body=_json.dumps(idx)))
    p.route("**/art/official/**", lambda r: r.fulfill(status=200, content_type="image/webp", body=WEBP))


def test_saved_official_art_fills_the_class_card_the_class_window_and_the_race_card(actor):
    a = actor("user"); p = a.page
    fake_art(p)
    a.goto("create")
    p.locator('[data-testid="game-lyrian"]').click(); next_(p)
    race = p.locator('[data-testid="race-chimera"] img.bld-img')
    race.wait_for(state="attached")
    assert race.get_attribute("src").endswith("-sm.webp")
    p.locator('[data-testid="race-chimera"]').click(); next_(p)
    p.locator('[data-testid="anc-bearfolk"]').click(); next_(p)
    place(p, [5, 4, 4, 3], MAIN); next_(p)
    place(p, [5, 4, 3, 2, 1], SUB); next_(p)
    next_(p); next_(p); confirm_if_asked(p)
    assert p.locator('[data-testid="builder"]').get_attribute("data-step") == "classes"
    card = p.locator('[data-testid="cls-acolyte"] img.bld-img')
    card.wait_for(state="attached")
    assert card.get_attribute("class").split() == ["bld-img", "top"], "cropped the way the official data says"
    assert card.get_attribute("alt") == "", "decorative: the name is already beside it"
    p.locator('[data-testid="cls-acolyte"]').click()
    big = p.locator('[data-testid="class-dialog"] img.bld-img')
    big.wait_for(state="attached")
    assert big.get_attribute("src").endswith("-lg.webp"), "the window uses the large picture"
    # a class with no saved art keeps its empty frame
    p.locator('[data-testid="class-dialog"] [data-act="close"]').first.click()
    assert p.locator('[data-testid="cls-adventurer"] img.bld-img').count() == 0
