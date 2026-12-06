"""The owner's button rule (docs/ux/BUTTON-STYLES.md), checked in a real browser: every button of the table is a round gold-ringed symbol button with a hover
name and a spoken name; words stay only where the words are the only way to say it; no emoji or typed glyph shows on the table or the builder."""
import re
import pytest

EMOJI = re.compile("[\U0001F300-\U0001FAFF←-⇿☀-➿⬀-⯿■-◿]")
RAIL = ["select", "draw", "line", "erase", "fogcover", "fogreveal", "zone", "sheet", "gm", "order", "chat", "zin", "zout", "zfit"]
FORMER_WORDS = ["Collapse", "Close", "New window", "Expand", "Hide", "Send", "Menu", "Next turn", "Previous", "Roll all", "New scene", "Roll initiative", "New turn", "Cancel", "Save"]


def seated_table(actor, srv):
    gm, pl = actor("user", w=1440, h=900), actor("user", w=1440, h=900)
    gid = gm.api("POST", "/api/games", {"name": "Buttons Table"})[2]["game"]["id"]
    gm.api("PATCH", f"/api/games/{gid}", {"vis": "public", "open": True})
    pl.api("POST", f"/api/games/{gid}/join", {})
    gm.api("POST", f"/api/games/{gid}/session", {"action": "start"})
    return gm, pl, gid


def open_table(a, srv, gid):
    a.page.goto(f"{srv.url}/table.html?game={gid}")
    a.page.wait_for_selector(".rail", timeout=8000)
    a.page.wait_for_timeout(300)
    return a.page


def test_every_rail_button_is_a_round_symbol_button_with_a_name(actor, srv):
    gm, pl, gid = seated_table(actor, srv)
    p = open_table(gm, srv, gid)
    for t in RAIL:
        b = p.locator(f'[data-testid="rail-{t}"]')
        assert b.count() == 1, f"{t} is missing"
        assert b.locator("svg").count() == 1, f"{t} has no symbol"
        assert "txt" not in (b.get_attribute("class") or ""), f"{t} is plain words"
        assert b.evaluate("e => getComputedStyle(e).borderRadius") in ("50%", "21px"), f"{t} is not round"
        assert b.get_attribute("data-tip"), f"{t} has no hover name"
        assert b.get_attribute("aria-label") == b.get_attribute("data-tip"), t
        assert b.inner_text().strip() == "", f"{t} shows words next to its symbol"


def test_hover_name_shows_beside_a_round_button(actor, srv):
    gm, pl, gid = seated_table(actor, srv)
    p = open_table(gm, srv, gid)
    p.locator('[data-testid="rail-line"]').hover()
    p.wait_for_selector(".tip", timeout=2000)
    assert p.locator(".tip").inner_text() == "Line"
    p.mouse.move(700, 400)
    p.wait_for_timeout(100)
    assert p.locator(".tip").count() == 0


def test_windows_chat_hint_and_back_are_symbol_buttons(actor, srv):
    gm, pl, gid = seated_table(actor, srv)
    p = open_table(gm, srv, gid)
    if p.locator('[data-testid="win-order"]').count() == 0:   # Turn order is open by default since 0.4.0
        p.locator('[data-testid="rail-order"]').click()
    win = p.locator('[data-testid="win-order"]')
    win.wait_for(timeout=4000)
    hdr = win.locator(".wh button")
    assert hdr.count() == 4   # 0.4.0: every panel has Pin; the three that can pop out also have New window
    for i in range(4):
        assert hdr.nth(i).locator("svg").count() == 1
        assert hdr.nth(i).inner_text().strip() == ""
    labels = [hdr.nth(i).get_attribute("aria-label") for i in range(4)]
    assert labels[0].startswith("Pin") and labels[1].startswith("New window") and labels[2].startswith(("Collapse", "Expand")) and labels[3].startswith("Close"), labels
    for sel in ('[data-testid="win-chat"] [data-act="wclose"]', ".hint button", '[data-testid="back-room"]', '[data-testid="table-settings-btn"]', '[data-testid="pause-change"]'):
        el = p.locator(sel)
        assert el.locator("svg").count() == 1, sel
        assert el.inner_text().strip() == "", sel
        assert el.get_attribute("data-tip"), sel
    assert p.locator('[data-testid="win-chat"] .wh b').inner_text() == "Chat"


def test_the_words_that_used_to_label_buttons_are_gone_from_the_table(actor, srv):
    gm, pl, gid = seated_table(actor, srv)
    p = open_table(gm, srv, gid)
    p.locator('[data-testid="rail-gm"]').click()
    p.locator('[data-testid="rail-order"]').click()
    p.locator('[data-testid="rail-sheet"]').click()
    p.wait_for_timeout(400)
    texts = [t.strip() for t in p.locator("button").all_inner_texts()]
    for w in FORMER_WORDS:
        assert w not in texts, f'"{w}" is still a worded button'
    # what remains as words: the safety signal, dice, ability names, tabs and chips
    pills = [t.strip() for t in p.locator("button.pill").all_inner_texts() if t.strip()]
    odd = [t for t in pills if t != "Pause or change this" and not re.fullmatch(r"\d*d\d+", t)]
    assert odd == [], f"worded buttons on the table that are not on the keep-words list: {odd}"


def test_no_emoji_or_typed_glyph_on_the_table_or_the_builder(actor, srv):
    gm, pl, gid = seated_table(actor, srv)
    p = open_table(gm, srv, gid)
    p.locator('[data-testid="rail-gm"]').click()
    p.wait_for_timeout(300)
    txt = p.locator("body").inner_text()
    assert not EMOJI.search(txt), EMOJI.search(txt)
    pl.goto("create")
    pl.page.wait_for_selector('[data-testid="bld-next"]', timeout=8000)
    txt = pl.page.locator("#view").inner_text()
    assert not EMOJI.search(txt), EMOJI.search(txt)
    for tid in ("bld-back", "bld-next"):
        b = pl.page.locator(f'[data-testid="{tid}"]')
        assert b.locator("svg").count() == 1 and b.inner_text().strip() == "", tid
        assert b.get_attribute("aria-label"), tid
    assert pl.page.locator('[data-testid="bld-back"]').get_attribute("aria-label") == "Back"
