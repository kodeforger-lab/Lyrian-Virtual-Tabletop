"""World map polish (v0.3.9) in a real browser: visibility on the sheet, shrouded characters, drag painting with a brush outline,
preview as player, live updates without a reload, and re-share / move here from the player's own marker."""
from wm_util import open_list
import base64, struct, zlib


def png(w=80, h=50):
    """A small plain PNG with a different colour in every pixel."""
    rows = b"".join(b"\x00" + bytes(v for x in range(w) for v in (40 + (x * 2) % 200, 40 + (y * 4) % 200, 180)) for y in range(h))
    ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(rows)) + ch(b"IEND", b"")


def fresh(admin, name, **extra):
    admin.api("PUT", "/api/staff/world-map/fog", {"op": "all", "value": False})
    n = str(len(admin.api("GET", "/api/world-map")[2]["regions"]))
    body = {"name": f"{name} {n}", "worldX": 930, "worldY": 930, "landmarks": [{"name": "Old Gate", "x": 200, "y": 200}, {"name": "High Tower", "x": 800, "y": 800}]}
    body.update(extra)
    return admin.api("POST", "/api/staff/regional-maps", body)[2]["region"]


def hero(pl, name="Mapped Hero"):
    return pl.api("POST", "/api/characters", {"name": name, "main": {"Power": 3, "Focus": 3, "Agility": 3, "Toughness": 3}})[2]["character"]


def test_the_sheet_chooses_who_sees_the_character_and_a_stranger_sees_it_only_when_public(actor):
    admin = actor("staff-admin"); reg = fresh(admin, "Visford")
    pl = actor("user"); other = actor("user"); ch = hero(pl, "Lantern Bearer")
    pl.api("PATCH", f"/api/characters/{ch['id']}/world-location", {"regionId": reg["id"], "landmarkId": reg["landmarks"][0]["id"]})
    pl.goto(f"sheet/{ch['id']}"); p = pl.page
    sel = p.locator('[data-testid="sheet-vis"]')
    assert sel.input_value() == "private"
    assert [o.strip() for o in sel.locator("option").all_inner_texts()] == ["Private (Only Me)", "Friends & Party", "Public (Everyone on World Map)"]
    other.goto(f"worldmap/{reg['slug']}"); o = other.page
    o.wait_for_selector('[data-testid="wm-region"]')
    assert "Lantern Bearer" not in o.inner_text("main")
    sel.select_option("public")
    # The stranger's open map hears the change on the live channel and shows the marker without a reload.
    o.wait_for_selector('[data-testid="wm-pin-character"]', timeout=8000)
    assert "Lantern Bearer" in o.locator('[data-testid="wm-characters"]').inner_text()
    assert o.locator('[data-testid="wm-mine"]').count() == 0, "only the owner gets the re-share action"
    p.wait_for_function("() => document.querySelector('[data-testid=\"sheet-vis\"]').value === 'public'")
    p.locator('[data-testid="sheet-vis"]').select_option("private")
    o.wait_for_function("() => !document.querySelector('[data-testid=\"wm-pin-character\"]')", timeout=8000)


def test_staff_drag_to_paint_with_a_brush_outline_and_preview_as_player(actor):
    admin = actor("staff-admin"); fresh(admin, "Dragmoor")
    up = admin.api("POST", "/api/assets", {"purpose": "worldmap", "contentType": "image/png", "data": base64.b64encode(png()).decode()})[2]["asset"]
    admin.api("PATCH", "/api/staff/world-map", {"bgAssetId": up["id"]})
    admin.goto("worldmap"); a = admin.page
    a.locator('[data-testid="wm-edit"]').click()
    a.wait_for_selector('[data-testid="wm-fogtool"]')
    a.locator('[data-testid="wm-fogtool"]').select_option("cover")
    a.locator('[data-testid="wm-brush"]').select_option("1")
    st = a.locator('[data-testid="wm-stage"]'); st.scroll_into_view_if_needed(); b = st.bounding_box()
    at = lambda fx, fy: (b["x"] + b["width"] * fx, b["y"] + b["height"] * fy)
    # The outline follows the pointer before anything is pressed, one square wide.
    a.mouse.move(*at(0.512, 0.512))
    a.wait_for_selector(".wm-brushcur")
    cur = a.locator(".wm-brushcur").bounding_box()
    assert abs(cur["width"] - b["width"] / 40) < 2 and abs(cur["height"] - b["height"] / 40) < 2
    # One stroke across ten squares of row 20 is one request.
    puts = []
    a.on("request", lambda r: puts.append(r.url) if r.method == "PUT" and "/fog" in r.url else None)
    a.mouse.down(); a.mouse.move(*at(0.612, 0.512), steps=12); a.mouse.move(*at(0.737, 0.512), steps=12)
    assert a.locator(".wm-fogdraft").count() == 1, "the stroke is drawn while dragging"
    a.mouse.up()
    a.wait_for_selector('[data-testid="wm-fog"]')
    fog = admin.api("GET", "/api/world-map")[2]["world"]["fog"]
    assert len(puts) == 1
    assert fog[20 * 40 + 20: 20 * 40 + 30] == "1" * 10 and fog.count("1") == 10
    # A bigger brush, then reveal by dragging back over part of it.
    a.locator('[data-testid="wm-brush"]').select_option("3")
    a.mouse.move(*at(0.512, 0.512)); a.wait_for_selector(".wm-brushcur")
    assert abs(a.locator(".wm-brushcur").bounding_box()["width"] - 3 * b["width"] / 40) < 3
    a.locator('[data-testid="wm-fogtool"]').select_option("reveal")
    a.locator('[data-testid="wm-brush"]').select_option("1")
    a.mouse.move(*at(0.512, 0.512)); a.mouse.down(); a.mouse.move(*at(0.587, 0.512), steps=10); a.mouse.up()
    a.wait_for_function("() => true"); a.wait_for_timeout(400)
    fog = admin.api("GET", "/api/world-map")[2]["world"]["fog"]
    assert fog[20 * 40 + 20: 20 * 40 + 30] == "0000" + "1" * 6
    # Preview as Player: the lighter staff cover becomes the solid one, the picture is the masked one, the edit tools go away.
    staff_img = a.evaluate("() => getComputedStyle(document.querySelector('[data-testid=\"wm-stage\"]')).backgroundImage")
    assert "/api/world-map/image/world" in staff_img and "as=player" not in staff_img and up["id"] not in a.content()
    a.locator('[data-testid="wm-preview"]').check()
    a.wait_for_function("() => !document.querySelector('[data-testid=\"wm-edit\"]')")
    assert a.locator('[data-testid="wm-fogtool"]').count() == 0
    assert "staff" not in (a.locator('[data-testid="wm-fog"]').get_attribute("class") or "")
    assert "as=player" in a.evaluate("() => getComputedStyle(document.querySelector('[data-testid=\"wm-stage\"]')).backgroundImage")
    a.locator('[data-testid="wm-preview"]').uncheck()
    a.wait_for_selector('[data-testid="wm-edit"]')
    # Both whole-map buttons ask first.
    a.locator('[data-testid="wm-edit"]').click(); a.wait_for_selector('[data-testid="wm-fog-none"]')
    a.locator('[data-testid="wm-fog-none"]').click()
    a.wait_for_selector('[data-testid="confirm-dialog"]')
    a.locator('[data-testid="confirm-no"]').click()
    assert admin.api("GET", "/api/world-map")[2]["world"]["fog"].count("1") == 6, "saying no changes nothing"
    a.locator('[data-testid="wm-fog-none"]').click(); a.locator('[data-testid="confirm-yes"]').click()
    a.wait_for_function("() => !document.querySelector('[data-testid=\"wm-fog\"]')")
    admin.api("PATCH", "/api/staff/world-map", {"bgAssetId": None})


def test_a_player_never_gets_the_art_under_the_fog(actor):
    admin = actor("staff-admin"); fresh(admin, "Maskwick")
    up = admin.api("POST", "/api/assets", {"purpose": "worldmap", "contentType": "image/png", "data": base64.b64encode(png()).decode()})[2]["asset"]
    admin.api("PATCH", "/api/staff/world-map", {"bgAssetId": up["id"]})
    admin.api("PUT", "/api/staff/world-map/fog", {"op": "set", "value": True, "cells": [[x, y] for x in range(0, 20) for y in range(0, 40)]})
    pl = actor("user"); pl.goto("worldmap"); p = pl.page
    p.wait_for_selector('[data-testid="wm-fog"]')
    assert up["id"] not in p.content()
    # Read the picture the page was given, pixel by pixel: the covered half is the fog colour, the open half is the art.
    px = p.evaluate("""async () => {
      const url = getComputedStyle(document.querySelector('[data-testid="wm-stage"]')).backgroundImage.replace(/^url\\(["']?/, '').replace(/["']?\\)$/, '');
      const img = new Image(); img.src = url; await img.decode();
      const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight; const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
      const at = (x, y) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3);
      return { left: at(5, 25), edge: at(39, 10), right: at(60, 25), w: img.naturalWidth };
    }""")
    assert px["w"] == 80 and px["left"] == [10, 12, 20] and px["edge"] == [10, 12, 20] and px["right"] == [40 + 120, 40 + 100, 180]
    # The stored picture's own address is closed to the player.
    status = p.evaluate("async (u) => (await fetch(u)).status", f"/api/assets/{up['id']}")
    assert status == 404
    admin.api("PATCH", "/api/staff/world-map", {"bgAssetId": None})
    admin.api("PUT", "/api/staff/world-map/fog", {"op": "all", "value": False})


test_a_player_never_gets_the_art_under_the_fog = __import__("pytest").mark.allow_errors(test_a_player_never_gets_the_art_under_the_fog)   # the 404 is the point


def test_a_stranded_character_reads_shrouded_and_the_owner_moves_from_their_own_marker(actor):
    admin = actor("staff-admin"); lost = fresh(admin, "Sunkhold", worldX=700, worldY=930)
    n = str(len(admin.api("GET", "/api/world-map")[2]["regions"]))
    safe = admin.api("POST", "/api/staff/regional-maps", {"name": f"Brightmead {n}", "worldX": 500, "worldY": 930, "landmarks": [{"name": "Mill", "x": 400, "y": 400}, {"name": "Ford", "x": 600, "y": 600}]})[2]["region"]
    pl = actor("user"); ch = hero(pl, "Castaway")
    pl.api("PATCH", f"/api/characters/{ch['id']}/world-location", {"regionId": lost["id"], "landmarkId": lost["landmarks"][0]["id"]})
    pl.goto("worldmap"); p = pl.page; open_list(p)
    p.wait_for_selector('[data-testid="wm-characters"]')
    assert "Old Gate" in p.locator('[data-testid="wm-characters"]').inner_text()
    # Staff cover the region while the player is looking: the open page changes by itself.
    admin.api("PUT", "/api/staff/world-map/fog", {"op": "set", "value": True, "cells": [[28, 37]]})
    p.wait_for_function("() => document.querySelector('[data-testid=\"wm-characters\"]').innerText.includes('Shrouded Territory')", timeout=8000)
    assert lost["name"] not in p.content() and "Old Gate" not in p.content()
    pl.goto(f"sheet/{ch['id']}")
    p.wait_for_selector('[data-testid="sheet-shrouded"]')
    assert "Shrouded Territory" in p.locator('[data-testid="sheet-where"]').inner_text()
    # Re-share from the list entry, then move from the marker's own action on a revealed regional map.
    pl.goto("worldmap"); p.wait_for_selector('[data-testid="wm-mine"]')
    before = pl.api("GET", f"/api/characters/{ch['id']}")[2]["character"]["worldLocation"]["sharedAt"]
    p.wait_for_timeout(1100)
    p.locator('[data-testid="wm-mine"]').click()
    p.wait_for_selector('[data-testid="wm-mine-dialog"]')
    assert "Shrouded Territory" in p.locator('[data-testid="wm-mine-where"]').inner_text()
    assert p.locator('[data-testid="wm-movehere"]').count() == 0, "on the world map there is nowhere to move to yet"
    p.locator('[data-testid="wm-reshare"]').click()
    p.wait_for_function("() => !document.querySelector('[data-testid=\"wm-mine-dialog\"]')")
    after = pl.api("GET", f"/api/characters/{ch['id']}")[2]["character"]["worldLocation"]
    assert after["sharedAt"] > before and after["shrouded"] is True
    # Leave the shrouded place with the sheet's picker: any revealed region can be chosen.
    pl.goto(f"sheet/{ch['id']}"); p.locator('[data-testid="sheet-pick"]').click()
    p.locator(f'[data-testid="wm-region-link"]:has-text("{safe["name"]}")').click()
    p.wait_for_selector('[data-testid="wm-landmarks"]')
    p.locator('[data-testid="wm-landmarks"] [data-testid="wm-choose"]').first.click()
    p.wait_for_selector('[data-testid="sheet-where"]')
    assert "Mill" in p.locator('[data-testid="sheet-where"]').inner_text() and p.locator('[data-testid="sheet-shrouded"]').count() == 0
    # Now on its own regional map: click the marker itself and move to the other landmark without leaving the map.
    pl.goto(f"worldmap/{safe['slug']}"); p.wait_for_selector('[data-testid="wm-pin-mine"]')
    p.locator('[data-testid="wm-pin-mine"]').click()
    p.wait_for_selector('[data-testid="wm-mine-dialog"]')
    p.locator('[data-testid="wm-move-lm"]').select_option(label="Ford")
    p.locator('[data-testid="wm-movehere"]').click()
    p.wait_for_function("() => !document.querySelector('[data-testid=\"wm-mine-dialog\"]')")
    loc = pl.api("GET", f"/api/characters/{ch['id']}")[2]["character"]["worldLocation"]
    assert loc["locationLabel"] == "Ford" and loc["x"] == 600
    assert "Ford" in p.locator('[data-testid="wm-characters"]').inner_text()
    admin.api("PUT", "/api/staff/world-map/fog", {"op": "all", "value": False})


def test_the_live_channel_rests_while_the_tab_is_hidden(actor):
    admin = actor("staff-admin"); fresh(admin, "Quietfen")
    pl = actor("user"); pl.goto("worldmap"); p = pl.page
    p.wait_for_selector('[data-testid="wm-world"]')
    opened = []
    p.on("request", lambda r: opened.append(r.url) if "/api/world-map" in r.url else None)
    hide = "(h) => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); Object.defineProperty(document, 'visibilityState', { value: h ? 'hidden' : 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }"
    p.evaluate(hide, True)
    admin.api("PUT", "/api/staff/world-map/fog", {"op": "set", "value": True, "cells": [[1, 1]]})
    p.wait_for_timeout(1500)
    assert opened == [] and p.locator('[data-testid="wm-fog"]').count() == 0, "a hidden tab asks for nothing"
    p.evaluate(hide, False)
    p.wait_for_selector('[data-testid="wm-fog"]', timeout=8000)
    assert any(u.endswith("/api/world-map/events") for u in opened) and any(u.endswith("/api/world-map") for u in opened)
    admin.api("PUT", "/api/staff/world-map/fog", {"op": "all", "value": False})


def test_staff_paint_fog_from_the_keyboard(actor):
    """v0.4.1 (K-02): with a fog tool on, the map takes focus; arrows move the brush outline and Enter or Space paints under it."""
    admin = actor("staff-admin"); fresh(admin, "Keyfen")
    admin.goto("worldmap"); a = admin.page
    a.locator('[data-testid="wm-edit"]').click(); a.wait_for_selector('[data-testid="wm-fogtool"]')
    a.locator('[data-testid="wm-fogtool"]').select_option("cover"); a.locator('[data-testid="wm-brush"]').select_option("1")
    st = a.locator('[data-testid="wm-stage"]')
    assert st.get_attribute("tabindex") == "0" and "Arrow keys" in st.get_attribute("aria-label")
    st.focus()
    a.keyboard.press("ArrowRight"); a.keyboard.press("ArrowDown")          # from the middle (20, 20) to (21, 21)
    a.wait_for_selector(".wm-brushcur")
    a.keyboard.press("Enter")
    a.wait_for_selector('[data-testid="wm-fog"]')
    fog = admin.api("GET", "/api/world-map")[2]["world"]["fog"]
    assert fog.count("1") == 1 and fog[21 * 40 + 21] == "1"
    a.wait_for_function("() => document.activeElement === document.querySelector('[data-testid=\"wm-stage\"]')")
    a.keyboard.press("Shift+ArrowLeft"); a.keyboard.press("Space")           # five squares left: (16, 21)
    a.wait_for_function("async () => (await (await fetch('/api/world-map')).json()).world.fog.split('1').length - 1 === 2")
    fog = admin.api("GET", "/api/world-map")[2]["world"]["fog"]
    assert fog[21 * 40 + 16] == "1"
    a.locator('[data-testid="wm-fogtool"]').select_option("reveal")
    st.focus(); a.keyboard.press("Enter")
    a.wait_for_function("async () => (await (await fetch('/api/world-map')).json()).world.fog.split('1').length - 1 === 1")
    assert a.locator('[data-testid="wm-stage"]').get_attribute("tabindex") == "0"
    a.locator('[data-testid="wm-fogtool"]').select_option("off")
    assert a.locator('[data-testid="wm-stage"]').get_attribute("tabindex") is None
    admin.api("PUT", "/api/staff/world-map/fog", {"op": "all", "value": False})
