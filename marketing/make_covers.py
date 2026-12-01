import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
D = sys.argv[1]
SRC_P = D + '/images/2.jpg'   # portrait 2:3
SRC_L = D + '/images/3.jpg'   # landscape ~16:9
FONT = D + '/scratchpad/cover/fonts/LilitaOne-Regular.ttf'
OUT = D + '/scratchpad/cover/out/'
NAVY = (22, 42, 82)

def title(width):
    """Two-line game logo as RGBA, about `width` px wide."""
    lines = ['RAFT', 'RESCUE']
    size = int(width * 0.26)
    font = ImageFont.truetype(FONT, size)
    stroke = max(6, size // 9)
    depth = max(6, size // 10)
    pad = stroke * 3 + depth
    widths = [font.getbbox(l)[2] for l in lines]
    W = max(widths) + pad * 2
    lh = int(size * 0.98)
    H = lh * len(lines) + pad * 2 + depth
    # gradient fill (yellow -> orange)
    grad = Image.new('RGBA', (W, H))
    gd = ImageDraw.Draw(grad)
    for y in range(H):
        t = y / H
        c = (255, int(232 - 110 * t), int(80 - 60 * t), 255)
        gd.line([(0, y), (W, y)], fill=c)
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    # drop shadow
    sh = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    for i, l in enumerate(lines):
        x = (W - widths[i]) // 2
        sd.text((x, pad + i * lh + depth + stroke), l, font=font, fill=(0, 0, 0, 140), stroke_width=stroke, stroke_fill=(0, 0, 0, 140))
    img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(stroke)))
    d = ImageDraw.Draw(img)
    # 3D extrusion
    for k in range(depth, 0, -1):
        for i, l in enumerate(lines):
            x = (W - widths[i]) // 2
            d.text((x, pad + i * lh + k), l, font=font, fill=NAVY, stroke_width=stroke, stroke_fill=NAVY)
    # outline
    for i, l in enumerate(lines):
        x = (W - widths[i]) // 2
        d.text((x, pad + i * lh), l, font=font, fill=NAVY, stroke_width=stroke, stroke_fill=NAVY)
    # gradient letters
    mask = Image.new('L', (W, H), 0)
    md = ImageDraw.Draw(mask)
    for i, l in enumerate(lines):
        x = (W - widths[i]) // 2
        md.text((x, pad + i * lh), l, font=font, fill=255)
    img.paste(grad, (0, 0), mask)
    # glossy highlight on the upper part of each letter
    hl = Image.new('L', (W, H), 0)
    hd = ImageDraw.Draw(hl)
    for i, l in enumerate(lines):
        x = (W - widths[i]) // 2
        hd.text((x, pad + i * lh - size * 0.06), l, font=font, fill=255)
    hl = Image.composite(hl, Image.new('L', (W, H), 0), mask)
    band = Image.new('L', (W, H), 0)
    bd = ImageDraw.Draw(band)
    for i in range(len(lines)):
        y0 = pad + i * lh + int(size * 0.12)
        bd.rectangle([0, y0, W, y0 + int(size * 0.28)], fill=90)
    hl = Image.composite(band, Image.new('L', (W, H), 0), hl)
    img.paste(Image.new('RGBA', (W, H), (255, 255, 255, 255)), (0, 0), hl)
    img = img.rotate(4, resample=Image.BICUBIC, expand=True)
    s = width / img.width
    return img.resize((int(img.width * s), int(img.height * s)), Image.LANCZOS)

def place(base, logo, cx, top):
    base.alpha_composite(logo, (int(cx - logo.width / 2), int(top)))

# ---------------- landscape 1920x1080
L = Image.open(SRC_L).convert('RGBA')
s = 1920 / L.width
L = L.resize((1920, round(L.height * s)), Image.LANCZOS)
y0 = (L.height - 1080) // 2
L = L.crop((0, y0, 1920, y0 + 1080))
place(L, title(760), 1430, 20)
L.convert('RGB').save(OUT + 'cover-landscape-1920x1080.png')

# ---------------- portrait 1080x1920: extend the sky upwards, column by column
P = Image.open(SRC_P).convert('RGBA')
P = P.crop((0, 8, P.width, P.height))  # drop the dark top edge of the source
P = P.resize((1080, round(P.height * 1080 / P.width)), Image.LANCZOS)
ext = 1920 - P.height
ref = P.crop((540, 0, 1080, 40)).resize((1, 1)).getpixel((0, 0))
deep = (int(ref[0] * 0.72), int(ref[1] * 0.8), min(255, int(ref[2] * 1.0)))
row = P.crop((0, 2, 1080, 30)).resize((1080, 1), Image.BOX).filter(ImageFilter.GaussianBlur(30)).load()
def extended():
    c = Image.new('RGBA', (1080, 1920))
    px = c.load()
    for y in range(ext + 60):
        t = min(1, y / ext) ** 1.6
        for x in range(1080):
            r0 = row[x, 0]
            px[x, y] = tuple(int(deep[k] + (r0[k] - deep[k]) * t) for k in range(3)) + (255,)
    fade = Image.new('L', (1080, P.height), 255)
    fd = ImageDraw.Draw(fade)
    for y in range(60):
        fd.line([(0, y), (1080, y)], fill=int(255 * y / 60))
    c.paste(P, (0, ext), fade)
    return c
canvas = extended()
clean = canvas.copy()
place(canvas, title(940), 540, 90)
canvas.convert('RGB').save(OUT + 'cover-portrait-1080x1920.png')

# ---------------- square 800x800 from the extended portrait
y0 = ext + 150
SQ = clean.crop((0, y0, 1080, y0 + 1080)).resize((800, 800), Image.LANCZOS)
place(SQ, title(470), 520, 4)
SQ.convert('RGB').save(OUT + 'cover-square-800x800.png')
print('ok', ext)
