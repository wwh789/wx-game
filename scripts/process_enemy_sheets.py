#!/usr/bin/env python3
"""
可复用 4 帧横向怪物/Boss 序列帧自动化处理脚本（方案 A 第 2 批及后续批次通用）：
1. 读取 raw_assets/sprites/*_raw.png（或命令行指定原图路径）。
2. 无白边抠图：
   - 从图像四条外边界执行 4-连通 BFS 泛洪清除纯白/近白背景（自动采样四角底色容差）；
   - 自动识别并清理角色腿间/披风下等完全封闭的纯白背景孔洞（仅清高纯度白且外围以深色描边为主的孔洞，保护高光眼/冰晶/白骨）；
   - 对紧邻透明背景的 1~2px 浅灰抗锯齿边缘执行颜色去白晕（Color Decontamination）与柔和 alpha 羽化，保证在深色地图上零白边残留。
3. 防抖动 4 帧重排：
   - 基于连通区域自动识别从左到右 4 个独立动作帧的精确边界框（自动归并飘散毒液/冰屑等卫星小连通块，遇粘连自动按垂直最小投影谷值切分）；
   - 4 帧使用统一缩放比例（LANCZOS），水平居中（边界框与质心混合稳帧，防走路左右抖动）、底部基线统一对齐（贴合 js/config.js anchorY），重新拼入标准 4 等分透明画布：
     * *_swarm.png   -> 384x96  (单帧 96x96,  anchorY=0.88)
     * *_charger.png -> 448x112 (单帧 112x112, anchorY=0.80)
     * *_tank.png    -> 512x128 (单帧 128x128, anchorY=0.93)
     * boss_*.png    -> 896x224 (单帧 224x224, anchorY=0.94)
4. 使用保留透明通道的 256 色 FASTOCTREE 量化 + optimize=True 导出至 assets/sprites/（去掉 _raw 后缀）。
"""

import collections
import glob
import math
import os
import sys
from PIL import Image

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(REPO_ROOT, "raw_assets", "sprites")
OUT_DIR = os.path.join(REPO_ROOT, "assets", "sprites")

# 各体型规格：(单帧宽, 单帧高, 底部基线留白, 顶部留白, 左右留白)
ARCHETYPE_SPECS = {
    "swarm": (96, 96, 11, 10, 6),
    "charger": (112, 112, 22, 14, 4),
    "tank": (128, 128, 9, 10, 5),
    "boss": (224, 224, 13, 12, 6),
}


def detect_archetype(filename):
    stem = os.path.splitext(os.path.basename(filename))[0].lower()
    if stem.endswith("_raw"):
        stem = stem[:-4]
    if stem.startswith("boss_"):
        return "boss"
    for key in ("swarm", "charger", "tank"):
        if stem.endswith("_" + key) or ("_" + key + "_") in stem:
            return key
    raise ValueError(f"Cannot infer sprite archetype from filename: {filename}")


def output_name_for(raw_path):
    base = os.path.basename(raw_path)
    stem, _ = os.path.splitext(base)
    if stem.endswith("_raw"):
        stem = stem[:-4]
    return stem + ".png"


def sample_corner_bg(px, w, h):
    samples = []
    for cx, cy in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1), (w // 2, 0), (w // 2, h - 1)):
        r, g, b, a = px[cx, cy]
        if a > 200 and min(r, g, b) >= 210:
            samples.append((r, g, b))
    if not samples:
        return (255, 255, 255)
    rs = sorted(c[0] for c in samples)
    gs = sorted(c[1] for c in samples)
    bs = sorted(c[2] for c in samples)
    mid = len(samples) // 2
    return (rs[mid], gs[mid], bs[mid])


def is_bg_white(r, g, b, a, bg_rgb, tol=30):
    if a <= 12:
        return True
    br, bg, bb = bg_rgb
    mx = max(r, g, b)
    mn = min(r, g, b)
    sat = mx - mn
    dist = max(abs(r - br), abs(g - bg), abs(b - bb))
    # 兼容纯白/微暖微冷白底与 JPEG 轻压缩噪点
    return (dist <= tol and sat <= 24 and mn >= 218) or (mn >= 242 and sat <= 14)


def remove_white_bg_and_defringe(im):
    """边界泛洪去白底 + 封闭纯白孔洞清理 + 1~2px 去白晕羽化。"""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    bg_rgb = sample_corner_bg(px, w, h)

    bg_mask = bytearray(w * h)
    q = collections.deque()

    def seed(x, y):
        idx = y * w + x
        if bg_mask[idx]:
            return
        r, g, b, a = px[x, y]
        if is_bg_white(r, g, b, a, bg_rgb):
            bg_mask[idx] = 1
            q.append((x, y))

    for x in range(w):
        seed(x, 0)
        seed(x, h - 1)
    for y in range(h):
        seed(0, y)
        seed(w - 1, y)

    while q:
        cx, cy = q.popleft()
        if cx > 0:
            nidx = cy * w + (cx - 1)
            if not bg_mask[nidx]:
                r, g, b, a = px[cx - 1, cy]
                if is_bg_white(r, g, b, a, bg_rgb):
                    bg_mask[nidx] = 1
                    q.append((cx - 1, cy))
        if cx + 1 < w:
            nidx = cy * w + (cx + 1)
            if not bg_mask[nidx]:
                r, g, b, a = px[cx + 1, cy]
                if is_bg_white(r, g, b, a, bg_rgb):
                    bg_mask[nidx] = 1
                    q.append((cx + 1, cy))
        if cy > 0:
            nidx = (cy - 1) * w + cx
            if not bg_mask[nidx]:
                r, g, b, a = px[cx, cy - 1]
                if is_bg_white(r, g, b, a, bg_rgb):
                    bg_mask[nidx] = 1
                    q.append((cx, cy - 1))
        if cy + 1 < h:
            nidx = (cy + 1) * w + cx
            if not bg_mask[nidx]:
                r, g, b, a = px[cx, cy + 1]
                if is_bg_white(r, g, b, a, bg_rgb):
                    bg_mask[nidx] = 1
                    q.append((cx, cy + 1))

    # 识别并清理完全被深色描边包围的纯白背景孔洞（如腿间/臂下/破损披风空隙）
    # 严格要求纯中性白（avg_sat <= 3.5, avg_lum >= 247）且外围边框非高光区（avg_bl <= 190），100% 保护冰晶/高光眼
    hole_visited = bytearray(bg_mask)
    min_hole_area = max(24, int(w * h * 0.000015))
    for y in range(1, h - 1):
        row = y * w
        for x in range(1, w - 1):
            idx = row + x
            if hole_visited[idx]:
                continue
            r, g, b, a = px[x, y]
            if min(r, g, b) >= 240 and (max(r, g, b) - min(r, g, b)) <= 8 and a > 220:
                comp = []
                sum_lum = 0.0
                sum_sat = 0.0
                border_lums = []
                hq = collections.deque([(x, y)])
                hole_visited[idx] = 1
                while hq:
                    hx, hy = hq.popleft()
                    comp.append((hx, hy))
                    hr, hg, hb, _ = px[hx, hy]
                    sum_lum += 0.299 * hr + 0.587 * hg + 0.114 * hb
                    sum_sat += max(hr, hg, hb) - min(hr, hg, hb)
                    for nx, ny in ((hx - 1, hy), (hx + 1, hy), (hx, hy - 1), (hx, hy + 1)):
                        if 0 <= nx < w and 0 <= ny < h:
                            nidx = ny * w + nx
                            nr, ng, nb, na = px[nx, ny]
                            is_pure_w = min(nr, ng, nb) >= 232 and (max(nr, ng, nb) - min(nr, ng, nb)) <= 10 and na > 220
                            if not hole_visited[nidx] and is_pure_w:
                                hole_visited[nidx] = 1
                                hq.append((nx, ny))
                            elif not bg_mask[nidx] and not is_pure_w:
                                border_lums.append(0.299 * nr + 0.587 * ng + 0.114 * nb)
                if len(comp) >= min_hole_area and border_lums:
                    avg_lum = sum_lum / len(comp)
                    avg_sat = sum_sat / len(comp)
                    avg_bl = sum(border_lums) / len(border_lums)
                    if avg_lum >= 247.0 and avg_sat <= 3.5 and avg_bl <= 190.0:
                        for hx, hy in comp:
                            bg_mask[hy * w + hx] = 1

    # 应用透明背景
    for y in range(h):
        row = y * w
        for x in range(w):
            if bg_mask[row + x]:
                px[x, y] = (0, 0, 0, 0)

    # 2 轮边缘去白晕（Color Decontamination + 柔和 alpha 羽化）
    for pass_idx in range(2):
        updates = []
        for y in range(h):
            row = y * w
            for x in range(w):
                idx = row + x
                if bg_mask[idx]:
                    continue
                r, g, b, a = px[x, y]
                if a == 0:
                    continue
                # 检查 8 邻域是否接触透明背景
                adj_bg = 0
                for dy in (-1, 0, 1):
                    ny = y + dy
                    if ny < 0 or ny >= h:
                        continue
                    nrow = ny * w
                    for dx in (-1, 0, 1):
                        if dx == 0 and dy == 0:
                            continue
                        nx = x + dx
                        if 0 <= nx < w and (bg_mask[nrow + nx] or px[nx, ny][3] < 24):
                            adj_bg += 1
                if adj_bg == 0:
                    continue

                lum = 0.299 * r + 0.587 * g + 0.114 * b
                sat = max(r, g, b) - min(r, g, b)
                if lum < 135 and pass_idx == 1:
                    continue
                if lum < 145 and sat > 35:
                    continue

                # 采集附近内部实心像素颜色（用于去白底混合色反解）
                sr = sg = sb = cnt = 0
                for dy in (-2, -1, 0, 1, 2):
                    ny = y + dy
                    if ny < 0 or ny >= h:
                        continue
                    nrow = ny * w
                    for dx in (-2, -1, 0, 1, 2):
                        nx = x + dx
                        if 0 <= nx < w and not bg_mask[nrow + nx]:
                            nr, ng, nb, na = px[nx, ny]
                            nlum = 0.299 * nr + 0.587 * ng + 0.114 * nb
                            if na >= 230 and nlum < 150:
                                sr += nr
                                sg += ng
                                sb += nb
                                cnt += 1

                if cnt > 0:
                    fr, fg, fb = sr / cnt, sg / cnt, sb / cnt
                else:
                    fr, fg, fb = 28.0, 24.0, 34.0
                flum = 0.299 * fr + 0.587 * fg + 0.114 * fb

                if sat <= 34 and lum >= 150:
                    # 浅灰/泛白抗锯齿边：按白底混合模型反解真 alpha 并用深色描边替换泛白 RGB
                    denom = max(40.0, 255.0 - flum)
                    est_alpha = max(0.0, min(1.0, (255.0 - lum) / denom))
                    if lum >= 225 and adj_bg >= 2:
                        est_alpha *= 0.25
                    new_a = int(round(a * est_alpha))
                    if new_a < 18:
                        updates.append((x, y, 0, 0, 0, 0, True))
                    else:
                        updates.append((x, y, int(round(fr)), int(round(fg)), int(round(fb)), new_a, False))
                elif pass_idx == 0 and lum >= 175 and sat <= 60:
                    # 轻微染白的有色边界：轻度拉暗并压低半透明白晕
                    est_alpha = max(0.25, min(1.0, (255.0 - lum) / 110.0))
                    nr = int(max(0, min(255, (r - (1.0 - est_alpha) * 255.0) / max(0.35, est_alpha))))
                    ng = int(max(0, min(255, (g - (1.0 - est_alpha) * 255.0) / max(0.35, est_alpha))))
                    nb = int(max(0, min(255, (b - (1.0 - est_alpha) * 255.0) / max(0.35, est_alpha))))
                    updates.append((x, y, nr, ng, nb, int(round(a * min(1.0, est_alpha + 0.15))), False))

        for x, y, nr, ng, nb, na, became_bg in updates:
            px[x, y] = (nr, ng, nb, na)
            if became_bg:
                bg_mask[y * w + x] = 1

    return rgba


def find_four_frame_bboxes(rgba, alpha_thresh=20):
    """基于 8-连通区域自动识别从左到右 4 个独立动作帧边界框（支持小碎片归并与轻度粘连切分）。"""
    w, h = rgba.size
    px = rgba.load()

    visited = bytearray(w * h)
    comps = []  # [area, x0, y0, x1, y1, sum_x]

    for y in range(h):
        row = y * w
        for x in range(w):
            idx = row + x
            if visited[idx] or px[x, y][3] < alpha_thresh:
                continue
            q = collections.deque([(x, y)])
            visited[idx] = 1
            area = 0
            x0 = x1 = x
            y0 = y1 = y
            sum_x = 0
            while q:
                cx, cy = q.popleft()
                area += 1
                sum_x += cx
                if cx < x0:
                    x0 = cx
                if cx > x1:
                    x1 = cx
                if cy < y0:
                    y0 = cy
                if cy > y1:
                    y1 = cy
                for dy in (-1, 0, 1):
                    ny = cy + dy
                    if ny < 0 or ny >= h:
                        continue
                    nrow = ny * w
                    for dx in (-1, 0, 1):
                        if dx == 0 and dy == 0:
                            continue
                        nx = cx + dx
                        if 0 <= nx < w:
                            nidx = nrow + nx
                            if not visited[nidx] and px[nx, ny][3] >= alpha_thresh:
                                visited[nidx] = 1
                                q.append((nx, ny))
            comps.append([area, x0, y0, x1, y1, sum_x / float(area)])

    if not comps:
        raise RuntimeError("No foreground pixels detected after background removal")

    total_area = sum(c[0] for c in comps)
    noise_thresh = max(8, int(total_area * 0.0002))
    comps = [c for c in comps if c[0] >= noise_thresh]

    # 按面积筛出主体连通块（单帧主体通常占总有效像素的 5% 以上）
    major = [c for c in comps if c[0] >= total_area * 0.045]
    satellites = [c for c in comps if c[0] < total_area * 0.045]

    # 如果超过 4 个主体块（如角色身体分成 2 块），按水平间隔最近合并至 4 组
    while len(major) > 4:
        major.sort(key=lambda c: c[5])
        best_i = 0
        best_gap = float("inf")
        for i in range(len(major) - 1):
            gap = major[i + 1][1] - major[i][3]
            if gap < best_gap:
                best_gap = gap
                best_i = i
        a, b = major[best_i], major[best_i + 1]
        merged_area = a[0] + b[0]
        merged = [
            merged_area,
            min(a[1], b[1]),
            min(a[2], b[2]),
            max(a[3], b[3]),
            max(a[4], b[4]),
            (a[5] * a[0] + b[5] * b[0]) / merged_area,
        ]
        major[best_i : best_i + 2] = [merged]

    # 如果少于 4 个主体块（相邻两帧尾部/武器轻度粘连），按最宽块在垂直投影最小谷值处切分
    def split_widest(box):
        _, bx0, by0, bx1, by1, _ = box
        bw = bx1 - bx0 + 1
        col_counts = []
        for x in range(bx0, bx1 + 1):
            cnt = 0
            for y in range(by0, by1 + 1):
                if px[x, y][3] >= alpha_thresh:
                    cnt += 1
            col_counts.append(cnt)
        # 在中间 30%~70% 区间寻找最少前景像素列
        s0 = max(1, int(bw * 0.30))
        s1 = min(bw - 2, int(bw * 0.70))
        cut_offset = min(range(s0, s1 + 1), key=lambda k: col_counts[k])
        cut_x = bx0 + cut_offset

        def tight_sub(sx0, sx1):
            tx0, ty0, tx1, ty1 = sx1, by1, sx0, by0
            area = 0
            sum_x = 0
            for y in range(by0, by1 + 1):
                for x in range(sx0, sx1 + 1):
                    if px[x, y][3] >= alpha_thresh:
                        area += 1
                        sum_x += x
                        if x < tx0:
                            tx0 = x
                        if x > tx1:
                            tx1 = x
                        if y < ty0:
                            ty0 = y
                        if y > ty1:
                            ty1 = y
            return [area, tx0, ty0, tx1, ty1, sum_x / float(max(1, area))]

        return tight_sub(bx0, cut_x), tight_sub(cut_x + 1, bx1)

    while len(major) < 4:
        widest_idx = max(range(len(major)), key=lambda i: major[i][3] - major[i][1])
        left_b, right_b = split_widest(major[widest_idx])
        major[widest_idx : widest_idx + 1] = [left_b, right_b]

    major.sort(key=lambda c: c[5])

    # 将卫星小连通块（漂浮毒滴/冰晶碎片等）归并到水平最近的帧
    for s in satellites:
        scx = s[5]
        best_i = min(
            range(4),
            key=lambda i: 0
            if major[i][1] <= scx <= major[i][3]
            else min(abs(scx - major[i][1]), abs(scx - major[i][3])),
        )
        m = major[best_i]
        # 仅吸收距离主体不太远的碎片，防止吸收远处杂点
        max_reach = max(40, (m[3] - m[1]) * 0.45)
        dist = 0 if m[1] <= scx <= m[3] else min(abs(scx - m[1]), abs(scx - m[3]))
        if dist <= max_reach:
            m[0] += s[0]
            m[1] = min(m[1], s[1])
            m[2] = min(m[2], s[2])
            m[3] = max(m[3], s[3])
            m[4] = max(m[4], s[4])

    return [(m[1], m[2], m[3], m[4]) for m in major]


def compute_alpha_centroid_x(crop_im):
    w, h = crop_im.size
    px = crop_im.load()
    total_w = 0.0
    sum_x = 0.0
    for y in range(h):
        for x in range(w):
            a = px[x, y][3]
            if a >= 24:
                total_w += a
                sum_x += x * a
    return (sum_x / total_w) if total_w > 0 else (w / 2.0)


def process_one_sheet(raw_path, out_dir=OUT_DIR):
    archetype = detect_archetype(raw_path)
    frame_w, frame_h, bottom_margin, top_pad, side_pad = ARCHETYPE_SPECS[archetype]
    out_name = output_name_for(raw_path)
    out_path = os.path.join(out_dir, out_name)

    with Image.open(raw_path) as src:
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

    inner_w = frame_w - 2 * side_pad
    inner_h = frame_h - bottom_margin - top_pad
    scale = min(inner_w / float(max_bw), inner_h / float(max_bh))

    sheet = Image.new("RGBA", (frame_w * 4, frame_h), (0, 0, 0, 0))
    baseline_y = frame_h - bottom_margin

    for idx, crop in enumerate(crops):
        sw = max(1, int(round(crop.size[0] * scale)))
        sh = max(1, int(round(crop.size[1] * scale)))
        resized = crop.resize((sw, sh), Image.Resampling.LANCZOS)

        # 水平居中：采用 60% 边界框中心 + 40% Alpha 质心，兼顾视觉居中与行走零抖动
        mass_cx = compute_alpha_centroid_x(resized)
        blend_cx = 0.6 * (sw / 2.0) + 0.4 * mass_cx
        paste_x = int(round(frame_w / 2.0 - blend_cx))
        paste_x = max(1, min(frame_w - sw - 1, paste_x))

        # 底部基线统一对齐
        paste_y = baseline_y - sh
        paste_y = max(1, min(frame_h - sh - 1, paste_y))

        sheet.paste(resized, (idx * frame_w + paste_x, paste_y), resized)

    os.makedirs(out_dir, exist_ok=True)
    quantized = sheet.quantize(
        colors=256,
        method=Image.Quantize.FASTOCTREE,
        dither=Image.Dither.FLOYDSTEINBERG,
    )
    quantized.save(out_path, format="PNG", optimize=True)

    file_size = os.path.getsize(out_path)
    return {
        "name": out_name,
        "archetype": archetype,
        "size": (frame_w * 4, frame_h),
        "bytes": file_size,
        "frame_bboxes": bboxes,
        "scale": scale,
    }


def main():
    if len(sys.argv) > 1:
        inputs = sys.argv[1:]
    else:
        inputs = sorted(glob.glob(os.path.join(RAW_DIR, "*_raw.png")))

    if not inputs:
        print(f"No *_raw.png files found in {RAW_DIR}", file=sys.stderr)
        sys.exit(1)

    total_bytes = 0
    for path in inputs:
        res = process_one_sheet(path)
        total_bytes += res["bytes"]
        w, h = res["size"]
        print(
            f"[ok] {res['name']:24s} {w:3d}x{h:<3d} | "
            f"{res['bytes'] / 1024:5.1f} KB | "
            f"frames=4 | scale={res['scale']:.4f}"
        )
    print("-" * 68)
    print(f"Processed {len(inputs)} sheets | Total: {total_bytes / 1024:.1f} KB")


if __name__ == "__main__":
    main()
