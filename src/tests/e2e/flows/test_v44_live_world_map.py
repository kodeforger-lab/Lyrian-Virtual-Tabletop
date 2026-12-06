"""v0.5.19: the world map as a live map (design draft C). Towns carry a count and a friend mark, opening a town lists who is in it,
an NPC has a hometown and a last seen place, and players drop 48-hour sightings that others can vote off the map."""
import pytest

STATS = {"Power": 3, "Focus": 3, "Agility": 3, "Toughness": 3}


def _n(admin): return str(len(admin.api("GET", "/api/world-map")[2]["regions"]))


def _hero(who, name, reg, vis):
    ch = who.api("POST", "/api/characters", {"name": name, "main": STATS})[2]["character"]
    assert who.api("PATCH", f"/api/characters/{ch['id']}/world-location", {"regionId": reg["id"], "visibility": vis})[0] == 200
    return ch


def _friends(a, b):
    q = a.api("POST", "/api/friends/requests", {"userId": b.me["id"]})[2]["request"]
    assert b.api("POST", f"/api/friends/requests/{q['id']}/accept")[0] == 200


def _town(admin, name, x, y):
    admin.api("PUT", "/api/staff/world-map/fog", {"op": "all", "value": False})
    return admin.api("POST", "/api/staff/regional-maps", {"name": f"{name} {_n(admin)}", "worldX": x, "worldY": y, "description": "A port town."})[2]["region"]


def _pin(p, reg): return p.locator(f'[data-testid="wm-pin-region"][data-id="{reg["id"]}"]')


def test_a_town_shows_a_count_and_a_friend_mark_and_lists_who_is_there_when_opened(actor):
    admin = actor("staff-admin"); town = _town(admin, "Livetown", 400, 400); empty = _town(admin, "Quietford", 700, 650)
    me, pal, loud, shy = actor("user", w=1440, h=860), actor("user"), actor("user"), actor("user")
    _friends(me, pal)
    _hero(me, "Misen Tengu", town, "private"); _hero(pal, "Pal Paladin", town, "friends"); _hero(loud, "Loud Bard", town, "public"); _hero(shy, "Shy Rogue", town, "private")
    me.goto("worldmap"); p = me.page; p.locator('[data-testid="wm-full"]').wait_for()
    assert p.locator('[data-testid="wm-info"]').count() == 0, "the map is the page: the list is closed until asked for"
    pin = _pin(p, town); pin.wait_for()
    # the number counts me, my friend and the public one; the private stranger is neither counted nor named anywhere
    assert pin.locator('[data-testid="wm-count"]').inner_text() == "3" and pin.locator('[data-testid="wm-friend-mark"] img').count() == 1
    assert pin.get_attribute("aria-label") == f"{town['name']}, 3 adventurers here, 1 of your friends or party among them"
    assert _pin(p, empty).locator('[data-testid="wm-count"]').count() == 0 and _pin(p, empty).locator('[data-testid="wm-friend-mark"]').count() == 0
    stage = p.locator('[data-testid="wm-stage"]').inner_text()
    assert "Pal Paladin" not in stage and "Loud Bard" not in stage and "Shy Rogue" not in p.content(), "nobody else is a named pin on the world map"
    assert "You: Misen Tengu" in p.locator('[data-testid="wm-pin-mine"]').inner_text()
    assert p.locator('[data-testid="wm-friend-mark"] img').first.evaluate("(i) => i.complete && i.naturalWidth > 0"), "the mark picture loads"
    # opening the town: the count, the friend line, then friends and party, then everyone who set their location to public
    pin.click(); card = p.locator('[data-testid="wm-card"]'); card.wait_for()
    assert card.locator('[data-testid="wm-card-name"]').inner_text() == town["name"] and "3 adventurers here" in card.locator('[data-testid="wm-town-count"]').inner_text()
    assert "1 of your friends or party is here" in card.locator('[data-testid="wm-town-friends"]').inner_text()
    near = card.locator('[data-testid="wm-town-near"] li'); assert near.count() == 2 and "Misen Tengu" in near.nth(0).inner_text() and "you" in near.nth(0).inner_text()
    assert "Pal Paladin" in near.nth(1).inner_text() and "friend" in near.nth(1).inner_text() and near.nth(1).locator("img").count() == 1
    assert "Loud Bard" in card.locator('[data-testid="wm-town-public"]').inner_text()
    heads = [h.text_content() for h in card.locator("h3").all()]; assert heads == ["Friends and party", "Everyone else (location set to public)"], heads
    assert _pin(p, town).get_attribute("class").find("picked") > 0
    # the card never covers the zoom buttons, and the map is not moved over for it
    cb, zb = card.bounding_box(), p.locator('[data-testid="wm-zoomer"]').bounding_box(); assert cb["x"] + cb["width"] <= zb["x"]
    # the friends layer hides the mark; the regions layer hides the towns
    p.locator('[data-testid="wm-chip-friends"]').click(); assert _pin(p, town).locator('[data-testid="wm-friend-mark"]').count() == 0
    assert p.locator('[data-testid="wm-chip-friends"]').get_attribute("aria-pressed") == "false"
    p.locator('[data-testid="wm-chip-friends"]').click(); p.locator('[data-testid="wm-chip-mine"]').click(); assert p.locator('[data-testid="wm-pin-mine"]').count() == 0
    # an empty town says so; "Move ... here" moves my character without leaving the map
    p.locator('[data-testid="wm-card-close"]').click(); assert p.locator('[data-testid="wm-card"]').count() == 0
    _pin(p, empty).click(); card.wait_for(); assert "No adventurers are here right now." in card.inner_text()
    card.locator('[data-testid="wm-move-here"]').click()
    p.wait_for_function("(id) => { const b = document.querySelector(`[data-testid=\"wm-pin-region\"][data-id=\"${id}\"] [data-testid=\"wm-count\"]`); return b && b.textContent === '1'; }", arg=empty["id"])
    assert _pin(p, town).locator('[data-testid="wm-count"]').inner_text() == "2"
    # the town's own map opens from the card
    card.locator('[data-testid="wm-open-region"]').click(); p.locator('[data-testid="wm-region"]').wait_for(); assert empty["slug"] in p.url
    # a guest is shown the public one only, and no mark
    g = actor("guest").goto("worldmap").page; gp = _pin(g, town); gp.wait_for()
    assert gp.locator('[data-testid="wm-count"]').inner_text() == "1" and gp.locator('[data-testid="wm-friend-mark"]').count() == 0
    assert g.locator('[data-testid="wm-drop"]').count() == 0 and g.locator('[data-testid="wm-findme"]').count() == 0, "dropping a sighting needs an account"


def test_search_finds_a_town_a_friend_and_my_character_and_find_me_opens_my_town(actor):
    admin = actor("staff-admin"); town = _town(admin, "Searchmoor", 300, 700)
    me, pal = actor("user", w=1440, h=860), actor("user"); _friends(me, pal)
    _hero(me, "Seeker Sol", town, "private"); _hero(pal, "Hidden Hazel", town, "friends")
    me.goto("worldmap"); p = me.page; _pin(p, town).wait_for()
    q = p.locator('[data-testid="wm-q"]'); q.click(); p.keyboard.type("hazel", delay=30)
    row = p.locator('[data-testid="wm-found-row"]'); row.first.wait_for()
    assert p.evaluate("() => document.activeElement.id") == "wm-q" and q.input_value() == "hazel", "typing keeps the search box"
    assert row.count() == 1 and "Hidden Hazel" in row.inner_text() and f"friend, in {town['name']}" in row.inner_text()
    row.click(); card = p.locator('[data-testid="wm-card"]'); card.wait_for()
    assert card.locator('[data-testid="wm-card-name"]').inner_text() == town["name"] and q.input_value() == "", "a friend's name opens the town they are in"
    q.fill("zzzz-nothing"); p.locator('[data-testid="wm-found-none"]').wait_for(); q.fill("")
    p.locator('[data-testid="wm-card-close"]').click()
    p.locator('[data-testid="wm-findme"]').click(); card.wait_for(); assert card.locator('[data-testid="wm-card-name"]').inner_text() == town["name"]
    # with no character on the map, Find my character says so
    other = actor("user").goto("worldmap").page; other.locator('[data-testid="wm-findme"]').click()
    other.wait_for_function("() => document.body.innerText.includes('None of your characters is on this map')")


def test_a_player_drops_a_sighting_others_vote_it_off_and_staff_set_the_number(actor):
    admin = actor("staff-admin"); admin.api("PUT", "/api/staff/world-map/fog", {"op": "all", "value": False})
    assert admin.api("PATCH", "/api/staff/world-map/sightings", {"votesToClear": 2})[0] == 200
    me = actor("user", w=1440, h=860).goto("worldmap"); p = me.page; p.locator('[data-testid="wm-bar"]').wait_for()
    for s in me.api("GET", "/api/world-map")[2]["sightings"]:
        if s["mine"]: me.api("DELETE", f"/api/world-map/sightings/{s['id']}")
    assert "0 of 3 of your sightings are out. Each stays 48 hours." in p.locator('[data-testid="wm-sight-note"]').inner_text()
    drop = p.locator('[data-testid="wm-drop"]'); assert drop.inner_text() == "Drop a sighting"; drop.click()
    assert drop.inner_text() == "Cancel" and drop.get_attribute("aria-pressed") == "true" and "Click the map where you saw it." in p.locator('[data-testid="wm-placing"]').inner_text()
    stage = p.locator('[data-testid="wm-stage"]'); st = stage.bounding_box(); stage.click(position={"x": st["width"] * 0.85, "y": st["height"] * 0.15})
    p.locator('[data-testid="wm-sight-dialog"]').wait_for(); p.locator('[data-testid="wm-sight-text"]').fill("A caravan heading north"); p.locator('[data-testid="wm-sight-save"]').click()
    pin = p.locator('[data-testid="wm-pin-sighting"]:has-text("A caravan heading north")'); pin.wait_for()
    mine = [s for s in me.api("GET", "/api/world-map")[2]["sightings"] if s["mine"]][0]
    assert abs(mine["x"] - 850) <= 15 and abs(mine["y"] - 150) <= 15, "it sits where the map was clicked"
    card = p.locator('[data-testid="wm-card"]'); card.wait_for()
    assert "Gone from the map in 48 hours" in card.inner_text() and "0 of 2 votes that it is no longer there. At 2 it leaves the map early." in card.locator('[data-testid="wm-sight-votes"]').inner_text()
    assert card.locator('[data-testid="wm-sight-vote"]').count() == 0 and card.locator('[data-testid="wm-sight-remove"]').inner_text() == "Remove my sighting", "nobody votes on their own"
    assert p.locator('[data-testid="wm-drop"]').inner_text() == "Drop a sighting" and p.locator('[data-testid="wm-placing"]').count() == 0
    # another player sees it without reloading, votes, and takes the vote back
    v1 = actor("user", w=1440, h=860).goto("worldmap"); a = v1.page
    a.locator('[data-testid="wm-pin-sighting"]:has-text("A caravan heading north")').click(); ac = a.locator('[data-testid="wm-card"]'); ac.wait_for()
    assert "Left by" in ac.inner_text() and ac.locator('[data-testid="wm-sight-remove"]').count() == 0
    vote = ac.locator('[data-testid="wm-sight-vote"]'); assert vote.inner_text() == "It is no longer there" and vote.get_attribute("aria-pressed") == "false"
    vote.click(); a.wait_for_function("() => document.querySelector('[data-testid=\"wm-sight-vote\"]').textContent === 'Take back my vote'")
    assert "1 of 2 votes" in ac.locator('[data-testid="wm-sight-votes"]').inner_text()
    p.wait_for_function("() => (document.querySelector('[data-testid=\"wm-sight-votes\"]') || {}).textContent.startsWith('1 of 2')", timeout=8000)
    vote.click(); a.wait_for_function("() => document.querySelector('[data-testid=\"wm-sight-votes\"]').textContent.startsWith('0 of 2')")
    vote.click(); a.wait_for_function("() => document.querySelector('[data-testid=\"wm-sight-votes\"]').textContent.startsWith('1 of 2')")
    # a second player's vote reaches the staff's number: the sighting leaves every open map
    v2 = actor("user", w=1440, h=860).goto("worldmap"); b = v2.page
    b.locator('[data-testid="wm-pin-sighting"]:has-text("A caravan heading north")').click(); b.locator('[data-testid="wm-sight-vote"]').click()
    b.wait_for_function("() => document.body.innerText.includes('That sighting was cleared by votes.')")
    for page in (b, a, p):
        page.wait_for_function("() => ![...document.querySelectorAll('[data-testid=\"wm-pin-sighting\"]')].some((e) => e.textContent.includes('A caravan heading north'))", timeout=8000)
    assert p.locator('[data-testid="wm-card"]').count() == 0, "the card of a sighting that is gone closes"
    # staff set the number from Edit maps
    admin.goto("worldmap"); s = admin.page; s.locator('[data-testid="wm-edit"]').click(); s.locator('[data-testid="ws-need"]').fill("7"); s.locator('[data-testid="ws-save"]').click()
    s.wait_for_function("() => document.body.innerText.includes('Saved.')")
    assert admin.api("GET", "/api/world-map")[2]["sightingRules"]["votesToClear"] == 7
    assert s.locator('[data-testid="wm-bar"]').count() == 0, "while staff edit, a click on the map places things, so the bar is put away"
    admin.api("PATCH", "/api/staff/world-map/sightings", {"votesToClear": 5})


def test_an_npc_at_home_has_no_pin_and_staff_send_it_away_from_its_card(actor):
    admin = actor("staff-admin", w=1440, h=860); home = _town(admin, "Hearthold", 150, 600); away = _town(admin, "Farport", 860, 620)   # clear of the spots other tests click
    maker = actor("user"); name = "Odile Varne " + maker.me["id"][-4:]
    st, _, made = maker.api("POST", "/api/homebrew", {"kind": "NPC", "name": name, "vis": "private", "region": home["name"]}); assert st == 200, made
    assert maker.api("POST", f"/api/homebrew/{made['item']['id']}/submit", {})[0] == 200
    assert admin.api("POST", f"/api/staff/homebrew/{made['item']['id']}/approve", {})[0] == 200
    npc = [n for n in admin.api("GET", "/api/world-map")[2]["npcs"] if n["name"] == name][0]; assert npc["regionId"] == home["id"] and npc["away"] is False
    admin.goto("worldmap"); a = admin.page; _pin(a, home).wait_for()
    assert a.locator(f'[data-testid="wm-pin-npc"][data-id="{npc["id"]}"]').count() == 0, "at home: no pin on the world map"
    _pin(a, home).click(); card = a.locator('[data-testid="wm-card"]'); card.wait_for()
    row = card.locator('[data-testid="wm-town-npc"]'); assert name in row.inner_text() and "lives here" in row.inner_text()
    row.click(); a.wait_for_function("() => document.querySelector('[data-testid=\"wm-card\"]').dataset.kind === 'npc'")
    assert f"Hometown: {home['name']}. At home, so there is no pin on the world map." in card.locator('[data-testid="wm-npc-line"]').inner_text()
    assert a.locator('[data-testid="wm-npc-home"]').input_value() == home["id"] and a.locator('[data-testid="wm-npc-seen"]').input_value() == ""
    # staff send the NPC away: a last seen pin appears there, and the hometown's list drops them
    a.locator('[data-testid="wm-npc-seen"]').select_option(away["id"])
    pin = a.locator(f'[data-testid="wm-pin-npc"][data-id="{npc["id"]}"]'); pin.wait_for(); assert "last seen" in pin.inner_text()
    assert f"Away from home: last seen in {away['name']}." in card.locator('[data-testid="wm-npc-line"]').inner_text()
    # a player sees the same without any staff controls
    pl = actor("user", w=1440, h=860).goto("worldmap"); p = pl.page
    p.locator(f'[data-testid="wm-pin-npc"][data-id="{npc["id"]}"]').click(); pc = p.locator('[data-testid="wm-card"]'); pc.wait_for()
    assert p.locator('[data-testid="wm-npc-staff"]').count() == 0 and "NPC, last seen" in pc.inner_text().replace("NPC, LAST SEEN", "NPC, last seen")
    pc.locator('[data-testid="wm-npc-town"]').click(); p.wait_for_function("() => document.querySelector('[data-testid=\"wm-card\"]').dataset.kind === 'region'")
    assert "visiting, last seen here" in pc.locator('[data-testid="wm-town-npc"]').inner_text()
    _pin(p, home).click(); p.wait_for_function("(n) => document.querySelector('[data-testid=\"wm-card-name\"]').textContent === n", arg=home["name"])
    assert pc.locator('[data-testid="wm-town-npc"]').count() == 0, "away from home, the hometown's list leaves them off"
    # back home: the pin goes
    a.locator('[data-testid="wm-npc-seen"]').select_option("")
    a.wait_for_function("(id) => !document.querySelector(`[data-testid=\"wm-pin-npc\"][data-id=\"${id}\"]`)", arg=npc["id"])


def test_on_a_phone_the_layers_fold_into_a_sheet_and_a_card_opens_from_the_bottom(actor):
    admin = actor("staff-admin"); town = _town(admin, "Pocketvale", 500, 450)
    pl = actor("user", w=390, h=800).goto("worldmap"); p = pl.page; p.locator('[data-testid="wm-bar"]').wait_for()
    assert not p.locator('[data-testid="wm-chips"]').is_visible() and p.locator('[data-testid="wm-layers-btn"]').is_visible() and p.locator('[data-testid="wm-drop"]').is_visible()
    bar, tab = p.locator('[data-testid="wm-bar"]').bounding_box(), p.locator(".tabbar").bounding_box(); assert bar["y"] + bar["height"] <= tab["y"] and bar["x"] >= 0 and bar["x"] + bar["width"] <= 390
    for t in ("wm-drop", "wm-layers-btn"): assert p.locator(f'[data-testid="{t}"]').bounding_box()["height"] >= 44, t
    p.locator('[data-testid="wm-layers-btn"]').click(); sheet = p.locator('[data-testid="wm-sheet"]'); sheet.wait_for()
    rows = sheet.locator(".wm-chip"); assert rows.count() == 6 and all(r.bounding_box()["height"] >= 44 for r in rows.all())
    assert [r.inner_text() for r in rows.all()][:2] == ["Regions and landmarks", "Your characters"]
    sheet.locator('[data-testid="wm-sheet-regions"]').click(); assert p.locator('[data-testid="wm-pin-region"]').count() == 0
    assert p.locator('[data-testid="wm-sheet-regions"]').get_attribute("aria-pressed") == "false"
    p.locator('[data-testid="wm-sheet-regions"]').click(); p.locator('[data-testid="wm-sheet-close"]').click(); assert p.locator('[data-testid="wm-sheet"]').count() == 0
    b = _pin(p, town).bounding_box(); p.mouse.click(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    card = p.locator('[data-testid="wm-card"]'); card.wait_for(); cb = card.bounding_box()
    assert cb["x"] >= 0 and cb["x"] + cb["width"] <= 390 and cb["y"] + cb["height"] <= bar["y"] + 1, "the card sits above the bar, inside the screen"
    assert p.evaluate("() => document.documentElement.scrollWidth <= innerWidth")
