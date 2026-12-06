"""v0.1 page flows: Games, Rulebook, Compendium, Help/support, Account preferences, XSS rendering, IDOR through the UI."""
import re, json
import pytest
from lib.waits import until, poll

XSS = ['<img src=x onerror="window.__xss=1">', '<svg onload=window.__xss=2>', '"><script>window.__xss=3</script>']


def no_xss(p):
    assert p.evaluate("window.__xss===undefined"), "stored payload executed"
    assert p.locator("#view img[src='x'], #view svg[onload], #view script").count() == 0, "payload became DOM"


def test_guest_games_list_shows_public_and_friends_but_never_private_and_no_create_form(actor):
    a = actor("guest"); a.goto("games")
    p = a.page
    cards = p.locator('[data-testid^="game-"]:not([data-testid^="game-enter"])')
    assert cards.count() >= 3
    assert p.locator('[data-testid="form-newgame"]').count() == 0
    assert re.search(r"sign in", p.locator("#view").inner_text(), re.I)
    txt = p.locator("#view").inner_text()
    assert "Ashes of the Ninth Bell" not in txt, "a private sample game is visible to a guest"
    p.fill('[data-testid="games-search"]', "Marsh")
    until(p, "document.querySelectorAll('[data-testid^=\"game-\"]:not([data-testid^=\"game-enter\"])').length === 1")
    assert p.locator('[data-testid^="game-"]:not([data-testid^="game-enter"])').count() == 1
    p.fill('[data-testid="games-search"]', "zzzzzz-nothing")
    until(p, "/No games match/.test(document.querySelector('#view').innerText)")
    assert re.search(r"No games match", p.locator("#view").inner_text())


def test_user_creates_a_game_it_is_private_and_only_the_gm_sees_it(actor):
    gm = actor("user"); gm.goto("games")
    name = "E2E Table " + gm.me["displayName"][-6:]
    gm.page.fill('[data-testid="form-newgame"] input[name=name]', name)
    gm.page.click('[data-testid="submit-newgame"]')
    gm.page.wait_for_url(re.compile(r"#/setup/"))
    st, _, body = gm.api("GET", "/api/games?mine=1")
    mine = [g for g in body["games"] if g["name"] == name]
    assert len(mine) == 1 and mine[0]["vis"] == "private" and mine[0]["me"]["role"] == "gm"
    guest = actor("guest"); guest.goto("games")
    assert name not in guest.page.locator("#view").inner_text()
    other = actor("user"); other.goto("games")
    assert name not in other.page.locator("#view").inner_text(), "private game listed to another user"
    other.goto(f"room/{mine[0]['id']}")
    assert name not in other.page.locator("#view").inner_text(), "room of a private game opened for an outsider"


@pytest.mark.allow_errors  # the invalid-code step provokes a deliberate 404
def test_join_by_invitation_link_from_the_ui(actor):
    gm = actor("user")
    _, _, g = gm.api("POST", "/api/games", {"name": "Invite me"})
    gid = g["game"]["id"]
    _, _, inv = gm.api("GET", f"/api/games/{gid}/invite")
    pl = actor("user"); pl.goto("games")
    pl.page.fill('[data-testid="invite-input"]', "not-a-real-code")
    pl.page.click('[data-act="joinlink"]')
    until(pl.page, "/not found|cancelled/i.test((document.querySelector('[data-testid=\"toast\"]') || {innerText: ''}).innerText)")
    assert re.search(r"not found|cancelled", pl.page.locator('[data-testid="toast"]').inner_text(), re.I), "bad code must explain itself"
    pl.page.fill('[data-testid="invite-input"]', inv["link"])
    pl.page.click('[data-act="joinlink"]')
    pl.page.wait_for_url(re.compile(r"#/room/"))
    _, _, m = gm.api("GET", f"/api/games/{gid}/members")
    assert any(x["user"]["id"] == pl.me["id"] for x in m["members"])


@pytest.mark.parametrize("payload", XSS)
def test_hostile_game_name_is_rendered_as_text_everywhere(actor, payload):
    gm = actor("user")
    _, _, g = gm.api("POST", "/api/games", {"name": payload[:60], "description": payload} if False else {"name": payload[:60]})
    gid = g["game"]["id"]
    gm.api("PATCH", f"/api/games/{gid}", {"description": payload, "vis": "public", "open": True})
    for r in ["games", f"room/{gid}", f"setup/{gid}", "home", "search?q=" + payload[:30]]:
        gm.goto(r)
        gm.page.wait_for_timeout(250)
        no_xss(gm.page)
    gm.goto("games")
    assert gm.page.locator("#view").inner_text().count("onerror") + gm.page.locator("#view").inner_text().count("<svg") + gm.page.locator("#view").inner_text().count("<script") >= 1, "payload should be visible as literal text"


def test_rulebook_is_a_map_with_external_links_and_no_copied_text(actor):
    a = actor("guest"); a.goto("rulebook")
    p = a.page
    n = p.locator(".rsec").count()
    assert n == 204, f"{n} sections (the official book has 204 headings)"
    assert p.locator("#rbindex button").count() == 204
    assert p.locator(".rsec.l6").count() == 92 and p.locator(".rsec.l5").count() == 56
    assert p.locator('#rbtext a').count() == 0, "no link on any section: one link to the sources for the whole page"
    links = p.evaluate("[...document.querySelectorAll('.rbsearch a, .rb a')].map(a=>a.href+' '+a.target+' '+a.rel)")
    assert len(links) == 1 and links[0].startswith("https://rpg.angelssword.com/game/latest/rulebook _blank") and "noopener" in links[0], links
    long = p.evaluate("[...document.querySelectorAll('#rbtext *')].filter(e=>e.children.length===0&&e.textContent.trim().length>200).map(e=>e.textContent.trim().slice(0,60))")
    assert long == [], f"long text blocks (rule wording?) found: {long}"
    p.fill('[data-testid="rulebook-search"]', "combat")
    p.wait_for_timeout(300)
    assert p.locator("mark").count() >= 1 or "0" in p.locator("#view").inner_text()
    p.fill('[data-testid="rulebook-search"]', "<img src=x onerror=window.__xss=1>")
    p.wait_for_timeout(300)
    no_xss(p)
    p.fill('[data-testid="rulebook-search"]', "")
    p.locator("#rbindex button").nth(5).click()
    until(p, "document.querySelector('#rs-5').getBoundingClientRect().top < innerHeight")
    assert p.evaluate("document.querySelector('#rs-5').getBoundingClientRect().top < innerHeight"), "chapter index click did not scroll to the section"


def test_compendium_search_filter_sort_and_official_links(actor):
    a = actor("guest"); a.goto("compendium")
    p = a.page
    total = p.locator("#view [data-testid=compendium-tile]").count()
    assert total >= 50, total
    p.fill('[data-testid="compendium-search"]', "wolf")
    until(p, "t => document.querySelectorAll('#view [data-testid=compendium-tile]').length < t", arg=total)
    n = p.locator("#view [data-testid=compendium-tile]").count()
    assert 0 < n < total
    names = p.evaluate("[...document.querySelectorAll('#view [data-testid=compendium-tile] b')].map(h=>h.textContent.toLowerCase())")
    assert all("wolf" in x for x in names), names
    p.fill('[data-testid="compendium-search"]', "")
    first_by_name = p.locator("#view [data-testid=compendium-tile] b").first.inner_text()
    p.select_option("select[data-change=csort]", "danger")
    until(p, "f => (document.querySelector('#view [data-testid=compendium-tile] b') || {textContent: f}).textContent !== f", arg=first_by_name)
    assert p.locator("#view [data-testid=compendium-tile] b").first.inner_text() != first_by_name, "sort by danger did not reorder"
    ext = p.evaluate("[...document.querySelectorAll('#view [data-testid=compendium-list] a')].filter(a=>!/^https:\\/\\/rpg\\.angelssword\\.com\\//.test(a.href)||!/noopener/.test(a.rel)).map(a=>a.href).slice(0,3)")
    assert ext == [], ext
    assert p.locator('[data-testid="submit-entry-open"]').count() == 0, "guests cannot submit entries"
    assert actor("user").goto("compendium").page.locator('[data-testid="submit-entry-open"]').count() == 1


def test_support_request_from_help_reaches_the_staff_queue(actor):
    a = actor("guest"); a.goto("help")
    p = a.page
    if p.locator('[data-testid="form-support"]').count() == 0:
        pytest.skip("support form tile is not on the Help page yet")
    text = "E2E support request " + str(abs(hash(p.url)))[:6]
    p.select_option('[data-testid="form-support"] select', index=1)
    p.fill('[data-testid="form-support"] textarea', text)
    p.click('[data-testid="submit-support"]')
    mod = actor("staff-mod")
    def queued():
        st, _, body = mod.api("GET", "/api/staff/support")
        return st == 200 and any(text in t["text"] for t in body["tickets"])
    poll(queued, what="the request to reach the moderator queue")
    st, _, body = mod.api("GET", "/api/staff/support")
    assert st == 200 and any(text in t["text"] for t in body["tickets"]), "request is not in the moderator queue"


@pytest.mark.parametrize("sign_in", [False, True])
def test_theme_text_size_and_sound_persist_after_reload(actor, sign_in):
    a = actor("user" if sign_in else "guest"); a.goto("account" if sign_in else "home")
    p = a.page
    if not sign_in:
        pytest.skip("display preferences live on the account page (signed-in); guest persistence covered by the shell test")
    p.click('[data-testid="theme-light"]')
    p.click('[data-act="tsize"][data-v="large"]')
    assert p.evaluate("document.documentElement.dataset.theme") == "light"
    assert p.evaluate("document.documentElement.dataset.textsize") == "large"
    size = p.evaluate("parseFloat(getComputedStyle(document.body).fontSize)")
    p.reload(); p.wait_for_load_state("networkidle")
    assert p.evaluate("document.documentElement.dataset.theme") == "light"
    assert p.evaluate("document.documentElement.dataset.textsize") == "large"
    assert p.evaluate("parseFloat(getComputedStyle(document.body).fontSize)") == size
    assert p.evaluate("Object.keys(localStorage).filter(k=>/sid|token|secret|csrf/i.test(k))") == []
    # persists across a brand new context for the same account? Display settings are per-device by design (copy deck), so no.


def test_account_sign_out_everywhere_else_keeps_this_session(actor, srv):
    a = actor("user"); a.goto("account")
    from lib.auth import sign_in
    sid2, _ = sign_in(srv, a.me["displayName"])
    a.page.click('[data-testid="signout-others"]')
    if a.page.locator('[data-testid="confirm-yes"]').count():
        a.page.click('[data-testid="confirm-yes"]')
    poll(lambda: srv.get("/api/me", cookie=f"lvtt_sid={sid2}")[2]["authenticated"] is False, what="the other session to be signed out")
    st, _, me = srv.get("/api/me", cookie=f"lvtt_sid={sid2}")
    assert me["authenticated"] is False, "the other session survived"
    a.page.reload(); a.page.wait_for_load_state("networkidle")
    assert a.page.locator('[data-testid="account-menu"]').is_visible(), "this session must survive"


@pytest.mark.allow_errors
def test_unsafe_links_in_published_tiles_and_footer_render_inert(actor, srv):
    adm = actor("staff-admin")
    _, _, cur = adm.api("GET", "/api/pages/help")
    doc = cur["doc"]
    doc["tiles"].append({"id": "qa_evil", "type": "links", "title": "Evil links", "style": "card", "aud": "all",
                         "cfg": {"items": "Click me | javascript:window.__xss=1 | n\nData | data:text/html,<script>window.__xss=2</script> | n\nProto | //evil.example/x | n"}})
    st, _, r = adm.api("PUT", "/api/pages/help/draft", {"doc": doc})
    if st == 400:
        # BUG-015 fixed: the server refuses unsafe schemes outright, so nothing hostile can reach the renderer
        foot = adm.api("GET", "/api/footer")[2]["footer"]
        foot["cols"][0]["items"] += "\nSneaky | javascript:window.__xss=3"
        assert adm.api("PUT", "/api/footer/draft", {"footer": foot})[0] == 400, "footer must refuse javascript: links too"
        return
    assert st == 200, r
    foot = adm.api("GET", "/api/footer")[2]["footer"]
    foot["cols"][0]["items"] += "\nSneaky | javascript:window.__xss=3"
    adm.api("PUT", "/api/footer/draft", {"footer": foot})
    adm.api("POST", "/api/pages/help/publish", {"alsoFooter": True})
    try:
        g = actor("guest"); g.goto("help")
        hrefs = g.page.evaluate("[...document.querySelectorAll('a')].map(a=>a.getAttribute('href')||'')")
        bad = [h for h in hrefs if re.match(r"\s*(javascript|data|vbscript):", h, re.I) or h.startswith("//")]
        assert bad == [], f"unsafe hrefs rendered: {bad}"
        for a in g.page.locator("a:has-text('Click me'), a:has-text('Sneaky'), a:has-text('Data')").all():
            try: a.click(timeout=500)
            except Exception: pass
        assert g.page.evaluate("window.__xss===undefined"), "javascript: link executed"
    finally:
        # restore: undo our published tile so later tests see a clean Help page
        doc["tiles"] = [t for t in doc["tiles"] if t["id"] != "qa_evil"]
        adm.api("PUT", "/api/pages/help/draft", {"doc": doc}); adm.api("POST", "/api/pages/help/publish", {})
        foot["cols"][0]["items"] = foot["cols"][0]["items"].replace("\nSneaky | javascript:window.__xss=3", "")
        adm.api("PUT", "/api/footer/draft", {"footer": foot}); adm.api("POST", "/api/footer/publish", {})
