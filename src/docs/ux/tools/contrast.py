#!/usr/bin/env python3
"""WCAG 2.x contrast check for public/css/tokens.css (owner: Wayfinder).

Reads the real token file (blocks marked /*@dark*/ and /*@light*/), resolves colours,
composites translucent colours over a stated backdrop, and checks every text/background
pair and every non-text boundary the UI depends on.

Usage:  python3 -I docs/ux/tools/contrast.py            # print the table, exit 1 on any failure
        python3 -I docs/ux/tools/contrast.py --write    # also (re)write docs/ux/contrast.md
Text pairs need 4.5:1 (AA normal text). Non-text pairs need 3:1 (WCAG 1.4.11).
"""
import re, sys, os, datetime

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
CSS = os.path.join(ROOT, 'public', 'css', 'tokens.css')
OUT = os.path.join(ROOT, 'docs', 'ux', 'contrast.md')

def read_blocks(css):
    css_nc = css  # keep markers
    blocks = {}
    for name in ('dark', 'light'):
        m = re.search(r'/\*@%s\*/\s*[^{]*\{(.*?)\}' % name, css_nc, flags=re.S)
        if not m:
            raise SystemExit('marker /*@%s*/ not found' % name)
        vars_ = dict(re.findall(r'(--[a-z0-9-]+)\s*:\s*([^;]+);', re.sub(r'/\*.*?\*/', '', m.group(1), flags=re.S)))
        blocks[name] = {k: v.strip() for k, v in vars_.items()}
    # light inherits anything it does not override from dark
    full_light = dict(blocks['dark']); full_light.update(blocks['light'])
    return {'dark': blocks['dark'], 'light': full_light}

def parse(c):
    c = c.strip()
    m = re.fullmatch(r'#([0-9a-fA-F]{3})', c)
    if m:
        h = m.group(1); return tuple(int(x * 2, 16) for x in h) + (1.0,)
    m = re.fullmatch(r'#([0-9a-fA-F]{6})', c)
    if m:
        h = m.group(1); return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 1.0)
    m = re.fullmatch(r'rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)', c)
    if m:
        return (int(m.group(1)), int(m.group(2)), int(m.group(3)), float(m.group(4) if m.group(4) is not None else 1))
    raise ValueError('cannot parse colour: %r' % c)

def over(fg, bg):
    """composite fg (with alpha) over opaque bg"""
    a = fg[3]
    return tuple(round(fg[i] * a + bg[i] * (1 - a)) for i in range(3)) + (1.0,)

def lum(c):
    def ch(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2])

def ratio(a, b):
    la, lb = lum(a), lum(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)

def hexs(c): return '#%02x%02x%02x' % c[:3]

def build(theme, T):
    """returns list of (group, description, fg_label, bg_label, ratio, need, note)"""
    g = lambda k: parse(T[k])
    rows = []
    def add(group, fg, bg, need, desc=None, fgc=None, bgc=None, note=''):
        f = fgc if fgc is not None else g(fg)
        b = bgc if bgc is not None else g(bg)
        if b[3] < 1: raise ValueError('background must be opaque: ' + bg)
        if f[3] < 1: f = over(f, b)
        r = ratio(f, b)
        rows.append((group, desc or '%s on %s' % (fg, bg), hexs(f), hexs(b), r, need, note))
    surfaces = ['--surface-0', '--surface-1', '--surface-2', '--surface-3', '--surface-bar']
    for fg in ['--text-bright', '--text', '--text-muted', '--placeholder']:
        for bg in surfaces:
            add('Body and secondary text', fg, bg, 4.5)
    for fg in ['--accent', '--info', '--danger', '--success', '--role-player', '--role-gm', '--role-staff', '--role-spectator']:
        for bg in ['--surface-0', '--surface-1', '--surface-2', '--surface-3']:
            add('Coloured text (links, chips, role labels)', fg, bg, 4.5)
    add('Staff chrome', '--role-staff', '--staff-bg', 4.5)
    add('Staff chrome', '--text', '--staff-bg', 4.5)
    add('Staff chrome', '--text-bright', '--staff-bg', 4.5)
    add('Staff chrome', '--text-muted', '--staff-bg', 4.5)
    add('Buttons', '--accent-ink', '--accent', 4.5, 'primary button label on gold fill')
    add('Buttons', '--accent-ink', '--accent-hover', 4.5, 'primary button label on gold hover fill')
    add('Buttons', '--danger-ink', '--danger-solid', 4.5, 'destructive confirm label on danger fill')
    add('Buttons', '--text', '--surface-3', 4.5, 'secondary button label on hover fill')
    # non-text
    for fg in ['--focus']:
        for bg in surfaces[:4]:
            add('Focus ring (non-text, 3:1)', fg, bg, 3.0)
    # The ring is flanked by --focus-halo on both sides (box-shadow spread), so it is measured against the halo
    # as it actually renders over the page surface, which guarantees contrast on any backdrop including gold.
    for bg in surfaces[:4]:
        halo = over(g('--focus-halo'), g(bg))
        add('Focus ring (non-text, 3:1)', '--focus', '(halo over %s)' % bg, 3.0, '--focus against its own halo over %s' % bg, bgc=halo)
    for bg in surfaces[:4]:
        add('Control boundaries (non-text, 3:1)', '--border-ui', bg, 3.0)
    for fg in ['--hp', '--mana', '--rp', '--ap', '--shield']:
        add('Resource bars (non-text, 3:1)', fg, '--track', 3.0, '%s fill on bar track' % fg)
        add('Resource bars (non-text, 3:1)', fg, '--surface-1', 3.0, '%s fill on panel' % fg)
    for fg in ['--ring-player', '--ring-npc']:
        add('Token rings (non-text, 3:1)', fg, '--surface-deep', 3.0, '%s on map letterbox' % fg)
    # translucent HUD: text over HUD over the worst plausible map backdrops
    hud = g('--hud-bg')
    for name, back in [('white map', (255, 255, 255, 1.0)), ('mid-grey map', (128, 128, 128, 1.0)), ('black map', (0, 0, 0, 1.0))]:
        eff = over(hud, back)
        for fg in ['--text', '--text-bright', '--text-muted']:
            add('Translucent table HUD (worst-case backdrops)', fg, '(hud over %s)' % name, 4.5,
                '%s on HUD over %s' % (fg, name), bgc=eff, note='HUD alpha %.2f' % hud[3])
    return rows

def informational(theme, T):
    g = lambda k: parse(T[k])
    out = []
    out.append(('--text-disabled on --surface-1 (exempt, informational)', ratio(g('--text-disabled'), g('--surface-1'))))
    out.append(('--line-strong over --surface-1 (decorative only)', ratio(over(g('--line-strong'), g('--surface-1')), g('--surface-1'))))
    out.append(('--line over --surface-1 (decorative only)', ratio(over(g('--line'), g('--surface-1')), g('--surface-1'))))
    return out

def main():
    css = open(CSS, encoding='utf-8').read()
    themes = read_blocks(css)
    lines = []
    fails = 0; total = 0
    lines.append('# Contrast results')
    lines.append('')
    lines.append('Generated by `docs/ux/tools/contrast.py` from `public/css/tokens.css` on %s. Re-run after any colour change:' % datetime.date.today().isoformat())
    lines.append('`python3 -I docs/ux/tools/contrast.py --write`')
    lines.append('')
    lines.append('Rules: text pairs need 4.5:1 (WCAG AA, normal text). Non-text pairs (focus ring, control boundaries, bars, rings) need 3:1 (WCAG 1.4.11). A translucent colour is composited over the stated backdrop before measuring. "AAA" means 7:1 for text.')
    lines.append('')
    summary = []
    for theme in ('dark', 'light'):
        rows = build(theme, themes[theme])
        f = [r for r in rows if r[4] + 1e-9 < r[5]]
        fails += len(f); total += len(rows)
        summary.append((theme, len(rows), len(f)))
    lines.append('## Summary')
    lines.append('')
    lines.append('| Theme | Pairs checked | Failures |')
    lines.append('|---|---|---|')
    for t, n, f in summary:
        lines.append('| %s | %d | %d |' % (t, n, f))
    lines.append('')
    for theme in ('dark', 'light'):
        rows = build(theme, themes[theme])
        lines.append('## %s theme' % theme.capitalize())
        lines.append('')
        group = None
        for (grp, desc, fg, bg, r, need, note) in rows:
            if grp != group:
                group = grp
                lines.append('')
                lines.append('### %s' % grp)
                lines.append('')
                lines.append('| Pair | Foreground | Background | Ratio | Needs | Result |')
                lines.append('|---|---|---|---|---|---|')
            ok = r + 1e-9 >= need
            aaa = (' (AAA)' if r >= 7 and need == 4.5 else '')
            lines.append('| %s%s | `%s` | `%s` | %.2f:1 | %.1f | %s%s |' % (desc, (' (' + note + ')') if note else '', fg, bg, r, need, 'pass' if ok else '**FAIL**', aaa))
        lines.append('')
        lines.append('Informational (not a requirement):')
        lines.append('')
        for d, r in informational(theme, themes[theme]):
            lines.append('- %s: %.2f:1' % (d, r))
        lines.append('')
    lines.append('## Known limits of this check')
    lines.append('')
    lines.append('- It measures token pairs, not rendered pixels. Text placed over photographs or the map canvas is only covered for the translucent HUD worst cases above. Any other text over art must sit on a `--surface-*` panel or a scrim of at least 0.85 alpha.')
    lines.append('- Placeholder art slots (striped) are decorative; the label inside them is exempt but still uses `--text-muted` on `--surface-1`.')
    lines.append('- Gremlin: run axe-core or Playwright contrast scans on the built pages as a second line of defence.')
    text = '\n'.join(lines) + '\n'
    print(text)
    if '--write' in sys.argv:
        open(OUT, 'w', encoding='utf-8').write(text)
        print('wrote', OUT, file=sys.stderr)
    print('TOTAL %d pairs, %d failures' % (total, fails), file=sys.stderr)
    sys.exit(1 if fails else 0)

main()
