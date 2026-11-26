#!/usr/bin/env python3
"""Pure float32 Laplacian pyramid, harmonic init, and unclamped color-alignment helpers for PANO360 V2."""

from __future__ import annotations

import math
import numpy as np
from PIL import Image, ImageFilter


def circular_gaussian_float32(arr: np.ndarray, sigma: float) -> np.ndarray:
    """Separable float32 Gaussian blur with circular X wrap and edge-clamped Y (no uint8 quantization)."""
    if sigma <= 0.15:
        return arr.astype(np.float32, copy=True)
    h, w = arr.shape[:2]
    data = arr.astype(np.float32, copy=False)
    radius = max(1, int(math.ceil(sigma * 3.0)))
    k_x = np.arange(-radius, radius + 1, dtype=np.float32)
    kernel = np.exp(-0.5 * (k_x / sigma) ** 2)
    kernel /= kernel.sum()

    # Horizontal pass (periodic wrap)
    pad_x = min(radius, w)
    if radius > w:
        reps = (radius // w) + 2
        tiled_x = np.tile(data, (1, reps) if data.ndim == 2 else (1, reps, 1))
        padded_x = np.concatenate([tiled_x[:, -radius:], data, tiled_x[:, :radius]], axis=1)
    else:
        padded_x = np.concatenate([data[:, w - pad_x :], data, data[:, :pad_x]], axis=1)

    horiz = np.zeros_like(data, dtype=np.float32)
    for idx, wt in enumerate(kernel):
        horiz += wt * padded_x[:, idx : idx + w]

    # Vertical pass (edge-clamped)
    pad_top = np.repeat(horiz[:1], radius, axis=0)
    pad_bot = np.repeat(horiz[-1:], radius, axis=0)
    padded_y = np.concatenate([pad_top, horiz, pad_bot], axis=0)

    out = np.zeros_like(data, dtype=np.float32)
    for idx, wt in enumerate(kernel):
        out += wt * padded_y[idx : idx + h]
    return out


def _downsample2_float32(arr: np.ndarray) -> np.ndarray:
    return circular_gaussian_float32(arr, sigma=1.15)[::2, ::2]


def _upsample2_float32(arr: np.ndarray, target_hw: tuple[int, int]) -> np.ndarray:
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


def laplacian_multiband_blend(
    base_rgb: np.ndarray,
    overlay_rgb: np.ndarray,
    alpha: np.ndarray,
    levels: int = 5,
) -> np.ndarray:
    """Blend overlay_rgb onto base_rgb using a float32 circular-horizontal Laplacian pyramid."""
    base_f = base_rgb.astype(np.float32)
    over_f = overlay_rgb.astype(np.float32)
    alpha_f = np.clip(alpha.astype(np.float32), 0.0, 1.0)

    g_base = [base_f]
    g_over = [over_f]
    g_alpha = [alpha_f]
    for _ in range(levels - 1):
        if g_base[-1].shape[0] < 16 or g_base[-1].shape[1] < 32:
            break
        g_base.append(_downsample2_float32(g_base[-1]))
        g_over.append(_downsample2_float32(g_over[-1]))
        g_alpha.append(_downsample2_float32(g_alpha[-1]))

    depth = len(g_base)
    blended_pyr = []
    for lvl in range(depth - 1):
        lap_base = g_base[lvl] - _upsample2_float32(g_base[lvl + 1], g_base[lvl].shape[:2])
        lap_over = g_over[lvl] - _upsample2_float32(g_over[lvl + 1], g_over[lvl].shape[:2])
        a_lvl = g_alpha[lvl][..., None]
        blended_pyr.append(lap_base * (1.0 - a_lvl) + lap_over * a_lvl)

    a_top = g_alpha[-1][..., None]
    acc = g_base[-1] * (1.0 - a_top) + g_over[-1] * a_top
    for lvl in range(depth - 2, -1, -1):
        acc = _upsample2_float32(acc, blended_pyr[lvl].shape[:2]) + blended_pyr[lvl]
    return np.clip(acc, 0.0, 255.0)


def _clamped_gaussian_float32(arr: np.ndarray, sigma: float) -> np.ndarray:
    """Clamped-edge 2D Gaussian blur for square rectilinear images (pure NumPy float32)."""
    if sigma <= 0.15:
        return arr.astype(np.float32, copy=True)
    h, w = arr.shape[:2]
    data = arr.astype(np.float32, copy=False)
    radius = max(1, int(math.ceil(sigma * 3.0)))
    k_x = np.arange(-radius, radius + 1, dtype=np.float32)
    kernel = np.exp(-0.5 * (k_x / sigma) ** 2)
    kernel /= kernel.sum()

    pad_l = np.repeat(data[:, :1], radius, axis=1)
    pad_r = np.repeat(data[:, -1:], radius, axis=1)
    padded_x = np.concatenate([pad_l, data, pad_r], axis=1)
    horiz = np.zeros_like(data, dtype=np.float32)
    for idx, wt in enumerate(kernel):
        horiz += wt * padded_x[:, idx : idx + w]

    pad_t = np.repeat(horiz[:1], radius, axis=0)
    pad_b = np.repeat(horiz[-1:], radius, axis=0)
    padded_y = np.concatenate([pad_t, horiz, pad_b], axis=0)
    out = np.zeros_like(data, dtype=np.float32)
    for idx, wt in enumerate(kernel):
        out += wt * padded_y[idx : idx + h]
    return out


def harmonic_inpaint_init(face_rgb: np.ndarray, face_known: np.ndarray) -> np.ndarray:
    """Smooth multi-scale pull-push + harmonic inward diffusion for arbitrary mask shapes."""
    if face_known.all():
        return face_rgb.astype(np.float32, copy=True)
    if not face_known.any():
        return np.full_like(face_rgb, 127.0, dtype=np.float32)

    img = face_rgb.astype(np.float32)
    mask = face_known.astype(np.float32)
    global_mean = img[face_known].mean(axis=0)

    # Pull phase: build normalized blurred pyramid down to coarse scale
    pyr_img = [img * mask[..., None]]
    pyr_mask = [mask]
    for _ in range(6):
        cur_i, cur_m = pyr_img[-1], pyr_mask[-1]
        if cur_i.shape[0] <= 16:
            break
        bi = _clamped_gaussian_float32(cur_i, 1.4)[::2, ::2]
        bm = _clamped_gaussian_float32(cur_m, 1.4)[::2, ::2]
        pyr_img.append(bi)
        pyr_mask.append(bm)

    # Initialize coarsest level cleanly
    top_m = pyr_mask[-1]
    cur = np.where(
        top_m[..., None] > 1e-4,
        pyr_img[-1] / np.maximum(top_m[..., None], 1e-4),
        global_mean[None, None, :],
    )

    # Push phase: upsample coarse-to-fine while pinning known pixels and relaxing masked interior
    for lvl in range(len(pyr_img) - 2, -1, -1):
        th, tw = pyr_img[lvl].shape[:2]
        up = np.asarray(
            Image.fromarray(np.clip(np.rint(cur), 0, 255).astype(np.uint8), mode="RGB").resize((tw, th), Image.BILINEAR),
            dtype=np.float32,
        )
        m_lvl = pyr_mask[lvl]
        known_lvl = m_lvl > 0.5
        raw_lvl = np.where(
            m_lvl[..., None] > 1e-4,
            pyr_img[lvl] / np.maximum(m_lvl[..., None], 1e-4),
            up,
        )
        cur = np.where(known_lvl[..., None], raw_lvl, up)
        # Smooth relaxation at this scale with known pixels pinned
        sigma = 2.0 if lvl > 0 else 2.5
        for _ in range(2):
            blurred = _clamped_gaussian_float32(cur, sigma)
            cur = np.where(known_lvl[..., None], raw_lvl, blurred)

    # Pin exact input known pixels at full resolution
    cur[face_known] = img[face_known]
    return np.clip(cur, 0.0, 255.0)


def extend_projection_outside_mask(proj_rgb: np.ndarray, inside: np.ndarray) -> np.ndarray:
    """Fill ~inside with smooth harmonic extension of proj_rgb so pyramid blurs have no black border."""
    if inside.all() or not inside.any():
        return proj_rgb.astype(np.float32, copy=True)
    # Work at 1/4 resolution for speed, then blend smoothly outside inside
    h, w = inside.shape
    sh, sw = max(32, h // 4), max(64, w // 4)
    p_small = np.asarray(
        Image.fromarray(np.clip(np.rint(proj_rgb), 0, 255).astype(np.uint8), mode="RGB").resize((sw, sh), Image.BILINEAR),
        dtype=np.float32,
    )
    m_small = np.asarray(
        Image.fromarray(np.where(inside, 255, 0).astype(np.uint8), mode="L").resize((sw, sh), Image.NEAREST),
        dtype=np.uint8,
    ) >= 128
    ext_small = harmonic_inpaint_init(p_small, m_small)
    ext_full = np.asarray(
        Image.fromarray(np.clip(np.rint(ext_small), 0, 255).astype(np.uint8), mode="RGB").resize((w, h), Image.BILINEAR),
        dtype=np.float32,
    )
    out = ext_full.copy()
    out[inside] = proj_rgb[inside]
    return out


def fast_circular_dilate_bool(mask: np.ndarray, radius_px: int) -> np.ndarray:
    """Fast separable 1D circular-x / clamped-y boolean dilation (~150x faster than PIL MaxFilter)."""
    if radius_px <= 0:
        return mask.copy()
    h, w = mask.shape
    pad_x = min(w, radius_px)
    if radius_px > w:
        reps = (radius_px // w) + 2
        tiled_x = np.concatenate([np.tile(mask, (1, reps))[:, -radius_px:], mask, np.tile(mask, (1, reps))[:, :radius_px]], axis=1)
        pad_x = radius_px
    else:
        tiled_x = np.concatenate([mask[:, w - pad_x :], mask, mask[:, :pad_x]], axis=1)
    horiz = mask.copy()
    for dx in range(-radius_px, radius_px + 1):
        if dx != 0:
            horiz |= tiled_x[:, pad_x + dx : pad_x + dx + w]
    padded_y = np.pad(horiz, ((radius_px, radius_px), (0, 0)), mode="edge")
    out = horiz.copy()
    for dy in range(-radius_px, radius_px + 1):
        if dy != 0:
            out |= padded_y[radius_px + dy : radius_px + dy + h, :]
    return out


def unclamped_color_match_erp(
    erp_rgb: np.ndarray,
    proj_rgb: np.ndarray,
    inside: np.ndarray,
    known_mask: np.ndarray,
    inpaint_mask_erp: np.ndarray | None = None,
) -> np.ndarray:
    """Unclamped smooth 2D boundary-rim color/luminance alignment applied ONLY to inpainted pixels."""
    unknown = inside & (~known_mask)
    known_in = inside & known_mask
    if not known_in.any() or not unknown.any():
        return proj_rgb.astype(np.float32, copy=True)

    h, w = erp_rgb.shape[:2]

    inpainted_zone = (inside & inpaint_mask_erp) if inpaint_mask_erp is not None else (inside & fast_circular_dilate_bool(unknown, 4))
    unmasked_zone = inside & (~inpainted_zone) & known_mask

    dil_inp_16 = fast_circular_dilate_bool(inpainted_zone, 14)
    dil_inp_2 = fast_circular_dilate_bool(inpainted_zone, 2)
    dil_unm_16 = fast_circular_dilate_bool(unmasked_zone, 14)
    dil_unm_2 = fast_circular_dilate_bool(unmasked_zone, 2)

    known_rim = unmasked_zone & dil_inp_16 & (~dil_inp_2)
    inpaint_rim = inpainted_zone & dil_unm_16 & (~dil_unm_2)
    if not known_rim.any():
        known_rim = unmasked_zone & dil_inp_16
    if not inpaint_rim.any():
        inpaint_rim = inpainted_zone & dil_unm_16
    if not known_rim.any() or not inpaint_rim.any():
        return proj_rgb.astype(np.float32, copy=True)

    global_bias = erp_rgb[known_rim].mean(axis=0) - proj_rgb[inpaint_rim].mean(axis=0)

    sh, sw = max(48, h // 4), max(96, w // 4)
    kr_f = known_rim.astype(np.float32)
    ir_f = inpaint_rim.astype(np.float32)
    erp_k = np.where(known_rim[..., None], erp_rgb, 0.0)
    proj_i = np.where(inpaint_rim[..., None], proj_rgb, 0.0)

    def _down4(a: np.ndarray) -> np.ndarray:
        if h % sh == 0 and w % sw == 0:
            fh, fw = h // sh, w // sw
            return a.reshape(sh, fh, sw, fw, *a.shape[2:]).mean(axis=(1, 3))
        return _downsample2_float32(_downsample2_float32(a))

    kr_s = _down4(kr_f)
    ir_s = _down4(ir_f)
    ek_s = _down4(erp_k)
    pi_s = _down4(proj_i)

    sigma_loc = max(6.0, sw / 32.0)
    ek_loc = circular_gaussian_float32(ek_s, sigma=sigma_loc)
    kr_loc = circular_gaussian_float32(kr_s, sigma=sigma_loc)
    pi_loc = circular_gaussian_float32(pi_s, sigma=sigma_loc)
    ir_loc = circular_gaussian_float32(ir_s, sigma=sigma_loc)

    sigma_wide = max(18.0, sw / 10.0)
    ek_wide = circular_gaussian_float32(ek_s, sigma=sigma_wide)
    kr_wide = circular_gaussian_float32(kr_s, sigma=sigma_wide)
    pi_wide = circular_gaussian_float32(pi_s, sigma=sigma_wide)
    ir_wide = circular_gaussian_float32(ir_s, sigma=sigma_wide)

    has_wide = (kr_wide > 1e-4) & (ir_wide > 1e-4)
    bias_wide = np.where(
        has_wide[..., None],
        (ek_wide / np.maximum(kr_wide[..., None], 1e-4)) - (pi_wide / np.maximum(ir_wide[..., None], 1e-4)),
        global_bias[None, None, :],
    )

    has_loc = (kr_loc > 1e-3) & (ir_loc > 1e-3)
    w_loc = np.clip(np.minimum(kr_loc, ir_loc) / 0.02, 0.0, 1.0)[..., None]
    bias_loc = np.where(
        has_loc[..., None],
        (ek_loc / np.maximum(kr_loc[..., None], 1e-4)) - (pi_loc / np.maximum(ir_loc[..., None], 1e-4)),
        bias_wide,
    )
    bias_s = bias_wide * (1.0 - w_loc) + bias_loc * w_loc
    bias_full = _upsample2_float32(bias_s, (h, w))
    # Apply bias ONLY to inpainted pixels so untouched known pixels in the view are never shifted!
    return np.clip(proj_rgb + np.where(inpainted_zone[..., None], bias_full, 0.0), 0.0, 255.0)


def harmonic_inpaint_erp(erp_rgb: np.ndarray, valid_mask: np.ndarray, pad_x: int = 64) -> np.ndarray:
    """Wrap-aware multi-scale harmonic fill for small missing ERP slivers; pins all valid pixels."""
    if valid_mask.all():
        return erp_rgb.astype(np.float32, copy=True)
    if not valid_mask.any():
        return np.full_like(erp_rgb, 127.0, dtype=np.float32)
    h, w = valid_mask.shape
    px = min(max(8, int(pad_x)), w)
    padded_rgb = np.concatenate([erp_rgb[:, w - px :], erp_rgb, erp_rgb[:, :px]], axis=1)
    padded_mask = np.concatenate([valid_mask[:, w - px :], valid_mask, valid_mask[:, :px]], axis=1)
    filled_padded = harmonic_inpaint_init(padded_rgb, padded_mask)
    filled = filled_padded[:, px : px + w, :].astype(np.float32)
    filled[valid_mask] = erp_rgb.astype(np.float32)[valid_mask]
    return np.clip(filled, 0.0, 255.0)


def compute_erp_pole_wrap_metrics(
    arr_rgb: np.ndarray,
    draft_rgb: np.ndarray | None = None,
    strict_known: np.ndarray | None = None,
) -> dict:
    """Compute pole divergence, wrap-seam continuity, and known-pixel preservation metrics."""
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
