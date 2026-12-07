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
        # v0.5.21: the recovery code is shown once, before anything else
        p.wait_for_selector('[data-testid="recovery-dialog"]'); first_code = p.locator('[data-testid="recovery-code"]').inner_text()
        assert re.fullmatch(r"[A-Z2-9]{5}(-[A-Z2-9]{5}){3}", first_code) and p.locator('[data-testid="recovery-done"]').get_attribute("aria-label") == "I have saved it"
        p.click('[data-testid="recovery-done"]')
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
        p.wait_for_function("() => location.hash === '#/home'"); p.wait_for_timeout(200)   # signing in ends by going home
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


@pytest.mark.allow_errors
def test_a_forgotten_password_is_reset_with_the_recovery_code_or_with_a_code_from_the_admin(chrome, normal):
    """v0.5.21: the site sends no email. The way back in is the recovery code, or a one-time reset code an Admin makes."""
    ctx, p, _ = _page(chrome, normal)
    try:
        # a new person; they keep the recovery code they are shown
        p.goto(normal.url + "/#/signin?new=1"); p.wait_for_selector('[data-testid="signin-password2"]')
        p.fill('[data-testid="signin-name"]', "Forgetful Fern"); p.fill('[data-testid="signin-password"]', PW); p.fill('[data-testid="signin-password2"]', PW); p.click('[data-testid="signin-submit"]')
        p.wait_for_selector('[data-testid="recovery-dialog"]'); code = p.locator('[data-testid="recovery-code"]').inner_text(); p.click('[data-testid="recovery-done"]')
        p.wait_for_selector('[data-testid="account-menu"]'); p.click('[data-testid="account-menu"]'); p.click('[data-testid="signout"]')
        p.wait_for_function("() => document.body.innerText.includes('You are signed out.')"); p.wait_for_timeout(200)
        # "I forgot my password": a wrong code says so; the right one sets the new password, signs in and shows a new code
        p.goto(normal.url + "/#/signin"); p.wait_for_selector('[data-testid="form-signin"]'); p.click('[data-testid="signin-mode-reset"]'); p.wait_for_selector('[data-testid="signin-code"]')
        assert p.locator('[data-testid="page-title"]').inner_text() == "Choose a new password" and "Ask an Admin for one" in p.locator('[data-testid="signin-reset-help"]').inner_text()
        p.fill('[data-testid="signin-name"]', "Forgetful Fern"); p.fill('[data-testid="signin-code"]', "AAAAA-BBBBB-CCCCC-DDDDD"); p.fill('[data-testid="signin-password"]', "a brand new phrase"); p.fill('[data-testid="signin-password2"]', "a brand new phrase"); p.click('[data-testid="signin-submit"]')
        p.wait_for_function("() => document.querySelector('[data-testid=\"signin-note\"]').textContent.startsWith('That name and code do not match')")
        assert p.evaluate("() => document.activeElement.id") == "si-code" and p.locator('[data-testid="signin-name"]').input_value() == "Forgetful Fern", "what was typed is kept"
        p.fill('[data-testid="signin-code"]', code.lower()); p.click('[data-testid="signin-submit"]')
        p.wait_for_selector('[data-testid="recovery-dialog"]'); second = p.locator('[data-testid="recovery-code"]').inner_text(); assert second != code
        p.click('[data-testid="recovery-done"]'); p.wait_for_selector('[data-testid="account-menu"]')
        assert normal.post("/api/auth/signin", {"displayName": "Forgetful Fern", "password": PW})[0] == 401 and normal.post("/api/auth/signin", {"displayName": "Forgetful Fern", "password": "a brand new phrase"})[0] == 200
        # the Account page makes a new recovery code, after the current password
        p.goto(normal.url + "/#/account"); p.wait_for_selector('[data-testid="form-recovery"]')
        assert "You have a recovery code." in p.locator('[data-testid="recovery-status"]').inner_text()
        p.fill('[data-testid="recovery-current"]', "not my password"); p.click('[data-testid="recovery-new"]')
        p.wait_for_function("() => document.querySelector('[data-testid=\"recovery-note\"]').textContent === 'Your current password is not right.'")
        p.fill('[data-testid="recovery-current"]', "a brand new phrase"); p.click('[data-testid="recovery-new"]')
        p.wait_for_selector('[data-testid="recovery-dialog"]'); third = p.locator('[data-testid="recovery-code"]').inner_text(); assert third not in (code, second); p.click('[data-testid="recovery-done"]')
        assert normal.post("/api/auth/reset", {"displayName": "Forgetful Fern", "code": second, "password": "one more long phrase"})[0] == 401, "the replaced code is dead"
    finally:
        ctx.close()
    # the Admin (made in the earlier test, or now) makes a reset code on the staff Team page
    st, _, made = normal.post("/api/auth/signin", {"displayName": "Kode Forger", "password": "a brand new phrase"})
    if st != 200:
        st, _, made = normal.post("/api/auth/signup", {"displayName": "Second Owner", "password": PW}); assert st == 200, made
    actx, a, _ = _page(chrome, normal)
    try:
        sid = None
        import json as _json, urllib.request as _rq
        who = "Kode Forger" if made["user"]["displayName"] == "Kode Forger" else "Second Owner"; pw = "a brand new phrase" if who == "Kode Forger" else PW
        a.goto(normal.url + "/#/signin"); a.wait_for_selector('[data-testid="form-signin"]'); a.fill('[data-testid="signin-name"]', who); a.fill('[data-testid="signin-password"]', pw); a.click('[data-testid="signin-submit"]'); a.wait_for_selector('[data-testid="account-menu"]')
        if who == "Second Owner":
            a.goto(normal.url + "/#/account"); a.wait_for_selector('[data-testid="admin-code"]'); a.fill('[data-testid="admin-code"]', _code(normal)); a.click('[data-testid="admin-claim"]'); a.wait_for_function("() => !document.querySelector('[data-testid=\"account-admin-setup\"]')")
        a.goto(normal.url + "/#/staff/roster"); a.wait_for_selector('[data-testid="form-resetcode"]')
        a.fill('[data-testid="resetcode-name"]', "Nobody Here"); a.click('[data-testid="resetcode-make"]'); a.wait_for_function("() => document.querySelector('[data-testid=\"resetcode-out\"]').textContent.includes('No account has that name.')")
        a.fill('[data-testid="resetcode-name"]', "forgetful fern"); a.click('[data-testid="resetcode-make"]'); a.wait_for_selector('[data-testid="resetcode-code"]')
        out = a.locator('[data-testid="resetcode-out"]').inner_text(); rc = a.locator('[data-testid="resetcode-code"]').inner_text()
        assert "Reset code for Forgetful Fern" in out and "Runs out" in out and re.fullmatch(r"[A-Z2-9]{5}(-[A-Z2-9]{5}){3}", rc)
        assert normal.post("/api/auth/reset", {"displayName": "Forgetful Fern", "code": rc, "password": "set with the admin code"})[0] == 200
        assert normal.post("/api/auth/reset", {"displayName": "Forgetful Fern", "code": rc, "password": "and never a second time"})[0] == 401
    finally:
        actx.close()
