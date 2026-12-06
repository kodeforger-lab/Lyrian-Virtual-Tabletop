"""Auth-state helpers for the real app. Contract: docs/API.md 3 (POST /api/auth/dev-signin {displayName}).
Staff come from the seeded roster: Mara = admin, Dev and Sol = moderators."""
import re, uuid

STATES = {
    "guest": None,
    "user": "qa-user",
    "staff-admin": "Mara",
    "staff-mod": "Dev",
}


def sign_in(srv, display_name):
    """Returns (sid, me_user_dict). Raises RuntimeError on failure."""
    st, hd, body = srv.post("/api/auth/dev-signin", {"displayName": display_name})
    if st >= 300:
        raise RuntimeError(f"dev-signin {display_name!r} -> {st} {body}")
    sc = hd.get_all("Set-Cookie") or []
    sid = None
    for c in sc:
        m = re.match(r"lvtt_sid=([^;]+)", c)
        if m:
            sid = m.group(1)
    if not sid:
        raise RuntimeError("no lvtt_sid cookie in sign-in response")
    return sid, body.get("user")


def unique(prefix="qa"):
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


def context_for(chrome, srv, state, w=1440, h=900, **kw):
    """New browser context pre-authenticated for `state`; returns (ctx, sid, me)."""
    ctx = chrome.context(w, h, **kw)
    sid = me = None
    name = STATES[state]
    if name:
        sid, me = sign_in(srv, unique(name) if state == "user" else name)
        ctx.add_cookies([{"name": "lvtt_sid", "value": sid, "url": srv.url, "httpOnly": True, "sameSite": "Lax"}])
    return ctx, sid, me
