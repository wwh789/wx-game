#!/usr/bin/env python3
"""
一次性/可复用的 VFX 美术资产自动切图脚本：
从 raw_assets/vfx_skills_sheet.png（9 个素材：上排 5 个、下排 4 个）中：
1. 自动检测原图是否已带透明通道；若为不透明白底，则从四条外边缘执行泛洪填充去除纯白背景（严禁全局替换白色）；
2. 自动屏蔽两排下方纯粹的白色/浅灰标注文字带，按有效前景连通区域精确识别 9 个独立素材边界框（绝不按 2x4 硬等分）；
3. 紧贴有效像素裁切并按比例缩放到最大边长 256px，导出 9 张独立透明 PNG 至 assets/。
"""

import os
from collections import deque
from PIL import Image, ImageDraw

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_PATH = os.path.join(REPO_ROOT, "raw_assets", "vfx_skills_sheet.png")
OUT_DIR = os.path.join(REPO_ROOT, "assets")
MAX_DIM = 256

ROW1_NAMES = [
    "vfx_ice_cluster_1.png",
    "vfx_ice_cluster_2.png",
    "vfx_meteor.png",
    "vfx_lava_crater.png",
    "vfx_lightning_crater.png",
]
ROW2_NAMES = [
    "vfx_frost_array.png",
    "vfx_fire_blaze.png",
    "vfx_electric_ring.png",
    "vfx_starlight_core.png",
]


def ensure_transparent_bg(im):
    """若原图已有透明背景则原样保留；若四角落为不透明纯白底，则仅从外边缘泛洪去白底。"""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    corners = [px[0, 0], px[w - 1, 0], px[0, h - 1], px[w - 1, h - 1]]
    if all(c[3] <= 10 for c in corners):
        print("Detected native transparent alpha channel — preserving original anti-aliased alpha.")
        return rgba

    print("Detected opaque background — running outer-edge flood fill to remove white background.")
    is_bg = bytearray(w * h)
    q = deque()

    def is_white(r, g, b, a):
        if a <= 10:
            return True
        mn = min(r, g, b)
        mx = max(r, g, b)
        return mn >= 244 and (mx - mn) <= 12

    for x in range(w):
        for y in (0, h - 1):
            idx = y * w + x
            if not is_bg[idx] and is_white(*px[x, y]):
                is_bg[idx] = 1
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            idx = y * w + x
            if not is_bg[idx] and is_white(*px[x, y]):
                is_bg[idx] = 1
                q.append((x, y))

    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not is_bg[idx] and is_white(*px[nx, ny]):
                    is_bg[idx] = 1
                    q.append((nx, ny))

    for y in range(h):
        row_off = y * w
        for x in range(w):
            if is_bg[row_off + x]:
                px[x, y] = (0, 0, 0, 0)
    return rgba


def detect_components(rgba, scale=4):
    """在降采样图上基于有效前景（剔除纯白文字带）做连通区域检测，返回 9 个主素材精确边界框。"""
    w, h = rgba.size
    sw, sh = w // scale, h // scale
    small = rgba.resize((sw, sh), Image.Resampling.BILINEAR)
    px = small.load()

    # 先按行检测纯白文字行（alpha>=25 存在但彩色/深色像素为 0），将其排除，防止底部标注文字被并入或单独成块
    row_is_text = [False] * sh
    for y in range(sh):
        alpha_cnt = 0
        art_cnt = 0
        for x in range(sw):
            r, g, b, a = px[x, y]
            if a >= 22:
                alpha_cnt += 1
                if (max(r, g, b) - min(r, g, b)) >= 14 or min(r, g, b) < 215:
                    art_cnt += 1
        if alpha_cnt > 15 and art_cnt <= 2:
            row_is_text[y] = True

    mask = [[False] * sw for _ in range(sh)]
    for y in range(sh):
        if row_is_text[y]:
            continue
        row = mask[y]
        for x in range(sw):
            r, g, b, a = px[x, y]
            if a >= 20:
                row[x] = True

    # 轻量膨胀（半径 2 格 = 原图 8px），将冰锥/陨石/凹坑周围零星碎粒归入同一连通块
    dil = [[False] * sw for _ in range(sh)]
    for y in range(sh):
        y0 = max(0, y - 2)
        y1 = min(sh - 1, y + 2)
        for x in range(sw):
            if not mask[y][x]:
                continue
            x0 = max(0, x - 2)
            x1 = min(sw - 1, x + 2)
            for yy in range(y0, y1 + 1):
                drow = dil[yy]
                for xx in range(x0, x1 + 1):
                    drow[xx] = True

    visited = [[False] * sw for _ in range(sh)]
    comps = []
    for y in range(sh):
        for x in range(sw):
            if not dil[y][x] or visited[y][x]:
                continue
            q = deque([(x, y)])
            visited[y][x] = True
            min_x = max_x = x
            min_y = max_y = y
            area = 0
            while q:
                cx, cy = q.popleft()
                area += 1
                if cx < min_x:
                    min_x = cx
                if cx > max_x:
                    max_x = cx
                if cy < min_y:
                    min_y = cy
                if cy > max_y:
                    max_y = cy
                for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                    if 0 <= nx < sw and 0 <= ny < sh and dil[ny][nx] and not visited[ny][nx]:
                        visited[ny][nx] = True
                        q.append((nx, ny))

            bw = max_x - min_x + 1
            bh = max_y - min_y + 1
            if area >= 1500 and bw >= 45 and bh >= 45:
                comps.append({
                    "x0": max(0, min_x * scale - 16),
                    "y0": max(0, min_y * scale - 16),
                    "x1": min(w, (max_x + 1) * scale + 16),
                    "y1": min(h, (max_y + 1) * scale + 16),
                    "cx": ((min_x + max_x) * 0.5) * scale,
                    "cy": ((min_y + max_y) * 0.5) * scale,
                    "area": area,
                })

    # 记录两排文字顶边，确保裁切底边绝不包含残留文字
    text_bands_y = [y * scale for y in range(sh) if row_is_text[y]]
    return comps, text_bands_y


def trim_and_resize(crop_rgba, max_dim=MAX_DIM):
    """紧贴有效像素（alpha >= 8）裁切，并按比例缩放到最大边长不超过 max_dim。"""
    alpha = crop_rgba.getchannel("A")
    tight = alpha.point(lambda a: 255 if a >= 8 else 0)
    bbox = tight.getbbox()
    if bbox:
        x0 = max(0, bbox[0] - 2)
        y0 = max(0, bbox[1] - 2)
        x1 = min(crop_rgba.width, bbox[2] + 2)
        y1 = min(crop_rgba.height, bbox[3] + 2)
        crop_rgba = crop_rgba.crop((x0, y0, x1, y1))

    w, h = crop_rgba.size
    if max(w, h) > max_dim:
        ratio = max_dim / float(max(w, h))
        nw = max(1, int(round(w * ratio)))
        nh = max(1, int(round(h * ratio)))
        crop_rgba = crop_rgba.resize((nw, nh), Image.Resampling.LANCZOS)
    return crop_rgba


def main():
    raw = Image.open(SRC_PATH)
    w, h = raw.size
    print(f"Loaded {SRC_PATH}: {w}x{h} ({raw.mode})")

    rgba = ensure_transparent_bg(raw)
    comps, text_ys = detect_components(rgba, scale=4)
    print(f"Detected {len(comps)} connected components:")
    for i, c in enumerate(comps):
        print(f"  [{i}] bbox=({c['x0']},{c['y0']})-({c['x1']},{c['y1']}) center=({c['cx']:.0f},{c['cy']:.0f}) area={c['area']}")

    row1 = sorted([c for c in comps if c["cy"] < h * 0.5], key=lambda c: c["cx"])
    row2 = sorted([c for c in comps if c["cy"] >= h * 0.5], key=lambda c: c["cx"])
    assert len(row1) == 5, f"Expected 5 assets in row 1, got {len(row1)}"
    assert len(row2) == 4, f"Expected 4 assets in row 2, got {len(row2)}"

    # 自动计算两排文字带的顶部安全截断 Y
    r1_text_top = min([y for y in text_ys if y < h * 0.6], default=int(h * 0.42)) - 4
    r2_text_top = min([y for y in text_ys if y >= h * 0.6], default=int(h * 0.895)) - 4
    print(f"Auto text-band cutoffs: row1 <= {r1_text_top}px, row2 <= {r2_text_top}px")

    # 避免相邻图标外扩 padding 互相重叠：将左右边界限制在相邻两块的中点以内
    def clamp_horizontal_neighbors(row_comps):
        out = [dict(c) for c in row_comps]
        for i in range(len(out) - 1):
            if out[i]["x1"] > out[i + 1]["x0"]:
                mid = (out[i]["x1"] + out[i + 1]["x0"]) // 2
                out[i]["x1"] = mid
                out[i + 1]["x0"] = mid
        return out

    row1 = clamp_horizontal_neighbors(row1)
    row2 = clamp_horizontal_neighbors(row2)

    jobs = [(row1[i], ROW1_NAMES[i], r1_text_top) for i in range(5)] + [
        (row2[i], ROW2_NAMES[i], r2_text_top) for i in range(4)
    ]

    results = []
    for comp, fname, y_max in jobs:
        crop = rgba.crop((comp["x0"], comp["y0"], comp["x1"], min(comp["y1"], y_max)))
        final_im = trim_and_resize(crop, MAX_DIM)
        out_path = os.path.join(OUT_DIR, fname)
        final_im.save(out_path, format="PNG", optimize=True)
        kb = os.path.getsize(out_path) / 1024.0
        print(f"Saved assets/{fname}: {final_im.width}x{final_im.height} ({kb:.1f} KB)")
        results.append((fname, final_im))

    # 在深色游戏底色 (#090E14) 上生成 9 张切片校验拼图
    preview_dir = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/8dd108e5-a41a-4f84-a831-73b24dc0afc9/scratch"
    os.makedirs(preview_dir, exist_ok=True)
    cell = 290
    sheet = Image.new("RGBA", (cell * 5, cell * 2), (9, 14, 20, 255))
    draw = ImageDraw.Draw(sheet)
    for idx, (fname, fim) in enumerate(results):
        row = 0 if idx < 5 else 1
        col = idx if idx < 5 else idx - 5
        ox = col * cell + (cell - fim.width) // 2
        oy = row * cell + (cell - fim.height) // 2 + 10
        draw.rectangle([col * cell + 2, row * cell + 2, (col + 1) * cell - 3, (row + 1) * cell - 3], outline=(36, 58, 72, 255))
        sheet.alpha_composite(fim, (ox, oy))
        draw.text((col * cell + 8, row * cell + 6), f"{fname} ({fim.width}x{fim.height})", fill=(190, 236, 255, 255))
    verify_path = os.path.join(preview_dir, "vfx_slices_verify.png")
    sheet.save(verify_path)
    print(f"Verification sheet: {verify_path}")


if __name__ == "__main__":
    main()
