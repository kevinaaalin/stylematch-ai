#!/usr/bin/env python3
"""Project ordered perspective photos into one multiband-blended 2:1 panorama."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps


WORKFLOW_VERSION = "stylematch-panorama-4dir-v1"
YAW_BY_DIRECTION = {"front": 0.0, "right": 90.0, "back": 180.0, "left": 270.0}
CORNER_PAIRS = (
    ("neg135", -135.0, "back", "left"),
    ("neg45", -45.0, "left", "front"),
    ("pos45", 45.0, "front", "right"),
    ("pos135", 135.0, "right", "back"),
)
CORNER_ALIGNMENT_MAE_THRESHOLD = 38.0
MIN_OVERLAP_COLS = 8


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
    x0 = np.floor(u).astype(np.int32)
    y0 = np.floor(v).astype(np.int32)
    x1 = np.clip(x0 + 1, 0, width - 1)
    y1 = np.clip(y0 + 1, 0, height - 1)
    x0 = np.clip(x0, 0, width - 1)
    y0 = np.clip(y0, 0, height - 1)
    wx = (u - x0)[..., None]
    wy = (v - y0)[..., None]
    top = image[y0, x0] * (1.0 - wx) + image[y0, x1] * wx
    bottom = image[y1, x0] * (1.0 - wx) + image[y1, x1] * wx
    return top * (1.0 - wy) + bottom * wy


def fill_missing_vertical(rgb: np.ndarray, valid: np.ndarray) -> np.ndarray:
    filled = rgb.copy()
    height, width = valid.shape
    for x in range(width):
        rows = np.flatnonzero(valid[:, x])
        if rows.size == 0:
            continue
        top, bottom = int(rows[0]), int(rows[-1])
        filled[:top, x] = filled[top, x]
        filled[bottom + 1 :, x] = filled[bottom, x]
    return filled


def _extend_projection_for_pyramid(rgb: np.ndarray, vis: np.ndarray) -> np.ndarray:
    """Extend a single projected view cleanly outside its footprint so pyramid blurs have no black-edge bleed."""
    out = fill_missing_vertical(rgb, vis)
    has_col = vis.any(axis=0)
    if not has_col.any():
        return out
    if has_col.all():
        return out
    w = vis.shape[1]
    valid_xs = np.flatnonzero(has_col)
    # Periodic nearest-column fill for columns outside this camera's horizontal FOV
    missing_xs = np.flatnonzero(~has_col)
    dists = np.abs(missing_xs[:, None] - valid_xs[None, :])
    dists = np.minimum(dists, w - dists)
    nearest_valid = valid_xs[np.argmin(dists, axis=1)]
    out[:, missing_xs, :] = out[:, nearest_valid, :]
    return out


def _circular_blur(arr: np.ndarray, radius: float = 1.6) -> np.ndarray:
    """Circular-x, clamped-y Gaussian blur for float32 (H,W) or (H,W,C) arrays."""
    h, w = arr.shape[:2]
    if w < 4 or h < 4:
        return arr.copy()
    pad = min(w, max(8, int(math.ceil(radius * 3.0))))
    tiled = np.concatenate([arr[:, w - pad :], arr, arr[:, :pad]], axis=1)
    if arr.ndim == 2:
        scaled = np.clip(np.rint(tiled * 255.0), 0, 255).astype(np.uint8)
        blurred = Image.fromarray(scaled, mode="L").filter(ImageFilter.GaussianBlur(radius=radius))
        out = np.asarray(blurred, dtype=np.float32) / 255.0
    else:
        scaled = np.clip(np.rint(tiled), 0, 255).astype(np.uint8)
        blurred = Image.fromarray(scaled, mode="RGB").filter(ImageFilter.GaussianBlur(radius=radius))
        out = np.asarray(blurred, dtype=np.float32)
    return out[:, pad : pad + w]


def _downsample2_circular(arr: np.ndarray) -> np.ndarray:
    blurred = _circular_blur(arr, radius=1.5)
    return blurred[::2, ::2]


def _upsample2_circular(arr: np.ndarray, target_hw: tuple[int, int]) -> np.ndarray:
    th, tw = target_hw
    h, w = arr.shape[:2]
    # Periodic bilinear resize in X, clamped in Y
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
    """Blend overlapping projected views using a circular-horizontal Laplacian pyramid."""
    if not views:
        return np.zeros((*valid.shape, 3), dtype=np.float32)
    if len(views) == 1:
        return fill_missing_vertical(views[0][0], valid)

    weight_sum = np.zeros(valid.shape, dtype=np.float32)
    for _, _, w_i in views:
        weight_sum += w_i
    safe_sum = np.maximum(weight_sum, 1e-6)

    # Extend normalized weights vertically into ~valid so top/bottom seams don't fade to black
    norm_weights = [fill_missing_vertical((w_i / safe_sum)[..., None], valid)[..., 0] for _, _, w_i in views]
    # Re-normalize after vertical fill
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


def _equalize_aligned_exposure(
    projections: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]],
    corner_stats: list[dict],
) -> dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]]:
    """Apply gentle unit-mean per-channel exposure equalization across aligned adjacent overlaps."""
    aligned_pairs = [c for c in corner_stats if c["aligned"]]
    if not aligned_pairs or len(projections) < 2:
        return projections
    dirs = list(projections.keys())
    gains = {d: np.ones(3, dtype=np.float32) for d in dirs}
    for _ in range(4):
        for c in aligned_pairs:
            da, db = c["dir_a"], c["dir_b"]
            if da not in projections or db not in projections:
                continue
            img_a, vis_a, _ = projections[da]
            img_b, vis_b, _ = projections[db]
            ov = vis_a & vis_b
            if not ov.any():
                continue
            mean_a = np.maximum(img_a[ov].mean(axis=0) * gains[da], 1.0)
            mean_b = np.maximum(img_b[ov].mean(axis=0) * gains[db], 1.0)
            mid = 0.5 * (mean_a + mean_b)
            gains[da] *= np.clip(mid / mean_a, 0.90, 1.12)
            gains[db] *= np.clip(mid / mean_b, 0.90, 1.12)
        avg_gain = np.mean([gains[d] for d in dirs], axis=0)
        for d in dirs:
            gains[d] = np.clip(gains[d] / np.maximum(avg_gain, 1e-4), 0.85, 1.18)

    return {
        d: (np.clip(img * gains[d][None, None, :], 0.0, 255.0), vis, wt)
        for d, (img, vis, wt) in projections.items()
    }


def compose(inputs: dict[str, Path], output: Path, mask_output: Path, manifest_output: Path,
            width: int, height: int, hfov: float, seam_degrees: float, allow_partial: bool = False,
            concept_only: bool = False, valid_mask_output: Path | None = None) -> dict:
    if width != height * 2:
        raise ValueError("Equirectangular output must use an exact 2:1 width-to-height ratio.")
    if concept_only and inputs:
        raise ValueError("Concept-only mode must not mislabel source photos.")
    if not concept_only and ((not allow_partial and set(inputs) != set(YAW_BY_DIRECTION)) or not inputs or not set(inputs).issubset(YAW_BY_DIRECTION)):
        raise ValueError("Four distinct directional sources are required.")
    if not 60 <= hfov < 180:
        raise ValueError("Horizontal FOV must be between 60 and 180 degrees.")
    images = {direction: load_rgb(path) for direction, path in inputs.items()}
    pixel_hashes = {hashlib.sha256(image.tobytes()).hexdigest() for image in images.values()}
    if len(pixel_hashes) != len(inputs):
        raise ValueError("Duplicate directional images are not a valid four-direction capture.")

    x = (np.arange(width, dtype=np.float32) + 0.5) / width
    y = (np.arange(height, dtype=np.float32) + 0.5) / height
    longitude, latitude = np.meshgrid((x - 0.5) * (2.0 * math.pi), (0.5 - y) * math.pi)
    cos_latitude = np.cos(latitude)
    world_x = cos_latitude * np.sin(longitude)
    world_y = np.sin(latitude)
    world_z = cos_latitude * np.cos(longitude)

    hfov_tangent = math.tan(math.radians(hfov) / 2.0)
    projections: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]] = {}
    valid = np.zeros((height, width), dtype=bool)

    for direction, yaw_degrees in YAW_BY_DIRECTION.items():
        if direction not in images:
            continue
        image = images[direction]
        source_height, source_width = image.shape[:2]
        aspect = source_width / source_height
        vfov_tangent = hfov_tangent / aspect
        yaw = math.radians(yaw_degrees)
        camera_x = world_x * math.cos(yaw) - world_z * math.sin(yaw)
        camera_y = world_y
        camera_z = world_x * math.sin(yaw) + world_z * math.cos(yaw)
        safe_z = np.maximum(camera_z, 1e-6)
        normalized_u = camera_x / (safe_z * hfov_tangent)
        normalized_v = camera_y / (safe_z * vfov_tangent)
        visible = (camera_z > 0) & (np.abs(normalized_u) <= 1.0) & (np.abs(normalized_v) <= 1.0)
        source_u = (normalized_u + 1.0) * 0.5 * (source_width - 1)
        source_v = (1.0 - normalized_v) * 0.5 * (source_height - 1)
        sampled = bilinear_sample(image, source_u, source_v)
        feather = np.cos(np.clip(normalized_u, -1, 1) * math.pi / 2.0) ** 2
        feather *= np.cos(np.clip(normalized_v, -1, 1) * math.pi / 2.0) ** 2
        weight = np.where(visible, np.maximum(feather, 1e-4), 0.0).astype(np.float32)
        projections[direction] = (sampled, visible, weight)
        valid |= visible

    corner_stats: list[dict] = []
    corner_seam_mask = np.zeros((height, width), dtype=bool)
    seam_radius = max(2, round(width * seam_degrees / 360.0 / 2.0))

    if not concept_only:
        xs_idx = np.arange(width)
        for corner_id, yaw_deg, dir_a, dir_b in CORNER_PAIRS:
            has_both = dir_a in projections and dir_b in projections
            if has_both:
                img_a, vis_a, _ = projections[dir_a]
                img_b, vis_b, _ = projections[dir_b]
                ov = vis_a & vis_b
                ov_px = int(ov.sum())
                ov_cols = int(ov.any(axis=0).sum())
                ov_mae = float(np.abs(img_a[ov] - img_b[ov]).mean()) if ov_px > 0 else None
            else:
                ov_px = 0
                ov_cols = 0
                ov_mae = None
            aligned = bool(
                has_both
                and ov_cols >= MIN_OVERLAP_COLS
                and ov_mae is not None
                and ov_mae <= CORNER_ALIGNMENT_MAE_THRESHOLD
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
        equalized = _equalize_aligned_exposure(projections, corner_stats)
        rgb = _multiband_blend_views(list(equalized.values()), valid, levels=5)
        if allow_partial:
            rgb[:, ~valid.any(axis=0)] = np.mean([image.mean(axis=(0, 1)) for image in images.values()], axis=0)

    seam_mask = (~valid) | corner_seam_mask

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

    rgba = np.dstack((np.clip(np.rint(rgb), 0, 255).astype(np.uint8), np.where(seam_mask, 0, 255).astype(np.uint8)))
    output.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgba, "RGBA").save(output)
    Image.fromarray(np.where(seam_mask, 255, 0).astype(np.uint8), "L").save(mask_output)
    if valid_mask_output is not None:
        valid_mask_output.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(np.where(valid, 255, 0).astype(np.uint8), "L").save(valid_mask_output)

    manifest = {
        "workflow_version": "stylematch-concept-room-v1" if concept_only else "stylematch-partial-room-completion-v1" if allow_partial else WORKFLOW_VERSION,
        "concept_only": concept_only,
        "projection": "equirectangular_2_1",
        "ordered_directions": list(YAW_BY_DIRECTION),
        "camera": {"shared_center_required": True, "horizontal_fov_degrees": hfov},
        "output": {"path": str(output), "width": width, "height": height},
        "mask": {"path": str(mask_output), "coverage_ratio": round(float(seam_mask.mean()), 6)},
        **({"valid_mask": {"path": str(valid_mask_output), "coverage_ratio": round(float(valid.mean()), 6)}} if valid_mask_output is not None else {}),
        "horizontal_stitch": {
            "mode": "multiband_laplacian_adaptive_v2",
            "horizontal_gap_ratio": horizontal_gap_ratio,
            "skip_stage1_recommended": bool(not concept_only and horizontal_gap_ratio == 0.0),
            "alignment_mae_threshold": CORNER_ALIGNMENT_MAE_THRESHOLD,
            "corners": corner_stats,
        },
        "inputs": [{"direction": direction, "path": str(inputs[direction]), "sha256": sha256(inputs[direction])} for direction in YAW_BY_DIRECTION if direction in inputs],
        "inferred_directions": [direction for direction in YAW_BY_DIRECTION if direction not in inputs],
        "semantic_consistency_verified": False,
        "human_review_required": True,
    }
    manifest_output.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return manifest


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build a masked 2:1 ERP draft from front/right/back/left photos.")
    for direction in YAW_BY_DIRECTION:
        parser.add_argument(f"--{direction}", type=Path)
    parser.add_argument("--allow-partial", action="store_true")
    parser.add_argument("--concept-only", action="store_true")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--mask-output", type=Path)
    parser.add_argument("--valid-mask-output", type=Path)
    parser.add_argument("--manifest-output", type=Path)
    parser.add_argument("--width", type=int, default=1536)
    parser.add_argument("--height", type=int, default=768)
    parser.add_argument("--hfov", type=float, default=100.0)
    parser.add_argument("--seam-degrees", type=float, default=14.0)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    output = args.output.resolve()
    mask_output = (args.mask_output or output.with_name(f"{output.stem}-mask.png")).resolve()
    valid_mask_output = args.valid_mask_output.resolve() if args.valid_mask_output else None
    manifest_output = (args.manifest_output or output.with_suffix(".json")).resolve()
    inputs = {direction: getattr(args, direction).resolve() for direction in YAW_BY_DIRECTION if getattr(args, direction)}
    missing = [str(path) for path in inputs.values() if not path.is_file()]
    if missing:
        raise FileNotFoundError(f"Missing input files: {', '.join(missing)}")
    manifest = compose(inputs, output, mask_output, manifest_output, args.width, args.height, args.hfov, args.seam_degrees, args.allow_partial, args.concept_only, valid_mask_output=valid_mask_output)
    print(json.dumps(manifest, ensure_ascii=False))


if __name__ == "__main__":
    main()
