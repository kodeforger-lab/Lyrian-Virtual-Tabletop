#!/usr/bin/env python3
"""Layout + a11y + console/network audit of the REAL app. 4 auth states x 5 viewports x every route.
Routes = static list + links discovered from the rendered pages (a[href^="#/"]) + staff tabs (data-testid=staff-tab-*).
Usage: python3 tests/e2e/audit.py [--state guest] [--route games] [--vp 390x844] [--notab] [--out name]
Output: tests/e2e/out/audit_<name>.json; prints digest; exit 1 when any finding of a gating kind exists."""
import sys, json, re, argparse
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from lib.server import AppServer, ServerMissing
from lib.browser import Chrome, Gate, VIEWPORTS
from lib.engine import audit_page, summarize, save_json
from lib.auth import context_for, STATES, sign_in, unique

OUT = Path(__file__).resolve().parent / "out"
DEV_ENV = {"LYRIANVTT_DEV_AUTH": "1", "LYRIANVTT_RATE_LIMIT": "off", "LVTT_RATE_LIMIT": "off"}
STATIC_ROUTES = ["home", "games", "rulebook", "compendium", "help", "signin", "search?q=wolf", "characters", "create", "homebrew", "friends", "account", "staff", "nope-not-a-route"]
GUEST_OPEN = {"home", "games", "rulebook", "compendium", "help", "signin", "search?q=wolf", "nope-not-a-route"}
GATING = {"page-hscroll", "view-hscroll", "offscreen-x", "overlap-interactive", "obscured-interactive", "console-error", "pageerror", "request-failed", "external-request", "field-no-label", "control-no-name", "duplicate-id", "img-no-alt", "no-html-lang", "no-title", "audit-exception", "blank-page"}
HOOKS = ["page-title"]


def cookie_dismiss(pg):
    for sel in ['[data-testid="cookie-accept"]', '#cookie button']:
        try:
            pg.click(sel, timeout=500)
            return
        except Exception:
            pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--state"); ap.add_argument("--route"); ap.add_argument("--vp"); ap.add_argument("--notab", action="store_true"); ap.add_argument("--out", default="app"); ap.add_argument("--touch", action="store_true")
    a = ap.parse_args()
    vps = [tuple(map(int, a.vp.split("x")))] if a.vp else VIEWPORTS
    res = {}
    meta = {"titles": {}, "routes": {}}
    try:
        srv = AppServer(env=DEV_ENV).start()
    except ServerMissing as e:
        print("SKIP:", e); return 0
    try:
        # fixtures so parameterised routes have real ids
        sid_u, me_u = sign_in(srv, unique("qa-fixture"))
        ck = f"lvtt_sid={sid_u}"
        _, _, g = srv.post("/api/games", {"name": "Audit table"}, cookie=ck)
        _, _, c = srv.post("/api/characters", {"name": "Audit hero"}, cookie=ck)
        gid = (g.get("game") or {}).get("id"); cid = (c.get("character") or {}).get("id")
        extra = [f"room/{gid}", f"setup/{gid}", f"sheet/{cid}", "invite/NOSUCHCODE"] if gid and cid else []
        with Chrome() as ch:
            for state in STATES:
                if a.state and state != a.state:
                    continue
                for (w, h) in vps:
                    ctx, sid, me = context_for(ch, srv, state, w, h, **({'has_touch': True, 'is_mobile': True} if a.touch else {}))
                    if state == "user" and gid:
                        # the audit user must own the fixtures to see room/setup/sheet
                        _, _, g2 = srv.post("/api/games", {"name": "Audit table u"}, cookie=f"lvtt_sid={sid}")
                        _, _, c2 = srv.post("/api/characters", {"name": "Audit hero u"}, cookie=f"lvtt_sid={sid}")
                        e_gid = (g2.get("game") or {}).get("id"); e_cid = (c2.get("character") or {}).get("id")
                        routes_extra = [f"room/{e_gid}", f"setup/{e_gid}", f"sheet/{e_cid}", "invite/NOSUCHCODE"]
                    elif state.startswith("staff") and gid:
                        routes_extra = [f"room/{gid}", f"sheet/{cid}", "invite/NOSUCHCODE"]
                    else:
                        routes_extra = ["invite/NOSUCHCODE"] + ([f"room/{gid}"] if gid else [])
                    pg = ctx.new_page()
                    gate = Gate(pg, srv.url)
                    pg.goto(f"{srv.url}/#/home")
                    pg.wait_for_load_state("networkidle")
                    discovered = pg.evaluate("[...new Set([...document.querySelectorAll('a[href^=\"#/\"]')].map(a=>a.getAttribute('href').slice(2)))]")
                    cookie_dismiss(pg)
                    routes = list(dict.fromkeys(STATIC_ROUTES + routes_extra + [d for d in discovered if not d.startswith("room/") and not d.startswith("sheet/")][:30]))
                    # one pass with the cookie notice visible would need a fresh context; covered by the cookie flow test.
                    staff_tabs = []
                    for rt in list(routes):
                        if a.route and a.route not in rt:
                            continue
                        if state == "guest" and rt not in GUEST_OPEN and not rt.startswith("invite/") and not rt.startswith("room/"):
                            pass  # guests still hit member routes: must show the sign-in gate, so audit them too
                        key = f"{state} {w}x{h} {rt}"
                        try:
                            gate.clear()
                            pg.goto(f"{srv.url}/#/{rt}")
                            pg.wait_for_load_state("networkidle")
                            pg.wait_for_timeout(150)
                            try:   # a page still filling in (the builder shows a short placeholder for ~100 ms) is not a blank page
                                pg.wait_for_function("() => ((document.querySelector('#view')||document.body).innerText.trim().length >= 20)", timeout=3000)
                            except Exception:
                                pass
                            info = pg.evaluate("({t:document.title,len:(document.querySelector('#view')||document.body).innerText.trim().length,url:location.hash})")
                            meta["titles"].setdefault(rt, set()).add(info["t"])
                            r = audit_page(pg, gate, tab=not a.notab)
                            if info["len"] < 20:
                                r.append(["blank-page", f"{info['len']} chars of text in #view"])
                            if rt.startswith("staff") and state.startswith("staff"):
                                for t in pg.evaluate("[...document.querySelectorAll('[data-testid^=\"staff-tab-\"]')].map(x=>x.getAttribute('data-testid').slice(11))"):
                                    if t not in staff_tabs:
                                        staff_tabs.append(t)
                        except Exception as e:
                            r = [["audit-exception", str(e)[:200]]]
                        if r:
                            res[key] = r
                    for t in staff_tabs:
                        if a.route and a.route not in "staff":
                            continue
                        key = f"{state} {w}x{h} staff/{t}"
                        try:
                            gate.clear()
                            pg.goto(f"{srv.url}/#/staff/{t}")
                            pg.wait_for_load_state("networkidle")
                            r = audit_page(pg, gate, tab=False)
                        except Exception as e:
                            r = [["audit-exception", str(e)[:200]]]
                        if r:
                            res[key] = r
                    ctx.close()
    except Exception:
        print("AUDIT ABORTED. server alive:", srv.proc.poll() is None, "exit code:", srv.proc.poll())
        print("---- server log tail ----\n" + srv.log_tail(40))
        raise
    finally:
        log_tail = srv.log_tail(30)
        srv.stop()
    save_json(OUT / f"audit_{a.out}.json", {"findings": res, "titles": {k: sorted(v) for k, v in meta["titles"].items()}, "server_log_tail": log_tail})
    c, where = summarize(res)
    for kind, n in c.most_common():
        print(f"{n:5d}  {kind:26s} e.g. {where[kind][0]}  | {len(where[kind])} page-states")
    print("distinct titles per route:", {k: len(v) for k, v in meta["titles"].items()})
    return 1 if any(k in GATING for k in c) else 0


if __name__ == "__main__":
    sys.exit(main())
