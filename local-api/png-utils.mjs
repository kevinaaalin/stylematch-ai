import { deflateSync, inflateSync } from "node:zlib";
import { spawnSync } from "node:child_process";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decode an 8-bit non-interlaced PNG buffer into RGBA pixels.
 * Supports grayscale (0), RGB (2), palette (3), gray+alpha (4), and RGBA (6).
 */
export function decodePng(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error("Invalid PNG signature.");
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette = null;
  let trns = null;
  const idatChunks = [];

  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buffer.length) break;
    const data = buffer.subarray(dataStart, dataEnd);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "PLTE") {
      palette = data;
    } else if (type === "tRNS") {
      trns = data;
    } else if (type === "IDAT") {
      idatChunks.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }

  if (!width || !height || bitDepth !== 8 || interlace !== 0) {
    throw new Error(`Unsupported PNG format (width=${width}, height=${height}, bitDepth=${bitDepth}, interlace=${interlace}).`);
  }

  const channelsMap = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bpp = channelsMap[colorType];
  if (!bpp) throw new Error(`Unsupported PNG colorType=${colorType}.`);

  const raw = inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const reconstructed = new Uint8Array(width * height * bpp);

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    const outRow = y * stride;
    const prevRow = (y - 1) * stride;
    for (let i = 0; i < stride; i += 1) {
      const x = raw[rowStart + 1 + i];
      const a = i >= bpp ? reconstructed[outRow + i - bpp] : 0;
      const b = y > 0 ? reconstructed[prevRow + i] : 0;
      const c = y > 0 && i >= bpp ? reconstructed[prevRow + i - bpp] : 0;
      let val = x;
      if (filter === 1) val = (x + a) & 0xff;
      else if (filter === 2) val = (x + b) & 0xff;
      else if (filter === 3) val = (x + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (x + paethPredictor(a, b, c)) & 0xff;
      reconstructed[outRow + i] = val;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  if (colorType === 6) {
    rgba.set(reconstructed);
  } else if (colorType === 2) {
    for (let i = 0, p = 0; i < width * height; i += 1, p += 3) {
      const o = i * 4;
      rgba[o] = reconstructed[p];
      rgba[o + 1] = reconstructed[p + 1];
      rgba[o + 2] = reconstructed[p + 2];
      rgba[o + 3] = 255;
    }
  } else if (colorType === 0) {
    for (let i = 0; i < width * height; i += 1) {
      const g = reconstructed[i];
      const o = i * 4;
      rgba[o] = g;
      rgba[o + 1] = g;
      rgba[o + 2] = g;
      rgba[o + 3] = 255;
    }
  } else if (colorType === 4) {
    for (let i = 0, p = 0; i < width * height; i += 1, p += 2) {
      const g = reconstructed[p];
      const o = i * 4;
      rgba[o] = g;
      rgba[o + 1] = g;
      rgba[o + 2] = g;
      rgba[o + 3] = reconstructed[p + 1];
    }
  } else if (colorType === 3) {
    if (!palette) throw new Error("Indexed PNG missing PLTE chunk.");
    for (let i = 0; i < width * height; i += 1) {
      const idx = reconstructed[i];
      const o = i * 4;
      const po = idx * 3;
      rgba[o] = palette[po] ?? 0;
      rgba[o + 1] = palette[po + 1] ?? 0;
      rgba[o + 2] = palette[po + 2] ?? 0;
      rgba[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
    }
  }

  return { width, height, rgba };
}

/**
 * Encode RGBA or RGB pixel buffer as a valid 8-bit RGB PNG.
 */
export function encodePngRgb(width, height, pixels, channels = 4) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 3;
  const scanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const lineOffset = y * (stride + 1);
    scanlines[lineOffset] = 1; // Sub filter for compact compression
    for (let x = 0; x < width; x += 1) {
      const srcIdx = (y * width + x) * channels;
      const dstIdx = lineOffset + 1 + x * 3;
      if (x === 0) {
        scanlines[dstIdx] = pixels[srcIdx];
        scanlines[dstIdx + 1] = pixels[srcIdx + 1];
        scanlines[dstIdx + 2] = pixels[srcIdx + 2];
      } else {
        const prevSrc = (y * width + x - 1) * channels;
        scanlines[dstIdx] = (pixels[srcIdx] - pixels[prevSrc]) & 0xff;
        scanlines[dstIdx + 1] = (pixels[srcIdx + 1] - pixels[prevSrc + 1]) & 0xff;
        scanlines[dstIdx + 2] = (pixels[srcIdx + 2] - pixels[prevSrc + 2]) & 0xff;
      }
    }
  }

  const compressed = deflateSync(scanlines, { level: 6 });
  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", compressed),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

function pythonRasterToPng(imageBuffer, pythonBin = "python3") {
  const script = [
    "import sys, io",
    "from PIL import Image, ImageOps",
    "raw = sys.stdin.buffer.read()",
    "im = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert('RGBA')",
    "out = io.BytesIO()",
    "im.save(out, format='PNG')",
    "sys.stdout.buffer.write(out.getvalue())",
  ].join("\n");
  const res = spawnSync(pythonBin, ["-c", script], { input: imageBuffer, timeout: 30000 });
  if (res.error || res.status !== 0 || !res.stdout?.length) {
    throw new Error(`Could not decode raster image (${res.stderr?.toString("utf8") || res.error?.message || "unknown"}).`);
  }
  return res.stdout;
}

/**
 * Decode any PNG/JPEG/WebP buffer to { width, height, rgba }, using pure-Node for PNG
 * and falling back to Python Pillow for JPEG/WebP or interlaced/16-bit PNG.
 */
export function decodeImageToRgba(imageBuffer, { pythonBin = "python3" } = {}) {
  if (Buffer.isBuffer(imageBuffer) && imageBuffer.length >= 33 && imageBuffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    try {
      return decodePng(imageBuffer);
    } catch {
      // Fallback to Python Pillow for interlaced / 16-bit PNGs
    }
  }
  const pngBytes = pythonRasterToPng(imageBuffer, pythonBin);
  return decodePng(pngBytes);
}

/**
 * Convert an arbitrary interior image (such as a 1024x1024 SDXL generation) into a valid
 * 2:1 equirectangular PNG (default 2048x1024) with seamless horizontal wrap blending across
 * the left/right edges so Pannellum 360 renders without a vertical seam.
 */
export function ensurePanorama2to1Png(imageBuffer, { targetWidth = 2048, targetHeight = 1024, pythonBin = "python3" } = {}) {
  const expectedHeight = Math.round(targetWidth / 2);
  const finalWidth = targetHeight * 2 === targetWidth ? targetWidth : expectedHeight * 2;
  const finalHeight = targetHeight * 2 === targetWidth ? targetHeight : expectedHeight;

  const { width: srcW, height: srcH, rgba: src } = decodeImageToRgba(imageBuffer, { pythonBin });
  const dst = new Uint8Array(finalWidth * finalHeight * 4);

  // Bilinear horizontal-periodic resample onto targetWidth x targetHeight.
  // Vertical range preserves full 0..srcH-1; horizontal wraps smoothly.
  for (let y = 0; y < finalHeight; y += 1) {
    const sy = ((y + 0.5) / finalHeight) * srcH - 0.5;
    const y0 = Math.max(0, Math.min(srcH - 1, Math.floor(sy)));
    const y1 = Math.max(0, Math.min(srcH - 1, y0 + 1));
    const wy = sy - Math.floor(sy);
    const wyClamped = y0 === y1 ? 0 : Math.max(0, Math.min(1, wy));

    for (let x = 0; x < finalWidth; x += 1) {
      const sx = ((x + 0.5) / finalWidth) * srcW - 0.5;
      const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(srcW - 1, x0 + 1));
      const wx = x0 === x1 ? 0 : Math.max(0, Math.min(1, sx - Math.floor(sx)));

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const di = (y * finalWidth + x) * 4;

      for (let c = 0; c < 3; c += 1) {
        const top = src[i00 + c] * (1 - wx) + src[i10 + c] * wx;
        const bot = src[i01 + c] * (1 - wx) + src[i11 + c] * wx;
        dst[di + c] = Math.round(top * (1 - wyClamped) + bot * wyClamped);
      }
      dst[di + 3] = 255;
    }
  }

  // Seamless periodic cross-fade across the x=0 / x=finalWidth-1 wrap seam (32px feather band)
  const featherWidth = Math.min(48, Math.max(16, Math.round(finalWidth * 0.025)));
  const origLeft = new Uint8Array(finalHeight * featherWidth * 3);
  const origRight = new Uint8Array(finalHeight * featherWidth * 3);
  for (let y = 0; y < finalHeight; y += 1) {
    for (let k = 0; k < featherWidth; k += 1) {
      const li = (y * finalWidth + k) * 4;
      const ri = (y * finalWidth + (finalWidth - featherWidth + k)) * 4;
      const oi = (y * featherWidth + k) * 3;
      origLeft[oi] = dst[li];
      origLeft[oi + 1] = dst[li + 1];
      origLeft[oi + 2] = dst[li + 2];
      origRight[oi] = dst[ri];
      origRight[oi + 1] = dst[ri + 1];
      origRight[oi + 2] = dst[ri + 2];
    }
  }
  for (let y = 0; y < finalHeight; y += 1) {
    for (let k = 0; k < featherWidth; k += 1) {
      // At k=0 (leftmost edge), weight matches mirrored right edge at 0.5 and smoothly tapers to 1.0 at k=featherWidth-1
      const alpha = 0.5 + 0.5 * Math.sin(((k / featherWidth) * Math.PI) / 2);
      const li = (y * finalWidth + k) * 4;
      const ri = (y * finalWidth + (finalWidth - 1 - k)) * 4;
      const oL = (y * featherWidth + k) * 3;
      const oR = (y * featherWidth + (featherWidth - 1 - k)) * 3;
      for (let c = 0; c < 3; c += 1) {
        dst[li + c] = Math.round(origLeft[oL + c] * alpha + origRight[oR + c] * (1 - alpha));
        dst[ri + c] = Math.round(origRight[oR + c] * alpha + origLeft[oL + c] * (1 - alpha));
      }
    }
  }

  return encodePngRgb(finalWidth, finalHeight, dst, 4);
}

/**
 * Preserve known directional pixels (alpha === 255 in erpDraftRgbaBuffer) onto generated2to1Buffer.
 */
export function compositeKnownPixelsOnEquirectangular(erpDraftPngBuffer, generated2to1Buffer, { pythonBin = "python3" } = {}) {
  const draft = decodeImageToRgba(erpDraftPngBuffer, { pythonBin });
  const generated = decodeImageToRgba(generated2to1Buffer, { pythonBin });
  if (draft.width !== generated.width || draft.height !== generated.height) {
    return generated2to1Buffer;
  }
  const out = new Uint8Array(generated.rgba);
  for (let i = 0; i < out.length; i += 4) {
    if (draft.rgba[i + 3] === 255) {
      out[i] = draft.rgba[i];
      out[i + 1] = draft.rgba[i + 1];
      out[i + 2] = draft.rgba[i + 2];
      out[i + 3] = 255;
    }
  }
  return encodePngRgb(generated.width, generated.height, out, 4);
}

/**
 * Pure-Node deterministic interior visual trait extraction (fallback when Python/CLIP unavailable).
 */
export function extractNodeImageTraits(imageBuffer, { pythonBin = "python3" } = {}) {
  const { width, height, rgba } = decodeImageToRgba(imageBuffer, { pythonBin });
  const stepX = Math.max(1, Math.floor(width / 96));
  const stepY = Math.max(1, Math.floor(height / 96));
  let sumLum = 0;
  let sumSat = 0;
  let sumWarmth = 0;
  let edges = 0;
  let horizEdges = 0;
  let vertEdges = 0;
  let symDiff = 0;
  let symCount = 0;
  let count = 0;

  for (let y = 0; y < height; y += stepY) {
    let prevLum = null;
    for (let x = 0; x < width; x += stepX) {
      const i = (y * width + x) * 4;
      const r = rgba[i] / 255;
      const g = rgba[i + 1] / 255;
      const b = rgba[i + 2] / 255;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
      sumLum += lum;
      sumSat += sat;
      sumWarmth += (r - b);
      if (prevLum !== null && Math.abs(lum - prevLum) > 0.14) {
        edges += 1;
        vertEdges += 1;
      }
      if (y >= stepY) {
        const upI = ((y - stepY) * width + x) * 4;
        const upLum = 0.2126 * (rgba[upI] / 255) + 0.7152 * (rgba[upI + 1] / 255) + 0.0722 * (rgba[upI + 2] / 255);
        if (Math.abs(lum - upLum) > 0.14) horizEdges += 1;
      }
      if (x < width / 2) {
        const mirrorX = width - 1 - x;
        const mi = (y * width + mirrorX) * 4;
        const mLum = 0.2126 * (rgba[mi] / 255) + 0.7152 * (rgba[mi + 1] / 255) + 0.0722 * (rgba[mi + 2] / 255);
        symDiff += Math.abs(lum - mLum);
        symCount += 1;
      }
      prevLum = lum;
      count += 1;
    }
  }

  const brightness = sumLum / Math.max(1, count);
  const saturation = sumSat / Math.max(1, count);
  const warmth = (sumWarmth / Math.max(1, count) + 1) / 2;
  const edgeDensity = edges / Math.max(1, count);
  const symmetry = 1 - Math.min(1, (symDiff / Math.max(1, symCount)) * 3);

  const pick = (key, options, weights) => {
    const total = weights.reduce((s, w) => s + Math.max(0.01, w), 0);
    const alternatives = options.map((value, idx) => ({
      value,
      score: Number((Math.max(0.01, weights[idx]) / total).toFixed(4)),
    }));
    alternatives.sort((a, b) => b.score - a.score);
    return {
      value: alternatives[0].value,
      confidence: Math.min(0.59, Number(alternatives[0].score.toFixed(4))),
      uncalibrated: true,
      alternatives,
    };
  };

  return {
    width,
    height,
    dimensions: {
      color: pick("color", ["warm neutral colors", "cool muted colors", "vivid contrasting colors", "monochrome colors"], [
        warmth * (1 - saturation * 0.4) + 0.2,
        (1 - warmth) * (1 - saturation * 0.3) + 0.2,
        saturation * 0.9 + edgeDensity,
        (1 - saturation) * 1.1,
      ]),
      texture: pick("texture", ["smooth texture", "rough natural texture", "soft woven texture", "layered mixed texture"], [
        Math.max(0.1, 1 - edgeDensity * 2),
        edgeDensity * 1.5 + warmth * 0.3,
        brightness * 0.6 + (1 - edgeDensity) * 0.5,
        edgeDensity + saturation * 0.5,
      ]),
      material: pick("material", ["wood and natural fibers", "stone and ceramic", "glass and metal", "fabric and leather"], [
        warmth * 1.1 + 0.2,
        (1 - warmth) * 0.8 + (1 - saturation) * 0.5,
        edgeDensity * 1.1 + (1 - warmth) * 0.6,
        warmth * 0.6 + (1 - edgeDensity) * 0.7,
      ]),
      shape: pick("shape", ["rounded organic shapes", "rectangular shapes", "angular faceted shapes", "irregular sculptural shapes"], [
        1 - edgeDensity + warmth * 0.3,
        (horizEdges + vertEdges) / Math.max(1, count) * 1.2 + symmetry * 0.4,
        edgeDensity * 1.1,
        edgeDensity * 0.6 + saturation * 0.4,
      ]),
      geometry: pick("geometry", ["simple geometric forms", "complex geometric forms", "organic flowing forms", "repeated modular forms"], [
        (1 - edgeDensity) * 0.8 + symmetry * 0.5,
        edgeDensity * 1.3,
        warmth * 0.5 + (1 - symmetry) * 0.5,
        symmetry * 0.8 + 0.25,
      ]),
      line: pick("line", ["straight clean lines", "curved flowing lines", "diagonal dynamic lines", "ornate detailed lines"], [
        symmetry * 0.6 + (1 - saturation * 0.4) + 0.2,
        (1 - edgeDensity) * 0.7 + warmth * 0.3,
        edgeDensity * 0.9,
        edgeDensity * 0.8 + saturation * 0.4,
      ]),
      pattern: pick("pattern", ["plain surfaces without patterns", "geometric patterns", "natural grain patterns", "floral decorative patterns"], [
        (1 - edgeDensity * 2) + 0.3,
        edgeDensity * 0.9 + symmetry * 0.4,
        warmth * 0.8 + edgeDensity * 0.4,
        saturation * 0.8 + edgeDensity * 0.5,
      ]),
      proportion: pick("proportion", ["slender lightweight proportions", "balanced conventional proportions", "thick massive proportions", "elongated exaggerated proportions"], [
        brightness * 0.7 + (1 - edgeDensity) * 0.3,
        symmetry * 0.8 + 0.3,
        (1 - brightness) * 0.8 + 0.2,
        width / Math.max(1, height) > 1.5 ? 0.9 : 0.25,
      ]),
      composition: pick("composition", ["symmetrical composition", "asymmetrical balanced composition", "dense layered composition", "minimal open composition"], [
        symmetry * 1.2,
        (1 - symmetry) * 0.8 + 0.3,
        edgeDensity * 1.1,
        (1 - edgeDensity) * 0.9 + brightness * 0.3,
      ]),
      lighting: pick("lighting", ["bright diffuse daylight", "warm ambient lighting", "dramatic directional lighting", "cool artificial lighting"], [
        brightness * 1.2,
        warmth * 0.9 + brightness * 0.4,
        (1 - brightness) * 0.7 + edgeDensity * 0.7,
        (1 - warmth) * 1.1,
      ]),
      surface: pick("surface", ["matte surfaces", "polished glossy surfaces", "brushed metallic surfaces", "transparent translucent surfaces"], [
        (1 - saturation) * 0.8 + 0.3,
        edgeDensity * 0.7 + brightness * 0.4,
        (1 - warmth) * 0.8 + edgeDensity * 0.4,
        brightness * 0.8 + (1 - saturation) * 0.3,
      ]),
      detail: pick("detail", ["minimal functional details", "handcrafted decorative details", "precise technical details", "rich ornamental details"], [
        (1 - edgeDensity) * 1.1 + 0.2,
        warmth * 0.7 + edgeDensity * 0.4,
        symmetry * 0.6 + edgeDensity * 0.6,
        saturation * 0.7 + edgeDensity * 0.6,
      ]),
      mood: pick("mood", ["calm relaxed mood", "luxurious formal mood", "playful energetic mood", "raw industrial mood"], [
        brightness * 0.6 + (1 - saturation) * 0.6 + 0.2,
        symmetry * 0.6 + (1 - brightness * 0.3),
        saturation * 1.1 + brightness * 0.3,
        (1 - brightness) * 0.8 + edgeDensity * 0.6,
      ]),
      era: pick("era", ["contemporary modern design", "traditional classical design", "mid century design", "futuristic design"], [
        brightness * 0.5 + (1 - saturation * 0.3) + 0.3,
        symmetry * 0.7 + warmth * 0.4,
        warmth * 0.7 + saturation * 0.4,
        (1 - warmth) * 0.9 + edgeDensity * 0.4,
      ]),
      semantic: pick("semantic", ["natural understated character", "precise functional character", "expressive artistic character", "elegant decorative character"], [
        warmth * 0.7 + (1 - edgeDensity) * 0.5 + 0.2,
        symmetry * 0.6 + (1 - saturation * 0.4) + 0.2,
        saturation * 0.8 + edgeDensity * 0.5,
        brightness * 0.5 + symmetry * 0.5,
      ]),
    },
  };
}
