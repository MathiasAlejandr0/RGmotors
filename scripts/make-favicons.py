"""Genera favicon.ico, apple-touch y og-image desde public/logo.png."""
from __future__ import annotations

from pathlib import Path
from urllib.request import urlretrieve

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
LOGO = PUBLIC / "logo.png"
LIVE = "https://www.rgmotorschile.cl/logo.png"


def square_on_black(src: Image.Image, size: int, pad_ratio: float = 0.14) -> Image.Image:
    src = src.convert("RGBA")
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 255))
    inner = int(size * (1 - pad_ratio * 2))
    fitted = src.copy()
    fitted.thumbnail((inner, inner), Image.Resampling.LANCZOS)
    x = (size - fitted.width) // 2
    y = (size - fitted.height) // 2
    canvas.alpha_composite(fitted, (x, y))
    return canvas


def main() -> None:
    if not LOGO.exists():
        PUBLIC.mkdir(parents=True, exist_ok=True)
        urlretrieve(LIVE, LOGO)

    mark = Image.open(LOGO)
    square_on_black(mark, 512, 0.12).save(PUBLIC / "favicon-512.png", "PNG")
    square_on_black(mark, 192, 0.12).save(PUBLIC / "favicon-192.png", "PNG")
    square_on_black(mark, 48, 0.1).save(PUBLIC / "favicon-48.png", "PNG")
    square_on_black(mark, 32, 0.08).save(PUBLIC / "favicon-32.png", "PNG")
    square_on_black(mark, 180, 0.12).save(PUBLIC / "apple-touch-icon.png", "PNG")

    ico_sizes = [16, 32, 48]
    ico = [square_on_black(mark, s, 0.08) for s in ico_sizes]
    ico[0].save(
        PUBLIC / "favicon.ico",
        format="ICO",
        sizes=[(s, s) for s in ico_sizes],
        append_images=ico[1:],
    )

    og = Image.new("RGB", (1200, 630), (8, 8, 8))
    word = mark.convert("RGBA")
    word.thumbnail((720, 280), Image.Resampling.LANCZOS)
    og.paste(word, ((1200 - word.width) // 2, (630 - word.height) // 2), word)
    ImageDraw.Draw(og).rectangle((0, 0, 1199, 629), outline=(14, 98, 212), width=2)
    og.save(PUBLIC / "og-image.png", "PNG", optimize=True)
    print("ok favicon.ico apple-touch-icon.png og-image.png")


if __name__ == "__main__":
    main()
