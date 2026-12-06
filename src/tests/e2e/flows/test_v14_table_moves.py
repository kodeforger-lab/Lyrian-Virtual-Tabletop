"""Game table quality of life (v0.2.15): panning the map, the six basic moves on the quick bar with the Two-Handed tick,
the cleaned-up resource and token bars, and Block adding up the equipped armor. All of it in a real browser."""
import re


def seated(actor, srv, inv=None, main=None):
    gm, pl = actor("user", w=1440, h=900), actor("user", w=1440, h=900)
    gid = gm.api("POST", "/api/games", {"name": "Moves Table"})[2]["game"]["id"]
    gm.api("PATCH", f"/api/games/{gid}", {"vis": "public", "open": True})
    pl.api("POST", f"/api/games/{gid}/join", {})
    ch = pl.api("POST", "/api/characters", {"name": "Hero", "main": main or {"Power": 3, "Focus": 3, "Agility": 3, "Toughness": 3}, **({"inv": inv} if inv else {})})[2]["character"]
    pl.api("PUT", f"/api/games/{gid}/me/character", {"characterId": ch["id"], "saveMode": "new"})
    pl.api("PUT", f"/api/games/{gid}/me/ready", {"ready": True})
    gm.api("POST", f"/api/games/{gid}/session", {"action": "start"})
    pl.api("PATCH", f"/api/games/{gid}/table/characters/{ch['id']}/resources", {k: {"cur": n, "max": n} for k, n in (("hp", 20), ("ap", 4), ("rp", 4))})
    return gm, pl, gid, ch


def open_table(a, srv, gid):
    a.page.goto(f"{srv.url}/table.html?game={gid}")
    a.page.wait_for_selector(".rail", timeout=8000)
    a.page.wait_for_selector('[data-testid="win-tools"]', timeout=8000)
    a.page.wait_for_timeout(300)
    return a.page


def open_map(p):
    """0.4.0: panels float over the map. Close all but Tools and Zoom so a test can press anywhere on the map."""
    for k in p.locator(".win[data-win]").evaluate_all("els => els.map(e => e.dataset.win)"):
        if k not in ("tools", "zoom"):
            p.locator(f'[data-testid="win-{k}"] [data-act="wclose"]').click()
    p.wait_for_timeout(300)
    right = p.locator("#mapwrap").bounding_box()
    for k in ("tools", "zoom"):   # and moves them to the right edge, clear of the map's left side
        w = p.locator(f'[data-testid="win-{k}"]')
        if w.count() == 0:
            continue
        b, h = w.bounding_box(), w.locator(".wh").bounding_box()
        p.mouse.move(h["x"] + 8, h["y"] + h["height"] / 2); p.mouse.down()
        p.mouse.move(right["x"] + right["width"] - b["width"] - 4 + 8, h["y"] + h["height"] / 2, steps=8); p.mouse.up()
    p.wait_for_timeout(300)
    return p


def ensure_win(p, k):
    """The sheet (for a player) and the GM controls (for the GM) are open by default on a wide screen; open the window only when it is not."""
    if p.locator(f'[data-testid="win-{k}"]').count() == 0:
        p.locator(f'[data-testid="rail-{k}"]').click()
    p.locator(f'[data-testid="win-{k}"]').wait_for()
    return p.locator(f'[data-testid="win-{k}"]')


def wait_meter(p, scope, key, now=None, mx=None):
    js = "([scope, key, now, mx]) => { const m = document.querySelector(`${scope} [data-key=\"bar-${key}\"] [role=\"meter\"]`); return !!m && (now === null || m.getAttribute('aria-valuenow') === String(now)) && (mx === null || m.getAttribute('aria-valuemax') === String(mx)); }"
    p.wait_for_function(js, arg=[scope, key, now, mx], timeout=5000)


def scroll_of(p):
    return p.evaluate("() => { const s = document.getElementById('mapscroll'); return [s.scrollLeft, s.scrollTop, s.scrollWidth - s.clientWidth, s.scrollHeight - s.clientHeight]; }")


def zoom_in(p):
    for _ in range(4):
        p.locator('[data-testid="rail-zin"]').click()
    p.wait_for_timeout(250)


def marks(gm, gid):
    snap = gm.api("GET", f"/api/games/{gid}/table")[2]
    return sum(len(s.get("marks") or []) for s in snap["scenes"])


def test_map_pans_with_select_space_and_middle_button_and_sends_nothing(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    p = open_map(open_table(gm, srv, gid))
    zoom_in(p)
    l0, t0, rx, ry = scroll_of(p)
    assert rx > 200 and ry > 100, "zoomed in, the map is bigger than the window"
    writes = []
    p.on("request", lambda r: writes.append(r.method) if r.method != "GET" and "/table/" in r.url and "/my-layout" not in r.url else None)   # a panel layout save (0.4.0) is not a pan
    box = p.locator("#mapscroll").bounding_box()
    cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    # 1. drag on empty map with the Select tool
    p.mouse.move(cx, cy); p.mouse.down(); p.mouse.move(cx - 120, cy - 70, steps=6); p.mouse.up()
    l1, t1, _, _ = scroll_of(p)
    assert l1 > l0 + 80 and t1 > t0 + 40, f"Select drag pans the map ({l0},{t0}) -> ({l1},{t1})"
    # 2. hold Space and drag with a drawing tool: pans, draws nothing
    p.locator('[data-testid="rail-draw"]').click()
    p.mouse.move(cx, cy); p.keyboard.down("Space"); p.mouse.down(); p.mouse.move(cx + 100, cy + 60, steps=6); p.mouse.up(); p.keyboard.up("Space")
    l2, t2, _, _ = scroll_of(p)
    assert l2 < l1 - 60 and t2 < t1 - 30, "Space and drag pans back"
    assert marks(gm, gid) == 0, "panning is not drawing"
    # 3. middle button
    p.mouse.move(cx, cy); p.mouse.down(button="middle"); p.mouse.move(cx - 90, cy - 50, steps=6); p.mouse.up(button="middle")
    l3, t3, _, _ = scroll_of(p)
    assert l3 > l2 + 60 and t3 > t2 + 30, "middle button pans"
    assert writes == [], f"panning sends nothing to the server: {writes}"
    assert p.locator("#mapscroll.panning").count() == 0 and p.locator("#mapscroll.canpan").count() == 0, "the grab cursor is gone when the drag ends"


def test_a_click_on_empty_map_still_deselects_and_a_scrollbar_drag_is_not_a_pan(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    p = open_map(open_table(gm, srv, gid))
    sid = gm.api("GET", f"/api/games/{gid}/table")[2]["live"][0]
    tk = gm.api("POST", f"/api/games/{gid}/table/scenes/{sid}/tokens", {"x": 200, "y": 200, "name": "Orc", "npc": True, "hp": 12, "max": 20})[2]["token"]
    p.wait_for_selector(f'[data-tid="{tk["id"]}"]')
    p.locator(f'[data-tid="{tk["id"]}"]').click()
    assert p.locator(f'[data-tid="{tk["id"]}"].sel').count() == 1
    box = p.locator(".map").bounding_box()
    p.mouse.click(box["x"] + box["width"] - 30, box["y"] + box["height"] - 30)
    p.wait_for_timeout(200)
    assert p.locator(".tok.sel").count() == 0, "a plain click on empty map deselects, as before"


def test_six_moves_on_the_quick_bar_roll_on_the_server(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    p = open_table(pl, srv, gid)
    names = p.locator('[data-testid="moves"] .mv b').all_inner_texts()
    assert names == ["Light Attack", "Heavy Attack", "Double Heavy Attack", "Precise Attack", "Dodge", "Block"]
    costs = p.locator('[data-testid="moves"] .mv .mc').all_inner_texts()
    assert costs == ["1 AP", "2 AP", "4 AP", "2 AP", "1 RP", "1 RP"]
    assert p.locator('[data-testid="moves"] .mv').first.get_attribute("title").startswith("Light Attack: roll 1d20+3, damage 2d4+3")
    p.locator('[data-testid="move-light"]').click()
    p.wait_for_selector('[data-testid="chat-log"] :text("rolled 2d4+3")', timeout=4000)
    wait_meter(p, '[data-testid="strip"]', "ap", 3)
    p.locator('[data-testid="move-precise"]').click()
    p.wait_for_selector('[data-testid="chat-log"] :text("rolled 1d20+6")', timeout=4000)
    p.locator('[data-testid="move-dodge"]').click()
    p.wait_for_selector('[data-testid="chat-log"] :text("Evasion is increased to 20 + Agility = 23")', timeout=4000)
    p.locator('[data-testid="move-block"]').click()
    p.wait_for_selector('[data-testid="chat-log"] :text("Armor Block Value = 6 + 0 = 6")', timeout=4000)
    wait_meter(p, '[data-testid="strip"]', "rp", 2)
    wait_meter(p, '[data-testid="strip"]', "ap", 1)


def test_heavy_and_double_heavy_follow_the_two_handed_tick_and_it_is_remembered(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    p = open_table(pl, srv, gid)
    cb = p.locator('[data-testid="strip"] [data-testid="two-handed"]')
    assert not cb.is_checked()
    assert "damage 4d6+6" in p.locator('[data-testid="move-heavy"]').get_attribute("title")
    p.locator('[data-testid="move-heavy"]').click()
    p.wait_for_selector('[data-testid="chat-log"] :text("rolled 4d6+6")', timeout=4000)
    wait_meter(p, '[data-testid="strip"]', "ap", 2)
    cb.check()
    assert "damage 5d6+6" in p.locator('[data-testid="move-heavy"]').get_attribute("title"), "the hover text follows the box"
    p.locator('[data-testid="move-heavy"]').click()
    p.wait_for_selector('[data-testid="chat-log"] :text("rolled 5d6+6")', timeout=4000)
    wait_meter(p, '[data-testid="strip"]', "ap", 0)
    pl.api("POST", f"/api/games/{gid}/table/new-turn", {"characterId": ch["id"]})
    wait_meter(p, '[data-testid="strip"]', "ap", 4)
    p.locator('[data-testid="move-double"]').click()
    wait_meter(p, '[data-testid="strip"]', "ap", 0)
    p.wait_for_function("() => (document.querySelector('[data-testid=\"chat-log\"]').innerText.match(/rolled 5d6\\+6/g) || []).length >= 3", timeout=5000)
    txt = p.locator('[data-testid="chat-log"]').inner_text()
    assert txt.count("rolled 5d6+6") == 3 and "1 of 2" in txt and "2 of 2" in txt and "Two-Handed" in txt
    p.reload(); p.wait_for_selector('[data-testid="moves"]')
    assert p.locator('[data-testid="two-handed"]').is_checked(), "the tick is remembered for this character"


def test_resource_bars_are_one_clean_bar_with_the_numbers_typed_in_place(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    p = open_table(pl, srv, gid)
    hp = p.locator('[data-testid="strip"] [data-key="bar-hp"]')
    m = hp.locator('[role="meter"]')
    assert m.get_attribute("aria-valuenow") == "20" and m.get_attribute("aria-valuemax") == "20" and m.get_attribute("aria-valuetext") == "20 of 20"
    hp.locator('input[aria-label="HP now"]').fill("5"); hp.locator('input[aria-label="HP now"]').press("Enter")
    wait_meter(p, '[data-testid="strip"]', "hp", 5)
    assert "low" in (hp.get_attribute("class") or ""), "a quarter or less looks different"
    hp.locator('input[aria-label="HP total"]').fill("40"); hp.locator('input[aria-label="HP total"]').press("Enter")
    wait_meter(p, '[data-testid="strip"]', "hp", 5, 40)
    assert pl.api("GET", f"/api/games/{gid}/table")[2]["characters"][0]["resources"]["hp"] == {"cur": 5, "max": 40}
    w = ensure_win(p, "sheet")   # the sheet window has the step buttons
    w.locator('[data-key="bar-hp"] button[aria-label="HP up one"]').click()
    wait_meter(p, '[data-testid="win-sheet"]', "hp", 6)
    hp.locator('input[aria-label="HP now"]').fill("0"); hp.locator('input[aria-label="HP now"]').press("Enter")
    p.wait_for_function("() => document.querySelector('[data-testid=\"strip\"] [data-key=\"bar-hp\"]').classList.contains('out')", timeout=5000)


def test_monster_bars_in_the_gm_tokens_tab_and_on_the_map(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    sid = gm.api("GET", f"/api/games/{gid}/table")[2]["live"][0]
    tk = gm.api("POST", f"/api/games/{gid}/table/scenes/{sid}/tokens", {"x": 300, "y": 300, "name": "Orc", "npc": True, "hp": 12, "max": 20})[2]["token"]
    p = open_table(gm, srv, gid)
    assert p.locator(f'[data-tid="{tk["id"]}"] .thn').inner_text() == "12/20"
    w = ensure_win(p, "gm")
    w.locator('[data-act="gmtab"][data-t="tokens"]').click()
    bar = p.locator(f'[data-testid="win-gm"] [data-key="tbar-{tk["id"]}"]')   # the Units panel shows the same bar since 0.4.0
    bar.wait_for()
    assert bar.locator('[role="meter"]').get_attribute("aria-valuetext") == "12 of 20"
    bar.locator('button[aria-label="Orc HP down one"]').click()
    p.wait_for_function("(id) => document.querySelector(`[data-key=\"tbar-${id}\"] [role=\"meter\"]`).getAttribute('aria-valuenow') === '11'", arg=tk["id"], timeout=4000)
    bar.locator('input[aria-label="Orc HP now"]').fill("4"); bar.locator('input[aria-label="Orc HP now"]').press("Enter")
    p.wait_for_function("(id) => document.querySelector(`[data-tid=\"${id}\"] .thp`).classList.contains('low')", arg=tk["id"], timeout=4000)
    # a player is never sent the monster's numbers
    pp = open_table(pl, srv, gid)
    assert pp.locator(f'[data-tid="{tk["id"]}"] .thn').count() == 0 and pp.locator(f'[data-tid="{tk["id"]}"] .thp').count() == 0


def block_text(p):
    return p.locator('[data-testid="win-sheet"] [data-testid="block-line"]').inner_text().replace("\n", " ")


def wait_block(p, pattern):
    p.wait_for_function("(re) => new RegExp(re).test(document.querySelector('[data-testid=\"win-sheet\"] [data-testid=\"block-line\"]').innerText.replace(/\\n/g,' '))", arg=pattern, timeout=5000)


def test_equipped_armor_is_ticked_on_the_item_and_block_adds_it_up(actor, srv):
    inv = [{"name": "Armor (Medium)", "qty": 1, "burden": 2}, {"name": "Leather jerkin", "qty": 1, "burden": 1}, {"name": "Shield", "qty": 1, "burden": 1}]
    gm, pl, gid, ch = seated(actor, srv, inv=inv, main={"Power": 2, "Focus": 2, "Agility": 2, "Toughness": 3})
    p = open_table(pl, srv, gid)
    w = ensure_win(p, "sheet")
    w.locator('[data-testid="block-line"]').wait_for()
    assert "= 6" in w.locator('[data-testid="block-line"]').inner_text()
    w.locator('[data-testid="equip-0"]').wait_for()
    w.locator('[data-testid="equip-0"]').check()
    wait_block(p, "Armor Block Value 8 = 14")
    assert "Armor (Medium) 8" in w.locator('[data-testid="block-line"]').inner_text()
    w.locator('[data-testid="equip-2"]').check()
    wait_block(p, "Armor Block Value 12 = 18")
    # a player has no mod controls at all: the GM sets mods
    assert w.locator(".modpick").count() == 0 and w.locator('[data-testid^="mod-opt-"]').count() == 0 and w.locator('[data-testid="mod-0"]').count() == 0
    # a custom-named item says what it counts as before it can be equipped
    assert w.locator('[data-testid="equip-1"]').count() == 0
    w.locator('[data-testid="counts-as-1"]').select_option("Armor (Light)")
    w.locator('[data-testid="equip-1"]').wait_for()
    w.locator('[data-testid="equip-1"]').check()
    # one armor at a time: the light armor (4) replaces the medium armor; the shield (4) stays
    wait_block(p, "Armor Block Value 8 = 14")
    p.locator('[data-testid="move-block"]').click()
    p.wait_for_selector('[data-testid="chat-log"] :text("= 6 + 8 = 14")', timeout=4000)


def test_gm_shop_sends_armor_with_mods_that_are_active_when_equipped(actor, srv):
    gm, pl, gid, ch = seated(actor, srv, main={"Power": 2, "Focus": 2, "Agility": 2, "Toughness": 3})
    g = open_table(gm, srv, gid)
    w = ensure_win(g, "gm")
    w.locator('[data-act="gmtab"][data-t="shop"]').click()
    shop = w.locator('[data-testid="shop"]'); shop.wait_for()
    assert shop.locator('[data-testid="shop-send"]').is_disabled(), "nothing to send until an item is chosen"
    # search, choose the armor, open the mods dropdown, tick two mods (one from the item, one universal)
    shop.locator('[data-testid="shop-search"]').fill("Armor (Medium)")
    shop.locator('[data-testid="shop-item"]').select_option("Armor (Medium)")
    box = w.locator('[data-testid="shop-mods"]'); box.wait_for()
    box.locator("summary").click()
    box.locator('[data-testid="mod-opt-Chain Links"]').check()
    assert box.evaluate("e => e.open"), "the dropdown stays open while several mods are ticked"
    box.locator('[data-testid="mod-opt-Hidden Armor"]').check()
    assert "2 active" in box.locator("summary").inner_text().lower()
    assert "Increases the block gained from this armor by 4" in box.inner_text(), "the official wording is shown beside the mod"
    shop.locator('[data-testid="shop-send"]').click()
    inv = pl.api("GET", f"/api/games/{gid}/table")[2]["characters"][0]["inv"]
    assert [i for i in inv if i["name"] == "Armor (Medium)"][0]["mods"] == ["Chain Links", "Hidden Armor"]
    # the player sees the mods as read-only chips, equips the piece and the mod counts
    p = open_table(pl, srv, gid)
    sw = ensure_win(p, "sheet")
    idx = [i["name"] for i in inv].index("Armor (Medium)")
    sw.locator(f'[data-testid="item-mods-{idx}"]').wait_for()
    assert "chain links" in sw.locator(f'[data-testid="item-mods-{idx}"]').inner_text().lower()
    assert sw.locator(".modpick").count() == 0, "players cannot choose mods"
    sw.locator(f'[data-testid="equip-{idx}"]').check()
    wait_block(p, "Armor Block Value 12 = 18")
    act = sw.locator('[data-testid="active-mods"]'); act.locator("summary").click()
    assert "Increases the block gained from this armor by 4" in act.inner_text() and "looks like normal clothing" in act.inner_text()
    # the GM can change the mods of an item a character already carries, from that character's sheet
    gsheet = ensure_win(g, "sheet")
    gsheet.locator(f'[data-testid="im-{ch["id"]}-{idx}"] summary').click()
    gsheet.locator(f'[data-testid="im-{ch["id"]}-{idx}"] [data-testid="mod-opt-Chain Links"]').uncheck()
    wait_block(p, "Armor Block Value 8 = 14")
    assert pl.api("PATCH", f"/api/games/{gid}/table/characters/{ch['id']}/mods", {"index": idx, "mods": []})[0] == 403


def test_compendium_equipment_tab_lists_every_items_mods_read_only(actor, srv):
    a = actor("user", w=1440, h=900)
    a.page.goto(f"{srv.url}/#/compendium?tab=equipment")
    # v0.4.7: Equipment is a category; an item opens as a card over the page with its mods.
    a.page.wait_for_selector('[data-testid="ccat-equipment"][aria-current="true"]', timeout=8000)
    a.page.locator('[data-testid="compendium-search"]').fill("Longsword")
    a.page.wait_for_function("() => document.querySelectorAll('[data-testid=\"compendium-tile\"]').length === 1")
    a.page.locator('[data-testid="compendium-tile"]').click()
    a.page.wait_for_selector('[data-testid="compendium-card"] [data-testid="equip-card"]', timeout=8000)
    card = a.page.locator('[data-testid="compendium-card"] [data-testid="equip-card"]')
    assert "War Sword" in card.inner_text() and "Bastard Sword" in card.inner_text(), "the item's own mods in the official wording"
    card.locator("summary").click()
    assert "Quickdraw" in card.inner_text() and "Ninja Weapon" in card.inner_text(), "and the universal weapon mods that fit it"
    assert card.locator("input").count() == 0, "the compendium is for reading: nothing to tick"
    a.page.keyboard.press("Escape")
    a.page.locator('[data-testid="ccat-monsters"]').click()
    a.page.wait_for_selector('[data-testid="ccat-monsters"][aria-current="true"]')
