"""FAQ page, world and regional maps, locations and permanent death (v0.3.5) in a real browser."""
import pytest
from test_v14_table_moves import seated


def region(admin, name="Saltmere"):
    return admin.api("POST", "/api/staff/regional-maps", {"name": name, "worldX": 300, "worldY": 400, "statusUpdate": "Harbour open.", "landmarks": [{"name": "Old Gate", "kind": "town", "x": 200, "y": 600}]})[2]["region"]


def test_faq_page_filters_and_help_links_to_it(actor):
    g = actor("guest").goto("help"); p = g.page
    assert p.locator('[data-testid="nav-faq"]').count() == 1
    p.locator('[data-testid="help-faq-link"]').click()
    p.wait_for_selector('[data-testid="faq-section"]')
    assert "#/faq" in p.url
    total = p.locator('[data-testid="faq-item"]').count()
    assert total >= 15 and p.locator('[data-testid="faq-section"]').count() >= 5
    # Every answer is a real disclosure that opens from the keyboard.
    first = p.locator('[data-testid="faq-item"]').first
    first.locator("summary").focus(); p.keyboard.press("Enter")
    assert first.get_attribute("open") is not None
    p.locator('[data-testid="faq-q"]').fill("fog")
    p.wait_for_function("() => document.querySelector('[data-testid=\"faq-count\"]').textContent.includes('match')")
    shown = p.locator('[data-testid="faq-item"]').count()
    assert 0 < shown < total and "fog" in p.locator('[data-testid="faq-item"]').first.inner_text().lower()
    assert p.evaluate("() => document.activeElement.id") == "faq-q", "typing keeps the search box focused"
    p.locator('[data-testid="faq-q"]').fill("zzzz-no-such-word")
    p.wait_for_selector('[data-testid="faq-none"]')
    p.locator('[data-testid="faq-help"]').click(); p.wait_for_selector('[data-testid="help-ask"]')


def test_staff_edit_the_maps_and_everyone_can_explore_them(actor):
    admin = actor("staff-admin").goto("worldmap"); a = admin.page
    a.locator('[data-testid="wm-edit"]').click()
    a.locator('[data-testid="ww-ann"]').fill("The northern pass is open.")
    a.locator('[data-testid="ww-save"]').click()
    a.wait_for_function("() => (document.querySelector('[data-testid=\"wm-announcement\"]') || {}).textContent === 'The northern pass is open.'")
    # Click the map to choose a spot, then add a regional map there.
    a.locator('[data-testid="wm-stage"]').scroll_into_view_if_needed()
    a.locator('[data-testid="wm-stage"]').click(position={"x": a.locator('[data-testid="wm-stage"]').bounding_box()["width"] * 0.25, "y": a.locator('[data-testid="wm-stage"]').bounding_box()["height"] * 0.25})
    assert abs(int(a.locator("#wr-x").input_value()) - 250) <= 15 and abs(int(a.locator("#wr-y").input_value()) - 250) <= 15
    name = "Testvale " + admin.me["id"][-4:] + str(len(admin.api("GET", "/api/world-map")[2]["regions"]))
    a.locator('[data-testid="wr-name"]').fill(name); a.locator('[data-testid="wr-add"]').click()
    a.wait_for_selector(f'[data-testid="wm-region-link"]:has-text("{name}")')
    a.locator(f'[data-testid="wm-region-link"]:has-text("{name}")').click()
    a.wait_for_selector('[data-testid="wm-region"]'); a.locator('[data-testid="wm-edit"]').click()
    a.wait_for_selector('[data-testid="wm-edit-region"]')
    a.locator('[data-testid="re-status"]').fill("Bridge out."); a.locator('[data-testid="re-save"]').click()
    a.wait_for_function("() => (document.querySelector('[data-testid=\"wm-status\"]') || {}).textContent === 'Bridge out.'")
    a.locator('[data-testid="lm-name"]').fill("Stone Bridge"); a.locator('[data-testid="lm-add"]').click()
    a.wait_for_selector('[data-testid="wm-pin-landmark"]')
    # A guest: no edit button, sees the update, drills in and comes back, can hide a layer.
    g = actor("guest").goto("worldmap"); p = g.page
    assert p.locator('[data-testid="wm-edit"]').count() == 0
    assert "northern pass" in p.locator('[data-testid="wm-announcement"]').inner_text()
    p.locator(f'[data-testid="wm-pin-region"]:has-text("{name}")').click()
    p.locator('[data-testid="wm-open-region"]').click()   # v0.5.19: a town opens its card first
    p.wait_for_selector('[data-testid="wm-region"]')
    assert "Bridge out." in p.locator('[data-testid="wm-status"]').inner_text() and "Stone Bridge" in p.locator('[data-testid="wm-landmarks"]').inner_text()
    p.locator("#wm-l-regions").uncheck()
    assert p.locator('[data-testid="wm-pin-landmark"]').count() == 0
    p.locator('[data-testid="wm-zoom"]').wait_for(); assert p.locator('[data-testid="wm-zoom"]').inner_text() == "100%"
    p.locator('[aria-label="Zoom in"]').click(); assert p.locator('[data-testid="wm-zoom"]').inner_text() == "150%"
    p.locator('[data-testid="wm-back"]').click(); p.wait_for_selector('[data-testid="wm-world"]')
    assert p.locator('[data-testid="nav-worldmap"]').count() == 1


def test_pick_on_world_map_for_a_character_and_the_game_room_has_no_session_marker(actor, srv):
    admin = actor("staff-admin"); reg = region(admin, "Pickford " + str(len(admin.api("GET", "/api/world-map")[2]["regions"])))
    gm, pl, gid, ch = seated(actor, srv)
    gm.goto(f"room/{gid}"); g = gm.page
    g.wait_for_selector('[data-testid="roster"]')
    assert g.locator('[data-testid="room-world"]').count() == 0 and g.locator('[data-testid="room-pick"]').count() == 0, "v0.3.9: a GM no longer places the session"
    # The player places their own character from the sheet.
    pl.goto(f"sheet/{ch['id']}"); p = pl.page
    assert p.locator('[data-testid="sheet-follow"]').count() == 0
    p.locator('[data-testid="sheet-pick"]').click()
    p.locator(f'[data-testid="wm-region-link"]:has-text("{reg["name"]}")').click()
    p.wait_for_selector('[data-testid="wm-landmarks"]')
    p.locator('[data-testid="wm-landmarks"] [data-testid="wm-choose"]').click()
    p.wait_for_selector('[data-testid="sheet-where"]')
    assert "Old Gate" in p.locator('[data-testid="sheet-where"]').inner_text()
    p.goto(f"{srv.url}/#/worldmap/{reg['slug']}"); p.wait_for_selector('[data-testid="wm-region"]')
    assert p.locator('[data-testid="wm-pin-mine"]').count() == 1 and p.locator('[data-testid="wm-pin-session"]').count() == 0
    assert p.locator("#wm-l-sessions").count() == 0


@pytest.mark.allow_errors   # the wrong-name attempt is refused with 400 on purpose
def test_confirm_death_makes_a_fallen_sheet_and_a_memorial(actor, srv):
    admin = actor("staff-admin"); reg = region(admin, "Lastfield " + str(len(admin.api("GET", "/api/world-map")[2]["regions"])))
    gm, pl, gid, ch = seated(actor, srv)
    pl.api("PATCH", f"/api/characters/{ch['id']}/world-location", {"regionId": reg["id"], "landmarkId": reg["landmarks"][0]["id"], "visibility": "friends"})
    gm.goto(f"room/{gid}"); g = gm.page
    g.locator('[data-testid="room-die"]').click()
    g.wait_for_selector('[data-testid="death-dialog"]')
    # A wrong name does nothing.
    g.locator('[data-testid="death-name"]').fill("Somebody Else"); g.locator('[data-testid="death-confirm"]').click()
    g.wait_for_timeout(400)
    assert pl.api("GET", f"/api/characters/{ch['id']}")[2]["character"]["lifeStatus"] == "alive"
    g.locator('[data-testid="death-name"]').fill(ch["name"]); g.locator('[data-testid="death-cause"]').fill("Fell holding the bridge.")
    g.locator('[data-testid="death-confirm"]').click()
    g.wait_for_function("() => !document.querySelector('[data-testid=\"death-dialog\"]')")
    assert pl.api("GET", f"/api/characters/{ch['id']}")[2]["character"]["lifeStatus"] == "dead"
    # The owner's sheet is a read-only memorial; the roster marks the character; the map shows where it fell.
    pl.goto(f"sheet/{ch['id']}"); p = pl.page
    txt = p.locator('[data-testid="sheet-fallen"]').inner_text()
    assert "Old Gate" in txt and "Fell holding the bridge." in txt
    assert p.locator('[data-testid="sheet-die"]').count() == 0 and p.locator('[data-testid="sheet-pick"]').count() == 0
    pl.goto("characters")
    assert p.locator('[data-testid="fallen-badge"]').count() == 1
    gm.goto(f"worldmap/{reg['slug']}")
    assert ch["name"] in g.locator('[data-testid="wm-memorials"]').inner_text() and g.locator('[data-testid="wm-pin-memorial"]').count() == 1
    assert g.locator('[data-testid="wm-pin-character"]').count() == 0
    # The owner turns the memorial off: it is gone for the GM.
    pl.goto(f"sheet/{ch['id']}")
    p.locator('[data-testid="sheet-memorial"]').uncheck(); p.wait_for_timeout(500)
    assert pl.api("GET", f"/api/characters/{ch['id']}")[2]["character"]["showMemorial"] is False
    g.reload(); g.wait_for_selector('[data-testid="wm-region"]')
    assert g.locator('[data-testid="wm-pin-memorial"]').count() == 0
