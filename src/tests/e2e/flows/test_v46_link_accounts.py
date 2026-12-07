"""v0.5.22: linking Google or Discord from the Account page. The browser can be followed as far as the provider's own address; the
round trip through a provider is covered by tests/api/link-accounts.test.js with a stand-in, because the real addresses are fixed."""
import re
from urllib.parse import urlparse, parse_qs
import pytest
from lib.server import AppServer

PW = "correct horse battery"


@pytest.fixture(scope="module")
def keyed():
    # A normal start with Google keys set and Discord left unset.
    s = AppServer(env={"LYRIANVTT_DEV_AUTH": "0", "LYRIANVTT_RATE_LIMIT": "off", "LYRIANVTT_GOOGLE_CLIENT_ID": "test-client-id", "LYRIANVTT_GOOGLE_CLIENT_SECRET": "test-client-secret"}).start()
    yield s
    s.stop()


@pytest.mark.allow_errors
def test_the_account_page_links_google_when_it_is_set_up_and_says_what_came_back(chrome, keyed):
    ctx = chrome.context(1440, 900); p = ctx.new_page(); p.set_default_timeout(8000)
    p.add_init_script("try{localStorage.setItem('lvtt_cookie_ok','1');localStorage.setItem('lyrianvtt_cookie','1')}catch(e){}")
    went = []
    # The provider itself is never contacted from a test: the request is caught and answered here.
    p.route(re.compile(r"^https://accounts\.google\.com/"), lambda route: (went.append(route.request.url), route.fulfill(status=200, content_type="text/html", body="<title>stand-in</title>provider"))[1])
    try:
        # the sign-in page offers Google, and only Google
        p.goto(keyed.url + "/#/signin?new=1"); p.wait_for_selector('[data-testid="signin-password2"]')
        assert p.locator('[data-testid="signin-google-page"]').get_attribute("href") == "/api/auth/oauth/google/start" and p.locator('[data-testid="signin-discord-page"]').count() == 0
        p.fill('[data-testid="signin-name"]', "Linker Lou"); p.fill('[data-testid="signin-password"]', PW); p.fill('[data-testid="signin-password2"]', PW); p.click('[data-testid="signin-submit"]')
        p.wait_for_selector('[data-testid="recovery-dialog"]'); p.click('[data-testid="recovery-done"]'); p.wait_for_selector('[data-testid="account-menu"]')
        p.wait_for_function("() => location.hash === '#/home'"); p.wait_for_timeout(200)
        p.goto(keyed.url + "/#/account"); p.wait_for_selector('[data-testid="link-row-google"]')
        assert p.locator('[data-testid="link-google"]').inner_text() == "Link Google" and p.locator('[data-testid="unlink-google"]').count() == 0
        assert "Not set up on this site" in p.locator('[data-testid="link-row-discord"]').inner_text() and p.locator('[data-testid="link-discord"]').count() == 0
        # Link Google sends the browser to Google with this site's callback, a state and a PKCE challenge, and no secret
        p.click('[data-testid="link-google"]'); p.wait_for_url(re.compile(r"^https://accounts\.google\.com/o/oauth2/v2/auth"))
        q = parse_qs(urlparse(went[0]).query)
        assert q["client_id"] == ["test-client-id"] and q["redirect_uri"] == [keyed.url + "/api/auth/oauth/google/callback"] and q["response_type"] == ["code"] and q["scope"] == ["openid profile"]
        assert q["code_challenge_method"] == ["S256"] and len(q["state"][0]) >= 30 and "test-client-secret" not in went[0]
        oc = [c for c in ctx.cookies(keyed.url + "/api/auth/oauth/google/callback") if c["name"] == "lvtt_oauth"]
        assert len(oc) == 1 and oc[0]["httpOnly"] is True and oc[0]["sameSite"] == "Lax" and oc[0]["path"] == "/api/auth/oauth"
        # coming back with a reply that does not match changes nothing and says so
        p.goto(keyed.url + "/api/auth/oauth/google/callback?code=x&state=wrong"); p.wait_for_selector('[data-testid="link-note"]')
        assert "#/account?link=problem" in p.url and p.locator('[data-testid="link-note"]').inner_text() == "Linking did not finish. Try it again."
        assert p.locator('[data-testid="link-google"]').count() == 1, "still not linked"
        for tag, words in (("taken", "already signs in to a different account here"), ("already", "Unlink it first"), ("done", "Linked. You can sign in to this account with it now.")):
            p.goto(keyed.url + f"/#/account?link={tag}"); p.wait_for_function("(w) => (document.querySelector('[data-testid=\"link-note\"]') || {}).textContent?.includes(w)", arg=words)
        p.goto(keyed.url + "/#/account?link=<b>x</b>"); p.wait_for_selector('[data-testid="link-row-google"]'); assert p.locator('[data-testid="link-note"]').count() == 0, "only the four known results are shown"
    finally:
        ctx.close()
