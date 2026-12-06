"""v0.4.7 (homebrew package HB-20, HB-21): the compendium page. Two sides that are never mixed, categories with counts, tiles that open a
card over the page, and one submit path."""


def test_two_sides_seven_categories_and_no_list_holds_both(actor, srv):
    pl = actor("user"); p = pl.page
    mine = pl.api("POST", "/api/homebrew", {"kind": "Monster", "name": "Sidewinder Mine", "vis": "private", "rank": "C", "type": "Beast", "danger": "C", "notes": "Only mine."})[2]["item"]
    pl.goto("compendium")
    p.wait_for_selector('[data-testid="compendium-tile"]')
    cats = p.locator('[data-testid^="ccat-"]').evaluate_all("(b) => b.map((x) => x.dataset.testid.slice(5))")
    assert cats == ["monsters", "npcs", "races", "classes", "breakthroughs", "equipment", "props"]
    counts = {c: p.locator(f'[data-testid="ccount-{c}"]').inner_text() for c in cats}
    assert counts["monsters"] == "84" or int(counts["monsters"]) >= 84
    assert int(counts["classes"]) >= 188 and int(counts["equipment"]) >= 208 and int(counts["breakthroughs"]) >= 90
    # The Compendium side never shows homebrew, by search or otherwise.
    p.locator('[data-testid="compendium-search"]').fill("Sidewinder")
    p.wait_for_selector('[data-testid="compendium-empty"]')
    assert p.locator('[data-testid="hb-badge"]').count() == 0 and p.locator('[data-testid="homebrew-tile"]').count() == 0
    # Each category is reachable and shows tiles or its own empty state.
    p.locator('[data-testid="compendium-search"]').fill("")
    for c in cats:
        p.locator(f'[data-testid="ccat-{c}"]').click()
        p.wait_for_function("(c) => document.querySelector(`[data-testid=\"ccat-${c}\"]`).getAttribute('aria-current') === 'true' && (document.querySelector('[data-testid=\"compendium-tile\"]') || document.querySelector('[data-testid=\"compendium-empty\"]'))", arg=c, timeout=8000)
        if c in ("npcs", "props") and counts[c] == "0":
            assert "when staff approve" in p.locator('[data-testid="compendium-empty"]').inner_text()
    # A class opens as a card with its official requirement text.
    p.locator('[data-testid="ccat-classes"]').click()
    p.locator('[data-testid="compendium-search"]').fill("Acolyte")
    p.locator('[data-testid="compendium-tile"]', has_text="Acolyte").first.click()
    assert "Requirement" in p.locator('[data-testid="compendium-card"]').inner_text()
    p.keyboard.press("Escape")
    # The Homebrew side: its own list, its own tiles, every one tagged Homebrew, and no official entry in it.
    p.locator('[data-testid="compendium-search"]').fill("")
    p.locator('[data-testid="cside-hb"]').click()
    p.locator('[data-testid="ccat-monsters"]').click()
    p.locator('[data-testid="homebrew-tile"]', has_text="Sidewinder Mine").wait_for(timeout=8000)
    assert p.locator('[data-testid="compendium-tile"]').count() == 0 and p.locator('[data-testid="compendium-list"]').count() == 0
    assert p.locator('[data-testid="homebrew-tile"]').count() == p.locator('[data-testid="homebrew-tile"] [data-testid="hb-badge"]').count()
    assert p.locator('[data-testid="ccount-monsters"]').inner_text() == "1"
    assert p.locator('[data-testid="compendium-body"]').get_attribute("data-side") == "hb"
    p.locator('[data-testid="homebrew-tile"]', has_text="Sidewinder Mine").click()
    assert "Only mine." in p.locator('[data-testid="compendium-card"]').inner_text()
    p.keyboard.press("Escape")
    # A guest has no Homebrew side at all.
    g = actor("guest"); g.goto("compendium")
    assert g.page.locator('[data-testid="cside-hb"]').count() == 0 and g.page.locator('[data-testid="cside-comp"]').count() == 1
    pl.api("DELETE", f"/api/homebrew/{mine['id']}")


def test_no_sideways_scroll_on_a_phone_and_the_card_fits(actor, srv):
    a = actor("guest", w=390, h=800); p = a.page
    p.goto(f"{srv.url}/#/compendium")
    p.wait_for_selector('[data-testid="compendium-tile"]')
    assert p.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1"), "no horizontal scroll at 390 wide"
    p.locator('[data-testid="compendium-tile"]').first.click()
    p.wait_for_selector('[data-testid="compendium-card"]')
    box = p.locator('[data-testid="compendium-card"]').bounding_box()
    assert box["x"] >= 0 and box["x"] + box["width"] <= 391


def test_submit_goes_to_homebrew_for_compendium_kinds_and_the_old_form_keeps_three(actor, srv):
    pl = actor("user"); pl.goto("compendium"); p = pl.page
    p.locator('[data-testid="submit-entry-open"]').click()
    p.wait_for_selector('[data-testid="submit-chooser"]')
    kinds = p.locator('[data-testid="chooser-kinds"] a').evaluate_all("(a) => a.map((x) => [x.textContent.trim(), x.getAttribute('href')])")
    assert kinds == [[k, f"#/homebrew?kind={k}"] for k in ["Race", "Class", "Breakthrough", "Monster", "NPC", "Equipment", "Prop"]]
    assert p.locator('[data-testid="choose-other"]').all_inner_texts() == ["Map", "Lore piece", "Mirane or Lyrian art"]
    p.locator('[data-testid="choose-other"]', has_text="Lore piece").click()
    p.wait_for_selector('[data-testid="form-submit-entry"]')
    opts = p.locator('[data-testid="form-submit-entry"] select[name="kind"] option').all_inner_texts()
    assert opts == ["Map", "Lore piece", "Mirane or Lyrian art"]
    p.locator('[data-testid="form-submit-entry"] input[name="name"]').fill("The Tide Song")
    p.locator('[data-testid="form-submit-entry"] input[name="region"]').fill("Coast")
    p.locator('[data-testid="form-submit-entry"] textarea[name="text"]').fill("A song the tide sings.")
    p.locator('[data-testid="submit-entry"]').click()
    p.wait_for_function("() => !document.querySelector('[data-testid=\"submit-dialog\"]')")
    assert any(s["name"] == "The Tide Song" and s["kind"] == "Lore piece" for s in pl.api("GET", "/api/submissions")[2]["submissions"])
    # And a kind link lands on the Homebrew page.
    p.locator('[data-testid="submit-entry-open"]').click()
    p.locator('[data-testid="choose-monster"]').click()
    p.wait_for_function("() => location.hash.startsWith('#/homebrew')")


def test_a_prop_is_made_in_homebrew_from_the_chooser(actor, srv):
    """v0.4.8: the seventh kind. The chooser's Prop link opens the editor on Prop; a category sets the kind; the type can be typed."""
    pl = actor("user"); pl.goto("compendium"); p = pl.page
    p.locator('[data-testid="submit-entry-open"]').click()
    p.locator('[data-testid="choose-prop"]').click()
    p.wait_for_selector('[data-testid="hb-kind-Prop"][aria-pressed="true"]', timeout=8000)
    p.locator('[data-testid="hb-name"]').fill("Smuggler's Crate")
    p.locator('[data-testid="hb-propCategory"]').select_option("Containers")
    p.wait_for_function("() => document.querySelector('[data-testid=\"hb-propKind\"]').value === 'container'")
    assert p.locator('[data-testid="hb-name"]').input_value() == "Smuggler's Crate", "picking a category keeps what was typed"
    p.locator('[data-testid="hb-propType"]').fill("False-bottomed crate")
    p.locator('[data-testid="hb-blocksMove"]').check()
    p.locator('[data-testid="hb-playerText"]').fill("A crate that smells of salt.")
    p.locator('[data-testid="hb-gmNote"]').fill("The false bottom holds the ledger.")
    p.locator('[data-testid="hb-save"]').click()
    p.wait_for_function("async () => (await (await fetch('/api/homebrew')).json()).items.some((i) => i.name === \"Smuggler's Crate\")", timeout=8000)
    it = next(i for i in pl.api("GET", "/api/homebrew")[2]["items"] if i["name"] == "Smuggler's Crate")
    assert [it["kind"], it["propKind"], it["propType"], it["blocksMove"], it["gmNote"]] == ["Prop", "container", "False-bottomed crate", True, "The false bottom holds the ledger."]
    # It shows on the compendium page's Homebrew side under Props, never on the Compendium side.
    pl.goto("compendium")
    p.locator('[data-testid="cside-hb"]').click(); p.locator('[data-testid="ccat-props"]').click()
    p.locator('[data-testid="homebrew-tile"]', has_text="Smuggler's Crate").wait_for(timeout=8000)
    p.locator('[data-testid="cside-comp"]').click()
    p.wait_for_selector('[data-testid="compendium-empty"]')
    pl.api("DELETE", f"/api/homebrew/{it['id']}")


def test_region_and_prop_category_filters_count_one_side_at_a_time(actor):
    """v0.5.0 (board 11): the region picker on monsters and the prop category picker, each with its own side's counts."""
    a = actor("user")
    a.api("POST", "/api/homebrew", {"kind": "Prop", "name": "Filter Lantern", "vis": "private", "propCategory": "Light sources", "propKind": "scenery"})
    a.api("POST", "/api/homebrew", {"kind": "Prop", "name": "Filter Bridge", "vis": "private", "propCategory": "Structures", "propKind": "scenery"})
    a.goto("home"); a.goto("compendium"); p = a.page
    p.wait_for_selector('[data-testid="compendium-tile"]')
    reg = p.locator('[data-testid="compendium-region"]'); assert reg.count() == 1
    total = p.locator('[data-testid="compendium-tile"]').count()
    first = reg.locator("option").nth(1).get_attribute("value"); reg.select_option(first)
    p.wait_for_function("(n) => document.querySelectorAll('[data-testid=\"compendium-tile\"]').length <= n", arg=total)
    p.locator('[data-testid="cside-hb"]').click(); p.locator('[data-testid="ccat-props"]').click()
    p.wait_for_function("() => document.querySelectorAll('[data-testid=\"homebrew-tile\"]').length === 2")
    pc = p.locator('[data-testid="compendium-propcat"]')
    assert "Light sources (1)" in pc.inner_text() and "All categories (2)" in pc.inner_text()
    pc.select_option("Structures")
    p.wait_for_function("() => document.querySelectorAll('[data-testid=\"homebrew-tile\"]').length === 1")
    assert "Filter Bridge" in p.locator('[data-testid="homebrew-list"]').inner_text()
