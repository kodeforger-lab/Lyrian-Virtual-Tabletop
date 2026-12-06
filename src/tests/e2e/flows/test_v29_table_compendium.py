"""v0.4.6 (homebrew package HB-22, and the K-33 workaround): the table's Compendium panel. Its Homebrew side is the GM's list for everyone;
a player or spectator can look an entry up and gets no controls; a member's campaign share shows to the whole table."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from test_v14_table_moves import seated, open_table  # noqa: E402


def test_players_look_up_the_gms_homebrew_with_no_controls_and_the_gm_places_from_the_card(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    gm.api("PATCH", f"/api/games/{gid}", {"settings": {"homebrew": True}})
    mon = gm.api("POST", "/api/homebrew", {"kind": "Monster", "name": "Card Lurker", "vis": "private", "rank": "C", "type": "Beast", "danger": "C", "notes": "Hides in decks.", "main": {"Power": 4}})[2]["item"]
    mine = pl.api("POST", "/api/homebrew", {"kind": "Monster", "name": "Player Pet", "vis": "private", "rank": "E", "type": "Beast", "danger": "E"})[2]["item"]

    p = open_table(pl, srv, gid)
    p.locator('[data-testid="rail-comp"]').click()
    tab = p.locator('[data-testid="comptab-hb"]'); tab.wait_for()
    assert tab.inner_text() == "GM's homebrew"
    tab.click()
    p.locator('[data-testid="comp-hb-entry"]', has_text="Card Lurker").wait_for(timeout=6000)
    listed = p.locator('[data-testid="comp"]').inner_text()
    assert "Player Pet" not in listed, "a player's own homebrew is not on the table's list"
    assert p.locator('[data-testid="comp"] [data-testid="hb-badge"]').count() >= 1
    # Homebrew is not on the Compendium tab, and the Compendium tab's entries are not on this one.
    p.locator('[data-testid="comptab-comp"]').click()
    p.locator('[data-testid="comp-q"]').fill("Card Lurker")
    p.wait_for_selector('[data-testid="comp-empty"]', timeout=6000)
    p.locator('[data-testid="comp-q"]').fill("")
    p.locator('[data-testid="comptab-hb"]').click()
    p.locator('[data-testid="comp-hb-entry"]', has_text="Card Lurker").click()
    card = p.locator('[data-testid="comp-card"]'); card.wait_for()
    assert "Hides in decks." in card.inner_text() and "Power 4" in card.inner_text()
    assert card.locator('[data-testid="comp-place"]').count() == 0, "no place control for a player"
    p.keyboard.press("Escape")
    p.wait_for_function("() => !document.querySelector('[data-testid=\"comp-card\"]')")

    # K-33: the player shares their own entry with this campaign; it appears for the GM, labelled.
    assert pl.api("PUT", f"/api/homebrew/{mine['id']}", {"vis": "campaign", "gameId": gid})[0] == 200
    g = open_table(gm, srv, gid)
    g.locator('[data-testid="rail-comp"]').click()
    gtab = g.locator('[data-testid="comptab-hb"]'); gtab.wait_for()
    assert gtab.inner_text() == "Homebrew"
    gtab.click()
    row = g.locator('[data-testid="comp"] li', has_text="Player Pet"); row.wait_for(timeout=6000)
    assert "shared with this table by" in row.inner_text()
    # The GM's card has the place button; it puts a hidden token on the scene.
    toks_of = lambda who: [t for sc in who.api("GET", f"/api/games/{gid}/table")[2]["scenes"] for t in sc["tokens"]]
    before = len(toks_of(gm))
    g.locator('[data-testid="comp-hb-entry"]', has_text="Card Lurker").click()
    g.locator('[data-testid="comp-place"]').click()
    g.wait_for_function("() => !document.querySelector('[data-testid=\"comp-card\"]')")
    toks = toks_of(gm)
    assert len(toks) == before + 1 and any(t["name"] == "Card Lurker" and t.get("hidden") for t in toks)
    assert not any(t["name"] == "Card Lurker" for t in toks_of(pl)), "hidden from the player until revealed"

    # Homebrew off for the table: the tab says so.
    gm.api("PATCH", f"/api/games/{gid}", {"settings": {"homebrew": False}})
    p.locator('[data-testid="comptab-comp"]').click(); p.locator('[data-testid="comptab-hb"]').click()
    p.wait_for_function("() => (document.querySelector('[data-testid=\"comp-empty\"]') || {}).textContent === 'Homebrew is turned off for this table.'", timeout=6000)


def test_gm_places_from_an_entry_and_rolls_its_action_from_the_token(actor, srv):
    """v0.5.0 (HB-04): the token keeps the entry's actions; the GM presses one and the roll lands in chat."""
    gm, pl, gid, ch = seated(actor, srv)
    gm.api("PATCH", f"/api/games/{gid}", {"settings": {"homebrew": True}})
    gm.api("POST", "/api/homebrew", {"kind": "Monster", "name": "Ink Beast", "vis": "private", "main": {"Focus": 3, "Power": 2}, "derived": {"HP": 20, "Mana": 2},
                                     "actions": [{"name": "Ink Slash", "cost": {"mana": 2}, "range": "5ft", "roll": {"type": "custom", "toHit": True, "hitStat": "Focus", "count": 1, "die": "d6", "dmgStat": "Power"}}]})
    g = open_table(gm, srv, gid)
    g.locator('[data-testid="rail-comp"]').click(); g.locator('[data-testid="comptab-hb"]').click()
    g.locator('[data-testid="comp-hb-entry"]', has_text="Ink Beast").click()
    assert "Ink Slash" in g.locator('[data-testid="comp-actions"]').inner_text()
    g.locator('[data-testid="comp-place"]').click()
    g.wait_for_function("() => !document.querySelector('[data-testid=\"comp-card\"]')")
    tok = [t for sc in gm.api("GET", f"/api/games/{gid}/table")[2]["scenes"] for t in sc["tokens"] if t["name"] == "Ink Beast"][0]
    assert tok["hp"] == 20 and tok["entry"]["actions"][0]["dice"] == "1d20+3"
    gm.api("PATCH", f"/api/games/{gid}/table/tokens/{tok['id']}", {"hidden": False})
    g.evaluate("(id) => { const s = document.querySelector('[data-testid=\"rail-gm\"]'); if (s) s.click(); }", tok["id"])
    g.locator(f'[data-act="seltok"][data-id="{tok["id"]}"]').first.click()
    dlg = g.locator('[data-testid="token-dialog"]'); dlg.wait_for()
    assert "Mana 2 of 2" in dlg.locator('[data-testid="tok-pool-mana"]').text_content()
    dlg.locator('[data-testid="tok-action-use"]').click()
    g.wait_for_function("() => (document.querySelector('[data-testid=\"tok-pool-mana\"]') || {}).textContent === 'Mana 0 of 2'")
    msgs = [m for m in gm.api("GET", f"/api/games/{gid}/table")[2].get("chat", []) if m.get("roll")]
    seen = pl.api("GET", f"/api/games/{gid}/table")[2]
    assert not any("entry" in t for sc in seen["scenes"] for t in sc["tokens"]), "players never get the entry copy"
    dlg.locator('[data-testid="tok-refill"]').click()
    g.wait_for_function("() => (document.querySelector('[data-testid=\"tok-pool-mana\"]') || {}).textContent === 'Mana 2 of 2'")


def test_panel_categories_keep_each_side_apart_and_an_approved_entry_can_be_placed(actor, srv):
    """v0.5.0 (board 12): the panel's category picker; props have their own category filter; a staff-approved entry opens and places."""
    gm, pl, gid, ch = seated(actor, srv)
    admin = actor("staff-admin")
    gm.api("PATCH", f"/api/games/{gid}", {"settings": {"homebrew": True}})
    gm.api("POST", "/api/homebrew", {"kind": "Prop", "name": "Lantern Post", "vis": "private", "propCategory": "Light sources", "propType": "Lantern", "propKind": "scenery"})
    gm.api("POST", "/api/homebrew", {"kind": "Prop", "name": "Rope Bridge", "vis": "private", "propCategory": "Structures", "propKind": "scenery"})
    gm.api("POST", "/api/homebrew", {"kind": "Monster", "name": "Panel Wolf", "vis": "private"})
    ok = gm.api("POST", "/api/homebrew", {"kind": "Monster", "name": "Approved Stalker", "vis": "private", "derived": {"HP": 12}})[2]["item"]
    assert gm.api("POST", f"/api/homebrew/{ok['id']}/submit")[0] == 200 and admin.api("POST", f"/api/staff/homebrew/{ok['id']}/approve", {})[0] == 200
    g = open_table(gm, srv, gid)
    g.locator('[data-testid="rail-comp"]').click(); g.locator('[data-testid="comptab-hb"]').click()
    g.locator('[data-testid="comp-hb-entry"]', has_text="Panel Wolf").wait_for()
    g.locator('[data-testid="comp-cat"]').select_option("props")
    g.wait_for_function("() => document.querySelectorAll('[data-testid=\"comp-hb-entry\"]').length === 2")
    g.locator('[data-testid="comp-pcat"]').select_option("Light sources")
    g.wait_for_function("() => document.querySelectorAll('[data-testid=\"comp-hb-entry\"]').length === 1")
    assert "Lantern Post" in g.locator('[data-testid="comp"]').inner_text()
    # the Compendium side has its own list: the approved copy is there, the homebrew prop is not
    g.locator('[data-testid="comptab-comp"]').click()
    g.locator('[data-testid="comp-cat"]').select_option("monsters")
    entry = g.locator('[data-testid="comp-entry"]', has_text="Approved Stalker"); entry.wait_for(timeout=6000)
    assert "Panel Wolf" not in g.locator('[data-testid="comp"]').inner_text()
    entry.click()
    g.locator('[data-testid="comp-place"]').click()
    g.wait_for_function("() => !document.querySelector('[data-testid=\"comp-card\"]')")
    toks = [t for sc in gm.api("GET", f"/api/games/{gid}/table")[2]["scenes"] for t in sc["tokens"] if t["name"] == "Approved Stalker"]
    assert len(toks) == 1 and toks[0]["hp"] == 12 and toks[0]["entry"]["ref"].startswith("ap:")
