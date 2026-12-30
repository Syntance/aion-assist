"""Cuts the class emblems (coloured line icons) out of a screenshot of the class filter of the official site.

Usage: python tools/gen-class-icons.py <class-filter.png>
  The screenshot (859 x 87): the first row holds Gladiator, Templar, Assassin, Ranger, Sorcerer, Spiritmaster, Cleric and
  Chanter, the second row the selected Brawler (on an orange pill, so its box stays inside the pill's edge).

The emblems are the game's artwork (NCSOFT); the images are not stored in this repository. Without them the overlay
falls back to the emblems drawn in ClassIcon.tsx. Boxes are (left, top, right, bottom) in the screenshot.
"""
import sys
from pathlib import Path

from PIL import Image

BOXES = {
    'gladiator': (19, 8, 45, 36),
    'templar': (129, 8, 154, 35),
    'assassin': (230, 9, 256, 35),
    'ranger': (335, 9, 362, 35),
    'sorcerer': (432, 8, 460, 35),
    'spiritmaster': (537, 8, 564, 35),
    'cleric': (665, 8, 692, 35),
    'chanter': (753, 9, 779, 35),
    'brawler': (20, 50, 46, 75),
}
OUT = Path('src/renderer/src/assets/classes')
OUT.mkdir(parents=True, exist_ok=True)
SIZE = 96


def cut(src: Image.Image, name: str, box: tuple[int, int, int, int]) -> None:
    crop = src.crop(box)
    w, h = crop.size
    px = crop.load()
    border = [px[x, y] for x in range(w) for y in (0, h - 1)] + [px[x, y] for y in range(h) for x in (0, w - 1)]
    bg = tuple(sorted(c[i] for c in border)[len(border) // 2] for i in range(3))
    out = Image.new('RGBA', (w, h))
    op = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            dist = max(abs(r - bg[0]), abs(g - bg[1]), abs(b - bg[2]))
            a = max(0.0, min(1.0, (dist - 14) / 46))
            if a <= 0:
                op[x, y] = (0, 0, 0, 0)
                continue
            col = [max(0, min(255, round((c - bgc * (1 - a)) / a))) for c, bgc in zip((r, g, b), bg)]
            op[x, y] = (col[0], col[1], col[2], round(a * 255))
    bbox = out.getbbox()
    if bbox:
        out = out.crop(bbox)
    scale = (SIZE - 8) / max(out.size)
    out = out.resize((max(1, round(out.width * scale)), max(1, round(out.height * scale))), Image.LANCZOS)
    canvas = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    canvas.paste(out, ((SIZE - out.width) // 2, (SIZE - out.height) // 2), out)
    canvas.save(OUT / f'{name}.png', optimize=True)
    print(name, box, 'bg', bg)


source = Image.open(sys.argv[1]).convert('RGB')
for name, box in BOXES.items():
    cut(source, name, box)
