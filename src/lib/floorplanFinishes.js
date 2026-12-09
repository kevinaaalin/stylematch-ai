import * as THREE from "three";

export function finishTexture(kind, color) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d");
  const base = new THREE.Color(color).getHexString();
  context.fillStyle = "#" + base;
  context.fillRect(0, 0, 256, 256);
  let seed = 1147;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  if (kind === "wood") {
    for (let y = 0; y < 256; y += 34) {
      const shade = random() < 0.55 ? "22,12,4" : "255,244,215";
      context.fillStyle = `rgba(${shade},${0.12 + random() * 0.12})`;
      context.fillRect(0, y, 256, 34);
      context.fillStyle = "rgba(49,32,19,.31)";
      context.fillRect(0, y, 256, 1);
      context.fillRect((y * 7 + 66) % 256, y + 1, 1, 33);
    }
    for (let y = 1; y < 256; y += 2) {
      context.strokeStyle = random() < .55 ? "rgba(55,36,24,.16)" : "rgba(255,237,207,.14)";
      context.beginPath();
      context.moveTo(0, y);
      context.bezierCurveTo(80, y + random() * 8, 170, y - random() * 8, 256, y);
      context.stroke();
    }
  } else if (kind === "stone") {
    for (let x = 0; x < 256; x += 64) for (let y = 0; y < 256; y += 64) {
      context.fillStyle = random() < 0.5 ? "rgba(29,42,48,.12)" : "rgba(244,242,235,.15)";
      context.fillRect(x, y, 63, 63);
    }
    context.strokeStyle = "rgba(30,35,36,.36)";
    for (let n = 0; n < 256; n += 64) {
      context.strokeRect(n + 0.5, 0.5, 64, 255);
      context.strokeRect(0.5, n + 0.5, 255, 64);
    }
  }
  for (let i = 0; i < 3700; i++) {
    context.fillStyle = random() < .5 ? "rgba(35,28,24,.09)" : "rgba(255,253,247,.11)";
    context.fillRect(random() * 256, random() * 256, 1 + random(), 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}
