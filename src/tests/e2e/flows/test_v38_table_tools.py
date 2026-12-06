"""v0.5.7: tokens are placed from the compendium, the eraser reaches drawings, the fog tool has brush and area select, and the right-click menus are back."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from test_v14_table_moves import seated, open_table


def _t(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    base = f"/api/games/{gid}/table"; sid = gm.api("GET", base)[2]["live"][0]
    return gm, pl, gid, ch, base, sid


def _scene(a, base, sid):
    return next(s for s in a.api("GET", base)[2]["scenes"] if s["id"] == sid)


def test_tokens_are_placed_from_the_compendium_not_a_rail_tool(actor, srv):
    gm, pl, gid, ch, base, sid = _t(actor, srv)
    gm.api("PATCH", f"/api/games/{gid}", {"settings": {"homebrew": True}})
    hb = gm.api("POST", "/api/homebrew", {"kind": "Monster", "name": "Bog Lurker", "vis": "private"})[2]["item"]
    prop = gm.api("POST", "/api/homebrew", {"kind": "Prop", "name": "Old Well", "vis": "private", "propKind": "scenery"})[2]["item"]
    g = open_table(gm, srv, gid)
    assert g.locator('[data-testid="rail-token"]').count() == 0, "no token tool on the rail"
    if not g.locator('[data-testid="comp"]').count(): g.locator('[data-testid="rail-comp"]').click()
    g.locator('[data-testid="comp"] .blist li').first.wait_for()
    # the official source's monsters: every row has the button
    rows = g.locator('[data-testid="comp"] .blist li'); n = rows.count(); assert n > 5 and g.locator('[data-testid="comp-row-place"]').count() == n
    row = g.locator('[data-testid="comp"] .blist li', has=g.locator('[data-testid="comp-official-entry"]')).first   # an official-source row, whatever else other tables have added
    first = row.locator('b').first.inner_text()
    row.locator('[data-testid="comp-row-place"]').click()
    g.wait_for_function("(a) => fetch(a.b).then(r => r.json()).then(j => j.scenes.find(s => s.id === a.s).tokens.some(t => t.name === a.n && t.hidden && t.npc))", arg={"b": base, "s": sid, "n": first[:40]})
    # NPCs and props too; races have none
    g.locator('[data-testid="comp-cat"]').select_option("races"); g.wait_for_timeout(400); assert g.locator('[data-testid="comp-row-place"]').count() == 0
    # the homebrew side: the monster and the prop
    g.locator('[data-testid="comptab-hb"]').click(); g.locator('[data-testid="comp-cat"]').select_option("all"); g.locator('[data-testid="comp-hb-entry"]').first.wait_for()
    assert g.locator('[data-testid="comp-row-place"]').count() == 2
    g.locator('li', has_text="Old Well").locator('[data-testid="comp-row-place"]').click()
    g.wait_for_function("(b) => fetch(b).then(r => r.json()).then(j => j.props.some(p => p.name === 'Old Well'))", arg=f"{base}/scenes/{sid}/props")
    g.locator('li', has_text="Bog Lurker").locator('[data-testid="comp-row-place"]').click()
    g.wait_for_function("(a) => fetch(a.b).then(r => r.json()).then(j => j.scenes.find(s => s.id === a.s).tokens.some(t => t.name === 'Bog Lurker'))", arg={"b": base, "s": sid})
    assert g.locator('[data-testid="comp-blank-token"]').count() == 1
    # a player's compendium has no place buttons
    p = open_table(pl, srv, gid)
    if not p.locator('[data-testid="comp"]').count(): p.locator('[data-testid="rail-comp"]').click()
    p.locator('[data-testid="comp"] .blist li').first.wait_for(); assert p.locator('[data-testid="comp-row-place"]').count() == 0 and p.locator('[data-testid="comp-blank-token"]').count() == 0


def test_the_eraser_erases_a_drawing(actor, srv):
    gm, pl, gid, ch, base, sid = _t(actor, srv)
    g = open_table(gm, srv, gid); m = g.locator('.map').bounding_box()
    g.locator('[data-testid="rail-line"]').click()
    g.mouse.move(m["x"] + 500, m["y"] + 300); g.mouse.down(); g.mouse.move(m["x"] + 640, m["y"] + 300, steps=5); g.mouse.up()
    g.wait_for_function("(a) => fetch(a.b).then(r => r.json()).then(j => j.scenes.find(s => s.id === a.s).marks.length === 1)", arg={"b": base, "s": sid})
    g.locator('[data-testid="rail-erase"]').click()
    b = g.locator('.mmarks [data-mid]').first.bounding_box()
    g.mouse.click(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    g.wait_for_function("(a) => fetch(a.b).then(r => r.json()).then(j => j.scenes.find(s => s.id === a.s).marks.length === 0)", arg={"b": base, "s": sid})
    # tokens still take a click with the layer changed: select and drag one
    tok = gm.api("POST", f"{base}/scenes/{sid}/tokens", {"name": "Orc", "x": 400, "y": 400, "npc": True})[2]["token"]
    g.locator('[data-testid="rail-select"]').click(); t = g.locator(f'.tok[data-tid="{tok["id"]}"]'); t.wait_for(); tb = t.bounding_box()
    g.mouse.move(tb["x"] + tb["width"] / 2, tb["y"] + tb["height"] / 2); g.mouse.down(); g.mouse.move(tb["x"] + 120, tb["y"] + 10, steps=5); g.mouse.up()
    g.wait_for_function("(a) => fetch(a.b).then(r => r.json()).then(j => j.scenes.find(s => s.id === a.s).tokens.find(t => t.id === a.t).x !== 400)", arg={"b": base, "s": sid, "t": tok["id"]})


def test_fog_brush_sizes_and_area_select(actor, srv):
    gm, pl, gid, ch, base, sid = _t(actor, srv)
    g = open_table(gm, srv, gid); m = g.locator('.map').bounding_box()
    assert g.locator('[data-testid="fog-opts"]').count() == 0
    g.locator('[data-testid="rail-fogcover"]').click(); opts = g.locator('[data-testid="fog-opts"]'); opts.wait_for()
    assert [b.inner_text() for b in opts.locator('button').all()] == ["Brush", "Area select", "1", "2", "3", "5"]
    ones = lambda: _scene(gm, base, sid)["fog"].count("1")
    g.mouse.click(m["x"] + 600, m["y"] + 300); g.wait_for_function("(a) => fetch(a.b).then(r => r.json()).then(j => j.scenes.find(s => s.id === a.s).fog.split('1').length - 1 === 1)", arg={"b": base, "s": sid})
    g.locator('[data-testid="fog-size-3"]').click(); g.mouse.click(m["x"] + 600, m["y"] + 420)
    g.wait_for_function("(a) => fetch(a.b).then(r => r.json()).then(j => j.scenes.find(s => s.id === a.s).fog.split('1').length - 1 === 10)", arg={"b": base, "s": sid})
    # area select: one drag covers a whole rectangle; the size buttons go
    g.locator('[data-testid="fog-area"]').click(); assert g.locator('[data-testid="fog-size-3"]').count() == 0
    before = ones(); g.mouse.move(m["x"] + 420, m["y"] + 520); g.mouse.down(); g.mouse.move(m["x"] + 560, m["y"] + 600, steps=4); g.mouse.up()
    g.wait_for_function("(a) => fetch(a.b).then(r => r.json()).then(j => j.scenes.find(s => s.id === a.s).fog.split('1').length - 1 >= a.n + 4)", arg={"b": base, "s": sid, "n": before})
    # reveal with area select clears it again
    g.locator('[data-testid="rail-fogreveal"]').click(); assert "Reveal fog" in g.locator('[data-testid="fog-opts"]').inner_text()
    g.mouse.move(m["x"] + 380, m["y"] + 260); g.mouse.down(); g.mouse.move(m["x"] + 700, m["y"] + 640, steps=4); g.mouse.up()
    g.wait_for_function("(a) => fetch(a.b).then(r => r.json()).then(j => !j.scenes.find(s => s.id === a.s).fog.includes('1'))", arg={"b": base, "s": sid})
    g.locator('[data-testid="rail-select"]').click(); assert g.locator('[data-testid="fog-opts"]').count() == 0


def test_right_click_menus_for_the_gm_and_for_players(actor, srv):
    gm, pl, gid, ch, base, sid = _t(actor, srv)
    me = pl.api("POST", f"{base}/scenes/{sid}/tokens", {"name": "Hero", "x": 600, "y": 300, "characterId": ch["id"]})[2]["token"]
    orc = gm.api("POST", f"{base}/scenes/{sid}/tokens", {"name": "Orc", "x": 700, "y": 300, "npc": True})[2]["token"]
    prop = gm.api("POST", f"{base}/scenes/{sid}/props", {"x": 620, "y": 320, "kind": "scenery", "name": "Statue"})[2]["prop"]
    g = open_table(gm, srv, gid); p = open_table(pl, srv, gid); menu = '[data-testid="ctx-menu"]'
    rows = lambda page: [b.inner_text() for b in page.locator(f'{menu} [role="menuitem"]').all()]
    # GM, on a token
    rc = lambda page, sel: page.locator(sel).dispatch_event("contextmenu", {"bubbles": True, "cancelable": True})   # as the Menu key does: no pointer position
    rc(g, f'.tok[data-tid="{orc["id"]}"]'); g.locator(menu).wait_for()
    assert rows(g) == ["Open this token", "Hide from players", "Remove from the map"] and g.locator(menu).get_attribute("aria-label") == "Orc"
    g.keyboard.press("ArrowDown"); g.keyboard.press("Enter")
    g.wait_for_function("(a) => fetch(a.b).then(r => r.json()).then(j => j.scenes.find(s => s.id === a.s).tokens.find(t => t.id === a.t).hidden === true)", arg={"b": base, "s": sid, "t": orc["id"]})
    assert g.locator(menu).count() == 0
    # GM, on a prop, then Escape
    rc(g, f'[data-pid="{prop["id"]}"]'); g.locator(menu).wait_for(); assert rows(g)[0] == "Open this prop"; g.keyboard.press("Escape"); assert g.locator(menu).count() == 0
    # GM, on the map: place here, blank token, and every tool
    m = g.locator('.map').bounding_box(); g.mouse.click(m["x"] + 420, m["y"] + 560, button="right"); g.locator(menu).wait_for()
    assert rows(g) == ["Place from the compendium here", "New blank token here", "Move", "Draw", "Line", "Eraser", "Measure", "Hide with fog", "Reveal fog", "Zone"]
    g.locator(f'{menu} [role="menuitem"]', has_text="Eraser").click(); g.wait_for_function("() => document.querySelector('[data-testid=\"rail-erase\"]').getAttribute('aria-pressed') === 'true'")
    # place from the compendium at the spot that was right-clicked
    g.mouse.click(m["x"] + 420, m["y"] + 560, button="right"); g.locator(f'{menu} [role="menuitem"]').first.click()
    g.locator('[data-testid="comp-place-note"]').wait_for(); assert "where you right-clicked" in g.locator('[data-testid="comp-place-note"]').inner_text()
    g.locator('[data-testid="comp"] .blist li').first.wait_for(); name = g.locator('[data-testid="comp"] .blist li b').first.inner_text()
    g.locator('[data-testid="comp-row-place"]').first.click()
    g.wait_for_function("(a) => fetch(a.b).then(r => r.json()).then(j => { const t = j.scenes.find(s => s.id === a.s).tokens.find(t => t.name === a.n); return t && Math.abs(t.x - 600) > 60; })", arg={"b": base, "s": sid, "n": name[:40]})
    # the player: own token, a prop, the map; never the GM's rows
    rc(p, f'.tok[data-tid="{me["id"]}"]'); p.locator(menu).wait_for()
    assert rows(p) == ["Open your character sheet", "Search around your token: Perception", "Search around your token: Roguecraft", "Search around your token: Magic"]; p.keyboard.press("Escape")
    rc(p, f'[data-pid="{prop["id"]}"]'); p.locator(menu).wait_for(); assert rows(p)[0] == "Use it"; p.keyboard.press("Escape")
    pm = p.locator('.map').bounding_box(); p.mouse.click(pm["x"] + 420, pm["y"] + 560, button="right"); p.locator(menu).wait_for()
    r = rows(p); assert r[:5] == ["Move", "Draw", "Line", "Eraser", "Measure"] and not any("fog" in x.lower() or "Zone" in x or "token here" in x for x in r)
    p.locator(f'{menu} [role="menuitem"]', has_text="Measure").click(); p.wait_for_function("() => document.querySelector('[data-testid=\"rail-measure\"]').getAttribute('aria-pressed') === 'true'")


def test_every_compendium_entry_can_be_read_on_the_table_and_the_page_links_to_its_source(actor, srv):
    """v0.5.8: on the table an official entry opens as the see-through card; on the Compendium page the card also links to the source."""
    gm, pl, gid, ch, base, sid = _t(actor, srv)
    p = open_table(pl, srv, gid)
    if not p.locator('[data-testid="comp"]').count(): p.locator('[data-testid="rail-comp"]').click()
    rows = p.locator('[data-testid="comp-official-entry"]'); rows.first.wait_for(); assert rows.count() + p.locator('[data-testid="comp-entry"]').count() == p.locator('[data-testid="comp"] .blist li').count(), "every row opens"
    name = rows.first.inner_text(); rows.first.click()
    card = p.locator('[data-testid="table-entry-card"]'); card.wait_for()
    assert card.locator('h2').inner_text() == name and "official" in card.inner_text().lower()
    link = card.locator('[data-testid="entry-source-link"]'); assert link.get_attribute("href").startswith("https://rpg.angelssword.com/game/latest/monsters/") and link.get_attribute("target") == "_blank"
    p.wait_for_function("() => document.querySelector('[data-testid=\"table-entry-card-body\"]').textContent.length > 80")   # the monster's own block arrives
    style = p.evaluate("() => { const v = getComputedStyle(document.querySelector('.ocard-veil')); return v.backdropFilter || v.webkitBackdropFilter; }"); assert "blur" in style, "see-through and blurred"
    p.keyboard.press("Escape"); assert p.locator('[data-testid="table-entry-card"]').count() == 0 and p.locator('.rail').count() == 1, "the table is still there"
    # another category: no page of its own at the source, so the link is the rulebook
    p.locator('[data-testid="comp-cat"]').select_option("classes"); p.locator('[data-testid="comp-official-entry"]').first.wait_for(); p.locator('[data-testid="comp-official-entry"]').first.click()
    p.locator('[data-testid="table-entry-card"]').wait_for()
    assert p.locator('[data-testid="entry-source-link"]').get_attribute("href") == "https://rpg.angelssword.com/game/latest/rulebook"; p.keyboard.press("Escape")
    # the Compendium page: the same card, with the link to the source entry
    pl.goto("compendium"); pl.page.locator('[data-testid="compendium-tile"]').first.wait_for(); pl.page.locator('[data-testid="compendium-tile"]').first.click()
    c2 = pl.page.locator('[data-testid="compendium-card"]'); c2.wait_for()
    assert c2.locator('[data-testid="entry-source-link"]').get_attribute("href").startswith("https://rpg.angelssword.com/game/latest/monsters/")
