#!/usr/bin/env python3
"""
Prepare photographs for bsurmanski.ca's Photography Showcase.

Runs locally BEFORE committing images (never commit full-resolution masters to git):
  1. Resizes long edge to max 1600px (sharp on Retina, too low-res for prints).
  2. Strips GPS & private EXIF while writing Copyright / Artist metadata.
  3. Optionally embeds a subtle, low-opacity visible corner signature.
  4. Optionally embeds a secret-keyed invisible DCT mid-frequency forensic
     watermark (survives WebP/JPEG recompression; verify via verify_watermark.py).
  5. Optionally appends an entry into data/photos.json.

Usage:
  export PHOTO_WM_KEY="your-private-passphrase-never-commit-this"
  python3 scripts/prep_photos.py input.jpg \
      --title "Rue Saint-Louis Rooftops" \
      --format "6x6 Film" \
      --category "6x6 Film" \
      --camera "Bronica SQ-A · 120 Color" \
      --location "Québec City, QC" \
      --year 2020 \
      --add-to-json
"""

import argparse
import hashlib
import json
import math
import os
import random
import re
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps

# Precompute 8x8 orthonormal 2D DCT basis matrices for mid-frequency pair (2,3) and (3,2)
def _dct_basis(u: int, v: int):
    cu = math.sqrt(1.0 / 8.0) if u == 0 else math.sqrt(2.0 / 8.0)
    cv = math.sqrt(1.0 / 8.0) if v == 0 else math.sqrt(2.0 / 8.0)
    mat = []
    for y in range(8):
        row = []
        cy = math.cos((2 * y + 1) * v * math.pi / 16.0)
        for x in range(8):
            cx = math.cos((2 * x + 1) * u * math.pi / 16.0)
            row.append(cu * cv * cx * cy)
        mat.append(row)
    return mat

BASIS_A = _dct_basis(2, 3)
BASIS_B = _dct_basis(3, 2)
DIFF_BASIS = [[BASIS_A[y][x] - BASIS_B[y][x] for x in range(8)] for y in range(8)]
# ||DIFF_BASIS||_F^2 = 2.0 since BASIS_A and BASIS_B are orthonormal and orthogonal


def watermark_schedule(secret_key: str, num_blocks: int = 400):
    """Deterministically derive (rx, ry, sign) block coordinates from secret_key."""
    seed = int.from_bytes(hashlib.sha256(secret_key.encode("utf-8")).digest()[:8], "big")
    rng = random.Random(seed)
    items = []
    for _ in range(num_blocks):
        # Normalized coords in [0.08, 0.90] avoiding extreme corners
        rx = 0.08 + rng.random() * 0.82
        ry = 0.08 + rng.random() * 0.82
        sign = 1.0 if rng.random() < 0.5 else -1.0
        items.append((rx, ry, sign))
    return items


def embed_forensic_watermark(im: Image.Image, secret_key: str, strength: float = 20.0, num_blocks: int = 400) -> Image.Image:
    """Embed a secret-keyed spread-spectrum DCT mid-frequency watermark into RGB image."""
    rgb = im.convert("RGB")
    w, h = rgb.size
    if w < 128 or h < 128:
        return rgb

    px = rgb.load()
    used = set()
    schedule = watermark_schedule(secret_key, num_blocks)

    for rx, ry, sign in schedule:
        bx = (int(rx * (w - 8)) // 8) * 8
        by = (int(ry * (h - 8)) // 8) * 8
        if (bx, by) in used or bx < 0 or by < 0 or bx + 8 > w or by + 8 > h:
            continue
        used.add((bx, by))

        # Compute differential mid-frequency projection <Y, BASIS_A - BASIS_B>
        proj = 0.0
        for dy in range(8):
            row_d = DIFF_BASIS[dy]
            py = by + dy
            for dx in range(8):
                r, g, b = px[bx + dx, py]
                y_val = 0.299 * r + 0.587 * g + 0.114 * b
                proj += y_val * row_d[dx]

        target = sign * strength
        if proj * sign >= strength:
            continue

        # ||DIFF_BASIS||^2 == 2.0, so step = (target - proj) / 2.0
        alpha = (target - proj) * 0.5
        for dy in range(8):
            row_d = DIFF_BASIS[dy]
            py = by + dy
            for dx in range(8):
                delta = int(round(alpha * row_d[dx]))
                if delta == 0:
                    continue
                r, g, b = px[bx + dx, py]
                px[bx + dx, py] = (
                    max(0, min(255, r + delta)),
                    max(0, min(255, g + delta)),
                    max(0, min(255, b + delta)),
                )

    return rgb


def stamp_visible_watermark(im: Image.Image, text: str = "© B. Surmanski", opacity: float = 0.24) -> Image.Image:
    """Stamp a restrained, low-opacity bottom-right corner signature."""
    base = im.convert("RGBA")
    w, h = base.size
    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    font_size = max(14, int(min(w, h) * 0.022))
    font = None
    for candidate in [
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/System/Library/Fonts/Menlo.ttc",
        "/System/Library/Fonts/Helvetica.ttc",
    ]:
        if os.path.exists(candidate):
            try:
                font = ImageFont.truetype(candidate, font_size)
                break
            except Exception:
                pass
    if font is None:
        font = ImageFont.load_default()

    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    pad_x = max(16, int(w * 0.02))
    pad_y = max(14, int(h * 0.02))
    x = w - tw - pad_x
    y = h - th - pad_y

    alpha_fg = max(0, min(255, int(round(opacity * 255))))
    alpha_bg = max(0, min(255, int(round(opacity * 210))))
    draw.text((x + 1, y + 1), text, font=font, fill=(0, 0, 0, alpha_bg))
    draw.text((x, y), text, font=font, fill=(255, 255, 255, alpha_fg))

    return Image.alpha_composite(base, overlay).convert("RGB")


def infer_aspect(w: int, h: int) -> str:
    r = w / float(h)
    if 0.9 <= r <= 1.12:
        return "1:1"
    if r >= 1.38:
        return "3:2"
    return "4:3"


def slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s or "photo"


def build_clean_exif(author: str = "Brandon Surmanski", site: str = "bsurmanski.ca") -> bytes:
    """Create minimal EXIF containing only Artist & Copyright (stripping GPS/serials)."""
    exif = Image.Exif()
    exif[0x013B] = author  # Artist
    exif[0x8298] = f"Copyright (c) {author}. All Rights Reserved. {site}"  # Copyright
    return exif.tobytes()


def main():
    p = argparse.ArgumentParser(description="Prepare web-safe, watermarked photos for bsurmanski.ca")
    p.add_argument("input", help="Path to source high-res photograph (kept offline)")
    p.add_argument("--out", help="Output path (default: static/images/photos/<slug>.webp)")
    p.add_argument("--title", required=True, help="Photo title")
    p.add_argument("--format", default="35mm Film", help="Format label, e.g. '6×6 Film · 1:1' or '35mm · 3:2'")
    p.add_argument("--category", default="Film", help="Filter category, e.g. '6×6 Film', '35mm', 'Digital'")
    p.add_argument("--camera", default="", help="Camera / lens / stock note")
    p.add_argument("--location", default="", help="Location label")
    p.add_argument("--year", default="", help="Year taken")
    p.add_argument("--max-edge", type=int, default=1600, help="Max long-edge pixels (default: 1600)")
    p.add_argument("--quality", type=int, default=84, help="WebP/JPEG quality (default: 84)")
    p.add_argument("--watermark-text", default="© B. Surmanski", help="Visible corner watermark text")
    p.add_argument("--watermark-opacity", type=float, default=0.24, help="Visible watermark opacity 0..1 (default: 0.24)")
    p.add_argument("--no-visible-wm", action="store_true", help="Skip visible corner watermark")
    p.add_argument("--wm-key", default=os.environ.get("PHOTO_WM_KEY", ""), help="Secret key for hidden forensic DCT watermark (or set PHOTO_WM_KEY)")
    p.add_argument("--wm-strength", type=float, default=20.0, help="Forensic DCT embedding strength (default: 20.0)")
    p.add_argument("--add-to-json", action="store_true", help="Append entry to data/photos.json")
    args = p.parse_args()

    repo_root = Path(__file__).resolve().parent.parent
    src = Path(args.input)
    if not src.exists():
        sys.exit(f"Input file not found: {src}")

    im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
    w, h = im.size
    long_edge = max(w, h)
    if long_edge > args.max_edge:
        scale = args.max_edge / float(long_edge)
        im = im.resize((int(round(w * scale)), int(round(h * scale))), Image.LANCZOS)

    if args.wm_key:
        im = embed_forensic_watermark(im, args.wm_key, strength=args.wm_strength)
        print("Embedded hidden forensic DCT watermark.")
    else:
        print("Note: PHOTO_WM_KEY not set — skipping hidden forensic watermark.")

    if not args.no_visible_wm:
        im = stamp_visible_watermark(im, text=args.watermark_text, opacity=args.watermark_opacity)

    slug = slugify(args.title)
    out_path = Path(args.out) if args.out else repo_root / "static" / "images" / "photos" / f"{slug}.webp"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    exif_bytes = build_clean_exif()
    ext = out_path.suffix.lower()
    if ext == ".webp":
        im.save(out_path, format="WEBP", quality=args.quality, method=6, exif=exif_bytes)
    else:
        im.save(out_path, format="JPEG", quality=args.quality, optimize=True, exif=exif_bytes)

    aspect = infer_aspect(*im.size)
    print(f"Saved {out_path} ({im.size[0]}x{im.size[1]}, aspect={aspect}, {out_path.stat().st_size / 1024:.1f} KB)")

    if args.add_to_json:
        json_path = repo_root / "data" / "photos.json"
        entries = json.loads(json_path.read_text(encoding="utf-8")) if json_path.exists() else []
        rel_img = "/" + out_path.relative_to(repo_root / "static").as_posix()
        entry = {
            "title": args.title,
            "image": rel_img,
            "aspect": aspect,
            "format": args.format,
            "category": args.category,
            "camera": args.camera,
            "location": args.location,
            "year": str(args.year),
        }
        entries.insert(0, entry)
        json_path.write_text(json.dumps(entries, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Added entry to {json_path}")


if __name__ == "__main__":
    main()
