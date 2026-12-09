function canvasAt(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

async function readRaster(url, width, height, allowResize = false) {
  const image = new Image();
  image.src = url;
  await image.decode();
  if (image.naturalWidth !== width || image.naturalHeight !== height) {
    if (!allowResize || Math.abs((image.naturalWidth / image.naturalHeight) / (width / height) - 1) > .035) throw new Error("回傳圖片與 3D 底圖尺寸不符。");
  }
  const context = canvasAt(width, height).getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  return context.getImageData(0, 0, width, height);
}

const idAt = (rgba, offset) => rgba[offset] | (rgba[offset + 1] << 8);

export function protectedSelection(brush, surfaces, width, height, { floorOnly = false } = {}) {
  const selected = new Uint16Array(width * height);
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const pixel = y * width + x;
      const id = idAt(surfaces, pixel * 4);
      if (!id || !brush[pixel * 4 + 3] || (floorOnly && surfaces[pixel * 4 + 2] !== 1)) continue;
      let interior = true;
      for (let dy = -2; dy <= 2 && interior; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (idAt(surfaces, ((y + dy) * width + x + dx) * 4) !== id) { interior = false; break; }
        }
      }
      if (interior) selected[pixel] = id;
    }
  }
  return selected;
}

export function projectMaterialColors(base, ai, selected, minimumDelta = 0) {
  const averages = new Map();
  for (let i = 0; i < selected.length; i++) {
    const id = selected[i];
    if (!id) continue;
    if (!averages.has(id)) averages.set(id, { count: 0, delta: [0, 0, 0] });
    const stats = averages.get(id);
    stats.count++;
    for (let c = 0; c < 3; c++) stats.delta[c] += ai[i * 4 + c] - base[i * 4 + c];
  }
  const pixels = new Uint8ClampedArray(base);
  let changed = 0;
  for (const stats of averages.values()) stats.delta = stats.delta.map(value => Math.round(value / stats.count));
  // A uniform color adjustment per selected face cannot import AI-drawn objects or edges.
  for (let i = 0; i < selected.length; i++) {
    if (!selected[i]) continue;
    const { delta } = averages.get(selected[i]);
    if (delta.every(channel => Math.abs(channel) < minimumDelta)) continue;
    const offset = i * 4;
    for (let c = 0; c < 3; c++) pixels[offset + c] = base[offset + c] + delta[c];
    if (pixels[offset] !== base[offset] || pixels[offset + 1] !== base[offset + 1] || pixels[offset + 2] !== base[offset + 2]) changed++;
  }
  return { pixels, changed };
}

export async function createMaterialMask(source, surfaceMap, brush, material = "keep", { floorOnly = false } = {}) {
  const { width, height } = brush;
  const [base, surfaces] = await Promise.all([readRaster(source, width, height), readRaster(surfaceMap, width, height)]);
  const selected = protectedSelection(brush.data, surfaces.data, width, height, { floorOnly });
  if (!selected.some(Boolean)) throw new Error(floorOnly ? "請選取地板內側，牆線、門窗及家具不會重繪。" : "遮罩未涵蓋可修改的表面，請塗在牆面或地板內側。");
  const canvas = canvasAt(width, height);
  const context = canvas.getContext("2d");
  const mask = context.createImageData(width, height);
  for (let i = 0; i < selected.length; i++) {
    const offset = i * 4;
    mask.data[offset] = mask.data[offset + 1] = mask.data[offset + 2] = selected[i] ? 255 : 0;
    mask.data[offset + 3] = 255;
  }
  context.putImageData(mask, 0, 0);
  return {
    width, height, mask: canvas.toDataURL("image/png"),
    async composite(resultUrl) {
      const ai = await readRaster(resultUrl, width, height, floorOnly);
      const { pixels, changed } = projectMaterialColors(base.data, ai.data, selected, floorOnly ? 5 : 0);
      if (!changed) throw new Error("AI 沒有提供可套用的材質色差，本次未扣點。");
      if (["wood", "stone", "plaster"].includes(material)) {
        const texture = finishTexture(material, 0x929292);
        const tile = texture.image.getContext("2d").getImageData(0, 0, 256, 256).data;
        const colors = new Map();
        for (let pixel = 0; pixel < selected.length; pixel++) {
          const id = selected[pixel];
          if (!id) continue;
          if (!colors.has(id)) colors.set(id, { sum: [0, 0, 0], count: 0 });
          const stats = colors.get(id);
          stats.count++;
          for (let c = 0; c < 3; c++) stats.sum[c] += pixels[pixel * 4 + c];
        }
        for (let pixel = 0; pixel < selected.length; pixel++) {
          if (!selected[pixel]) continue;
          const x = (pixel % width) % 256, y = Math.floor(pixel / width) % 256;
          const shift = (tile[(y * 256 + x) * 4] - 146) * 1.15;
          const stats = colors.get(selected[pixel]);
          for (let c = 0; c < 3; c++) pixels[pixel * 4 + c] = stats.sum[c] / stats.count + shift;
        }
        texture.dispose();
      }
      const result = context.createImageData(width, height);
      result.data.set(pixels);
      context.putImageData(result, 0, 0);
      const patch = new Uint8Array(pixels.length);
      let floorPixels = 0;
      for (let pixel = 0; pixel < selected.length; pixel++) {
        const index = pixel * 4;
        if (!selected[pixel] || surfaces.data[index + 2] !== 1) continue;
        patch.set(pixels.subarray(index, index + 4), index);
        floorPixels++;
      }
      return { image: canvas.toDataURL("image/png"), changed,
        floorPatch: floorPixels ? { pixels: patch, width, height } : null };
    },
  };
}

export async function verifyFurnitureMask(original, replacement, brush, current = original) {
  const { width, height } = brush;
  const [before, after, output] = await Promise.all([readRaster(original, width, height), readRaster(replacement, width, height), readRaster(current, width, height)]);
  let changed = 0;
  for (let i = 0; i < before.data.length; i += 4) {
    if ([0, 1, 2, 3].every(channel => before.data[i + channel] === after.data[i + channel])) continue;
    if (!brush.data[i + 3]) throw new Error("遮罩必須完整覆蓋家具外框，請加寬畫筆或補齊遮罩。");
    output.data.set(after.data.subarray(i, i + 4), i);
    changed++;
  }
  if (!changed) throw new Error("選取的家具已是相同款式。");
  const canvas = canvasAt(width, height);
  canvas.getContext("2d").putImageData(output, 0, 0);
  return canvas.toDataURL("image/png");
}

export async function createGeminiRasterMask(source, brush) {
  const { width, height } = brush;
  const base = await readRaster(source, width, height);
  const canvas = canvasAt(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const mask = context.createImageData(width, height);
  let covered = 0;
  let left = width, right = -1, top = height, bottom = -1;
  for (let i = 0; i < mask.data.length; i += 4) {
    const marked = brush.data[i + 3] ? 255 : 0;
    if (marked) {
      covered++;
      const p = i / 4, x = p % width, y = Math.floor(p / width);
      left = Math.min(left,x); right = Math.max(right,x);
      top = Math.min(top,y); bottom = Math.max(bottom,y);
    }
    mask.data.set([marked, 0, 0, marked], i);
  }
  if (!covered) throw new Error("請先圈選需要重繪的區域。");
  // Keep one transform for both inputs and its inverse. Pad at page edges; never stretch the plan.
  const side = Math.min(Math.max(width,height), Math.max(128, Math.ceil(2.4 * Math.max(right-left+1,bottom-top+1))));
  const origin = (a,b,extent) => Math.max(Math.min(0,extent-side), Math.min(Math.max(0,extent-side), Math.floor((a+b+1-side)/2)));
  const x0 = origin(left,right,width), y0 = origin(top,bottom,height);
  const size = Math.min(side,1024);
  const frame = canvasAt(size,size), ctx = frame.getContext("2d");
  const toFrame = (pixels,background) => {
    context.putImageData(pixels,0,0);
    ctx.clearRect(0,0,size,size);
    if(background){ctx.fillStyle=background;ctx.fillRect(0,0,size,size);}
    ctx.drawImage(canvas,-x0*size/side,-y0*size/side,width*size/side,height*size/side);
    return frame.toDataURL("image/png");
  };
  const reference = toFrame(base,"white");
  const selection = toFrame(mask,null);
  // Taper only inward: outside pixels must remain byte-identical to the source.
  const feather = Math.max(1,Math.min(14,Math.round(side/48)));
  const distance = new Uint8Array(width*height);
  for(let y=top;y<=bottom;y++) for(let x=left;x<=right;x++){
    const p=y*width+x;
    if(mask.data[p*4]) distance[p]=Math.min(feather,1+Math.min(x>0?distance[p-1]:feather,y>0?distance[p-width]:feather));
  }
  for(let y=bottom;y>=top;y--) for(let x=right;x>=left;x--){
    const p=y*width+x;
    if(distance[p]) distance[p]=Math.min(distance[p],1+Math.min(x+1<width?distance[p+1]:feather,y+1<height?distance[p+width]:feather));
  }
  const overlay = canvasAt(size,size), pen = overlay.getContext("2d");
  const guide = new Image(); guide.src=reference; await guide.decode();
  pen.drawImage(guide,0,0);
  pen.globalAlpha=.57; pen.drawImage(frame,0,0);
  return {
    width:size, height:size, reference, mask:selection, markedReference:overlay.toDataURL("image/png"),
    async composite(url) {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (Math.abs(image.naturalWidth-image.naturalHeight) > 1) {
        throw new Error("Gemini 回圖比例與原圖不符，無法對齊遮罩，本次未扣點。");
      }
      context.clearRect(0, 0, width, height);
      context.drawImage(image, x0, y0, side, side);
      const candidate = context.getImageData(0, 0, width, height);
      const output = new ImageData(new Uint8ClampedArray(base.data),width,height);
      let changes = 0;
      for (let i = 0; i < base.data.length; i += 4) {
        if (!mask.data[i]) continue;
        // Ignore isolated pixels and small JPEG or resampling differences.
        const t=distance[i/4]/feather, weight=t*t*(3-2*t);
        for (let c = 0; c < 3; c++) output.data[i + c] = base.data[i+c]+weight*(candidate.data[i+c]-base.data[i+c]);
        if (Math.max(...[0,1,2].map(c => Math.abs(base.data[i+c]-output.data[i+c]))) >= 24) changes++;
      }
      if (changes < Math.ceil(covered * 0.05)) throw new Error("選區內變化太小，未套用、未扣點。請塗滿要改的物件，並描述希望的位置、朝向或材質。");
      context.putImageData(output, 0, 0);
      return canvas.toDataURL("image/png");
    },
  };
}
import { finishTexture } from "./floorplanFinishes.js";
