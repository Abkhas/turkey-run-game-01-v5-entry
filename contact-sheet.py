#!/usr/bin/env python3
"""contact-sheet.py — build contact-sheet.jpg from the 4 screenshots.
Fresh tooling for this entry. Layout: cover on top (1280x720), the other
three in a row beneath it — the judge's dossier-view shape."""
import os
from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
SHOTS = os.path.join(ROOT, 'screenshots')

def load(name):
    p = os.path.join(SHOTS, name)
    return Image.open(p).convert('RGB')

def main():
    names = ['01-cover.jpg', '02-run.jpg', '03-board.jpg', '04-title.jpg']
    existing = [n for n in names if os.path.exists(os.path.join(SHOTS, n))]
    if not existing:
        print('no shots yet, skipping contact sheet')
        return
    cover = load(existing[0])
    smalls = [load(n) for n in existing[1:]]
    W, H = 1280, 720
    cover_r = cover.resize((W, 480), Image.LANCZOS)
    sheet = Image.new('RGB', (W, H), (20, 12, 6))
    sheet.paste(cover_r, (0, 0))
    sw, sh = 416, 234
    for i, s in enumerate(smalls):
        sheet.paste(s.resize((sw, sh), Image.LANCZOS), (8 + i * (sw + 8), 488))
    out = os.path.join(ROOT, 'contact-sheet.jpg')
    sheet.save(out, 'JPEG', quality=82)
    print('contact sheet:', out, os.path.getsize(out), 'B')

if __name__ == '__main__':
    main()
