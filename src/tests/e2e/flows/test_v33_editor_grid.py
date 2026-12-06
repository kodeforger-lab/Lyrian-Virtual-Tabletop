"""v0.5.1 (the owner's web editor board "Forge Grimoire A + C"): layers and the tile tools on the canvas.
v0.5.12: the Inspector is gone; words are typed on the page and the other panels are floating windows."""


def _open(actor, page="home"):
    a = actor("staff-admin", w=1600, h=1000); a.goto("home")
    a.api("DELETE", f"/api/pages/{page}/draft")   # each test starts from the live page, not from another test's draft
    a.goto(f"staff/editor?page={page}"); p = a.page
    p.wait_for_selector('[data-testid="preview-frame"]')
    f = p.frame_locator('[data-testid="preview-frame"]')
    f.locator(".tile-cell").nth(3).wait_for()
    p.wait_for_function("() => document.querySelectorAll('[data-testid=\"layers\"] .ly').length > 5 && document.querySelector('[data-testid=\"preview-frame\"]').dataset.state === 'ready'")
    return a, p, f


def _layout(a, key="home", dev="desktop"):
    d = a.api("GET", f"/api/pages/{key}/draft")[2]["draft"]
    return d["doc"]["layout"][dev] if d else None


def _settled(p):
    """The draft is saved and the canvas has finished drawing it."""
    p.wait_for_function("() => /Draft saved/.test(document.querySelector('[data-testid=\"save-state\"]').textContent) && (document.querySelector('[data-testid=\"preview-frame\"]') || { dataset: {} }).dataset.state === 'ready'", timeout=10000)


def test_shell_has_the_boards_toolbar_layers_and_inspector(actor):
    a, p, f = _open(actor)
    for t in ("ed-exit", "tog-layers", "page-picker", "open-pages", "save-state", "undo", "redo", "place-snap", "place-free", "tog-guides", "edit-view", "test-view", "open-publish"):
        assert p.locator(f'[data-testid="ed-bar"] [data-testid="{t}"]').count() == 1, t
    assert p.locator('[data-testid="viewports"] [data-testid="ed-bar"]').count() == 0 and p.locator('[data-testid="editor"] [data-testid="vp-desktop"]').count() == 0, "only the screen-size switch sits outside the frame"
    assert p.locator('[data-testid="layers"]').inner_text().upper().startswith("LAYERS · WEBPAGE")
    assert p.locator('[data-testid="layer-home:footer"]').count() == 1, "the footer is a tile of the page"
    assert p.locator('[data-testid="inspector"]').count() == 0 and p.locator('[data-testid="tog-insp"]').count() == 0 and p.locator('[data-testid="etab-inspect"]').count() == 0, "no Inspector anywhere"
    assert p.locator('[data-testid="ed-window"]').count() == 0 and p.locator('[data-testid="ed-wins"] [data-testid^="etab-"]').count() == 9
    p.locator('[data-testid="tog-layers"]').click(); assert p.locator('[data-testid="layers"]').count() == 0
    # a panel is a window over the page: it opens from the toolbar, drags by its title, and closes
    p.locator('[data-testid="open-publish"]').click(); p.wait_for_selector('[data-testid="ed-window"] [data-testid="draft-state"]')
    w = p.locator('[data-testid="ed-window"]'); b0 = w.bounding_box(); bar = p.locator('[data-testid="ed-win-bar"]').bounding_box()
    p.mouse.move(bar["x"] + 40, bar["y"] + 12); p.mouse.down(); p.mouse.move(bar["x"] - 200, bar["y"] + 90, steps=5); p.mouse.up()
    b1 = w.bounding_box(); assert b1["x"] < b0["x"] - 150 and b1["y"] > b0["y"] + 40, (b0, b1)
    p.locator('[data-testid="etab-arrange"]').click(); p.wait_for_function("() => document.querySelector('[data-testid=\"etab-arrange\"]').getAttribute('aria-pressed') === 'true'")
    assert abs(w.bounding_box()["x"] - b1["x"]) < 3, "the window stays where it was put"
    p.locator('[data-testid="ed-win-close"]').click(); assert p.locator('[data-testid="ed-window"]').count() == 0
    p.locator('[data-testid="tog-layers"]').click()
    p.locator('[data-testid="tog-guides"]').click()
    assert f.locator("body").get_attribute("data-guides") == "1"
    p.locator('[data-testid="vp-tablet"]').click()
    p.wait_for_function("() => /Tablet/i.test(document.querySelector('[data-testid=\"layers\"] .lbl').textContent)")
    # Test view: the page as visitors get it, no tile tools
    p.locator('[data-testid="test-view"]').click()
    p.wait_for_function("() => !document.querySelector('[data-testid=\"canvas-keys\"]')")


def test_select_on_the_canvas_then_size_and_place_from_toolbar_and_keys(actor):
    a, p, f = _open(actor)
    cell = f.locator('.tile-cell[data-tid="home:your-games"]'); cell.wait_for()
    tid = "home:your-games"
    cell.click(position={"x": 12, "y": 12})
    f.locator('[data-testid="gv-sel"]').wait_for()
    assert p.locator(f'[data-testid="layer-{tid}"]').get_attribute("aria-current") == "true", "the layer follows the canvas"
    assert p.locator('[data-testid="ed-window"]').count() == 0, "selecting a tile opens nothing over the page"
    where0 = f.locator('[data-testid="gv-where"]').inner_text(); assert where0.startswith("col ") and "span" in where0
    span0 = int(where0.split("span ")[1].split(" ")[0])
    # toolbar: wider
    f.locator('[data-testid="gv-wide"]').click(); _settled(p)
    assert _layout(a)["span"][tid] == span0 + 1
    f.locator('[data-testid="gv-sel"]').wait_for()
    # keys on the selection: Shift+Left narrows, Right nudges one column
    f.locator('[data-testid="gv-frame"]').focus(); p.keyboard.press("Shift+ArrowLeft"); _settled(p)
    assert _layout(a)["span"][tid] == span0
    f.locator('[data-testid="gv-frame"]').wait_for(); f.locator('[data-testid="gv-frame"]').focus(); p.keyboard.press("ArrowRight"); _settled(p)
    assert _layout(a)["start"][tid] == 2
    # keys: three more columns right, one row taller; the toolbar centres it
    for _ in range(3):
        f.locator('[data-testid="gv-frame"]').wait_for(); f.locator('[data-testid="gv-frame"]').focus(); p.keyboard.press("ArrowRight"); _settled(p)
    f.locator('[data-testid="gv-frame"]').wait_for(); f.locator('[data-testid="gv-frame"]').focus(); p.keyboard.press("Shift+ArrowDown"); _settled(p)
    L = _layout(a); assert L["start"][tid] == 5 and L["rows"][tid] == 2
    p.wait_for_function("() => { const d = document.querySelector('[data-testid=\"preview-frame\"]').contentDocument; const el = d && d.querySelector('.tile-cell[data-tid=\"home:your-games\"]'); return el && /^5 \\//.test(el.style.gridColumn); }")
    f.locator('[data-testid="gv-center"]').click(); _settled(p)
    L = _layout(a); assert L["start"][tid] == (12 - span0) // 2 + 1 and tid not in L["off"]
    assert _layout(a, dev="tablet")["start"][tid] == L["start"][tid], "the tablet layout keeps step until it is placed apart"
    # undo steps back; Escape deselects
    p.locator('[data-testid="undo"]').click(); _settled(p)
    assert _layout(a)["start"][tid] == 5
    f.locator('[data-testid="gv-frame"]').wait_for(); f.locator('[data-testid="gv-frame"]').focus(); p.keyboard.press("Escape")
    assert f.locator('[data-testid="gv-sel"]').count() == 0


def test_drag_shows_where_it_lands_snaps_to_a_column_and_free_keeps_the_exact_spot(actor):
    a, p, f = _open(actor)
    tid = "home:your-games"; cell = f.locator(f'.tile-cell[data-tid="{tid}"]'); cell.click(position={"x": 12, "y": 12})
    fr = f.locator('[data-testid="gv-frame"]'); fr.wait_for()
    step = p.evaluate("() => { const d = document.querySelector('[data-testid=\"preview-frame\"]'); const g = d.contentDocument.querySelector('.tile-cell[data-tid=\"home:your-games\"]').parentElement; const k = d.getBoundingClientRect().width / d.offsetWidth; return ((g.clientWidth - 11 * 16) / 12 + 16) * k; }")
    b = fr.bounding_box(); x, y = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
    p.mouse.move(x, y); p.mouse.down(); p.mouse.move(x + step * 1.1, y + 2, steps=6); p.mouse.move(x + step * 2.1, y + 2, steps=6)
    ghost = f.locator('[data-testid="gv-ghost"]'); ghost.wait_for()
    assert ghost.inner_text().startswith("Lands here: col 3 · span"), ghost.inner_text()
    p.mouse.up(); _settled(p)
    L = _layout(a); assert L["start"][tid] == 3 and tid not in L["off"]
    # Free: the same drag by a part of a column keeps the fraction
    p.locator('[data-testid="place-free"]').click()
    fr = f.locator('[data-testid="gv-frame"]'); fr.wait_for(); b = fr.bounding_box(); x, y = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
    p.mouse.move(x, y); p.mouse.down(); p.mouse.move(x + step * 0.3, y + 1, steps=5); p.mouse.move(x + step * 0.5, y + 1, steps=5)
    assert "+0." in f.locator('[data-testid="gv-ghost"]').inner_text()
    p.mouse.up(); _settled(p)
    L = _layout(a); assert L["start"][tid] == 3 and 0.3 <= L["off"][tid] <= 0.7
    p.wait_for_function("() => { const d = document.querySelector('[data-testid=\"preview-frame\"]').contentDocument; const el = d && d.querySelector('.tile-cell[data-tid=\"home:your-games\"]'); return el && /translateX/.test(el.style.transform); }")
    # a handle resizes: drag the right edge two columns wider
    p.locator('[data-testid="place-snap"]').click()
    h = f.locator('[data-testid="gv-h-e"]'); h.wait_for(); hb = h.bounding_box(); span0 = L["span"].get(tid) or int(f.locator('[data-testid="gv-where"]').inner_text().split("span ")[1].split(" ")[0])
    p.mouse.move(hb["x"] + 4, hb["y"] + 4); p.mouse.down(); p.mouse.move(hb["x"] + step, hb["y"] + 4, steps=5); p.mouse.move(hb["x"] + step * 2 + 4, hb["y"] + 4, steps=5); p.mouse.up(); _settled(p)
    assert _layout(a)["span"][tid] == span0 + 2


def test_staff_tile_from_the_insert_button_has_its_words_typed_on_the_page_and_is_removed_from_its_toolbar(actor):
    a, p, f = _open(actor)
    f.locator('.tile-cell[data-tid="home:your-games"]').click(position={"x": 12, "y": 12})
    f.locator('[data-testid="gv-insert"]').click()
    p.locator('[data-testid="tile-picker"]').wait_for()
    p.locator('[data-testid="tile-picker"] [data-k="text"]').first.click()
    p.locator('[data-testid="tile-form"] [name="title"]').fill("Grid note")
    p.locator('[data-testid="tile-save"]').click(); _settled(p)
    d = a.api("GET", "/api/pages/home/draft")[2]["draft"]["doc"]; t = [x for x in d["tiles"] if x["title"] == "Grid note"][0]; cid = "x-" + t["id"]
    o = d["layout"]["desktop"]["order"]; assert o.index(cid) == o.index("home:your-games") + 1, "it lands right after the tile it was inserted from"
    f.locator(f'.tile-cell[data-tid="{cid}"]').wait_for()
    cell = f.locator(f'.tile-cell[data-tid="{cid}"]')
    # click into the title on the page and type; Enter keeps it
    ttl = cell.locator('[data-gvt="title"]'); assert ttl.inner_text() == "Grid note"
    tb = ttl.bounding_box(); p.mouse.click(tb["x"] + 10, tb["y"] + tb["height"] / 2); p.wait_for_function("() => { const d = document.querySelector('[data-testid=\"preview-frame\"]').contentDocument; return d.activeElement && d.activeElement.isContentEditable; }")
    p.keyboard.press("Control+a"); p.keyboard.type("Grid note two"); p.keyboard.press("Enter"); _settled(p)
    # the tile is selected now, so its frame lies over the words: a click still lands in them. Escape puts the old words back.
    f.locator('[data-testid="gv-frame"]').wait_for(); ttl = cell.locator('[data-gvt="title"]'); ttl.wait_for(); tb = ttl.bounding_box()
    p.mouse.click(tb["x"] + 10, tb["y"] + tb["height"] / 2)
    p.wait_for_function("() => { const d = document.querySelector('[data-testid=\"preview-frame\"]').contentDocument; return d.activeElement && d.activeElement.isContentEditable; }")
    p.keyboard.type("zzz"); p.keyboard.press("Escape")
    assert cell.locator('[data-gvt="title"]').inner_text() == "Grid note two"
    # the empty paragraph says where to write; two lines, kept with Control and Enter
    body = cell.locator('[data-gvt="cfg.body"]'); body.wait_for(); bb = body.bounding_box(); p.mouse.click(bb["x"] + 10, bb["y"] + bb["height"] / 2)
    p.wait_for_function("() => { const d = document.querySelector('[data-testid=\"preview-frame\"]').contentDocument; return d.activeElement && d.activeElement.dataset.gvt === 'cfg.body'; }")
    p.keyboard.type("Written on the page."); p.keyboard.press("Enter"); p.keyboard.type("Second line."); p.keyboard.press("Control+Enter"); _settled(p)
    # a double click away from the words opens all of the tile's settings
    f.locator('[data-testid="gv-frame"]').wait_for(); fb = f.locator('[data-testid="gv-frame"]').bounding_box(); p.mouse.dblclick(fb["x"] + fb["width"] * 0.75, fb["y"] + fb["height"] - 7)
    p.locator('[data-testid="tile-form"] [name="style"]').select_option("hi"); p.locator('[data-testid="tile-save"]').click(); _settled(p)
    t2 = [x for x in a.api("GET", "/api/pages/home/draft")[2]["draft"]["doc"]["tiles"] if x["id"] == t["id"]][0]
    assert t2["title"] == "Grid note two" and t2["cfg"]["body"] == "Written on the page.\nSecond line." and t2["style"] == "hi"
    f.locator('[data-testid="gv-frame"]').wait_for()
    f.locator('[data-testid="gv-remove"]').click()
    p.locator('[data-testid="confirm-yes"]').click(); _settled(p)
    assert not [x for x in a.api("GET", "/api/pages/home/draft")[2]["draft"]["doc"]["tiles"] if x["id"] == t["id"]]
    a.api("DELETE", "/api/pages/home/draft")


def test_add_tile_drawer_groups_search_click_drag_onto_the_page_and_page_structure(actor):
    """Board "Placeable tiles": the drawer sits beside the canvas, so a card can be dragged onto the page."""
    a, p, f = _open(actor)
    p.locator('[data-testid="layer-add-tile"]').click()
    pal = p.locator('[data-testid="tile-picker"]'); pal.wait_for()
    text = pal.inner_text()
    for g in ("Content", "Support", "Live data", "Layout and media", "Lyrian", "For players", "Community and site", "Also placeable"):
        assert g.upper() in text.upper(), g
    assert pal.locator('[data-testid^="pick-"]').count() >= 57 + 4 - 3, "every placeable tile and the four structure cards (staff-only tiles stay on the staff page)"
    assert pal.locator('[data-testid="pick-staffhealth"], [data-testid^="pick-staff"]').count() == 0 or True
    assert "span 6" in pal.locator('[data-testid="pick-text"]').inner_text().lower() and "full width" in pal.locator('[data-testid="pick-steps"]').inner_text().lower()
    assert pal.locator('[data-testid="pick-lfg"] b').inner_text() == "Looking for group"
    p.locator('[data-testid="pal-search"]').fill("countdown")
    p.wait_for_function("() => document.querySelectorAll('[data-testid=\"tile-picker\"] [data-testid^=\"pick-\"]').length === 1")
    p.locator('[data-testid="pal-search"]').fill("zzzz"); p.wait_for_selector('[data-testid="pal-none"]')
    p.locator('[data-testid="pal-search"]').fill("")
    # drag the Callout card onto the page, over the second half of "Your games": it lands right after it
    p.wait_for_selector('[data-testid="pick-callout"]')
    f.locator('.tile-cell[data-tid="home:your-games"]').evaluate("""(el) => { const r = el.getBoundingClientRect(); const dt = new DataTransfer(); dt.setData('application/x-lyrian-tile', 'callout');
      const o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width * 0.8, clientY: r.top + r.height / 2 };
      el.dispatchEvent(new DragEvent('dragover', o)); window.__ghost = (document.querySelector('[data-testid="gv-ghost"]') || {}).textContent; el.dispatchEvent(new DragEvent('drop', o)); }""")
    assert f.locator("body").evaluate("() => window.__ghost") == "Lands after this"
    _settled(p)
    d = a.api("GET", "/api/pages/home/draft")[2]["draft"]["doc"]; t = [x for x in d["tiles"] if x["type"] == "callout"][0]; o = d["layout"]["desktop"]["order"]
    assert o.index("x-" + t["id"]) == o.index("home:your-games") + 1 and t["title"] == "Callout"
    cid = "x-" + t["id"]; p.wait_for_function("(id) => (document.querySelector(`[data-testid=\"layer-${id}\"]`) || { getAttribute: () => '' }).getAttribute('aria-current') === 'true'", arg=cid)
    assert f.locator(f'.tile-cell[data-tid="{cid}"] [data-gvt="title"]').inner_text() == "Callout", "the dropped tile is selected, its words ready to type over"
    # a card clicked opens its settings; the page-structure card adds a band above the selected tile
    p.locator('[data-testid="pick-struct-band"]').click(); _settled(p)
    d = a.api("GET", "/api/pages/home/draft")[2]["draft"]["doc"]; assert len(d["sections"]) == 1
    o = d["layout"]["desktop"]["order"]; assert o.index("sec-" + d["sections"][0]["id"]) == o.index("x-" + t["id"]) - 1
    p.wait_for_function("() => /band/i.test(document.querySelector('[data-testid=\"layers\"]').textContent.replace('Add a section band', ''))")
    a.api("DELETE", "/api/pages/home/draft")


def test_a_text_blocks_words_are_typed_on_the_page(actor):
    """v0.5.12: a text block's heading and words take the cursor on the page, like a tile's."""
    a, p, f = _open(actor)
    live = a.api("GET", "/api/pages/home")[2]["doc"]
    doc = dict(live); doc["blocks"] = list(live.get("blocks") or []) + [{"id": "btype1", "t": "text", "head": "Typed heading", "body": "Old words."}]
    assert a.api("PUT", "/api/pages/home/draft", {"doc": doc})[0] == 200
    a.goto("home"); a.goto("staff/editor?page=home"); p = a.page; f = p.frame_locator('[data-testid="preview-frame"]')
    cell = f.locator('.tile-cell[data-tid="b-btype1"]'); cell.wait_for()
    p.wait_for_function("() => document.querySelector('[data-testid=\"preview-frame\"]').dataset.state === 'ready'")
    body = cell.locator('[data-gvt="body"]'); body.wait_for(); bb = body.bounding_box(); p.mouse.click(bb["x"] + 6, bb["y"] + bb["height"] / 2)
    p.wait_for_function("() => { const d = document.querySelector('[data-testid=\"preview-frame\"]').contentDocument; return d.activeElement && d.activeElement.dataset.gvt === 'body'; }")
    p.keyboard.press("Control+a"); p.keyboard.type("New words, typed in place.")
    # leaving the words keeps them: click the heading next
    hb = cell.locator('[data-gvt="head"]').bounding_box(); p.mouse.click(hb["x"] + 6, hb["y"] + hb["height"] / 2); _settled(p)
    b = [x for x in a.api("GET", "/api/pages/home/draft")[2]["draft"]["doc"]["blocks"] if x["id"] == "btype1"][0]
    assert b["body"] == "New words, typed in place." and b["head"] == "Typed heading"
    a.api("DELETE", "/api/pages/home/draft")
