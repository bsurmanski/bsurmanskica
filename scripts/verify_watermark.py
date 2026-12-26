#!/usr/bin/env python3
"""
Detect the hidden DCT mid-frequency forensic watermark embedded by prep_photos.py.

Usage:
  export PHOTO_WM_KEY="your-private-passphrase-never-commit-this"
  python3 scripts/verify_watermark.py suspect_repost.jpg
"""

import argparse
import math
import os
import sys
from pathlib import Path
from PIL import Image, ImageOps

from prep_photos import DIFF_BASIS, watermark_schedule


def detect_watermark(im: Image.Image, secret_key: str, num_blocks: int = 400):
    rgb = im.convert("RGB")
    w, h = rgb.size
    px = rgb.load()
    used = set()
    schedule = watermark_schedule(secret_key, num_blocks)

    matches = 0
    total = 0
    for rx, ry, sign in schedule:
        bx = (int(rx * (w - 8)) // 8) * 8
        by = (int(ry * (h - 8)) // 8) * 8
        if (bx, by) in used or bx < 0 or by < 0 or bx + 8 > w or by + 8 > h:
            continue
        used.add((bx, by))

        proj = 0.0
        for dy in range(8):
            row_d = DIFF_BASIS[dy]
            py = by + dy
            for dx in range(8):
                r, g, b = px[bx + dx, py]
                y_val = 0.299 * r + 0.587 * g + 0.114 * b
                proj += y_val * row_d[dx]

        if proj * sign > 0:
            matches += 1
        total += 1

    if total == 0:
        return 0, 0, 0.0
    rate = matches / float(total)
    z = (matches - total * 0.5) / math.sqrt(total * 0.25)
    return matches, total, z


def main():
    p = argparse.ArgumentParser(description="Verify hidden forensic DCT watermark on an image")
    p.add_argument("image", help="Image file to inspect")
    p.add_argument("--wm-key", default=os.environ.get("PHOTO_WM_KEY", ""), help="Secret watermark key (or set PHOTO_WM_KEY)")
    args = p.parse_args()

    if not args.wm_key:
        sys.exit("Error: provide --wm-key or set PHOTO_WM_KEY environment variable.")

    path = Path(args.image)
    if not path.exists():
        sys.exit(f"Image not found: {path}")

    im = ImageOps.exif_transpose(Image.open(path))
    matches, total, z = detect_watermark(im, args.wm_key)
    pct = (matches / total * 100.0) if total else 0.0
    verdict = "MATCH (forensic watermark detected)" if z >= 4.0 else "NO MATCH (unwatermarked or different key)"
    print(f"{path.name}: {matches}/{total} blocks matched ({pct:.1f}%), z = {z:+.2f} -> {verdict}")


if __name__ == "__main__":
    main()
