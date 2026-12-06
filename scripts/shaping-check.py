"""
Ligature-integrity and colour check for the red-diacritic renderer.

Renders docs/tests/shaping.html in every headless Chromium-family browser it
can find (Chrome, Edge) and asserts:

  1. ALIGNMENT  overlay (mono) vs plain text: every ink pixel of one lies
                within 1px of ink in the other. Proves the stripped top layer
                sits exactly on the vocalised base layer, so letters stay
                joined and marks stay attached.
  2. COLOUR     the overlay paints the diacritics red (plenty of red pixels).
  3. NO FRINGE  with marks removed, the overlay shows (almost) no red, so the
                red base layer does not leak around the ink letters.
  4. CONTROL    a deliberately broken renderer (marks in inline-block spans,
                which forces separate shaping) IS flagged by check 1. This
                proves the test is sensitive enough to catch broken joins.

It also reports what the naive <span> approach does in this engine. In Blink
the joins survive, but the span colour is ignored: the engine paints a whole
grapheme cluster (letter + marks) in the letter's colour. That is why the app
uses the overlay technique.

Usage:  python scripts/shaping-check.py [--out DIR]
Needs:  Pillow (pip install pillow)
"""
import argparse
import os
import pathlib
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops, ImageFilter

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGE = (ROOT / "docs" / "tests" / "shaping.html").as_uri()

CANDIDATES = [
    ("chrome", r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
    ("edge", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
    ("chrome", "/usr/bin/google-chrome"),
    ("chromium", "/usr/bin/chromium"),
    ("chromium", "/usr/bin/chromium-browser"),
    ("chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
]

RED_MIN = 2000        # red pixels expected (2x scale) when marks are coloured
FRINGE_MAX = 60       # tolerated red pixels on letters-only text


def shoot(browser, query, out_png, scale):
    subprocess.run(
        [
            browser, "--headless=new", "--disable-gpu", "--hide-scrollbars",
            "--no-first-run", "--no-default-browser-check",
            f"--force-device-scale-factor={scale}", "--window-size=900,1500",
            "--virtual-time-budget=4000", f"--screenshot={out_png}",
            f"{PAGE}?{query}&report=0",
        ],
        check=True, capture_output=True, timeout=90,
    )
    return Image.open(out_png).convert("RGB")


def ink(img):
    return img.convert("L").point(lambda v: 255 if v < 128 else 0)


def structural_mismatch(a, b, tol_px=1):
    """
    Ink pixels in one image with no ink within `tol_px` in the other.
    Sub-pixel rasterisation drift (anti-aliasing) is harmless and ignored;
    broken joins swap glyph shapes and produce mismatches many px wide.
    """
    size = 2 * tol_px + 1
    ia, ib = ink(a), ink(b)
    da, db = ia.filter(ImageFilter.MaxFilter(size)), ib.filter(ImageFilter.MaxFilter(size))
    return (ImageChops.subtract(ia, db).histogram()[255]
            + ImageChops.subtract(ib, da).histogram()[255])


def red_pixels(img):
    """Count *visibly* red pixels: red dominates green and blue by > 40 and
    the red channel itself is > 90. The intensity floor ignores near-black
    pixels whose red channel drifts by a few levels under LCD subpixel
    anti-aliasing on dark backgrounds (e.g. (67,20,24) vs (43,20,24)); real
    #D32F2F / #FF6B6B marks or fringes clear it easily."""
    return _red_mask(img).histogram()[255]


def redder_than(img, ref, margin=40):
    """Per-pixel: pixels of `img` that are visibly red AND whose red channel
    exceeds the same pixel in `ref` by > margin. Used for the fringe test: the
    overlay's letters are pixel-aligned with plain text (alignment check), so
    any real leak of the red layer shows up as a large per-pixel red gain,
    while LCD subpixel-AA fringes present in plain text cancel out."""
    r, _, _ = img.split()
    rr, _, _ = ref.split()
    gain = ImageChops.subtract(r, rr).point(lambda v: 255 if v > margin else 0)
    return ImageChops.multiply(gain, _red_mask(img)).histogram()[255]


def _red_mask(img):
    r, g, b = img.split()
    dom = ImageChops.subtract(r, ImageChops.lighter(g, b)).point(lambda v: 255 if v > 40 else 0)
    bright = r.point(lambda v: 255 if v > 90 else 0)
    return ImageChops.multiply(dom, bright)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=tempfile.mkdtemp(prefix="shaping-"))
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)

    found = [(n, p) for n, p in CANDIDATES if os.path.exists(p)]
    if not found:
        print("No Chromium-family browser found; skipping.")
        return 0

    failures = 0
    for name, path in found:
        for scale in (1, 2):
            tag = f"{name}@{scale}x"
            k = scale * scale  # pixel counts scale with area

            def s(key, q):
                return shoot(path, q, os.path.join(args.out, f"{name}-{scale}x-{key}.png"), scale)

            plain = s("plain", "mode=plain&mono=1")
            overlay_mono = s("overlay-mono", "mode=overlay&mono=1")
            broken = s("broken", "mode=broken&mono=1")
            overlay = s("overlay", "mode=overlay")
            overlay_dark = s("overlay-dark", "mode=overlay&theme=dark")
            letters = s("overlay-letters", "mode=overlay&letters=1")
            letters_dark = s("overlay-letters-dark", "mode=overlay&letters=1&theme=dark")
            span = s("span", "mode=span")
            span_mono = s("span-mono", "mode=span&mono=1")
            # Baselines: black text with no colouring at all. On 1x Windows,
            # LCD subpixel anti-aliasing gives black glyphs coloured edges, so
            # red counts are always measured relative to these.
            base = red_pixels(plain)
            base_dark = red_pixels(s("plain-dark", "mode=plain&mono=1&theme=dark"))
            plain_l = s("plain-letters", "mode=plain&mono=1&letters=1")
            plain_ld = s("plain-letters-dark", "mode=plain&mono=1&letters=1&theme=dark")

            align = structural_mismatch(plain, overlay_mono)
            ctrl = structural_mismatch(plain, broken)
            marks_l, marks_d = red_pixels(overlay) - base, red_pixels(overlay_dark) - base_dark
            fringe_l, fringe_d = redder_than(letters, plain_l), redder_than(letters_dark, plain_ld)
            span_red = red_pixels(span) - base

            checks = {
                "alignment": align == 0,
                "red marks (light)": marks_l >= RED_MIN * k / 4,
                "red marks (dark)": marks_d >= RED_MIN * k / 4,
                "no fringe (light)": fringe_l <= FRINGE_MAX * k,
                "no fringe (dark)": fringe_d <= FRINGE_MAX * k,
                "control detected": ctrl > 0,
            }
            ok = all(checks.values())
            failures += 0 if ok else 1
            print(f"{'PASS' if ok else 'FAIL'}  {tag}")
            print(f"      overlay alignment mismatch: {align} px | red mark px light/dark: {marks_l}/{marks_d} | "
                  f"fringe px light/dark: {fringe_l}/{fringe_d} | broken-control mismatch: {ctrl} px")
            for kname, v in checks.items():
                if not v:
                    print(f"      failed: {kname}")
            print(f"      (info) naive <span> mode: joins intact = {structural_mismatch(plain, span_mono) == 0}, "
                  f"red mark px = {span_red}  <- ~0 means the engine ignores colour on marks")
    print(f"\nScreenshots in: {args.out}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
