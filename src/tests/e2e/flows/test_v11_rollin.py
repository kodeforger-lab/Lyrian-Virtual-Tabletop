"""v0.2.11: staff check for a new official rules version, then a second confirmation to roll it in.
The app asks the feed from the server, so these flows run against a stand-in feed on loopback (tests/e2e/stubfeed.mjs, no real servers).
Each test gets its own app and its own stand-in feed."""
import json
import os
import subprocess
import time
import urllib.request
from pathlib import Path

import pytest

from lib.server import AppServer, free_port

HERE = Path(__file__).resolve().parent
STUB = HERE.parent / "stubfeed.mjs"
SHOTS = HERE.parent / "out"
DEV_ENV = {"LYRIANVTT_DEV_AUTH": "1", "LYRIANVTT_RATE_LIMIT": "off", "LVTT_RATE_LIMIT": "off"}


class Stub:
    def __init__(self, delay=25):
        self.port = free_port()
        self.base = f"http://127.0.0.1:{self.port}"
        self.proc = subprocess.Popen(["node", str(STUB), str(self.port)], env={**os.environ, "STUB_DELAY_MS": str(delay)}, stdout=subprocess.PIPE, text=True)
        assert self.proc.stdout.readline().strip() == "READY", "the stand-in feed did not start"

    def get(self, path):
        with urllib.request.urlopen(self.base + path, timeout=5) as r:
            return json.loads(r.read())

    def stats(self):
        return self.get("/__stub/stats")

    def set(self, **kw):
        return self.get("/__stub/set?" + "&".join(f"{k}={v}" for k, v in kw.items()))

    def stop(self):
        self.proc.terminate()
        self.proc.wait(timeout=5)


@pytest.fixture
def stub():
    s = Stub()
    yield s
    s.stop()


@pytest.fixture
def srv(stub):
    s = AppServer(env={**DEV_ENV, "LVTT_OFFICIAL_FEED": stub.base}).start()
    yield s
    s.stop()


def panel_text(p, tid):
    """The words as written (text_content, so CSS capitals do not matter), blanks collapsed."""
    return " ".join(p.locator(f'[data-testid="{tid}"]').text_content().split())


def test_check_then_confirm_then_roll_in(actor, stub):
    a = actor("staff-admin"); p = a.page
    a.goto("staff/connections")
    p.locator('[data-testid="official-panel"]').wait_for()
    assert "In use: 0.13.3" in panel_text(p, "official-inuse")
    assert "Shipped with the app" in panel_text(p, "official-panel")
    assert p.locator('[data-testid="official-rollin"]').count() == 0, "nothing to roll in before a check"
    assert stub.stats()["asked"] == 0, "looking at the page asks nobody"
    os.makedirs(SHOTS, exist_ok=True)
    p.screenshot(path=str(SHOTS / "v11-official-before.png"), full_page=True)

    # step one: the check. One request, and the button to roll in appears named for the version found.
    p.locator('[data-testid="official-check"]').click()
    p.locator('[data-testid="official-rollin"]').wait_for()
    assert "Version 0.13.4 is available" in panel_text(p, "official-check-line")
    assert p.locator('[data-testid="official-rollin"]').get_attribute("aria-label") == "Roll in 0.13.4"
    assert stub.stats()["latest"] == 1 and stub.stats()["asked"] == 1
    # a second click inside a day is answered from the saved result
    p.locator('[data-testid="official-check"]').click()
    p.locator('[data-testid="toast"], .toast').first.wait_for()
    assert stub.stats()["asked"] == 1, "the site was not asked again"

    # step two: a confirmation that says what will happen. "Not yet" changes nothing and asks nobody.
    p.locator('[data-testid="official-rollin"]').click()
    dlg = p.locator('[data-testid="confirm-dialog"]'); dlg.wait_for()
    said = dlg.inner_text()
    assert "0.13.4" in said and "about 550 requests" in said and "0.13.3 is kept" in said and "Roll-outs" in said, said
    p.screenshot(path=str(SHOTS / "v11-official-confirm.png"))
    p.locator('[data-testid="confirm-no"]').click()
    dlg.wait_for(state="hidden")
    assert "In use: 0.13.3" in panel_text(p, "official-inuse") and stub.stats()["asked"] == 1

    # yes: it runs, shows progress, and ends on the new version
    p.locator('[data-testid="official-rollin"]').click()
    p.locator('[data-testid="confirm-yes"]').click()
    p.locator('[data-testid="official-job"]').wait_for()
    assert "Rolling in 0.13.4" in panel_text(p, "official-job")
    assert p.locator('[data-testid="official-check"]').is_disabled(), "no second check while it runs"
    p.screenshot(path=str(SHOTS / "v11-official-running.png"), full_page=True)
    p.locator('[data-testid="official-inuse"]:has-text("In use: 0.13.4")').wait_for(timeout=40000)
    p.locator('[data-testid="official-last"]').wait_for()
    last = panel_text(p, "official-panel")
    assert "0.13.4 (was 0.13.3)" in last and "Version 0.13.3 is still kept" in last
    assert "Items" in last and "Stub Lantern of Testing" in last and "Abilities" in last and "Warning Shot" in last, last
    assert p.locator('[data-testid="official-rollin"]').count() == 0, "nothing newer to roll in now"
    p.screenshot(path=str(SHOTS / "v11-official-after.png"), full_page=True)

    st = stub.stats()
    assert 500 < st["asked"] < 600 and st["maxInflight"] <= 4, st
    assert all("lyrianvtt" in ua for ua in st["userAgents"] if ua), st["userAgents"]
    status = a.api("GET", "/api/official/status")[2]
    assert status["version"] == "0.13.4" and status["origin"] == "feed", status


def test_a_failed_roll_in_changes_nothing(actor, stub):
    a = actor("staff-admin"); p = a.page
    a.goto("staff/connections")
    p.locator('[data-testid="official-check"]').click()
    p.locator('[data-testid="official-rollin"]').wait_for()
    stub.set(fail=1)                       # the feed now refuses everything but its version answer
    p.locator('[data-testid="official-rollin"]').click()
    p.locator('[data-testid="confirm-yes"]').click()
    failed = p.locator('[data-testid="official-job-failed"]'); failed.wait_for(timeout=30000)
    assert "Nothing was changed" in failed.inner_text() and "0.13.3" in failed.inner_text()
    assert "In use: 0.13.3" in panel_text(p, "official-inuse")
    assert stub.stats()["asked"] < 40, "it stopped asking after repeated failures"
    assert a.api("GET", "/api/official/status")[2]["version"] == "0.13.3"
    p.screenshot(path=str(SHOTS / "v11-official-failed.png"), full_page=True)


def test_moderators_cannot_use_it(actor, stub):
    m = actor("staff-mod")
    st = m.api("POST", "/api/staff/official/check", {})[0]
    assert st == 403, st
    assert stub.stats()["asked"] == 0
    assert m.api("GET", "/api/staff/official")[0] == 200, "moderators may look"
