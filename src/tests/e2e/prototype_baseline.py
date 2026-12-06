#!/usr/bin/env python3
"""Baseline audit of docs/prototype-site.html (file://). Prototype state is driven through its global `S` and render().
States: guest, user, staff-admin, staff-moderator. 5 viewports. Pages from the prototype's PAGES list + search.
Output: tests/e2e/out/prototype_site_audit.json and a printed digest. Exit code 0 always (this is a baseline, not a gate)."""
import sys, json
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from lib.browser import Chrome, Gate, VIEWPORTS
from lib.engine import audit_page, summarize, save_json

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent / "out"
SITE = "file://" + str(ROOT / "docs" / "prototype-site.html")
PAGES = ["home", "games", "room", "setup", "characters", "sheet", "create", "rulebook", "compendium", "friends", "account", "staff", "homebrew", "help"]
GUEST_OK = {"home", "games", "rulebook", "compendium", "help"}
STATES = {
    "guest": "S.in=false;S.staff=false;",
    "user": "S.in=true;S.staff=false;",
    "staff-admin": "S.in=true;S.staff=true;S.srole='admin';",
    "staff-mod": "S.in=true;S.staff=true;S.srole='mod';",
}


def main(only_state=None, only_page=None, vps=None, tab=True):
    res, errs = {}, {}
    with Chrome() as ch:
        for state, js in STATES.items():
            if only_state and state != only_state:
                continue
            for (w, h) in (vps or VIEWPORTS):
                ctx = ch.context(w, h)
                pg = ctx.new_page()
                gate = Gate(pg)
                pg.route("**/*", lambda r: r.abort() if r.request.url.startswith("http") else r.continue_())
                pg.goto(SITE + "#home")
                try:
                    pg.click('[data-act="cookie"]', timeout=800)
                except Exception:
                    pass
                pg.evaluate(js + "render();document.getElementById('foot').style.display='none'")  # #foot is prototype scaffolding (role/staff switches), not product UI
                gate.clear()  # the font abort on first load is reported once per run below
                for k in PAGES:
                    if state == "guest" and k not in GUEST_OK:
                        continue
                    if only_page and k != only_page:
                        continue
                    try:
                        pg.evaluate(f"location.hash='#{k}'")
                        r = audit_page(pg, gate, tab=tab)
                    except Exception as e:
                        r = [["audit-exception", str(e)[:160]]]
                    if r:
                        res[f"{state} {w}x{h} {k}"] = r
                ctx.close()
    # one more load purely to record the external-request behaviour of a fresh load
    with Chrome() as ch:
        ctx = ch.context(1440, 900)
        pg = ctx.new_page()
        g = Gate(pg)
        pg.route("**/*", lambda r: r.abort() if r.request.url.startswith("http") else r.continue_())
        pg.goto(SITE)
        pg.wait_for_timeout(300)
        ext = list(g.external)
        ctx.close()
    save_json(OUT / "prototype_site_audit.json", {"findings": res, "external_requests_on_load": ext})
    c, where = summarize(res)
    print("external requests on fresh load:", ext)
    for kind, n in c.most_common():
        print(f"{n:5d}  {kind:28s} e.g. {where[kind][0]}  | {len(where[kind])} page-states")
    return res, ext


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--state"); ap.add_argument("--page"); ap.add_argument("--notab", action="store_true")
    a = ap.parse_args()
    main(a.state, a.page, tab=not a.notab)
