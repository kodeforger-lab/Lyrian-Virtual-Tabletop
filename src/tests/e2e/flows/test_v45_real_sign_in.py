"""v0.5.20: a normal start (what `npm start` runs) has no sample accounts and no developer sign-in. A person creates an account with a
name and a password, signs in with it, and the owner's account becomes the Admin with the one-time setup code from the server window."""
import re
import pytest
from lib.server import AppServer
from lib.browser import Gate

PW = "correct horse battery"


@pytest.fixture(scope="module")
def normal():
    # LYRIANVTT_DEV_AUTH=0 makes the harness use server/index.js, the normal start.
    s = AppServer(env={"LYRIANVTT_DEV_AUTH": "0", "LYRIANVTT_RATE_LIMIT": "off"}).start()
    yield s
    s.stop()


def _page(chrome, srv, w=1440, h=900):
    ctx = chrome.context(w, h); p = ctx.new_page(); p.set_default_timeout(8000)
    p.add_init_script("try{localStorage.setItem('lvtt_cookie_ok','1');localStorage.setItem('lyrianvtt_cookie','1')}catch(e){}")
    return ctx, p, Gate(p, srv.url)


def _code(srv):
    m = re.search(r"\n {4}([A-Z2-9]{5}(?:-[A-Z2-9]{5}){3})\n", srv.log_text()); assert m, srv.log_text()[-600:]
    return m.group(1)


@pytest.mark.allow_errors
def test_a_normal_start_has_no_sample_people_and_no_developer_sign_in(chrome, normal):
    ctx, p, _ = _page(chrome, normal)
    try:
        st, _, health = normal.get("/api/health"); assert st == 200 and health["devAuth"] is False and health["simulation"] is False
        assert normal.post("/api/auth/dev-signin", {"displayName": "Mara"})[0] == 404 and normal.post("/api/auth/sim/google", {"displayName": "Anyone"})[0] == 404
        assert normal.get("/api/games")[2]["games"] == []
        assert "TEST START" not in normal.log_text() and "Dev sign-in" not in normal.log_text()
        p.goto(normal.url + "/#/home"); p.wait_for_selector('[data-testid="signin-button"]')
        assert "The Long Winter" not in p.content() and "Rook" not in p.locator("#view").inner_text(), "no sample game or person on the home page"
        p.click('[data-testid="signin-button"]'); menu = p.locator('[data-testid="signin-menu"]'); menu.wait_for()
        assert p.locator('[data-testid="form-devsignin"]').count() == 0 and not re.search(r"developer|simulat|test start", menu.inner_text(), re.I)
        p.click('[data-testid="menu-signin"]'); p.wait_for_selector('[data-testid="form-signin"]')
        assert p.locator('[data-testid="form-devsignin-page"]').count() == 0 and p.locator('[data-testid="signin-google-page"]').count() == 0
        p.goto(normal.url + "/devtools.html"); p.wait_for_timeout(300)
        assert p.locator('[data-testid="seat-gm"]').count() == 0, "Dev Tools offers no test seats"
    finally:
        ctx.close()


@pytest.mark.allow_errors
def test_create_an_account_sign_out_sign_in_and_become_the_admin_with_the_setup_code(chrome, normal):
    ctx, p, _ = _page(chrome, normal)
    try:
        p.goto(normal.url + "/#/signin"); p.wait_for_selector('[data-testid="form-signin"]')
        assert p.locator('[data-testid="page-title"]').inner_text() == "Sign in" and p.locator('[data-testid="signin-password2"]').count() == 0
        # the form says what is wrong, in words, and puts the cursor there
        p.click('[data-testid="signin-mode-new"]'); p.wait_for_selector('[data-testid="signin-password2"]')
        assert p.locator('[data-testid="signin-mode-new"]').get_attribute("aria-pressed") == "true" and p.evaluate("() => document.activeElement.id") == "si-name"
        assert p.locator('[data-testid="signin-password"]').get_attribute("type") == "password" and p.locator('[data-testid="signin-password"]').get_attribute("autocomplete") == "new-password"
        p.fill('[data-testid="signin-name"]', "Kode Forger"); p.fill('[data-testid="signin-password"]', "short"); p.fill('[data-testid="signin-password2"]', "short"); p.click('[data-testid="signin-submit"]')
        assert p.locator('[data-testid="signin-note"]').inner_text() == "Use at least 10 characters for the password." and p.evaluate("() => document.activeElement.id") == "si-pw"
        p.fill('[data-testid="signin-password"]', PW); p.fill('[data-testid="signin-password2"]', PW + "x"); p.click('[data-testid="signin-submit"]')
        assert p.locator('[data-testid="signin-note"]').inner_text() == "The two passwords are not the same." and p.evaluate("() => document.activeElement.id") == "si-pw2"
        p.fill('[data-testid="signin-password2"]', PW); p.click('[data-testid="signin-submit"]')
        p.wait_for_selector('[data-testid="account-menu"]')
        ck = {c["name"]: c for c in ctx.cookies()}; assert set(ck) == {"lvtt_sid"} and ck["lvtt_sid"]["httpOnly"] is True and ck["lvtt_sid"]["sameSite"] == "Lax"
        assert PW not in p.evaluate("() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie"), "the password is kept nowhere in the browser"
        # a second person cannot take the name
        ctx2, q, _ = _page(chrome, normal)
        try:
            q.goto(normal.url + "/#/signin?new=1"); q.wait_for_selector('[data-testid="signin-password2"]')
            q.fill('[data-testid="signin-name"]', "kode forger"); q.fill('[data-testid="signin-password"]', PW); q.fill('[data-testid="signin-password2"]', PW); q.click('[data-testid="signin-submit"]')
            q.wait_for_function("() => document.querySelector('[data-testid=\"signin-note\"]').textContent.includes('That name is taken')")
            assert q.evaluate("() => document.activeElement.id") == "si-name"
        finally:
            ctx2.close()
        # sign out, then a wrong password, then the right one
        p.click('[data-testid="account-menu"]'); p.click('[data-testid="signout"]'); p.wait_for_selector('[data-testid="signin-button"]')
        p.wait_for_function("() => document.body.innerText.includes('You are signed out.')"); p.wait_for_timeout(200)   # signing out ends by going home
        p.goto(normal.url + "/#/signin"); p.wait_for_selector('[data-testid="form-signin"]')
        p.fill('[data-testid="signin-name"]', "Kode Forger"); p.fill('[data-testid="signin-password"]', "not the password"); p.click('[data-testid="signin-submit"]')
        p.wait_for_function("() => document.querySelector('[data-testid=\"signin-note\"]').textContent === 'That name and password do not match.'")
        p.fill('[data-testid="signin-password"]', PW); p.keyboard.press("Enter"); p.wait_for_selector('[data-testid="account-menu"]')
        # the Account page offers the Admin setup while the site has none; a wrong code says so; the right one makes this account the Admin
        p.goto(normal.url + "/#/account"); box = p.locator('[data-testid="account-admin-setup"]'); box.wait_for()
        assert p.locator('[data-testid="nav-staff"], [data-testid="menu-staff"]').count() == 0
        code = _code(normal); assert code not in p.content(), "the code is only in the server window"
        p.fill('[data-testid="admin-code"]', "AAAAA-BBBBB-CCCCC-DDDDD"); p.click('[data-testid="admin-claim"]')
        p.wait_for_function("() => document.querySelector('[data-testid=\"admin-note\"]').textContent === 'That setup code is not right.'")
        p.fill('[data-testid="admin-code"]', code.lower()); p.click('[data-testid="admin-claim"]')
        p.wait_for_function("() => !document.querySelector('[data-testid=\"account-admin-setup\"]')")
        p.click('[data-testid="account-menu"]'); p.wait_for_selector('[data-testid="menu-staff"]')
        assert "admin" in p.locator('[data-testid="account-dialog"]').inner_text().lower()
        st, _, me = normal.request("GET", "/api/me", cookie="lvtt_sid=" + ck["lvtt_sid"]["value"]); assert me["authenticated"] is False, "the first sign-in ended at sign-out"
        # change the password on the Account page
        p.keyboard.press("Escape"); p.goto(normal.url + "/#/account"); p.wait_for_selector('[data-testid="form-password"]')
        p.fill('[data-testid="pw-current"]', "wrong wrong wrong"); p.fill('[data-testid="pw-next"]', "a brand new phrase"); p.fill('[data-testid="pw-again"]', "a brand new phrase"); p.click('[data-testid="pw-save"]')
        p.wait_for_function("() => document.querySelector('[data-testid=\"pw-note\"]').textContent === 'Your current password is not right.'")
        p.fill('[data-testid="pw-current"]', PW); p.click('[data-testid="pw-save"]')
        p.wait_for_function("() => document.body.innerText.includes('Password saved. Other devices were signed out.')")
        assert normal.post("/api/auth/signin", {"displayName": "Kode Forger", "password": PW})[0] == 401 and normal.post("/api/auth/signin", {"displayName": "Kode Forger", "password": "a brand new phrase"})[0] == 200
    finally:
        ctx.close()


def test_the_sign_in_form_fits_a_phone(chrome, normal):
    ctx, p, gate = _page(chrome, normal, 390, 800)
    try:
        p.goto(normal.url + "/#/signin?new=1"); p.wait_for_selector('[data-testid="signin-password2"]')
        assert p.evaluate("() => document.documentElement.scrollWidth <= innerWidth")
        for t in ("signin-name", "signin-password", "signin-password2", "signin-submit", "signin-mode-in", "signin-mode-new"):
            b = p.locator(f'[data-testid="{t}"]').bounding_box(); assert b["height"] >= 40 and b["x"] >= 0 and b["x"] + b["width"] <= 390, (t, b)
        labels = p.evaluate("() => [...document.querySelectorAll('[data-testid=\"form-signin\"] input')].map((i) => !!(i.labels && i.labels.length))"); assert labels == [True, True, True]
    finally:
        ctx.close()
