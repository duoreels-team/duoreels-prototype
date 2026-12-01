#!/usr/bin/env python3
"""Draws the images the sign-in code email uses (Figma: Email · Sign-in code, 10352:19324).

  python3 scripts/email-art.py      (needs Pillow)

Writes, at 2x, into the repo root's emails/assets/sign-in/ (served by GitHub Pages at
https://duoreels-team.github.io/duoreels-prototype/emails/assets/sign-in/…):
  header-600.png   600×250 stripe header, desktop (stripes + fade to black, no text)
  header-351.png   351×220 stripe header, phone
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

STRIPE = (0x2B, 0x21, 0x50)   # Figma: #2B2150 at 90% over black
CARD = (0x1C, 0x1C, 0x1E)
SLANT = (0x2C, 0x2C, 0x30)


def header(w, h, name):
    """Stripes 26 wide every 54, slope 0.4663 (Figma Frame), then a black fade 15% → 95%."""
    s = X * AA
    im = Image.new('RGB', (w * s, h * s), (0, 0, 0))
    d = ImageDraw.Draw(im)
    c = tuple(round(v * 0.9) for v in STRIPE)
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
    im.save(os.path.join(OUT, name), optimize=True)


def slant(w, h, lean, name):
    """Parallelogram like Figma's Slant: top edge from `lean` to w, bottom from 0 to w - lean."""
    s = X * AA
    b = 1   # 1 px of card colour all round, so mail apps never blend the box edge with the cell colour
    im = Image.new('RGB', ((w + 2 * b) * s, (h + 2 * b) * s), CARD)
    pts = [(lean, 0), (w, 0), (w - lean, h), (0, h)]
    ImageDraw.Draw(im).polygon([((x + b) * s, (y + b) * s) for x, y in pts], fill=SLANT)
    im.resize(((w + 2 * b) * X, (h + 2 * b) * X), Image.LANCZOS).save(os.path.join(OUT, name), optimize=True)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    header(600, 250, 'header-600.png')
    header(351, 220, 'header-351.png')
    slant(68, 72, 20, 'slant-68.png')
    slant(41, 48, 13, 'slant-41.png')
    print('drew 4 images →', os.path.relpath(OUT, ROOT))
