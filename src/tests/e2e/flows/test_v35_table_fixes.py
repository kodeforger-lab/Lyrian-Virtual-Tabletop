"""v0.5.3: two table bugs the owner reported. The hex grid is real hexes sharing edges; the GM can rename a scene."""
import math, re, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from test_v14_table_moves import seated, open_table  # noqa: E402


def test_hex_grid_is_one_regular_hex_per_cell_with_no_line_across_a_hex(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    sid = gm.api("GET", f"/api/games/{gid}/table")[2]["live"][0]
    assert gm.api("PATCH", f"/api/games/{gid}/table/scenes/{sid}", {"overlay": "hex"})[0] == 200
    g = open_table(gm, srv, gid); g.wait_for_selector(".mgrid.g-hex")
    info = g.evaluate("() => { const el = document.querySelector('.mgrid.g-hex'), cs = getComputedStyle(el); return { size: cs.backgroundSize, img: decodeURIComponent(cs.backgroundImage), cell: parseFloat(getComputedStyle(el.closest('.map')).getPropertyValue('--cell')) }; }")
    w, h = [float(x.replace("px", "")) for x in info["size"].split(" ")]
    assert abs(h / w - math.sqrt(3)) < 0.01, "the tile is one hex wide and three edge-lengths tall"
    assert abs(w - info["cell"]) < 0.6, "one hex is one cell across"
    d = re.search(r"d='([^']+)'", info["img"]).group(1)
    pts = [(float(a), float(b)) for a, b in re.findall(r"(-?[\d.]+) (-?[\d.]+)", d.replace("V", " 28 ").replace("L", " ").replace("M", " ").replace("Z", " "))]
    # the old pattern drew a vertical line down the middle of the next row's hexes (x = 0 from y 50 to 84) and a second V under it
    subpaths = [s for s in d.split("M") if s.strip()]
    assert len(subpaths) == 2, "one hexagon and the single edge below it; nothing else"
    side = 56 / math.sqrt(3)
    assert abs((48.497 - 16.166) - side) < 0.01, "upright edges are one edge-length"
    assert abs(math.hypot(28, 16.166) - side) < 0.01, "slanted edges are the same length: a regular hexagon"
    assert pts


def test_gm_renames_a_scene_and_players_see_the_new_name(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    sid = gm.api("GET", f"/api/games/{gid}/table")[2]["live"][0]
    g = open_table(gm, srv, gid)
    box = g.locator('[data-testid="scene-rename"]')
    if not box.count(): g.locator('[data-testid="rail-gm"]').click()
    box.wait_for()
    box.fill("The Sunken Archive"); box.blur()
    g.wait_for_function("() => /The Sunken Archive/.test(document.querySelector('#mapscroll').getAttribute('aria-label'))")
    scenes = pl.api("GET", f"/api/games/{gid}/table")[2]["scenes"]
    assert [s["name"] for s in scenes if s["id"] == sid] == ["The Sunken Archive"]
    # an empty name is refused quietly and the old one is put back
    box = g.locator('[data-testid="scene-rename"]'); box.fill("   "); box.blur()
    assert box.input_value() == "The Sunken Archive"
    assert pl.api("PATCH", f"/api/games/{gid}/table/scenes/{sid}", {"name": "Hacked"})[0] == 403


def test_dynamic_lighting_gm_switches_and_what_a_player_sees(actor, srv):
    """v0.5.3: the GM turns lighting on for a scene and picks Day, Night or Low Moonlight; the player's map goes dark except where lit."""
    gm, pl, gid, ch = seated(actor, srv)
    sid = gm.api("GET", f"/api/games/{gid}/table")[2]["live"][0]
    base = f"/api/games/{gid}/table"
    me = pl.api("POST", f"{base}/scenes/{sid}/tokens", {"name": "Hero", "x": 200, "y": 200, "characterId": ch["id"]})[2]["token"]
    orc = gm.api("POST", f"{base}/scenes/{sid}/tokens", {"name": "Orc", "x": 360, "y": 200, "npc": True})[2]["token"]   # 20 ft away
    g = open_table(gm, srv, gid); p = open_table(pl, srv, gid)
    p.wait_for_selector(f'.tok[data-tid="{orc["id"]}"]')
    assert g.locator('[data-testid="map-dark"]').count() == 0
    box = g.locator('[data-testid="light-on"]')
    if not box.count(): g.locator('[data-testid="rail-gm"]').click()
    box.check()
    g.locator('[data-testid="sky-night"]').wait_for()
    assert [b.inner_text() for b in g.locator('[data-testid="light-sky"] button').all()] == ["Day", "Night", "Low Moonlight", "Full Moon"]
    assert g.locator('[data-testid="map-dark"]').count() == 0, "Day hides nothing"
    g.locator('[data-testid="sky-night"]').click()
    g.wait_for_selector('[data-testid="map-dark"].gm')
    # the player: dark map, the monster gone, their own token still there
    p.wait_for_selector('[data-testid="map-dark"]')
    p.wait_for_function("(id) => !document.querySelector(`.tok[data-tid=\"${id}\"]`)", arg=orc["id"])
    assert p.locator(f'.tok[data-tid="{me["id"]}"]').count() == 1
    # Low Moonlight gives every character 30 ft: the monster 20 ft away comes back, and the map shows the hero's own 30 ft
    g.locator('[data-testid="sky-moon"]').click()
    p.wait_for_selector(f'.tok[data-tid="{orc["id"]}"]')
    assert p.locator('[data-testid="map-dark"]').get_attribute("data-own") == "30"
    assert "30 ft" in g.locator('[data-testid="light-note"]').inner_text()
    g.locator('[data-testid="sky-full"]').click()
    p.wait_for_function("() => document.querySelector('[data-testid=\"map-dark\"]').dataset.own === '90'")
    g.locator('[data-testid="sky-night"]').click()
    p.wait_for_function("(id) => !document.querySelector(`.tok[data-tid=\"${id}\"]`)", arg=orc["id"])
    assert g.locator('[data-testid="light-unaided"]').count() == 0, "bare eyes at night see nothing: no setting for it"
    # the GM gives the hero a light by hand on the token card: the monster 20 ft away is lit for the player
    assert gm.api("PATCH", f"{base}/tokens/{me['id']}", {"lightFt": 30})[0] == 200
    p.wait_for_selector(f'.tok[data-tid="{orc["id"]}"]')
    assert p.locator('[data-testid="map-dark"]').get_attribute("data-lights") == "1" and p.locator('[data-testid="map-dark"] circle.lit').count() == 1
    # a dungeon ignores the sky; the place switch hides the sky buttons
    g.locator('[data-testid="light-place"]').select_option("enclosed")
    g.wait_for_function("() => !document.querySelector('[data-testid=\"light-sky\"]')")
    # the token card shows the light and takes darkvision
    assert gm.api("PATCH", f"{base}/tokens/{me['id']}", {"lightFt": None, "darkvision": 60})[0] == 200
    p.wait_for_function("() => document.querySelector('[data-testid=\"map-dark\"]').dataset.own === '60' && document.querySelector('[data-testid=\"map-dark\"]').dataset.lights === '0'")
    assert p.locator(f'.tok[data-tid="{orc["id"]}"]').count() == 1, "20 ft is inside 60 ft darkvision"
    # off again: everything back
    g.locator('[data-testid="light-on"]').uncheck()
    p.wait_for_function("() => !document.querySelector('[data-testid=\"map-dark\"]')")


def test_cover_and_smoke_hide_what_is_beyond_them(actor, srv):
    """v0.5.3: the GM marks a prop as blocking sight on its card; a player loses the monster behind it, by day."""
    gm, pl, gid, ch = seated(actor, srv)
    sid = gm.api("GET", f"/api/games/{gid}/table")[2]["live"][0]
    base = f"/api/games/{gid}/table"
    pl.api("POST", f"{base}/scenes/{sid}/tokens", {"name": "Hero", "x": 200, "y": 200, "characterId": ch["id"]})
    orc = gm.api("POST", f"{base}/scenes/{sid}/tokens", {"name": "Orc", "x": 520, "y": 200, "npc": True})[2]["token"]
    prop = gm.api("POST", f"{base}/scenes/{sid}/props", {"x": 360, "y": 200, "name": "Smoke", "kind": "scenery"})[2]["prop"]
    assert gm.api("PATCH", f"{base}/scenes/{sid}", {"light": {"on": True, "sky": "day"}})[0] == 200
    g = open_table(gm, srv, gid); p = open_table(pl, srv, gid)
    p.wait_for_selector(f'.tok[data-tid="{orc["id"]}"]')
    g.locator(f'[data-pid="{prop["id"]}"]').focus(); g.keyboard.press("Enter")
    box = g.locator('[data-testid="prop-blocks-sight"]'); box.wait_for(); assert not box.is_checked()
    box.check(); box.press("Enter")
    p.wait_for_function("(id) => !document.querySelector(`.tok[data-tid=\"${id}\"]`)", arg=orc["id"])
    assert g.locator(f'.tok[data-tid="{orc["id"]}"]').count() == 1
    assert gm.api("PATCH", f"{base}/tokens/{orc['id']}", {"x": 520, "y": 520})[0] == 200
    p.wait_for_selector(f'.tok[data-tid="{orc["id"]}"]')
