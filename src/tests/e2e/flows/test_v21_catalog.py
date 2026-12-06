"""The catalog in a real browser (v0.3.6): compendium and homebrew content are chosen from two separate lists, on the character
sheet and in the GM's shop at the table, and each item shows which side it came from."""
from test_v14_table_moves import seated, open_table, ensure_win


def approved(admin, maker, body):
    it = maker.api("POST", "/api/homebrew", {"vis": "private", **body})[2]["item"]
    maker.api("POST", f"/api/homebrew/{it['id']}/submit")
    assert admin.api("POST", f"/api/staff/homebrew/{it['id']}/approve", {})[0] == 200
    return it


def test_sheet_additions_come_from_two_separate_lists(actor):
    admin = actor("staff-admin"); a = actor("user")
    approved(admin, a, {"kind": "Breakthrough", "name": "Approved Stride", "effect": "Move 5ft further."})
    a.api("POST", "/api/homebrew", {"kind": "Race", "name": "My Tidefolk", "vis": "private", "size": "Medium"})
    a.api("POST", "/api/homebrew", {"kind": "Monster", "name": "My Reef Eel", "vis": "private"})
    ch = a.api("POST", "/api/characters", {"name": "Addie", "main": {"Power": 3, "Focus": 3, "Agility": 3, "Toughness": 3}})[2]["character"]
    a.goto(f"sheet/{ch['id']}"); p = a.page
    p.wait_for_selector('[data-testid="sheet-additions"]')
    comp, home = p.locator('[data-testid="adds-approved"]'), p.locator('[data-testid="adds-homebrew"]')
    # Each side has its own badge and only its own entries; a monster is on neither.
    assert comp.locator('[data-testid="official-badge"]').count() == 1 and comp.locator('[data-testid="hb-badge"]').count() == 0
    assert home.locator('[data-testid="hb-badge"]').count() == 1 and home.locator('[data-testid="official-badge"]').count() == 0
    assert "Approved Stride" in comp.inner_text() and "My Tidefolk" not in comp.inner_text()
    assert "My Tidefolk" in home.inner_text() and "My Reef Eel" not in home.inner_text() and "My Reef Eel" not in comp.inner_text()
    comp.locator("label", has_text="Approved Stride").locator("input").check()
    home.locator("label", has_text="My Tidefolk").locator("input").check()
    p.locator('[data-testid="adds-save"]').click(); p.wait_for_timeout(500)
    got = a.api("GET", f"/api/characters/{ch['id']}/additions")[2]["additions"]
    assert [x["name"] for x in got["compendium"]] == ["Approved Stride"] and [x["name"] for x in got["homebrew"]] == ["My Tidefolk"]
    p.reload(); p.wait_for_selector('[data-testid="sheet-additions"]')
    assert p.locator('[data-testid="adds-approved"] input:checked').count() == 1 and p.locator('[data-testid="adds-homebrew"] input:checked').count() == 1


def test_gm_shop_keeps_approved_and_homebrew_apart_and_badges_the_items(actor, srv):
    admin = actor("staff-admin")
    gm, pl, gid, ch = seated(actor, srv)
    approved(admin, pl, {"kind": "Equipment", "name": "Approved Lantern", "burden": 1})
    gm.api("POST", "/api/homebrew", {"kind": "Equipment", "name": "GM Homebrew Blade", "vis": "private", "burden": 2})
    g = open_table(gm, srv, gid)
    ensure_win(g, "gm")
    g.locator('[data-act="gmtab"][data-t="shop"], [data-testid="gmtab-shop"]').first.click()
    g.wait_for_selector('[data-testid="shop-homebrew"]')
    comp, home = g.locator('[data-testid="shop-compendium"]'), g.locator('[data-testid="shop-homebrew"]')
    assert "Approved Lantern" in comp.inner_text() and "GM Homebrew Blade" not in comp.inner_text()
    assert "GM Homebrew Blade" in home.inner_text() and "Approved Lantern" not in home.inner_text()
    assert comp.locator('[data-testid="official-badge"]').count() == 1 and home.locator('[data-testid="hb-badge"]').count() == 1
    g.locator('[data-testid="shop-homebrew-send"]').click(); g.wait_for_timeout(500)
    g.locator('[data-testid="shop-compendium-send"]').click(); g.wait_for_timeout(500)
    inv = pl.api("GET", f"/api/characters/{ch['id']}")[2]["character"]["inv"]
    marks = {i["name"]: i.get("source") for i in inv}
    assert marks.get("GM Homebrew Blade") == "homebrew" and marks.get("Approved Lantern") == "official"
    # The player's own sheet window at the table badges both.
    q = open_table(pl, srv, gid); ensure_win(q, "sheet")
    q.wait_for_selector('[data-testid="hb-badge"]')
    assert q.locator('.item [data-testid="hb-badge"]').count() == 1 and q.locator('.item [data-testid="official-badge"]').count() == 1
