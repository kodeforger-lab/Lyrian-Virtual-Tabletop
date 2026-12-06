"""Playwright helpers: launch Chrome, new context per viewport/auth state, console/network gates."""
import json, re
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
CHECKS_JS = HERE / "checks.js"
CHROME = "/usr/bin/google-chrome"
VIEWPORTS = [(1440, 900), (1280, 720), (1024, 768), (820, 1180), (390, 844)]
ALLOW_FILE = HERE.parent / "allowlist.json"


def load_allow():
    """allowlist.json: {"console": [regex...], "network": [regex...]}; every entry must carry a reason in the sibling '_why' list."""
    try:
        return json.loads(ALLOW_FILE.read_text())
    except Exception:
        return {"console": [], "network": []}


class Gate:
    """Collects console errors, page errors, failed requests, HTTP >= 400 and non-local requests for one page."""

    def __init__(self, page, base_url=None, allow=None):
        self.base = base_url
        self.allow = allow or load_allow()
        self.console, self.pageerrors, self.failed, self.http, self.external = [], [], [], [], []
        self.allowed_http = {}  # status -> count of allow-listed responses; each one also logs one generic 'Failed to load resource' console error
        page.on("console", self._console)
        page.on("pageerror", lambda e: self.pageerrors.append(str(e)[:300]))
        page.on("requestfailed", self._failed)
        page.on("response", self._resp)
        page.on("request", self._req)

    def _ok(self, kind, text):
        return any(re.search(p, text) for p in self.allow.get(kind, []))

    def _console(self, m):
        if m.type == "error" and not self._ok("console", m.text):
            self.console.append(m.text[:300])

    def _failed(self, r):
        t = f"{r.method} {r.url} {r.failure}"
        if not self._ok("network", t):
            self.failed.append(t[:300])

    def _resp(self, r):
        if r.status >= 400:
            t = f"{r.status} {r.request.method} {r.url}"
            if not self._ok("network", t):
                self.http.append(t[:300])
            else:
                self.allowed_http[r.status] = self.allowed_http.get(r.status, 0) + 1

    def _req(self, r):
        u = r.url
        if u.startswith(("data:", "blob:", "about:", "chrome:", "devtools:")):
            return
        if u.startswith("file://") and not self.base:
            return
        if self.base and u.startswith(self.base):
            return
        if u.startswith("file://"):
            return
        self.external.append(u[:200])

    def _console_net(self):
        """Chrome logs one generic 'Failed to load resource ... status of N' per failed response; drop one per allow-listed response."""
        budget = dict(self.allowed_http)
        out = []
        for m in self.console:
            g = re.search(r"Failed to load resource.*status of (\d+)", m)
            if g and budget.get(int(g.group(1)), 0) > 0:
                budget[int(g.group(1))] -= 1
                continue
            out.append(m)
        return out

    def problems(self):
        out = []
        for k, v in (("console-error", self._console_net()), ("pageerror", self.pageerrors), ("request-failed", self.failed), ("http-error", self.http), ("external-request", self.external)):
            for x in v[:6]:
                out.append([k, x])
        return out

    def clear(self):
        for l in (self.console, self.pageerrors, self.failed, self.http, self.external):
            l.clear()
        self.allowed_http.clear()


class Chrome:
    def __enter__(self):
        self._pw = sync_playwright().start()
        self.browser = self._pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        return self

    def __exit__(self, *a):
        try:
            self.browser.close()
        finally:
            self._pw.stop()

    def context(self, w=1440, h=900, **kw):
        ctx = self.browser.new_context(viewport={"width": w, "height": h}, **kw)
        ctx.add_init_script(path=str(CHECKS_JS))
        return ctx


def tab_walk(page, steps=70):
    """Press Tab up to `steps` times and report focus behaviour.
    Findings: focus-stuck (same element 3x), focus-trap-small (cycle < 3 unique elements while page has >6 focusables),
    focus-no-ring (focused element has no outline or box-shadow), focus-offscreen."""
    out = []
    seq = []
    page.evaluate("document.activeElement && document.activeElement.blur()")
    page.mouse.click(1, 1) if False else None
    nfocus = page.evaluate("__GREMLIN.focusables().length")
    for _ in range(steps):
        page.keyboard.press("Tab")
        a = page.evaluate("__GREMLIN.active()")
        if a and not a["inView"]:
            # Smooth scrolling is on, so right after a Tab the page may still be moving toward the focused element (on a busy machine it can
            # even pause before it starts). Judge it once it has stopped, giving it a few chances before calling it off screen.
            from .waits import settled
            for _try in range(3):
                settled(page)
                a = page.evaluate("__GREMLIN.active()")
                if not a or a["inView"]:
                    break
                page.wait_for_timeout(120)
        seq.append(a)
    names = [a["name"] if a else None for a in seq]
    uids = [a["uid"] if a else None for a in seq]
    uniq = [n for n in dict.fromkeys(uids) if n]
    for i in range(2, len(uids)):
        if uids[i] and uids[i] == uids[i - 1] == uids[i - 2]:
            out.append(["focus-stuck", names[i]])
            break
    if nfocus > 6 and len(uniq) < 3:
        out.append(["focus-trap-small", f"{len(uniq)} unique of {nfocus} focusable"])
    seen = set()
    for a in seq:
        if not a or a["uid"] in seen:
            continue
        seen.add(a["uid"])
        if not a["ring"]:
            out.append(["focus-no-ring", a["name"]])
        if not a["inView"]:
            out.append(["focus-offscreen", a["name"]])
    return out[:12], len(uniq), nfocus
