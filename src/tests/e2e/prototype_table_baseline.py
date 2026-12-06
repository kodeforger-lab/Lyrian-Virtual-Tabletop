#!/usr/bin/env python3
"""Baseline for docs/prototype-table.html: layout audit for player/GM/spectator x 5 viewports x window variants,
dice-parser edge cases, chat XSS, client-side privacy filtering, pop-out behaviour, turn-order wrap.
Output: tests/e2e/out/prototype_table_audit.json + printed digest."""
import sys, json
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from lib.browser import Chrome, Gate, VIEWPORTS
from lib.engine import audit_page, summarize, save_json

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent / "out"
URL = "file://" + str(ROOT / "docs" / "prototype-table.html")
ROLES = {"player": "#asPlayer", "gm": "#asGM", "spectator": "#asSpec"}
VARIANTS = {
    "default": "",
    "sheet-open": "S.sheet.open=true;S.sheet.docked=true;drawAll()",
    "order-open": "S.order.open=true;drawAll()",
    "gmwin-open": "S.gmwin.open=true;drawAll()",
    "chat-collapsed": "S.chatOpen=false;drawAll&&drawAll()",
}
DICE = ["0d6", "2d", "d20", "1d1", "999d999", "1d20+", "-d6", "1d20-+3", "1d20+1d4", "00d6", "5", "1e3", "1d20 + 3", "50d1000", "1d0", "d", "+", "1d20--3", "9999999999d6", "1d99999999999"]
XSS = ['<img src=x onerror="window.__xss=1">', '<script>window.__xss=2</script>', '"><svg onload=window.__xss=3>', "'-window.__xss=4-'", "{{7*7}}", "<a href=javascript:window.__xss=5>x</a>"]


def main():
    res, notes = {}, {}
    with Chrome() as ch:
        for role, sel in ROLES.items():
            for (w, h) in VIEWPORTS:
                ctx = ch.context(w, h)
                pg = ctx.new_page()
                gate = Gate(pg)
                pg.route("**/*", lambda r: r.abort() if r.request.url.startswith("http") else r.continue_())
                pg.goto(URL)
                pg.wait_for_timeout(200)
                pg.click(sel)
                for vname, js in VARIANTS.items():
                    if role == "spectator" and vname in ("sheet-open", "gmwin-open"):
                        continue
                    if role == "player" and vname == "gmwin-open":
                        continue
                    try:
                        pg.evaluate("S.sheet.open=false;S.order.open=false;S.gmwin.open=false;S.chatOpen=true;drawAll()")
                        if js:
                            pg.evaluate(js)
                        gate.clear()
                        r = audit_page(pg, gate, tab=(vname == "default"))
                    except Exception as e:
                        r = [["audit-exception", str(e)[:160]]]
                    if r:
                        res[f"{role} {w}x{h} {vname}"] = r
                ctx.close()

        # ---- behaviour probes (1440x900 player/gm)
        ctx = ch.context(1440, 900)
        pg = ctx.new_page()
        pg.route("**/*", lambda r: r.abort() if r.request.url.startswith("http") else r.continue_())
        pg.goto(URL); pg.wait_for_timeout(200)
        # dice parser
        dice = {}
        for f in DICE:
            try:
                dice[f] = pg.evaluate("(f)=>{const r=roll(f);return r?{t:r.total,d:r.detail.slice(0,60)}:null}", f)
            except Exception as e:
                dice[f] = "EXC " + str(e)[:60]
        notes["dice_parser"] = dice
        # xss through chat form
        pg.click("#asPlayer")
        xss_hits = []
        for i, p in enumerate(XSS):
            pg.fill("#sayText", p)
            pg.press("#sayText", "Enter")
            pg.fill("#sayText", "/w gm " + p)
            pg.press("#sayText", "Enter")
        pg.wait_for_timeout(200)
        notes["xss_chat_executed"] = pg.evaluate("window.__xss||null")
        # privacy filtering lives on the client: hidden roll + whisper to someone else exist in client memory for a player
        pg.evaluate("post({type:'roll',from:'GM',label:'secret',total:17,detail:'d20',hidden:true,scene:'all'});post({type:'wh',from:'Rook',to:'GM',text:'private-whisper-canary',scene:'all'})")
        notes["player_memory_has_hidden_roll"] = pg.evaluate("msgs.some(m=>m.hidden&&m.type==='roll')")
        notes["player_memory_has_foreign_whisper"] = pg.evaluate("msgs.some(m=>m.text==='private-whisper-canary')")
        notes["player_dom_shows_hidden"] = pg.evaluate("document.querySelector('#log').innerText.includes('secret')||document.querySelector('#log').innerText.includes('private-whisper-canary')")
        # client authority: a player can forge any roll total from the console
        notes["client_can_forge_roll"] = pg.evaluate("(()=>{post({type:'roll',from:ME,label:'Forged',total:9999,detail:'forged'});return msgs[msgs.length-1].total===9999})()")
        # role is client state: player flips to GM by script
        pg.evaluate("setRole('gm')")
        notes["role_switch_is_client_only"] = pg.evaluate("S.role==='gm'")
        # turn order wrap
        pg.click("#asGM")
        pg.evaluate("S.gmwin.open=true;S.gmwin.tab='Party';drawAll()")
        try:
            notes["gm_tabs"] = pg.evaluate("[...document.querySelectorAll('#winHost [role=tab],#winHost .tabs button')].map(b=>b.textContent.trim()).slice(0,12)")
        except Exception as e:
            notes["gm_tabs"] = str(e)[:80]
        notes["turn_wrap"] = pg.evaluate("""(()=>{const sc=focusScene();const o=order(sc);const n=o.length;sc.turn=n-1;sc.round=1;
            const nxt=document.createElement('button');nxt.setAttribute('data-next','');return {units:n}})()""")
        # pop-out windows
        popups = []
        pg.on("popup", lambda p: popups.append(p))
        pg.evaluate("popOut('order')")
        pg.wait_for_timeout(500)
        notes["popout_opened"] = len(popups)
        if popups:
            p0 = popups[0]
            notes["popout_title"] = p0.title()
            notes["popout_has_content"] = p0.evaluate("document.querySelector('#winHost')&&document.querySelector('#winHost').innerText.length")
            # opener closes -> does the pop-out survive?
        ctx.close()
        # external requests of a fresh load
        ctx = ch.context(1440, 900)
        pg = ctx.new_page(); g = Gate(pg)
        pg.route("**/*", lambda r: r.abort() if r.request.url.startswith("http") else r.continue_())
        pg.goto(URL); pg.wait_for_timeout(300)
        notes["external_on_load"] = g.external[:5]
        notes["external_links"] = pg.evaluate("[...document.querySelectorAll('a[href^=http]')].map(a=>a.href)")
        ctx.close()
    save_json(OUT / "prototype_table_audit.json", {"findings": res, "notes": notes})
    c, where = summarize(res)
    print(json.dumps(notes, indent=1)[:3500])
    for kind, n in c.most_common():
        print(f"{n:5d}  {kind:28s} e.g. {where[kind][0]}  | {len(where[kind])} variants")


if __name__ == "__main__":
    main()
