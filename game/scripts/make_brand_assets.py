#!/usr/bin/env python3
"""
Brand assets for the Android app and the Play listing, drawn from one mark: the moss
pawn (player) and the terracotta pawn (AI) on either side of an ochre stone wall, on
parchment. Colours match tailwind.config.js.

  python3 scripts/make_brand_assets.py icons
      launcher icons (adaptive foreground + legacy/round PNGs), splash vector, Play icon
  python3 scripts/make_brand_assets.py feature <board.png> <lang>
      Play feature graphic 1024x500 with a crop of a real board screenshot
  python3 scripts/make_brand_assets.py screenshot <in.png> <out.png>
      strip the status and navigation bars from a device capture

Run from game/. Needs Pillow and the @fontsource packages in node_modules.
"""
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

GROUND = (0x2E, 0x24, 0x19)
BARK = (0x3B, 0x2F, 0x23)
SAND = (0xE8, 0xDC, 0xC7)
OAT = (0xD4, 0xB8, 0x95)
CLAY = (0xB0, 0x8B, 0x6E)
MOSS = (0x60, 0x6C, 0x38)
TERRACOTTA = (0xC6, 0x6B, 0x3D)
OCHRE = (0xC0, 0x8E, 0x3A)

RES = 'android/app/src/main/res'
STORE = 'store-assets'
FONTS = 'node_modules/@fontsource'

# ---- the mark, in a 108-unit adaptive-icon canvas ----------------------------------------

PAWN_K = 0.55
PAWNS = [  # (centre x, base y, colour)
    (65, 50, TERRACOTTA),
    (43, 81, MOSS),
]
WALL = (30, 52.5, 78, 57.5)  # x1, y1, x2, y2
WALL_BLOCKS = 4


def bezier(p0, p1, p2, p3, n=24):
    pts = []
    for i in range(n + 1):
        t = i / n
        a = (1 - t) ** 3
        b = 3 * (1 - t) ** 2 * t
        c = 3 * (1 - t) * t ** 2
        d = t ** 3
        pts.append((a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]))
    return pts


def pawn_parts(cx, base, k):
    """Body polygon, collar box and head circle of the board pawn (GameBoard.tsx), scaled."""
    oy = base - 20 * k
    P = lambda x, y: (cx + x * k, oy + y * k)
    body = bezier(P(-15, 20), P(-15, 8), P(-8, 2), P(0, 2)) + bezier(P(0, 2), P(8, 2), P(15, 8), P(15, 20))
    collar = (*P(-10, -1), *P(10, 4))
    head = (*P(-9, -19), *P(9, -1))
    shine = (*P(-6, -16), *P(0, -10))
    shadow = (*P(-13, 18), *P(13, 23))
    return body, collar, head, shine, shadow


def draw_mark(size, bg=None, crop=None):
    """
    Render the mark. size: output pixels. bg: background colour (None = transparent).
    crop: (x0, y0, x1, y1) in 108-unit canvas coordinates to show; default whole canvas.
    """
    x0, y0, x1, y1 = crop or (0, 0, 108, 108)
    ss = 8  # supersample
    W = size * ss
    s = W / (x1 - x0)
    T = lambda x, y: ((x - x0) * s, (y - y0) * s)
    TB = lambda b: (*T(b[0], b[1]), *T(b[2], b[3]))
    img = Image.new('RGBA', (W, W), (*bg, 255) if bg else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    sw = max(1, round(1.1 * s))  # ink stroke

    # wall
    wx1, wy1, wx2, wy2 = WALL
    d.rounded_rectangle(TB((wx1 + 0.8, wy1 + 1.4, wx2 + 0.8, wy2 + 1.4)), radius=1.6 * s, fill=(*GROUND, 80))
    d.rounded_rectangle(TB(WALL), radius=1.6 * s, fill=OCHRE, outline=GROUND, width=sw)
    for i in range(1, WALL_BLOCKS):
        x = wx1 + (wx2 - wx1) * i / WALL_BLOCKS
        d.line([T(x, wy1), T(x, wy2)], fill=GROUND, width=max(1, round(1.0 * s)))
    d.line([T(wx1 + 1.6, wy1 + 1.6), T(wx2 - 1.6, wy1 + 1.6)], fill=(*SAND, 110), width=max(1, round(0.9 * s)))

    for cx, base, colour in PAWNS:
        body, collar, head, shine, shadow = pawn_parts(cx, base, PAWN_K)
        d.ellipse(TB(shadow), fill=(*GROUND, 45))
        d.polygon([T(*p) for p in body], fill=colour, outline=GROUND, width=sw)
        d.rounded_rectangle(TB(collar), radius=2.5 * PAWN_K * s, fill=colour, outline=GROUND, width=sw)
        d.ellipse(TB(head), fill=colour, outline=GROUND, width=sw)
        d.ellipse(TB(shine), fill=(*SAND, 95))

    return img.resize((size, size), Image.LANCZOS)


def grain(img, amount=10, seed=7):
    """A little paper grain so flat fills don't look digital."""
    import random
    rnd = random.Random(seed)
    w, h = img.size
    small = Image.new('L', (w // 2 + 1, h // 2 + 1))
    small.putdata([128 + rnd.randint(-amount, amount) for _ in range(small.size[0] * small.size[1])])
    noise = small.resize((w, h), Image.BILINEAR).convert('RGB')
    return ImageChops.add(img.convert('RGB'), noise, scale=1, offset=-128)


def mask_round_rect(img, radius_frac):
    m = Image.new('L', (img.width * 4, img.height * 4), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, m.width - 1, m.height - 1), radius=int(m.width * radius_frac), fill=255)
    m = m.resize(img.size, Image.LANCZOS)
    out = img.convert('RGBA')
    out.putalpha(m)
    return out


def mask_circle(img):
    m = Image.new('L', (img.width * 4, img.height * 4), 0)
    ImageDraw.Draw(m).ellipse((0, 0, m.width - 1, m.height - 1), fill=255)
    m = m.resize(img.size, Image.LANCZOS)
    out = img.convert('RGBA')
    out.putalpha(m)
    return out


LEGACY_CROP = (18, 18, 90, 90)  # the 72-unit area a launcher shows of an adaptive icon
DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}


def splash_vector():
    """The mark as a vector drawable for the Android 12+ splash (288dp canvas, 192dp visible)."""
    # map the 72-unit legacy crop onto the central 192dp of 288
    s = 192 / 72
    T = lambda x, y: (144 + (x - 54) * s, 144 + (y - 54) * s)
    hexa = lambda c, a=255: '#%02x%02x%02x%02x' % (a, *c)
    f = lambda v: ('%.2f' % v).rstrip('0').rstrip('.')
    paths = []

    def add(fill, d, stroke=None, sw=0, comment=None):
        if comment:
            paths.append('    <!-- %s -->' % comment)
        attrs = ['android:fillColor="%s"' % fill]
        if stroke:
            attrs += ['android:strokeColor="%s"' % stroke, 'android:strokeWidth="%s"' % f(sw), 'android:strokeLineJoin="round"']
        attrs.append('android:pathData="%s"' % d)
        paths.append('    <path\n        ' + '\n        '.join(attrs) + ' />')

    def circle(cx, cy, r):
        return 'M%s,%s a%s,%s 0 1,0 %s,0 a%s,%s 0 1,0 %s,0 z' % (f(cx - r), f(cy), f(r), f(r), f(2 * r), f(r), f(r), f(-2 * r))

    def rect(x1, y1, x2, y2):
        return 'M%s,%s H%s V%s H%s z' % (f(x1), f(y1), f(x2), f(y2), f(x1))

    ink = hexa(GROUND)
    sw = 1.1 * s
    add(hexa(SAND), circle(144, 144, 94), comment='parchment disc')
    wx1, wy1, wx2, wy2 = WALL
    a, b = T(wx1, wy1), T(wx2, wy2)
    add(hexa(OCHRE), rect(*a, *b), ink, sw, 'ochre stone wall')
    for i in range(1, WALL_BLOCKS):
        x = wx1 + (wx2 - wx1) * i / WALL_BLOCKS
        p, q = T(x, wy1), T(x, wy2)
        add('#00000000', 'M%s,%s V%s' % (f(p[0]), f(p[1]), f(q[1])), ink, 1.0 * s)
    names = {TERRACOTTA: 'terracotta pawn (AI)', MOSS: 'moss pawn (player)'}
    for cx, base, colour in PAWNS:
        k = PAWN_K
        oy = base - 20 * k
        P = lambda x, y: T(cx + x * k, oy + y * k)
        pts = [P(-15, 20), P(-15, 8), P(-8, 2), P(0, 2), P(8, 2), P(15, 8), P(15, 20)]
        body = 'M%s,%s C%s,%s %s,%s %s,%s C%s,%s %s,%s %s,%s z' % tuple(f(v) for pt in pts for v in pt)
        add(hexa(colour), body, ink, sw, names[colour])
        c1, c2 = P(-10, -1), P(10, 4)
        add(hexa(colour), rect(*c1, *c2), ink, sw)
        hc = P(0, -10)
        add(hexa(colour), circle(hc[0], hc[1], 9 * k * s), ink, sw)
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<!-- Launch splash mark (generated by scripts/make_brand_assets.py): the moss and terracotta\n'
        '     pawns across an ochre stone wall on a parchment disc. Drawn inside the central 192dp\n'
        '     of the 288dp canvas so the Android 12+ mask keeps it whole. -->\n'
        '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '    android:width="288dp"\n'
        '    android:height="288dp"\n'
        '    android:viewportWidth="288"\n'
        '    android:viewportHeight="288">\n' + '\n'.join(paths) + '\n</vector>\n'
    )


def make_icons():
    for name, k in DENSITIES.items():
        d = os.path.join(RES, 'mipmap-' + name)
        fg = int(108 * k)
        draw_mark(fg).save(os.path.join(d, 'ic_launcher_foreground.png'))
        lg = int(48 * k)
        full = draw_mark(lg, bg=SAND, crop=LEGACY_CROP)
        mask_round_rect(full, 0.18).save(os.path.join(d, 'ic_launcher.png'))
        mask_circle(full).save(os.path.join(d, 'ic_launcher_round.png'))
    with open(os.path.join(RES, 'values/ic_launcher_background.xml'), 'w') as fh:
        fh.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
                 '    <!-- Parchment behind the launcher mark (tailwind "sand"). -->\n'
                 '    <color name="ic_launcher_background">#E8DCC7</color>\n</resources>\n')
    with open(os.path.join(RES, 'drawable/splash_icon.xml'), 'w') as fh:
        fh.write(splash_vector())
    os.makedirs(STORE, exist_ok=True)
    # Play icon: 512x512 full-bleed square; Play applies its own corner mask.
    draw_mark(512, bg=SAND, crop=LEGACY_CROP).convert('RGB').save(os.path.join(STORE, 'icon-512.png'))
    print('icons, splash and store icon written')


def font(name, size):
    return ImageFont.truetype(os.path.join(FONTS, name), size)


TAGLINES = {
    'ko': ('벽을 세워 AI보다 먼저 도착하세요!', 'nanum-myeongjo/files/nanum-myeongjo-korean-700-normal.woff'),
    'en': ('Build walls and reach the far side before the AI!', 'im-fell-english/files/im-fell-english-latin-400-normal.woff'),
}


def walnut(w, h):
    img = Image.new('RGB', (w, h), GROUND)
    glow = Image.new('L', (w, h), 0)
    ImageDraw.Draw(glow).ellipse((-w * 0.2, -h * 0.6, w * 0.8, h * 1.1), fill=60)
    glow = glow.filter(ImageFilter.GaussianBlur(h / 4))
    img = Image.composite(Image.new('RGB', (w, h), BARK), img, glow.point(lambda v: min(255, v * 4)))
    return grain(img, 6)


def make_feature(board_png, lang):
    W, H = 1024, 500
    img = walnut(W, H)
    d = ImageDraw.Draw(img)
    # left: title, rule, tagline
    title = font('im-fell-english-sc/files/im-fell-english-sc-latin-400-normal.woff', 96)
    d.text((64, 128), 'Quoridor', font=title, fill=SAND)
    d.line([(70, 256), (190, 256)], fill=OCHRE, width=3)
    text, fpath = TAGLINES[lang]
    tf = font(fpath, 30 if lang == 'ko' else 32)
    # wrap the tagline into the left column
    words, lines, cur = text.split(' '), [], ''
    for wd in words:
        trial = (cur + ' ' + wd).strip()
        if d.textlength(trial, font=tf) > 450 and cur:
            lines.append(cur)
            cur = wd
        else:
            cur = trial
    lines.append(cur)
    for i, ln in enumerate(lines):
        d.text((70, 282 + i * 46), ln, font=tf, fill=OAT)
    # right: the real board, tilted slightly, with a soft shadow
    board = Image.open(board_png).convert('RGB')
    bh = 372
    board = board.resize((bh, bh), Image.LANCZOS)
    mask = Image.new('L', (bh * 4, bh * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, bh * 4 - 1, bh * 4 - 1), radius=64, fill=255)
    mask = mask.resize((bh, bh), Image.LANCZOS)
    tile = Image.new('RGBA', (bh, bh))
    tile.paste(board, (0, 0), mask)
    tile = tile.rotate(-4, resample=Image.BICUBIC, expand=True)
    shadow = Image.new('RGBA', tile.size, (0, 0, 0, 0))
    shadow.putalpha(tile.getchannel('A').point(lambda v: v * 0.55))
    shadow = shadow.filter(ImageFilter.GaussianBlur(14))
    px, py = W - tile.width - 44, (H - tile.height) // 2
    img.paste(shadow, (px + 8, py + 16), shadow)
    img.paste(tile, (px, py), tile)
    out = os.path.join(STORE, lang, 'feature-graphic-1024x500.png')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    img.save(out)
    print('wrote', out)


def make_screenshot(src, dst, top=110, bottom=126):
    """Drop the status bar (clock, charging icons) and the navigation bar from a capture."""
    im = Image.open(src).convert('RGB')
    im = im.crop((0, top, im.width, im.height - bottom))
    os.makedirs(os.path.dirname(dst) or '.', exist_ok=True)
    im.save(dst)
    print('wrote', dst, im.size)


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'icons':
        make_icons()
    elif cmd == 'feature':
        make_feature(sys.argv[2], sys.argv[3])
    elif cmd == 'screenshot':
        make_screenshot(sys.argv[2], sys.argv[3])
    else:
        print(__doc__)
        sys.exit(1)
