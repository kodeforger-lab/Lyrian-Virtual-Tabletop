"""v0.2 regression guards for bugs filed against the v0.1/v0.2 front end. Table UI and the staff editor are deliberately not covered here.
Each test names its BUG id; a failing test means the bug is still open (or has come back)."""
import re
from lib.waits import settled, try_until
import pytest


def _covered_focus(page, steps=40):
    """Tab through the page; return the first focused control whose centre is painted over by something that is not part of it."""
    for i in range(steps):
        page.keyboard.press("Tab")
        settled(page)   # focus can start a smooth scroll; measure where the page ends up, not mid-way
        r = page.evaluate("""() => {
          const e = document.activeElement; if (!e || e === document.body) return null;
          const b = e.getBoundingClientRect(); if (b.width < 2 || b.height < 2) return null;
          const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
          if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) return {off: true};
          const top = document.elementFromPoint(cx, cy);
          if (!top || top === e || e.contains(top) || top.contains(e)) return null;
          return {el: (e.tagName + '.' + (e.className || '') + ' ' + (e.textContent || '').trim().slice(0, 24)), by: top.tagName + '.' + (top.className || '') + ' ' + (top.getAttribute('data-testid') || '')};
        }""")
        if r and r.get("el"):
            return i, r
    return None


@pytest.mark.parametrize("w,h", [(390, 844), (1440, 900)])
def test_bug027_keyboard_focus_is_not_hidden_under_sticky_or_fixed_bars(actor, w, h):
    a = actor("user", w, h)
    for route in ("home", "games"):
        a.goto(route)
        hit = _covered_focus(a.page)
        assert hit is None, f"BUG-027: focus lands under fixed UI on #{route} at {w}x{h}: {hit}"


def test_bug028_gm_room_does_not_call_player_only_endpoints(actor):
    gm = actor("user")
    _, _, g = gm.api("POST", "/api/games", {"name": "Journal probe"})
    gid = g["game"]["id"]
    seen = []
    gm.page.on("response", lambda r: seen.append((r.status, r.url)) if r.status >= 400 else None)
    gm.goto(f"room/{gid}")
    try_until(gm.page, "() => !!document.querySelector('#view h1')")
    gm.page.wait_for_load_state("networkidle")
    bad = [s for s in seen if "/journal/me" in s[1]]
    assert not bad, f"BUG-028: GM room requests the player-only journal and gets {bad}"


@pytest.mark.allow_errors  # the aborted search request is the point of the test
def test_bug020_failed_search_is_an_error_not_zero_results(actor):
    a = actor("guest")
    a.page.route(re.compile(r".*/api/search.*"), lambda route: route.fulfill(status=500, content_type="application/json", body='{"error":{"code":"internal","message":"boom"}}'))
    a.goto("search?q=wolf")
    try_until(a.page, "() => document.querySelectorAll('[data-testid=\"error-card\"], [data-testid=\"retry\"], [role=alert]').length > 0")
    txt = a.page.locator("#view").inner_text()
    assert not re.search(r"\b0 results?\b|no results", txt, re.I), f"BUG-020: a failed search says there are no results: {txt[:160]!r}"
    assert a.page.locator('[data-testid="error-card"], [data-testid="retry"], [role=alert]').count() > 0, "BUG-020: a failed search shows no error and no retry"


def test_bug024_heading_outline_has_one_h1_and_no_skipped_levels(actor):
    a = actor("user")
    _, _, g = a.api("POST", "/api/games", {"name": "Outline probe"})
    gid = g["game"]["id"]
    bad = []
    for route in ("home", "games", "create", f"room/{gid}", f"setup/{gid}", "search?q=wolf", "characters", "account"):
        a.goto(route)
        try:  # the page draws after its data arrives; wait for a heading before counting them (a page with none still fails below)
            a.page.wait_for_selector("#view h1", state="visible", timeout=4000)
        except Exception:
            pass
        levels = a.page.evaluate("[...document.querySelectorAll('#view h1,#view h2,#view h3,#view h4')].filter(e=>e.offsetParent!==null).map(e=>+e.tagName[1])")
        if levels.count(1) != 1:
            bad.append(f"{route}: {levels.count(1)} h1")
        for prev, cur in zip(levels, levels[1:]):
            if cur - prev > 1:
                bad.append(f"{route}: h{prev}->h{cur}")
                break
    assert not bad, "BUG-024/005: " + "; ".join(bad)


def test_staff_dashboard_heading_outline_has_no_skipped_level(actor):
    """The audit found the dashboard's 'Page health' heading jumping from level 1 to 3; it is now marked level 2 (look unchanged)."""
    a = actor("staff-admin")
    a.goto("staff")
    a.page.wait_for_selector('[data-testid="attn-reports"]')
    levels = a.page.evaluate("""() => [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')]
      .filter((h) => h.getBoundingClientRect().width > 0)
      .map((h) => (h.getAttribute('aria-level') ? parseInt(h.getAttribute('aria-level'), 10) : parseInt(h.tagName[1], 10)))""")
    assert levels and levels[0] == 1, levels
    skips = [(p, n) for p, n in zip(levels, levels[1:]) if n > p + 1]
    assert skips == [], f"heading levels skip: {levels}"
    assert a.page.locator("h3", has_text="Page health").get_attribute("aria-level") == "2"
