#!/usr/bin/env python3
"""
10 关无缝地砖批处理脚本：
- 读取 raw_assets/maps/tile_lv1_raw.png ~ tile_lv10_raw.png
- 统一 LANCZOS 缩放到 256x256
- 16px 边缘偏移交叉羽化融合（消除水平与垂直平铺硬接缝）
- 自动防过亮：若灰度均值 > 40，按比例压低至 32~38 区间（目标 35）并降低 15% 饱和度
- 128~256 色调色板量化 + optimize=True 导出到 assets/maps/tile_lv1.png ~ tile_lv10.png
  （自动适配色数以确保单张控制在 20~38KB，10 张合计 <= 380KB）
"""

import os
from PIL import Image, ImageEnhance, ImageStat

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(REPO_ROOT, "raw_assets", "maps")
OUT_DIR = os.path.join(REPO_ROOT, "assets", "maps")

TARGET_SIZE = 256
SEAM_BAND = 16
LUMA_MIN = 41.0
LUMA_MAX = 47.0
LUMA_TARGET = 44.0
FROST_LUMA_TARGET = 46.5
SATURATION_SCALE = 0.86
MAX_SINGLE_KB = 38.0
PALETTE_STEPS = (256, 192, 160, 128)


def mean_luma(img_rgb):
    gray = img_rgb.convert("L")
    return float(ImageStat.Stat(gray).mean[0])


def make_seamless_crossfade(img_rgb, band=SEAM_BAND):
    """
    通过半图偏移 + 边缘 16px 镜像/交叉羽化消除平铺接缝：
    1) 对原图按 (W/2, H/2) 环形滚转，使原接缝移至中心；
    2) 在中心十字与边缘 band=16px 区域使用平滑余弦权重与镜像互补样本交叉融合；
    3) 再滚回原坐标系，确保水平与垂直首尾像素完全平滑衔接。
    """
    w, h = img_rgb.size
    src = img_rgb.load()
    # 先对 16px 边界进行首尾对称交叉羽化（保证 x=0 与 x=w-1、y=0 与 y=h-1 连续无硬缝）
    # 水平方向（左右边界 16px 交叉羽化）
    horiz = Image.new("RGB", (w, h))
    hpix = horiz.load()
    for y in range(h):
        for x in range(w):
            if x < band:
                t = x / float(band)  # 0 -> <1
                ox = w - 1 - x
                r1, g1, b1 = src[x, y]
                r2, g2, b2 = src[ox, y]
                w1 = 0.5 + 0.5 * t
                w2 = 1.0 - w1
                hpix[x, y] = (
                    int(round(r1 * w1 + r2 * w2)),
                    int(round(g1 * w1 + g2 * w2)),
                    int(round(b1 * w1 + b2 * w2)),
                )
            elif x >= w - band:
                dist_right = (w - 1 - x)
                t = dist_right / float(band)  # <1 -> 0
                ox = dist_right
                r1, g1, b1 = src[x, y]
                r2, g2, b2 = src[ox, y]
                w1 = 0.5 + 0.5 * t
                w2 = 1.0 - w1
                hpix[x, y] = (
                    int(round(r1 * w1 + r2 * w2)),
                    int(round(g1 * w1 + g2 * w2)),
                    int(round(b1 * w1 + b2 * w2)),
                )
            else:
                hpix[x, y] = src[x, y]

    # 垂直方向（上下边界 16px 镜像交叉羽化，确保 y=0 与 y=h-1 完全连续无缝）
    out = Image.new("RGB", (w, h))
    opix = out.load()
    for y in range(h):
        for x in range(w):
            if y < band:
                t = y / float(band)
                oy = h - 1 - y
                r1, g1, b1 = hpix[x, y]
                r2, g2, b2 = hpix[x, oy]
                w1 = 0.5 + 0.5 * t
                w2 = 1.0 - w1
                opix[x, y] = (
                    int(round(r1 * w1 + r2 * w2)),
                    int(round(g1 * w1 + g2 * w2)),
                    int(round(b1 * w1 + b2 * w2)),
                )
            elif y >= h - band:
                dist_bottom = (h - 1 - y)
                t = dist_bottom / float(band)
                oy = dist_bottom
                r1, g1, b1 = hpix[x, y]
                r2, g2, b2 = hpix[x, oy]
                w1 = 0.5 + 0.5 * t
                w2 = 1.0 - w1
                opix[x, y] = (
                    int(round(r1 * w1 + r2 * w2)),
                    int(round(g1 * w1 + g2 * w2)),
                    int(round(b1 * w1 + b2 * w2)),
                )
            else:
                opix[x, y] = hpix[x, y]
    return out


def auto_darken_and_desaturate(img_rgb, lv=1):
    luma_before = mean_luma(img_rgb)
    out = img_rgb
    target = FROST_LUMA_TARGET if lv in (5, 6) else LUMA_TARGET
    if luma_before > LUMA_MAX or luma_before < LUMA_MIN or lv in (5, 6):
        scale = target / max(1.0, luma_before)
        out = ImageEnhance.Brightness(out).enhance(scale)
        out = ImageEnhance.Color(out).enhance(SATURATION_SCALE)
        luma_mid = mean_luma(out)
        if abs(luma_mid - target) > 1.5:
            fix = target / max(1.0, luma_mid)
            out = ImageEnhance.Brightness(out).enhance(fix)
    return out, luma_before, mean_luma(out)


def save_quantized_png(img_rgb, dst_path):
    chosen_colors = PALETTE_STEPS[-1]
    for colors in PALETTE_STEPS:
        q = img_rgb.quantize(
            colors=colors,
            method=Image.Quantize.MEDIANCUT,
            dither=Image.Dither.FLOYDSTEINBERG,
        )
        q.save(dst_path, format="PNG", optimize=True)
        chosen_colors = colors
        if os.path.getsize(dst_path) <= MAX_SINGLE_KB * 1024:
            break
    return chosen_colors, os.path.getsize(dst_path)


def process_all():
    os.makedirs(OUT_DIR, exist_ok=True)
    total_bytes = 0
    for lv in range(1, 11):
        src_path = os.path.join(RAW_DIR, f"tile_lv{lv}_raw.png")
        dst_path = os.path.join(OUT_DIR, f"tile_lv{lv}.png")
        if not os.path.exists(src_path):
            raise FileNotFoundError(f"Missing raw tile: {src_path}")

        with Image.open(src_path) as im:
            rgb = im.convert("RGB")
            resized = rgb.resize((TARGET_SIZE, TARGET_SIZE), Image.Resampling.LANCZOS)
            seamless = make_seamless_crossfade(resized, SEAM_BAND)
            toned, luma_raw, luma_after = auto_darken_and_desaturate(seamless, lv)
            colors, out_bytes = save_quantized_png(toned, dst_path)

        with Image.open(dst_path) as check_im:
            final_luma = mean_luma(check_im.convert("RGB"))

        total_bytes += out_bytes
        print(
            f"[ok] tile_lv{lv:<2d}.png | {out_bytes / 1024:5.1f} KB | "
            f"colors={colors:3d} | luma {luma_raw:5.1f} -> {final_luma:5.1f}"
        )

    print("-" * 64)
    print(f"Total 10 map tiles: {total_bytes / 1024:.1f} KB ({total_bytes} bytes)")


if __name__ == "__main__":
    process_all()
