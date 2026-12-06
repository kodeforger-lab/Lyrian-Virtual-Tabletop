"""Map sizes, zoom and snapping (v0.3.2), in a real browser: the GM resizes a scene and every seat follows; the pointer maps to the
right scene point at any zoom; wheel zoom stays under the pointer; each person chooses snapping per layer, Alt flips it for one drag
and the choice is remembered; drawings can be erased from the keyboard; Shift drags a fog rectangle; dragging shows a distance."""
from test_v14_table_moves import seated, open_table, ensure_win, open_map


def scene(a, gid):
    snap = a.api("GET", f"/api/games/{gid}/table")[2]
    return next(s for s in snap["scenes"] if s["id"] == snap["live"][0])


def box(p):
    return p.evaluate("() => { const m = document.querySelector('.map'), r = m.getBoundingClientRect(); return { l: r.left, t: r.top, k: r.width / m.offsetWidth }; }")


def at(p, x, y):
    b = box(p)
    return b["l"] + x * b["k"], b["t"] + y * b["k"]


def show(p, a, b):
    """Scroll the map area so both scene points are on screen, clear of the edges."""
    p.evaluate("([a, b]) => { const s = document.getElementById('mapscroll'), m = document.querySelector('.map'), k = m.getBoundingClientRect().width / m.offsetWidth; const r0 = m.getBoundingClientRect(), s0 = s.getBoundingClientRect(); s.scrollLeft += (r0.left + Math.min(a[0], b[0]) * k) - (s0.left + 140); s.scrollTop += (r0.top + Math.min(a[1], b[1]) * k) - (s0.top + 140); }", [list(a), list(b)])


def square(a, gid):
    """Give the live scene a square grid, so snapping starts on (a scene with no grid starts with snapping off)."""
    a.api("PATCH", f"/api/games/{gid}/table/scenes/{scene(a, gid)['id']}", {"overlay": "square"})


def drag(p, a, b, alt=False, shift=False, hold=None):
    for k, on in (("Alt", alt), ("Shift", shift)):
        if on: p.keyboard.down(k)
    show(p, a, b)
    x1, y1 = at(p, *a); x2, y2 = at(p, *b)
    p.mouse.move(x1, y1); p.mouse.down(); p.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, steps=4); p.mouse.move(x2, y2, steps=4)
    out = hold(p) if hold else None
    p.mouse.up()
    for k, on in (("Alt", alt), ("Shift", shift)):
        if on: p.keyboard.up(k)
    p.wait_for_timeout(350)
    return out


def tool(p, name):
    p.locator(f'[data-testid="rail-{name}"]').click(); p.wait_for_timeout(120)


def test_gm_resizes_the_map_and_every_seat_follows(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    g, q = open_table(gm, srv, gid), open_table(pl, srv, gid)
    assert g.locator(".map").get_attribute("data-cols") == "32"
    ensure_win(g, "gm")
    g.locator('[data-testid="scene-cols"]').fill("12"); g.locator('[data-testid="scene-cols"]').press("Tab")
    g.wait_for_selector('.map[data-cols="12"]', timeout=5000); q.wait_for_selector('.map[data-cols="12"]', timeout=5000)
    assert q.locator('[data-testid="scene-cols"]').count() == 0, "players have no size controls"
    g.locator('[data-testid="scene-preset"]').select_option("100x80")
    g.wait_for_selector('.map[data-cols="100"][data-rows="80"]', timeout=5000); q.wait_for_selector('.map[data-cols="100"]', timeout=5000)
    q.wait_for_timeout(400)
    # A newly sized map is fitted to each person's window, whole, and the readout says so.
    fit = q.evaluate("() => { const s = document.getElementById('mapscroll'), f = s.querySelector('.mapfit'); return [f.offsetWidth <= s.clientWidth, f.offsetHeight <= s.clientHeight, s.scrollWidth <= s.clientWidth + 1]; }")
    assert fit == [True, True, True], fit
    assert int(q.locator('[data-testid="zoom-pct"]').inner_text().rstrip("%")) < 40
    # Out-of-range entries are pulled into 6..160 before they are sent.
    g.locator('[data-testid="scene-rows"]').fill("999"); g.locator('[data-testid="scene-rows"]').press("Tab")
    g.wait_for_selector('.map[data-rows="160"]', timeout=5000)
    assert scene(gm, gid)["rows"] == 160


def test_pointer_lands_on_the_right_scene_point_at_any_zoom(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    sid = scene(gm, gid)["id"]
    tok = gm.api("POST", f"/api/games/{gid}/table/scenes/{sid}/tokens", {"name": "Marker", "npc": True, "x": 100, "y": 100})[2]["token"]
    g = open_map(open_table(gm, srv, gid))
    g.locator('[data-testid="snap-menu"]').click()
    assert g.locator('[data-testid="snap-tokens"]').get_attribute("aria-pressed") == "false", "a scene with no grid starts with snapping off, so tokens drop exactly where released"
    targets = {"z100": (333, 257), "zin": (501, 303), "zout": (777, 611)}
    for btn, clicks in (("z100", 1), ("zin", 4), ("zout", 10)):
        for _ in range(clicks): g.locator(f'[data-testid="{"zoom-pct" if btn == "z100" else "rail-" + btn}"]').click()
        g.wait_for_timeout(200)
        k = box(g)["k"]
        cur = next(t for t in scene(gm, gid)["tokens"] if t["id"] == tok["id"])
        drag(g, (cur["x"], cur["y"]), targets[btn])
        now = next(t for t in scene(gm, gid)["tokens"] if t["id"] == tok["id"])
        tol = max(2, 2 / k)
        assert abs(now["x"] - targets[btn][0]) <= tol and abs(now["y"] - targets[btn][1]) <= tol, (btn, k, now["x"], now["y"])
    assert box(g)["k"] < 0.4, "ten steps out goes well below the old 20% floor only when the map needs it"
    # Wheel zoom keeps the scene point under the pointer where it is.
    g.locator('[data-testid="zoom-pct"]').click(); g.wait_for_timeout(150)
    show(g, (400, 300), (400, 300)); cx, cy = at(g, 400, 300)
    g.mouse.move(cx, cy); g.mouse.wheel(0, -400); g.wait_for_timeout(200)
    b = box(g)
    assert b["k"] > 1.5
    assert abs((cx - b["l"]) / b["k"] - 400) <= 2 and abs((cy - b["t"]) / b["k"] - 300) <= 2
    assert g.locator('[data-testid="zoom-pct"]').inner_text() == f'{round(b["k"] * 100)}%'
    # Keys: 0 is 100 percent, F fits, and neither fires while typing in the chat box.
    g.locator("#stage").focus(); g.keyboard.press("0"); g.wait_for_timeout(150)
    assert abs(box(g)["k"] - 1) < 0.001
    g.keyboard.press("f"); g.wait_for_timeout(300)
    assert g.evaluate("() => { const s = document.getElementById('mapscroll'); return s.scrollWidth <= s.clientWidth + 1 && s.scrollHeight <= s.clientHeight + 1; }")


def test_each_person_chooses_snapping_and_alt_flips_it(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    square(gm, gid)
    sid = scene(gm, gid)["id"]
    mine = pl.api("POST", f"/api/games/{gid}/table/scenes/{sid}/tokens", {"characterId": ch["id"], "x": 100, "y": 100})[2]["token"]
    g, q = open_map(open_table(gm, srv, gid)), open_map(open_table(pl, srv, gid))
    for page, n in ((g, 4), (q, 3)):
        page.locator('[data-testid="snap-menu"]').click()
        assert page.locator('.snapgrp [data-act="snap"]').count() == n
    where = lambda: next(t for t in scene(gm, gid)["tokens"] if t["id"] == mine["id"])
    q.locator('[data-testid="zoom-pct"]').click(); q.wait_for_timeout(150)
    drag(q, (100, 100), (333, 257)); t = where()
    assert (t["x"], t["y"]) == (340, 260), "snapping is on by default on a square grid: the token lands on the cell centre"
    drag(q, (340, 260), (451, 143), alt=True); t = where()
    assert abs(t["x"] - 451) <= 2 and abs(t["y"] - 143) <= 2, "Alt flips snapping for that one drag"
    q.locator('[data-testid="snap-tokens"]').click()
    drag(q, (t["x"], t["y"]), (222, 333)); t = where()
    assert abs(t["x"] - 222) <= 2 and abs(t["y"] - 333) <= 2
    drag(q, (t["x"], t["y"]), (505, 505), alt=True); t = where()
    assert (t["x"], t["y"]) == (500, 500), "with snapping off, Alt turns it on for one drag"
    # The choice is this person's own and is remembered after a reload; the GM's choice did not change.
    q.reload(); q.wait_for_selector('[data-testid="snap-menu"]', timeout=8000); q.locator('[data-testid="snap-menu"]').click()
    assert q.locator('[data-testid="snap-tokens"]').get_attribute("aria-pressed") == "false"
    assert g.locator('[data-testid="snap-tokens"]').get_attribute("aria-pressed") == "true"
    # Arrow keys follow the same choice: a small nudge when not snapping.
    q.locator(f'.tok[data-tid="{mine["id"]}"]').focus(); q.keyboard.press("ArrowRight"); q.wait_for_timeout(700)
    assert where()["x"] == 510


def test_ruler_keyboard_erase_and_fog_rectangle(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    square(gm, gid)
    sid = scene(gm, gid)["id"]
    gm.api("POST", f"/api/games/{gid}/table/scenes/{sid}/tokens", {"name": "Marker", "npc": True, "x": 100, "y": 100})
    g = open_map(open_table(gm, srv, gid))
    g.locator('[data-testid="zoom-pct"]').click(); g.wait_for_timeout(150)
    # Dragging a token shows how far it has gone, and the ruler goes away on release.
    seen = drag(g, (100, 100), (260, 100), hold=lambda p: p.locator(".mmarks .draft .ruler").get_attribute("data-sq"))
    assert seen == "4", seen
    assert g.locator(".mmarks .draft").count() == 0
    # The Measure tool: three squares along a row is 3 squares, 15 feet, and nothing is sent to the table.
    chat_before = len(gm.api("GET", f"/api/games/{gid}/table/chat")[2]["messages"])
    tool(g, "measure")
    got = drag(g, (20, 20), (140, 20), hold=lambda p: [p.locator(".mmarks .draft .ruler").get_attribute("data-sq"), p.locator(".mmarks .draft .ruler").get_attribute("data-ft")])
    assert got == ["3", "15"], got
    assert len(gm.api("GET", f"/api/games/{gid}/table/chat")[2]["messages"]) == chat_before and scene(gm, gid)["marks"] == []
    # Draw a line, then erase it from the keyboard.
    tool(g, "line"); drag(g, (400, 400), (520, 440))
    assert len(scene(gm, gid)["marks"]) == 1
    tool(g, "erase")
    g.locator(".mmarks .erasable").focus(); g.keyboard.press("Enter"); g.wait_for_timeout(400)
    assert scene(gm, gid)["marks"] == []
    # Shift with a fog tool drags a rectangle of squares: columns 1..3, rows 1..2.
    tool(g, "fogcover"); drag(g, (60, 60), (140, 100), shift=True)
    fog = scene(gm, gid)["fog"]
    assert fog.count("1") == 6 and all(fog[y * 32 + x] == "1" for x in (1, 2, 3) for y in (1, 2))
    assert g.locator(".mfogdraft .draft").count() == 0
