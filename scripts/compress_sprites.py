#!/usr/bin/env python3
"""
将 raw_assets/sprites/ 下的 8 张 4096x1024 原始 1x4 序列帧按实际绘制尺寸（2x 高清冗余）
使用 LANCZOS 等比缩放 + 保留透明通道的 256 色 FASTOCTREE 量化 + optimize=True 压缩导出至 assets/sprites/。
"""

import os
import shutil
from PIL import Image

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(REPO_ROOT, "raw_assets", "sprites")
OUT_DIR = os.path.join(REPO_ROOT, "assets", "sprites")

TARGET_SIZES = {
    "mob_swarm.png": (384, 96),
    "mob_charger.png": (448, 112),
    "mob_tank.png": (512, 128),
    "cat_lv1.png": (512, 128),
    "cat_lv5.png": (512, 128),
    "cat_lv10.png": (640, 160),
    "cat_lv15.png": (640, 160),
    "boss_cat.png": (896, 224),
}


def ensure_originals_backed_up():
    os.makedirs(RAW_DIR, exist_ok=True)
    os.makedirs(OUT_DIR, exist_ok=True)
    for name in TARGET_SIZES:
        raw_path = os.path.join(RAW_DIR, name)
        out_path = os.path.join(OUT_DIR, name)
        if not os.path.exists(raw_path) and os.path.exists(out_path):
            shutil.move(out_path, raw_path)
            print(f"[backup] moved {out_path} -> {raw_path}")


def compress_all():
    ensure_originals_backed_up()
    total_raw = 0
    total_out = 0

    for name, (target_w, target_h) in TARGET_SIZES.items():
        src_path = os.path.join(RAW_DIR, name)
        dst_path = os.path.join(OUT_DIR, name)
        if not os.path.exists(src_path):
            raise FileNotFoundError(f"Missing original sprite sheet: {src_path}")

        raw_size = os.path.getsize(src_path)
        total_raw += raw_size

        with Image.open(src_path) as im:
            rgba = im.convert("RGBA")
            resized = rgba.resize((target_w, target_h), Image.Resampling.LANCZOS)
            # FASTOCTREE 256 色调色板量化，完整保留 RGBA 透明通道（PNG tRNS）
            quantized = resized.quantize(
                colors=256,
                method=Image.Quantize.FASTOCTREE,
                dither=Image.Dither.FLOYDSTEINBERG,
            )
            quantized.save(dst_path, format="PNG", optimize=True)

        out_size = os.path.getsize(dst_path)
        total_out += out_size
        print(
            f"[ok] {name:18s} {target_w:3d}x{target_h:<3d} | "
            f"{raw_size / 1024 / 1024:5.2f} MB -> {out_size / 1024:6.1f} KB "
            f"(-{(1 - out_size / raw_size) * 100:.1f}%)"
        )

    print("-" * 64)
    print(
        f"Sprites total: {total_raw / 1024 / 1024:.2f} MB -> "
        f"{total_out / 1024:.1f} KB ({total_out / 1024 / 1024:.2f} MB)"
    )

    assets_root = os.path.join(REPO_ROOT, "assets")
    assets_total = 0
    for root, _, files in os.walk(assets_root):
        for fn in files:
            assets_total += os.path.getsize(os.path.join(root, fn))
    print(f"Entire assets/ total: {assets_total / 1024:.1f} KB ({assets_total / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    compress_all()
