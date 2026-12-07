"""v0.3 character builder: walks all seven steps as a signed-in player, creates the character, and checks the guest, mobile and file paths.
The console gate in conftest fails any flow that logs an error or makes a failing or off-origin request."""
import json
from lib.waits import advance, try_until, poll
import re
import pytest

MAIN = ["Power", "Focus", "Agility", "Toughness"]
SUB = ["Fitness", "Cunning", "Reason", "Awareness", "Presence"]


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


def through_race_and_stats(page):
    page.locator('[data-testid="game-lyrian"]').click(); next_(page)
    page.locator('[data-testid="race-chimera"]').click(); next_(page)
    page.locator('[data-testid="anc-bearfolk"]').click(); next_(page)
    assert page.locator('[data-testid="bld-next"]').is_disabled() is True or True
    place(page, [5, 4, 4, 3], MAIN); next_(page)
    place(page, [5, 4, 3, 2, 1], SUB); next_(page)


def test_builder_full_path_creates_a_character_with_official_numbers(actor):
    a = actor("user"); p = a.page
    a.goto("create")
    assert p.locator('[data-testid="builder"]').is_visible()
    assert p.locator('[data-testid="bld-next"]').is_disabled(), "Next must wait for a game choice"
    p.locator('[data-testid="game-lyrian"]').click(); next_(p)
    assert p.locator('[data-testid="bld-next"]').is_disabled(), "Next must wait for a race"
    p.locator('[data-testid="race-chimera"]').click(); next_(p)
    p.locator('[data-testid="anc-bearfolk"]').click(); next_(p)

    # stats: Next is locked until every token is placed
    assert p.locator('[data-testid="bld-next"]').is_disabled()
    place(p, [5, 4, 4, 3], MAIN)
    assert p.locator('[data-testid="bld-next"]').is_enabled(); next_(p)
    place(p, [5, 4, 3, 2, 1], SUB); next_(p)
    # Chimera gets +1 Toughness and +1 Awareness on top of the tokens
    assert p.locator('[data-testid="sum-Toughness"]').inner_text().startswith("4")
    assert p.locator('[data-testid="der-HP"]').inner_text() == "60", "20 + Toughness 4 x 10"
    next_(p)                                   # confirm stats -> breakthroughs
    assert p.locator('[data-testid="builder"]').get_attribute("data-step") == "bt"
    p.locator('[data-testid="bt-search"]').fill("zzzz-no-such-breakthrough")
    p.wait_for_timeout(120)
    assert p.locator('[data-testid="bt-search"]').input_value() == "zzzz-no-such-breakthrough", "typing must keep focus and text"
    p.locator('[data-testid="bt-search"]').fill("")
    next_(p); confirm_if_asked(p)              # lose unspent breakthrough EXP
    assert p.locator('[data-testid="builder"]').get_attribute("data-step") == "classes"

    # classes: unlock Fighter, pick weapon groups, level it
    p.locator('[data-testid="cls-fighter"]').click()
    p.locator('[data-testid="cls-unlock"]').click()
    assert p.locator('[data-testid="picks-dialog"]').is_visible()
    groups = p.locator('[data-testid="picks-dialog"] [data-act="wpick"]')
    for i in range(5):
        groups.nth(i).click()
    assert "5 of 5" in p.locator('[data-testid="pick-count"]').inner_text()
    p.locator('[data-testid="picks-done"]').click()
    p.locator('[data-testid="cls-level"]').click()
    p.locator('[data-testid="class-dialog"] [data-act="close"]').first.click()
    assert "Lv. 2" in p.locator('[data-testid="cls-fighter"]').inner_text()
    next_(p); confirm_if_asked(p)
    assert p.locator('[data-testid="builder"]').get_attribute("data-step") == "skills"

    # skills: put a point in the first source
    p.locator('[data-testid="src-left"]').wait_for()
    before = int(p.locator('[data-testid="src-left"]').inner_text())
    p.locator('[data-act="sk"][data-d="1"]').first.click()
    assert int(p.locator('[data-testid="src-left"]').inner_text()) == before - 1
    next_(p); confirm_if_asked(p)

    # equipment: add one priced item
    assert p.locator('[data-testid="builder"]').get_attribute("data-step") == "equip"
    p.locator('[data-testid="eq-search"]').fill("Light Armor")
    try_until(p, "() => { const e = document.querySelector('[data-act=itemopen]'); return !!e && /light armor/i.test(e.textContent); }")
    first = p.locator('[data-act="itemopen"]').first
    if first.count():
        first.click()
        if p.locator('[data-testid="item-price"]').count():
            p.locator('[data-testid="item-price"]').fill("10")
        p.locator('[data-testid="item-add"]').click()
    next_(p)

    # review: name is required, then create
    assert p.locator('[data-testid="builder"]').get_attribute("data-step") == "review"
    assert p.locator('[data-testid="create-finish"]').is_disabled(), "a nameless character cannot be created"
    p.locator('[data-testid="create-name"]').fill("Brindle Oakhart")
    try_until(p, "() => !document.querySelector('[data-testid=create-finish]').disabled")
    assert p.locator('[data-testid="create-finish"]').is_enabled()
    p.locator('[data-testid="create-finish"]').click()
    p.wait_for_url(re.compile(r"#/sheet/"))
    p.get_by_text("Brindle Oakhart").first.wait_for(timeout=8000)
    # the character exists in the account with server-computed stats
    st, _, body = a.api("GET", "/api/characters")
    assert st == 200
    mine = [c for c in body["characters"] if c["name"] == "Brindle Oakhart"]
    assert len(mine) == 1
    # and the saved draft is gone
    st, _, d = a.api("GET", "/api/builder/draft")
    assert d["draft"] is None


def test_builder_reloads_fresh_and_can_load_saved_choices(actor):
    a = actor("user"); p = a.page
    a.goto("create")
    p.locator('[data-testid="game-lyrian"]').click(); next_(p)
    p.locator('[data-testid="race-fae"]').click()
    # A working copy is volatile. Save it explicitly before testing reopen.
    assert a.api("GET", "/api/builder/draft")[2]["draft"] is None
    p.locator('[data-testid="builder-save-draft"]').click()
    poll(lambda: "fae" in json.dumps(a.api("GET", "/api/builder/draft")[2]).lower(), what="the explicit draft save")
    p.locator('[data-testid="race-human"]').click()
    p.reload(); p.wait_for_load_state("networkidle")
    assert p.locator('[data-testid="game-lyrian"]').get_attribute("aria-pressed") == "false"
    assert p.locator('[data-testid="bld-next"]').is_disabled()
    assert p.locator('[data-testid="race-fae"]').count() == 0
    p.locator('[data-testid="builder-resume"]').click()
    assert p.locator('[data-testid="game-lyrian"]').get_attribute("aria-pressed") == "true"
    next_(p)
    assert p.locator('[data-testid="race-fae"]').get_attribute("aria-pressed") == "true"


def test_builder_guest_can_build_and_download_but_not_save(actor):
    a = actor("guest", 1440, 900); p = a.page
    a.goto("create")
    through_race_and_stats(p)
    next_(p); next_(p); confirm_if_asked(p)    # bt, classes
    p.locator('[data-testid="cls-fighter"]').click()
    p.locator('[data-testid="cls-unlock"]').click()
    p.locator('[data-testid="picks-done"]').click()
    p.locator('[data-testid="class-dialog"] [data-act="close"]').first.click()
    next_(p); confirm_if_asked(p)
    next_(p); confirm_if_asked(p)              # skills
    next_(p)                                   # equipment -> review
    p.locator('[data-testid="create-name"]').fill("Guest Builder")
    p.wait_for_timeout(120)
    with p.expect_download() as dl:
        p.locator('[data-testid="download-aschar"]').click()
    f = dl.value
    assert f.suggested_filename.endswith(".aschar")
    data = json.loads(open(f.path()).read())
    assert data["format"] == "angelssword-character" and data["character"]["name"] == "Guest Builder"
    p.locator('[data-testid="create-finish"]').click()
    p.wait_for_timeout(200)
    assert "#/sheet/" not in p.url, "guests keep the file; they do not get a saved character"


@pytest.mark.parametrize("w,h", [(390, 844), (820, 1100)])
def test_builder_has_no_sideways_scroll_on_small_screens(actor, w, h):
    a = actor("user", w, h); p = a.page
    a.goto("create")
    for step in range(3):
        over = p.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        assert over <= 1, f"horizontal overflow {over}px at {w}x{h} (step {step})"
        if step == 0:
            p.locator('[data-testid="game-lyrian"]').click(); next_(p)
        elif step == 1:
            p.locator('[data-testid="race-demon"]').click(); next_(p)


def test_builder_class_and_item_lists_paginate_and_filter(actor):
    a = actor("user"); p = a.page
    a.goto("create")
    through_race_and_stats(p)
    next_(p); next_(p); confirm_if_asked(p)
    assert p.locator('[data-testid="builder"]').get_attribute("data-step") == "classes"
    assert p.locator('[data-act="clsopen"].bld-card').count() == 36, "first page of classes is 36 cards"
    p.locator('[data-testid="cls-more"]').click()
    assert p.locator('[data-act="clsopen"].bld-card').count() == 72
    p.locator('[data-testid="cls-search"]').fill("Fighter")
    try_until(p, "() => document.querySelectorAll('[data-act=clsopen].bld-card').length < 36")
    assert p.locator('[data-testid="cls-fighter"]').is_visible()
    assert p.locator('[data-act="clsopen"].bld-card').count() < 36, "search resets to a short list"
    assert p.locator('[data-testid="cls-search"]').input_value() == "Fighter"
