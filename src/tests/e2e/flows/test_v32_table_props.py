"""v0.5.0 (homebrew package HB-16): props at the table, in three browsers. The GM places a crate from the compendium panel and edits that
copy; a player opens it, takes one item and shows one; the other player saw nothing before it was shown, and claims it from chat."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from test_v14_table_moves import seated, open_table  # noqa: E402


def test_crate_from_placement_to_claim(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    gm.api("PATCH", f"/api/games/{gid}", {"settings": {"homebrew": True}})
    gm.api("POST", "/api/homebrew", {"kind": "Prop", "name": "Old Crate", "vis": "private", "propKind": "container", "playerText": "Nailed shut, badly.", "gmNote": "Bait.",
                                     "contents": [{"source": "compendium", "name": "Healing Potion", "qty": 1}, {"source": "homebrew", "name": "Ink Vial", "qty": 1}]})
    sid = gm.api("GET", f"/api/games/{gid}/table")[2]["live"][0]
    props = lambda who: who.api("GET", f"/api/games/{gid}/table/scenes/{sid}/props")[2]["props"]

    g = open_table(gm, srv, gid)
    g.locator('[data-testid="rail-comp"]').click(); g.locator('[data-testid="comptab-hb"]').click()
    g.locator('[data-testid="comp-hb-entry"]', has_text="Old Crate").click()
    g.locator('[data-testid="comp-place-prop"]').click()
    g.wait_for_function("() => !document.querySelector('[data-testid=\"comp-card\"]')")
    crate = g.locator('[data-testid="map-prop"]'); crate.wait_for()
    assert not any(t["name"] == "Old Crate" for sc in gm.api("GET", f"/api/games/{gid}/table")[2]["scenes"] for t in sc["tokens"]), "a prop is never a token"
    pid = props(gm)[0]["id"]

    # the GM edit card: this copy only
    crate.focus(); g.keyboard.press("Enter")
    card = g.locator('[data-testid="prop-card"]'); card.wait_for()
    assert "Bait." in card.locator("#pp-note").input_value()
    card.locator('[data-testid="prop-item-add"]').click()
    card.locator('[data-col="name"]').last.fill("Rope")
    card.locator('[data-testid="prop-rot"]').fill("45")
    card.locator('[data-testid="prop-save"]').click()
    card.locator('[data-testid="prop-edited"]').wait_for()
    after = props(gm)[0]; assert [i["name"] for i in after["contents"]] == ["Healing Potion", "Ink Vial", "Rope"] and after["rot"] == 45
    g.wait_for_function("() => document.querySelector('[data-testid=\"map-prop\"]').classList.contains('edited')")
    card.locator('[data-testid="prop-reset"]').click()
    g.wait_for_function("() => !document.querySelector('[data-testid=\"prop-edited\"]')")
    g.keyboard.press("Escape")

    # put the player's token beside it, and a second player a little further along
    p0 = props(gm)[0]; cid = ch["id"]
    assert pl.api("POST", f"/api/games/{gid}/table/scenes/{sid}/tokens", {"name": "Hero", "x": p0["x"] + 40, "y": p0["y"], "characterId": cid})[0] == 200

    p = open_table(pl, srv, gid)
    seen = props(pl)[0]; assert "contents" not in seen and "gmNote" not in seen and seen["loot"] == []
    p.locator('[data-testid="map-prop"]').wait_for()
    p.locator('[data-testid="map-prop"]').focus(); p.keyboard.press("Enter")
    pc = p.locator('[data-testid="prop-card"]'); pc.wait_for()
    assert "Nailed shut, badly." in pc.inner_text() and "Bait." not in pc.inner_text()
    assert pc.locator('[data-testid="prop-take"]').count() == 2
    pc.locator('[data-testid="prop-take"]').first.click()
    p.wait_for_function("() => document.querySelectorAll('[data-testid=\"prop-take\"]').length === 1")
    pc.locator('[data-testid="prop-show"]').click()
    pc.locator('[data-testid="prop-claim"]').wait_for()
    loot = props(gm)[0]["loot"]; assert sorted(l["status"] for l in loot) == ["shown", "taken"]
    inv = pl.api("GET", f"/api/characters/{cid}")[2]["character"]["inv"]; assert any(i["name"] == "Healing Potion" for i in inv)
    # the chat line carries a claim control for players
    p.keyboard.press("Escape")
    p.wait_for_function("() => !document.querySelector('[data-testid=\"prop-card\"]')")
    p.locator('[data-testid="chat-claim"]').first.click()
    p.wait_for_function("async () => (await (await fetch(location.origin + '/api/games/' + new URLSearchParams(location.search).get('game') + '/table')).json()).scenes.every((s) => (s.props || []).every((x) => x.loot.every((l) => l.status === 'taken')))")
    assert all(l["status"] == "taken" for l in props(gm)[0]["loot"])
    assert pl.api("POST", f"/api/games/{gid}/table/props/{pid}/use")[2].get("empty") is True
