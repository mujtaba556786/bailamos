#!/usr/bin/env python3
"""Builds the menu book (/speisekarte-buch) from the print PDF.

Usage:  python3 scripts/build-menu-book.py <menu.pdf> <version>     e.g.  ... Bailamos_Master.pdf v2
Needs:  poppler (pdftoppm) and Pillow:  brew install poppler && pip3 install pillow

Writes public/speisekarte-buch/<version>/:
  seite-NN-s.webp (760 px, phones), seite-NN-l.webp (1240 px, desktop/zoom), bailamos-speisekarte.pdf (A4, ~5 MB).
Then set MENU_BOOK_VERSION (and MENU_BOOK_PAGES / PAGE_TITLES / CHAPTERS if the pages changed) in lib/menu-book.ts,
run npm run test:menu-book, check /speisekarte-buch locally and deploy.

FIXES holds one-off corrections for a specific print version (v1: a doubled "nes" on page 7, two internal draft
notes on page 14). Check every page of a new PDF yourself and remove draft notes in the PDF before running this.
"""
import os, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFont

DPI = 200
S = DPI / 72  # pixels per PDF point
FONT_DIR = "/usr/share/fonts/truetype/dejavu"  # macOS: point this at a folder with DejaVuSerif-Bold.ttf / DejaVuSans-Bold.ttf

def fill_from_row(im, box, src_y):
    """Paints a box with the colours of the pixel row just above it (keeps the paper's gradient)."""
    x0, y0, x1, y1 = box
    px = im.load()
    for x in range(x0, x1):
        c = px[x, src_y]
        for y in range(y0, y1):
            px[x, y] = c

def fix_v1_page7(im):
    # Heading "57. Steak con Champiñones": the print PDF overprints an extra "nes". Repaint and redraw it in the PDF's font.
    x0, x1, y0, y1 = int(65 * S), int(345 * S), int(257 * S), int(286 * S)
    red = min((im.getpixel((x, int(272 * S))) for x in range(int(70 * S), int(120 * S))), key=sum)
    fill_from_row(im, (x0, y0, x1, y1), y0 - 3)
    d = ImageDraw.Draw(im)
    text, target = "Steak con Champiñones", (310.118 - 67.514) * S
    serif = os.path.join(FONT_DIR, "DejaVuSerif-Bold.ttf")
    size = 10
    while ImageFont.truetype(serif, size + 1).getlength(text) <= target:
        size += 1
    f = ImageFont.truetype(serif, size)
    asc, desc = f.getmetrics()
    top = 260.4952 * S + ((281.6092 - 260.4952) * S - (asc + desc)) / 2
    d.text((67.514 * S, top), text, font=f, fill=red)
    small = ImageFont.truetype(os.path.join(FONT_DIR, "DejaVuSans-Bold.ttf"), int(size * 0.42))
    d.text((67.514 * S + f.getlength(text) + 6, top + 2), "(G,J)", font=small, fill=(30, 30, 30))

def fix_v1_page14(im):
    # Removes "Arbeitsversion: … prüfen." and "Desserts: vorläufige Kürzel …" under the allergen list.
    s = im.width / 703
    fill_from_row(im, (int(36 * s), int(812 * s), int(680 * s), int(845 * s)), int(809 * s))

FIXES = {"v1": {7: fix_v1_page7, 14: fix_v1_page14}}

def main(pdf, version):
    out = os.path.join("public", "speisekarte-buch", version)
    os.makedirs(out, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["pdftoppm", "-r", str(DPI), "-png", pdf, os.path.join(tmp, "p")], check=True)
        files = sorted(f for f in os.listdir(tmp) if f.endswith(".png"))
        pdf_pages = []
        for i, name in enumerate(files, start=1):
            im = Image.open(os.path.join(tmp, name)).convert("RGB")
            fix = FIXES.get(version, {}).get(i)
            if fix:
                fix(im)
            for tag, width, quality in (("s", 760, 76), ("l", 1240, 80)):
                im.resize((width, round(im.height * width / im.width)), Image.LANCZOS).save(
                    os.path.join(out, f"seite-{i:02d}-{tag}.webp"), "WEBP", quality=quality, method=6)
            pdf_pages.append(im.resize((1400, round(im.height * 1400 / im.width)), Image.LANCZOS))
        pdf_pages[0].save(os.path.join(out, "bailamos-speisekarte.pdf"), "PDF", save_all=True, append_images=pdf_pages[1:],
                          resolution=1400 / 8.2677, quality=72, optimize=True)
    print(f"{len(files)} pages written to {out}")

if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
