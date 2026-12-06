"""v0.5.18: the world map fills the page under the top bar, and its tools float over it."""
from wm_util import open_list


def _box(p, sel): return p.locator(sel).bounding_box()


def test_the_map_fills_the_page_and_the_tools_float_over_it(actor):
    admin = actor("staff-admin", w=1440, h=860)
    admin.api("POST", "/api/staff/regional-maps", {"name": "Fullscreen test", "worldX": 500, "worldY": 500})
    pl = actor("user", w=1440, h=860).goto("worldmap"); p = pl.page; p.locator('[data-testid="wm-full"]').wait_for()
    p.wait_for_function("() => document.querySelector('[data-testid=\"wm-full\"]').style.width")
    full, main, top = _box(p, '[data-testid="wm-full"]'), _box(p, "main"), _box(p, "header")
    assert abs(full["x"] - main["x"]) < 2 and abs(full["width"] - main["width"]) < 2, "edge to edge across the page area"
    assert abs(full["y"] - (top["y"] + top["height"])) < 3 and abs(full["y"] + full["height"] - 860) < 3, "from the top bar to the bottom of the window"
    assert p.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), "no sideways scroll"
    # everything else floats over the map
    # v0.5.19: the list starts closed on the world map; the search box and the bar under the map float there too
    assert p.locator('[data-testid="wm-info"]').count() == 0
    open_list(p)
    for t in ("wm-head", "wm-zoomer", "wm-menu", "wm-info", "wm-search", "wm-bar"):
        b = _box(p, f'[data-testid="{t}"]'); assert b["x"] >= full["x"] and b["x"] + b["width"] <= full["x"] + full["width"] + 1 and b["y"] >= full["y"], t
        assert p.locator(f'[data-testid="{t}"]').evaluate("(e) => getComputedStyle(e).position") == "absolute", t
    assert p.locator('[data-testid="wm-head"] h1').count() == 1 and p.locator('[data-testid="wm-menu"] [data-testid="wm-edit"]').count() == 0, "a player has no staff tools"
    # an open panel never hides the map: the map sits beside it. Closing the panel gives the map the room.
    st, info = _box(p, '[data-testid="wm-stage"]'), _box(p, '[data-testid="wm-info"]'); assert st["x"] >= info["x"] + info["width"]
    assert p.locator('[data-testid="wm-region-link"]:has-text("Fullscreen test")').count() == 1
    p.locator('[data-testid="wm-info-close"]').click(); p.wait_for_function("() => !document.querySelector('[data-testid=\"wm-info\"]')")
    st2 = _box(p, '[data-testid="wm-stage"]'); assert st2["width"] > st["width"] + 100
    tog = p.locator('[data-testid="wm-info-toggle"]'); assert tog.get_attribute("aria-pressed") == "false" and tog.get_attribute("aria-label") == "Show what is on this map"
    # zoomed in, the map is larger than the screen and is dragged about
    p.locator('[data-testid="wm-zoomer"] [aria-label="Zoom in"]').click(); p.locator('[data-testid="wm-zoomer"] [aria-label="Zoom in"]').click()
    p.wait_for_function("() => { const s = document.querySelector('[data-testid=\"wm-scroll\"]'); return s.scrollWidth > s.clientWidth + 100; }")
    before = p.evaluate("() => { const s = document.querySelector('[data-testid=\"wm-scroll\"]'); s.scrollLeft = 300; s.scrollTop = 200; return [s.scrollLeft, s.scrollTop]; }")
    cx, cy = full["x"] + full["width"] / 2, full["y"] + full["height"] / 2 + 150
    p.mouse.move(cx, cy); p.mouse.down(); p.mouse.move(cx - 120, cy - 80, steps=6); p.mouse.up()
    after = p.evaluate("() => { const s = document.querySelector('[data-testid=\"wm-scroll\"]'); return [s.scrollLeft, s.scrollTop]; }")
    assert after[0] >= before[0] + 100 and after[1] >= before[1] + 60, (before, after)
    tog.click(); p.locator('[data-testid="wm-info"]').wait_for()


def test_staff_tools_sit_in_their_own_panel_beside_the_map(actor):
    admin = actor("staff-admin", w=1440, h=860).goto("worldmap"); a = admin.page; a.locator('[data-testid="wm-full"]').wait_for()
    a.locator('[data-testid="wm-menu"] [data-testid="wm-edit"]').click(); a.locator('[data-testid="wm-editp"]').wait_for()
    st, ed, info = _box(a, '[data-testid="wm-stage"]'), _box(a, '[data-testid="wm-editp"]'), _box(a, '[data-testid="wm-info"]')
    assert info["x"] + info["width"] <= st["x"] and st["x"] + st["width"] <= ed["x"], "the map sits between the two panels, under neither"
    z = _box(a, '[data-testid="wm-zoomer"]'); assert z["x"] + z["width"] <= ed["x"]
    assert a.locator('[data-testid="wm-editp"] [data-testid="wm-fogtool"]').is_visible()


def test_on_a_phone_the_map_has_the_screen_and_the_list_opens_when_asked(actor):
    pl = actor("user", w=390, h=800).goto("worldmap"); p = pl.page; p.locator('[data-testid="wm-full"]').wait_for()
    p.wait_for_function("() => document.querySelector('[data-testid=\"wm-full\"]').style.width")
    full = _box(p, '[data-testid="wm-full"]'); assert abs(full["width"] - 390) < 2 and p.locator('[data-testid="wm-info"]').count() == 0
    bar = _box(p, ".tabbar"); assert full["y"] + full["height"] <= bar["y"] + 2, "clear of the menu bar at the bottom"
    z = _box(p, '[data-testid="wm-zoomer"]'); assert z["y"] + z["height"] <= bar["y"]
    p.locator('[data-testid="wm-info-toggle"]').click(); p.locator('[data-testid="wm-info"]').wait_for()
    st, info = _box(p, '[data-testid="wm-stage"]'), _box(p, '[data-testid="wm-info"]'); assert st["y"] + st["height"] <= info["y"] + 2
    assert p.evaluate("() => document.documentElement.scrollWidth <= innerWidth")
