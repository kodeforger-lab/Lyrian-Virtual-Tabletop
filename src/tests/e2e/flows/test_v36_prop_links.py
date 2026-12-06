"""v0.5.4 prop linking: a prop acts on another prop, leads to another scene, is found by a search and opened by a check."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from test_v14_table_moves import seated, open_table


def _setup(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    base = f"/api/games/{gid}/table"; sid = gm.api("GET", base)[2]["live"][0]
    tok = pl.api("POST", f"{base}/scenes/{sid}/tokens", {"name": "Hero", "x": 200, "y": 200, "characterId": ch["id"]})[2]["token"]
    place = lambda **o: gm.api("POST", f"{base}/scenes/{sid}/props", {"x": 220, "y": 200, "kind": "scenery", **o})[2]["prop"]
    return gm, pl, gid, ch, base, sid, tok, place


def _open(page, pid):
    page.locator(f'[data-pid="{pid}"]').focus(); page.keyboard.press("Enter")


def test_gm_links_a_lever_to_a_hidden_door_and_a_player_pulls_it(actor, srv):
    gm, pl, gid, ch, base, sid, tok, place = _setup(actor, srv)
    lever = place(name="Lever"); door = place(name="Secret door", x=320, hidden=True)
    g = open_table(gm, srv, gid); p = open_table(pl, srv, gid)
    p.wait_for_selector(f'[data-pid="{lever["id"]}"]'); assert p.locator(f'[data-pid="{door["id"]}"]').count() == 0
    _open(g, lever["id"])
    g.locator('[data-testid="prop-link-add"]').click()
    row = g.locator('[data-link="0"]'); row.wait_for()
    assert "Secret door (hidden)" in row.locator('[data-lc="to"]').inner_text()
    assert [o.inner_text() for o in row.locator('[data-lc="do"] option').all()] == ["Show it", "Hide it", "Unlock it", "Lock it", "Set it off"]
    g.locator('[data-testid="prop-group"]').fill("door set")
    g.locator('[data-testid="prop-save"]').click()
    g.wait_for_function("(b) => fetch(b).then(r => r.json()).then(j => j.props.some(x => x.links && x.links.length === 1 && x.group === 'door set'))", arg=f"{base}/scenes/{sid}/props")
    _open(p, lever["id"])
    p.locator('[data-testid="prop-note"]').wait_for(); assert p.locator('[data-testid="prop-note"]').inner_text() == "Something happens."
    p.wait_for_selector(f'[data-pid="{door["id"]}"]')


def test_a_player_searches_finds_a_hidden_prop_and_tries_a_lock(actor, srv):
    gm, pl, gid, ch, base, sid, tok, place = _setup(actor, srv)
    cache = place(name="Loose stone", hidden=True); box = place(name="Strongbox", kind="container", y=220)
    assert gm.api("PATCH", f"{base}/props/{cache['id']}", {"find": {"skill": "Perception", "dc": 1, "within": 10}})[0] == 200
    assert gm.api("PATCH", f"{base}/props/{box['id']}", {"locked": True, "lock": {"skill": "Roguecraft", "dc": 1}})[0] == 200
    g = open_table(gm, srv, gid); p = open_table(pl, srv, gid)
    # the GM's card shows the checks; the search bar is the player's only
    assert g.locator('[data-testid="search-bar"]').count() == 0
    _open(g, cache["id"]); assert g.locator('[data-testid="prop-find-skill"]').input_value() == "Perception"; g.keyboard.press("Escape")
    bar = p.locator('[data-testid="search-bar"]'); bar.wait_for()
    assert p.locator('[data-testid="search-skill"]').input_value() == "Perception" and p.locator('[data-testid="search-skill"] option').count() == 21
    p.locator('[data-testid="search-skill"]').select_option("Magic"); p.locator('[data-testid="search-go"]').click()
    p.wait_for_function("() => [...document.querySelectorAll('.toast, [role=status]')].some(e => /You find nothing/.test(e.textContent))")
    assert p.locator(f'[data-pid="{cache["id"]}"]').count() == 0
    p.locator('[data-testid="search-skill"]').select_option("Perception"); p.locator('[data-testid="search-go"]').click()
    p.wait_for_selector(f'[data-pid="{cache["id"]}"].found')
    # the lock
    _open(p, box["id"]); note = p.locator('[data-testid="prop-note"]'); note.wait_for(); assert "You can try Roguecraft" in note.inner_text()
    p.locator('[data-testid="prop-try"]').click()
    p.wait_for_function("(b) => fetch(b).then(r => r.json()).then(j => !j.props.find(x => x.name === 'Strongbox').lockSkill)", arg=f"{base}/scenes/{sid}/props")
    # the GM sees who found the stone
    _open(g, cache["id"]); assert "Found by" in g.locator('[data-testid="prop-foundby"]').inner_text()


def test_a_door_to_another_scene_asks_the_gm_and_the_master_scene_shows_when_split(actor, srv):
    gm, pl, gid, ch, base, sid, tok, place = _setup(actor, srv)
    s2 = gm.api("POST", f"{base}/scenes", {"name": "Cellar"})[2]["scene"]; s3 = gm.api("POST", f"{base}/scenes", {"name": "Vault"})[2]["scene"]
    door = place(name="Trapdoor")
    g = open_table(gm, srv, gid); p = open_table(pl, srv, gid)
    _open(g, door["id"]); g.locator('[data-testid="prop-toscene"]').select_option(s2["id"]); g.locator('[data-testid="prop-save"]').click()
    g.wait_for_function("(b) => fetch(b).then(r => r.json()).then(j => j.props.some(x => x.toScene))", arg=f"{base}/scenes/{sid}/props"); g.keyboard.press("Escape")
    p.wait_for_selector(f'[data-pid="{door["id"]}"]'); _open(p, door["id"])
    p.locator('[data-testid="prop-note"]').wait_for(); assert "GM has been asked" in p.locator('[data-testid="prop-note"]').inner_text()
    dlg = g.locator('[data-testid="link-prompt"]'); dlg.wait_for(); assert "leads to Cellar" in dlg.inner_text() and dlg.locator('input[name="tok"]').is_checked()
    g.locator('[data-testid="link-go"]').click()
    p.wait_for_function("(a) => fetch(a.b).then(r => r.json()).then(j => j.live.length === 1 && j.live[0] === a.s && j.scenes.find(x => x.id === a.s).tokens.length === 1)", arg={"b": base, "s": s2["id"]})
    # split: the master is marked, and the GM can name the other one
    assert gm.api("POST", f"{base}/live", {"action": "split", "sceneId": s3["id"]})[0] == 200
    if not g.locator('[data-testid="scene-rename"]').count(): g.locator('[data-testid="rail-gm"]').click()
    g.locator('[data-testid="master-chip"]').wait_for(); assert g.locator('[data-testid="make-master"]').count() == 1
    g.locator('[data-testid="make-master"]').click()
    g.wait_for_function("(a) => fetch(a.b).then(r => r.json()).then(j => j.master === a.s)", arg={"b": base, "s": s3["id"]})
