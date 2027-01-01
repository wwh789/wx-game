#!/usr/bin/env python3
"""
角色皮肤 1x4 序列帧批处理与预览拼接脚本（v2.19 商城皮肤管线）：
- 复用 scripts/process_enemy_sheets.py 的边缘泛洪去白底 + 封闭白孔清理 + 双轮去白晕 + 4 帧稳帧对齐算法
- 统一导出 512x128（单帧 128x128，anchorY=0.92 底部留白 10px）256 色 FASTOCTREE 量化透明 PNG（目标 35~55 KB）
- 自动生成深色竞技场背景下的 2x 放大总览对比图，供人工挑选与质检
"""
import json
import os
import sys
from PIL import Image, ImageDraw

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPTS_DIR)
sys.path.insert(0, SCRIPTS_DIR)

from process_enemy_sheets import (  # noqa: E402
    compute_alpha_centroid_x,
    find_four_frame_bboxes,
    remove_white_bg_and_defringe,
)

# 与 assets/sprites/cat_lv1.png 完全对齐（512x128，anchorY=0.92 -> bottom_margin=10）
FRAME_W = 128
FRAME_H = 128
BOTTOM_MARGIN = 10
TOP_PAD = 8
SIDE_PAD = 6

SKIN_META = [
    ("01", "skin_shadow_assassin", "1. 黑猫刺客 Shadow Assassin (180)", (220, 48, 68)),
    ("02", "skin_fortune_cat", "2. 财神橘猫 Fortune Cat (360)", (255, 208, 64)),
    ("03", "skin_mecha_cat", "3. 机甲猫 Cyber Mecha (600)", (72, 232, 255)),
    ("04", "skin_taoist_sword", "4. 道袍剑仙猫 Taoist Sword (600)", (94, 240, 204)),
    ("05", "skin_cow_chef", "5. 奶牛猫厨师 Cow Chef (180)", (230, 238, 252)),
    ("06", "skin_astronaut_cat", "6. 宇航员猫 Astronaut Cat (360)", (148, 186, 255)),
]


def process_skin_sheet(raw_path, out_path, colors=256):
    with Image.open(raw_path) as src:
        orig_size = src.size
        rgba = remove_white_bg_and_defringe(src)

    bboxes = find_four_frame_bboxes(rgba)
    if len(bboxes) != 4:
        raise RuntimeError(f"{raw_path}: expected 4 frames, got {len(bboxes)}")

    crops = []
    max_bw = 1
    max_bh = 1
    for x0, y0, x1, y1 in bboxes:
        crop = rgba.crop((x0, y0, x1 + 1, y1 + 1))
        crops.append(crop)
        max_bw = max(max_bw, crop.size[0])
        max_bh = max(max_bh, crop.size[1])

    inner_w = FRAME_W - 2 * SIDE_PAD
    inner_h = FRAME_H - BOTTOM_MARGIN - TOP_PAD
    scale = min(inner_w / float(max_bw), inner_h / float(max_bh))

    sheet = Image.new("RGBA", (FRAME_W * 4, FRAME_H), (0, 0, 0, 0))
    baseline_y = FRAME_H - BOTTOM_MARGIN
    frame_fill_ratios = []

    for idx, crop in enumerate(crops):
        sw = max(1, int(round(crop.size[0] * scale)))
        sh = max(1, int(round(crop.size[1] * scale)))
        resized = crop.resize((sw, sh), Image.Resampling.LANCZOS)

        mass_cx = compute_alpha_centroid_x(resized)
        blend_cx = 0.6 * (sw / 2.0) + 0.4 * mass_cx
        paste_x = int(round(FRAME_W / 2.0 - blend_cx))
        paste_x = max(1, min(FRAME_W - sw - 1, paste_x))

        paste_y = baseline_y - sh
        paste_y = max(1, min(FRAME_H - sh - 1, paste_y))

        sheet.paste(resized, (idx * FRAME_W + paste_x, paste_y), resized)
        alpha_band = resized.split()[3]
        non_empty = sum(1 for a in alpha_band.getdata() if a >= 24)
        frame_fill_ratios.append(round(non_empty / float(FRAME_W * FRAME_H), 3))

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    quantized = sheet.quantize(
        colors=colors,
        method=Image.Quantize.FASTOCTREE,
        dither=Image.Dither.FLOYDSTEINBERG,
    )
    quantized.save(out_path, format="PNG", optimize=True)

    size_bytes = os.path.getsize(out_path)
    # 若 256 色略超 55KB，尝试 192 色保持高清同时严控单张 <= 55KB
    if size_bytes > 55 * 1024 and colors > 192:
        q2 = sheet.quantize(
            colors=192,
            method=Image.Quantize.FASTOCTREE,
            dither=Image.Dither.FLOYDSTEINBERG,
        )
        q2.save(out_path, format="PNG", optimize=True)
        size_bytes = os.path.getsize(out_path)

    return {
        "orig_size": list(orig_size),
        "out_size": [FRAME_W * 4, FRAME_H],
        "bytes": size_bytes,
        "kb": round(size_bytes / 1024.0, 1),
        "frame_fill_ratios": frame_fill_ratios,
        "frame_bboxes": [list(b) for b in bboxes],
        "scale": round(scale, 4),
    }


def build_contact_sheet(entries, out_preview_path):
    """在深色竞技场底色上拼出 6 款皮肤 1x4 序列帧对比总览（含专属光环参考与单帧分界线）。"""
    row_h = 168
    pad = 16
    sheet_w = 512 + 160 + pad * 3
    sheet_h = pad + len(entries) * (row_h + pad)
    canvas = Image.new("RGBA", (sheet_w, sheet_h), (24, 22, 34, 255))
    draw = ImageDraw.Draw(canvas)

    # 先放默认橘猫作为画风基准行（若存在）
    for idx, item in enumerate(entries):
        y0 = pad + idx * (row_h + pad)
        # 深色竞技场底卡
        draw.rounded_rectangle(
            [pad, y0, sheet_w - pad, y0 + row_h],
            radius=12,
            fill=(34, 32, 48, 255),
            outline=(72, 68, 96, 255),
            width=2,
        )
        label = f"{item['label']}  |  {item['kb']} KB  |  512x128"
        draw.text((pad + 12, y0 + 8), label, fill=(255, 236, 178, 255))

        # 4 帧分界框（深色底，直观检验白边与对齐）
        sx = pad + 12
        sy = y0 + 30
        draw.rectangle([sx, sy, sx + 512, sy + 128], fill=(28, 26, 38, 255), outline=(64, 60, 86, 255))
        for f in range(1, 4):
            draw.line([(sx + f * 128, sy), (sx + f * 128, sy + 128)], fill=(52, 50, 72, 255), width=1)
        # 统一脚底基线标尺
        base_y = sy + FRAME_H - BOTTOM_MARGIN
        draw.line([(sx, base_y), (sx + 512, base_y)], fill=(96, 86, 128, 180), width=1)

        sp = Image.open(item["processed_path"]).convert("RGBA")
        canvas.alpha_composite(sp, (sx, sy))

        # 右侧单帧 + 脚底光环效果模拟预览
        px = sx + 512 + 16
        py = sy
        draw.rectangle([px, py, px + 128, py + 128], fill=(26, 24, 36, 255), outline=(80, 76, 108, 255))
        ac = item["aura_rgb"]
        draw.ellipse(
            [px + 22, py + 94, px + 106, py + 122],
            fill=(ac[0], ac[1], ac[2], 64),
            outline=(ac[0], ac[1], ac[2], 220),
            width=3,
        )
        frame4 = sp.crop((3 * FRAME_W, 0, 4 * FRAME_W, FRAME_H))
        canvas.alpha_composite(frame4, (px, py))

    os.makedirs(os.path.dirname(out_preview_path), exist_ok=True)
    canvas.convert("RGB").save(out_preview_path, format="PNG", optimize=True)


def build_raw_grid(raw_entries, out_raw_preview_path):
    """拼出 6 张 Flow 原始 4:1 生图缩略总览（1024x256 每行），供挑图核对原始细节。"""
    thumb_w, thumb_h = 800, 200
    pad = 14
    row_h = thumb_h + 28
    canvas = Image.new("RGB", (thumb_w + pad * 2, pad + len(raw_entries) * (row_h + pad)), (28, 26, 38))
    draw = ImageDraw.Draw(canvas)
    for idx, item in enumerate(raw_entries):
        y0 = pad + idx * (row_h + pad)
        draw.text((pad + 4, y0 + 2), f"{item['ascii_label']}  (orig {item['orig_size'][0]}x{item['orig_size'][1]})", fill=(255, 234, 170))
        with Image.open(item["raw_path"]) as im:
            rgb = im.convert("RGB")
            rgb.thumbnail((thumb_w, thumb_h), Image.Resampling.LANCZOS)
            canvas.paste(rgb, (pad + (thumb_w - rgb.size[0]) // 2, y0 + 22))
    os.makedirs(os.path.dirname(out_raw_preview_path), exist_ok=True)
    canvas.save(out_raw_preview_path, format="PNG", optimize=True)


def main():
    if len(sys.argv) < 5:
        print("Usage: process_skin_sheets.py <flow_out_dir> <archive_raw_dir> <processed_out_dir> <artifact_dir>")
        sys.exit(1)

    import shutil
    flow_dir, raw_archive_dir, proc_dir, artifact_dir = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
    os.makedirs(raw_archive_dir, exist_ok=True)
    os.makedirs(proc_dir, exist_ok=True)
    os.makedirs(artifact_dir, exist_ok=True)

    all_files = sorted(os.listdir(flow_dir))
    results = []
    entries_for_sheet = []
    raw_entries = []

    default_cat = os.path.join(REPO_ROOT, "assets", "sprites", "cat_lv1.png")
    if os.path.exists(default_cat):
        entries_for_sheet.append({
            "label": "REF: Default Orange Cat (cat_lv1)",
            "kb": round(os.path.getsize(default_cat) / 1024.0, 1),
            "processed_path": default_cat,
            "aura_rgb": (255, 206, 86),
        })

    for num_suffix, skin_id, label, aura_rgb in SKIN_META:
        ascii_label = label.encode("ascii", "ignore").decode("ascii").strip()
        matches = [
            f for f in all_files
            if (f.startswith("clip-" + num_suffix) or f.startswith("scene-" + num_suffix))
            and f.lower().endswith((".png", ".jpg", ".jpeg", ".webp"))
        ]
        if not matches:
            print(f"[WARN] missing file for {num_suffix} ({skin_id})")
            continue
        raw_src = os.path.join(flow_dir, matches[-1])
        ext = os.path.splitext(raw_src)[1].lower()
        archived_raw = os.path.join(raw_archive_dir, f"{skin_id}_raw{ext}")
        shutil.copy2(raw_src, archived_raw)

        out_png = os.path.join(proc_dir, f"{skin_id}.png")
        info = process_skin_sheet(archived_raw, out_png)
        info["skin_id"] = skin_id
        info["label"] = label
        info["ascii_label"] = ascii_label
        info["raw_path"] = archived_raw
        info["processed_path"] = out_png
        results.append(info)
        raw_entries.append(info)
        entries_for_sheet.append({
            "label": ascii_label,
            "kb": info["kb"],
            "processed_path": out_png,
            "aura_rgb": aura_rgb,
        })
        # 同步拷贝一份每款单独放大图至 artifact 目录供点击查看
        shutil.copy2(out_png, os.path.join(artifact_dir, f"{skin_id}_512x128.png"))
        print(f"[OK] {skin_id:22s} | orig={info['orig_size'][0]}x{info['orig_size'][1]} -> 512x128 | {info['kb']:5.1f} KB | fills={info['frame_fill_ratios']}")

    preview_proc = os.path.join(artifact_dir, "skins_processed_preview.png")
    preview_raw = os.path.join(artifact_dir, "skins_raw_preview.png")
    build_contact_sheet(entries_for_sheet, preview_proc)
    build_raw_grid(raw_entries, preview_raw)
    total_kb = round(sum(r["kb"] for r in results), 1)
    print(f"TOTAL_PROCESSED={len(results)} | TOTAL_KB={total_kb} KB")
    print(f"PREVIEW_PROC={preview_proc}")
    print(f"PREVIEW_RAW={preview_raw}")
    print("JSON_SUMMARY=" + json.dumps(results, ensure_ascii=False))


if __name__ == "__main__":
    main()
