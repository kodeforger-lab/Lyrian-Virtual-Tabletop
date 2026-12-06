"""v0.5.10: several world maps to flip through, each picture in its own shape on a larger see-through canvas."""
from wm_util import open_list
import base64, struct, zlib


def _png(w, h, rgb=(90, 140, 90)):
    raw = b"".join(b"\x00" + bytes(rgb) * w for _ in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def _upload(a, png):
    return a.page.evaluate("""async (b64) => { const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const r = await fetch('/api/assets?purpose=worldmap', { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: bin }); return (await r.json()).asset.id; }""", base64.b64encode(png).decode())


def test_flip_through_world_maps_each_in_its_own_shape(actor, srv):
    admin = actor("staff-admin"); admin.goto("worldmap")
    wide = _upload(admin, _png(300, 200)); tall = _upload(admin, _png(200, 230))
    assert admin.api("PATCH", "/api/staff/world-map", {"bgAssetId": wide, "title": "Lyr"})[0] == 200
    w2 = admin.api("POST", "/api/staff/world-maps", {"title": "Mirane"})[2]["world"]
    assert admin.api("PATCH", "/api/staff/world-map", {"mapId": w2["id"], "bgAssetId": tall})[0] == 200
    admin.api("POST", "/api/staff/regional-maps", {"name": "Westria test", "worldX": 300, "worldY": 400})
    admin.api("POST", "/api/staff/regional-maps", {"name": "Heartwood test", "worldX": 700, "worldY": 500, "worldId": w2["id"]})
    pl = actor("user"); pl.goto("worldmap"); p = pl.page; open_list(p)
    p.locator('[data-testid="wm-flip"]').wait_for(); assert p.locator('[data-testid="wm-flip-count"]').inner_text().startswith("1 of ")
    names = lambda: [a.inner_text() for a in p.locator('[data-testid="wm-region-link"]').all()]
    assert "Westria test" in names() and "Heartwood test" not in names()
    # the wide map keeps 3:2 and fits whole on a canvas bigger than it
    p.wait_for_function("() => Math.abs(parseFloat(document.querySelector('[data-testid=\"wm-stage\"]').dataset.shape) - 1.5) < 0.02")
    box = lambda sel: p.locator(sel).bounding_box()
    st, cv = box('[data-testid="wm-stage"]'), box('[data-testid="wm-scroll"]')
    assert abs(st["width"] / st["height"] - 1.5) < 0.03 and st["height"] <= cv["height"] and st["width"] <= cv["width"] and cv["height"] >= 420
    assert p.evaluate("() => getComputedStyle(document.querySelector('[data-testid=\"wm-scroll\"]')).backgroundColor") in ("rgba(0, 0, 0, 0)", "transparent")
    # flip forward: Mirane, taller than wide, with its own region and none of the first map's
    p.locator('[data-testid="wm-pick-map"]').select_option(w2["id"])
    p.wait_for_function("() => /Mirane/.test(document.querySelector('h1, [data-testid=\"page-title\"]')?.textContent || document.body.textContent) && [...document.querySelectorAll('[data-testid=\"wm-region-link\"]')].some(a => a.textContent === 'Heartwood test')")
    assert "Westria test" not in names() and f"map={w2['id']}" in p.url
    p.wait_for_function("() => Math.abs(parseFloat(document.querySelector('[data-testid=\"wm-stage\"]').dataset.shape) - 200 / 230) < 0.02")
    st = box('[data-testid="wm-stage"]'); assert st["height"] > st["width"] and st["height"] <= box('[data-testid="wm-scroll"]')["height"]
    # the region pin sits on the picture where it was put: 70% across, 50% down
    pin = box('.wm-pin.region'); assert abs((pin["x"] + pin["width"] / 2 - st["x"]) / st["width"] - 0.7) < 0.03
    # previous goes back; a region page returns to its own world map
    p.locator('[data-testid="wm-prev"]').click(); p.wait_for_function("() => [...document.querySelectorAll('[data-testid=\"wm-region-link\"]')].some(a => a.textContent === 'Westria test')")
    p.locator('[data-testid="wm-next"]').click(); p.locator('[data-testid="wm-region-link"]', has_text="Heartwood test").click()
    p.locator('[data-testid="wm-region"]').wait_for(); p.locator('[data-testid="wm-back"]').click()
    p.wait_for_function("() => [...document.querySelectorAll('[data-testid=\"wm-region-link\"]')].some(a => a.textContent === 'Heartwood test')")
    # zooming makes the map bigger than the canvas, which then scrolls
    p.locator('[data-act="wmzoom"][data-v="1"]').click(); p.locator('[data-act="wmzoom"][data-v="1"]').click()
    p.wait_for_function("() => { const s = document.querySelector('[data-testid=\"wm-scroll\"]'); return s.scrollHeight > s.clientHeight + 20; }")
    # staff: add and remove a world map from the page
    a = admin.page; admin.goto("worldmap"); a.locator('[data-testid="wm-edit"]').click(); a.locator('[data-testid="wa-title"]').fill("The Astra Lands"); a.locator('[data-testid="wa-add"]').click()
    a.wait_for_function("() => /map=wm_/.test(location.hash)"); a.locator('[data-testid="wm-flip-count"]').wait_for(); assert a.locator('[data-testid="wm-flip-count"]').inner_text() == "3 of 3"
    a.locator('[data-testid="wm-edit"]').click(); a.locator('[data-testid="wa-del"]').click(); a.get_by_role("button", name="Remove", exact=True).click()
    a.wait_for_function("() => fetch('/api/world-map').then(r => r.json()).then(j => j.worlds.length === 2)")
    # leave the shared world map as it was found
    for r in admin.api("GET", "/api/world-map")[2]["regions"]:
        if r["name"] in ("Westria test", "Heartwood test"): admin.api("DELETE", f"/api/staff/regional-maps/{r['id']}")
    admin.api("DELETE", f"/api/staff/world-maps/{w2['id']}"); admin.api("PATCH", "/api/staff/world-map", {"bgAssetId": None})
