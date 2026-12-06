"""v0.3.11 web editor: the 40 new tiles draw on a real page without console errors; the Add tile drawer offers them (and no Staff tiles
outside the Staff page); the Pages tab creates a page and the site menu shows it once published."""
import base64, struct, zlib
from pathlib import Path

SHOTS = Path(__file__).resolve().parent.parent / "shots" / "v0311"


def png(w=640, h=360):
    rows = b"".join(b"\x00" + bytes(v for x in range(w) for v in (20 + (x // 3) % 120, 40 + (y // 3) % 100, 90 + (x + y) % 120)) for y in range(h))
    ch = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(rows)) + ch(b"IEND", b"")


def t(i, ty, cfg=None, **kw):
    return {"id": f"z{i}", "type": ty, "title": kw.pop("title", ty.capitalize()), "style": kw.pop("style", "card"), "aud": "all", "span": kw.pop("span", 6), "cfg": cfg or {}}


def every_tile(pic, sound):
    return [
        t(1, "hero", {"asset": pic, "body": "One line under the heading.", "items": "Find a table | #/games\nRulebook | #/rulebook"}, span=12, style="plain", title="Welcome to the table"),
        t(2, "split", {"asset": pic, "line": "A scene", "body": "Text beside the picture.", "items": "Read more | #/faq", "flag": True}, span=12),
        t(3, "gallery", {"items": f"{pic} | First\n{pic} | Second\n{pic} | Third"}, span=12),
        t(4, "video", {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "line": "A trailer"}),
        t(5, "features", {"items": "Server dice | Rolled where nobody can change them. | roll\nCompendium | Every monster. | compendium\nGuides | Learn as you go. | guide"}, span=12),
        t(6, "divider", {"pick": "diamond"}, span=12, style="plain"),
        t(7, "tabs", {"items": "First | The first panel.\nSecond | The second panel."}),
        t(8, "toc", {}, span=3),
        t(9, "callout", {"pick": "warn", "body": "Mind the step."}, span=9),
        t(10, "quote", {"body": "The table remembers what the dice forget.", "line": "Placeholder source"}, span=12),
        t(11, "ruleexcerpt", {"line": "__FIRST_SECTION__"}),
        t(12, "mappreview", {}),
        t(13, "countdown", {"date": "2031-01-01T00:00:00.000Z", "line": "the next update", "body": "It is here."}),
        t(14, "timeline", {"items": "Era one | A beginning | One line.\nEra two | A middle | One line."}, span=12),
        t(15, "community", {"items": "Discord | https://discord.com\nPatreon | https://www.patreon.com/c/angelsswordrpg/membership"}),
        t(16, "columns", {"items": "Left | Words.\nMiddle | Words.\nRight | Words."}, span=12),
        t(17, "checklist", {"items": "First point\nSecond point | roll"}),
        t(18, "table", {"items": "Thing | One | Two\nRow A | yes | no\nRow B | no | yes"}, span=12),
        t(19, "announce", {"body": "A notice for everyone.", "items": "More | #/faq"}, span=12, style="plain"),
        t(20, "slider", {"items": f"Card one | Text | #/games | {pic}\nCard two | Text | #/rulebook | {pic}\nCard three | Text | #/faq"}, span=12),
        t(21, "sitesearch", {"line": "Search everything"}),
        t(22, "panorama", {"asset": pic, "line": "Hills"}, span=12, style="plain"),
        t(23, "audio", {"asset": sound, "line": "Theme"}),
        t(24, "embed", {"url": "https://twitch.tv/angels_sword"}),
        t(25, "monster", {}, span=4),
        t(26, "classes", {}, span=12),
        t(27, "region", {"pick": "nowhere"}),
        t(28, "tryroll", {}, span=4),
        t(29, "memorial", {}),
        t(30, "watch", {}),
        t(31, "continue", {}),
        t(32, "startchar", {"body": "Two ways in."}),
        t(33, "supportus", {}),
        t(34, "glossary", {}),
        t(35, "onboard", {}),
        t(36, "poll", {"items": "North\nSouth\nEast"}, span=4),
        t(37, "recap", {}),
        t(38, "expositions", {}),
        t(39, "hbshowcase", {}),
        t(40, "status", {"flag": True, "pick": "maint", "body": "Planned maintenance tonight."}, span=12, style="plain"),
    ]


def make_showcase(admin, slug="tile-showcase"):
    pic = admin.api("POST", "/api/assets", {"purpose": "block", "contentType": "image/png", "data": base64.b64encode(png()).decode()})[2]["asset"]["id"]
    snd = admin.api("POST", "/api/assets", {"purpose": "audio", "contentType": "audio/mpeg", "data": base64.b64encode(b"ID3" + bytes(200)).decode()})[2]["asset"]["id"]
    toc = admin.api("GET", "/api/rulebook")[2]["sections"]
    tiles = every_tile(pic, snd)
    for x in tiles:
        if x["cfg"].get("line") == "__FIRST_SECTION__": x["cfg"]["line"] = toc[1]["title"] if len(toc) > 1 else "Introduction"
    r = admin.api("POST", "/api/custom-pages", {"title": "Tile showcase", "slug": slug, "aud": "all", "start": "blank", "menu": {"after": "worldmap"}})
    assert r[0] == 200, r[2]
    r = admin.api("PUT", f"/api/pages/p-{slug}/draft", {"doc": {"tiles": tiles, "sections": [{"id": "s1", "name": "Second half", "pos": "center", "dark": 35, "color": "panel", "pad": "md", "fixed": False, "width": "full"}],
                                                       "layout": {"desktop": {"order": [x["id"] if False else "x-" + x["id"] for x in tiles[:20]] + ["sec-s1"] + ["x-" + x["id"] for x in tiles[20:]]}}}})
    assert r[0] == 200, r[2]
    r = admin.api("POST", f"/api/pages/p-{slug}/publish", {"alsoNav": True}); assert r[0] == 200, r[2]
    return tiles


def test_every_new_tile_draws_on_a_page_staff_made(actor):
    admin = actor("staff-admin")
    tiles = make_showcase(admin)
    admin.goto("p/tile-showcase"); p = admin.page
    p.wait_for_selector('[data-tile="x-z1"]')
    p.wait_for_timeout(600)
    drawn = p.evaluate("() => [...document.querySelectorAll('[data-tile]')].map((e) => e.dataset.tile)")
    for x in tiles:
        assert "x-" + x["id"] in drawn, f"{x['type']} did not draw"
    assert p.locator("text=This tile could not be drawn").count() == 0
    # The page is in the menu (published with the page).
    assert p.locator('#side [data-testid="nav-p-tile-showcase"]').count() == 1
    # Interactions that stay on this site.
    p.click('[data-tile="x-z7"] [role=tab]:nth-child(2)')
    assert p.locator('[data-tile="x-z7"] [role=tabpanel]:not([hidden])').inner_text().strip() == "The second panel."
    p.click('[data-tile="x-z28"] [data-move="heavy"]')
    p.wait_for_selector('[data-tile="x-z28"] [data-out] b')
    assert "Heavy Attack" in p.locator('[data-tile="x-z28"] [data-out]').inner_text()
    p.click('[data-tile="x-z36"] [data-act="t2vote"][data-i="1"]')
    p.wait_for_selector('[data-tile="x-z36"] .t2-poll-r.mine')
    assert "(your vote)" in p.locator('[data-tile="x-z36"] .t2-poll-r.mine').inner_text()
    letters = p.locator('[data-tile="x-z34"] [data-act="t2letter"]')
    if letters.count() > 1:
        letters.nth(1).click()
        assert p.evaluate("() => [...document.querySelectorAll('[data-tile=\"x-z34\"] details')].some((d) => d.hidden)")
    p.click('[data-tile="x-z19"] [data-act="t2dismiss"]')
    assert not p.locator('[data-tile="x-z19"]').is_visible()
    # Video and embed load nothing from the other site until pressed.
    assert p.locator('[data-tile="x-z4"] iframe').count() == 0 and p.locator('[data-tile="x-z24"] iframe').count() == 0
    SHOTS.mkdir(parents=True, exist_ok=True)
    p.reload(); p.wait_for_selector('[data-tile="x-z1"]'); p.wait_for_timeout(800)
    p.screenshot(path=str(SHOTS / "tile-showcase-desktop.png"), full_page=True)
    phone = actor("staff-admin", w=390, h=844)
    phone.goto("p/tile-showcase"); phone.page.wait_for_selector('[data-tile="x-z1"]'); phone.page.wait_for_timeout(600)
    phone.page.screenshot(path=str(SHOTS / "tile-showcase-phone.png"), full_page=True)


def test_guests_see_the_page_only_once_published_and_staff_tiles_only_on_the_staff_page(actor):
    admin = actor("staff-admin")
    r = admin.api("POST", "/api/custom-pages", {"title": "Not yet", "slug": "not-yet", "aud": "all", "start": "starter", "starter": "landing"}); assert r[0] == 200, r[2]
    admin.goto("staff/editor?page=home"); p = admin.page
    p.wait_for_selector('[data-testid="preview-frame"]')
    p.click('[data-testid="layer-add-tile"]')
    p.wait_for_selector('[data-testid="tile-picker"]')
    assert p.locator('[data-testid="pick-attention"]').count() == 0, "staff tiles are not offered outside the Staff page"
    assert p.locator('[data-testid^="pick-"]').count() >= 54
    p.fill("#tp-q", "glossary")
    assert p.locator('[data-testid^="pick-"]').count() == 1
    SHOTS.mkdir(parents=True, exist_ok=True)
    p.fill("#tp-q", ""); p.wait_for_timeout(200)
    p.screenshot(path=str(SHOTS / "editor-add-tile-drawer.png"))
    p.fill("#tp-q", "glossary"); p.click('[data-testid="pick-glossary"]')
    p.wait_for_selector('[data-testid="tile-form"]')
    p.click('[data-testid="tile-save"]')
    p.wait_for_function("() => document.querySelector('[data-testid=\"save-state\"]').textContent.includes('Draft saved')", timeout=8000)
    doc = admin.api("GET", "/api/pages/home/draft")[2]["draft"]["doc"]
    assert any(x["type"] == "glossary" for x in doc["tiles"])
    admin.api("DELETE", "/api/pages/home/draft")
    # The Pages tab lists the new page and the menu.
    p.click('[data-testid="etab-pages"]')
    p.wait_for_selector('[data-testid="cpage-not-yet"]')
    assert "draft only" in p.locator('[data-testid="cpage-not-yet"]').inner_text().lower()
    p.screenshot(path=str(SHOTS / "editor-pages-tab.png"))
    guest = actor("guest")
    guest.goto("p/not-yet"); guest.page.wait_for_selector("text=There is no page here")
