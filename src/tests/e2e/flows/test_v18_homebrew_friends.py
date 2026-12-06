"""Homebrew studio, friends and social settings (v0.3.3) in a real browser: make an entry on the Home page, share it with a friend
made through the Friends page, watch access end on a block, change the social settings, and take an entry from submission to the
compendium's Approved tab as staff."""
import pytest


def test_guest_sees_the_homebrew_card_and_no_editor(actor):
    g = actor("guest").goto("home")
    assert g.page.locator('[data-testid="home-homebrew-guest"]').count() == 1
    assert g.page.locator('[data-testid="hb-studio"]').count() == 0
    g.goto("homebrew")
    assert g.page.locator('[data-testid="hb-studio"]').count() == 0


def test_make_equipment_on_the_home_page_with_labels_and_keyboard(actor):
    a = actor("user").goto("home"); p = a.page
    p.wait_for_selector('[data-testid="hb-studio"]')
    # The six kinds are real buttons that say which one is chosen.
    kinds = p.locator('[data-testid="hb-studio"] [data-act="hbkind"]')
    assert kinds.count() == 7 and p.locator('[data-testid="hb-kind-Monster"]').get_attribute("aria-pressed") == "true"
    p.locator('[data-testid="hb-kind-Equipment"]').focus(); p.keyboard.press("Enter")
    assert p.locator('[data-testid="hb-kind-Equipment"]').get_attribute("aria-pressed") == "true"
    # Every field in the editor has a label.
    unlabeled = p.evaluate("() => [...document.querySelectorAll('[data-testid=\"hb-studio\"] input, [data-testid=\"hb-studio\"] select, [data-testid=\"hb-studio\"] textarea')].filter((el) => !(el.labels && el.labels.length) && !el.getAttribute('aria-label')).map((el) => el.id || el.name)")
    assert unlabeled == [], unlabeled
    # Saving with no name is stopped with a message and nothing is stored.
    p.locator('[data-testid="hb-save"]').click()
    assert "name" in p.locator('[data-testid="hb-errors"]').inner_text().lower()
    assert a.api("GET", "/api/homebrew")[2]["items"] == []
    p.locator('[data-testid="hb-name"]').fill("Tide Pike"); p.locator('[data-testid="hb-summary"]').fill("A long pike.")
    p.locator('[data-testid="hb-category"]').select_option("weapon"); p.locator('[data-testid="hb-slot"]').select_option("two_hand")
    p.locator('[data-testid="hb-burden"]').fill("2.5"); p.locator('[data-testid="hb-rules"]').fill("Reach 10ft.")
    p.locator('[data-testid="hb-tags"]').fill("Coast, homebrew")
    p.locator('[data-testid="hb-vis-private"], #hb-vis-private').first.check()
    p.locator('[data-testid="hb-save"]').click()
    p.wait_for_selector('[data-testid="hb-saved"]')
    assert "Only you can see it" in p.locator('[data-testid="hb-saved"]').inner_text()
    it = a.api("GET", "/api/homebrew")[2]["items"][0]
    assert (it["kind"], it["name"], it["category"], it["slot"], it["burden"], it["rules"], it["tags"], it["vis"]) == ("Equipment", "Tide Pike", "weapon", "two_hand", 2.5, "Reach 10ft.", ["homebrew", "coast"], "private")
    row = p.locator('[data-testid="hb-row"]').first
    assert "Tide Pike" in row.inner_text() and row.locator('[data-testid="hb-badge"]').count() == 1
    assert row.locator("button").count() == 4 and all(row.locator("button").nth(i).get_attribute("aria-label") for i in range(4))
    assert p.locator('[data-testid="hb-open-workspace"]').get_attribute("href") == "#/homebrew"


def test_all_six_kinds_save_from_the_workspace(actor):
    a = actor("user").goto("homebrew"); p = a.page
    p.wait_for_selector('[data-testid="hb-studio"]')
    for kind in ("Race", "Class", "Breakthrough", "Monster", "NPC", "Equipment"):
        if p.locator('[data-testid="hb-new"]').count(): p.locator('[data-testid="hb-new"]').click()
        p.locator(f'[data-testid="hb-kind-{kind}"]').click()
        p.locator('[data-testid="hb-name"]').fill(f"Workspace {kind}")
        if kind in ("Race", "Class", "Monster", "NPC"):
            key = {"Race": "traits", "Class": "features"}.get(kind, "abilities")
            p.locator(f'[data-testid="hb-add-{key}"]').click()
            p.locator(f'[data-list="{key}"] [data-col="n"]').first.fill("First row")
            assert p.locator('[data-testid="hb-name"]').input_value() == f"Workspace {kind}", "adding a row keeps what was typed"
        p.locator('[data-testid="hb-save"]').click()
        p.wait_for_function("(n) => (document.querySelector('[data-testid=\"hb-saved\"]') || {}).textContent?.includes(n)", arg=f"Workspace {kind}")
        assert f"Workspace {kind}" in p.locator('[data-testid="hb-preview"]').inner_text(), "the preview follows the entry"
    got = {i["kind"]: i for i in a.api("GET", "/api/homebrew")[2]["items"]}
    assert sorted(got) == ["Breakthrough", "Class", "Equipment", "Monster", "NPC", "Race"]
    assert all(i["tags"] == ["homebrew"] for i in got.values())
    assert got["Race"]["traits"][0]["n"] == "First row" and got["Monster"]["abilities"][0]["n"] == "First row"
    assert p.locator('[data-testid="hb-row"]').count() == 6


def test_friend_request_share_and_block_through_the_pages(actor):
    a = actor("user"); b = actor("user")
    a.api("POST", "/api/homebrew", {"kind": "Equipment", "name": "Shared Blade", "vis": "friends"})
    a.goto("friends"); p = a.page
    p.locator('[data-testid="friends-q"]').fill(b.me["displayName"]); p.locator('[data-testid="friends-search"]').click()
    p.wait_for_selector('[data-testid="friends-request"]'); p.locator('[data-testid="friends-request"]').click()
    p.wait_for_function("() => document.querySelector('[data-testid=\"friends-note\"]').textContent.includes('Request sent')")
    assert p.locator('[data-testid="friends-cancel"]').count() == 1
    b.goto("friends"); q = b.page
    q.locator('[data-testid="friends-accept"]').click()
    q.wait_for_selector('[data-testid="friends-row"]')
    assert "1 homebrew shared" in q.locator('[data-testid="friends-row"]').inner_text().lower()
    b.goto("homebrew")
    assert "Shared Blade" in q.locator('[data-testid="hb-shared"]').inner_text()
    assert q.locator('[data-testid="hb-shared"] [data-testid="hb-badge"]').count() >= 1
    # The owner blocks the friend: it asks first, then the friendship and the sharing both end.
    p.reload(); p.wait_for_selector('[data-testid="friends-block"]')      # the page was already open, so reload it to see the new friend
    p.locator('[data-testid="friends-block"]').click(); p.locator('[data-testid="confirm-yes"]').click()
    p.wait_for_selector('[data-testid="friends-unblock"]')
    assert p.locator('[data-testid="friends-row"]').count() == 0
    q.reload(); q.wait_for_selector('[data-testid="hb-shared"]')
    assert "Shared Blade" not in q.locator('[data-testid="hb-shared"]').inner_text()
    p.locator('[data-testid="friends-unblock"]').click()
    p.wait_for_function("() => !document.querySelector('[data-testid=\"friends-unblock\"]')")


def test_social_settings_save_and_close_requests(actor):
    a = actor("user"); b = actor("user")
    a.goto("account"); p = a.page
    p.wait_for_selector('[data-testid="account-social"]')
    assert p.evaluate("() => [...document.querySelectorAll('[data-testid=\"account-social\"] select, [data-testid=\"account-social\"] input')].every((el) => el.labels && el.labels.length)")
    p.locator('[data-testid="social-policy"]').select_option("nobody")
    p.wait_for_function("() => document.querySelector('[data-testid=\"social-note\"]').textContent.includes('Saved')")
    p.locator('[data-testid="social-share"]').select_option("none")
    p.wait_for_timeout(300)
    assert a.api("GET", "/api/friends")[2]["prefs"] == {"friendPolicy": "nobody", "defaultHomebrewShare": "none", "showOnlineStatus": True}
    status, _, body = b.api("POST", "/api/friends/requests", {"userId": a.me["id"]})
    assert status == 403 and body["error"]["code"] == "requests_closed"
    # The editor follows the default: a new entry starts private.
    a.goto("homebrew")
    assert p.locator("#hb-vis-private").is_checked()


@pytest.mark.allow_errors   # the maker's own approve attempt is refused with 403 on purpose
def test_submit_then_staff_approves_into_the_compendium(actor):
    maker = actor("user"); admin = actor("staff-admin")
    it = maker.api("POST", "/api/homebrew", {"kind": "Breakthrough", "name": "Deep Lungs", "vis": "private", "tags": ["sea"], "prerequisite": "Tier 2", "effect": "Hold your breath for an hour."})[2]["item"]
    maker.goto("homebrew"); p = maker.page
    p.locator('[data-testid="hb-submit"]').click(); p.locator('[data-testid="confirm-yes"]').click()
    p.wait_for_function("() => document.querySelector('[data-testid=\"hb-row\"]').textContent.toLowerCase().includes('with staff')")
    assert maker.api("POST", f"/api/staff/homebrew/{it['id']}/approve", {})[0] == 403
    # v0.4.3: Entry review (was Submissions). Pick the entry, tick the four checks, then accept.
    admin.goto("staff/submissions"); s = admin.page
    s.wait_for_selector('[data-testid^="sub-"]')
    s.locator('[data-act="pick"]', has_text="Deep Lungs").first.click()
    card = s.locator('[data-testid="review-detail"]'); card.wait_for()
    assert "Hold your breath for an hour." in card.inner_text() and card.locator('[data-testid="hb-badge"]').count() == 1
    assert card.locator('[data-testid="accept"]').is_disabled(), "accepting needs the four checks"
    for i in range(4): card.locator(f'[data-testid="check-{i}"]').check()
    card.locator('[data-testid="sub-note"]').fill("Welcome aboard.")
    card.locator('[data-testid="accept"]').click()
    s.wait_for_timeout(800)
    guest = actor("guest").goto("compendium"); c = guest.page
    # v0.4.7: an approved entry is in its own category on the Compendium side, tagged Staff-approved, never Homebrew.
    c.locator('[data-testid="ccat-breakthroughs"]').click()
    c.locator('[data-testid="compendium-search"]').fill("Deep Lungs")
    tile = c.locator('[data-testid="compendium-tile"]', has_text="Deep Lungs"); tile.wait_for(timeout=8000)
    assert tile.locator('[data-testid="approved-tag"]').count() == 1 and tile.locator('[data-testid="hb-badge"]').count() == 0
    tile.click(); c.wait_for_selector('[data-testid="compendium-card"]')
    txt = c.locator('[data-testid="compendium-card"]').inner_text()
    assert "Deep Lungs" in txt and "staff" in txt.lower() and "sea" in txt.lower()
    assert c.locator('[data-testid="compendium-card"] [data-testid="hb-badge"]').count() == 0, "an official entry never shows the Homebrew tag"
    c.keyboard.press("Escape")
    p.reload(); p.wait_for_selector('[data-testid="hb-row"]')
    assert "approved" in p.locator('[data-testid="hb-row"]').inner_text().lower()
