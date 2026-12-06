"""v0.2.13: the big read-only lists are compressed and revalidated. Checked in a real browser: the pages still work with gzip on,
and a repeat visit gets "unchanged" (304) instead of the whole list."""


def _watch(page):
    seen = []
    # Chrome hands the page a revalidated answer as a 200, so what shows that it was revalidated is the If-None-Match it sent.
    page.on("response", lambda r: seen.append((r.status, r.url.split("?")[0].split("/api/")[-1], r.headers.get("content-encoding"), r.request.all_headers().get("if-none-match"), r.headers.get("etag"))) if "/api/" in r.url else None)
    return seen


def test_builder_reference_is_compressed_then_unchanged_on_a_repeat_visit(actor):
    a = actor("user")
    seen = _watch(a.page)
    a.goto("create")
    a.page.wait_for_selector('[data-testid="builder"]')
    first = [s for s in seen if s[1] == "reference/builder"]
    assert first and first[0][0] == 200 and first[0][2] == "gzip" and first[0][4].endswith('-gzip"'), first
    assert first[0][3] is None, "nothing to validate on the first visit"
    seen.clear()
    a.page.reload()
    a.page.wait_for_selector('[data-testid="builder"]')
    again = [s for s in seen if s[1] == "reference/builder"]
    assert again and again[0][3] == first[0][4], f"a repeat visit should ask 'has it changed since this ETag?': {again}"
    assert again[0][0] in (200, 304) and again[0][4] == first[0][4], "and the list is the same one"
    # and the page really drew from it
    assert a.page.locator('[data-testid="game-lyrian"]').count() == 1


def test_compendium_search_still_works_through_revalidation(actor):
    a = actor("guest")
    a.goto("compendium")
    total = a.page.locator("#view [data-testid=compendium-tile]").count()
    assert total >= 50
    a.page.reload()
    a.page.wait_for_selector("#view [data-testid=compendium-tile]")
    assert a.page.locator("#view [data-testid=compendium-tile]").count() == total


def test_a_missing_app_file_shows_a_plain_message_not_a_blank_page(actor):
    """After an update that copied only some files, a script the app needs is missing and the page used to stay blank."""
    a = actor("guest")
    a.page.route("**/js/router.js*", lambda route: route.fulfill(status=404, body="not found"))
    a.page.goto(f"{a.srv.url}/")
    box = a.page.locator('[data-testid="boot-failed"]')
    box.wait_for(state="visible")
    text = box.inner_text()
    assert "could not finish loading" in text and "Ctrl+Shift+R" in text and "keep your data folder" in text
    assert box.locator('[role="alert"]').count() == 1
    assert box.locator("button, a, svg").count() == 0, "text only: no new buttons or symbols"
    assert a.gate.http and "router.js" in a.gate.http[0], "the one thing that went wrong is the file we withheld"
    a.gate.clear()  # that failed request is what this test did on purpose


def test_a_healthy_start_shows_no_boot_message(actor):
    a = actor("guest")
    a.goto("home")
    a.page.wait_for_selector("#view h1")
    assert a.page.locator('[data-testid="boot-failed"]').count() == 0
    assert a.page.evaluate("() => window.__lvttBooted === true")


def test_chat_times_read_the_same_as_the_browsers_own_time_format(actor, srv):
    """The chat log formats every line's time on every redraw, so it uses one shared formatter. Same text as toLocaleTimeString."""
    from flows.test_v06_buttons import seated_table, open_table
    gm, pl, gid = seated_table(actor, srv)
    for i in range(3):
        gm.api("POST", f"/api/games/{gid}/table/chat", {"text": f"hello {i}"})
    page = open_table(gm, srv, gid)
    page.wait_for_selector('[data-testid="chat-log"] > li')
    rows = gm.api("GET", f"/api/games/{gid}/table/chat")[2]["messages"]
    assert rows, "the table has chat lines"
    shown = page.eval_on_selector_all('[data-testid="chat-log"] > li.talk', "els => els.map(e => [e.querySelector('.mx').textContent, e.querySelector('.mt').textContent])")
    by_text = {t: m for t, m in shown}
    for m in rows:
        if m["kind"] != "talk":
            continue
        want = page.evaluate("(at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })", m["at"])
        assert by_text[m["text"]] == want, (m["text"], by_text[m["text"]], want)
    assert len(by_text) >= 3


def test_a_page_that_cannot_be_shown_still_has_one_main_heading(actor):
    """Staff opening another player's private game or character got "We could not find that." with no level-1 heading,
    so a screen reader's heading list started at level 2."""
    owner = actor("user")
    gid = owner.api("POST", "/api/games", {"name": "Private table"})[2]["game"]["id"]
    cid = owner.api("POST", "/api/characters", {"name": "Private hero"})[2]["character"]["id"]
    for who in ("staff-admin", "staff-mod"):
        a = actor(who)
        for route in (f"room/{gid}", f"sheet/{cid}"):
            a.goto(route)
            a.page.wait_for_selector('#view [data-testid="error-card"]')
            heads = a.page.eval_on_selector_all("#view h1", "els => els.map(e => e.textContent.trim())")
            assert heads == ["We could not find that."], (who, route, heads)
            assert a.page.locator('#view [data-testid="error-card"] h2').count() == 0
        a.gate.clear()   # the two 404s are the page's own, expected answer
