#!/usr/bin/env python3
"""
一次性/可复用的 4 阶橘猫立绘预处理与切图脚本（Task 1）：
- 检查原图是否已带透明通道；若为纯白底，则从四条外边缘执行 BFS 泛洪去背（严禁全局替换白色，保护猫肚皮/白绷带/高光眼），并对边缘做 1px 柔和羽化过渡。
- 按水平空白列自动识别 4 个独立角色区域，紧贴有效像素裁切（Trim），并按比例缩放到高度不超过 256px。
- 导出 assets/cat_lv1.png, assets/cat_lv5.png, assets/cat_lv10.png, assets/cat_lv15.png。
"""
import collections
import os
import sys
from PIL import Image

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_PATH = os.path.join(REPO_ROOT, "raw_assets", "cat_evolution_raw.png")
OUT_NAMES = ["cat_lv1.png", "cat_lv5.png", "cat_lv10.png", "cat_lv15.png"]
MAX_HEIGHT = 256


def is_already_transparent(im):
    if im.mode != "RGBA":
        return False
    w, h = im.size
    px = im.load()
    border_samples = [
        px[0, 0][3],
        px[w - 1, 0][3],
        px[0, h - 1][3],
        px[w - 1, h - 1][3],
        px[w // 2, 0][3],
        px[w // 2, h - 1][3],
        px[0, h // 2][3],
        px[w - 1, h // 2][3],
    ]
    return sum(1 for a in border_samples if a < 10) >= 6


def is_near_white(r, g, b, tol=22):
    return r >= 255 - tol and g >= 255 - tol and b >= 255 - tol


def flood_fill_remove_white_bg(im, tol=24):
    """仅从图像四条外边缘泛洪填充去除外部纯白背景，并做 1px 柔和边缘过渡。"""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    visited = bytearray(w * h)
    bg_mask = bytearray(w * h)
    q = collections.deque()

    def try_seed(x, y):
        idx = y * w + x
        if visited[idx]:
            return
        r, g, b, a = px[x, y]
        if a == 0 or is_near_white(r, g, b, tol):
            visited[idx] = 1
            bg_mask[idx] = 1
            q.append((x, y))

    for x in range(w):
        try_seed(x, 0)
        try_seed(x, h - 1)
    for y in range(h):
        try_seed(0, y)
        try_seed(w - 1, y)

    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                nidx = ny * w + nx
                if not visited[nidx]:
                    r, g, b, a = px[nx, ny]
                    if a == 0 or is_near_white(r, g, b, tol):
                        visited[nidx] = 1
                        bg_mask[nidx] = 1
                        q.append((nx, ny))

    # 清除外部背景像素
    for y in range(h):
        row = y * w
        for x in range(w):
            if bg_mask[row + x]:
                px[x, y] = (0, 0, 0, 0)

    # 1px 柔和边缘过渡：仅对紧邻外部背景的前景边界像素柔化半透明白边
    for y in range(h):
        row = y * w
        for x in range(w):
            if bg_mask[row + x]:
                continue
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            adj_bg = 0
            for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                if 0 <= nx < w and 0 <= ny < h and bg_mask[ny * w + nx]:
                    adj_bg += 1
            if adj_bg > 0:
                lum = (r + g + b) / 3.0
                if lum > 220:
                    # 近白锯齿边缘柔化并抑制泛白
                    new_a = int(a * max(0.18, 1.0 - (lum - 210) / 55.0))
                    px[x, y] = (r, g, b, max(0, min(255, new_a)))
                else:
                    # 轻微抗锯齿 1px 柔和过渡
                    factor = 0.86 if adj_bg == 1 else 0.72
                    px[x, y] = (r, g, b, int(a * factor))

    return rgba


def find_character_columns(rgba, alpha_threshold=12, min_segment_width=30):
    w, h = rgba.size
    px = rgba.load()
    col_has_fg = [False] * w
    for x in range(w):
        for y in range(h):
            if px[x, y][3] >= alpha_threshold:
                col_has_fg[x] = True
                break

    segments = []
    in_seg = False
    seg_start = 0
    for x in range(w):
        if col_has_fg[x] and not in_seg:
            in_seg = True
            seg_start = x
        elif not col_has_fg[x] and in_seg:
            in_seg = False
            if x - seg_start >= min_segment_width:
                segments.append((seg_start, x))
    if in_seg and w - seg_start >= min_segment_width:
        segments.append((seg_start, w))
    return segments


def trim_and_scale(crop_im, max_height=MAX_HEIGHT, alpha_threshold=4):
    w, h = crop_im.size
    px = crop_im.load()
    min_x, min_y = w, h
    max_x, max_y = -1, -1
    for y in range(h):
        for x in range(w):
            if px[x, y][3] >= alpha_threshold:
                if x < min_x:
                    min_x = x
                if x > max_x:
                    max_x = x
                if y < min_y:
                    min_y = y
                if y > max_y:
                    max_y = y

    if max_x < min_x or max_y < min_y:
        raise ValueError("Empty character crop detected")

    # 保留 1px 透明呼吸边防止缩放插值切边
    pad = 1
    x0 = max(0, min_x - pad)
    y0 = max(0, min_y - pad)
    x1 = min(w, max_x + 1 + pad)
    y1 = min(h, max_y + 1 + pad)
    trimmed = crop_im.crop((x0, y0, x1, y1))

    tw, th = trimmed.size
    if th > max_height:
        scale = max_height / float(th)
        new_w = max(1, int(round(tw * scale)))
        new_h = max_height
        trimmed = trimmed.resize((new_w, new_h), Image.Resampling.LANCZOS)
    return trimmed


def main():
    raw_path = sys.argv[1] if len(sys.argv) > 1 else RAW_PATH
    if not os.path.exists(raw_path):
        print(f"ERROR: raw sprite sheet not found: {raw_path}", file=sys.stderr)
        sys.exit(1)

    src = Image.open(raw_path)
    print(f"Loaded {raw_path}: mode={src.mode}, size={src.size}")

    if is_already_transparent(src):
        print("Detected native transparent RGBA background — preserving original alpha & halo.")
        rgba = src.convert("RGBA")
    else:
        print("Detected opaque background — running edge-only BFS flood fill + 1px soft feathering.")
        rgba = flood_fill_remove_white_bg(src)

    segments = find_character_columns(rgba)
    print(f"Detected {len(segments)} character horizontal segments: {segments}")
    if len(segments) != 4:
        # 尝试稍高 alpha 阈值避免第 4 阶光晕相连
        segments = find_character_columns(rgba, alpha_threshold=28)
        print(f"Re-scanned with alpha>=28 -> {len(segments)} segments: {segments}")
    if len(segments) != 4:
        raise RuntimeError(f"Expected 4 characters, found {len(segments)}: {segments}")

    out_dir = os.path.join(REPO_ROOT, "assets")
    os.makedirs(out_dir, exist_ok=True)

    for (x0, x1), out_name in zip(segments, OUT_NAMES):
        crop = rgba.crop((x0, 0, x1, rgba.size[1]))
        result = trim_and_scale(crop, MAX_HEIGHT)
        out_path = os.path.join(out_dir, out_name)
        result.save(out_path, "PNG", optimize=True)
        print(f"Saved {out_name}: {result.size[0]}x{result.size[1]} ({os.path.getsize(out_path)} bytes)")


if __name__ == "__main__":
    main()
