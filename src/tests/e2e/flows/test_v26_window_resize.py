"""Resizable table windows (v0.3.12), in a real browser: every edge and corner resizes a floating window; the size is saved per
person (to the account since 0.4.0) and comes back after a reload; there is a smallest size; the corner takes the keyboard (arrows,
Shift for big steps) and a double-click puts the window back to its normal size. 0.4.0: there is no dock any more; every panel floats."""
from test_v14_table_moves import seated, open_table

BOX = "(k) => { const r = document.querySelector(`[data-win='${k}']`).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }"


def floating(p, k):
    """Make sure window k is open and floating (drag its title bar a little), and return its box."""
    if not p.locator(f"[data-win='{k}']").count():
        p.locator(f"[data-testid='rail-{k}']").click(); p.wait_for_selector(f"[data-win='{k}']", timeout=4000)
    # then put it in open space, away from the map's edges, so every edge has room to move
    m = p.locator("#mapwrap").bounding_box(); h = p.locator(f"[data-win='{k}'] .wh b").bounding_box()
    p.mouse.move(h["x"] + 5, h["y"] + 5); p.mouse.down(); p.mouse.move(m["x"] + 180, m["y"] + 90, steps=6); p.mouse.up(); p.wait_for_timeout(150)
    return p.evaluate(BOX, k)


def drag(p, sel, dx, dy):
    b = p.locator(sel).bounding_box(); x, y = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
    p.mouse.move(x, y); p.mouse.down(); p.mouse.move(x + dx, y + dy, steps=8); p.mouse.up(); p.wait_for_timeout(150)


def test_corner_and_edges_resize_and_the_size_is_saved(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    p = open_table(pl, srv, gid)
    x, y, w, h = floating(p, "sheet")
    drag(p, "[data-win='sheet'] .rz-se", -60, -80)
    x2, y2, w2, h2 = p.evaluate(BOX, "sheet")
    assert (x2, y2) == (x, y) and abs(w2 - (w - 60)) <= 2 and abs(h2 - (h - 80)) <= 2, (x, y, w, h, x2, y2, w2, h2)
    # the left edge moves the left side only: the right side stays where it was
    drag(p, "[data-win='sheet'] .rz-w", -40, 0)
    x3, y3, w3, h3 = p.evaluate(BOX, "sheet")
    assert abs(x3 - (x2 - 40)) <= 2 and abs((x3 + w3) - (x2 + w2)) <= 2 and h3 == h2
    # the top edge likewise keeps the bottom where it was
    drag(p, "[data-win='sheet'] .rz-n", 0, 30)
    x4, y4, w4, h4 = p.evaluate(BOX, "sheet")
    assert abs(y4 - (y3 + 30)) <= 2 and abs((y4 + h4) - (y3 + h3)) <= 2
    p.wait_for_timeout(1200)   # saved to the account a moment after the last change
    saved = pl.api("GET", f"/api/games/{gid}/table/my-layout")[2]["layout"]["panels"]["sheet"]
    assert abs(saved["w"] - w4) <= 2 and abs(saved["h"] - h4) <= 2
    p.reload(); p.wait_for_selector("[data-win='sheet']", timeout=8000); p.wait_for_timeout(300)
    assert p.evaluate(BOX, "sheet") == [x4, y4, w4, h4], "the same place and size after a reload"


def test_smallest_size_keyboard_and_double_click_reset(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    p = open_table(pl, srv, gid)
    floating(p, "sheet")
    drag(p, "[data-win='sheet'] .rz-se", -900, -900)
    assert p.evaluate(BOX, "sheet")[2:] == [300, 220], "never smaller than its smallest size (300 by 220 for the sheet)"
    corner = p.locator("[data-testid='rz-sheet']")
    assert corner.get_attribute("aria-label").startswith("Resize Character sheet")
    corner.focus(); p.keyboard.press("ArrowRight"); p.keyboard.press("ArrowRight"); p.keyboard.press("Shift+ArrowDown")
    p.wait_for_timeout(150)
    assert p.evaluate(BOX, "sheet")[2:] == [332, 284]
    assert p.evaluate("() => document.activeElement && document.activeElement.classList.contains('rz-se')"), "focus stays on the corner"
    p.locator("[data-testid='rz-sheet']").dblclick(); p.wait_for_timeout(200)
    w, h = p.evaluate(BOX, "sheet")[2:]
    assert w == 380 and h >= 560, ("double-click: back to the normal size", w, h)


def test_the_gm_resizes_a_gm_panel_and_it_is_kept(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    g = open_table(gm, srv, gid)
    before = floating(g, "units")
    drag(g, "[data-win='units'] .rz-se", -30, -100)
    after = g.evaluate(BOX, "units")
    assert abs(after[2] - (before[2] - 30)) <= 4 and abs(after[3] - (before[3] - 100)) <= 4, (before, after)
    g.wait_for_timeout(1200)
    saved = gm.api("GET", f"/api/games/{gid}/table/my-layout")[2]["layout"]["panels"]["units"]
    assert abs(saved["h"] - after[3]) <= 2
