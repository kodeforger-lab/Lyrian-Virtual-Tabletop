"""v0.4.4: a Web Page Editor has the web page editor. They edit drafts and ask an Admin to publish; an Admin sees the request there."""


def make_editor(actor):
    admin = actor("staff-admin"); ed = actor("user")
    name = ed.api("GET", "/api/me")[2]["user"]["displayName"]
    r = admin.api("POST", "/api/staff/roster", {"name": name, "level": "editor"}); assert r[0] in (200, 201), r[2]
    return admin, ed


def test_a_web_page_editor_edits_a_draft_and_asks_an_admin_to_publish(actor):
    admin, ed = make_editor(actor)
    admin.api("DELETE", "/api/pages/help/draft"); admin.api("DELETE", "/api/pages/help/publish-request")
    ed.goto("home"); ed.page.reload(); p = ed.page
    ed.goto("staff/editor?page=help")
    p.wait_for_selector('[data-testid="preview-frame"]')
    # The Publish group's chapters for a Web Page Editor: the web editor and Entry review are there; Connections is not.
    assert p.locator('[data-testid="stab-editor"]').count() == 1
    assert p.locator('[data-testid="stab-submissions"]').count() == 1, "Entry review (homebrew to official) is theirs too"
    assert p.locator('[data-testid="stab-connections"]').count() == 0 and p.locator('[data-testid="stab-reports"]').count() == 0
    p.frame_locator('[data-testid="preview-frame"]').locator('[data-testid="page-title"]').wait_for(timeout=15000)
    # Make a draft through the editor's own API path, as the screen does, then use the Publish tab.
    live = ed.api("GET", "/api/pages/help")[2]["doc"]
    doc = {"blocks": [{"id": "bx1", "t": "text", "head": "From the editor", "body": "Draft text."}], "tiles": live.get("tiles", []), "sections": live.get("sections", []), "layout": live.get("layout", {})}
    assert ed.api("PUT", "/api/pages/help/draft", {"doc": doc})[0] == 200
    ed.goto("home"); ed.goto("staff/editor?page=help"); p.wait_for_selector('[data-testid="etab-publish"]')
    p.locator('[data-testid="etab-publish"]').click()
    p.wait_for_selector('[data-testid="ask-publish"]')
    assert p.locator('[data-testid="publish"]').count() == 0, "an editor has no Publish button"
    assert "an Admin makes them live" in p.locator('[data-testid="editor-role-note"]').inner_text()
    assert p.locator('form[data-form="sched"]').count() == 0, "scheduling is the Admins'"
    p.locator('[data-testid="ask-note"]').fill("Ready for the weekend.")
    p.locator('[data-testid="ask-publish"]').click()
    p.wait_for_selector('[data-testid="publish-ask"]')
    assert "Ready for the weekend." in p.locator('[data-testid="publish-ask"]').inner_text()
    assert p.locator('[data-testid="ask-back"]').inner_text() == "Withdraw the request"
    assert "From the editor" not in str(actor("guest").api("GET", "/api/pages/help")[2]["doc"]), "nothing is live yet"
    # The Admin opens the same page: the request is there, with Publish.
    admin.goto("staff/editor?page=help"); a = admin.page
    a.wait_for_selector('[data-testid="etab-publish"]'); a.locator('[data-testid="etab-publish"]').click()
    a.wait_for_selector('[data-testid="publish-ask"]')
    assert a.locator('[data-testid="ask-back"]').inner_text() == "Send back" and a.locator('[data-testid="publish"]').count() == 1
    a.locator('[data-testid="publish"]').click(); a.locator('[data-testid="confirm-yes"]').click()
    a.wait_for_function("async () => (await (await fetch('/api/publish-requests')).json()).requests.length === 0")
    assert "From the editor" in str(admin.api("GET", "/api/pages/help")[2]["doc"])
    # put the page back as it was
    admin.api("PUT", "/api/pages/help/draft", {"doc": {"blocks": live.get("blocks", []), "tiles": live.get("tiles", []), "sections": live.get("sections", []), "layout": live.get("layout", {})}})
    admin.api("POST", "/api/pages/help/publish", {})
