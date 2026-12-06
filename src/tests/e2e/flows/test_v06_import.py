"""Importing a character from the official builder, through the real file button on the Characters page.
Regression: the official export carries `exportedAt` and `app` beside `character`, and the importer refused the whole file.
The fixture is the unedited export of a real character with its large portrait swapped for a 1x1 stand-in; a second test pads it back to
the real size so the browser path (file read, 1 MB check, POST) is covered at the size the official builder produces."""
import json
from pathlib import Path
import pytest

FIX = Path(__file__).resolve().parents[2] / "fixtures" / "official-export-misen.aschar.json"


def file_payload(name, data):
    return {"name": name, "mimeType": "application/json", "buffer": data if isinstance(data, bytes) else data.encode()}


def test_official_export_imports_from_the_characters_page(actor):
    a = actor("user")
    a.goto("characters")
    a.page.wait_for_selector('[data-testid="import-character"]', state="attached")
    a.page.set_input_files('[data-testid="import-character"]', file_payload("Misen_Tengu_VI.aschar.json", FIX.read_bytes()))
    a.page.wait_for_selector('[data-testid="character-list"] .card h2:has-text("Misen Tengu VI")')
    assert a.page.locator('[data-testid="import-error"]').count() == 0, "no error note after a good file"
    card = a.page.locator('[data-testid="character-list"] .card', has_text="Misen Tengu VI")
    text = card.inner_text()
    assert "Demon" in text and "Medic 3" in text and "Cryomancer 6" in text and "Culinarian 1" in text, text
    assert "HP 50" in text and "Mana 12" in text and "RP 6" in text, text
    # Choosing the same file again updates the character instead of adding a second one.
    with a.page.expect_response(lambda r: r.request.method in ("POST", "PUT", "PATCH") and "/api/characters" in r.url):
        a.page.set_input_files('[data-testid="import-character"]', file_payload("Misen_Tengu_VI.aschar.json", FIX.read_bytes()))
    a.page.wait_for_load_state("networkidle")
    assert a.page.locator('[data-testid="character-list"] .card', has_text="Misen Tengu VI").count() == 1


def test_official_export_with_its_full_size_portrait_imports(actor):
    d = json.loads(FIX.read_text())
    d["character"]["portraitData"] = "data:image/png;base64," + "A" * 180000  # about what the official builder embeds
    raw = json.dumps(d).encode()
    assert 190000 < len(raw) < 1024 * 1024
    a = actor("user")
    a.goto("characters")
    a.page.wait_for_selector('[data-testid="import-character"]', state="attached")
    a.page.set_input_files('[data-testid="import-character"]', file_payload("Misen_Tengu_VI.aschar.json", raw))
    a.page.wait_for_selector('[data-testid="character-list"] .card h2:has-text("Misen Tengu VI")')
    assert a.page.locator('[data-testid="import-error"]').count() == 0


@pytest.mark.allow_errors
def test_a_refused_file_says_why(actor):
    a = actor("user")
    a.goto("characters")
    a.page.wait_for_selector('[data-testid="import-character"]', state="attached")
    inp = '[data-testid="import-character"]'
    # Not JSON at all.
    a.page.set_input_files(inp, file_payload("notes.json", "this is not json"))
    a.page.wait_for_selector('[data-testid="import-error"]')
    assert "not a character export" in a.page.locator('[data-testid="import-error"]').inner_text()
    # A newer file version: the server's own sentence is shown, not a generic one.
    d = json.loads(FIX.read_text()); d["version"] = 2
    a.page.set_input_files(inp, file_payload("v2.aschar", json.dumps(d)))
    a.page.locator('[data-testid="import-error"]', has_text="version 2").wait_for()
    # A broken body: the first problem is named so it can be reported.
    d = json.loads(FIX.read_text()); d.pop("format")
    a.page.set_input_files(inp, file_payload("noformat.aschar", json.dumps(d)))
    a.page.locator('[data-testid="import-error"]', has_text="file.format").wait_for()
    assert a.page.locator('[data-testid="character-list"] .card', has_text="Misen Tengu VI").count() == 0
