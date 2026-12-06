"""Presence (v0.3.4) in a real browser: a friend with the site open reads as Online on the Friends page and in the game room,
and turning activity off on the Account page hides it and says so in the preview."""
from test_v14_table_moves import seated


def befriend(a, b):
    rid = a.api("POST", "/api/friends/requests", {"userId": b.me["id"]})[2]["request"]["id"]
    assert b.api("POST", f"/api/friends/requests/{rid}/accept")[0] == 200


def test_friend_reads_online_and_can_hide_it(actor):
    a = actor("user"); b = actor("user")
    befriend(a, b)
    b.goto("home")                                   # b's open tab checks in by itself
    b.page.wait_for_timeout(500)
    a.goto("friends"); p = a.page
    row = p.locator('[data-testid="friends-row"]')
    assert row.locator('[data-testid="presence"]').inner_text() == "Online"
    # b turns activity off: the preview says so, and a no longer sees any status for b.
    b.goto("account"); q = b.page
    assert "Online" in q.locator('[data-testid="social-preview"]').inner_text()
    q.locator('[data-testid="social-online"]').uncheck()
    q.wait_for_function("() => document.querySelector('[data-testid=\"social-preview\"]').textContent.includes('hidden')")
    p.reload(); p.wait_for_selector('[data-testid="friends-row"]')
    assert p.locator('[data-testid="friends-row"] [data-testid="presence"]').count() == 0


def test_game_room_roster_shows_who_is_here(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    pl.goto(f"room/{gid}"); pl.page.wait_for_selector('[data-testid="roster"]')
    gm.goto(f"room/{gid}"); g = gm.page
    g.wait_for_selector('[data-testid="roster"]')
    tags = g.locator('[data-testid="roster"] [data-testid="presence"]').all_inner_texts()
    assert len(tags) >= 2 and all(t.startswith("Online") for t in tags), tags
