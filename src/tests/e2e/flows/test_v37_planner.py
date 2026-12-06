"""v0.5.5 the expedition planner (boards 11a and 11b): the expedition map, linking scenes, the Inspector, the scene tester."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from test_v14_table_moves import seated


def _plan(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    base = f"/api/games/{gid}/table"; sid = gm.api("GET", base)[2]["live"][0]
    gm.page.goto(f"{srv.url}/table.html?game={gid}&prep=1")
    gm.page.wait_for_selector('[data-testid="exp-board"]')
    return gm, pl, gid, ch, base, sid, gm.page


def test_expedition_map_names_saves_and_links_scenes(actor, srv):
    gm, pl, gid, ch, base, sid, g = _plan(actor, srv)
    assert g.locator('[data-testid="exp-node"]').count() == 1 and g.locator('[data-testid="win-exp"]').count() == 1
    assert g.locator('[data-testid="win-gm"]').count() == 0 and g.locator('[data-testid="win-insp"]').count() == 0, "only the Expedition window on the expedition map"
    assert "Nothing set up yet" in g.locator('[data-testid="exp-node"]').inner_text() and "of 7" not in g.locator('[data-testid="exp-board"]').inner_text()
    # name and save
    assert "Not saved yet" in g.locator('[data-testid="exp-saved"]').inner_text()
    g.locator('[data-testid="exp-name"]').fill("The road to the ruins"); g.locator('[data-testid="exp-save"]').click()
    g.wait_for_function("() => /Saved to your expeditions/.test(document.querySelector('[data-testid=\"exp-saved\"]').textContent)")
    assert gm.api("GET", "/api/expeditions")[2]["mine"][0]["name"] == "The road to the ruins"
    # add a scene, then link the first to it: pick from, pick to, choose a load zone both ways
    g.locator('[data-testid="exp-add"]').click(); g.wait_for_function("() => document.querySelectorAll('[data-testid=\"exp-node\"]').length === 2")
    g.locator('[data-testid="exp-link"]').click()
    nodes = g.locator('[data-testid="exp-node"]'); nodes.nth(0).click(); nodes.nth(1).click()
    dlg = g.locator('[data-testid="exp-link-dialog"]'); dlg.wait_for(); assert "A load zone" in dlg.inner_text() and "A prop that leads there" in dlg.inner_text() and "Both ways" in dlg.inner_text()
    g.locator('[data-testid="exp-link-save"]').click()
    g.wait_for_function("() => document.querySelectorAll('.explines line').length === 2")
    assert g.locator('.explabel').first.text_content().endswith("(to place)")
    # link to a brand new scene by a prop: link mode, pick from, then Add a scene
    g.locator('[data-testid="exp-link"]').click(); g.locator('[data-testid="exp-node"]').nth(0).click(); g.locator('[data-testid="exp-add"]').click()
    g.locator('#lk-n').fill("Hidden shrine"); g.locator('#lk-p').check(); g.locator('#lk-b').uncheck(); g.locator('[data-testid="exp-link-save"]').click()
    g.wait_for_function("() => document.querySelectorAll('[data-testid=\"exp-node\"]').length === 3 && document.querySelectorAll('.explines line').length === 3")
    # drag a scene: its place is kept
    n = g.locator('[data-testid="exp-node"]').nth(2); b = n.bounding_box()
    g.mouse.move(b["x"] + 20, b["y"] + 20); g.mouse.down(); g.mouse.move(b["x"] + 220, b["y"] + 90, steps=5); g.mouse.up()
    g.wait_for_function("(b) => fetch(b + '/expedition').then(r => r.json()).then(j => j.scenes.some(s => s.name === 'Hidden shrine' && s.mapx > 250))", arg=base)
    assert pl.api("GET", f"{base}/expedition")[0] == 403


def test_inspector_sets_up_a_scene_saves_it_and_returns(actor, srv):
    gm, pl, gid, ch, base, sid, g = _plan(actor, srv)
    cellar = gm.api("POST", f"{base}/scenes", {"name": "Cellar"})[2]["scene"]
    assert gm.api("POST", f"{base}/expedition/links", {"from": sid, "to": cellar["id"], "via": "zone"})[0] == 200
    g.reload(); g.wait_for_selector('[data-testid="exp-board"]')
    g.locator('[data-testid="exp-node"]').first.click(); g.locator('[data-testid="exp-open"]').click()
    insp = g.locator('[data-testid="inspector"]'); insp.wait_for(); assert g.locator('[data-testid="exp-board"]').count() == 0 and g.locator('[data-testid="win-gm"]').count() == 0
    assert [b.locator('.grow').inner_text() for b in g.locator('.psh').all()] == ["Map size and layout", "Dynamic lighting", "Token placement", "Prop placement", "Loot building", "Review", "Scene tester"]
    text = insp.inner_text(); assert "optional" not in text.lower() and "required" not in text.lower() and "of 7" not in text
    assert g.locator('[data-testid="puse-0"]').text_content() == "In use" and g.locator('[data-testid="puse-1"]').text_content() == "Not used"
    # step 1: the zone made on the expedition map waits to be placed; draw it on the map
    assert "To place" in g.locator('[data-testid="pzones"]').text_content()
    g.locator('[data-testid="pz-place"]').click()
    m = g.locator('.map').bounding_box(); g.mouse.move(m["x"] + 330, m["y"] + 300); g.mouse.down(); g.mouse.move(m["x"] + 450, m["y"] + 390, steps=4); g.mouse.up()
    g.wait_for_function("() => !/To place/.test(document.querySelector('[data-testid=\"pzones\"]').textContent)")
    # the zone can lead to a new scene made on the spot
    g.locator('[data-testid="pz-to"]').select_option("__new")
    g.wait_for_function("(b) => fetch(b).then(r => r.json()).then(j => j.scenes.length === 3)", arg=base)
    # step 2: lighting, with the same switches as the table
    g.locator('[data-testid="pstep-1"]').click(); g.locator('[data-testid="light-on"]').check()
    g.wait_for_function("() => document.querySelector('[data-testid=\"puse-1\"]').textContent === 'In use'")
    # Save scene, any time
    assert g.locator('[data-testid="psave"]').inner_text() == "Save scene"
    g.locator('[data-testid="psave"]').click(); g.wait_for_function("() => /Saved as prepared/.test(document.querySelector('[data-testid=\"psaved\"]').textContent)")
    # back to the expedition map: the scene shows what it uses
    assert "Return to the expedition map" in g.locator('[data-testid="planbar"]').inner_text()
    g.locator('[data-testid="exp-back"]').click(); g.wait_for_selector('[data-testid="exp-board"]')
    first = g.locator('[data-testid="exp-node"]').first.text_content(); assert "Saved" in first and "In use: Map layout, Lighting" in first


def test_scene_tester_shows_the_scene_as_a_player(actor, srv):
    gm, pl, gid, ch, base, sid, g = _plan(actor, srv)
    orc = gm.api("POST", f"{base}/scenes/{sid}/tokens", {"name": "Orc", "x": 400, "y": 200, "npc": True})[2]["token"]
    gm.api("POST", f"{base}/scenes/{sid}/tokens", {"name": "Lurker", "x": 480, "y": 200, "npc": True, "hidden": True})
    g.reload(); g.wait_for_selector('[data-testid="exp-board"]'); g.locator('[data-testid="exp-open"]').click()
    g.locator('[data-testid="pstep-6"]').click()
    assert g.locator('.tok').count() == 2
    g.locator('[data-testid="ptest-go"]').click()
    g.wait_for_function("() => document.querySelectorAll('.tok').length === 1")
    assert "1 token" in g.locator('[data-testid="ptest-note"]').inner_text() and "Scene tester" in g.locator('[data-testid="planbar"]').text_content()
    g.locator('[data-testid="ptest-stop"]').click(); g.wait_for_function("() => document.querySelectorAll('.tok').length === 2")


def test_your_expeditions_live_in_table_setup(actor, srv):
    """The owner: the list of saved expeditions belongs in table setup, outside the planner."""
    gm, pl, gid, ch = seated(actor, srv)
    base = f"/api/games/{gid}/table"
    assert gm.api("PUT", f"{base}/expedition", {"name": "First expedition"})[0] == 200
    first = gm.api("GET", "/api/expeditions")[2]["mine"][0]
    second = gm.api("POST", f"/api/expeditions/{first['id']}/copy", {})[2]["expedition"]
    gm.goto(f"setup/{gid}")
    card = gm.page.locator('[data-testid="setup-expeditions"]'); card.wait_for()
    assert gm.page.locator('[data-testid="exposition-planner"]').inner_text() == "Expedition planner"
    assert card.locator('[data-testid="exp-row"]').count() == 2 and card.locator('[data-testid="exp-active"]').count() == 1 and card.locator('[data-testid="exp-load"]').count() == 1
    live_before = gm.api("GET", base)[2]["live"]
    card.locator('[data-testid="exp-load"]').click(); gm.page.get_by_role("button", name="Load it").click()
    gm.page.wait_for_function("(id) => { const r = [...document.querySelectorAll('[data-testid=\"exp-row\"]')].find(e => e.querySelector('[data-testid=\"exp-active\"]')); return r && r.dataset.key === 'ex-' + id; }", arg=second["id"])
    assert gm.api("GET", base)[2]["live"] == live_before, "the table stays on its last scene"
    # share with friends
    box = card.locator('[data-testid="exp-share"]').first; box.check()
    gm.page.wait_for_function("() => fetch('/api/expeditions').then(r => r.json()).then(j => j.mine.some(x => x.vis === 'friends'))")
    # the planner itself has no list of saved expeditions
    gm.page.goto(f"{srv.url}/table.html?game={gid}&prep=1"); gm.page.wait_for_selector('[data-testid="exp-board"]')
    assert "Your expeditions" not in gm.page.locator('[data-testid="win-exp"]').inner_text() and gm.page.locator('[data-testid="exp-load"]').count() == 0


def test_links_are_edited_on_the_expedition_map(actor, srv):
    """v0.5.9: after a link is made it can be renamed, re-aimed, given a way back, and removed, from the expedition map."""
    gm, pl, gid, ch, base, sid, g = _plan(actor, srv)
    a = gm.api("POST", f"{base}/scenes", {"name": "Cellar"})[2]["scene"]; b = gm.api("POST", f"{base}/scenes", {"name": "Vault"})[2]["scene"]
    assert gm.api("POST", f"{base}/expedition/links", {"from": sid, "to": a["id"], "via": "zone"})[0] == 200
    assert gm.api("POST", f"{base}/expedition/links", {"from": sid, "to": a["id"], "via": "prop"})[0] == 200
    g.reload(); g.wait_for_selector('[data-testid="exp-board"]')
    links = lambda: next(s for s in gm.api("GET", f"{base}/expedition")[2]["scenes"] if s["id"] == sid)["links"]
    # a line's label picks its scene and puts the cursor in the link's name
    g.locator('[data-testid="exp-line-label"]').first.click()
    rows = g.locator('[data-testid="exp-link-row"]'); rows.first.wait_for(); assert rows.count() == 2
    zone = g.locator('[data-testid="exp-link-row"]', has_text="Load zone"); prop = g.locator('[data-testid="exp-link-row"]', has_text="Prop")
    # rename the load zone; re-aim the prop at the Vault
    zone.locator('[data-testid="exp-link-name"]').fill("Stairs down"); zone.locator('[data-testid="exp-link-name"]').press("Tab")
    g.wait_for_function("(b) => fetch(b + '/expedition').then(r => r.json()).then(j => j.scenes.some(s => s.links.some(l => l.label === 'Stairs down')))", arg=base)
    g.locator('[data-testid="exp-link-row"]', has_text="Prop").locator('[data-testid="exp-link-to"]').select_option(b["id"])
    g.wait_for_function("(a) => fetch(a.b + '/expedition').then(r => r.json()).then(j => j.scenes.some(s => s.links.some(l => l.via === 'prop' && l.to === a.v)))", arg={"b": base, "v": b["id"]})
    assert "Stairs down" in g.locator('[data-testid="exp-board"]').text_content()
    # add the way back for the load zone: the Cellar now links here, and the row says both ways
    g.locator('[data-testid="exp-link-row"]', has_text="Load zone").locator('[data-testid="exp-link-back"]').click()
    g.wait_for_function("(a) => fetch(a.b + '/expedition').then(r => r.json()).then(j => j.scenes.find(s => s.id === a.c).links.some(l => l.to === a.s))", arg={"b": base, "c": a["id"], "s": sid})
    g.wait_for_function("() => [...document.querySelectorAll('[data-testid=\"exp-link-row\"]')].some(r => /Both ways/i.test(r.textContent))")
    # remove both: the load zone goes; the prop stays on the map but leads nowhere
    n_props = len(gm.api("GET", f"{base}/scenes/{sid}/props")[2]["props"])
    g.locator('[data-testid="exp-link-row"]', has_text="Load zone").locator('[data-testid="exp-link-del"]').click()
    g.wait_for_function("() => document.querySelectorAll('[data-testid=\"exp-link-row\"]').length === 1")
    g.locator('[data-testid="exp-link-del"]').click(); g.wait_for_function("() => document.querySelectorAll('[data-testid=\"exp-link-row\"]').length === 0")
    assert links() == [] and len(gm.api("GET", f"{base}/scenes/{sid}/props")[2]["props"]) == n_props
    # and a different name saves a separate expedition
    g.locator('[data-testid="exp-name"]').fill("First"); g.locator('[data-testid="exp-save"]').click(); g.wait_for_function("() => /Saved to your expeditions/.test(document.querySelector('[data-testid=\"exp-saved\"]').textContent)")
    g.locator('[data-testid="exp-name"]').fill("Second"); g.locator('[data-testid="exp-save"]').click()
    g.wait_for_function("() => fetch('/api/expeditions').then(r => r.json()).then(j => j.mine.length === 2)")
    assert sorted(x["name"] for x in gm.api("GET", "/api/expeditions")[2]["mine"]) == ["First", "Second"]
