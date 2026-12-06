"""Waits that look at the real condition instead of sleeping a guessed number of milliseconds.
A fixed sleep passes on a fast machine and fails on a slow one; these wait exactly as long as needed, up to a ceiling."""
import re
import time

_ARROW = re.compile(r"^\s*(\(\s*[\w$, ]*\)|[A-Za-z_$][\w$]*)\s*=>")
_SETTLE_JS = """(maxMs) => new Promise((resolve) => {
  const t0 = performance.now(); let last = null, still = 0;
  const tick = () => {
    const pos = scrollX + ':' + scrollY;
    still = pos === last ? still + 1 : 0; last = pos;
    if (still >= 4 || performance.now() - t0 > maxMs) return resolve(still >= 4);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})"""


def settled(page, max_ms=1500):
    """Wait until the page has stopped scrolling (smooth scrolling is on by default, so a focus or click can still be moving the page)."""
    return page.evaluate(_SETTLE_JS, max_ms)


def until(page, expr, arg=None, timeout=8000):
    """Wait until the JavaScript expression is truthy in the page. `arg` is passed in as the first argument of a function expression.
    The app's security policy forbids eval, so a bare expression is wrapped into a function (Playwright would otherwise eval it)."""
    fn = expr if _ARROW.match(expr) else f"() => ({expr})"
    page.wait_for_function(fn, arg=arg, timeout=timeout)


def poll(fn, timeout=8.0, step=0.05, what="condition"):
    """Call fn until it returns something truthy (then return it); fail with a clear message after `timeout` seconds."""
    end = time.time() + timeout
    last = None
    while time.time() < end:
        last = fn()
        if last:
            return last
        time.sleep(step)
    raise AssertionError(f"timed out after {timeout}s waiting for {what}")


def try_until(page, expr, arg=None, timeout=3000):
    """Like until, but returns False instead of raising, so a test can go on to its own assertion and fail with its own message."""
    try:
        until(page, expr, arg=arg, timeout=timeout)
        return True
    except Exception as e:  # playwright TimeoutError
        if "Timeout" in type(e).__name__ or "Timeout" in str(e)[:60]:
            return False
        raise


_STEP_OR_DIALOG = """b => { const el = document.querySelector('[data-testid="builder"], [data-testid="levelup"]');
  return !el || el.getAttribute('data-step') !== b || !!document.querySelector('[data-testid="confirm-dialog"]'); }"""


def advance(page, timeout=3000):
    """Press the builder's Next and wait for what Next does: the step changes, or a confirmation asks first.
    If Next is blocked (the tests that check that) it returns after the timeout and the test makes its own assertion."""
    b = page.locator('[data-testid="builder"], [data-testid="levelup"]')
    before = b.first.get_attribute("data-step") if b.count() else None
    page.locator('[data-testid="bld-next"]').click()
    return try_until(page, _STEP_OR_DIALOG, arg=before, timeout=timeout)
