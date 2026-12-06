"""v0.5.16: the homebrew creator's bottom bar is the last section of the form, not a panel pinned over it (K-63); and a monster or an NPC
has two buttons, Random stats and Random abilities."""
from test_v31_homebrew_builders import _open


def test_the_bottom_bar_stays_at_the_end_of_the_form_and_does_not_ride_over_it(actor):
    a, p = _open(actor); a.page.set_viewport_size({"width": 1280, "height": 620})
    bar = p.locator('[data-testid="hb-bar"]')
    assert bar.evaluate("(e) => getComputedStyle(e).position") == "static"
    # at the top of a long form the bar is far below the window, where it belongs
    p.evaluate("() => window.scrollTo(0, 0)"); assert bar.bounding_box()["y"] > 620
    # every field can be reached without the bar lying over it
    for tid in ("hb-name", "hb-random-stats", "hb-action-add"):
        el = p.locator(f'[data-testid="{tid}"]'); el.scroll_into_view_if_needed(); b = el.bounding_box()
        top = p.evaluate("([x, y]) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest('[data-testid=\"hb-bar\"]')); }", [b["x"] + b["width"] / 2, b["y"] + b["height"] / 2])
        assert not top, tid
    # and it is still there, with its buttons, at the end
    bar.scroll_into_view_if_needed(); assert bar.locator('[data-testid="hb-save"]').is_visible()
    form = p.locator("form.hbb-form"); assert form.evaluate("(f) => f.lastElementChild.dataset.testid") == "hb-bar"


def test_random_stats_and_random_abilities_fill_a_monster_and_it_saves(actor):
    a, p = _open(actor)
    assert p.locator('[data-testid="hb-random-stats"]').text_content() == "Random stats" and p.locator('[data-testid="hb-random-abilities"]').text_content() == "Random abilities"
    assert "Grunt" in p.locator('[data-testid="hb-random-stats-note"]').text_content()
    p.locator('[data-testid="hb-name"]').fill("Rolled Horror")
    p.locator('[data-testid="hb-rank"]').select_option("Boss")
    p.locator('[data-testid="hb-random-stats"]').click()
    p.wait_for_function("() => /Rolled for a Boss/.test(document.querySelector('[data-testid=\"hb-random-stats-note\"]').textContent)")
    vals = {n: int(p.locator(f'#hb-main-{n}').input_value()) for n in ("Focus", "Power", "Agility", "Toughness")}
    assert all(1 <= v <= 9 for v in vals.values()) and 21 <= sum(vals.values()) <= 25, vals
    hp = int(p.locator('#hb-derived-HP').input_value()); assert 120 <= hp <= 340
    assert p.locator('[data-testid="hb-name"]').input_value() == "Rolled Horror", "nothing else in the form is touched"
    # rolling again asks first, because it replaces what is there
    p.locator('#hb-main-Power').fill("9"); p.locator('[data-testid="hb-random-stats"]').click()
    p.locator('[data-testid="confirm-no"]').click(); assert p.locator('#hb-main-Power').input_value() == "9"
    # abilities: official ones, and the count for a Boss
    p.locator('[data-testid="hb-random-abilities"]').click()
    p.wait_for_function("() => /Drawn for a Boss: 3 always-on and 4 active/.test(document.querySelector('[data-testid=\"hb-random-abilities-note\"]').textContent)")
    assert p.locator('[data-list="abilities"]').count() == 3 and p.locator('[data-testid="hb-action"]').count() == 4
    first = p.locator('#hb-abilities-0-n').input_value(); assert first
    p.locator('[data-testid="hb-random-abilities"]').click(); p.locator('[data-testid="confirm-yes"]').click()
    p.wait_for_function("() => document.querySelectorAll('[data-testid=\"hb-action\"]').length === 4")
    p.locator('[data-testid="hb-save"]').click(); p.wait_for_selector('[data-testid="hb-saved"]')
    it = [x for x in a.api("GET", "/api/homebrew")[2]["items"] if x["name"] == "Rolled Horror"][0]
    assert len(it["abilities"]) == 3 and len(it["actions"]) == 4 and it["main"]["Power"] == 9 and it["derived"]["HP"] == hp


def test_an_npc_has_both_buttons_and_rolls_as_a_heroic(actor):
    a, p = _open(actor, "NPC")
    assert "Heroic" in p.locator('[data-testid="hb-random-stats-note"]').text_content()
    p.locator('[data-testid="hb-random-stats"]').click()
    p.wait_for_function("() => /Rolled for a Heroic/.test(document.querySelector('[data-testid=\"hb-random-stats-note\"]').textContent)")
    assert p.locator('#hb-derived-AP').input_value() == "4"
    total = sum(int(p.locator(f'#hb-main-{n}').input_value()) for n in ("Focus", "Power", "Agility", "Toughness")); assert 17 <= total <= 20
    p.locator('[data-testid="hb-random-abilities"]').click()
    p.wait_for_function("() => /2 always-on and 3 active/.test(document.querySelector('[data-testid=\"hb-random-abilities-note\"]').textContent)")
    # the other kinds have neither button
    a2, p2 = _open(actor, "Equipment"); assert p2.locator('[data-testid="hb-random-stats"]').count() == 0 and p2.locator('[data-testid="hb-random-abilities"]').count() == 0


def test_the_live_preview_is_not_shown_on_a_phone(actor):
    """v0.5.17: on a phone the homebrew creator shows the form only; on a wider screen the preview is still there."""
    a = actor("user", w=390, h=800).goto("homebrew"); p = a.page; p.wait_for_selector('[data-testid="hb-studio"]')
    live = p.locator('[data-testid="hb-live"]'); assert live.count() == 1 and not live.is_visible()
    assert live.evaluate("(e) => getComputedStyle(e).display") == "none"
    form = p.locator("form.hbb-form").bounding_box(); assert form["width"] > 300, "the form has the width"
    p.locator('[data-testid="hb-name"]').fill("Phone Beast"); p.locator('[data-testid="hb-save"]').scroll_into_view_if_needed(); p.locator('[data-testid="hb-save"]').click(); p.wait_for_selector('[data-testid="hb-saved"]')
    b = actor("user", w=1280, h=800).goto("homebrew"); b.page.wait_for_selector('[data-testid="hb-studio"]'); assert b.page.locator('[data-testid="hb-live"]').is_visible()
