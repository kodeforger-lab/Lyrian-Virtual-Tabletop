"""Fog of unknown regions on the world map (v0.3.8) in a real browser: staff cover and reveal; players never see what is under it."""
from wm_util import open_list


def stage_click(page, fx, fy):
    st = page.locator('[data-testid="wm-stage"]'); st.scroll_into_view_if_needed(); b = st.bounding_box()
    st.click(position={"x": b["width"] * fx, "y": b["height"] * fy})


def test_staff_cover_a_region_with_fog_and_a_player_no_longer_sees_it(actor):
    admin = actor("staff-admin")
    n = str(len(admin.api("GET", "/api/world-map")[2]["regions"]))
    reg = admin.api("POST", "/api/staff/regional-maps", {"name": "Veilmoor " + n, "worldX": 700, "worldY": 300, "landmarks": [{"name": "Lone Tower", "x": 500, "y": 500}]})[2]["region"]
    admin.api("PUT", "/api/staff/world-map/fog", {"op": "all", "value": False})
    pl = actor("user"); pl.goto("worldmap"); p = pl.page; open_list(p)
    p.wait_for_selector(f'[data-testid="wm-region-link"]:has-text("{reg["name"]}")')
    assert p.locator('[data-testid="wm-fog"]').count() == 0 and p.locator('[data-testid="wm-fog-note"]').count() == 0
    assert p.locator('[data-testid="wm-fogtool"]').count() == 0, "players get no fog controls"

    admin.goto("worldmap"); a = admin.page
    a.locator('[data-testid="wm-edit"]').click()
    a.wait_for_selector('[data-testid="wm-fogtool"]')
    a.locator('[data-testid="wm-fogtool"]').select_option("cover")
    a.locator('[data-testid="wm-brush"]').select_option("5")
    stage_click(a, 0.70, 0.30)
    a.wait_for_selector('[data-testid="wm-fog"]')
    fog = admin.api("GET", "/api/world-map")[2]["world"]["fog"]
    assert fog.count("1") == 25 and fog[12 * 40 + 28] == "1"
    # Staff still see the region (through a lighter cover); the tool stays selected after the redraw.
    assert a.locator(f'[data-testid="wm-region-link"]:has-text("{reg["name"]}")').count() == 1
    assert a.locator('[data-testid="wm-fogtool"]').input_value() == "cover"
    assert "staff" in a.locator('[data-testid="wm-fog"]').get_attribute("class")

    pl.goto("home"); pl.goto("worldmap")
    p.wait_for_selector('[data-testid="wm-fog"]')
    assert p.locator(f'[data-testid="wm-region-link"]:has-text("{reg["name"]}")').count() == 0
    assert reg["name"] not in p.content(), "the hidden region's name is nowhere in the page"
    assert "staff" not in (p.locator('[data-testid="wm-fog"]').get_attribute("class") or "")
    assert p.locator('[data-testid="wm-fog-note"]').count() == 1
    # Its address answers "no such map" to a player.
    pl.goto(f"worldmap/{reg['slug']}")
    p.wait_for_selector('[data-testid="wm-back"]')
    assert "No such regional map" in p.inner_text("main")

    # Reveal the same spot: the region is back.
    a.locator('[data-testid="wm-fogtool"]').select_option("reveal")
    stage_click(a, 0.70, 0.30)
    a.wait_for_function("() => !document.querySelector('[data-testid=\"wm-fog\"]')")
    pl.goto("home"); pl.goto("worldmap")
    p.wait_for_selector(f'[data-testid="wm-region-link"]:has-text("{reg["name"]}")')

    # Both whole-map buttons ask first.
    a.locator('[data-testid="wm-fog-all"]').click()
    a.locator('[data-testid="confirm-yes"]').click()
    a.wait_for_selector('[data-testid="wm-fog"]')
    assert admin.api("GET", "/api/world-map")[2]["world"]["fog"].count("1") == 1600
    a.locator('[data-testid="wm-fog-none"]').click()
    a.locator('[data-testid="confirm-yes"]').click()
    a.wait_for_function("() => !document.querySelector('[data-testid=\"wm-fog\"]')")


def test_the_sheet_says_when_the_position_was_last_shared_and_the_map_lists_it(actor):
    admin = actor("staff-admin")
    admin.api("PUT", "/api/staff/world-map/fog", {"op": "all", "value": False})
    n = str(len(admin.api("GET", "/api/world-map")[2]["regions"]))
    reg = admin.api("POST", "/api/staff/regional-maps", {"name": "Sharewick " + n, "landmarks": [{"name": "Market", "x": 400, "y": 400}]})[2]["region"]
    pl = actor("user")
    ch = pl.api("POST", "/api/characters", {"name": "Mapped Hero", "main": {"Power": 3, "Focus": 3, "Agility": 3, "Toughness": 3}})[2]["character"]
    pl.goto(f"sheet/{ch['id']}"); p = pl.page
    p.wait_for_selector('[data-testid="sheet-world"]')
    assert p.locator('[data-testid="sheet-shared"]').count() == 0
    assert "not part of any game table" in p.locator('[data-testid="sheet-world"]').inner_text()
    pl.api("PATCH", f"/api/characters/{ch['id']}/world-location", {"regionId": reg["id"], "landmarkId": reg["landmarks"][0]["id"]})
    pl.goto("home"); pl.goto(f"sheet/{ch['id']}")
    p.wait_for_selector('[data-testid="sheet-shared"]')
    pl.goto("home"); pl.goto("worldmap"); open_list(p)
    p.wait_for_selector('[data-testid="wm-characters"]')
    assert "shared just now" in p.locator('[data-testid="wm-characters"]').inner_text()
