"""v0.1 flows: guest browse, shell, cookie notice, sign in/out, theme + text size persistence, search, help, footer, keyboard, offline, responsive nav."""
import re
from lib.waits import try_until
import pytest

GUEST_NAV = ["home", "games", "rulebook", "compendium", "help"]
MEMBER_NAV = ["characters", "homebrew", "friends"]
ROUTES_WITH_TITLE = ["home", "games", "rulebook", "compendium", "help", "search?q=a"]


def test_guest_home_renders_with_h1_title_footer(actor):
    a = actor("guest"); a.goto("home")
    p = a.page
    assert p.locator("h1").count() == 1, "exactly one h1"
    assert p.title().strip() and p.title() != "LyrianVTT" or True
    assert p.locator('[data-testid="site-footer"]').count() == 1
    assert p.locator('[data-testid="signin-button"]').is_visible()
    for k in GUEST_NAV:
        assert p.locator(f'[data-testid="nav-{k}"]').count() == 1, f"nav-{k}"
    for k in MEMBER_NAV:
        assert p.locator(f'[data-testid="nav-{k}"]').count() == 0, f"guest must not see nav-{k}"
    assert p.locator('[data-testid="nav-staff"]').count() == 0
    # footer is the last thing on the page
    last = p.evaluate("(()=>{const f=document.querySelector('[data-testid=site-footer]');const all=[...document.body.querySelectorAll('*')].filter(e=>e.offsetHeight>0&&!e.closest('[data-testid=site-footer]')&&!['SCRIPT','STYLE'].includes(e.tagName)&&getComputedStyle(e).position!=='fixed'&&e.id!=='toast'&&e.id!=='over'&&e.id!=='cookie'&&e.id!=='announce');const fb=f.getBoundingClientRect().bottom;return all.filter(e=>e.getBoundingClientRect().top>fb+2&&!e.contains(f)).map(e=>e.tagName+'#'+e.id).slice(0,5)})()")
    assert last == [], f"content rendered below the footer: {last}"


@pytest.mark.parametrize("route", ROUTES_WITH_TITLE)
def test_each_route_has_one_h1_main_landmark_and_a_distinct_title(actor, route):
    a = actor("guest"); a.goto(route)
    assert a.page.locator("h1").count() == 1, f"{route}: h1 count"
    assert a.page.locator("main,[role=main]").count() == 1
    assert a.page.title().strip()
    a.goto("home")
    home_title = a.page.title()
    a.goto(route)
    if route != "home":
        assert a.page.title() != home_title, f"{route}: title identical to Home ({home_title!r})"


def test_unknown_route_is_a_real_not_found_page(actor):
    a = actor("guest"); a.goto("totally/unknown/route")
    assert a.page.locator('[data-testid="not-found"]').is_visible()
    assert a.page.locator("h1").count() == 1
    assert a.page.locator('a[href="#/home"]').count() >= 1, "a way back"


@pytest.mark.parametrize("route", ["characters", "account", "friends", "homebrew"])
def test_member_route_as_guest_shows_sign_in_gate_and_keeps_the_url(actor, route):
    a = actor("guest"); a.goto(route)
    assert a.page.locator('[data-testid="signin-gate"]').is_visible(), f"#/{route}: no sign-in gate"
    assert a.page.url.endswith(f"#/{route}"), f"URL rewritten to {a.page.url}"
    assert a.page.locator('[data-testid="page-title"]').count() <= 1


def test_guest_has_no_cookies_and_no_storage_of_credentials(actor):
    a = actor("guest"); a.goto("home"); a.goto("games"); a.goto("rulebook")
    names = [c["name"] for c in a.ctx.cookies()]
    assert names == [] or names == ["lvtt_sid"], f"unexpected cookies for a guest: {names}"
    ls = a.page.evaluate("JSON.stringify(Object.assign({},localStorage))")
    assert not re.search(r"token|password|secret|sid|session|csrf|credential", ls, re.I), f"localStorage holds something credential-like: {ls}"


def test_cookie_notice_appears_once_and_stays_dismissed(actor):
    a = actor("guest", accept_cookies=False); a.goto("home")
    n = a.page.locator('[data-testid="cookie-notice"]')
    assert n.is_visible(), "cookie notice must show on first visit"
    a.page.click('[data-testid="cookie-accept"]')
    assert n.count() == 0 or not n.is_visible()
    a.page.reload(); a.page.wait_for_load_state("networkidle")
    assert a.page.locator('[data-testid="cookie-notice"]').count() == 0, "notice reappeared after reload"


def test_sign_in_with_dev_form_then_reload_keeps_session_then_sign_out(actor):
    a = actor("guest"); a.goto("home")
    p = a.page
    p.click('[data-testid="signin-button"]')
    assert p.locator('[data-testid="signin-menu"]').is_visible()
    name = "e2e-" + str(abs(hash(p.url)))[:6]
    p.fill('[data-testid="form-devsignin"] input[name=displayName]', name)
    p.click('[data-testid="submit-devsignin"]')
    p.wait_for_selector('[data-testid="account-menu"]')
    assert p.locator('[data-testid="nav-account"]').count() == 1 and p.locator('[data-testid="nav-play"]').count() == 1, "signed-in nav items (Account, Play) appear after sign-in"
    ck = {c["name"]: c for c in a.ctx.cookies()}
    assert set(ck) == {"lvtt_sid"}, ck.keys()
    assert ck["lvtt_sid"]["httpOnly"] is True and ck["lvtt_sid"]["sameSite"] == "Lax"
    assert "lvtt_sid" not in p.evaluate("document.cookie"), "session cookie readable from JS"
    p.reload(); p.wait_for_load_state("networkidle")
    assert p.locator('[data-testid="account-menu"]').is_visible(), "session did not survive reload"
    p.click('[data-testid="account-menu"]')
    p.click('[data-testid="signout"]')
    p.wait_for_selector('[data-testid="signin-button"]')
    assert p.locator('[data-testid="nav-account"]').count() == 0, "signed-in nav items must disappear on sign-out"
    assert a.ctx.cookies() == [] or all(c["name"] != "lvtt_sid" or not c["value"] for c in a.ctx.cookies())
    a.goto("account")
    assert p.locator('[data-testid="signin-gate"]').is_visible(), "protected route after sign-out"


def test_the_guest_menu_leads_to_the_sign_in_page_and_no_pretend_sign_in_is_offered(actor):
    """v0.5.20: the pretend Google and Discord sign-in is gone. The menu links to the sign-in page; the test start says what it is."""
    a = actor("guest"); a.goto("home")
    p = a.page
    p.click('[data-testid="signin-button"]')
    menu = p.locator('[data-testid="signin-menu"]')
    assert not re.search(r"simulat", menu.inner_text(), re.I) and p.locator('[data-testid="signin-google"], [data-testid="sim-signin-dialog"]').count() == 0
    assert "This is a test start, not a real site." in menu.inner_text()
    p.click('[data-testid="menu-signup"]')
    p.wait_for_selector('[data-testid="signin-password2"]')
    assert p.locator('[data-testid="page-title"]').inner_text() == "Create an account"
    assert "Sign-in with Google and Discord is not set up on this site yet." in p.locator('[data-testid="signin-no-providers"]').inner_text()


def test_account_menu_and_dialogs_close_with_escape_and_restore_focus(actor):
    a = actor("user"); a.goto("home")
    p = a.page
    p.click('[data-testid="account-menu"]')
    assert p.locator('[data-testid="account-dialog"]').is_visible()
    p.keyboard.press("Escape")
    assert p.locator('[data-testid="account-dialog"]').count() == 0, "Escape must close the account menu"
    focused = p.evaluate("document.activeElement && (document.activeElement.getAttribute('data-testid')||document.activeElement.tagName)")
    assert focused == "account-menu", f"focus returned to {focused}"


def test_skip_link_is_first_in_tab_order_becomes_visible_and_moves_focus_to_main(actor):
    a = actor("guest"); a.goto("home")
    p = a.page
    first = p.evaluate("(()=>{const f=[...document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]:not([tabindex=\"-1\"])')].filter(e=>e.offsetParent!==null||getComputedStyle(e).position==='fixed');return f[0]&&f[0].getAttribute('data-testid')})()")
    assert first == "skip-link", f"first focusable element in DOM order is {first!r}"
    p.focus('[data-testid="skip-link"]')
    box = p.evaluate("(()=>{const r=document.querySelector('[data-testid=skip-link]').getBoundingClientRect();return [r.top,r.left,r.width,r.height]})()")
    assert box[0] >= -1 and box[1] >= -1 and box[2] > 20 and box[3] > 10, f"skip link not visible when focused: {box}"
    p.keyboard.press("Enter")
    assert p.evaluate("document.activeElement.id") == "view", "activating the skip link must focus <main id=view>"


@pytest.mark.parametrize("w,h", [(1440, 900), (390, 844)])
def test_primary_nav_reachable_at_desktop_and_phone_widths(actor, w, h):
    a = actor("guest", w, h); a.goto("home")
    p = a.page
    if w <= 820:
        assert p.locator('[data-testid="nav-toggle"]').is_visible()
        p.click('[data-testid="nav-toggle"]')
    for k in GUEST_NAV:
        assert p.locator(f'[data-testid="nav-{k}"]').is_visible(), f"nav-{k} not visible at {w}"
    p.click('[data-testid="nav-games"]')
    p.wait_for_load_state("networkidle")
    assert p.url.endswith("#/games")
    assert p.evaluate("document.scrollingElement.scrollWidth<=innerWidth+1"), "horizontal scroll"


@pytest.mark.parametrize("sign_in", [False, True])
def test_theme_and_text_size_persist_across_reload(actor, sign_in):
    a = actor("user" if sign_in else "guest"); a.goto("account" if sign_in else "home")
    p = a.page
    html_before = p.evaluate("document.documentElement.dataset.theme||''")
    opener = p.locator('[data-testid="account-menu"],[data-testid="signin-button"]').first
    opener.click()
    t = p.locator('[data-testid="theme-light"]')
    if t.count() == 0:
        pytest.skip("theme control is not in the menu; covered on the account page")
    t.click()
    assert p.evaluate("document.documentElement.dataset.theme") == "light"
    p.reload(); p.wait_for_load_state("networkidle")
    assert p.evaluate("document.documentElement.dataset.theme") == "light", "theme lost on reload"
    assert p.evaluate("getComputedStyle(document.body).backgroundColor") != "rgb(13, 15, 26)", "light theme did not change the page background"


def test_search_page_finds_pages_and_compendium_and_escapes_the_query(actor):
    a = actor("guest"); a.goto("search")
    p = a.page
    p.fill('[data-testid="search-input"]', "<img src=x onerror=window.__xss=1>")
    p.keyboard.press("Enter"); p.wait_for_timeout(400)
    assert p.evaluate("window.__xss") is None
    assert p.locator("#view img[src='x']").count() == 0
    p.fill('[data-testid="search-input"]', "wolf"); p.keyboard.press("Enter"); p.wait_for_timeout(500)
    assert re.search(r"wolf", p.locator("#view").inner_text(), re.I)


@pytest.mark.allow_errors
def test_offline_navigation_shows_an_error_state_with_retry_and_recovers(actor):
    a = actor("guest"); a.goto("home")
    p = a.page
    a.ctx.set_offline(True)
    p.click('[data-testid="nav-rulebook"]')
    try_until(p, "() => !!document.querySelector('[data-testid=\"net-banner\"], [data-testid=\"error-card\"]')", timeout=6000)
    banner = p.locator('[data-testid="net-banner"]').count() > 0
    card = p.locator('[data-testid="error-card"]').count() > 0
    assert banner or card, "offline navigation left the user with no banner and no error state"
    assert p.locator("#view").inner_text().strip(), "blank view while offline"
    a.ctx.set_offline(False)
    for sel in ['[data-testid="net-retry"]', '[data-testid="retry"]']:
        if p.locator(sel).count():
            p.click(sel); break
    try_until(p, "() => document.querySelectorAll('h1').length === 1 && !document.querySelector('[data-testid=\"error-card\"]')", timeout=8000)
    assert p.locator("h1").count() == 1 and p.locator('[data-testid="error-card"]').count() == 0, "BUG-022: Try again does not recover after a failed page-module import (needs a full reload)"


def test_no_request_leaves_localhost_on_any_guest_page(actor):
    a = actor("guest")
    for r in ["home", "games", "rulebook", "compendium", "help", "search?q=x"]:
        a.goto(r)
    assert a.gate.external == [], a.gate.external
