"""The world map's "On this map" list starts closed on the world map (v0.5.19). Tests that read the list open it first."""


def open_list(p):
    p.locator('[data-testid="wm-full"]').wait_for()
    if p.locator('[data-testid="wm-info"]').count() == 0:
        p.locator('[data-testid="wm-info-toggle"]').click()
    p.locator('[data-testid="wm-info"]').wait_for()
    return p
