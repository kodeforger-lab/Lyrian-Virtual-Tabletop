"""Records the data behind the App Preview artifact.

Starts the REAL server on a temp data directory, seeds one small story (a GM, three players, three tables, characters, a pending level-up,
an invitation, a support ticket, ...), then opens the REAL front end in Chrome once for each person and visits every page they can reach.
Every GET /api/... answer the server gives is written to prototype/app/tape.json. The preview replays that tape, so the pages it shows are the
pages the app shows. Writes (saving a character, levelling up, readying) are done in the browser by prototype/app/app-mock.js.

    python3 prototype/app/record.py            (npm run proto:record)
"""
import json, sys, hashlib, re, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests" / "e2e"))
from lib.server import AppServer          # noqa: E402
from lib.browser import Chrome            # noqa: E402
from lib.auth import sign_in              # noqa: E402

OUT = Path(__file__).resolve().parent / "tape.json"
ENV = {"LYRIANVTT_DEV_AUTH": "1", "LYRIANVTT_RATE_LIMIT": "off", "LVTT_RATE_LIMIT": "off"}
MAIN = {"Power": 5, "Focus": 4, "Agility": 4, "Toughness": 3}
SUB = {"Fitness": 5, "Cunning": 4, "Reason": 3, "Awareness": 2, "Presence": 1}
FAILS = []
STATIC = re.compile(r"^/api/(reference/|compendium|rulebook|pages/[a-z]+$|search\?)")   # same for everybody and never changed by a write; everything else is kept per person


class P:
    """One signed-in person talking to the real API."""
    def __init__(self, srv, name):
        self.srv, self.name = srv, name
        self.sid, self.me = sign_in(srv, name)

    def call(self, method, path, body=None, ok=True):
        st, _, data = self.srv.request(method, path, body=body, cookie=f"lvtt_sid={self.sid}")
        if ok and st >= 300:
            FAILS.append(f"{self.name} {method} {path} -> {st} {str(data)[:160]}")
        return data


def build(cls, name, level=2, ancestry=""):
    return {"v": 1, "game": "lyrian", "race": "Human", "ancestry": ancestry, "house2": "", "hybrid": "", "base": "", "hb": {"main": "Toughness", "sub": "Fitness"},
            "main": MAIN, "sub": SUB, "bt": [], "btPicks": {}, "classes": [{"name": cls, "level": level, "picks": [], "soul": "", "picksDone": True}],
            "interlude": {"job": 0, "train": 0, "other": 0}, "skills": {}, "xp": {}, "eq": [], "name": name, "gender": "", "override": False}


def seed(srv):
    mara, dev, ilya, bram, tess = (P(srv, n) for n in ("Mara", "Dev", "Ilya", "Bram", "Tess"))
    ref = ilya.call("GET", "/api/reference/builder")["data"]
    t1 = [c["name"] for c in ref["classes"] if c["tier"] == 1 and not c.get("req")]
    # tables
    g1 = mara.call("POST", "/api/games", {"name": "Marsh Crossing"})["game"]["id"]
    mara.call("PATCH", f"/api/games/{g1}", {"vis": "public", "open": True, "max": 5, "spectate": "request", "description": "A river-delta campaign for new heroes. Fridays, relaxed pace.", "settings": {"approve": True}})
    g2 = mara.call("POST", "/api/games", {"name": "Ember Coast"})["game"]["id"]
    mara.call("PATCH", f"/api/games/{g2}", {"vis": "public", "open": True, "max": 4, "spectate": "open", "description": "One-shots on the coast. Level up whenever you earn it.", "settings": {"approve": False}})
    g3 = dev.call("POST", "/api/games", {"name": "Lantern Hollow"})["game"]["id"]
    dev.call("PATCH", f"/api/games/{g3}", {"vis": "public", "open": True, "max": 6, "spectate": "request", "description": "Looking for a few more players. New to Lyrian is welcome."})
    # characters and seats
    seats = {}
    for who, cls, nm, g in ((ilya, t1[0], "Misen Tenga", g1), (bram, t1[1 % len(t1)], "Rook", g1), (tess, t1[2 % len(t1)], "Kestrel", g1)):
        who.call("POST", f"/api/games/{g}/join", {})
        c = who.call("POST", "/api/characters/build", {"build": build(cls, nm)})["character"]
        who.call("PUT", f"/api/games/{g}/me/character", {"characterId": c["id"], "saveMode": "new"})
        seats[nm] = (who, c["id"], cls)
    # a second, older sheet for Ilya and a table he is only watching
    ilya.call("POST", "/api/dev/sample-character", {}, ok=False)
    ilya.call("POST", f"/api/games/{g3}/spectate", {}, ok=False)
    ilya.call("PUT", f"/api/games/{g1}/me/ready", {"ready": True})
    # grants, a pending level-up, a sheet that runs ahead of its grants
    for nm, exp, ip in (("Misen Tenga", 400, 3), ("Rook", 200, 1), ("Kestrel", 100, 0)):
        mara.call("POST", f"/api/games/{g1}/awards", {"characterId": seats[nm][1], "exp": exp, "ip": ip, "note": "Session 2"})
    who, cid, cls = seats["Rook"]
    nxt = build(cls, "Rook", 3)
    who.call("POST", f"/api/games/{g1}/me/level-up", {"build": nxt})
    rq = (mara.call("GET", f"/api/games/{g1}/level-requests") or {}).get("requests") or []
    payloads = {q["id"]: {"kind": "build", "build": nxt, "userId": who.me["id"]} for q in rq}
    who, cid, cls = seats["Kestrel"]
    who.call("PATCH", f"/api/characters/{cid}", {"exp": 420})
    # table content
    mara.call("PUT", f"/api/games/{g1}/session-zero", {"topics": {"Graphic violence": "ask", "Spiders": "off"}}, ok=False)
    mara.call("PUT", f"/api/games/{g1}/prep", {"scenes": True, "loot": True}, ok=False)
    mara.call("POST", f"/api/games/{g1}/recaps", {"n": 1, "text": "The party reached the marsh crossing and met the ferryman."})
    mara.call("POST", f"/api/games/{g1}/board", {"text": "Welcome to Marsh Crossing. Say hello and pick your character before Friday."})
    ilya.call("POST", f"/api/games/{g1}/board", {"text": "Misen is ready. I will bring rope."})
    mara.call("POST", f"/api/games/{g1}/polls", {"title": "Which Friday works for session 3?", "options": ["Nov 28", "Dec 5", "Dec 12"]})
    mara.call("POST", f"/api/games/{g1}/handouts", {"title": "The ferryman's note", "text": "Come before the tide turns."})
    mara.call("POST", f"/api/games/{g1}/events", {"title": "Session 3", "startsAt": "2026-12-05T01:00:00.000Z"}, ok=False)
    ilya.call("PUT", f"/api/games/{g1}/journal/me", {"text": "Rook owes me a favour. The ferryman knew my name."}, ok=False)
    # people
    ilya.call("POST", "/api/friends/requests", {"userId": tess.me["id"]})
    tess.call("POST", f"/api/friends/requests/{(tess.call('GET', '/api/friends').get('incoming') or [{}])[0].get('id', 'x')}/accept", {}, ok=False)
    bram.call("POST", "/api/friends/requests", {"userId": ilya.me["id"]})
    mara.call("POST", "/api/invitations", {"gameId": g2, "toUserId": ilya.me["id"]})
    tess.call("POST", "/api/lfg", {"kind": "Looking for a game", "text": "New to Lyrian, free on weekends."})
    ilya.call("POST", "/api/support", {"kind": "Question", "text": "How do I move my character to another table?"})
    bram.call("POST", "/api/reports", {"type": "Bug", "about": "Level-up page", "text": "The Review step lost my skill choices once."})
    return dict(mara=mara, dev=dev, ilya=ilya, bram=bram, tess=tess, g1=g1, g2=g2, g3=g3, seats=seats, payloads=payloads)


def routes(S, who):
    g1, g2, g3 = S["g1"], S["g2"], S["g3"]
    common = ["home", "games", "rulebook", "compendium", "help", "signin", "search?q=ember", "search?q=class"]
    if who == "guest":
        return common + [f"room/{g1}", f"room/{g3}", "create"]
    base = common + ["account", "friends", "homebrew", "characters", "create"]
    if who == "ilya":
        return base + [f"room/{g1}", f"room/{g2}", f"room/{g3}", f"levelup/{g1}", "@sheets", "@invite"]
    if who == "mara":
        return base + [f"room/{g1}", f"room/{g2}", f"setup/{g1}", f"setup/{g2}", "@sheets", "@seatsheets", "staff"] + [f"staff/{t}" for t in ("reports", "support", "submissions", "alerts", "accounts", "editor", "icons", "content", "rollouts", "history", "banner", "connections", "roster", "audit")]
    if who == "dev":
        return base + [f"room/{g3}", f"setup/{g3}", "staff"] + [f"staff/{t}" for t in ("reports", "support", "submissions", "alerts", "accounts", "roster")]
    return base


def crawl(srv, chrome, S, name, who):
    tape = {}
    ctx = chrome.context(1440, 900)
    if who != "guest":
        ctx.add_cookies([{"name": "lvtt_sid", "value": S[who].sid, "url": srv.url, "httpOnly": True, "sameSite": "Lax"}])
    ctx.add_init_script("try{localStorage.setItem('lvtt_cookie_ok','1');localStorage.setItem('lyrianvtt_cookie','1')}catch(e){}")
    pg = ctx.new_page()

    def on_resp(r):
        u = r.url
        if "/api/" not in u or r.request.method != "GET":
            return
        key = u[len(srv.url):]
        key = key[:-1] if key.endswith("?") else key
        try:
            body = r.json()
        except Exception:
            return
        tape[key] = {"s": r.status, "b": body}
    pg.on("response", on_resp)
    visited = []

    def visit(route):
        pg.goto(f"{srv.url}/#/{route}")
        try:
            pg.wait_for_load_state("networkidle", timeout=6000)
        except Exception:
            pass
        pg.wait_for_timeout(350)
        visited.append(route)

    pg.goto(f"{srv.url}/#/home")
    pg.wait_for_timeout(600)
    for r in routes(S, who):
        if r == "@sheets":
            ids = [c["id"] for c in (tape.get("/api/characters", {}).get("b", {}).get("characters", []))]
            for cid in ids:
                visit(f"sheet/{cid}")
            continue
        if r == "@seatsheets":
            for cid in S["seats"].values():
                visit(f"sheet/{cid[1]}")
            continue
        if r == "@invite":
            code = S["mara"].call("GET", f"/api/games/{S['g1']}/invite", ok=False) or {}
            c = code.get("code") or code.get("invite", {}).get("code")
            if c:
                visit(f"invite/{c}")
            continue
        visit(r)
    # rulebook sections
    rb = tape.get("/api/rulebook", {}).get("b", {})
    for s in (rb.get("sections") or rb.get("rulebook") or [])[:3]:
        k = s.get("key") or s.get("id")
        if k:
            visit(f"rulebook/{k}")
    ctx.close()
    print(f"  {name}: {len(visited)} pages, {len(tape)} answers")
    return tape


def main():
    with AppServer(env=ENV) as srv, Chrome() as chrome:
        S = seed(srv)
        if FAILS:
            print("seed problems:\n  " + "\n  ".join(FAILS))
        # staff roster check
        who = {"guest": "guest", "player": "ilya", "gm": "mara", "mod": "dev"}
        per = {name: crawl(srv, chrome, S, name, w) for name, w in who.items()}
        # keep answers that are identical for everyone once
        keys = set().union(*[set(t) for t in per.values()])
        shared, own = {}, {n: {} for n in per}
        for k in sorted(keys):
            vals = {n: per[n][k] for n in per if k in per[n]}
            blobs = {json.dumps(x, sort_keys=True) for x in vals.values()}
            if len(vals) >= 2 and len(blobs) == 1 and STATIC.match(k):
                shared[k] = next(iter(vals.values()))
            else:
                for n, x in vals.items():
                    own[n][k] = x
        ids = {"g1": S["g1"], "g2": S["g2"], "g3": S["g3"], "chars": {n: v[1] for n, v in S["seats"].items()},
               "users": {n: S[n].me for n in ("mara", "dev", "ilya", "bram", "tess")}, "reqs": S["payloads"]}
        tape = {"recorded": time.strftime("%Y-%m-%d %H:%M"), "ids": ids, "shared": shared, "personas": own}
        OUT.write_text(json.dumps(tape, separators=(",", ":")))
        print(f"tape: {len(shared)} shared + {sum(len(v) for v in own.values())} per-person answers, {OUT.stat().st_size // 1024} KB -> {OUT}")


if __name__ == "__main__":
    main()
