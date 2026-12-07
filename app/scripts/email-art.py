#!/usr/bin/env python3
"""Draws the images the sign-in code email uses (Figma: Email · Sign-in code, 10352:19324).

  python3 scripts/email-art.py      (needs Pillow)

Writes, at 2x, into the repo root's emails/assets/sign-in/ (served by GitHub Pages at
https://duoreels-team.github.io/duoreels-prototype/emails/assets/sign-in/…):
  header-600.png   600×250 stripe header, desktop (stripes + fade to black, no text)
  header-351.png   351×220 stripe header, phone
  header-600-blue.png, header-351-blue.png   the same in blue, for emails to editors
  cap-l/r-<h>-<colour>.png   the slanted ends of the chips in the product emails
  slant-68.png     68×72 slanted digit box, desktop (card colour in the corners, +1 px edge: 70×74)
  slant-41.png     41×48 slanted digit box, phone (43×50)
Text (DUOREELS, YOUR SIGN-IN CODE, the digits) stays real text in the email.
"""
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'emails', 'assets', 'sign-in')
X = 2          # export scale
AA = 4         # drawn bigger, then shrunk, for smooth edges

STRIPE = (0x2B, 0x21, 0x50)   # Figma: #2B2150 at 90% over black (creator emails)
STRIPE_BLUE = (0x14, 0x28, 0x4A)  # Figma: #14284A at 90% (editor emails)
CARD = (0x1C, 0x1C, 0x1E)
SLANT = (0x2C, 0x2C, 0x30)


def header(w, h, name, stripe=STRIPE, extra=0):
    """Stripes 26 wide every 54, slope 0.4663 (Figma Frame), then a black fade 15% → 95%."""
    s = X * AA
    im = Image.new('RGB', (w * s, h * s), (0, 0, 0))
    d = ImageDraw.Draw(im)
    c = tuple(round(v * 0.9) for v in stripe)
    shift = 116.5769 / 250 * h          # how far each stripe leans over the height
    for k in range(-2, (w // 54) + 4):
        x = 54 * k
        d.polygon([(x * s, 0), ((x + 26) * s, 0), ((x + 26 - shift) * s, h * s), ((x - shift) * s, h * s)], fill=c)
    im = im.resize((w * X, h * X), Image.LANCZOS)
    fade = Image.new('L', (1, h * X))
    for y in range(h * X):
        t = (y / (h * X) - 0.15) / 0.80
        fade.putpixel((0, y), round(255 * min(1, max(0, t))))
    im.paste(Image.new('RGB', im.size, (0, 0, 0)), (0, 0), fade.resize(im.size))
    if extra:  # black below the stripes: a taller header (2–3 line headline) stays black in Gmail dark mode
        tall = Image.new('RGB', (w * X, (h + extra) * X), (0, 0, 0))
        tall.paste(im, (0, 0))
        im = tall
    im.save(os.path.join(OUT, name), optimize=True)


def slant(w, h, lean, name):
    """Parallelogram like Figma's Slant: top edge from `lean` to w, bottom from 0 to w - lean."""
    s = X * AA
    b = 1   # 1 px of card colour all round, so mail apps never blend the box edge with the cell colour
    im = Image.new('RGB', ((w + 2 * b) * s, (h + 2 * b) * s), CARD)
    pts = [(lean, 0), (w, 0), (w - lean, h), (0, h)]
    ImageDraw.Draw(im).polygon([((x + b) * s, (y + b) * s) for x, y in pts], fill=SLANT)
    im.resize(((w + 2 * b) * X, (h + 2 * b) * X), Image.LANCZOS).save(os.path.join(OUT, name), optimize=True)


def cap(h, lean, color, side):
    """One slanted end of a chip (NEW PROJECT, 0:05, V3, WHO SEES WHAT…), transparent around it.
    The chip is three cells: left end · colour with the text · right end, so it fits any text."""
    s = X * AA
    rgb = tuple(int(color[i:i + 2], 16) for i in (0, 2, 4))
    im = Image.new('RGBA', (lean * s, h * s), (0, 0, 0, 0))
    pts = [(lean, 0), (lean, h), (0, h)] if side == 'l' else [(0, 0), (lean, 0), (0, h)]
    ImageDraw.Draw(im).polygon([(x * s, y * s) for x, y in pts], fill=rgb + (255,))
    im.resize((lean * X, h * X), Image.LANCZOS).save(os.path.join(OUT, f'cap-{side}-{h}-{color}.png'), optimize=True)


def tile(color):
    """8×8 of one colour, used as a background image: Gmail's dark mode recolours background colours
    (and gradients) but never images, so cards, chips, buttons and lines keep the Figma colour."""
    rgb = tuple(int(color[i:i + 2], 16) for i in (0, 2, 4))
    Image.new('RGB', (8, 8), rgb).save(os.path.join(OUT, f'bg-{color}.png'), optimize=True)


TILES = ['000000', '0b0b0d', '1c1c1e', '2c2c30', '26262a', '8e6cff', '3d8bff']
CAPS = [(32, 9, '8e6cff'), (32, 9, '3d8bff'), (28, 8, '8e6cff'), (28, 8, '3d8bff'), (26, 7, '2c2c30')]


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    header(600, 250, 'header-600.png')
    header(351, 220, 'header-351.png')
    header(600, 250, 'header-600-blue.png', STRIPE_BLUE)
    header(351, 220, 'header-351-blue.png', STRIPE_BLUE)
    # product emails: same stripes + 120 px of black below (sign-in keeps the plain ones)
    header(600, 250, 'header-600-tall.png', STRIPE, 120)
    header(351, 220, 'header-351-tall.png', STRIPE, 120)
    header(600, 250, 'header-600-blue-tall.png', STRIPE_BLUE, 120)
    header(351, 220, 'header-351-blue-tall.png', STRIPE_BLUE, 120)
    # desktop layout (week 12): 720 wide, taller stripes
    header(720, 290, 'header-720-tall.png', STRIPE, 150)
    header(720, 290, 'header-720-blue-tall.png', STRIPE_BLUE, 150)
    for t in TILES:
        tile(t)
    for h, lean, color in CAPS:
        cap(h, lean, color, 'l')
        cap(h, lean, color, 'r')
    slant(68, 72, 20, 'slant-68.png')
    slant(41, 48, 13, 'slant-41.png')
    print('drew 4 images →', os.path.relpath(OUT, ROOT))
