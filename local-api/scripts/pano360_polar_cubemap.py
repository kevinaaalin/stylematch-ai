#!/usr/bin/env python3
"""Spherical cubemap pole (+Y/-Y) & horizontal-roll pipeline for 2:1 equirectangular panoramas.

Compatible with Python 3.11+ / Pillow 9.4+ / NumPy 1.24+ (pure PIL + numpy).
Matches StyleMatchAI ERP spherical conventions:
  u = (x + 0.5) / W, v = (y + 0.5) / H
  lon = (u - 0.5) * 2*pi  (front=0° at x=W/2, right=+90° at 3W/4, left=-90° at W/4, back=180° at x=0|W-1)
  lat = (0.5 - v) * pi    (+90° zenith at y=0, 0° horizon at y=H/2, -90° nadir at y=H-1)
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

_RESAMPLING = getattr(Image, "Resampling", Image)
_RESAMPLE_LANCZOS = _RESAMPLING.LANCZOS
_RESAMPLE_NEAREST = _RESAMPLING.NEAREST


def _load_rgb(path: Path) -> np.ndarray:
    with Image.open(path) as img:
        return np.asarray(img.convert("RGB"), dtype=np.float32)


def _load_mask(path: Path, target_hw: tuple[int, int] | None = None) -> np.ndarray:
    with Image.open(path) as img:
        gray = img.convert("L")
        if target_hw is not None and gray.size != (target_hw[1], target_hw[0]):
            gray = gray.resize((target_hw[1], target_hw[0]), _RESAMPLE_NEAREST)
        return np.asarray(gray, dtype=np.uint8) >= 128


def _save_rgb(path: Path, arr: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(np.rint(arr), 0, 255).astype(np.uint8), mode="RGB").save(path, format="PNG")


def _save_mask(path: Path, mask: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.where(mask, 255, 0).astype(np.uint8), mode="L").save(path, format="PNG")


def _circular_gaussian_blur_2d(arr: np.ndarray, radius: float) -> np.ndarray:
    """Gaussian blur with circular horizontal boundary wrapping (pure PIL)."""
    h, w = arr.shape[:2]
    tiled = np.concatenate([arr, arr, arr], axis=1)
    if arr.ndim == 2:
        pil_img = Image.fromarray(np.clip(np.rint(tiled * 255.0), 0, 255).astype(np.uint8), mode="L")
        blurred = pil_img.filter(ImageFilter.GaussianBlur(radius=radius))
        out = np.asarray(blurred, dtype=np.float32) / 255.0
    else:
        pil_img = Image.fromarray(np.clip(np.rint(tiled), 0, 255).astype(np.uint8), mode="RGB")
        blurred = pil_img.filter(ImageFilter.GaussianBlur(radius=radius))
        out = np.asarray(blurred, dtype=np.float32)
    return out[:, w : 2 * w]


def _circular_erode_bool(mask: np.ndarray, radius_px: int) -> np.ndarray:
    """Binary erosion with circular horizontal wrap using PIL MinFilter."""
    if radius_px <= 0:
        return mask.copy()
    h, w = mask.shape
    tiled = np.concatenate([mask, mask, mask], axis=1)
    pil_img = Image.fromarray(np.where(tiled, 255, 0).astype(np.uint8), mode="L")
    eroded = pil_img.filter(ImageFilter.MinFilter(size=2 * radius_px + 1))
    return (np.asarray(eroded, dtype=np.uint8)[:, w : 2 * w] >= 128)


def _circular_dilate_bool(mask: np.ndarray, radius_px: int) -> np.ndarray:
    """Binary dilation with circular horizontal wrap using PIL MaxFilter."""
    if radius_px <= 0:
        return mask.copy()
    h, w = mask.shape
    tiled = np.concatenate([mask, mask, mask], axis=1)
    pil_img = Image.fromarray(np.where(tiled, 255, 0).astype(np.uint8), mode="L")
    dilated = pil_img.filter(ImageFilter.MaxFilter(size=2 * radius_px + 1))
    return (np.asarray(dilated, dtype=np.uint8)[:, w : 2 * w] >= 128)


def _bilinear_sample_periodic_x(image: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Bilinear sample image (H, W[, C]) with periodic x-wrap and clamped y."""
    h, w = image.shape[:2]
    u_mod = np.mod(u, float(w))
    v_clamp = np.clip(v, 0.0, float(h - 1))
    x0 = np.floor(u_mod).astype(np.int32) % w
    y0 = np.floor(v_clamp).astype(np.int32)
    x1 = (x0 + 1) % w
    y1 = np.clip(y0 + 1, 0, h - 1)
    wx = u_mod - np.floor(u_mod)
    wy = v_clamp - y0
    if image.ndim == 3:
        wx = wx[..., None]
        wy = wy[..., None]
    top = image[y0, x0] * (1.0 - wx) + image[y0, x1] * wx
    bot = image[y1, x0] * (1.0 - wx) + image[y1, x1] * wx
    return top * (1.0 - wy) + bot * wy


def _bilinear_sample_clamped(image: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Bilinear sample image (H, W[, C]) with clamped x and y."""
    h, w = image.shape[:2]
    u_c = np.clip(u, 0.0, float(w - 1))
    v_c = np.clip(v, 0.0, float(h - 1))
    x0 = np.floor(u_c).astype(np.int32)
    y0 = np.floor(v_c).astype(np.int32)
    x1 = np.clip(x0 + 1, 0, w - 1)
    y1 = np.clip(y0 + 1, 0, h - 1)
    wx = u_c - x0
    wy = v_c - y0
    if image.ndim == 3:
        wx = wx[..., None]
        wy = wy[..., None]
    top = image[y0, x0] * (1.0 - wx) + image[y0, x1] * wx
    bot = image[y1, x0] * (1.0 - wx) + image[y1, x1] * wx
    return top * (1.0 - wy) + bot * wy


def _extract_valid_bounds(valid: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Compute per-column (top_y, bot_y) of valid mask, interpolating circularly if any column is empty."""
    h, w = valid.shape
    top_y = np.zeros(w, dtype=np.float32)
    bot_y = np.zeros(w, dtype=np.float32)
    has_col = valid.any(axis=0)

    if not has_col.any():
        top_y[:] = float(h) * 0.30
        bot_y[:] = float(h) * 0.70
        return np.rint(top_y).astype(np.int32), np.rint(bot_y).astype(np.int32)

    valid_xs = np.flatnonzero(has_col)
    for x in valid_xs:
        rows = np.flatnonzero(valid[:, x])
        top_y[x] = float(rows[0])
        bot_y[x] = float(rows[-1])

    if not has_col.all():
        # Periodic linear interpolation across missing columns (partial capture mode)
        xs_all = np.arange(w, dtype=np.float32)
        xp = np.concatenate([valid_xs - w, valid_xs, valid_xs + w]).astype(np.float32)
        fp_top = np.concatenate([top_y[valid_xs], top_y[valid_xs], top_y[valid_xs]])
        fp_bot = np.concatenate([bot_y[valid_xs], bot_y[valid_xs], bot_y[valid_xs]])
        top_y = np.interp(xs_all, xp, fp_top).astype(np.float32)
        bot_y = np.interp(xs_all, xp, fp_bot).astype(np.float32)

    return np.clip(np.rint(top_y), 0, h - 1).astype(np.int32), np.clip(np.rint(bot_y), 0, h - 1).astype(np.int32)


def _smooth_polar_fill_erp(rgb: np.ndarray, valid: np.ndarray, top_y: np.ndarray, bot_y: np.ndarray) -> np.ndarray:
    """Replace barcode-streaked missing polar/gap pixels with smooth horizon/rim-matched gradients."""
    h, w = valid.shape
    out = rgb.copy()
    has_col = valid.any(axis=0)
    if not has_col.any():
        out[:] = 127.0
        return out

    # Sample thin 4px strip just inside the top and bottom valid boundary for each valid column
    top_strip = np.zeros((w, 3), dtype=np.float32)
    bot_strip = np.zeros((w, 3), dtype=np.float32)
    valid_xs = np.flatnonzero(has_col)
    for x in valid_xs:
        rows = np.flatnonzero(valid[:, x])
        t_end = min(int(rows[-1]) + 1, int(rows[0]) + 5)
        b_start = max(int(rows[0]), int(rows[-1]) - 4)
        top_strip[x] = rgb[int(rows[0]) : t_end, x].mean(axis=0)
        bot_strip[x] = rgb[b_start : int(rows[-1]) + 1, x].mean(axis=0)

    if not has_col.all():
        xs_all = np.arange(w, dtype=np.float32)
        xp = np.concatenate([valid_xs - w, valid_xs, valid_xs + w]).astype(np.float32)
        for c in range(3):
            fp_t = np.concatenate([top_strip[valid_xs, c], top_strip[valid_xs, c], top_strip[valid_xs, c]])
            fp_b = np.concatenate([bot_strip[valid_xs, c], bot_strip[valid_xs, c], bot_strip[valid_xs, c]])
            top_strip[:, c] = np.interp(xs_all, xp, fp_t)
            bot_strip[:, c] = np.interp(xs_all, xp, fp_b)

    # Smooth horizontally (circular) so Stage 1 VAE sees calm, streak-free polar context
    top_2d = np.repeat(top_strip[None, :, :], 3, axis=0)
    bot_2d = np.repeat(bot_strip[None, :, :], 3, axis=0)
    top_smooth = _circular_gaussian_blur_2d(top_2d, radius=max(8.0, w / 32.0))[1]
    bot_smooth = _circular_gaussian_blur_2d(bot_2d, radius=max(8.0, w / 32.0))[1]
    top_global = top_strip[valid_xs].mean(axis=0)
    bot_global = bot_strip[valid_xs].mean(axis=0)

    ys = np.arange(h, dtype=np.float32)[:, None]
    top_f = top_y[None, :].astype(np.float32)
    bot_f = bot_y[None, :].astype(np.float32)

    # Top polar fill: smooth transition from top_smooth[x] at top_y(x) to top_global at y=0
    t_up = np.clip((top_f - ys) / np.maximum(top_f, 1.0), 0.0, 1.0)[..., None]
    top_grad = top_smooth[None, :, :] * (1.0 - t_up) + top_global[None, None, :] * t_up

    # Bottom polar fill: smooth transition from bot_smooth[x] at bot_y(x) to bot_global at y=H-1
    t_dn = np.clip((ys - bot_f) / np.maximum((h - 1.0) - bot_f, 1.0), 0.0, 1.0)[..., None]
    bot_grad = bot_smooth[None, :, :] * (1.0 - t_dn) + bot_global[None, None, :] * t_dn

    mid_grad = 0.5 * (top_smooth[None, :, :] + bot_smooth[None, :, :])
    is_upper = ys < (0.5 * (top_f + bot_f))
    fill = np.where(is_upper[..., None], top_grad, bot_grad)
    # In partial mode, empty middle columns get mid-band blend between top_smooth and bot_smooth
    in_band_missing = (~valid) & (ys >= top_f) & (ys <= bot_f)
    if in_band_missing.any():
        v_t = np.clip((ys - top_f) / np.maximum(bot_f - top_f, 1.0), 0.0, 1.0)[..., None]
        band_grad = top_smooth[None, :, :] * (1.0 - v_t) + bot_smooth[None, :, :] * v_t
        fill = np.where(in_band_missing[..., None], band_grad, fill)
        _ = mid_grad

    out[~valid] = fill[~valid]
    return out


def prepare_horizontal_roll(
    erp_path: Path,
    seam_mask_path: Path,
    valid_mask_path: Path | None,
    output_path: Path,
    mask_output_path: Path,
    manifest_output_path: Path | None = None,
    margin_px: int | None = None,
    wrap_strip_px: int | None = None,
) -> dict:
    """Stage 1 prep: roll ERP by W//2 and build a horizontal-band-only stitch + collar seam mask."""
    with Image.open(erp_path) as img:
        rgba = np.asarray(img.convert("RGBA"), dtype=np.float32)
    h, w = rgba.shape[:2]
    rgb = rgba[:, :, :3]
    seam = _load_mask(seam_mask_path, (h, w))
    if valid_mask_path is not None and valid_mask_path.is_file():
        valid = _load_mask(valid_mask_path, (h, w))
    else:
        # Fallback if valid_mask was not written separately: use opaque alpha or ~seam
        alpha_valid = rgba[:, :, 3] >= 128
        valid = alpha_valid if alpha_valid.any() and not alpha_valid.all() else (~seam)

    top_y, bot_y = _extract_valid_bounds(valid)
    margin = max(20, round(h * 0.042)) if margin_px is None else max(4, int(margin_px))
    wrap_strip = max(4, round(w * 0.004)) if wrap_strip_px is None else max(0, int(wrap_strip_px))

    ys = np.arange(h, dtype=np.int32)[:, None]
    has_col = valid.any(axis=0)
    # Columns near the 4 interior stitch seams (or missing partial-capture columns)
    seam_in_valid = (seam & valid).any(axis=0)
    seam_prox_radius = max(6, round(w * 0.008))
    seam_prox_1d = _circular_dilate_bool(np.repeat(seam_in_valid[None, :], 3, axis=0), seam_prox_radius)[1]
    # Keep Stage 1 mask strictly clear of x=0|W-1 in rolled coords (= Front 0° center) whenever Front is valid
    edge_guard_px = max(32, w // 10)
    xs = np.arange(w, dtype=np.int32)
    dist_front_center = np.abs(xs - (w // 2))
    front_edge_safe = (dist_front_center <= edge_guard_px) & has_col

    def build_horiz_mask(m_px: int) -> tuple[np.ndarray, np.ndarray]:
        notch_margin = min(m_px, max(8, round(h * 0.015)))
        col_margin = np.where(~has_col, m_px, np.where(seam_prox_1d & (~front_edge_safe), notch_margin, 0))
        b_top = np.maximum(0, top_y - col_margin)[None, :]
        b_bot = np.minimum(h - 1, bot_y + col_margin)[None, :]
        band = (ys >= b_top) & (ys <= b_bot)
        # Mask: (1) missing columns/seam notches inside band, (2) 4 vertical stitch seams inside band,
        # (3) wrap strip around yaw=180° ONLY when Back (x=0|W-1 unrolled) has missing/invalid pixels.
        dist_180 = np.minimum(xs, w - 1 - xs)
        back_needs_wrap = (~valid[:, 0].any()) or (~valid[:, w - 1].any())
        strip_180 = (
            (dist_180[None, :] < wrap_strip) & band
            if (wrap_strip > 0 and back_needs_wrap)
            else np.zeros((h, w), dtype=bool)
        )
        h_mask = (band & (~valid)) | (band & seam) | strip_180
        return h_mask, band

    horiz_mask, band_mask = build_horiz_mask(margin)
    # Ensure Stage 1 mask meets sdxl-inpaint-colab minimum 1% coverage bound cleanly
    while float(horiz_mask.mean()) < 0.015 and margin < h // 3:
        margin += 8
        horiz_mask, band_mask = build_horiz_mask(margin)

    filled_rgb = _smooth_polar_fill_erp(rgb, valid, top_y, bot_y)
    shift = w // 2
    rolled_rgb = np.roll(filled_rgb, shift=shift, axis=1)
    rolled_mask = np.roll(horiz_mask, shift=shift, axis=1)

    _save_rgb(output_path, rolled_rgb)
    _save_mask(mask_output_path, rolled_mask)

    info = {
        "stage": "prepare_horizontal_roll",
        "width": w,
        "height": h,
        "roll_shift_px": shift,
        "margin_px": margin,
        "wrap_strip_px": wrap_strip,
        "band_coverage_ratio": round(float(band_mask.mean()), 6),
        "mask_coverage_ratio": round(float(rolled_mask.mean()), 6),
        "output_path": str(output_path),
        "mask_output_path": str(mask_output_path),
    }
    if manifest_output_path is not None:
        manifest_output_path.parent.mkdir(parents=True, exist_ok=True)
        manifest_output_path.write_text(json.dumps(info, indent=2, ensure_ascii=False), encoding="utf-8")
    return info


def project_erp_to_pole_face(
    erp_rgb: np.ndarray,
    known_mask: np.ndarray,
    pole: str,
    face_size: int = 1024,
    fov_deg: float = 124.0,
) -> tuple[np.ndarray, np.ndarray]:
    """Project ERP + known_mask onto +Y (zenith) or -Y (nadir) rectilinear pinhole face."""
    if pole not in ("zenith", "nadir"):
        raise ValueError(f"Unsupported pole: {pole}")
    h, w = erp_rgb.shape[:2]
    px = np.arange(face_size, dtype=np.float32)
    gx, gy = np.meshgrid(px, px)
    ndc_x = ((gx + 0.5) / face_size) * 2.0 - 1.0
    ndc_y = 1.0 - ((gy + 0.5) / face_size) * 2.0
    tan_half = math.tan(math.radians(fov_deg) * 0.5)

    cx = ndc_x * tan_half
    cy = ndc_y * tan_half
    cz = np.ones_like(cx)
    norm = np.sqrt(cx * cx + cy * cy + cz * cz)
    cx /= norm
    cy /= norm
    cz /= norm

    # Exact match with analyze_pano360.py project_pinhole(..., yaw=0, pitch=±90):
    # zenith (pitch=+90°): wx = cx, wy = +cz, wz = -cy
    # nadir  (pitch=-90°): wx = cx, wy = -cz, wz = +cy
    wx = cx
    if pole == "zenith":
        wy = cz
        wz = -cy
    else:
        wy = -cz
        wz = cy

    lon = np.arctan2(wx, wz)
    lat = np.arcsin(np.clip(wy, -1.0, 1.0))
    u = ((0.5 + lon / (2.0 * math.pi)) * w - 0.5) % w
    v = np.clip((0.5 - lat / math.pi) * h - 0.5, 0.0, float(h - 1))

    face_rgb = _bilinear_sample_periodic_x(erp_rgb, u, v)
    sampled_known = _bilinear_sample_periodic_x(known_mask.astype(np.float32), u, v)
    face_known = sampled_known >= 0.5
    return face_rgb, face_known


def _radial_inward_fill(face_rgb: np.ndarray, face_known: np.ndarray) -> np.ndarray:
    """Fill masked interior of a square pole face with smooth angular+radial boundary diffusion."""
    if face_known.all():
        return face_rgb.copy()
    if not face_known.any():
        out = face_rgb.copy()
        out[:] = 127.0
        return out

    size = face_rgb.shape[0]
    cx = (size - 1) * 0.5
    cy = (size - 1) * 0.5
    xs = np.arange(size, dtype=np.float32)
    gx, gy = np.meshgrid(xs, xs)
    dx = gx - cx
    dy = gy - cy
    rad = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    # Innermost known boundary ring around the masked pole region (~8px clean rim)
    pil_known = Image.fromarray(np.where(face_known, 255, 0).astype(np.uint8), mode="L")
    eroded = np.asarray(pil_known.filter(ImageFilter.MinFilter(17)), dtype=np.uint8) >= 128
    rim = face_known & (~eroded)
    if not rim.any():
        rim = face_known

    n_bins = 360
    rim_bins = np.clip(np.floor(((ang[rim] + math.pi) / (2.0 * math.pi)) * n_bins).astype(np.int32), 0, n_bins - 1)
    rim_rgb = np.zeros((n_bins, 3), dtype=np.float32)
    rim_rad = np.zeros(n_bins, dtype=np.float32)
    rim_pixels = face_rgb[rim]
    rim_r_vals = rad[rim]
    has_bin = np.zeros(n_bins, dtype=bool)
    for b in range(n_bins):
        sel = rim_bins == b
        if sel.any():
            has_bin[b] = True
            rim_rgb[b] = np.median(rim_pixels[sel], axis=0)
            rim_rad[b] = float(np.median(rim_r_vals[sel]))

    if has_bin.any():
        valid_b = np.flatnonzero(has_bin)
        if not has_bin.all():
            all_b = np.arange(n_bins, dtype=np.float32)
            xp = np.concatenate([valid_b - n_bins, valid_b, valid_b + n_bins]).astype(np.float32)
            for c in range(3):
                fp = np.concatenate([rim_rgb[valid_b, c], rim_rgb[valid_b, c], rim_rgb[valid_b, c]])
                rim_rgb[:, c] = np.interp(all_b, xp, fp)
            fp_r = np.concatenate([rim_rad[valid_b], rim_rad[valid_b], rim_rad[valid_b]])
            rim_rad = np.interp(all_b, xp, fp_r)

    # Circularly smooth the 360-bin ring colors & radii (box kernel width ~31 deg)
    k_half = 15
    smoothed_rgb = np.zeros_like(rim_rgb)
    smoothed_rad = np.zeros_like(rim_rad)
    for shift in range(-k_half, k_half + 1):
        smoothed_rgb += np.roll(rim_rgb, shift, axis=0)
        smoothed_rad += np.roll(rim_rad, shift, axis=0)
    smoothed_rgb /= float(2 * k_half + 1)
    smoothed_rad /= float(2 * k_half + 1)

    mean_rim_rgb = np.median(rim_pixels, axis=0)
    px_bins = np.clip(np.floor(((ang + math.pi) / (2.0 * math.pi)) * n_bins).astype(np.int32), 0, n_bins - 1)
    target_rim_rgb = smoothed_rgb[px_bins]
    target_rim_rad = np.maximum(smoothed_rad[px_bins], 1.0)
    t_lin = np.clip(rad / target_rim_rad, 0.0, 1.0)
    t_rad = t_lin * t_lin * (3.0 - 2.0 * t_lin)
    radial_fill = mean_rim_rgb[None, None, :] * (1.0 - t_rad[..., None]) + target_rim_rgb * t_rad[..., None]

    out = face_rgb.copy()
    masked = ~face_known
    out[masked] = radial_fill[masked]

    # Multi-scale harmonic diffusion on a 1/4-scale proxy (equivalent to radii 48, 24, 12, 6)
    # with known perimeter pinned at each scale, then one fine radius=3 pass at full resolution.
    small_sz = max(64, size // 4)
    if small_sz < size:
        scale = small_sz / float(size)
        cur_small = np.asarray(
            Image.fromarray(np.clip(np.rint(out), 0, 255).astype(np.uint8), mode="RGB").resize((small_sz, small_sz), Image.BILINEAR),
            dtype=np.float32,
        )
        known_small = np.asarray(
            Image.fromarray(np.where(face_known, 255, 0).astype(np.uint8), mode="L").resize((small_sz, small_sz), _RESAMPLE_NEAREST),
            dtype=np.uint8,
        ) >= 128
        ref_small = cur_small.copy()
        masked_small = ~known_small
        for blur_r in (48.0 * scale, 24.0 * scale, 12.0 * scale, 6.0 * scale):
            pil_s = Image.fromarray(np.clip(np.rint(cur_small), 0, 255).astype(np.uint8), mode="RGB")
            blurred_s = np.asarray(pil_s.filter(ImageFilter.GaussianBlur(radius=max(1.0, blur_r))), dtype=np.float32)
            cur_small[masked_small] = blurred_s[masked_small]
            cur_small[known_small] = ref_small[known_small]
        upsampled = np.asarray(
            Image.fromarray(np.clip(np.rint(cur_small), 0, 255).astype(np.uint8), mode="RGB").resize((size, size), Image.BILINEAR),
            dtype=np.float32,
        )
        out[masked] = upsampled[masked]
        out[face_known] = face_rgb[face_known]

    pil_cur = Image.fromarray(np.clip(np.rint(out), 0, 255).astype(np.uint8), mode="RGB")
    blurred = np.asarray(pil_cur.filter(ImageFilter.GaussianBlur(radius=3.0)), dtype=np.float32)
    out[masked] = blurred[masked]
    out[face_known] = face_rgb[face_known]

    return out


def unroll_and_extract_poles(
    inpainted_erp_path: Path,
    draft_erp_path: Path,
    seam_mask_path: Path,
    valid_mask_path: Path | None,
    rolled_mask_path: Path,
    unrolled_output_path: Path,
    known_mask_output_path: Path,
    zenith_face_path: Path,
    zenith_mask_path: Path,
    nadir_face_path: Path,
    nadir_mask_path: Path,
    manifest_output_path: Path | None = None,
    face_size: int = 1024,
    face_fov: float = 124.0,
) -> dict:
    """Unroll Stage 1 output, composite feathered known room pixels, and project +/-Y pole faces."""
    with Image.open(draft_erp_path) as img:
        draft_rgba = np.asarray(img.convert("RGBA"), dtype=np.float32)
    h, w = draft_rgba.shape[:2]
    draft_rgb = draft_rgba[:, :, :3]

    with Image.open(inpainted_erp_path) as img:
        if img.size != (w, h):
            img = img.resize((w, h), _RESAMPLE_LANCZOS)
        inpainted_rgb = np.asarray(img.convert("RGB"), dtype=np.float32)

    seam = _load_mask(seam_mask_path, (h, w))
    if valid_mask_path is not None and valid_mask_path.is_file():
        valid = _load_mask(valid_mask_path, (h, w))
    else:
        alpha_valid = draft_rgba[:, :, 3] >= 128
        valid = alpha_valid if alpha_valid.any() and not alpha_valid.all() else (~seam)

    rolled_mask = _load_mask(rolled_mask_path, (h, w))

    shift = w // 2
    stage1_unrolled = np.roll(inpainted_rgb, shift=-shift, axis=1)
    stage1_mask_unrolled = np.roll(rolled_mask, shift=-shift, axis=1)

    # Composite known room pixels (valid & ~seam) with wide smooth circular feathering across Stage 1 seam halos
    hard_keep = valid & (~seam)
    eroded_keep = _circular_erode_bool(hard_keep, radius_px=max(8, round(w * 0.006)))
    keep_weight = _circular_gaussian_blur_2d(eroded_keep.astype(np.float32), radius=max(8.0, w * 0.006))
    keep_weight = np.where(hard_keep, np.clip(keep_weight, 0.0, 1.0), 0.0)

    unrolled_rgb = stage1_unrolled * (1.0 - keep_weight[..., None]) + draft_rgb * keep_weight[..., None]

    # Polish across x=W//2 (Stage 1 rolled seam) ONLY in ~valid pixels (e.g. partial capture)
    polish_half = min(6, w // 16)
    if polish_half > 0:
        cx_l = shift - polish_half
        cx_r = shift + polish_half
        left_band = unrolled_rgb[:, cx_l:shift, :].copy()
        right_band = unrolled_rgb[:, shift:cx_r, :].copy()
        for k in range(polish_half):
            t_p = (k + 0.5) / float(polish_half)
            alpha = 0.5 + 0.5 * math.sin((t_p - 0.5) * math.pi)
            l_col = cx_l + k
            r_col = cx_r - 1 - k
            can_p = (~valid[:, l_col]) & (~valid[:, r_col])
            if can_p.any():
                avg = 0.5 * (left_band[:, k, :] + right_band[:, polish_half - 1 - k, :])
                unrolled_rgb[can_p, l_col, :] = avg[can_p] * (1.0 - alpha) + left_band[can_p, k, :] * alpha
                unrolled_rgb[can_p, r_col, :] = avg[can_p] * (1.0 - alpha) + right_band[can_p, polish_half - 1 - k, :] * alpha

    # Anchor horizontal_known strictly inside the true photo band envelope [top_v, bot_v]
    # so Stage 1 polar margins never leak into zenith/nadir masks or lock out pole feathering.
    top_v, bot_v = _extract_valid_bounds(valid)
    ys_env = np.arange(h, dtype=np.int32)[:, None]
    band_env = (ys_env >= top_v[None, :]) & (ys_env <= bot_v[None, :])
    horizontal_known = valid | (stage1_mask_unrolled & band_env)

    # Slightly erode known mask by 3px for pole extraction so pole inpaint overlaps known collar cleanly
    pole_known_src = _circular_erode_bool(horizontal_known, radius_px=3)

    zenith_rgb, zenith_known = project_erp_to_pole_face(unrolled_rgb, pole_known_src, "zenith", face_size=face_size, fov_deg=face_fov)
    nadir_rgb, nadir_known = project_erp_to_pole_face(unrolled_rgb, pole_known_src, "nadir", face_size=face_size, fov_deg=face_fov)

    zenith_filled = _radial_inward_fill(zenith_rgb, zenith_known)
    nadir_filled = _radial_inward_fill(nadir_rgb, nadir_known)
    zenith_mask = ~zenith_known
    nadir_mask = ~nadir_known

    _save_rgb(unrolled_output_path, unrolled_rgb)
    _save_mask(known_mask_output_path, horizontal_known)
    _save_rgb(zenith_face_path, zenith_filled)
    _save_mask(zenith_mask_path, zenith_mask)
    _save_rgb(nadir_face_path, nadir_filled)
    _save_mask(nadir_mask_path, nadir_mask)

    manifest = {
        "stage": "unroll_and_extract_poles",
        "width": w,
        "height": h,
        "face_size": face_size,
        "face_fov_degrees": face_fov,
        "horizontal_known_ratio": round(float(horizontal_known.mean()), 6),
        "zenith_mask_coverage_ratio": round(float(zenith_mask.mean()), 6),
        "nadir_mask_coverage_ratio": round(float(nadir_mask.mean()), 6),
        "unrolled_erp_path": str(unrolled_output_path),
        "known_mask_path": str(known_mask_output_path),
        "zenith_face_path": str(zenith_face_path),
        "zenith_mask_path": str(zenith_mask_path),
        "nadir_face_path": str(nadir_face_path),
        "nadir_mask_path": str(nadir_mask_path),
    }
    if manifest_output_path is not None:
        manifest_output_path.parent.mkdir(parents=True, exist_ok=True)
        manifest_output_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    return manifest


def compute_erp_metrics(arr_rgb: np.ndarray, draft_rgb: np.ndarray | None = None, strict_known: np.ndarray | None = None) -> dict:
    """Compute spherical pole divergence and wrap-seam continuity metrics matching analyze_pano360.py."""
    arr = arr_rgb.astype(np.float32)
    h, w = arr.shape[:2]
    row0 = arr[0]
    row_last = arr[-1]
    y0_std = float(row0.std(axis=0).mean())
    y0_span = float((row0.max(axis=0) - row0.min(axis=0)).max())
    y_last_std = float(row_last.std(axis=0).mean())
    y_last_span = float((row_last.max(axis=0) - row_last.min(axis=0)).max())

    col_diffs = np.abs(arr[:, 1:, :] - arr[:, :-1, :]).mean(axis=(0, 2))
    interior_col_median_mae = float(np.median(col_diffs))
    wrap_seam_mae = float(np.abs(arr[:, 0, :] - arr[:, -1, :]).mean())
    wrap_ratio = wrap_seam_mae / max(interior_col_median_mae, 1e-6)

    out = {
        "width": w,
        "height": h,
        "y0_std": round(y0_std, 4),
        "y0_span": round(y0_span, 2),
        "y_last_std": round(y_last_std, 4),
        "y_last_span": round(y_last_span, 2),
        "interior_col_median_mae": round(interior_col_median_mae, 4),
        "wrap_seam_mae": round(wrap_seam_mae, 4),
        "wrap_ratio": round(wrap_ratio, 4),
    }
    if draft_rgb is not None and strict_known is not None and strict_known.any():
        known_mae = float(np.abs(arr[strict_known] - draft_rgb.astype(np.float32)[strict_known]).mean())
        out["known_preserved_mae"] = round(known_mae, 4)
    return out


def compose_poles(
    unrolled_erp_path: Path,
    zenith_after_path: Path,
    nadir_after_path: Path,
    known_mask_path: Path,
    output_path: Path,
    metrics_output_path: Path | None = None,
    valid_mask_path: Path | None = None,
    seam_mask_path: Path | None = None,
    draft_erp_path: Path | None = None,
    face_fov: float = 124.0,
) -> dict:
    """Inverse-project +Y/-Y pole faces back to 2:1 ERP with raised-cosine feather and wrap polish."""
    unrolled_rgb = _load_rgb(unrolled_erp_path)
    h, w = unrolled_rgb.shape[:2]
    known_mask = _load_mask(known_mask_path, (h, w))

    zenith_rgb = _load_rgb(zenith_after_path)
    nadir_rgb = _load_rgb(nadir_after_path)
    if zenith_rgb.shape[0] != zenith_rgb.shape[1]:
        s_z = min(zenith_rgb.shape[0], zenith_rgb.shape[1])
        zenith_rgb = np.asarray(Image.fromarray(zenith_rgb.astype(np.uint8)).resize((s_z, s_z), _RESAMPLE_LANCZOS), dtype=np.float32)
    if nadir_rgb.shape[0] != nadir_rgb.shape[1]:
        s_n = min(nadir_rgb.shape[0], nadir_rgb.shape[1])
        nadir_rgb = np.asarray(Image.fromarray(nadir_rgb.astype(np.uint8)).resize((s_n, s_n), _RESAMPLE_LANCZOS), dtype=np.float32)

    s_z = zenith_rgb.shape[0]
    s_n = nadir_rgb.shape[0]

    # ERP pixel centers -> world unit vector (wx, wy, wz)
    xs = (np.arange(w, dtype=np.float32) + 0.5) / w
    ys = (np.arange(h, dtype=np.float32) + 0.5) / h
    lon, lat = np.meshgrid((xs - 0.5) * (2.0 * math.pi), (0.5 - ys) * math.pi)
    cos_lat = np.cos(lat)
    wx = cos_lat * np.sin(lon)
    wy = np.sin(lat)
    wz = cos_lat * np.cos(lon)

    tan_half = math.tan(math.radians(face_fov) * 0.5)

    # +Y Zenith inverse gnomonic projection (pitch=+90°, yaw=0°):
    # tan_x = wx / wy, tan_y = -wz / wy
    wy_pos = np.maximum(wy, 1e-6)
    z_ndc_x = (wx / wy_pos) / tan_half
    z_ndc_y = (-wz / wy_pos) / tan_half
    inside_zenith = (wy > 0.0) & (np.abs(z_ndc_x) <= 1.0) & (np.abs(z_ndc_y) <= 1.0)
    z_fx = (z_ndc_x + 1.0) * 0.5 * s_z - 0.5
    z_fy = (1.0 - z_ndc_y) * 0.5 * s_z - 0.5
    zenith_proj = _bilinear_sample_clamped(zenith_rgb, z_fx, z_fy)

    # -Y Nadir inverse gnomonic projection (pitch=-90°, yaw=0°):
    # tan_x = wx / (-wy), tan_y = wz / (-wy)
    wy_neg = np.maximum(-wy, 1e-6)
    n_ndc_x = (wx / wy_neg) / tan_half
    n_ndc_y = (wz / wy_neg) / tan_half
    inside_nadir = (wy < 0.0) & (np.abs(n_ndc_x) <= 1.0) & (np.abs(n_ndc_y) <= 1.0)
    n_fx = (n_ndc_x + 1.0) * 0.5 * s_n - 0.5
    n_fy = (1.0 - n_ndc_y) * 0.5 * s_n - 0.5
    nadir_proj = _bilinear_sample_clamped(nadir_rgb, n_fx, n_fy)

    # Raised-cosine feather blend over the known overlap band
    top_known, bot_known = _extract_valid_bounds(known_mask)
    y_idx = np.arange(h, dtype=np.float32)[:, None]

    # Azimuthal perimeter color/luminance bias matching over overlap collar
    def _apply_perimeter_color_match(pole_proj: np.ndarray, inside_mask: np.ndarray, is_zenith: bool) -> np.ndarray:
        overlap = inside_mask & known_mask
        has_x = overlap.any(axis=0)
        if not has_x.any():
            return pole_proj
        col_bias = np.zeros((w, 3), dtype=np.float32)
        valid_xs = np.flatnonzero(has_x)
        for x in valid_xs:
            sel = overlap[:, x]
            col_bias[x] = unrolled_rgb[sel, x].mean(axis=0) - pole_proj[sel, x].mean(axis=0)
        if not has_x.all():
            xs_all = np.arange(w, dtype=np.float32)
            xp = np.concatenate([valid_xs - w, valid_xs, valid_xs + w]).astype(np.float32)
            for c in range(3):
                fp = np.concatenate([col_bias[valid_xs, c], col_bias[valid_xs, c], col_bias[valid_xs, c]])
                col_bias[:, c] = np.interp(xs_all, xp, fp)
        bias_2d = np.repeat(col_bias[None, :, :], 3, axis=0)
        # Shift by +128 before uint8 Gaussian blur, then subtract 128
        bias_shifted = np.clip(bias_2d + 128.0, 0.0, 255.0)
        bias_smooth = _circular_gaussian_blur_2d(bias_shifted, radius=max(16.0, w / 24.0))[1] - 128.0
        bias_smooth = np.clip(bias_smooth, -32.0, 32.0)
        if is_zenith:
            decay = np.clip(y_idx / np.maximum(top_known[None, :].astype(np.float32), 1.0), 0.0, 1.0)
        else:
            bot_f = bot_known[None, :].astype(np.float32)
            decay = np.clip(((h - 1.0) - y_idx) / np.maximum((h - 1.0) - bot_f, 1.0), 0.0, 1.0)
        strength = (0.35 + 0.65 * decay)[..., None]
        return np.clip(pole_proj + bias_smooth[None, :, :] * strength, 0.0, 255.0)

    zenith_proj = _apply_perimeter_color_match(zenith_proj, inside_zenith, True)
    nadir_proj = _apply_perimeter_color_match(nadir_proj, inside_nadir, False)

    # Maximum row per column where inside_zenith / minimum row where inside_nadir
    default_feather = float(max(24, round(h * 0.06)))
    max_z_row = np.zeros(w, dtype=np.float32)
    min_n_row = np.full(w, float(h - 1), dtype=np.float32)
    for x in range(w):
        zr = np.flatnonzero(inside_zenith[:, x])
        max_z_row[x] = float(zr[-1]) if zr.size else float(top_known[x])
        nr = np.flatnonzero(inside_nadir[:, x])
        min_n_row[x] = float(nr[0]) if nr.size else float(bot_known[x])

    # Clamp feather width per column so weight smoothly reaches 0 before leaving cube face FOV
    avail_z = np.maximum(0.0, max_z_row - top_known.astype(np.float32))
    fz = np.minimum(default_feather, np.maximum(2.0, avail_z - 2.0))[None, :]
    t_z = np.clip((y_idx - top_known[None, :].astype(np.float32)) / np.maximum(fz, 1.0), 0.0, 1.0)
    w_zenith = np.where(inside_zenith, 0.5 * (1.0 + np.cos(math.pi * t_z)), 0.0)
    w_zenith = np.where((y_idx < top_known[None, :].astype(np.float32)) & inside_zenith, 1.0, w_zenith)
    # Softly taper near the cube face edge only inside known_mask
    z_edge_margin = 1.0 - np.maximum(np.abs(z_ndc_x), np.abs(z_ndc_y))
    z_edge_taper = np.clip(z_edge_margin / 0.08, 0.0, 1.0)
    w_zenith = np.where(known_mask, w_zenith * z_edge_taper, w_zenith)

    avail_n = np.maximum(0.0, bot_known.astype(np.float32) - min_n_row)
    fn = np.minimum(default_feather, np.maximum(2.0, avail_n - 2.0))[None, :]
    t_n = np.clip((bot_known[None, :].astype(np.float32) - y_idx) / np.maximum(fn, 1.0), 0.0, 1.0)
    w_nadir = np.where(inside_nadir, 0.5 * (1.0 + np.cos(math.pi * t_n)), 0.0)
    w_nadir = np.where((y_idx > bot_known[None, :].astype(np.float32)) & inside_nadir, 1.0, w_nadir)
    n_edge_margin = 1.0 - np.maximum(np.abs(n_ndc_x), np.abs(n_ndc_y))
    n_edge_taper = np.clip(n_edge_margin / 0.08, 0.0, 1.0)
    w_nadir = np.where(known_mask, w_nadir * n_edge_taper, w_nadir)

    w_pole = np.where(wy >= 0.0, w_zenith, w_nadir)[..., None]
    pole_rgb = np.where(wy[..., None] >= 0.0, zenith_proj, nadir_proj)
    final_rgb = unrolled_rgb * (1.0 - w_pole) + pole_rgb * w_pole

    # Strictly determine pixels that came from original camera photos (never polish over original photo pixels)
    strict_known = None
    if valid_mask_path is not None and valid_mask_path.is_file():
        valid = _load_mask(valid_mask_path, (h, w))
        if seam_mask_path is not None and seam_mask_path.is_file():
            seam = _load_mask(seam_mask_path, (h, w))
            strict_known = valid & (~seam)
        else:
            strict_known = valid
    else:
        strict_known = known_mask & (w_pole[..., 0] < 0.05)

    # Tiny circular horizontal wrap-seam polish (+/-4px across x=0 | x=W-1) strictly in non-known pixels
    polish_half = min(4, w // 8)
    if polish_half > 0:
        left_orig = final_rgb[:, :polish_half, :].copy()
        right_orig = final_rgb[:, w - polish_half :, :].copy()
        for k in range(polish_half):
            alpha = 0.5 + 0.5 * math.sin((k / float(polish_half)) * (math.pi * 0.5))
            rk = polish_half - 1 - k
            r_col = w - 1 - k
            can_polish = (~strict_known[:, k]) & (~strict_known[:, r_col])
            if can_polish.any():
                l_blended = left_orig[:, k, :] * alpha + right_orig[:, rk, :] * (1.0 - alpha)
                r_blended = right_orig[:, rk, :] * alpha + left_orig[:, k, :] * (1.0 - alpha)
                final_rgb[can_polish, k, :] = l_blended[can_polish]
                final_rgb[can_polish, r_col, :] = r_blended[can_polish]

    final_u8 = np.clip(np.rint(final_rgb), 0, 255).astype(np.uint8)
    _save_rgb(output_path, final_u8)

    draft_rgb = _load_rgb(draft_erp_path) if (draft_erp_path is not None and draft_erp_path.is_file()) else None
    metrics = compute_erp_metrics(final_u8, draft_rgb=draft_rgb, strict_known=strict_known)
    metrics["stage"] = "compose_poles"
    metrics["face_fov_degrees"] = face_fov
    metrics["output_path"] = str(output_path)

    if metrics_output_path is not None:
        metrics_output_path.parent.mkdir(parents=True, exist_ok=True)
        metrics_output_path.write_text(json.dumps(metrics, indent=2, ensure_ascii=False), encoding="utf-8")
    return metrics


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Option A 360° ERP horizontal-roll + cubemap pole pipeline.")
    sub = parser.add_subparsers(dest="command", required=True)

    p1 = sub.add_parser("prepare-horizontal-roll")
    p1.add_argument("--erp", type=Path, required=True)
    p1.add_argument("--seam-mask", type=Path, required=True)
    p1.add_argument("--valid-mask", type=Path)
    p1.add_argument("--output", type=Path, required=True)
    p1.add_argument("--mask-output", type=Path, required=True)
    p1.add_argument("--manifest-output", type=Path)
    p1.add_argument("--margin-px", type=int)
    p1.add_argument("--wrap-strip-px", type=int)

    p2 = sub.add_parser("unroll-and-extract-poles")
    p2.add_argument("--inpainted-erp", type=Path, required=True)
    p2.add_argument("--draft-erp", type=Path, required=True)
    p2.add_argument("--seam-mask", type=Path, required=True)
    p2.add_argument("--valid-mask", type=Path)
    p2.add_argument("--rolled-mask", type=Path, required=True)
    p2.add_argument("--unrolled-output", type=Path, required=True)
    p2.add_argument("--known-mask-output", type=Path, required=True)
    p2.add_argument("--zenith-face", type=Path, required=True)
    p2.add_argument("--zenith-mask", type=Path, required=True)
    p2.add_argument("--nadir-face", type=Path, required=True)
    p2.add_argument("--nadir-mask", type=Path, required=True)
    p2.add_argument("--manifest-output", type=Path)
    p2.add_argument("--face-size", type=int, default=1024)
    p2.add_argument("--face-fov", type=float, default=124.0)

    p3 = sub.add_parser("compose-poles")
    p3.add_argument("--unrolled-erp", type=Path, required=True)
    p3.add_argument("--zenith-after", type=Path, required=True)
    p3.add_argument("--nadir-after", type=Path, required=True)
    p3.add_argument("--known-mask", type=Path, required=True)
    p3.add_argument("--valid-mask", type=Path)
    p3.add_argument("--seam-mask", type=Path)
    p3.add_argument("--draft-erp", type=Path)
    p3.add_argument("--output", type=Path, required=True)
    p3.add_argument("--metrics-output", type=Path)
    p3.add_argument("--face-fov", type=float, default=124.0)

    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if args.command == "prepare-horizontal-roll":
        res = prepare_horizontal_roll(
            erp_path=args.erp.resolve(),
            seam_mask_path=args.seam_mask.resolve(),
            valid_mask_path=args.valid_mask.resolve() if args.valid_mask else None,
            output_path=args.output.resolve(),
            mask_output_path=args.mask_output.resolve(),
            manifest_output_path=args.manifest_output.resolve() if args.manifest_output else None,
            margin_px=args.margin_px,
            wrap_strip_px=args.wrap_strip_px,
        )
    elif args.command == "unroll-and-extract-poles":
        res = unroll_and_extract_poles(
            inpainted_erp_path=args.inpainted_erp.resolve(),
            draft_erp_path=args.draft_erp.resolve(),
            seam_mask_path=args.seam_mask.resolve(),
            valid_mask_path=args.valid_mask.resolve() if args.valid_mask else None,
            rolled_mask_path=args.rolled_mask.resolve(),
            unrolled_output_path=args.unrolled_output.resolve(),
            known_mask_output_path=args.known_mask_output.resolve(),
            zenith_face_path=args.zenith_face.resolve(),
            zenith_mask_path=args.zenith_mask.resolve(),
            nadir_face_path=args.nadir_face.resolve(),
            nadir_mask_path=args.nadir_mask.resolve(),
            manifest_output_path=args.manifest_output.resolve() if args.manifest_output else None,
            face_size=args.face_size,
            face_fov=args.face_fov,
        )
    elif args.command == "compose-poles":
        res = compose_poles(
            unrolled_erp_path=args.unrolled_erp.resolve(),
            zenith_after_path=args.zenith_after.resolve(),
            nadir_after_path=args.nadir_after.resolve(),
            known_mask_path=args.known_mask.resolve(),
            output_path=args.output.resolve(),
            metrics_output_path=args.metrics_output.resolve() if args.metrics_output else None,
            valid_mask_path=args.valid_mask.resolve() if args.valid_mask else None,
            seam_mask_path=args.seam_mask.resolve() if args.seam_mask else None,
            draft_erp_path=args.draft_erp.resolve() if args.draft_erp else None,
            face_fov=args.face_fov,
        )
    else:
        raise ValueError(f"Unknown command: {args.command}")
    print(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    main()
