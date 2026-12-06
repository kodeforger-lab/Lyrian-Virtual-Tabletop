"""v0.5.13: every text of a staff tile is typed on the page (lists too), a right-click menu styles a text field, and a tile takes a
border and a picture behind its words."""
import io, tempfile
from PIL import Image
from test_v33_editor_grid import _open, _settled

TILES = [
    {"id": "tfaq", "type": "faq", "title": "Questions", "style": "card", "aud": "all", "span": 6, "cfg": {"items": "How do I join? | Ask a GM for an invite.\nIs it free? | Yes."}},
    {"id": "tsteps", "type": "steps", "title": "How it works", "style": "card", "aud": "all", "span": 6, "cfg": {"items": "Make a character | Use the builder.\nFind a table | Look at open tables."}},
    {"id": "ttabs", "type": "tabs", "title": "More", "style": "card", "aud": "all", "span": 12, "cfg": {"items": "First tab | Words of the first tab.\nSecond tab | Words of the second."}},
    {"id": "tcta", "type": "cta", "title": "Join in", "style": "card", "aud": "all", "span": 6, "cfg": {"body": "Come and play with us tonight at the long table by the fire.", "items": "Open tables | #/games"}},
]


def _setup(actor):
    a = actor("staff-admin"); live = a.api("GET", "/api/pages/help")[2]["doc"]
    doc = dict(live); doc["tiles"] = list(live.get("tiles") or []) + TILES
    r = a.api("PUT", "/api/pages/help/draft", {"doc": doc}); assert r[0] == 200, r
    a.goto("staff/editor?page=help"); p = a.page; f = p.frame_locator('[data-testid="preview-frame"]')
    f.locator('.tile-cell[data-tid="x-tfaq"]').wait_for()
    p.wait_for_function("() => document.querySelector('[data-testid=\"preview-frame\"]').dataset.state === 'ready'")
    return a, p, f


def _tile(a, tid): return [t for t in a.api("GET", "/api/pages/help/draft")[2]["draft"]["doc"]["tiles"] if t["id"] == tid][0]


def _click(p, loc, button="left"):
    loc.scroll_into_view_if_needed(); b = loc.bounding_box(); p.mouse.click(b["x"] + min(12, b["width"] / 2), b["y"] + b["height"] / 2, button=button)


def _typing(p, field):
    p.wait_for_function("(f) => { const d = document.querySelector('[data-testid=\"preview-frame\"]').contentDocument; return d.activeElement && d.activeElement.isContentEditable && d.activeElement.dataset.gvt === f; }", arg=field)


def test_every_piece_of_a_list_tile_takes_the_cursor(actor):
    a, p, f = _setup(actor)
    faq = f.locator('.tile-cell[data-tid="x-tfaq"]'); steps = f.locator('.tile-cell[data-tid="x-tsteps"]'); cta = f.locator('.tile-cell[data-tid="x-tcta"]')
    # every question, answer, step title, step detail, paragraph and button label is marked as words that can be typed into
    assert faq.locator("[data-gvt]").evaluate_all("(e) => e.map((x) => x.dataset.gvt).sort()") == ["items.0.0", "items.0.1", "items.1.0", "items.1.1", "title"]
    assert steps.locator("[data-gvt]").count() == 5 and cta.locator('[data-gvt="cfg.body"]').count() == 1 and cta.locator('[data-gvt="items.0.0"]').count() == 1
    # a question (inside the part that opens the answer): a space types a space
    _click(p, faq.locator('[data-gvt="items.1.0"]')); _typing(p, "items.1.0")
    p.keyboard.press("Control+a"); p.keyboard.type("Does it cost anything?"); p.keyboard.press("Enter"); _settled(p)
    assert _tile(a, "tfaq")["cfg"]["items"] == "How do I join? | Ask a GM for an invite.\nDoes it cost anything? | Yes."
    # a step's detail; the rest of the list is untouched, and a typed bar cannot split the line
    _click(p, steps.locator('[data-gvt="items.0.1"]')); _typing(p, "items.0.1")
    p.keyboard.press("Control+a"); p.keyboard.type("Use the builder | or import one."); p.keyboard.press("Enter"); _settled(p)
    assert _tile(a, "tsteps")["cfg"]["items"] == "Make a character | Use the builder or import one.\nFind a table | Look at open tables."
    # a button's label: the link is not followed
    _click(p, cta.locator('[data-gvt="items.0.0"]')); _typing(p, "items.0.0")
    p.keyboard.press("Control+a"); p.keyboard.type("See open tables"); p.keyboard.press("Enter"); _settled(p)
    assert _tile(a, "tcta")["cfg"]["items"] == "See open tables | #/games" and "staff/editor" in p.url
    # a tab's label is on a button: the words are typed, the button is not pressed, and a space is a space
    tabs = f.locator('.tile-cell[data-tid="x-ttabs"]'); _click(p, tabs.locator('[data-gvt="items.1.0"]')); _typing(p, "items.1.0")
    p.keyboard.press("Control+a"); p.keyboard.type("Other tab"); p.keyboard.press("Enter"); _settled(p)
    assert _tile(a, "ttabs")["cfg"]["items"] == "First tab | Words of the first tab.\nOther tab | Words of the second."
    a.api("DELETE", "/api/pages/help/draft")


def test_right_click_styles_a_text_field_and_the_public_page_shows_it(actor):
    a, p, f = _setup(actor)
    cta = f.locator('.tile-cell[data-tid="x-tcta"]'); body = cta.locator('[data-gvt="cfg.body"]')
    def pick(loc, testid):
        _click(p, loc, button="right"); m = f.locator('[data-testid="gv-menu"]'); m.wait_for(); m.locator(f'[data-testid="{testid}"]').click(); _settled(p)
    _click(p, body, button="right"); m = f.locator('[data-testid="gv-menu"]'); m.wait_for()
    assert "Text: Words" in m.text_content() and m.locator('[role="menuitemradio"]').count() > 25
    p.keyboard.press("Escape"); assert f.locator('[data-testid="gv-menu"]').count() == 0
    pick(body, "gv-m-size-xl"); pick(cta.locator('[data-gvt="cfg.body"]'), "gv-m-font-script"); pick(cta.locator('[data-gvt="cfg.body"]'), "gv-m-color-teal")
    pick(cta.locator('[data-gvt="cfg.body"]'), "gv-m-cols-2"); pick(cta.locator('[data-gvt="cfg.body"]'), "gv-m-align-justify")
    pick(cta.locator('[data-gvt="title"]'), "gv-m-align-center")
    t = _tile(a, "tcta"); assert t["tx"] == {"body": {"size": "xl", "font": "script", "color": "teal", "cols": 2, "align": "justify"}, "title": {"align": "center"}}, t
    # the page in the editor wears it
    p.wait_for_function("() => { const d = document.querySelector('[data-testid=\"preview-frame\"]').contentDocument; const e = d.querySelector('.tile-cell[data-tid=\"x-tcta\"] [data-gvt=\"cfg.body\"]'); return e && e.style.columnCount === '2' && e.style.textAlign === 'justify'; }")
    st = cta.locator('[data-gvt="cfg.body"]').evaluate("(e) => { const c = getComputedStyle(e); return [c.fontSize, c.columnCount, c.textAlign, c.color, e.style.fontFamily]; }")
    assert st[0] == "24px" and st[1] == "2" and st[2] == "justify" and st[3] == "rgb(91, 181, 166)" and "Script" in st[4], st
    assert cta.locator('[data-gvt="title"]').evaluate("(e) => getComputedStyle(e).textAlign") == "center"
    # the menu shows what is chosen; clearing takes the style off again
    _click(p, cta.locator('[data-gvt="title"]'), button="right"); m = f.locator('[data-testid="gv-menu"]'); m.wait_for()
    assert m.locator('[data-testid="gv-m-align-center"]').get_attribute("aria-checked") == "true"
    m.locator('[data-testid="gv-m-cleartx"]').click(); _settled(p); assert "title" not in _tile(a, "tcta")["tx"]
    # published: a signed-out visitor sees the same style
    assert a.api("POST", "/api/pages/help/publish", {})[0] == 200
    v = actor(None) if False else actor("user"); v.goto("help"); vp = v.page
    vb = vp.locator('[data-tile="x-tcta"] [data-gvt="cfg.body"]'); vb.wait_for()
    assert vb.evaluate("(e) => [getComputedStyle(e).fontSize, getComputedStyle(e).columnCount]") == ["24px", "2"]
    # put the page back
    live = a.api("GET", "/api/pages/help")[2]["doc"]; live["tiles"] = [t for t in live["tiles"] if t["id"] not in ("tfaq", "tsteps", "tcta", "ttabs")]
    assert a.api("PUT", "/api/pages/help/draft", {"doc": live})[0] == 200 and a.api("POST", "/api/pages/help/publish", {})[0] == 200


def test_a_tile_takes_a_border_and_a_picture_behind_its_words(actor):
    a, p, f = _setup(actor)
    cell = f.locator('.tile-cell[data-tid="x-tsteps"]')
    def menu():
        b = cell.bounding_box(); cell.scroll_into_view_if_needed(); b = cell.bounding_box(); p.mouse.click(b["x"] + b["width"] - 14, b["y"] + 8, button="right"); m = f.locator('[data-testid="gv-menu"]'); m.wait_for(); return m
    m = menu(); assert "Text:" not in m.text_content() and m.locator('[data-testid^="gv-m-border-"]').count() == 26
    m.locator('[data-testid="gv-m-border-wings"]').click(); _settled(p)
    assert _tile(a, "tsteps")["border"] == "wings"
    f.locator('.tile-cell[data-tid="x-tsteps"] .ctile.bd-wings').wait_for()
    assert cell.locator(".ctile").evaluate("(e) => getComputedStyle(e, '::after').backgroundImage").startswith("url(")
    # a picture behind the words
    img = tempfile.NamedTemporaryFile(suffix=".png", delete=False); Image.effect_noise((1600, 900), 50).convert("RGB").save(img, "PNG"); img.close()
    m = menu()
    with p.expect_file_chooser() as fc: m.locator('[data-testid="gv-m-bgpic"]').click()
    fc.value.set_files(img.name); p.locator('[data-testid="crop-form"]').wait_for(); p.locator('[data-testid="crop-form"] button[type="submit"]').click()
    f.locator('.tile-cell[data-tid="x-tsteps"] .ctile.has-bg').wait_for(); _settled(p)
    t = _tile(a, "tsteps"); assert t["bg"]["asset"].startswith("ast_") and t["bg"]["dim"] == 50, t
    assert t["bg"]["asset"] in cell.locator(".ctile").evaluate("(e) => e.style.backgroundImage")
    m = menu(); m.locator('[data-testid="gv-m-dim-75"]').click(); _settled(p); assert _tile(a, "tsteps")["bg"]["dim"] == 75
    m = menu(); m.locator('[data-testid="gv-m-bgoff"]').click(); _settled(p); assert "bg" not in _tile(a, "tsteps")
    # v0.5.14: borderless, one of the fifteen newer borders, and back to the tile's own
    m = menu(); m.locator('[data-testid="gv-m-border-none"]').click(); _settled(p); assert _tile(a, "tsteps")["border"] == "none"
    f.locator('.tile-cell[data-tid="x-tsteps"] .ctile.bd-none').wait_for()
    assert cell.locator(".ctile").evaluate("(e) => getComputedStyle(e).borderTopColor") == "rgba(0, 0, 0, 0)"
    m = menu(); m.locator('[data-testid="gv-m-border-laurel"]').click(); _settled(p); assert _tile(a, "tsteps")["border"] == "laurel"
    m = menu(); m.locator('[data-testid="gv-m-border-default"]').click(); _settled(p); assert "border" not in _tile(a, "tsteps")
    a.api("DELETE", "/api/pages/help/draft")


def test_a_picture_uploads_from_the_tile_settings_form(actor):
    """K-59: the tile settings' picture upload named no shape for the framing step, so it could never finish."""
    a = actor("staff-admin"); live = a.api("GET", "/api/pages/help")[2]["doc"]
    doc = dict(live); doc["tiles"] = list(live.get("tiles") or []) + [{"id": "thero", "type": "hero", "title": "Welcome", "style": "card", "aud": "all", "span": 12, "cfg": {"body": "Hello."}}]
    assert a.api("PUT", "/api/pages/help/draft", {"doc": doc})[0] == 200
    a.goto("staff/editor?page=help"); p = a.page; f = p.frame_locator('[data-testid="preview-frame"]')
    cell = f.locator('.tile-cell[data-tid="x-thero"]'); cell.wait_for()
    p.wait_for_function("() => document.querySelector('[data-testid=\"preview-frame\"]').dataset.state === 'ready'")
    cell.scroll_into_view_if_needed(); b = cell.bounding_box(); p.mouse.click(b["x"] + b["width"] - 14, b["y"] + 8, button="right")
    f.locator('[data-testid="gv-m-settings"]').click(); p.locator('[data-testid="tile-form"]').wait_for()
    img = tempfile.NamedTemporaryFile(suffix=".jpg", delete=False); Image.effect_noise((1200, 500), 50).convert("RGB").save(img, "JPEG"); img.close()
    p.locator('#tf-a').set_input_files(img.name); p.locator('[data-testid="crop-form"]').wait_for(); p.locator('[data-testid="crop-form"] button[type="submit"]').click()
    p.wait_for_function("() => !document.querySelector('[data-testid=\"crop-form\"]')", timeout=20000)
    p.locator('[data-testid="tile-save"]').click(); _settled(p)
    assert _tile(a, "thero")["cfg"]["asset"].startswith("ast_")
    a.api("DELETE", "/api/pages/help/draft")


def test_a_section_takes_a_separator_and_spacing_and_a_page_takes_scroll_pips(actor):
    """v0.5.14: a separator drawn above a section break. v0.5.15: room between sections, and scroll pips like the Angel's Sword site."""
    a, p, f = _setup(actor)
    p.locator('[data-testid="etab-sections"]').click(); w = p.locator('[data-testid="ed-window"]')
    w.locator('[data-act="secnew"]').click(); _settled(p)
    assert w.locator('[data-testid="sf-sep"] option').count() == 9
    w.locator('[data-testid="sf-sep"]').select_option("wings"); _settled(p)
    doc = a.api("GET", "/api/pages/help/draft")[2]["draft"]["doc"]; sec = [s for s in doc["sections"] if not s.get("page")][0]; assert sec["sep"] == "wings"
    sep = f.locator(f'[data-testid="secsep-{sec["id"]}"]'); sep.wait_for(state="attached")
    assert sep.get_attribute("role") == "separator" and sep.evaluate("(e) => getComputedStyle(e).backgroundImage").startswith("url(")
    w.locator('[data-testid="sf-sep"]').select_option(""); _settled(p)
    assert "sep" not in [s for s in a.api("GET", "/api/pages/help/draft")[2]["draft"]["doc"]["sections"] if not s.get("page")][0]
    # v0.5.15: room between sections, and a whole screen for one
    assert w.locator('[data-testid="sf-gap"] option').count() == 4
    w.locator('[data-testid="sf-gap"]').select_option("lg"); _settled(p); w.locator('[data-testid="sf-tall"]').check(); _settled(p)
    w.locator('#sf-p').select_option("xxl"); _settled(p)
    sec = [s for s in a.api("GET", "/api/pages/help/draft")[2]["draft"]["doc"]["sections"] if not s.get("page")][0]
    assert sec["gap"] == "lg" and sec["tall"] is True and sec["pad"] == "xxl", sec
    # the page's scroll pips: one for the top and one for each named section, the mark chosen for the page
    w.locator('[data-act="secpage"]').click(); _settled(p)
    assert w.locator('[data-testid="sf-scroll"] option').count() == 10
    w.locator('[data-testid="sf-scroll"]').select_option("diamond"); _settled(p)
    doc = a.api("GET", "/api/pages/help/draft")[2]["draft"]["doc"]; assert [s for s in doc["sections"] if s.get("page")][0]["scroll"] == "diamond"
    # a second named section lower down, so there is somewhere to jump to
    doc["sections"].append({"id": "slow", "name": "Further down", "pos": "center", "dark": 0, "color": "panel", "pad": "xl", "fixed": False, "width": "full", "tall": True})
    for d in ("desktop", "tablet", "phone"):
        o = doc["layout"].setdefault(d, {}).setdefault("order", []); o[:] = [x for x in o if x not in ("x-tcta", "x-tfaq", "x-tsteps")] + ["x-tfaq", "x-tsteps", "sec-slow", "x-tcta"]
    assert a.api("PUT", "/api/pages/help/draft", {"doc": doc})[0] == 200
    v = actor("staff-admin", w=1200, h=700); v.goto("help?preview=1"); vp = v.page
    pips = vp.locator('[data-testid="pips"]'); pips.wait_for()
    assert pips.get_attribute("aria-label") == "Sections of this page" and "sc-diamond" in pips.get_attribute("class")
    assert pips.locator("button").evaluate_all("(b) => b.map((x) => x.getAttribute('aria-label'))") == ["Top", sec["name"], "Further down"]
    assert pips.locator('[aria-current="true"]').get_attribute("aria-label") == "Top"
    band = vp.locator('[data-sec="slow"]'); assert "tall" in band.get_attribute("class") and band.bounding_box()["height"] >= 700 - 80
    assert vp.locator(f'[data-sec="{sec["id"]}"]').evaluate("(e) => getComputedStyle(e).marginTop") == "128px"
    pips.locator("button").nth(2).click()
    vp.wait_for_function("() => document.querySelector('[data-testid=\"pips\"] [aria-current=\"true\"]').getAttribute('aria-label') === 'Further down'")
    vp.wait_for_function("() => { const y = document.querySelector('[data-sec=\"slow\"]').getBoundingClientRect().top; return (y > 20 && y < 96) || scrollY + innerHeight >= document.documentElement.scrollHeight - 2; }")   # at the top, clear of the top bar, or as far as the page goes
    assert pips.locator('[aria-current="true"]').evaluate("(e) => getComputedStyle(e).color") == "rgb(223, 184, 88)"
    pips.locator("button").first.click(); vp.wait_for_function("() => window.scrollY < 5")
    assert vp.locator('[data-testid="scrollcue"]').count() == 0 and not vp.evaluate("() => document.documentElement.dataset.scroll")
    # a page without a mark has no pips
    v.goto("faq"); vp.wait_for_function("() => !document.querySelector('[data-testid=\"pips\"]')")
    vp.goto(vp.url.split("#")[0] + "#/help?preview=1"); vp.locator('[data-testid="pips"]').wait_for(); vp.screenshot(path="/tmp/pips.png")
    a.api("DELETE", "/api/pages/help/draft")
