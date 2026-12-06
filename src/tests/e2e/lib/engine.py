"""Audit engine shared by the prototype baseline and the real-app audit."""
import json, time
from .browser import Gate, tab_walk


def audit_page(page, gate, *, tab=True, settle_ms=150, layout=True, a11y=True):
    """Return list of findings [kind, ...] for the page as currently rendered."""
    # Wait for the page to draw something to measure (a heading, or an error card) before the short settle; a page that is
    # still loading would otherwise be reported as having no h1.
    try:
        page.wait_for_function("() => !!document.querySelector('#view h1, #view [data-testid=\"error-card\"], body > h1, main h1')", timeout=2500)
    except Exception:
        pass
    page.wait_for_timeout(settle_ms)
    f = []
    if layout:
        f += page.evaluate("__GREMLIN.layout()")
    if a11y:
        f += page.evaluate("__GREMLIN.a11y()")
    if tab:
        tw, uniq, nf = tab_walk(page, steps=40)
        f += tw
    f += gate.problems()
    gate.clear()
    return f


def summarize(results):
    """results: {key: [findings]} -> Counter of kind -> count, and kind -> sample keys"""
    from collections import Counter, defaultdict
    c = Counter()
    where = defaultdict(list)
    for k, v in results.items():
        seen = set()
        for x in v:
            c[x[0]] += 1
            if x[0] not in seen:
                where[x[0]].append(k)
                seen.add(x[0])
    return c, where


def save_json(path, obj):
    with open(path, "w") as fh:
        json.dump(obj, fh, indent=1, default=str)
