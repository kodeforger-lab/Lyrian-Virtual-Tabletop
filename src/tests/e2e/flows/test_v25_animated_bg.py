"""Animated scene backgrounds (v0.3.11), in a real browser: the GM picks an MP4 in the GM controls, it uploads as it is (no framing
step), and it plays muted on a loop for the GM and the player; a redraw keeps the same video playing; clicks still reach the map;
a GIF is used as it is too; someone who asked for less motion sees the video stopped."""
import os
from test_v14_table_moves import seated, open_table, ensure_win

FX = os.path.join(os.path.dirname(__file__), "..", "..", "fixtures")
PLAYING = "() => { const v = document.querySelector('.mvid video'); return !!v && !v.paused && v.muted && v.currentTime > 0.05; }"


def pick(g, name):
    ensure_win(g, "gm")
    g.locator('input[data-change="mapup"]').set_input_files(os.path.join(FX, name))


def test_gm_sets_an_mp4_background_and_it_plays_for_everyone(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    g, q = open_table(gm, srv, gid), open_table(pl, srv, gid)
    pick(g, "bg-h264.mp4")
    assert g.locator(".crop, [data-testid='crop']").count() == 0, "no framing step for a video"
    for p in (g, q):
        p.wait_for_selector(".map .mvid video", timeout=8000)
        p.wait_for_function(PLAYING, timeout=8000)
    attrs = q.evaluate("() => { const v = document.querySelector('.mvid video'); return [v.loop, v.muted, v.getAttribute('aria-hidden'), getComputedStyle(v).objectFit, getComputedStyle(v).pointerEvents]; }")
    assert attrs == [True, True, "true", "fill", "none"], attrs
    # A redraw (a GM change to the scene) keeps the very same element playing rather than restarting it.
    q.evaluate("() => { window.__v = document.querySelector('.mvid video'); }")
    gm.api("PATCH", f"/api/games/{gid}/table/scenes/{gm.api('GET', f'/api/games/{gid}/table')[2]['live'][0]}", {"overlay": "hex"})
    q.wait_for_selector(".mgrid.g-hex", timeout=5000)
    assert q.evaluate("() => window.__v === document.querySelector('.mvid video') && !window.__v.paused")
    # A click on the map lands on the map, not the video.
    hit = q.evaluate("() => { const m = document.querySelector('.map').getBoundingClientRect(); const e = document.elementFromPoint(m.left + 30, m.top + 30); return !!e && !e.closest('.mvid'); }")
    assert hit
    # Matching the map size reads the video's own size: 320 by 200 at 40 px squares is 8 by 5, and 5 rows rises to the 6-row minimum.
    g.locator('[data-act="mapmatch"]').first.click()
    g.wait_for_selector('.map[data-cols="8"]', timeout=5000)
    assert g.locator(".map").get_attribute("data-rows") == "6"


def test_a_gif_is_used_as_it_is(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    g, q = open_table(gm, srv, gid), open_table(pl, srv, gid)
    pick(g, "bg-anim.gif")
    q.wait_for_function("() => /\\/api\\/assets\\//.test(getComputedStyle(document.querySelector('.map .mbg')).backgroundImage)", timeout=8000)
    snap = gm.api("GET", f"/api/games/{gid}/table")[2]
    sc = next(s for s in snap["scenes"] if s["id"] == snap["live"][0])
    assert sc["bgType"] == "gif"
    got = gm.page.evaluate("async (u) => { const r = await fetch(u); return [r.headers.get('content-type'), (await r.arrayBuffer()).byteLength]; }", sc["bgUrl"])
    assert got == ["image/gif", os.path.getsize(os.path.join(FX, "bg-anim.gif"))], "stored byte for byte, not reframed"


def test_reduced_motion_stops_the_video(actor, srv):
    gm, pl, gid, ch = seated(actor, srv)
    pl.page.emulate_media(reduced_motion="reduce")
    g, q = open_table(gm, srv, gid), open_table(pl, srv, gid)
    pick(g, "bg-h264.mp4")
    g.wait_for_function(PLAYING, timeout=8000)
    q.wait_for_selector(".map .mvid video", timeout=8000); q.wait_for_timeout(800)
    assert q.evaluate("() => document.querySelector('.mvid video').paused")
