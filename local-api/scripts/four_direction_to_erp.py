#!/usr/bin/env python3
"""Project 4 horizontal (and optional ceiling/floor) perspective photos into a 2:1 panorama."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from pano360_v2_helpers import (  # noqa: E402
    circular_gaussian_float32,
    compute_erp_pole_wrap_metrics,
    harmonic_inpaint_erp,
)

WORKFLOW_VERSION = "stylematch-panorama-4dir-v1"
WORKFLOW_VERSION_6DIR = "stylematch-panorama-6dir-v1"
YAW_BY_DIRECTION = {"front": 0.0, "right": 90.0, "back": 180.0, "left": 270.0}
HORIZONTAL_DIRECTIONS = ("front", "right", "back", "left")
POLAR_DIRECTIONS = ("ceiling", "floor")
ALL_DIRECTIONS = ("front", "right", "back", "left", "ceiling", "floor")
CORNER_PAIRS = (
    ("neg135", -135.0, "back", "left"),
    ("neg45", -45.0, "left", "front"),
    ("pos45", 45.0, "front", "right"),
    ("pos135", 135.0, "right", "back"),
)
CORNER_ALIGNMENT_MAE_THRESHOLD = 38.0
EXPOSURE_RAW_MAE_MAX = 42.0
EXPOSURE_NORM_MAE_MAX = 24.0
GAIN_MIN = 0.78
GAIN_MAX = 1.28
MIN_OVERLAP_COLS = 8
MIN_POLAR_OVERLAP_PX = 64


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def load_rgb(path: Path) -> np.ndarray:
    with Image.open(path) as image:
        return np.asarray(ImageOps.exif_transpose(image).convert("RGB"), dtype=np.float32)


def bilinear_sample(image: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    height, width = image.shape[:2]
    u_c = np.clip(u, 0.0, float(width - 1))
    v_c = np.clip(v, 0.0, float(height - 1))
    x0 = np.floor(u_c).astype(np.int32)
    y0 = np.floor(v_c).astype(np.int32)
    x1 = np.clip(x0 + 1, 0, width - 1)
    y1 = np.clip(y0 + 1, 0, height - 1)
    wx = (u_c - x0)[..., None]
    wy = (v_c - y0)[..., None]
    top = image[y0, x0] * (1.0 - wx) + image[y0, x1] * wx
    bottom = image[y1, x0] * (1.0 - wx) + image[y1, x1] * wx
    return top * (1.0 - wy) + bottom * wy


def fill_missing_vertical(rgb: np.ndarray, valid: np.ndarray) -> np.ndarray:
    if valid.all():
        return rgb.copy()
    filled = rgb.copy()
    height, width = valid.shape
    has_col = valid.any(axis=0)
    if not has_col.any():
        return filled
    top_rows = np.argmax(valid, axis=0)
    bot_rows = (height - 1) - np.argmax(valid[::-1], axis=0)
    ys = np.arange(height, dtype=np.int32)[:, None]
    cols = np.flatnonzero(has_col)
    top_c = top_rows[cols][None, :]
    bot_c = bot_rows[cols][None, :]
    src_y = np.clip(ys, top_c, bot_c)
    filled[:, cols] = rgb[src_y, cols[None, :]]
    return filled


def _extend_projection_for_pyramid(rgb: np.ndarray, vis: np.ndarray) -> np.ndarray:
    """Extend a single projected view cleanly outside its footprint so pyramid blurs have no black-edge bleed."""
    out = fill_missing_vertical(rgb, vis)
    has_col = vis.any(axis=0)
    if not has_col.any() or has_col.all():
        return out
    w = vis.shape[1]
    valid_xs = np.flatnonzero(has_col)
    missing_xs = np.flatnonzero(~has_col)
    dists = np.abs(missing_xs[:, None] - valid_xs[None, :])
    dists = np.minimum(dists, w - dists)
    nearest_valid = valid_xs[np.argmin(dists, axis=1)]
    out[:, missing_xs, :] = out[:, nearest_valid, :]
    return out


def _downsample2_circular(arr: np.ndarray) -> np.ndarray:
    """Burt-Adelson 5-tap separable float32 blur + 2x decimation with circular X wrap."""
    data = arr.astype(np.float32, copy=False)
    h, w = data.shape[:2]
    if w < 4 or h < 4:
        return circular_gaussian_float32(data, sigma=0.75)[::2, ::2]
    # Horizontal 5-tap [1, 4, 6, 4, 1] / 16 with circular X wrap, already decimated by 2 in X
    px = np.concatenate([data[:, -2:], data, data[:, :2]], axis=1)
    xs = np.arange(0, w, 2, dtype=np.int32) + 2
    hx = (
        0.0625 * (px[:, xs - 2] + px[:, xs + 2])
        + 0.25 * (px[:, xs - 1] + px[:, xs + 1])
        + 0.375 * px[:, xs]
    )
    # Vertical 5-tap with clamped Y, decimated by 2 in Y
    py = np.concatenate([hx[:1], hx[:1], hx, hx[-1:], hx[-1:]], axis=0)
    ys = np.arange(0, h, 2, dtype=np.int32) + 2
    return (
        0.0625 * (py[ys - 2] + py[ys + 2])
        + 0.25 * (py[ys - 1] + py[ys + 1])
        + 0.375 * py[ys]
    )


def _upsample2_circular(arr: np.ndarray, target_hw: tuple[int, int]) -> np.ndarray:
    th, tw = target_hw
    h, w = arr.shape[:2]
    xs = (np.arange(tw, dtype=np.float32) + 0.5) * (w / float(tw)) - 0.5
    ys = (np.arange(th, dtype=np.float32) + 0.5) * (h / float(th)) - 0.5
    x0 = np.floor(xs).astype(np.int32) % w
    x1 = (x0 + 1) % w
    y0 = np.clip(np.floor(ys).astype(np.int32), 0, h - 1)
    y1 = np.clip(y0 + 1, 0, h - 1)
    wx = (xs - np.floor(xs))[None, :]
    wy = (ys - np.floor(ys))[:, None]
    if arr.ndim == 3:
        wx = wx[..., None]
        wy = wy[..., None]
    top = arr[y0[:, None], x0[None, :]] * (1.0 - wx) + arr[y0[:, None], x1[None, :]] * wx
    bot = arr[y1[:, None], x0[None, :]] * (1.0 - wx) + arr[y1[:, None], x1[None, :]] * wx
    return top * (1.0 - wy) + bot * wy


def _build_laplacian_pyramid(img: np.ndarray, levels: int = 5) -> list[np.ndarray]:
    gauss = [img.astype(np.float32)]
    for _ in range(levels - 1):
        if gauss[-1].shape[0] < 16 or gauss[-1].shape[1] < 32:
            break
        gauss.append(_downsample2_circular(gauss[-1]))
    laps = []
    for idx in range(len(gauss) - 1):
        up = _upsample2_circular(gauss[idx + 1], gauss[idx].shape[:2])
        laps.append(gauss[idx] - up)
    laps.append(gauss[-1])
    return laps


def _build_gaussian_pyramid(mask: np.ndarray, depth: int) -> list[np.ndarray]:
    gauss = [mask.astype(np.float32)]
    for _ in range(depth - 1):
        gauss.append(_downsample2_circular(gauss[-1]))
    return gauss


def _multiband_blend_views(
    views: list[tuple[np.ndarray, np.ndarray, np.ndarray]],
    valid: np.ndarray,
    levels: int = 5,
) -> np.ndarray:
    """Blend overlapping projected views using a float32 circular-horizontal Laplacian pyramid."""
    if not views:
        return np.zeros((*valid.shape, 3), dtype=np.float32)
    if len(views) == 1:
        return fill_missing_vertical(views[0][0], valid)

    weight_sum = np.zeros(valid.shape, dtype=np.float32)
    for _, _, w_i in views:
        weight_sum += w_i
    safe_sum = np.maximum(weight_sum, 1e-6)

    norm_weights = [fill_missing_vertical((w_i / safe_sum)[..., None], valid)[..., 0] for _, _, w_i in views]
    nw_sum = np.maximum(sum(norm_weights), 1e-6)
    norm_weights = [nw / nw_sum for nw in norm_weights]

    extended_imgs = [_extend_projection_for_pyramid(img_i, vis_i) for img_i, vis_i, _ in views]
    img_pyramids = [_build_laplacian_pyramid(ext_i, levels=levels) for ext_i in extended_imgs]
    depth = len(img_pyramids[0])
    w_pyramids = [_build_gaussian_pyramid(nw, depth) for nw in norm_weights]

    blended_levels = []
    for lvl in range(depth):
        lvl_sum = np.zeros_like(img_pyramids[0][lvl])
        w_lvl_sum = np.zeros(img_pyramids[0][lvl].shape[:2], dtype=np.float32)
        for p_idx in range(len(views)):
            wl = w_pyramids[p_idx][lvl]
            lvl_sum += img_pyramids[p_idx][lvl] * wl[..., None]
            w_lvl_sum += wl
        lvl_sum /= np.maximum(w_lvl_sum[..., None], 1e-6)
        blended_levels.append(lvl_sum)

    acc = blended_levels[-1]
    for lvl in range(depth - 2, -1, -1):
        acc = _upsample2_circular(acc, blended_levels[lvl].shape[:2]) + blended_levels[lvl]
    return np.clip(fill_missing_vertical(acc, valid), 0.0, 255.0)


def _project_perspective_view(
    world_x: np.ndarray,
    world_y: np.ndarray,
    world_z: np.ndarray,
    image: np.ndarray,
    yaw_degrees: float,
    pitch_degrees: float,
    hfov_degrees: float,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Project one rectilinear camera view (horizontal or pitched zenith/nadir) into ERP."""
    source_height, source_width = image.shape[:2]
    hfov_tangent = math.tan(math.radians(hfov_degrees) / 2.0)
    vfov_tangent = hfov_tangent / (source_width / float(source_height))

    yaw = math.radians(yaw_degrees)
    pitch = math.radians(pitch_degrees)
    cy, sy = math.cos(yaw), math.sin(yaw)
    cp, sp = math.cos(pitch), math.sin(pitch)

    x1 = world_x * cy - world_z * sy
    y1 = world_y
    z1 = world_x * sy + world_z * cy

    camera_x = x1
    camera_y = y1 * cp - z1 * sp
    camera_z = y1 * sp + z1 * cp

    safe_z = np.maximum(camera_z, 1e-6)
    normalized_u = camera_x / (safe_z * hfov_tangent)
    normalized_v = camera_y / (safe_z * vfov_tangent)
    visible = (camera_z > 0) & (np.abs(normalized_u) <= 1.0) & (np.abs(normalized_v) <= 1.0)

    source_u = (normalized_u + 1.0) * 0.5 * source_width - 0.5
    source_v = (1.0 - normalized_v) * 0.5 * source_height - 0.5
    sampled = np.zeros((*world_x.shape, 3), dtype=np.float32)
    if visible.any():
        sampled[visible] = bilinear_sample(image, source_u[visible], source_v[visible])

    feather = np.cos(np.clip(normalized_u, -1.0, 1.0) * math.pi / 2.0) ** 2
    feather *= np.cos(np.clip(normalized_v, -1.0, 1.0) * math.pi / 2.0) ** 2
    weight = np.where(visible, np.maximum(feather, 1e-4), 0.0).astype(np.float32)
    return sampled, visible, weight


def _collect_overlap_edges(projections: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]]) -> list[tuple]:
    """Collect aligned spherical overlap pairs across horizontal neighbors and horizontal-polar seams."""
    candidate_pairs: list[tuple[str, str, int]] = []
    for _, _, da, db in CORNER_PAIRS:
        if da in projections and db in projections:
            candidate_pairs.append((da, db, MIN_OVERLAP_COLS))
    for p_dir in POLAR_DIRECTIONS:
        if p_dir not in projections:
            continue
        for h_dir in HORIZONTAL_DIRECTIONS:
            if h_dir in projections:
                candidate_pairs.append((h_dir, p_dir, 1))

    edges = []
    for da, db, min_cols in candidate_pairs:
        img_a, vis_a, _ = projections[da]
        img_b, vis_b, _ = projections[db]
        ov = vis_a & vis_b
        ov_px = int(ov.sum())
        ov_cols = int(ov.any(axis=0).sum()) if ov_px > 0 else 0
        if ov_px < MIN_POLAR_OVERLAP_PX or ov_cols < min_cols:
            continue
        mean_a = np.maximum(img_a[ov].mean(axis=0), 1.0)
        mean_b = np.maximum(img_b[ov].mean(axis=0), 1.0)
        raw_mae = float(np.abs(img_a[ov] - img_b[ov]).mean())
        if raw_mae > EXPOSURE_RAW_MAE_MAX:
            continue
        raw_ratio = mean_b / mean_a
        if np.any(raw_ratio < 0.70) or np.any(raw_ratio > 1.43):
            continue
        ratio = np.clip(raw_ratio, GAIN_MIN, GAIN_MAX)
        norm_mae_ab = float(np.abs(img_a[ov] * ratio[None, :] - img_b[ov]).mean())
        norm_mae_ba = float(np.abs(img_b[ov] / ratio[None, :] - img_a[ov]).mean())
        if max(norm_mae_ab, norm_mae_ba) > EXPOSURE_NORM_MAE_MAX:
            continue
        edges.append((da, db, mean_a, mean_b, math.sqrt(float(ov_px))))
    return edges


def _equalize_aligned_exposure(
    projections: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
) -> tuple[dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]], dict]:
    """Solve consistent unit-geometric-mean per-channel exposure gains across 4 or 6 overlapping views."""
    dirs = list(projections.keys())
    edges = _collect_overlap_edges(projections)
    if not edges or len(dirs) < 2:
        return projections, {"applied": False, "pairs_used": 0, "gains": {d: [1.0, 1.0, 1.0] for d in dirs}}

    gains = {d: np.ones(3, dtype=np.float64) for d in dirs}
    for _ in range(12):
        for d in dirs:
            num = np.zeros(3, dtype=np.float64)
            den = 0.0
            for da, db, mean_a, mean_b, w_pair in edges:
                if da == d:
                    ratio = (mean_b * gains[db]) / mean_a
                    num += w_pair * np.log(np.clip(ratio, GAIN_MIN, GAIN_MAX))
                    den += w_pair
                elif db == d:
                    ratio = (mean_a * gains[da]) / mean_b
                    num += w_pair * np.log(np.clip(ratio, GAIN_MIN, GAIN_MAX))
                    den += w_pair
            if den > 0:
                gains[d] = np.clip(np.exp(num / den), GAIN_MIN, GAIN_MAX)
        log_mean = np.mean([np.log(np.maximum(gains[d], 1e-4)) for d in dirs], axis=0)
        scale = np.exp(log_mean)
        for d in dirs:
            gains[d] = np.clip(gains[d] / scale, GAIN_MIN, GAIN_MAX)

    equalized = {
        d: (np.clip(img * gains[d].astype(np.float32)[None, None, :], 0.0, 255.0), vis, wt)
        for d, (img, vis, wt) in projections.items()
    }
    meta = {
        "applied": True,
        "pairs_used": len(edges),
        "gains": {d: [round(float(v), 4) for v in gains[d]] for d in dirs},
    }
    return equalized, meta


def _polish_polar_convergence(rgb: np.ndarray, valid: np.ndarray) -> np.ndarray:
    """Keep pole rows (y=0, y=H-1) pole-consistent without touching off-pole pixels."""
    out = rgb.copy()
    if valid[0].all():
        row0 = out[0]
        if float(row0.std(axis=0).mean()) > 1.0:
            out[0] = 0.85 * row0.mean(axis=0, keepdims=True) + 0.15 * row0
    if valid[-1].all():
        row_last = out[-1]
        if float(row_last.std(axis=0).mean()) > 1.0:
            out[-1] = 0.85 * row_last.mean(axis=0, keepdims=True) + 0.15 * row_last
    return out


def _compute_valid_pitch_bounds(valid: np.ndarray, full_sphere: bool) -> dict[str, int]:
    if full_sphere:
        return {"min_pitch_deg": -90, "max_pitch_deg": 90}
    height = valid.shape[0]
    full_rows = np.flatnonzero(valid.all(axis=1))
    if full_rows.size == 0:
        return {"min_pitch_deg": -15, "max_pitch_deg": 15}
    top_lat = (0.5 - (int(full_rows[0]) + 0.5) / height) * 180.0
    bot_lat = (0.5 - (int(full_rows[-1]) + 0.5) / height) * 180.0
    max_pitch_deg = max(5, min(85, int(math.floor(top_lat - 2.0))))
    min_pitch_deg = min(-5, max(-85, int(math.ceil(bot_lat + 2.0))))
    return {"min_pitch_deg": min_pitch_deg, "max_pitch_deg": max_pitch_deg}


def compose(
    inputs: dict[str, Path],
    output: Path,
    mask_output: Path,
    manifest_output: Path,
    width: int,
    height: int,
    hfov: float,
    seam_degrees: float,
    allow_partial: bool = False,
    concept_only: bool = False,
    valid_mask_output: Path | None = None,
    polar_hfov: float | None = None,
    ceiling_yaw: float = 0.0,
    floor_yaw: float = 0.0,
    fill_horizontal_gaps: bool = False,
    rgb_output: Path | None = None,
) -> dict:
    if width != height * 2:
        raise ValueError("Equirectangular output must use an exact 2:1 width-to-height ratio.")
    if concept_only and inputs:
        raise ValueError("Concept-only mode must not mislabel source photos.")
    if not concept_only:
        if not inputs or not set(inputs).issubset(ALL_DIRECTIONS):
            raise ValueError("Unsupported directional sources.")
        if not allow_partial and not set(HORIZONTAL_DIRECTIONS).issubset(inputs):
            raise ValueError("Four distinct horizontal directional sources are required.")
    if not 60 <= hfov < 180:
        raise ValueError("Horizontal FOV must be between 60 and 180 degrees.")
    eff_polar_hfov = hfov if polar_hfov is None else float(polar_hfov)
    if not 60 <= eff_polar_hfov < 180:
        raise ValueError("Polar FOV must be between 60 and 180 degrees.")

    images = {direction: load_rgb(path) for direction, path in inputs.items()}
    pixel_hashes = {hashlib.sha256(image.tobytes()).hexdigest() for image in images.values()}
    if len(pixel_hashes) != len(inputs):
        raise ValueError("Duplicate directional images are not a valid panorama capture.")

    has_ceiling = "ceiling" in images
    has_floor = "floor" in images

    x = (np.arange(width, dtype=np.float32) + 0.5) / width
    y = (np.arange(height, dtype=np.float32) + 0.5) / height
    longitude, latitude = np.meshgrid((x - 0.5) * (2.0 * math.pi), (0.5 - y) * math.pi)
    cos_latitude = np.cos(latitude)
    world_x = cos_latitude * np.sin(longitude)
    world_y = np.sin(latitude)
    world_z = cos_latitude * np.cos(longitude)

    projections: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]] = {}
    valid = np.zeros((height, width), dtype=bool)
    view_angles = {
        **{d: (yaw_deg, 0.0, hfov) for d, yaw_deg in YAW_BY_DIRECTION.items()},
        "ceiling": (ceiling_yaw, 90.0, eff_polar_hfov),
        "floor": (floor_yaw, -90.0, eff_polar_hfov),
    }
    for direction in ALL_DIRECTIONS:
        if direction not in images:
            continue
        yaw_deg, pitch_deg, fov_deg = view_angles[direction]
        sampled, visible, weight = _project_perspective_view(
            world_x, world_y, world_z, images[direction], yaw_deg, pitch_deg, fov_deg,
        )
        projections[direction] = (sampled, visible, weight)
        valid |= visible

    equalized = projections
    eq_meta = {"applied": False, "pairs_used": 0, "gains": {}}
    if not concept_only:
        equalized, eq_meta = _equalize_aligned_exposure(projections)

    corner_stats: list[dict] = []
    corner_seam_mask = np.zeros((height, width), dtype=bool)
    seam_radius = max(2, round(width * seam_degrees / 360.0 / 2.0))
    if not concept_only:
        xs_idx = np.arange(width)
        for corner_id, yaw_deg, dir_a, dir_b in CORNER_PAIRS:
            has_both = dir_a in equalized and dir_b in equalized
            if has_both:
                img_a, vis_a, _ = equalized[dir_a]
                img_b, vis_b, _ = equalized[dir_b]
                ov = vis_a & vis_b
                ov_px = int(ov.sum())
                ov_cols = int(ov.any(axis=0).sum())
                ov_mae = float(np.abs(img_a[ov] - img_b[ov]).mean()) if ov_px > 0 else None
            else:
                ov_px, ov_cols, ov_mae = 0, 0, None
            aligned = bool(
                has_both and ov_cols >= MIN_OVERLAP_COLS and ov_mae is not None and ov_mae <= CORNER_ALIGNMENT_MAE_THRESHOLD
            )
            need_seam_mask = not aligned
            if need_seam_mask:
                center = int(((yaw_deg + 180.0) % 360.0) / 360.0 * width)
                delta = np.minimum((xs_idx - center) % width, (center - xs_idx) % width)
                corner_seam_mask |= delta[None, :] <= seam_radius
            corner_stats.append({
                "corner_id": corner_id,
                "yaw_deg": yaw_deg,
                "dir_a": dir_a,
                "dir_b": dir_b,
                "overlap_cols": ov_cols,
                "overlap_px": ov_px,
                "overlap_mae": round(ov_mae, 3) if ov_mae is not None else None,
                "aligned": aligned,
                "masked": need_seam_mask,
            })

    if concept_only:
        rgb = np.full((height, width, 3), 127.0, dtype=np.float32)
    else:
        rgb = _multiband_blend_views(list(equalized.values()), valid, levels=5)
        if allow_partial:
            rgb[:, ~valid.any(axis=0)] = np.mean([image.mean(axis=(0, 1)) for image in images.values()], axis=0)

    coverage_ratio = round(float(valid.mean()), 6)
    missing_ratio = round(float((~valid).mean()), 6)
    valid_after_fill = valid.copy()
    sliver_filled = False

    if not concept_only and has_ceiling and has_floor and 0.0 < missing_ratio <= 0.08:
        rgb = harmonic_inpaint_erp(rgb, valid)
        valid_after_fill = np.ones((height, width), dtype=bool)
        sliver_filled = True

    if not concept_only:
        rgb = _polish_polar_convergence(rgb, valid_after_fill)

    # Compute horizontal_gap_ratio strictly inside the eye-level vertical envelope
    has_col = valid.any(axis=0)
    if concept_only or not has_col.any():
        horizontal_gap_ratio = 1.0
    else:
        valid_xs = np.flatnonzero(has_col)
        top_y = np.zeros(width, dtype=np.float32)
        bot_y = np.zeros(width, dtype=np.float32)
        for cx in valid_xs:
            rows = np.flatnonzero(valid[:, cx])
            top_y[cx] = float(rows[0])
            bot_y[cx] = float(rows[-1])
        if not has_col.all():
            xs_all = np.arange(width, dtype=np.float32)
            xp = np.concatenate([valid_xs - width, valid_xs, valid_xs + width]).astype(np.float32)
            top_y = np.interp(xs_all, xp, np.concatenate([top_y[valid_xs]] * 3)).astype(np.float32)
            bot_y = np.interp(xs_all, xp, np.concatenate([bot_y[valid_xs]] * 3)).astype(np.float32)
        ys_grid = np.arange(height, dtype=np.float32)[:, None]
        band_env = (ys_grid >= np.rint(top_y)[None, :]) & (ys_grid <= np.rint(bot_y)[None, :])
        horiz_gaps = (corner_seam_mask & valid) | ((~valid) & band_env)
        horizontal_gap_ratio = round(float(horiz_gaps.mean()), 6)

    if not concept_only and fill_horizontal_gaps and not (has_ceiling and has_floor) and (horizontal_gap_ratio > 0.0 or not valid.all()):
        rgb = harmonic_inpaint_erp(rgb, valid & (~corner_seam_mask))
        rgb = _polish_polar_convergence(rgb, np.ones((height, width), dtype=bool))

    missing_ratio_after_sliver_fill = round(float((~valid_after_fill).mean()), 6)
    full_sphere_complete = bool(not concept_only and has_ceiling and has_floor and missing_ratio_after_sliver_fill <= 0.005)
    valid_pitch_bounds = _compute_valid_pitch_bounds(valid_after_fill, full_sphere_complete)
    viewer_constraints = {
        "pitch_locked": not full_sphere_complete,
        "min_pitch_deg": valid_pitch_bounds["min_pitch_deg"],
        "max_pitch_deg": valid_pitch_bounds["max_pitch_deg"],
    }
    if full_sphere_complete:
        recommended_stitch_mode = "full_6dir_stitch"
    elif not concept_only and (horizontal_gap_ratio == 0.0 or fill_horizontal_gaps):
        recommended_stitch_mode = "pitch_locked_4dir"
    else:
        recommended_stitch_mode = "ai_polar_4dir"

    seam_mask = (~valid_after_fill) | corner_seam_mask
    rgb_u8 = np.clip(np.rint(rgb), 0, 255).astype(np.uint8)
    rgba = np.dstack((rgb_u8, np.where(seam_mask, 0, 255).astype(np.uint8)))
    output.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgba, "RGBA").save(output, compress_level=3)
    if rgb_output is not None:
        rgb_output.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(rgb_u8, "RGB").save(rgb_output, compress_level=3)
    Image.fromarray(np.where(seam_mask, 255, 0).astype(np.uint8), "L").save(mask_output, compress_level=3)
    if valid_mask_output is not None:
        valid_mask_output.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(np.where(valid_after_fill, 255, 0).astype(np.uint8), "L").save(valid_mask_output, compress_level=3)

    erp_metrics = compute_erp_pole_wrap_metrics(rgb_u8, draft_rgb=rgb_u8, strict_known=valid & (~corner_seam_mask))
    ordered_dirs = [d for d in ALL_DIRECTIONS if d in inputs] if (has_ceiling or has_floor) else list(YAW_BY_DIRECTION)
    wf_version = (
        "stylematch-concept-room-v1" if concept_only
        else "stylematch-partial-room-completion-v1" if allow_partial
        else WORKFLOW_VERSION_6DIR if (has_ceiling and has_floor)
        else WORKFLOW_VERSION
    )

    manifest = {
        "workflow_version": wf_version,
        "concept_only": concept_only,
        "projection": "equirectangular_2_1",
        "input_count": len(inputs),
        "has_ceiling": has_ceiling,
        "has_floor": has_floor,
        "coverage_ratio": coverage_ratio,
        "missing_ratio": missing_ratio,
        "missing_ratio_after_sliver_fill": missing_ratio_after_sliver_fill,
        "sliver_filled": sliver_filled,
        "horizontal_gap_ratio": horizontal_gap_ratio,
        "recommended_stitch_mode": recommended_stitch_mode,
        "valid_pitch_bounds": valid_pitch_bounds,
        "viewer_constraints": viewer_constraints,
        "exposure_equalization": eq_meta,
        "erp_metrics": erp_metrics,
        "ordered_directions": ordered_dirs,
        "camera": {
            "shared_center_required": True,
            "horizontal_fov_degrees": hfov,
            "polar_fov_degrees": eff_polar_hfov,
            "ceiling_yaw_degrees": ceiling_yaw,
            "floor_yaw_degrees": floor_yaw,
        },
        "output": {"path": str(output), "width": width, "height": height, **({"rgb_path": str(rgb_output)} if rgb_output is not None else {})},
        "mask": {"path": str(mask_output), "coverage_ratio": round(float(seam_mask.mean()), 6)},
        **({"valid_mask": {"path": str(valid_mask_output), "coverage_ratio": round(float(valid_after_fill.mean()), 6)}} if valid_mask_output is not None else {}),
        "horizontal_stitch": {
            "mode": "multiband_laplacian_adaptive_v3" if (has_ceiling or has_floor) else "multiband_laplacian_adaptive_v2",
            "horizontal_gap_ratio": horizontal_gap_ratio,
            "skip_stage1_recommended": bool(not concept_only and horizontal_gap_ratio == 0.0),
            "alignment_mae_threshold": CORNER_ALIGNMENT_MAE_THRESHOLD,
            "corners": corner_stats,
        },
        "inputs": [{"direction": d, "path": str(inputs[d]), "sha256": sha256(inputs[d])} for d in ALL_DIRECTIONS if d in inputs],
        "inferred_directions": [d for d in YAW_BY_DIRECTION if d not in inputs],
        "semantic_consistency_verified": False,
        "human_review_required": not full_sphere_complete,
    }
    manifest_output.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return manifest


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build a 2:1 ERP panorama from 4 horizontal (+ optional ceiling/floor) photos.")
    for direction in ALL_DIRECTIONS:
        parser.add_argument(f"--{direction}", type=Path)
    parser.add_argument("--allow-partial", action="store_true")
    parser.add_argument("--concept-only", action="store_true")
    parser.add_argument("--fill-gaps", action="store_true")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--rgb-output", type=Path)
    parser.add_argument("--mask-output", type=Path)
    parser.add_argument("--valid-mask-output", type=Path)
    parser.add_argument("--manifest-output", type=Path)
    parser.add_argument("--width", type=int, default=1536)
    parser.add_argument("--height", type=int, default=768)
    parser.add_argument("--hfov", type=float, default=100.0)
    parser.add_argument("--polar-hfov", type=float, default=None)
    parser.add_argument("--ceiling-yaw", type=float, default=0.0)
    parser.add_argument("--floor-yaw", type=float, default=0.0)
    parser.add_argument("--seam-degrees", type=float, default=14.0)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    output = args.output.resolve()
    rgb_output = args.rgb_output.resolve() if args.rgb_output else None
    mask_output = (args.mask_output or output.with_name(f"{output.stem}-mask.png")).resolve()
    valid_mask_output = args.valid_mask_output.resolve() if args.valid_mask_output else None
    manifest_output = (args.manifest_output or output.with_suffix(".json")).resolve()
    inputs = {d: getattr(args, d).resolve() for d in ALL_DIRECTIONS if getattr(args, d)}
    missing = [str(path) for path in inputs.values() if not path.is_file()]
    if missing:
        raise FileNotFoundError(f"Missing input files: {', '.join(missing)}")
    manifest = compose(
        inputs, output, mask_output, manifest_output,
        args.width, args.height, args.hfov, args.seam_degrees,
        args.allow_partial, args.concept_only,
        valid_mask_output=valid_mask_output,
        polar_hfov=args.polar_hfov,
        ceiling_yaw=args.ceiling_yaw,
        floor_yaw=args.floor_yaw,
        fill_horizontal_gaps=args.fill_gaps,
        rgb_output=rgb_output,
    )
    print(json.dumps(manifest, ensure_ascii=False))


if __name__ == "__main__":
    main()
