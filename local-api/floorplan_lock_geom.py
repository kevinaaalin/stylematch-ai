#!/usr/bin/env python3
"""Deterministic CAD floorplan preprocessing, 1:1 registration, and object-lock verification.

Uses only Python standard library, Pillow (PIL), and NumPy (with optional cv2 fast-path
never required) to guarantee zero external binary/package fragility.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageOps

SDXL_CANVAS_MULTIPLE = 64
SDXL_MIN_PIXELS = 786432
SDXL_MAX_PIXELS = 1310720
SDXL_MIN_SIDE = 512
SDXL_MAX_SIDE = 1536

DEFAULT_VERIFY_THRESHOLDS = {
    "require_canvas_lock": True,
    "max_aspect_drift": 0.02,
    "min_edge_recall_tol2": 0.55,
    "min_edge_recall_tol3": 0.70,
    "min_quadrant_recall_tol3": 0.45,
    "min_luma_std": 8.0,
    "min_chroma_mean": 4.0,
    "min_saturated_fraction": 0.05,
}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def load_rgb_image(path: Path) -> Image.Image:
    with Image.open(path) as raw:
        img = ImageOps.exif_transpose(raw)
        if img.mode in ("RGBA", "LA", "PA") or (
            img.mode == "P" and "transparency" in img.info
        ):
            rgba = img.convert("RGBA")
            bg = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
            img = Image.alpha_composite(bg, rgba).convert("RGB")
        else:
            img = img.convert("RGB")
    return img


def connected_components_rle(mask: np.ndarray) -> tuple[list[dict[str, Any]], np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Compute 8-connected components via scanline run-length union-find in pure NumPy/Python."""
    h, w = mask.shape
    if h == 0 or w == 0 or not bool(mask.any()):
        empty = np.zeros(0, dtype=np.int32)
        return [], empty, empty, empty, empty

    padded = np.pad(mask, ((0, 0), (1, 1)), constant_values=False)
    diff = np.diff(padded.astype(np.int8), axis=1)
    ys, xs0 = np.nonzero(diff == 1)
    _, xs1 = np.nonzero(diff == -1)
    n = int(len(ys))
    if n == 0:
        empty = np.zeros(0, dtype=np.int32)
        return [], empty, empty, empty, empty

    parent = list(range(n))

    def find(a: int) -> int:
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            if ra < rb:
                parent[rb] = ra
            else:
                parent[ra] = rb

    row_slices: dict[int, tuple[int, int]] = {}
    i = 0
    while i < n:
        y = int(ys[i])
        j = i + 1
        while j < n and ys[j] == y:
            j += 1
        row_slices[y] = (i, j)
        i = j

    for y in sorted(row_slices):
        prev = row_slices.get(y - 1)
        if prev is None:
            continue
        i0, j0 = prev
        i1, j1 = row_slices[y]
        p, q = i0, i1
        while p < j0 and q < j1:
            a0, a1 = int(xs0[p]), int(xs1[p])
            b0, b1 = int(xs0[q]), int(xs1[q])
            if b0 <= a1 and a0 <= b1:
                union(p, q)
            if a1 < b1:
                p += 1
            else:
                q += 1

    roots = np.empty(n, dtype=np.int32)
    comp_map: dict[int, dict[str, Any]] = {}
    for k in range(n):
        r = find(k)
        roots[k] = r
        y = int(ys[k])
        x0 = int(xs0[k])
        x1 = int(xs1[k])
        run_len = x1 - x0
        comp = comp_map.get(r)
        if comp is None:
            comp_map[r] = {
                "root": r,
                "x0": x0,
                "y0": y,
                "x1": x1,
                "y1": y + 1,
                "area": run_len,
            }
        else:
            if x0 < comp["x0"]:
                comp["x0"] = x0
            if y < comp["y0"]:
                comp["y0"] = y
            if x1 > comp["x1"]:
                comp["x1"] = x1
            if y + 1 > comp["y1"]:
                comp["y1"] = y + 1
            comp["area"] += run_len

    return list(comp_map.values()), ys, xs0, xs1, roots


def _split_projection_segments(counts: np.ndarray, min_gutter: int, noise_thresh: int) -> list[tuple[int, int]]:
    empty = counts <= noise_thresh
    segments: list[tuple[int, int]] = []
    in_seg = False
    seg_start = 0
    gap = 0
    for idx in range(len(empty)):
        if not bool(empty[idx]):
            if not in_seg:
                in_seg = True
                seg_start = idx
            gap = 0
        else:
            if in_seg:
                gap += 1
                if gap >= min_gutter:
                    segments.append((seg_start, idx - gap + 1))
                    in_seg = False
    if in_seg:
        segments.append((seg_start, len(empty) - gap))
    return [(s, e) for s, e in segments if e > s]


def detect_cad_roi(gray: np.ndarray, crop_mode: str = "auto_cad_roi") -> dict[str, Any]:
    """Separate main CAD floorplan panel from title blocks / captions via whitespace gutters."""
    h, w = gray.shape
    if crop_mode == "full":
        return {
            "crop_box": [0, 0, w, h],
            "panel_count": 1,
            "method": "full",
        }

    ink = gray < 230
    if not bool(ink.any()):
        return {
            "crop_box": [0, 0, w, h],
            "panel_count": 1,
            "method": "empty_fallback",
        }

    ys_all, xs_all = np.nonzero(ink)
    gx0, gy0 = int(xs_all.min()), int(ys_all.min())
    gx1, gy1 = int(xs_all.max()) + 1, int(ys_all.max()) + 1
    content_w = max(1, gx1 - gx0)
    content_h = max(1, gy1 - gy0)

    sub_ink = ink[gy0:gy1, gx0:gx1]
    col_counts = sub_ink.sum(axis=0)
    min_x_gutter = max(22, int(0.014 * content_w))
    x_segs = _split_projection_segments(col_counts, min_gutter=min_x_gutter, noise_thresh=2)

    panels: list[dict[str, Any]] = []
    for sx0, sx1 in x_segs:
        seg_mask = sub_ink[:, sx0:sx1]
        sy_idx = np.nonzero(seg_mask.any(axis=1))[0]
        if len(sy_idx) == 0:
            continue
        sy0 = int(sy_idx[0])
        sy1 = int(sy_idx[-1]) + 1
        pw = sx1 - sx0
        ph = sy1 - sy0
        p_ink = int(seg_mask.sum())
        panels.append(
            {
                "x0": gx0 + sx0,
                "y0": gy0 + sy0,
                "x1": gx0 + sx1,
                "y1": gy0 + sy1,
                "w": pw,
                "h": ph,
                "ink": p_ink,
                "span_score": p_ink * min(pw, ph),
            }
        )

    if len(panels) <= 1:
        rx0, ry0, rx1, ry1 = gx0, gy0, gx1, gy1
        method = "tight_bbox"
    else:
        # Select main CAD drawing panel and exclude peripheral title blocks / isolated captions
        panels_sorted = sorted(panels, key=lambda p: p["span_score"], reverse=True)
        main = panels_sorted[0]
        kept = [main]
        for cand in panels_sorted[1:]:
            # Exclude narrow title blocks or isolated small captions separated by a clear gutter
            is_small_caption = cand["ink"] < 0.20 * main["ink"] and cand["h"] < 0.25 * main["h"]
            is_side_title_block = (
                (cand["span_score"] < 0.40 * main["span_score"] and cand["ink"] < 0.75 * main["ink"])
                or (cand["ink"] < 0.45 * main["ink"] and cand["w"] < 0.48 * main["w"])
            )
            if not (is_small_caption or is_side_title_block):
                kept.append(cand)
        rx0 = min(p["x0"] for p in kept)
        ry0 = min(p["y0"] for p in kept)
        rx1 = max(p["x1"] for p in kept)
        ry1 = max(p["y1"] for p in kept)
        method = "auto_x_gutter"

    # Also check vertical whitespace gutter inside selected ROI (e.g. bottom title block)
    roi_ink = ink[ry0:ry1, rx0:rx1]
    row_counts = roi_ink.sum(axis=1)
    min_y_gutter = max(25, int(0.018 * max(1, ry1 - ry0)))
    y_segs = _split_projection_segments(row_counts, min_gutter=min_y_gutter, noise_thresh=2)
    if len(y_segs) > 1:
        v_panels = []
        for sy0, sy1 in y_segs:
            seg_mask = roi_ink[sy0:sy1, :]
            sx_idx = np.nonzero(seg_mask.any(axis=0))[0]
            if len(sx_idx) == 0:
                continue
            sx0, sx1 = int(sx_idx[0]), int(sx_idx[-1]) + 1
            pw, ph = sx1 - sx0, sy1 - sy0
            p_ink = int(seg_mask.sum())
            v_panels.append(
                {
                    "x0": rx0 + sx0,
                    "y0": ry0 + sy0,
                    "x1": rx0 + sx1,
                    "y1": ry0 + sy1,
                    "w": pw,
                    "h": ph,
                    "ink": p_ink,
                    "span_score": p_ink * min(pw, ph),
                }
            )
        if len(v_panels) > 1:
            v_sorted = sorted(v_panels, key=lambda p: p["span_score"], reverse=True)
            v_main = v_sorted[0]
            v_kept = [v_main]
            for cand in v_sorted[1:]:
                is_caption = cand["ink"] < 0.20 * v_main["ink"] and cand["h"] < 0.20 * v_main["h"]
                is_bottom_title = cand["ink"] < 0.35 * v_main["ink"] and cand["h"] < 0.25 * v_main["h"]
                if not (is_caption or is_bottom_title):
                    v_kept.append(cand)
            rx0 = min(p["x0"] for p in v_kept)
            ry0 = min(p["y0"] for p in v_kept)
            rx1 = max(p["x1"] for p in v_kept)
            ry1 = max(p["y1"] for p in v_kept)
            method = f"{method}+y_gutter"

    # Add a small white safety padding around the ROI without encroaching on excluded panels
    pad = max(8, int(round(0.01 * max(rx1 - rx0, ry1 - ry0))))
    left_limit = 0
    right_limit = w
    top_limit = 0
    bottom_limit = h
    for p in panels:
        if p["x1"] <= rx0:
            left_limit = max(left_limit, (p["x1"] + rx0) // 2)
        if p["x0"] >= rx1:
            right_limit = min(right_limit, (rx1 + p["x0"]) // 2)

    rx0 = max(left_limit, rx0 - pad)
    ry0 = max(top_limit, ry0 - pad)
    rx1 = min(right_limit, rx1 + pad)
    ry1 = min(bottom_limit, ry1 + pad)

    return {
        "crop_box": [int(rx0), int(ry0), int(rx1), int(ry1)],
        "panel_count": len(panels),
        "method": method,
    }


def choose_sdxl_canvas(roi_w: int, roi_h: int, target_long_edge: int = 1024) -> tuple[int, int]:
    """Pick (W, H) multiples of 64 within [786432, 1310720] px matching ROI aspect."""
    snapped_long = int(round(target_long_edge / SDXL_CANVAS_MULTIPLE)) * SDXL_CANVAS_MULTIPLE
    snapped_long = max(SDXL_MIN_SIDE, min(SDXL_MAX_SIDE, snapped_long))
    roi_aspect = roi_w / max(1, roi_h)

    candidates: list[tuple[float, int, int]] = []
    for cw in range(SDXL_MIN_SIDE, SDXL_MAX_SIDE + 1, SDXL_CANVAS_MULTIPLE):
        for ch in range(SDXL_MIN_SIDE, SDXL_MAX_SIDE + 1, SDXL_CANVAS_MULTIPLE):
            area = cw * ch
            if area < SDXL_MIN_PIXELS or area > SDXL_MAX_PIXELS:
                continue
            aspect_err = abs(math.log((cw / ch) / roi_aspect))
            long_err = abs(max(cw, ch) - snapped_long) / max(1, snapped_long)
            score = aspect_err * 10.0 + long_err * 2.5
            candidates.append((score, cw, ch))

    if not candidates:
        return (1024, 1024)

    # Prefer exact snapped_long when a legal candidate fits the ROI aspect well
    exact_long = [c for c in candidates if max(c[1], c[2]) == snapped_long and abs(math.log((c[1] / c[2]) / roi_aspect)) <= 0.18]
    pool = exact_long if exact_long else candidates
    pool.sort(key=lambda item: (item[0], abs(item[1] * item[2] - snapped_long * snapped_long)))
    _, best_w, best_h = pool[0]
    return int(best_w), int(best_h)


def _convolve2d(arr: np.ndarray, kernel: np.ndarray) -> np.ndarray:
    kh, kw = kernel.shape
    ph, pw = kh // 2, kw // 2
    padded = np.pad(arr, ((ph, ph), (pw, pw)), mode="edge")
    out = np.zeros_like(arr, dtype=np.float32)
    h, w = arr.shape
    for ky in range(kh):
        for kx in range(kw):
            w_val = float(kernel[ky, kx])
            if w_val != 0.0:
                out += w_val * padded[ky : ky + h, kx : kx + w]
    return out


def compute_canny_edges(gray: np.ndarray, low_ratio: float = 0.35, high_ratio: float = 0.70, sigma: float = 1.0) -> np.ndarray:
    """Pure-NumPy Canny edge detector (5x5 Gaussian -> Sobel -> NMS -> hysteresis)."""
    if sigma > 0:
        ax = np.arange(-2, 3, dtype=np.float32)
        g1 = np.exp(-(ax ** 2) / (2.0 * sigma * sigma))
        g_kernel = np.outer(g1, g1)
        g_kernel /= g_kernel.sum()
        smooth = _convolve2d(gray.astype(np.float32), g_kernel)
    else:
        smooth = gray.astype(np.float32)

    kx = np.array([[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]], dtype=np.float32)
    ky = np.array([[-1, -2, -1], [0, 0, 0], [1, 2, 1]], dtype=np.float32)
    gx = _convolve2d(smooth, kx)
    gy = _convolve2d(smooth, ky)
    mag = np.hypot(gx, gy)
    if float(mag.max()) <= 1e-6:
        return np.zeros(gray.shape, dtype=bool)

    # Normalize against standard 0..255 Sobel scale (max theoretical ~1020, practical sharp step ~510)
    # Using fixed physical scale avoids noise amplification on blank images while keeping invariance.
    low_thr = float(low_ratio) * 255.0
    high_thr = float(high_ratio) * 255.0

    angle = (np.degrees(np.arctan2(gy, gx)) + 180.0) % 180.0
    h, w = mag.shape
    padded_mag = np.pad(mag, ((1, 1), (1, 1)), mode="constant", constant_values=0.0)
    c = mag

    # 4 quantized directions: 0 deg, 45 deg, 90 deg, 135 deg
    d0 = (angle < 22.5) | (angle >= 157.5)
    d45 = (angle >= 22.5) & (angle < 67.5)
    d90 = (angle >= 67.5) & (angle < 112.5)
    d135 = (angle >= 112.5) & (angle < 157.5)

    nms = np.zeros_like(mag)
    m0 = d0 & (c >= padded_mag[1 : 1 + h, 2 : 2 + w]) & (c >= padded_mag[1 : 1 + h, 0:w])
    m45 = d45 & (c >= padded_mag[0:h, 2 : 2 + w]) & (c >= padded_mag[2 : 2 + h, 0:w])
    m90 = d90 & (c >= padded_mag[0:h, 1 : 1 + w]) & (c >= padded_mag[2 : 2 + h, 1 : 1 + w])
    m135 = d135 & (c >= padded_mag[0:h, 0:w]) & (c >= padded_mag[2 : 2 + h, 2 : 2 + w])
    keep = m0 | m45 | m90 | m135
    nms[keep] = c[keep]

    strong = nms >= high_thr
    weak = (nms >= low_thr) & (~strong)
    if not bool(strong.any()):
        return np.zeros(gray.shape, dtype=bool)

    # Iterative 8-connected hysteresis from strong edges into weak edges
    edges = strong.copy()
    while True:
        ep = np.pad(edges, ((1, 1), (1, 1)), constant_values=False)
        nbr = (
            ep[0:h, 0:w] | ep[0:h, 1 : 1 + w] | ep[0:h, 2 : 2 + w]
            | ep[1 : 1 + h, 0:w] | ep[1 : 1 + h, 2 : 2 + w]
            | ep[2 : 2 + h, 0:w] | ep[2 : 2 + h, 1 : 1 + w] | ep[2 : 2 + h, 2 : 2 + w]
        )
        promoted = weak & nbr & (~edges)
        if not bool(promoted.any()):
            break
        edges |= promoted
    return edges


def compute_multichannel_edges(rgb: np.ndarray, low_thr: float = 24.0, high_thr: float = 58.0) -> np.ndarray:
    """Extract architectural edges across luminance and RGB channels for colored renders."""
    f = rgb.astype(np.float32)
    luma = 0.299 * f[:, :, 0] + 0.587 * f[:, :, 1] + 0.114 * f[:, :, 2]

    ax = np.arange(-1, 2, dtype=np.float32)
    g1 = np.exp(-(ax ** 2) / 1.5)
    g_kernel = np.outer(g1, g1)
    g_kernel /= g_kernel.sum()

    kx = np.array([[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]], dtype=np.float32)
    ky = np.array([[-1, -2, -1], [0, 0, 0], [1, 2, 1]], dtype=np.float32)

    best_mag = np.zeros(luma.shape, dtype=np.float32)
    best_gx = np.zeros(luma.shape, dtype=np.float32)
    best_gy = np.zeros(luma.shape, dtype=np.float32)

    channels = [(luma, 1.0), (f[:, :, 0], 0.85), (f[:, :, 1], 0.85), (f[:, :, 2], 0.85)]
    for ch, weight in channels:
        sm = _convolve2d(ch, g_kernel)
        gx = _convolve2d(sm, kx) * weight
        gy = _convolve2d(sm, ky) * weight
        mag = np.hypot(gx, gy)
        better = mag > best_mag
        best_mag[better] = mag[better]
        best_gx[better] = gx[better]
        best_gy[better] = gy[better]

    if float(best_mag.max()) <= 1e-6:
        return np.zeros(luma.shape, dtype=bool)

    angle = (np.degrees(np.arctan2(best_gy, best_gx)) + 180.0) % 180.0
    h, w = best_mag.shape
    padded_mag = np.pad(best_mag, ((1, 1), (1, 1)), mode="constant", constant_values=0.0)
    c = best_mag

    d0 = (angle < 22.5) | (angle >= 157.5)
    d45 = (angle >= 22.5) & (angle < 67.5)
    d90 = (angle >= 67.5) & (angle < 112.5)
    d135 = (angle >= 112.5) & (angle < 157.5)

    nms = np.zeros_like(best_mag)
    for cond, sy, sx, ty, tx in [
        (d0, 1, 2, 1, 0),
        (d45, 0, 2, 2, 0),
        (d90, 0, 1, 2, 1),
        (d135, 0, 0, 2, 2),
    ]:
        keep = cond & (c >= padded_mag[sy : sy + h, sx : sx + w]) & (c >= padded_mag[ty : ty + h, tx : tx + w])
        nms[keep] = c[keep]

    strong = nms >= high_thr
    weak = (nms >= low_thr) & (~strong)
    if not bool(strong.any()):
        return np.zeros(luma.shape, dtype=bool)

    edges = strong.copy()
    while True:
        ep = np.pad(edges, ((1, 1), (1, 1)), constant_values=False)
        nbr = (
            ep[0:h, 0:w] | ep[0:h, 1 : 1 + w] | ep[0:h, 2 : 2 + w]
            | ep[1 : 1 + h, 0:w] | ep[1 : 1 + h, 2 : 2 + w]
            | ep[2 : 2 + h, 0:w] | ep[2 : 2 + h, 1 : 1 + w] | ep[2 : 2 + h, 2 : 2 + w]
        )
        promoted = weak & nbr & (~edges)
        if not bool(promoted.any()):
            break
        edges |= promoted
    return edges


def dilate_disk(mask: np.ndarray, radius: int) -> np.ndarray:
    """Fast Euclidean disk binary dilation in pure NumPy."""
    if radius <= 0 or not bool(mask.any()):
        return mask.copy()
    h, w = mask.shape
    padded = np.pad(mask, ((radius, radius), (radius, radius)), mode="constant", constant_values=False)
    out = np.zeros_like(mask, dtype=bool)
    r2 = radius * radius
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            if dx * dx + dy * dy <= r2:
                y0 = radius + dy
                x0 = radius + dx
                out |= padded[y0 : y0 + h, x0 : x0 + w]
    return out


def suppress_small_text_blobs(gray: np.ndarray, canvas_long_edge: int) -> tuple[np.ndarray, dict[str, int]]:
    """Suppress isolated small text-glyph blobs while preserving walls, doors, and furniture."""
    dark = gray < 200
    comps, ys, xs0, xs1, roots = connected_components_rle(dark)
    if not comps:
        return gray, {"suppressed_components": 0, "suppressed_pixels": 0, "retained_components": 0}

    single_glyph_max = max(18, int(round(0.018 * canvas_long_edge)))
    label_str_max_h = max(22, int(round(0.022 * canvas_long_edge)))
    label_str_max_w = max(52, int(round(0.052 * canvas_long_edge)))

    suppressed_roots: set[int] = set()
    suppressed_pixels = 0
    for c in comps:
        bw = c["x1"] - c["x0"]
        bh = c["y1"] - c["y0"]
        area = c["area"]
        min_dim = min(bw, bh)
        max_dim = max(bw, bh)
        fill_ratio = area / max(1, bw * bh)

        # Protect thin elongated structural lines (e.g. 1x16 or 2x18 CAD wall/window ticks)
        if min_dim <= 2 and max_dim >= 5:
            continue

        is_speck = area <= 8 and max_dim <= 4
        is_single_glyph = (
            max_dim <= single_glyph_max
            and area <= 160
            and min_dim >= 3
            and fill_ratio >= 0.20
        )
        is_merged_label = (
            bh <= label_str_max_h
            and bw <= label_str_max_w
            and area <= 520
            and min_dim >= 5
            and (fill_ratio >= 0.42 or (bw >= int(1.3 * bh) and fill_ratio >= 0.38))
        )

        if is_speck or is_single_glyph or is_merged_label:
            suppressed_roots.add(int(c["root"]))
            suppressed_pixels += int(area)

    cleaned = gray.copy()
    if suppressed_roots:
        # Paint suppressed components pure white with 1px halo for anti-aliased fringes
        supp_mask = np.zeros(gray.shape, dtype=bool)
        supp_root_arr = np.isin(roots, list(suppressed_roots))
        for k in np.nonzero(supp_root_arr)[0]:
            y = int(ys[k])
            x0 = int(xs0[k])
            x1 = int(xs1[k])
            supp_mask[y, x0:x1] = True
        # Expand 1px only where pixels are light anti-aliased fringe (>= 150)
        fringe = dilate_disk(supp_mask, 1) & (~supp_mask) & (cleaned >= 140)
        cleaned[supp_mask | fringe] = 255

    return cleaned, {
        "suppressed_components": len(suppressed_roots),
        "suppressed_pixels": suppressed_pixels,
        "retained_components": len(comps) - len(suppressed_roots),
    }


def prepare_floorplan(
    input_path: Path,
    out_dir: Path,
    target_long_edge: int = 1024,
    crop_mode: str = "auto_cad_roi",
    suppress_text: bool = True,
) -> dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    img = load_rgb_image(input_path)
    src_w, src_h = img.size
    gray_src = np.asarray(img.convert("L"), dtype=np.uint8)

    roi_info = detect_cad_roi(gray_src, crop_mode=crop_mode)
    rx0, ry0, rx1, ry1 = roi_info["crop_box"]
    roi_w = max(1, rx1 - rx0)
    roi_h = max(1, ry1 - ry0)
    roi_img = img.crop((rx0, ry0, rx1, ry1))

    canvas_w, canvas_h = choose_sdxl_canvas(roi_w, roi_h, target_long_edge=target_long_edge)
    margin = max(12, min(24, int(round(0.016 * max(canvas_w, canvas_h)))))
    avail_w = max(64, canvas_w - 2 * margin)
    avail_h = max(64, canvas_h - 2 * margin)
    scale = min(avail_w / roi_w, avail_h / roi_h)
    scaled_w = max(1, int(round(roi_w * scale)))
    scaled_h = max(1, int(round(roi_h * scale)))

    pad_left = (canvas_w - scaled_w) // 2
    pad_top = (canvas_h - scaled_h) // 2
    content_box = [pad_left, pad_top, pad_left + scaled_w, pad_top + scaled_h]

    roi_gray = np.asarray(roi_img.convert("L"), dtype=np.float32)
    # Contrast-normalize at native ROI resolution BEFORE downsampling so 1px medium-gray
    # CAD fixtures (e.g. ~150..195) stay crisp while light gray hatch fills (>= 218) turn pure white.
    roi_norm = np.clip((roi_gray - 40.0) / (195.0 - 40.0), 0.0, 1.0) * 255.0
    roi_u8 = np.round(roi_norm).astype(np.uint8)
    roi_dark = roi_u8 < 200
    roi_u8[roi_dark] = np.clip(roi_u8[roi_dark].astype(np.float32) * 0.35, 0, 255).astype(np.uint8)

    roi_clean_pil = Image.fromarray(roi_u8, mode="L")
    roi_lanczos = np.asarray(roi_clean_pil.resize((scaled_w, scaled_h), Image.Resampling.LANCZOS), dtype=np.float32)
    # Blend with nearest/box dark preservation so 1px lines survive downscaling cleanly
    roi_nearest = np.asarray(roi_clean_pil.resize((scaled_w, scaled_h), Image.Resampling.NEAREST), dtype=np.float32)
    roi_scaled_f = np.minimum(roi_lanczos, 0.55 * roi_lanczos + 0.45 * roi_nearest)
    roi_scaled = np.clip(np.round(roi_scaled_f), 0, 255).astype(np.uint8)

    canvas_gray = np.full((canvas_h, canvas_w), 255, dtype=np.uint8)
    canvas_gray[pad_top : pad_top + scaled_h, pad_left : pad_left + scaled_w] = roi_scaled

    ink_boost = canvas_gray < 175
    norm_gray = canvas_gray.copy()
    norm_gray[ink_boost] = np.clip(norm_gray[ink_boost].astype(np.float32) * 0.40, 0, 255).astype(np.uint8)

    if suppress_text:
        clean_gray, text_stats = suppress_small_text_blobs(norm_gray, max(canvas_w, canvas_h))
    else:
        comps, _, _, _, _ = connected_components_rle(norm_gray < 200)
        clean_gray = norm_gray
        text_stats = {
            "suppressed_components": 0,
            "suppressed_pixels": 0,
            "retained_components": len(comps),
        }

    clean_rgb = np.stack([clean_gray, clean_gray, clean_gray], axis=-1)
    clean_path = (out_dir / "clean_plan.png").resolve()
    Image.fromarray(clean_rgb, mode="RGB").save(clean_path, format="PNG")

    # Extract crisp 1px white-on-black structural Canny contours
    canny_mask = compute_canny_edges(clean_gray, low_ratio=0.35, high_ratio=0.70, sigma=1.0)
    canny_u8 = (canny_mask.astype(np.uint8) * 255)
    canny_path = (out_dir / "control_canny.png").resolve()
    Image.fromarray(canny_u8, mode="L").save(canny_path, format="PNG")

    structure_path = (out_dir / "structure_mask.png").resolve()
    Image.fromarray(canny_u8, mode="L").save(structure_path, format="PNG")

    edge_pixels = int(canny_mask.sum())
    manifest_path = (out_dir / "manifest.json").resolve()
    transform = {
        "source_size": [src_w, src_h],
        "crop_box": [rx0, ry0, rx1, ry1],
        "roi_size": [roi_w, roi_h],
        "canvas_size": [canvas_w, canvas_h],
        "content_box": content_box,
        "scale": round(scale, 6),
        "pad_left": pad_left,
        "pad_top": pad_top,
        "pad_right": canvas_w - (pad_left + scaled_w),
        "pad_bottom": canvas_h - (pad_top + scaled_h),
    }
    artifacts = {
        "clean_plan": str(clean_path),
        "control_canny": str(canny_path),
        "structure_mask": str(structure_path),
        "manifest": str(manifest_path),
    }
    hashes = {
        "source_sha256": sha256_file(input_path),
        "clean_plan_sha256": sha256_file(clean_path),
        "control_canny_sha256": sha256_file(canny_path),
        "structure_mask_sha256": sha256_file(structure_path),
    }
    manifest = {
        "schema_version": "floorplan_lock_manifest_v1",
        "source_path": str(input_path.resolve()),
        "crop_mode": crop_mode,
        "suppress_text": bool(suppress_text),
        "target_long_edge": int(target_long_edge),
        "source_size": [src_w, src_h],
        "crop_box": [rx0, ry0, rx1, ry1],
        "roi_size": [roi_w, roi_h],
        "canvas_size": [canvas_w, canvas_h],
        "content_box": content_box,
        "scale": round(scale, 6),
        "transform": transform,
        "roi_detection": roi_info,
        "stats": {
            "edge_pixel_count": edge_pixels,
            "edge_density": round(edge_pixels / max(1, canvas_w * canvas_h), 6),
            "suppressed_text_components": text_stats["suppressed_components"],
            "suppressed_text_pixels": text_stats["suppressed_pixels"],
            "retained_components": text_stats["retained_components"],
        },
        "artifacts": artifacts,
        "hashes": hashes,
    }
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
    return manifest


def parse_thresholds(raw: str | None) -> dict[str, Any]:
    merged = dict(DEFAULT_VERIFY_THRESHOLDS)
    if not raw:
        return merged
    p = Path(raw)
    text = p.read_text(encoding="utf8") if p.is_file() else raw
    overrides = json.loads(text)
    if isinstance(overrides, dict):
        merged.update(overrides)
    return merged


def verify_floorplan(
    manifest_path: Path,
    rendered_path: Path,
    out_dir: Path,
    thresholds: dict[str, Any] | None = None,
) -> dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    thr = dict(DEFAULT_VERIFY_THRESHOLDS)
    if thresholds:
        thr.update(thresholds)

    manifest = json.loads(manifest_path.read_text(encoding="utf8"))
    exp_w, exp_h = [int(v) for v in manifest["canvas_size"]]
    cx0, cy0, cx1, cy1 = [int(v) for v in manifest["content_box"]]
    roi_w, roi_h = [int(v) for v in manifest["roi_size"]]

    struct_img = Image.open(manifest["artifacts"]["structure_mask"]).convert("L")
    struct_mask = np.asarray(struct_img, dtype=np.uint8) > 127

    rendered_img = load_rgb_image(rendered_path)
    ren_w, ren_h = rendered_img.size
    exact_canvas_match = (ren_w == exp_w and ren_h == exp_h)
    canvas_lock_passed = bool(exact_canvas_match)

    exp_aspect = exp_w / max(1, exp_h)
    ren_aspect = ren_w / max(1, ren_h)
    roi_aspect = roi_w / max(1, roi_h)
    aspect_drift = 0.0 if exact_canvas_match else abs(ren_aspect - exp_aspect) / exp_aspect
    roi_aspect_drift = abs(ren_aspect - roi_aspect) / roi_aspect

    if exact_canvas_match:
        eval_img = rendered_img
    else:
        eval_img = rendered_img.resize((exp_w, exp_h), Image.Resampling.LANCZOS)

    registered_roi = eval_img.crop((cx0, cy0, cx1, cy1))
    registered_roi_path = (out_dir / "registered_roi.png").resolve()
    registered_roi.save(registered_roi_path, format="PNG")

    eval_rgb = np.asarray(eval_img, dtype=np.uint8)
    roi_rgb = eval_rgb[cy0:cy1, cx0:cx1]

    roi_f = roi_rgb.astype(np.float32)
    luma = 0.299 * roi_f[:, :, 0] + 0.587 * roi_f[:, :, 1] + 0.114 * roi_f[:, :, 2]
    chroma = roi_f.max(axis=2) - roi_f.min(axis=2)
    luma_std = float(np.std(luma))
    chroma_mean = float(np.mean(chroma))
    saturated_fraction = float(np.mean(chroma > 15.0))

    is_flat_gray = luma_std < float(thr["min_luma_std"])
    is_uncolored_lineart = (
        (not is_flat_gray)
        and chroma_mean < float(thr["min_chroma_mean"])
        and saturated_fraction < float(thr["min_saturated_fraction"])
    )

    ren_edges = compute_multichannel_edges(eval_rgb, low_thr=24.0, high_thr=58.0)
    ren_edges_tol2 = dilate_disk(ren_edges, 2)
    ren_edges_tol3 = dilate_disk(ren_edges, 3)

    struct_total = int(struct_mask.sum())
    matched_tol2 = struct_mask & ren_edges_tol2
    matched_tol3 = struct_mask & ren_edges_tol3
    edge_recall_tol2 = float(matched_tol2.sum() / struct_total) if struct_total > 0 else 0.0
    edge_recall_tol3 = float(matched_tol3.sum() / struct_total) if struct_total > 0 else 0.0

    # 4x4 quadrant spatial breakdown inside content_box
    cw = max(1, cx1 - cx0)
    ch = max(1, cy1 - cy0)
    cells: list[dict[str, Any]] = []
    active_recalls_tol3: list[float] = []
    drifted_cells: list[dict[str, Any]] = []
    min_cell_struct_px = max(25, int(0.002 * struct_total))

    for r in range(4):
        y_a = cy0 + (r * ch) // 4
        y_b = cy0 + ((r + 1) * ch) // 4
        for c_idx in range(4):
            x_a = cx0 + (c_idx * cw) // 4
            x_b = cx0 + ((c_idx + 1) * cw) // 4
            cell_struct = struct_mask[y_a:y_b, x_a:x_b]
            cell_px = int(cell_struct.sum())
            if cell_px > 0:
                c_tol2 = float(matched_tol2[y_a:y_b, x_a:x_b].sum() / cell_px)
                c_tol3 = float(matched_tol3[y_a:y_b, x_a:x_b].sum() / cell_px)
            else:
                c_tol2 = None
                c_tol3 = None
            active = cell_px >= min_cell_struct_px
            if active and c_tol3 is not None:
                active_recalls_tol3.append(c_tol3)
                if c_tol3 < float(thr["min_quadrant_recall_tol3"]):
                    drifted_cells.append({"row": r, "col": c_idx, "recall_tol3": round(c_tol3, 4)})
            cells.append(
                {
                    "row": r,
                    "col": c_idx,
                    "struct_pixels": cell_px,
                    "active": active,
                    "recall_tol2": round(c_tol2, 4) if c_tol2 is not None else None,
                    "recall_tol3": round(c_tol3, 4) if c_tol3 is not None else None,
                }
            )

    min_quad_recall = min(active_recalls_tol3) if active_recalls_tol3 else edge_recall_tol3
    mean_quad_recall = (sum(active_recalls_tol3) / len(active_recalls_tol3)) if active_recalls_tol3 else edge_recall_tol3

    # Build 1:1 visual diff overlay (green = matched CAD contour within ±3px, red = missing/drifted)
    overlay = np.round(eval_rgb.astype(np.float32) * 0.72 + 255.0 * 0.10).astype(np.uint8)
    matched_vis = dilate_disk(matched_tol3, 1)
    missed_vis = dilate_disk(struct_mask & (~matched_tol3), 1)
    overlay[matched_vis] = np.array([0, 225, 70], dtype=np.uint8)
    overlay[missed_vis] = np.array([255, 35, 35], dtype=np.uint8)
    overlay_path = (out_dir / "overlay_diff.png").resolve()
    Image.fromarray(overlay, mode="RGB").save(overlay_path, format="PNG")

    failure_reasons: list[str] = []
    if thr.get("require_canvas_lock", True) and not canvas_lock_passed:
        failure_reasons.append("canvas_size_mismatch")
    if aspect_drift > float(thr["max_aspect_drift"]):
        failure_reasons.append("aspect_drift_exceeded")
    if is_flat_gray:
        failure_reasons.append("flat_gray_collapse")
    if is_uncolored_lineart:
        failure_reasons.append("uncolored_lineart_passthrough")
    if edge_recall_tol2 < float(thr["min_edge_recall_tol2"]):
        failure_reasons.append("edge_recall_tol2_below_threshold")
    if edge_recall_tol3 < float(thr["min_edge_recall_tol3"]):
        failure_reasons.append("edge_recall_tol3_below_threshold")
    if min_quad_recall < float(thr["min_quadrant_recall_tol3"]):
        failure_reasons.append("quadrant_edge_recall_below_threshold")

    report_path = (out_dir / "verify_report.json").resolve()
    report = {
        "schema_version": "floorplan_lock_verify_v1",
        "manifest_path": str(manifest_path.resolve()),
        "rendered_path": str(rendered_path.resolve()),
        "expected_canvas_size": [exp_w, exp_h],
        "rendered_size": [ren_w, ren_h],
        "exact_canvas_match": exact_canvas_match,
        "canvas_lock_passed": canvas_lock_passed,
        "aspect_drift": round(aspect_drift, 6),
        "roi_aspect_drift": round(roi_aspect_drift, 6),
        "structure_edge_pixels": struct_total,
        "rendered_edge_pixels": int(ren_edges.sum()),
        "edge_recall_tol2": round(edge_recall_tol2, 6),
        "edge_recall_tol3": round(edge_recall_tol3, 6),
        "quadrant_recalls": {
            "grid": [4, 4],
            "min_recall_tol3": round(min_quad_recall, 6),
            "mean_recall_tol3": round(mean_quad_recall, 6),
            "drifted_cells": drifted_cells,
            "cells": cells,
        },
        "colorization_luma_std": round(luma_std, 4),
        "colorization_chroma_mean": round(chroma_mean, 4),
        "colorization_saturated_fraction": round(saturated_fraction, 4),
        "is_flat_gray": bool(is_flat_gray),
        "is_uncolored_lineart": bool(is_uncolored_lineart),
        "thresholds": thr,
        "passed": len(failure_reasons) == 0,
        "failure_reasons": failure_reasons,
        "artifacts": {
            "registered_roi": str(registered_roi_path),
            "overlay_diff": str(overlay_path),
            "report": str(report_path),
        },
    }
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
    return report


def _parse_bool(value: str) -> bool:
    v = str(value).strip().lower()
    if v in ("true", "1", "yes", "on"):
        return True
    if v in ("false", "0", "no", "off"):
        return False
    raise argparse.ArgumentTypeError(f"Invalid boolean value: {value}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Floorplan Object-Lock Geometry CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    p_prep = sub.add_parser("prepare", help="Preprocess CAD floorplan to SDXL letterbox + control Canny")
    p_prep.add_argument("--input", required=True, help="Source CAD floorplan image path")
    p_prep.add_argument("--out-dir", required=True, help="Output artifact directory")
    p_prep.add_argument("--target-long-edge", type=int, default=1024, help="Target SDXL long edge (default: 1024)")
    p_prep.add_argument("--crop-mode", choices=["auto_cad_roi", "full"], default="auto_cad_roi")
    p_prep.add_argument("--suppress-text", type=_parse_bool, default=True)

    p_ver = sub.add_parser("verify", help="Verify 1:1 CAD object-lock fidelity on rendered floorplan")
    p_ver.add_argument("--manifest", required=True, help="Path to prepare manifest.json")
    p_ver.add_argument("--rendered", required=True, help="Path to rendered candidate image")
    p_ver.add_argument("--out-dir", required=True, help="Output verification artifact directory")
    p_ver.add_argument("--thresholds-json", default=None, help="JSON string or file path overriding verify thresholds")

    args = parser.parse_args(argv)
    if args.command == "prepare":
        result = prepare_floorplan(
            input_path=Path(args.input),
            out_dir=Path(args.out_dir),
            target_long_edge=args.target_long_edge,
            crop_mode=args.crop_mode,
            suppress_text=args.suppress_text,
        )
    elif args.command == "verify":
        result = verify_floorplan(
            manifest_path=Path(args.manifest),
            rendered_path=Path(args.rendered),
            out_dir=Path(args.out_dir),
            thresholds=parse_thresholds(args.thresholds_json),
        )
    else:
        parser.error(f"Unknown command: {args.command}")
        return 2

    sys.stdout.write(json.dumps(result, ensure_ascii=False) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
