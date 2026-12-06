"""v0.5.2: everything on a page is a tile staff can place, and every tile can be removed in the editor (and put back)."""
import pytest


def _open(actor, page):
    a = actor("staff-admin", w=1600, h=1000); a.goto("home"); a.api("DELETE", f"/api/pages/{page}/draft")
    a.goto(f"staff/editor?page={page}"); p = a.page
    p.wait_for_selector('[data-testid="preview-frame"]'); f = p.frame_locator('[data-testid="preview-frame"]')
    f.locator(".tile-cell").first.wait_for()
    p.wait_for_function("() => document.querySelectorAll('[data-testid=\"layers\"] .ly').length > 2 && document.querySelector('[data-testid=\"preview-frame\"]').dataset.state === 'ready'")
    return a, p, f


def _settled(p):
    p.wait_for_function("() => /Draft saved/.test(document.querySelector('[data-testid=\"save-state\"]').textContent) && document.querySelector('[data-testid=\"preview-frame\"]').dataset.state === 'ready'", timeout=10000)


def _draft(a, page):
    return a.api("GET", f"/api/pages/{page}/draft")[2]["draft"]["doc"]


def test_nothing_on_a_page_sits_outside_a_tile(actor):
    a = actor("user")
    for page in ("home", "games", "characters", "rulebook", "compendium", "friends", "account", "homebrew", "help", "faq", "worldmap", "search", "no-such-page"):
        a.goto("home") if page != "home" else a.goto("games"); a.goto(page); p = a.page
        p.wait_for_selector('#view .tile-cell [data-testid="site-footer"]')
        loose = p.evaluate("""() => [...document.querySelectorAll('#view > *')].filter((el) => !el.matches('.prevribbon') && !el.querySelector('.tile-cell') && el.textContent.trim()).map((el) => el.className || el.tagName)""")
        assert loose == [], f"{page}: content outside any tile: {loose}"
    g = actor("guest"); g.goto("home"); g.goto("signin"); g.page.wait_for_selector('.tile-cell[data-tid="signin:form"] [data-testid="signin-google-page"]')
    assert g.page.locator('#view .tile-cell [data-testid="site-footer"]').count() == 1


def test_a_built_in_part_the_footer_and_a_block_are_removed_and_put_back(actor):
    a, p, f = _open(actor, "home")
    # each block is its own tile now
    blocks = f.locator('.tile-cell[data-tid^="b-"]'); assert blocks.count() >= 1
    # remove a part the page was built with, from its toolbar on the canvas
    f.locator('.tile-cell[data-tid="home:your-games"]').click(position={"x": 12, "y": 12})
    assert not f.locator('[data-testid="gv-remove"]').is_disabled() and f.locator('[data-testid="gv-dup"]').is_disabled()
    f.locator('[data-testid="gv-remove"]').click(); p.locator('[data-testid="confirm-yes"]').click(); _settled(p)
    assert _draft(a, "home")["removed"] == ["home:your-games"]
    p.wait_for_function("() => !document.querySelector('[data-testid=\"preview-frame\"]').contentDocument.querySelector('.tile-cell[data-tid=\"home:your-games\"]')")
    assert "Your games" in p.locator('[data-testid="layers-removed"]').inner_text() or p.locator('[data-testid="restore-home:your-games"]').count() == 1
    # the footer is a tile: select it from Layers, move it earlier, then remove it from its toolbar on the page
    p.locator('[data-testid="layer-home:footer"]').click()
    f.locator('[data-testid="gv-sel"]').wait_for()
    f.locator('[data-testid="gv-remove"]').click(); p.locator('[data-testid="confirm-yes"]').click(); _settled(p)
    assert sorted(_draft(a, "home")["removed"]) == ["home:footer", "home:your-games"]
    p.wait_for_function("() => !document.querySelector('[data-testid=\"preview-frame\"]').contentDocument.querySelector('[data-testid=\"site-footer\"]')")
    # put both back
    p.locator('[data-testid="restore-home:footer"]').click(); _settled(p)
    p.locator('[data-testid="restore-home:your-games"]').click(); _settled(p)
    assert _draft(a, "home")["removed"] == []
    f.locator('.tile-cell[data-tid="home:your-games"]').wait_for(); f.locator('[data-testid="site-footer"]').wait_for()
    # a block is deleted with its content
    n = len(_draft(a, "home")["blocks"]); bid = blocks.first.get_attribute("data-tid")
    p.locator(f'[data-testid="layer-{bid}"]').click(); f.locator('[data-testid="gv-sel"]').wait_for()
    f.locator('[data-testid="gv-remove"]').click(); p.locator('[data-testid="confirm-yes"]').click(); _settled(p)
    assert len(_draft(a, "home")["blocks"]) == n - 1
    a.api("DELETE", "/api/pages/home/draft")


def test_a_published_removal_is_what_visitors_get(actor):
    a = actor("staff-admin"); a.api("DELETE", "/api/pages/faq/draft")
    live = a.api("GET", "/api/pages/faq")[2]["doc"]
    assert a.api("PUT", "/api/pages/faq/draft", {"doc": {"removed": ["faq:footer"]}})[0] == 200
    assert a.api("POST", "/api/pages/faq/publish", {})[0] == 200
    v = actor("user"); v.goto("home"); v.goto("faq"); v.page.wait_for_selector("#view .tile-cell")
    assert v.page.locator('[data-testid="site-footer"]').count() == 0
    assert a.api("PUT", "/api/pages/faq/draft", {"doc": {"removed": live.get("removed", [])}})[0] == 200 and a.api("POST", "/api/pages/faq/publish", {})[0] == 200
    v.goto("home"); v.goto("faq"); v.page.wait_for_selector('[data-testid="site-footer"]')


def test_the_sign_in_page_is_editable_and_its_form_is_the_one_tile_that_stays(actor):
    a, p, f = _open(actor, "signin")
    cell = f.locator('.tile-cell[data-tid="signin:form"]'); cell.wait_for()
    assert f.locator('[data-testid="signin-google-page"]').count() == 1, "the preview shows the form a signed-out visitor gets"
    p.locator('[data-testid="layer-signin:form"]').click()
    f.locator('[data-testid="gv-sel"]').wait_for(); assert f.locator('[data-testid="gv-remove"]').is_disabled() and f.locator('[data-testid="gv-hide"]').is_disabled()
    n0 = int(f.locator('[data-testid="gv-where"]').inner_text().split("span ")[1].split(" ")[0])
    tool = "gv-wide" if n0 < 12 else "gv-narrow"; f.locator(f'[data-testid="{tool}"]').click(); _settled(p)
    assert _draft(a, "signin")["layout"]["desktop"]["span"]["signin:form"] == (n0 + 1 if n0 < 12 else n0 - 1)
    a.api("DELETE", "/api/pages/signin/draft")
    for page, tid in (("notfound", "notfound:message"), ("search", "search:box"), ("invite", "invite:signin")):
        a2, p2, f2 = _open(actor, page); f2.locator(f'.tile-cell[data-tid="{tid}"]').wait_for()
        assert p2.locator(f'[data-testid="layer-{tid}"]').count() == 1, page
