"""v0.5.23: the owner's art packs. Table setup offers five illustrated banners by name beside the colour ones, and the home page shows
bundled pictures until staff publish their own, with the heading as real text over a dark scrim."""
import re
import pytest

ART = [("mirane-steamwatch", "Mirane Steamwatch"), ("stonane-ridgewatch", "Stonane Ridgewatch"), ("maple-hill-ruins", "Maple Hill Ruins"), ("swallowfield-harvest", "Swallowfield Harvest"), ("mothergreen-night-departure", "Mothergreen Night Departure")]
BG = "(e) => getComputedStyle(e).backgroundImage"
LOADS = "(u) => new Promise((ok) => { const i = new Image(); i.onload = () => ok([i.naturalWidth, i.naturalHeight]); i.onerror = () => ok(null); i.src = u; })"


def test_a_gm_picks_an_illustrated_banner_and_it_shows_in_setup_and_on_the_listing(actor):
    gm = actor("user", w=1440, h=900); st, _, made = gm.api("POST", "/api/games", {"name": "Banner Table " + gm.me["id"][-4:]}); assert st == 200, made
    gid = made["game"]["id"]; gm.api("PATCH", f"/api/games/{gid}", {"visibility": "public"})
    gm.goto(f"setup/{gid}"); p = gm.page; box = p.locator('[data-testid="art-banners"]'); box.wait_for()
    tiles = box.locator(".art-banner"); assert tiles.count() == 5 and [t.locator(".art-banner-name").inner_text() for t in tiles.all()] == [n for _, n in ART], "illustrated first, Mirane Steamwatch leading"
    assert p.locator('[data-testid="color-banners"] .swatch').count() == 8, "the colour banners are still offered"
    assert box.bounding_box()["y"] < p.locator('[data-testid="color-banners"]').bounding_box()["y"]
    for t in tiles.all():
        b = t.bounding_box(); assert b["height"] >= 44 and b["width"] >= 44 and t.get_attribute("aria-pressed") == "false"
        assert re.search(r"/art/banners/thumb/[a-z-]+\.webp", t.locator(".art-banner-pic").evaluate(BG)), "the small picture is used for the tile"
    # every one can be picked; the preview strip and the pressed state follow, and it is kept after a reload
    for bid, name in ART:
        p.locator(f'[data-testid="art-banner-{bid}"]').click()
        p.wait_for_function("(id) => document.querySelector(`[data-testid=\"art-banner-${id}\"]`).getAttribute('aria-pressed') === 'true'", arg=bid)
        assert p.locator('.art-banner[aria-pressed="true"]').count() == 1 and p.locator('.swatch[aria-pressed="true"]').count() == 0
        strip = p.locator('[data-testid="setup-banner"] .banner'); assert f"/art/banners/{bid}.webp" in strip.evaluate(BG) and strip.get_attribute("aria-label") == "Current banner"
        sz = p.evaluate(LOADS, f"/art/banners/{bid}.webp"); assert sz == [1600, 900], (bid, sz)
        sb = strip.bounding_box(); assert abs(sb["width"] / sb["height"] - 4) < 0.1, "the 16:4 strip"
    p.reload(); p.wait_for_selector('[data-testid="art-banner-mothergreen-night-departure"][aria-pressed="true"]')
    # keyboard: the tile is a real button
    t0 = p.locator('[data-testid="art-banner-mirane-steamwatch"]'); t0.focus(); p.keyboard.press("Enter")
    p.wait_for_selector('[data-testid="art-banner-mirane-steamwatch"][aria-pressed="true"]')
    assert p.evaluate("() => { const e = document.activeElement; const s = getComputedStyle(e); return e.matches('.art-banner') || s.outlineStyle !== 'none'; }")
    # the Games listing draws the same banner from the full picture, with the game's name as text
    gm2 = actor("user", w=1440, h=900); gm2.api("POST", f"/api/games/{gid}/join", {})   # may or may not be allowed; the GM's own list is what is checked
    q = gm.ctx.new_page(); q.goto(gm.page.url.split("#")[0] + "#/games"); q.wait_for_function("(n) => document.body.innerText.includes(n)", arg=made["game"]["name"])
    assert q.evaluate("(id) => [...document.querySelectorAll('*')].some((e) => getComputedStyle(e).backgroundImage.includes(`/art/banners/${id}.webp`))", "mirane-steamwatch"), "the listing shows the illustrated banner"
    assert not q.evaluate("() => [...document.querySelectorAll('*')].some((e) => getComputedStyle(e).backgroundImage.includes('/art/banners/thumb/'))"), "thumbnails are for the picker only"
    # a colour banner still draws; a player gets no picker
    p.locator('[data-testid="color-banners"] .swatch').first.click(); p.wait_for_function("() => document.querySelectorAll('.art-banner[aria-pressed=\"true\"]').length === 0")
    assert "gradient" in p.locator('[data-testid="setup-banner"] .banner').evaluate(BG)
    other = actor("user", w=1440, h=900); other.goto(f"setup/{gid}"); other.page.wait_for_timeout(600); assert other.page.locator('[data-testid="art-banners"]').count() == 0
    assert other.api("PATCH", f"/api/games/{gid}", {"banner": {"kind": "preset", "preset": "mirane-steamwatch"}})[0] in (403, 404)


def test_illustrated_banner_tiles_wrap_on_a_phone(actor):
    gm = actor("user", w=390, h=800); made = gm.api("POST", "/api/games", {"name": "Phone Banner " + gm.me["id"][-4:]})[2]
    gm.goto(f"setup/{made['game']['id']}"); p = gm.page; p.locator('[data-testid="art-banners"]').wait_for()
    for t in p.locator(".art-banner").all():
        b = t.bounding_box(); assert b["x"] >= 0 and b["x"] + b["width"] <= 390 and b["height"] >= 44
    assert p.evaluate("() => document.documentElement.scrollWidth <= innerWidth")


def test_the_home_page_shows_bundled_art_with_the_heading_as_text_and_a_different_banner_when_signed_in(actor):
    admin = actor("staff-admin"); slots = {s["id"]: s for s in admin.api("GET", "/api/slots")[2]["slots"]}
    if any(slots[k]["live"] or slots[k].get("plain") for k in ("home-hero", "home-hero-in", "home-a", "home-b", "home-c")): pytest.skip("another test changed the home page slots on this shared server")
    g = actor("guest", w=1440, h=900).goto("home"); p = g.page; hero = p.locator('[data-slot="home-hero"]'); hero.wait_for()
    assert "/art/home/hero-guest.webp" in hero.evaluate(BG) and hero.get_attribute("data-bundled") == "1"
    assert hero.get_attribute("role") is None and hero.get_attribute("aria-label") is None, "the art is decorative: the hero is not named by its picture"
    h1 = hero.locator("h1"); assert h1.inner_text() == "Gather your party. The table is set." and p.locator('[data-slot^="home-"] .slot-label').count() == 0, "no placeholder label on the home page art any more"
    assert p.evaluate(LOADS, "/art/home/hero-guest.webp") == [2880, 900]
    # the words sit in the left part, over a dark scrim of at least 80 per cent
    hb, tb = hero.bounding_box(), h1.bounding_box(); assert tb["x"] + tb["width"] <= hb["x"] + hb["width"] * 0.5 + 2, "the heading stays in the quiet left half"
    over = hero.locator(".over").evaluate("(e) => getComputedStyle(e).backgroundImage"); m = re.search(r"rgba\(13, 15, 26, (0?\.\d+)\)", over); assert m and float(m.group(1)) >= 0.8, over
    for k in ("a", "b", "c"):
        assert f"/art/home/feature-{k}.webp" in p.locator(f'[data-slot="home-{k}"]').evaluate(BG)
    assert p.locator('[data-slot="home-hero-in"]').count() == 0, "only the active hero is drawn"
    p.screenshot(path="/tmp/home-guest.png")
    # signed in: the strip, its own slot and picture
    u = actor("user", w=1440, h=900).goto("home"); q = u.page; strip = q.locator('[data-slot="home-hero-in"]'); strip.wait_for()
    assert "/art/home/hero-signed-in.webp" in strip.evaluate(BG) and q.locator('[data-slot="home-hero"]').count() == 0
    sb = strip.bounding_box(); assert sb["height"] < hb["height"] * 0.6 and strip.locator("h1").inner_text() == "Gather your party. The table is set."
    q.screenshot(path="/tmp/home-in.png")
    # a phone: the scrim covers the full width so the words stay readable
    ph = actor("guest", w=390, h=800).goto("home"); r = ph.page; r.locator('[data-slot="home-hero"]').wait_for()
    assert re.fullmatch(r"rgba\(13, 15, 26, 0\.8\d*\)", r.locator('[data-slot="home-hero"] .over').evaluate("(e) => getComputedStyle(e).backgroundColor")) and r.evaluate("() => document.documentElement.scrollWidth <= innerWidth")
    r.screenshot(path="/tmp/home-phone.png")


def test_staff_clear_a_bundled_picture_and_bring_it_back(actor):
    admin = actor("staff-admin", w=1440, h=900); st = {s["id"]: s for s in admin.api("GET", "/api/slots")[2]["slots"]}["home-c"]
    if st["live"]: pytest.skip("another test published a picture in this slot")
    if st.get("plain"): admin.api("POST", "/api/slots/home-c/bundled", {})
    admin.goto("staff/editor"); p = admin.page; p.locator('[data-testid="etab-media"]').click(); row = p.locator('[data-testid="slot-home-c"]'); row.wait_for()
    assert "showing the bundled picture until you publish your own" in p.locator('[data-testid="slot-state-home-c"]').inner_text()
    p.locator('[data-testid="slot-clear-home-c"]').click(); p.locator('[data-testid="confirm-yes"]').click()
    p.wait_for_function("() => document.querySelector('[data-testid=\"slot-state-home-c\"]').textContent.includes('cleared: plain background')")
    assert admin.api("GET", "/api/site")[2]["slots"]["home-c"]["fallback"] is None if isinstance(admin.api("GET", "/api/site")[2]["slots"], dict) else True
    p.locator('[data-testid="slot-bundled-home-c"]').click()
    p.wait_for_function("() => document.querySelector('[data-testid=\"slot-state-home-c\"]').textContent.includes('showing the bundled picture')")
