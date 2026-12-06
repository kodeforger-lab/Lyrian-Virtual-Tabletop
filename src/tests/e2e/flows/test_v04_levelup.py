"""v0.4 level-up builder in the game lobby: a player spends only the EXP and IP the GM granted, the what-if preview can never be saved,
a GM chooses free leveling or approval, and a sheet that runs ahead of its grants shows up in the GM's lobby controls.
The console gate in conftest fails any flow that logs an error or makes a failing or off-origin request."""
import re
from lib.waits import advance
import pytest

MAIN = {"Power": 5, "Focus": 4, "Agility": 4, "Toughness": 3}
SUB = {"Fitness": 5, "Cunning": 4, "Reason": 3, "Awareness": 2, "Presence": 1}


def slug(n):
    return n.lower().replace(" ", "-")


def table(actor, approve=False, grant=None, size=(1440, 900)):
    """A GM with a public lobby, a player seated with a builder-made character (a Tier 1 class at Lv 2). Returns a dict of handles."""
    gm, pl = actor("user"), actor("user", w=size[0], h=size[1])
    st, _, ref = gm.api("GET", "/api/reference/builder")
    assert st == 200
    cls = next(c["name"] for c in ref["data"]["classes"] if c["tier"] == 1 and not c.get("req"))
    st, _, g = gm.api("POST", "/api/games", {"name": "Lobby " + gm.me["displayName"][-6:]})
    assert st < 300, g
    gid = g["game"]["id"]
    assert gm.api("PATCH", f"/api/games/{gid}", {"vis": "public", "open": True, "settings": {"approve": approve}})[0] == 200
    assert pl.api("POST", f"/api/games/{gid}/join", {})[0] < 300
    build = {"v": 1, "game": "lyrian", "race": "Human", "ancestry": "", "house2": "", "hybrid": "", "base": "", "hb": {"main": "Toughness", "sub": "Fitness"},
             "main": MAIN, "sub": SUB, "bt": [], "btPicks": {}, "classes": [{"name": cls, "level": 2, "picks": [], "soul": "", "picksDone": True}],
             "interlude": {"job": 0, "train": 0, "other": 0}, "skills": {}, "xp": {}, "eq": [], "name": "Test Hero", "gender": "", "override": False}
    st, _, made = pl.api("POST", "/api/characters/build", {"build": build})
    assert st == 200, made
    cid = made["character"]["id"]
    assert pl.api("PUT", f"/api/games/{gid}/me/character", {"characterId": cid, "saveMode": "new"})[0] == 200
    if grant:
        assert gm.api("POST", f"/api/games/{gid}/awards", {"characterId": cid, **grant, "note": "e2e"})[0] == 200
    sheet = lambda: pl.api("GET", f"/api/characters/{cid}")[2]["character"]
    return dict(gm=gm, pl=pl, gid=gid, cid=cid, cls=cls, sheet=sheet)


def next_(p):
    advance(p)


def level_class(p, cls):
    p.locator(f'[data-testid="cls-{slug(cls)}"]').click()
    p.locator('[data-testid="cls-level"]').click()
    p.locator('[data-testid="class-dialog"] [data-act="close"]').first.click()


def confirm_if_asked(p):
    try:
        p.locator('[data-testid="confirm-yes"]').click(timeout=800)
    except Exception:
        pass


def test_player_levels_freely_with_granted_exp_from_the_lobby(actor):
    T = table(actor, approve=False, grant={"exp": 400})
    p = T["pl"].page
    T["pl"].goto(f"room/{T['gid']}")
    assert p.locator('[data-testid="lobby-levelup"]').is_visible()
    assert p.locator('[data-testid="lv-exp"]').inner_text().startswith("500"), "100 carried from creation plus the 400 grant"
    p.locator('[data-testid="open-levelup"]').click()
    p.wait_for_selector('[data-testid="levelup"]')
    assert p.locator('[data-testid="levelup"]').get_attribute("data-step") == "classes"
    # the four saved steps are locked and cannot be edited
    for k in ("race", "stats", "bt", "equip"):
        assert "locked" in p.locator(f'[data-testid="pip-{k}"]').get_attribute("class")
    p.locator('[data-testid="pip-stats"]').click()
    assert p.locator('[data-testid="locked-note"]').is_visible()
    p.locator('[data-testid="pip-classes"]').click()
    # one level costs 100 EXP; there is no way to go below the saved level
    level_class(p, T["cls"])
    assert p.locator('[data-testid="lv-cost"]').inner_text().startswith("100")
    assert p.locator('[data-testid="lv-total"]').inner_text().startswith("3 / 20")
    next_(p); confirm_if_asked(p)
    assert p.locator('[data-testid="levelup"]').get_attribute("data-step") == "skills"
    next_(p); confirm_if_asked(p)
    assert p.locator('[data-testid="levelup"]').get_attribute("data-step") == "review"
    assert p.locator('[data-testid="exp-after"]').inner_text() == "400"
    assert p.locator('[data-testid="lv-submit"]').is_enabled()
    p.locator('[data-testid="lv-submit"]').click()
    p.locator('[data-testid="confirm-yes"]').click()
    p.wait_for_selector('[data-testid="lobby-levelup"]')
    s = T["sheet"]()
    assert s["classes"][0][1] == 3 and s["exp"] == 400


def test_what_if_preview_never_saves(actor):
    T = table(actor, approve=False)           # only the 100 EXP carried from creation: one level
    p = T["pl"].page
    T["pl"].goto(f"levelup/{T['gid']}")
    p.wait_for_selector('[data-testid="levelup"]')
    # without the preview a second level is refused
    p.locator(f'[data-testid="cls-{slug(T["cls"])}"]').click()
    p.locator('[data-testid="cls-level"]').click()
    assert p.locator('[data-testid="cls-level"]').is_disabled(), "only one level is paid for"
    p.locator('[data-testid="class-dialog"] [data-act="close"]').first.click()
    p.locator('[data-testid="whatif"]').click()
    assert p.locator('[data-testid="whatif-banner"]').is_visible()
    level_class(p, T["cls"])                   # now a second level can be previewed
    next_(p); confirm_if_asked(p); next_(p); confirm_if_asked(p)
    assert p.locator('[data-testid="levelup"]').get_attribute("data-step") == "review"
    assert p.locator('[data-testid="whatif-banner"]').is_visible()
    assert "100 EXP past" in p.locator('[data-testid="whatif-short"]').inner_text()
    assert p.locator('[data-testid="lv-submit"]').is_disabled(), "a what-if is never saved"
    assert T["sheet"]()["classes"][0][1] == 2, "the preview changed nothing on the character"
    # the server agrees even if the page were bypassed
    st, _, ctx = T["pl"].api("GET", f"/api/games/{T['gid']}/me/level-up")
    b = ctx["base"]; b["override"] = True; b["classes"][0]["level"] += 1
    assert T["pl"].api("POST", f"/api/games/{T['gid']}/me/level-up", {"build": b})[0] == 400


def test_gm_approves_and_sees_players_who_run_ahead(actor):
    T = table(actor, approve=True, grant={"exp": 300})
    pp, gp = T["pl"].page, T["gm"].page
    T["pl"].goto(f"levelup/{T['gid']}")
    pp.wait_for_selector('[data-testid="levelup"]')
    level_class(pp, T["cls"])
    next_(pp); confirm_if_asked(pp); next_(pp); confirm_if_asked(pp)
    assert "approval" in pp.locator('[data-testid="lv-submit"]').get_attribute("aria-label").lower()
    pp.locator('[data-testid="lv-submit"]').click()
    pp.wait_for_selector('[data-testid="lobby-pending"]')
    assert T["sheet"]()["classes"][0][1] == 2, "nothing is spent until the GM says yes"
    # the GM sees the request in the lobby and approves it
    T["gm"].goto(f"room/{T['gid']}")
    gp.wait_for_selector('[data-testid="gm-leveling"]')
    assert gp.locator('[data-testid="lv-pending"]').is_visible()
    gp.locator('[data-testid="lv-approve"]').click()
    gp.wait_for_selector('[data-testid="lv-pending"]', state="detached")
    assert T["sheet"]()["classes"][0][1] == 3
    # the player edits the sheet past what was granted: the GM is told and can accept it
    assert T["pl"].api("PATCH", f"/api/characters/{T['cid']}", {"classes": [[T["cls"], 6]]})[0] == 200
    gp.reload(); gp.wait_for_selector('[data-testid="gm-leveling"]')
    gp.wait_for_selector('[data-testid="gm-ahead-note"]')
    assert gp.locator('[data-testid="lv-ahead"]').is_visible()
    gp.locator('[data-testid="lv-accept"]').click()
    gp.locator('[data-testid="confirm-yes"]').click()
    gp.wait_for_selector('[data-testid="gm-ahead-note"]', state="detached")


def test_gm_can_switch_between_free_leveling_and_approval(actor):
    T = table(actor, approve=True)
    p = T["gm"].page
    T["gm"].goto(f"room/{T['gid']}")
    p.wait_for_selector('[data-testid="gm-leveling"]')
    assert "approval" in p.locator('[data-testid="lv-mode"]').inner_text().lower()
    p.locator('[data-testid="lv-mode-toggle"]').click()
    p.locator('[data-testid="lv-mode"]').filter(has_text=re.compile("free", re.I)).wait_for()
    assert T["gm"].api("GET", f"/api/games/{T['gid']}/leveling")[2]["approve"] is False


@pytest.mark.parametrize("w,h", [(390, 844), (768, 1024)])
def test_level_up_has_no_sideways_scroll_on_small_screens(actor, w, h):
    T = table(actor, approve=False, grant={"exp": 400}, size=(w, h))
    T["pl"].goto(f"levelup/{T['gid']}")
    p = T["pl"].page
    p.wait_for_selector('[data-testid="levelup"]')
    for step in ("classes", "skills", "review"):
        over = p.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        assert over <= 1, f"{step} overflows by {over}px at {w}px"
        if step != "review":
            if step == "classes":
                level_class(p, T["cls"])
            next_(p); confirm_if_asked(p)


def imported_table(actor):
    """A player whose character was imported from a file: no saved build, so the level-up works from the sheet."""
    gm, pl = actor("user"), actor("user")
    gid = gm.api("POST", "/api/games", {"name": "Sheet " + gm.me["displayName"][-6:]})[2]["game"]["id"]
    assert gm.api("PATCH", f"/api/games/{gid}", {"vis": "public", "open": True, "settings": {"approve": False}})[0] == 200
    assert pl.api("POST", f"/api/games/{gid}/join", {})[0] < 300
    f = {"format": "angelssword-character", "version": 1, "character": {
        "name": "Imported", "vaultId": "v-" + pl.me["id"][-6:], "race": {"primaryRaceName": "Human", "ancestryName": "Elaran"},
        "effectiveMainStats": {"power": 4, "focus": 3, "agility": 2, "toughness": 5}, "effectiveSubStats": {"fitness": 3, "cunning": 2, "reason": 2, "awareness": 2, "presence": 1},
        "derivedStats": {"hp": 70, "mana": 10, "rp": 4, "ap": 4, "evasion": 9, "guard": 5, "savebonus": 5, "initiative": 2, "potency": 14, "speed": 20},
        "classes": [{"name": "Fighter", "levels": 5}, {"name": "Medic", "levels": 2}], "skills": {"Athletics": {"points": 4}}, "resources": {"classExp": 700}}}
    st, _, made = pl.api("POST", "/api/characters/import", {"file": f})
    assert st == 200, made
    cid = made["character"]["id"]
    assert pl.api("PUT", f"/api/games/{gid}/me/character", {"characterId": cid, "saveMode": "new"})[0] == 200
    return dict(gm=gm, pl=pl, gid=gid, cid=cid, sheet=lambda: pl.api("GET", f"/api/characters/{cid}")[2]["character"])


def test_imported_sheet_levels_existing_classes_and_asks_for_the_soul_stat(actor):
    T = imported_table(actor)
    p = T["pl"].page
    T["pl"].goto(f"levelup/{T['gid']}")
    p.wait_for_selector('[data-testid="levelup"][data-mode="sheet"]')
    assert p.locator('[data-testid="sheet-mode-note"]').is_visible()
    submit = p.locator('[data-testid="lv-submit"]')
    assert submit.is_disabled(), "nothing chosen yet"
    p.locator('[data-act="smup"][data-n="Fighter"]').click()
    assert p.locator('[data-testid="sm-to-fighter"]').inner_text().startswith("Lv. 6")
    assert p.locator('[data-testid="lv-cost"]').inner_text().startswith("100")
    p.locator('[data-act="smup"][data-n="Fighter"]').click()      # Lv 7 is a Soul level: the +1 main stat must be chosen
    assert p.locator('[data-testid="lv-cost"]').inner_text().startswith("200")
    assert submit.is_disabled(), "the Soul stat is still to be chosen"
    p.locator('[data-testid="sm-soul-fighter"]').select_option("Power")
    assert submit.is_enabled()
    before = T["sheet"]()
    submit.click()
    p.locator('[data-testid="confirm-yes"]').click()
    p.wait_for_selector('[data-testid="lobby-levelup"]')
    after = T["sheet"]()
    fighter = next(c for c in after["classes"] if c[0] == "Fighter")
    assert fighter[1] == 7 and after["exp"] == before["exp"] - 200
    # the cap is 8 per class: one more level is the last
    T["pl"].goto(f"levelup/{T['gid']}")
    p.wait_for_selector('[data-testid="levelup"][data-mode="sheet"]')
    p.locator('[data-act="smup"][data-n="Fighter"]').click()
    assert p.locator('[data-act="smup"][data-n="Fighter"]').is_disabled(), "Lv 8 is the top of a class"


def test_sheet_links_to_the_level_up_at_its_table(actor):
    T = table(actor, approve=False, grant={"exp": 100})
    p = T["pl"].page
    T["pl"].goto(f"sheet/{T['cid']}")
    link = p.locator('[data-testid="levelup-link"] a')
    assert link.is_visible() and "Level up at" in link.get_attribute("aria-label")
    assert p.locator('[data-act="lvl"]').count() == 0, "the old per-class 'Spend 100 EXP' button is gone"
    link.click()
    p.wait_for_selector('[data-testid="levelup"]')
