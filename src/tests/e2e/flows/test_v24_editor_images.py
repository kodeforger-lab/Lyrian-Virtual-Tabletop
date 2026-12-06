"""The web editor (v0.3.10): pictures are resized and framed on the page inside the canvas; the only control outside the editor's
frame is the Webpage / Tablet / Mobile preview switch."""
import base64, struct, zlib, re


def png(w=400, h=300):
    rows = b"".join(b"\x00" + bytes(v for x in range(w) for v in (30 + (x // 2) % 200, 30 + (y // 2) % 200, 160)) for y in range(h))
    ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(rows)) + ch(b"IEND", b"")


def open_editor(admin, page="help"):
    admin.goto(f"staff/editor?page={page}"); p = admin.page
    p.wait_for_selector('[data-testid="preview-frame"]')
    f = p.frame_locator('[data-testid="preview-frame"]')
    f.locator('[data-testid="page-title"]').wait_for(timeout=15000)
    return p, f


def settle(p, f):
    """Each size switch loads the page again inside the canvas; let it finish before the next one."""
    f.locator('[data-testid="page-title"]').wait_for(timeout=15000); p.wait_for_load_state("networkidle"); p.wait_for_timeout(250)


def draft(admin, page="help"):
    return admin.api("GET", f"/api/pages/{page}/draft")[2]["draft"]["doc"]


def with_image_block(admin, page="help"):
    up = admin.api("POST", "/api/assets", {"purpose": "block", "contentType": "image/png", "data": base64.b64encode(png()).decode()})[2]["asset"]
    live = admin.api("GET", f"/api/pages/{page}")[2]["doc"]
    doc = {"blocks": [{"id": "bimg1", "t": "image", "assetId": up["id"], "alt": "Test picture", "ratio": "16/6"}], "tiles": live.get("tiles", []), "sections": live.get("sections", []), "layout": live.get("layout", {})}
    admin.api("DELETE", f"/api/pages/{page}/draft")
    r = admin.api("PUT", f"/api/pages/{page}/draft", {"doc": doc}); assert r[0] == 200, r[2]
    return up


def test_only_the_viewport_switch_sits_outside_the_editor_frame(actor):
    admin = actor("staff-admin"); p, f = open_editor(admin)
    # Every button, link, field and file input in the editor's shell is either inside the editor frame or one of the three viewport buttons.
    outside = p.evaluate("""() => { const shell = document.querySelector('[data-testid="editor-shell"]'), ed = shell.querySelector('[data-testid="editor"]');
      return [...shell.querySelectorAll('button,a,input,select,textarea,[role="button"]')].filter((el) => !ed.contains(el)).map((el) => el.textContent.trim()); }""")
    assert outside == ["Webpage", "Tablet", "Mobile"]
    for k in ("publish", "undo", "page-picker", "test-view", "etab-media"):
        assert p.locator(f'[data-testid="editor"] [data-testid="{k}"]').count() == 1 or k == "publish", k
    assert p.locator('[data-testid="editor"] [data-act="dev"]').count() == 0, "no second size switch inside"
    vp = p.locator('[data-testid="viewports"]')
    assert vp.locator("button").evaluate_all("(b) => b.every((x) => x.type === 'button' && x.getAttribute('aria-label') && x.hasAttribute('aria-pressed'))")
    assert vp.locator('[aria-pressed="true"]').inner_text() == "Webpage"
    width = lambda: p.evaluate("() => parseInt(document.querySelector('[data-testid=\"preview-frame\"]').style.width, 10)")
    assert width() == 1280
    # Keyboard: the buttons are reachable and switch the canvas.
    p.locator('[data-testid="vp-tablet"]').focus(); p.keyboard.press("Enter")
    p.wait_for_function("() => document.querySelector('[data-testid=\"vp-tablet\"]').getAttribute('aria-pressed') === 'true'")
    assert width() == 820; settle(p, f)
    p.locator('[data-testid="vp-phone"]').click()
    p.wait_for_function("() => parseInt(document.querySelector('[data-testid=\"preview-frame\"]').style.width, 10) === 390"); settle(p, f)
    p.locator('[data-testid="etab-arrange"]').click()
    assert "Mobile layout" in p.locator('[data-testid="arrange-for"]').inner_text()
    settle(p, f); p.locator('[data-testid="vp-desktop"]').click()
    p.wait_for_function("() => parseInt(document.querySelector('[data-testid=\"preview-frame\"]').style.width, 10) === 1280"); settle(p, f)


def test_an_image_block_is_resized_and_framed_on_the_canvas_by_pointer_and_by_keyboard(actor):
    admin = actor("staff-admin"); with_image_block(admin); p, f = open_editor(admin)
    blk = f.locator('[data-block="bimg1"]'); blk.wait_for()
    assert p.locator('[data-testid="canvas-hint"]').count() == 1
    blk.click()
    f.locator('[data-testid="imgsel"]').wait_for()
    assert f.locator('[data-testid^="imgsel-h-"]').count() == 8
    assert f.locator('[data-testid="imgsel"] button').evaluate_all("(b) => b.every((x) => x.type === 'button' && x.getAttribute('aria-label'))")
    def wait_doc(cond, timeout=10.0):
        import time; end = time.time() + timeout; b = None
        while time.time() < end:
            d = admin.api("GET", "/api/pages/help/draft")[2].get("draft")
            b = d and d["doc"]["blocks"][0]
            if b and cond(b): p.wait_for_timeout(350); return b
            p.wait_for_timeout(120)
        raise AssertionError(f"draft never matched: {b}")
    # Size preset, then the stepper.
    f.locator('[data-testid="imgsel-preset-standard"]').click()
    wait_doc(lambda b: b.get("w") == 60)
    f.locator('[data-testid="imgsel"]').wait_for()
    assert f.locator('[data-testid="imgsel-preset-standard"]').get_attribute("aria-pressed") == "true"
    assert f.locator('[data-testid="imgsel-w"]').inner_text() == "60%"
    box = blk.bounding_box(); col = f.locator(".blk").first.bounding_box()
    assert abs(box["width"] / col["width"] - 0.6) < 0.02, "the block really is 60% of the column"
    f.locator('[aria-label="Wider"]').click(); wait_doc(lambda b: b.get("w") == 65)
    # Drag the right-edge handle outward: wider, same shape (the shape is locked).
    f.locator('[data-testid="imgsel"]').wait_for()
    f.locator('[data-testid="imgsel-h-e"]').scroll_into_view_if_needed()   # the picture is larger on the wider canvas; bring its handle into view
    h = f.locator('[data-testid="imgsel-h-e"]').bounding_box(); cx, cy = h["x"] + h["width"] / 2, h["y"] + h["height"] / 2
    far = col["width"] * 0.15   # v0.5.12: the canvas has the full width now, so the drag is measured against the column, not in fixed pixels
    p.mouse.move(cx, cy); p.mouse.down(); p.mouse.move(cx + far / 2, cy, steps=6); p.mouse.move(cx + far, cy, steps=6); p.mouse.up()
    wait_doc(lambda b: b.get("w", 0) > 70 and b["ratio"] == "16/6")
    # Unlock the shape and make it taller with the bottom handle from the keyboard.
    f.locator('[data-testid="imgsel"]').wait_for()
    assert f.locator('[aria-label="Taller"]').is_disabled()
    f.locator('[data-testid="imgsel-lock"]').click()
    assert f.locator('[data-testid="imgsel-lock"]').get_attribute("aria-pressed") == "false" and not f.locator('[aria-label="Taller"]').is_disabled()
    f.locator('[data-testid="imgsel-h-s"]').focus(); p.keyboard.press("ArrowDown")
    wait_doc(lambda b: b["ratio"] != "16/6" and float(b["ratio"].split("/")[0]) / float(b["ratio"].split("/")[1]) < 16 / 6)
    # Zoom in, then drag the picture inside its frame: the focal point moves the opposite way to the pointer.
    f.locator('[data-testid="imgsel"]').wait_for()
    f.locator('[aria-label="Zoom in"]').click(); wait_doc(lambda b: b.get("z") == 110)
    f.locator('[data-testid="imgsel"]').wait_for()
    f.locator('[aria-label="Zoom in"]').click(); wait_doc(lambda b: b.get("z") == 120)
    f.locator('[data-testid="imgsel"]').wait_for(); p.wait_for_timeout(300)
    fr = f.locator('[data-testid="imgsel-frame"]').bounding_box(); mx, my = fr["x"] + fr["width"] / 2, fr["y"] + fr["height"] / 2
    p.mouse.move(mx, my); p.mouse.down(); p.mouse.move(mx + 30, my + 10, steps=5); p.mouse.move(mx + 60, my + 20, steps=5)
    assert "lv-drag" in f.locator('[data-testid="imgsel-frame"]').get_attribute("class")
    p.mouse.up()
    wait_doc(lambda b: b.get("x", 50) < 50 and b.get("y", 50) < 50)
    # Position grid and reset; arrow keys on the frame.
    f.locator('[data-testid="imgsel"]').wait_for()
    f.locator('[data-testid="imgsel-pos-100-0"]').click(); wait_doc(lambda b: b.get("x") == 100 and b.get("y") == 0)
    f.locator('[data-testid="imgsel"]').wait_for()
    assert f.locator('[data-testid="imgsel-pos-100-0"]').get_attribute("aria-pressed") == "true"
    assert re.search(r"100% 0%", blk.evaluate("(el) => getComputedStyle(el).backgroundPosition"))
    f.locator('[data-testid="imgsel-frame"]').focus(); p.keyboard.press("ArrowLeft"); wait_doc(lambda b: b.get("x") == 95 and b.get("y") == 0)
    f.locator('[data-testid="imgsel"]').wait_for()
    f.locator('[data-testid="imgsel-reset"]').click(); wait_doc(lambda b: b.get("x") == 50 and b.get("y") == 50 and b.get("z") == 100)
    # The controls stay with the picture through each save, and keep the keyboard focus inside the canvas.
    f.locator('[data-testid="imgsel"]').wait_for()
    assert f.locator('[data-testid="imgsel-reset"]').evaluate("(el) => el.ownerDocument.activeElement === el")
    # The frame follows the viewport switch.
    p.locator('[data-testid="vp-phone"]').click()
    f.locator('[data-testid="imgsel"]').wait_for(timeout=10000)
    b2 = f.locator('[data-block="bimg1"]').bounding_box(); s2 = f.locator('[data-testid="imgsel-frame"]').bounding_box()
    assert abs(b2["x"] - s2["x"]) < 3 and abs(b2["width"] - s2["width"]) < 3 and b2["width"] <= 390
    p.locator('[data-testid="vp-desktop"]').click()
    # Escape closes the controls; undo is still the editor's own.
    f.locator('[data-testid="imgsel"]').wait_for(timeout=10000)
    f.locator('[data-testid="imgsel-frame"]').focus(); p.keyboard.press("Escape")
    assert f.locator('[data-testid="imgsel"]').count() == 0
    p.locator('[data-testid="undo"]').click(); wait_doc(lambda b: b.get("x") == 95)
    # Test view has no picture controls.
    p.locator('[data-testid="test-view"]').click()
    f.locator('[data-testid="page-title"]').wait_for(timeout=15000); p.wait_for_timeout(500)
    assert f.locator(".lv-img").count() == 0 and p.locator('[data-testid="canvas-hint"]').count() == 0
    admin.api("DELETE", "/api/pages/help/draft")


def test_a_picture_slot_is_filled_by_dropping_a_file_and_framed_in_place(actor):
    admin = actor("staff-admin"); admin.api("DELETE", "/api/slots/home-hero/draft"); admin.api("DELETE", "/api/pages/home/draft")
    p, f = open_editor(admin, "home")
    slot = f.locator('[data-slot="home-hero"]'); slot.wait_for()
    # Drop a picture file on the empty slot, on the page itself.
    data = base64.b64encode(png()).decode()
    f.locator('[data-slot="home-hero"]').evaluate("""(el, b64) => { const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const dt = new DataTransfer(); dt.items.add(new File([u8], 'hero.png', { type: 'image/png' }));
      el.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt })); el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); }""", data)
    slot_draft = lambda: next(s for s in admin.api("GET", "/api/slots")[2]["slots"] if s["id"] == "home-hero").get("draft")
    p.wait_for_function("async () => { const r = await (await fetch('/api/slots')).json(); return !!r.slots.find((s) => s.id === 'home-hero').draft; }", timeout=10000)
    d = slot_draft(); assert d["nw"] == 400 and d["nh"] == 300 and d["x"] == 50 and d["z"] == 100
    # The controls open on the new picture. A slot's frame is fixed by the page, so it has no frame-size presets; the handles zoom.
    f.locator('[data-testid="imgsel"]').wait_for(timeout=10000)
    assert f.locator('[data-testid="imgsel"]').get_attribute("data-kind") == "slot" and f.locator('[data-testid^="imgsel-preset-"]').count() == 0
    f.locator('[data-testid="imgsel-pos-50-0"]').click()
    p.wait_for_function("async () => { const r = await (await fetch('/api/slots')).json(); const d = r.slots.find((s) => s.id === 'home-hero').draft; return d && d.y === 0; }", timeout=10000)
    f.locator('[data-testid="imgsel"]').wait_for(timeout=10000)
    f.locator('[data-testid="imgsel-h-se"]').focus(); p.keyboard.press("ArrowRight")
    p.wait_for_function("async () => { const r = await (await fetch('/api/slots')).json(); const d = r.slots.find((s) => s.id === 'home-hero').draft; return d && d.z > 100; }", timeout=10000)
    # Click-to-upload is on the same bar, and a file that is not a picture is refused.
    f.locator('[data-testid="imgsel"]').wait_for(timeout=10000)
    assert f.locator('[data-testid="imgsel-upload"]').inner_text() == "Replace picture"
    f.locator('[data-testid="imgsel-file"]').set_input_files({"name": "notes.txt", "mimeType": "text/plain", "buffer": b"hello"})
    p.wait_for_function("() => (document.querySelector('#toast') || {}).textContent.includes('not a PNG')")
    # Nothing is live until the slot is published, from inside the editor.
    assert next(s for s in admin.api("GET", "/api/slots")[2]["slots"] if s["id"] == "home-hero")["live"] is None
    admin.api("DELETE", "/api/slots/home-hero/draft")
