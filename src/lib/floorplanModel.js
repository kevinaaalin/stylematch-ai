import { CAMERA_FOV_OPTIONS } from './floorplanCamera.js';
import * as THREE from "three";
import { finishTexture } from "./floorplanFinishes.js";

export const FLOORPLAN_MODEL_VERSION = "floorplan-geometry-v2";
const EPS = 0.001;
const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
const point = value => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite)
  ? value.map(coordinate => coordinate / 1000) : null;

function inRoom(x, z, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, az] = polygon[i], [bx, bz] = polygon[j];
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

function previewFurniture(rooms) {
  return rooms.flatMap((polygon, i) => {
    const xs = polygon.map(item => item[0]), zs = polygon.map(item => item[1]);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...zs), bottom = Math.max(...zs);
    if (right - left < 2.7 || bottom - top < 2.7) return [];
    const w = 1.75, d = 0.85;
    const x = left + (right - left) * (i % 2 ? 0.70 : 0.30);
    const z = top + (bottom - top) * (i % 2 ? 0.72 : 0.25);
    if (![-1, 0, 1].every(u => [-1, 0, 1].every(v => inRoom(x + u * (w / 2 + .25), z + v * (d / 2 + .25), polygon)))) return [];
    return [{ id: `furniture-${i + 1}`, x, z, w, d, kind: i % 2 ? "table" : "sofa" }];
  });
}

export function buildFloorplanModel(space, { height = 2.8, openingKinds = {} } = {}) {
  if (space.units !== "mm" || !Number.isFinite(height) || height < 2 || height > 6) throw new Error("需要毫米座標及 200 至 600 公分的牆高。");
  const walls = space.walls.flatMap(item => {
    const a = point(item.start), b = point(item.end);
    if (!a || !b) return [];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length <= EPS) return [];
    return [{ id: item.id, a, b, length, ux: (b[0] - a[0]) / length, uz: (b[1] - a[1]) / length,
      thickness: clamp((Number(item.thickness_mm) || 150) / 1000, 0.06, 0.5), openings: [] }];
  });
  if (!walls.length) throw new Error("圖面沒有可建立 3D 底圖的牆線。");
  const bounds = new THREE.Box2();
  for (const wall of walls) for (const [x, z] of [wall.a, wall.b]) bounds.expandByPoint(new THREE.Vector2(x, z));
  if (bounds.getSize(new THREE.Vector2()).toArray().some(side => side < 0.05)) throw new Error("牆線範圍不足，無法建立空間模型。");
  const openingStatus = [];
  for (const item of space.openings) {
    if (openingKinds[item.id] === "ignore") continue;
    const a = point(item.start), b = point(item.end);
    const kind = openingKinds[item.id] || (item.kind === "door" || item.semantic_type === "door_candidate" ? "door" : item.kind === "window" ? "window" : "opening");
    const status = { id: item.id, kind, mapped: false };
    openingStatus.push(status);
    if (!a || !b || Math.hypot(b[0] - a[0], b[1] - a[1]) <= EPS) continue;
    const sill = kind === "window" ? clamp((Number(item.sill_height_mm) || 900) / 1000, 0, height - 0.25) : 0;
    const top = kind === "opening" ? height : clamp((Number(item.head_height_mm) || 2100) / 1000, sill + 0.2, height);
    const collinear = walls.flatMap(wall => {
      const project = p => {
        const x = p[0] - wall.a[0], z = p[1] - wall.a[1];
        return [x * wall.ux + z * wall.uz, Math.abs(x * wall.uz - z * wall.ux)];
      };
      const pa = project(a), pb = project(b);
      const tolerance = Math.min(0.22, Math.max(0.08, wall.thickness * 0.65));
      return Math.max(pa[1], pb[1]) <= tolerance
        ? [{ wall, from: Math.min(pa[0], pb[0]), to: Math.max(pa[0], pb[0]), tolerance }] : [];
    });
    const matches = collinear.filter(({ wall, from, to }) => Math.min(wall.length, to) - Math.max(0, from) > EPS);
    for (const { wall, from, to } of matches) {
      wall.openings.push({ id: item.id, start: clamp(from, 0, wall.length), end: clamp(to, 0, wall.length), sill, top });
    }
    const support = collinear.find(({ wall, from, to, tolerance }) =>
      Math.min(Math.abs(from), Math.abs(to), Math.abs(from - wall.length), Math.abs(to - wall.length)) <= tolerance);
    if (!matches.length && support) {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      walls.push({ id: `opening-${item.id}`, a, b, length, ux: (b[0] - a[0]) / length, uz: (b[1] - a[1]) / length,
        thickness: support.wall.thickness, openings: [{ id: item.id, start: 0, end: length, sill, top }] });
    }
    status.mapped = Boolean(matches.length || support);
  }
  const solids = walls.flatMap(wall => {
    const cuts = [...new Set([0, wall.length, ...wall.openings.flatMap(({ start, end }) => [start, end])])].sort((a, b) => a - b);
    return cuts.slice(1).flatMap((end, i) => {
      const start = cuts[i], middle = (start + end) / 2;
      const holes = wall.openings.filter(hole => hole.start <= middle && hole.end >= middle).sort((a, b) => a.sill - b.sill);
      const intervals = [];
      let bottom = 0;
      for (const hole of holes) {
        if (hole.sill - bottom > EPS) intervals.push([bottom, hole.sill]);
        bottom = Math.max(bottom, hole.top);
      }
      if (height - bottom > EPS) intervals.push([bottom, height]);
      return intervals.map(([low, high]) => ({ x: wall.a[0] + middle * wall.ux, z: wall.a[1] + middle * wall.uz, low, high,
        length: end - start, thickness: wall.thickness, angle: -Math.atan2(wall.uz, wall.ux), wallId: wall.id }));
    });
  });
  const footprints = space.rooms.map(room => ({name:room.name,points:(room.polygon || []).map(point).filter(Boolean)})).filter(r=>r.points.length>=3);
  const rooms = footprints.map(r=>r.points);
  const center = bounds.getCenter(new THREE.Vector2());
  const size = bounds.getSize(new THREE.Vector2());
  const furniture = space.source === "camera_semantic_plan" ? space.furniture : previewFurniture(rooms).filter(item => !solids.some(solid => {
    const dx = item.x - solid.x, dz = item.z - solid.z;
    return Math.abs(Math.cos(solid.angle) * dx - Math.sin(solid.angle) * dz) < solid.length / 2 + item.w / 2 + .1
      && Math.abs(Math.sin(solid.angle) * dx + Math.cos(solid.angle) * dz) < solid.thickness / 2 + item.d / 2 + .1;
  }));
  return { solids, rooms, footprints, furniture, center: center.toArray(), span: size.toArray(), openingStatus, height };
}

export const FLOORPLAN_FINISHES = {
  neutral: { wall: 0xe9e4dc, floor: 0x998678 },
  oak: { wall: 0xfff4e2, floor: 0xc69a64 },
  stone: { wall: 0xdedfdc, floor: 0x747e85 },
  sage: { wall: 0xc8d5c7, floor: 0xa68872 },
};

export function floorplanCamera(model, { type, view, width, height }) {
  const [x, z] = model.center, [dx, dz] = model.span;
  const aspect = width / height;
  const unit = Math.max(dx / aspect, dz, model.height) * 0.6;
  if (type === "plan" || type === "birdseye") {
    const camera = new THREE.OrthographicCamera(-unit * aspect, unit * aspect, unit, -unit, 0.05, model.height * 5);
    camera.position.set(x, model.height * 2, z);
    camera.up.set(0, 0, -1);
    camera.lookAt(x, 0, z);
    return camera;
  }
  if (type === "perspective") {
    if (!view || ![view.x, view.y, view.direction].every(Number.isFinite)
      || view.x < 0 || view.x > 100 || view.y < 0 || view.y > 100 || !CAMERA_FOV_OPTIONS.includes(view.fov)) throw new Error("請在平面圖上指定相機位置與方向。");
    const eye = Math.min(1.6, model.height - 0.2);
    const px = x + (view.x / 50 - 1) * unit * aspect;
    const pz = z + (view.y / 50 - 1) * unit;
    const heading = THREE.MathUtils.degToRad(view.direction);
    const verticalFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(view.fov * Math.PI / 360) / aspect));
    const camera = new THREE.PerspectiveCamera(verticalFov, aspect, 0.04, Math.max(dx, dz, model.height) * 8);
    camera.position.set(px, eye, pz);
    camera.lookAt(px + Math.sin(heading), eye, pz - Math.cos(heading));
    return camera;
  }
  throw new Error("不支援的平面圖相機。");
}

export function describeCameraRoom(model,view,frame) {
  const camera=floorplanCamera(model,{...frame,type:"perspective",view});
  camera.updateMatrixWorld();
  const room=model.footprints.find(r=>inRoom(camera.position.x,camera.position.z,r.points));
  if (!room?.name) return "";
  const items=model.furniture.filter(f=>f.room===room.name || inRoom(f.x,f.z,room.points)).map(f=>{
    const pos=new THREE.Vector3(f.x,.5,f.z).project(camera);
    const visible=pos.z>=-1 && pos.z<=1 && Math.abs(pos.x)<=1 && Math.abs(pos.y)<=1;
    return f.kind+(visible ? " centered at image "+Math.round((pos.x+1)*50)+"% from left, "+Math.round((1-pos.y)*50)+"% from top" : " (possibly partially or entirely out of frame)");
  });
  return "The camera is inside "+room.name+". Inventory belonging to this room: "+items.join("; ")+". Preserve the identities of partially cropped foreground furniture. No substitutions or furniture borrowed from another room.";
}

export function renderFloorplanModel(model, { type, view, finish = "neutral", width = 1024, height = 768, surfaceMap = false, patches = [] }) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new Error("輸出影像尺寸無效。");
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(surfaceMap ? 0 : 0xecefee);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9c9b95, 2));
  const light = new THREE.DirectionalLight(0xfff4df, 2.2);
  light.position.set(-3, 7, -5);
  scene.add(light);
  const palette = FLOORPLAN_FINISHES[finish] || FLOORPLAN_FINISHES.neutral;
  const textures = surfaceMap ? [] : [finishTexture("plaster", palette.wall), finishTexture(finish === "stone" ? "stone" : "wood", palette.floor),
    finishTexture("plaster", 0x657a73), finishTexture("wood", 0x785c41)];
  const wallMaterial = new THREE.MeshStandardMaterial({ map: textures[0] || null, bumpMap: textures[0] || null, bumpScale: .018, roughness: 0.87 });
  const floorMaterial = new THREE.MeshStandardMaterial({ map: textures[1] || null, bumpMap: textures[1] || null, bumpScale: .015, side: THREE.DoubleSide, roughness: 0.82 });
  const furnitureMaterial = new THREE.MeshStandardMaterial({ map: textures[2] || null, roughness: .93 });
  const cushionMaterial = new THREE.MeshStandardMaterial({ map: textures[2] || null, color: 0xacc8bc, roughness: .98 });
  const tabletopMaterial = new THREE.MeshStandardMaterial({ map: textures[3] || null, roughness: .74 });
  const surfaceMaterials = [];
  const materialFor = (fallback, category = 0) => {
    if (!surfaceMap) return fallback;
    const id = surfaceMaterials.length + 1;
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false,
      color: new THREE.Color().setRGB((id & 255) / 255, ((id >> 8) & 255) / 255, category / 255) });
    surfaceMaterials.push(material);
    return material;
  };
  for (const solid of model.solids) {
    if (type !== "perspective" && solid.low >= 1.55) continue;
    const material = surfaceMap ? Array.from({ length: 6 }, () => materialFor(wallMaterial)) : wallMaterial;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(solid.length, solid.high - solid.low, solid.thickness), material);
    mesh.position.set(solid.x, (solid.low + solid.high) / 2, solid.z);
    mesh.rotation.y = solid.angle;
    scene.add(mesh);
    if (!surfaceMap) mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: 0x686963, transparent: true, opacity: 0.35 })));
  }
  for (const polygon of model.rooms) {
    const shape = new THREE.Shape(polygon.map(([x, z]) => new THREE.Vector2(x, -z)));
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), materialFor(floorMaterial, 1));
    mesh.rotation.x = -Math.PI / 2;
    scene.add(mesh);
  }
  for (const { x, z, w, d, kind, head } of model.furniture || []) {
    const box = (dx, y, dz, sx, sy, sz, material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), materialFor(material, 2));
      mesh.position.set(x + dx, y, z + dz);
      scene.add(mesh);
    };
    if (kind === "bed") {
      box(0,.22,0,w,.44,d,furnitureMaterial);
      box(0,.48,0,w*.98,.14,d*.98,cushionMaterial);
      const side = head === "left" || head === "right";
      box(side ? (head==="left"?-.34:.34)*w : 0,.60,side ? 0 : (head==="bottom"?.34:-.34)*d,
        w*(side?.23:.72),.10,d*(side?.72:.23),tabletopMaterial);
    } else if(kind==="piano"){
      box(0,.49,0,w,.98,d,furnitureMaterial);
      box(0,1,0,w*.88,.05,d*.72,cushionMaterial);
    } else if(kind==="platform"){
      box(0,.075,0,w,.15,d,tabletopMaterial);
    } else if (kind === "sofa") {
      box(0, .24, 0, w, .36, d, furnitureMaterial);
      box(0, .59, -.32, w, .44, .19, furnitureMaterial);
      for (const side of [-1, 1]) box(side * (w / 2 - .09), .46, .03, .18, .24, d * .85, furnitureMaterial);
      for (const side of [-1, 1]) box(side * w * .215, .45, .05, w * .41, .12, d * .67, cushionMaterial);
    } else if (kind === "table") {
      box(0, .74, 0, w, .07, d, tabletopMaterial);
      for (const u of [-1, 1]) for (const v of [-1, 1]) box(u * (w / 2 - .13), .35, v * (d / 2 - .13), .075, .70, .075, furnitureMaterial);
    } else box(0, .45, 0, w, .9, d, tabletopMaterial);
  }
  const decals = [];
  if (type === "perspective" && !surfaceMap) {
    const top = floorplanCamera(model, { type: "birdseye", width, height });
    for (const patch of patches) {
      const map = new THREE.DataTexture(patch.pixels, patch.width, patch.height);
      map.colorSpace = THREE.SRGBColorSpace;
      map.magFilter = map.minFilter = THREE.NearestFilter;
      map.needsUpdate = true;
      textures.push(map);
      const material = new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: .5, side: THREE.DoubleSide, depthWrite: false });
      decals.push(material);
      for (const polygon of model.rooms) {
        const geometry = new THREE.ShapeGeometry(new THREE.Shape(polygon.map(([x, z]) => new THREE.Vector2(x, -z))));
        const position = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
        for (let i = 0; i < position.count; i++) {
          uv.setXY(i, (position.getX(i) - model.center[0] - top.left) / (top.right - top.left),
            (-position.getY(i) - model.center[1] + top.top) / (top.top - top.bottom));
        }
        const mesh = new THREE.Mesh(geometry, material);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = .003;
        mesh.renderOrder = 1 + decals.length;
        scene.add(mesh);
      }
    }
  }
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: !surfaceMap, preserveDrawingBuffer: true });
    if (surfaceMap) renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.setSize(width, height, false);
    renderer.render(scene, floorplanCamera(model, { type, view, width, height }));
    return renderer.domElement.toDataURL("image/png");
  } finally {
    scene.traverse(object => {
      object.geometry?.dispose();
      if (object.isLineSegments) object.material.dispose();
    });
    wallMaterial.dispose();
    floorMaterial.dispose();
    furnitureMaterial.dispose();
    cushionMaterial.dispose();
    tabletopMaterial.dispose();
    for (const texture of textures) texture.dispose();
    for (const material of decals) material.dispose();
    for (const material of surfaceMaterials) material.dispose();
    renderer?.dispose();
    renderer?.forceContextLoss();
  }
}
