"""Dev Tools test mode (build brief, ticket 14): Kode signs in normally, activates test mode, and opens the GM and a player
at the test table in separate tabs at the same time without signing out. Every seat is marked on screen."""
import pytest


def test_kode_activates_and_opens_two_seats_side_by_side(actor, srv):
    kode = actor("user", name="Kode")
    p = kode.page
    p.goto(f"{srv.url}/devtools.html")
    p.wait_for_selector('[data-testid="tm-activate"], [data-testid="tm-exit"]', timeout=8000)
    if p.locator('[data-testid="tm-exit"]').count():          # left on by an earlier run in this session: start clean
        p.locator('[data-testid="tm-exit"]').click(); p.wait_for_selector('[data-testid="tm-activate"]', timeout=20000)
    p.locator('[data-testid="tm-activate"]').click()
    p.wait_for_selector('[data-testid="seat-gm-table"]', timeout=30000)
    assert p.locator(".seatrow").count() == 5
    tabs = {}
    for seat in ("gm", "a"):
        with p.context.expect_page() as opened:
            p.locator(f'[data-testid="seat-{seat}-table"]').click()
        t = opened.value; t.wait_for_selector(".rail", timeout=10000); t.wait_for_selector('[data-testid="testseat-banner"]', timeout=5000)
        tabs[seat] = t
    assert "Test seat: GM" in tabs["gm"].locator('[data-testid="testseat-banner"]').inner_text()
    assert "Test seat: Player A" in tabs["a"].locator('[data-testid="testseat-banner"]').inner_text()
    who = lambda page: page.evaluate("async () => (await (await fetch('/api/me', {headers: {'X-Test-Seat': JSON.parse(sessionStorage.getItem('lvtt.testseat')||'{}').token || ''}})).json()).user.displayName")
    assert who(tabs["gm"]) == "Test GM" and who(tabs["a"]) == "Test Player A"
    # The seat survives a reload of its own tab, the other tab keeps its own seat, and the real sign-in is still Kode.
    tabs["a"].reload(); tabs["a"].wait_for_selector('[data-testid="testseat-banner"]', timeout=8000)
    assert who(tabs["a"]) == "Test Player A" and who(tabs["gm"]) == "Test GM"
    assert p.evaluate("async () => (await (await fetch('/api/me')).json()).user.displayName") == "Kode"
    # The GM tab can see the hidden creature; the player tab is never sent it.
    gid = tabs["gm"].url.split("game=")[1].split("#")[0]
    snap = lambda page: page.evaluate("async (g) => { const t = JSON.parse(sessionStorage.getItem('lvtt.testseat')).token; return await (await fetch('/api/games/' + g + '/table', {headers: {'X-Test-Seat': t}})).text(); }", gid)
    assert "Hidden ambusher" in snap(tabs["gm"]) and "Hidden ambusher" not in snap(tabs["a"])
    for t in tabs.values(): t.close()
    p.locator('[data-testid="tm-exit"]').click(); p.wait_for_selector('[data-testid="tm-activate"]', timeout=20000)


@pytest.mark.allow_errors   # the server answers 404 on purpose, so nobody else can tell Dev Tools exists
def test_another_account_does_not_get_dev_tools(actor, srv):
    other = actor("user")
    other.page.goto(f"{srv.url}/devtools.html")
    other.page.wait_for_selector("text=Dev Tools is not available", timeout=8000)
    assert other.page.locator('[data-testid="tm-activate"]').count() == 0
