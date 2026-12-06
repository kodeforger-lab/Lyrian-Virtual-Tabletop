"""pytest fixtures for browser flows. One server + one Chrome per test session; every test gets fresh browser contexts.
Console gate: any console error, pageerror, failed request, HTTP >= 400 or off-origin request during a flow fails the test
unless the test is marked @pytest.mark.allow_errors (used when a flow deliberately provokes an error)."""
import sys, json
from pathlib import Path
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lib.server import AppServer, ServerMissing
from lib.browser import Chrome, Gate
from lib.auth import sign_in, unique, STATES

DEV_ENV = {"LYRIANVTT_DEV_AUTH": "1", "LYRIANVTT_TEST_MODE": "1", "LYRIANVTT_RATE_LIMIT": "off", "LVTT_RATE_LIMIT": "off"}


def pytest_configure(config):
    config.addinivalue_line("markers", "allow_errors: flow deliberately provokes console/network errors")
    config.addinivalue_line("markers", "v02: needs v0.2 features (skipped when the feature is absent)")


@pytest.fixture(scope="session")
def srv():
    try:
        s = AppServer(env=DEV_ENV).start()
    except ServerMissing as e:
        pytest.skip(str(e), allow_module_level=True)
    yield s
    s.stop()


@pytest.fixture(scope="session")
def chrome():
    with Chrome() as c:
        yield c


class Actor:
    """A browser tab plus an API handle for one auth state."""

    def __init__(self, srv, chrome, state, w=1440, h=900, name=None, accept_cookies=True):
        self.srv, self.state = srv, state
        self.ctx = chrome.context(w, h)
        self.sid = self.me = None
        nm = name or STATES[state]
        if nm:
            self.sid, self.me = sign_in(srv, name or (unique(nm) if state == "user" else nm))
            self.ctx.add_cookies([{"name": "lvtt_sid", "value": self.sid, "url": srv.url, "httpOnly": True, "sameSite": "Lax"}])
        self.page = self.ctx.new_page()
        self.gate = Gate(self.page, srv.url)
        self.page.set_default_timeout(8000)
        if accept_cookies:
            self.page.add_init_script("try{localStorage.setItem('lvtt_cookie_ok','1');localStorage.setItem('lyrianvtt_cookie','1')}catch(e){}")

    def api(self, method, path, body=None):
        ck = f"lvtt_sid={self.sid}" if self.sid else None
        return self.srv.request(method, path, body=body, cookie=ck)

    def goto(self, route, wait=True):
        self.page.goto(f"{self.srv.url}/#/{route.lstrip('/#')}")
        if wait:
            self.page.wait_for_load_state("networkidle")
            self.page.wait_for_timeout(100)
        return self

    def accept_cookie_notice(self):
        try:
            self.page.click('[data-testid="cookie-accept"]', timeout=800)
        except Exception:
            pass

    def close(self):
        self.ctx.close()


@pytest.fixture
def actor(srv, chrome, request):
    made = []

    def make(state="guest", w=1440, h=900, name=None, accept_cookies=True):
        a = Actor(srv, chrome, state, w, h, name, accept_cookies)
        made.append(a)
        return a

    yield make
    problems = []
    for a in made:
        problems += [f"[{a.state}] {p[0]}: {p[1]}" for p in a.gate.problems()]
        a.close()
    if problems and not request.node.get_closest_marker("allow_errors"):
        pytest.fail("console/network gate:\n  " + "\n  ".join(problems[:12]), pytrace=False)


@pytest.fixture
def api_user(srv):
    """(sid, me) for a fresh user, for API-level setup."""
    return sign_in(srv, unique("qa-api"))
