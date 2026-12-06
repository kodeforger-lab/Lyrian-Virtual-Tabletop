"""v0.5.11: every picture upload has room for a 4K picture; a picture is never made larger than it was drawn."""
import io, os, tempfile
from PIL import Image
from test_v14_table_moves import seated, open_table, ensure_win


def _jpg(w, h):
    im = Image.effect_noise((w // 8, h // 8), 60).resize((w, h)).convert("RGB")
    f = tempfile.NamedTemporaryFile(suffix=".jpg", delete=False); im.save(f, "JPEG", quality=88); f.close(); return f.name


def _map(g, path):
    ensure_win(g, "gm")
    with g.expect_response(lambda r: "/api/assets" in r.url and r.request.method == "POST", timeout=60000) as resp:
        g.locator('input[data-change="mapup"]').set_input_files(path)
        g.locator('[data-testid="crop-form"]').wait_for(); g.locator('[data-testid="crop-form"] button[type="submit"]').click()
    return resp.value.json()["asset"]


def test_a_4k_map_stays_4k_and_smaller_or_larger_pictures_are_handled(actor, srv):
    gm, pl, gid, ch = seated(actor, srv); g = open_table(gm, srv, gid)
    a = _map(g, _jpg(3840, 2160)); assert a["w"] == 3840, a
    assert a["bytes"] > 0 and a["contentType"] == "image/jpeg"
    g.wait_for_function("() => !document.querySelector('[data-testid=\"crop-form\"]')")
    b = _map(g, _jpg(5200, 2925)); assert b["w"] == 3840, "a larger picture comes down to 4K"
    g.wait_for_function("() => !document.querySelector('[data-testid=\"crop-form\"]')")
    c = _map(g, _jpg(900, 600)); assert c["w"] == 900, "a small picture is not made larger"
    for f in (a, b, c): assert gm.page.evaluate("async (u) => (await fetch(u)).status", f["url"]) == 200


def test_the_banner_takes_a_4k_wide_picture(actor, srv):
    gm, pl, gid, ch = seated(actor, srv); gm.goto(f"setup/{gid}"); p = gm.page
    with p.expect_response(lambda r: "/api/assets" in r.url and r.request.method == "POST", timeout=60000) as resp:
        p.locator('input[data-change="bannerfile"]').set_input_files(_jpg(3840, 2160))
        p.locator('[data-testid="crop-form"]').wait_for(); p.locator('[data-testid="crop-form"] button[type="submit"]').click()
    a = resp.value.json()["asset"]; assert a["w"] == 3840 and abs(a["w"] / a["h"] - 4) < 0.02, a
