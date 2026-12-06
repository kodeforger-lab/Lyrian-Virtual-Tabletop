"""0.4.0 Open Map: the map fills the screen and everything else is a floating panel each person arranges (saved to their account);
the dice menu in Tools; Table settings (layout, look, accessibility, table rules); the GM's Units panel; the books at the table."""
import sys
sys.path.insert(0, "flows")
from test_v14_table_moves import seated, open_table  # noqa: E402


def shown(p, k):
    return p.locator(f'[data-testid="win-{k}"]').count() == 1


def test_each_role_starts_with_its_panels_over_a_full_map(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    p = open_table(pl, srv, gid)
    for k in ("tools", "order", "chat", "quick", "sheet", "zoom"):
        assert shown(p, k), k
    assert p.locator(".dock").count() == 0
    keys = p.locator('[data-testid="win-quick"] .rbar').evaluate_all("els => els.map(e => e.dataset.key)")
    assert keys[:4] == ["bar-hp", "bar-mana", "bar-rp", "bar-ap"], keys
    # the map sits under every panel, edge to edge under the header
    mw = p.locator("#mapwrap").bounding_box()
    assert mw["x"] == 0 and mw["width"] >= 1430
    g = open_table(gm, srv, gid)
    for k in ("tools", "order", "chat", "gm", "units", "party", "zoom"):
        assert shown(g, k), k
    assert not shown(g, "quick")
    for k in ("comp", "journal", "gmj", "rules"):
        assert g.locator(f'[data-testid="rail-{k}"]').count() == 1, k


def test_a_closed_panel_and_a_moved_one_come_back_the_same_after_reload(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    p = open_table(pl, srv, gid)
    p.locator('[data-testid="win-chat"] [data-act="wclose"]').click()
    h = p.locator('[data-testid="win-order"] .wh').bounding_box()
    p.mouse.move(h["x"] + 60, h["y"] + 15); p.mouse.down(); p.mouse.move(h["x"] + 260, h["y"] + 215, steps=8); p.mouse.up()
    before = p.locator('[data-testid="win-order"]').bounding_box()
    p.wait_for_timeout(1200)   # saves a moment after the last change
    lay = pl.api("GET", f"/api/games/{gid}/table/my-layout")[2]["layout"]
    assert lay["panels"]["chat"]["open"] is False
    p.reload(); p.wait_for_selector('[data-testid="win-tools"]')
    assert not shown(p, "chat")
    after = p.locator('[data-testid="win-order"]').bounding_box()
    assert abs(after["x"] - before["x"]) < 3 and abs(after["y"] - before["y"]) < 3


def test_pin_and_lock_all_stop_moving_and_resizing(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    p = open_table(pl, srv, gid)
    win = p.locator('[data-testid="win-order"]')
    win.locator('[data-act="wpin"]').click()
    assert win.locator(".rz").count() == 0 and "still" in win.get_attribute("class")
    win.locator('[data-act="wpin"]').click()
    assert win.locator(".rz").count() == 8
    p.locator('[data-testid="table-settings-btn"]').click()
    p.locator('[data-testid="lock-all"]').check()
    assert p.locator(".win .rz").count() == 0 and p.locator('[data-act="wpin"]').count() == 0
    p.locator('[data-testid="preset-combat"]').click()
    p.wait_for_timeout(1200)
    assert pl.api("GET", f"/api/games/{gid}/table/my-layout")[2]["layout"]["lock"] is True


def test_the_dice_menu_builds_one_roll_and_the_server_rolls_it(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    p = open_table(pl, srv, gid)
    p.locator('[data-testid="rail-dice"]').click()
    p.locator('[data-testid="dg-2d6"]').click()
    p.locator('[data-testid="dg-1d20"]').click()
    p.locator('[data-testid="dg-2d6"]').click()   # pressed again: taken out
    p.locator('[data-testid="dg-3d6"]').click()
    p.fill('[data-testid="dq-n1"]', "2"); p.dispatch_event('[data-testid="dq-n1"]', "change")
    p.select_option('[data-testid="dq-d1"]', "d4")
    p.locator('[data-testid="dq-add"]').click()
    assert p.input_value('[data-testid="dice-formula"]') == "3d6+1d20+2d4"
    p.locator('[data-testid="dice-roll"]').click()
    p.locator('[data-testid="chat-log"] .m.roll').filter(has_text="3d6+1d20+2d4").wait_for(timeout=4000)
    assert p.input_value('[data-testid="dice-formula"]') == ""
    assert p.locator('[data-testid="dice-hidden"]').count() == 0   # only the GM rolls hidden


def test_look_and_colour_blind_mode_follow_the_account(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    p = open_table(pl, srv, gid)
    p.locator('[data-testid="table-settings-btn"]').click()
    p.locator('[data-testid="settab-look"]').click()
    p.locator('[data-testid="frame-D"]').click()
    p.locator('[data-testid="panel-own"]').evaluate("e => { e.value = '#f0f0f0'; e.dispatchEvent(new Event('change', {bubbles: true})); }")
    p.get_by_text("darkened so panel text stays readable").wait_for()
    p.locator('[data-testid="settab-access"]').click()
    p.locator('[data-testid="cb-by"]').check()
    p.wait_for_timeout(900)
    t = pl.api("GET", "/api/me")[2]["user"]["prefs"]["table"]
    assert t["frame"] == "D" and t["cb"] == "by" and t["panel"] != "#f0f0f0"
    p.reload(); p.wait_for_selector('[data-testid="win-tools"]')
    cls = p.locator(".tapp").get_attribute("class")
    assert "frame-D" in cls and "cb-by" in cls
    ring = p.locator(".tapp").evaluate("e => getComputedStyle(e).getPropertyValue('--ring-npc').trim()")
    assert ring == "#e8384f"


def test_table_rules_are_gm_only_and_change_what_players_may_do(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    p = open_table(pl, srv, gid)
    p.locator('[data-testid="table-settings-btn"]').click()
    assert p.locator('[data-testid="settab-rules"]').count() == 0
    g = open_table(gm, srv, gid)
    g.locator('[data-testid="table-settings-btn"]').click()
    g.locator('[data-testid="settab-rules"]').click()
    g.locator('[data-testid="rule-trade"]').uncheck()
    g.select_option('[data-testid="rule-monsterHp"]', "bar")
    g.wait_for_timeout(700)
    s = gm.api("GET", f"/api/games/{gid}")[2]["game"]["settings"]
    assert s["trade"] is False and s["monsterHp"] == "bar"


def test_the_gm_runs_a_monster_from_the_units_panel_with_hidden_rolls(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    sid = gm.api("GET", f"/api/games/{gid}/table")[2]["scenes"][0]["id"]
    tok = gm.api("POST", f"/api/games/{gid}/table/scenes/{sid}/tokens", {"name": "Goblin", "x": 300, "y": 300, "npc": True, "hp": 7, "max": 9})[2]["token"]
    g = open_table(gm, srv, gid)
    u = g.locator(f'[data-testid="unit-{tok["id"]}"]')
    u.wait_for()
    g.fill(f'[data-testid="unit-atk-{tok["id"]}"]', "1d20+4"); g.dispatch_event(f'[data-testid="unit-atk-{tok["id"]}"]', "change")
    g.locator(f'[data-testid="unit-rollatk-{tok["id"]}"]').click()
    g.locator('[data-testid="chat-log"] .m.roll').filter(has_text="Goblin attacks").wait_for(timeout=4000)
    chat = pl.api("GET", f"/api/games/{gid}/table/chat")[2]
    msgs = chat.get("messages", chat if isinstance(chat, list) else [])
    assert not any("Goblin attacks" in str(m) for m in msgs), "a hidden roll reached a player"
    u.locator('[data-act="unithide"]').click()
    g.wait_for_timeout(600)
    toks = gm.api("GET", f"/api/games/{gid}/table")[2]["scenes"][0]["tokens"]
    assert next(t for t in toks if t["id"] == tok["id"])["hidden"] is True


def test_books_at_the_table(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    p = open_table(pl, srv, gid)
    p.locator('[data-testid="rail-rules"]').click()
    p.locator('[data-testid="rules"] .blist li a').first.wait_for(timeout=5000)
    href = p.locator('[data-testid="rules"] .blist li a').first.get_attribute("href")
    assert "#" in href   # links to the official rulebook; the rules are never retold here
    p.locator('[data-testid="rail-comp"]').click()
    p.locator('[data-testid="comptab-hb"]').click()
    p.locator('[data-testid="comp"]').wait_for()
    p.locator('[data-testid="rail-journal"]').click()
    p.locator('[data-testid="journal-me"]').fill("Met a goblin.")
    p.locator('[data-testid="journal-me"]').press("Tab")
    p.locator('[data-testid="win-journal"] [data-form="jsave"] button[type="submit"]').click()
    p.wait_for_timeout(600)
    assert pl.api("GET", f"/api/games/{gid}/journal/me")[2]["text"] == "Met a goblin."
    g = open_table(gm, srv, gid)
    g.locator('[data-testid="rail-gmj"]').click()
    g.locator('[data-testid="journal-gm"]').wait_for()
