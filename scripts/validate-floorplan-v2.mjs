import assert from 'node:assert/strict';
import { cameraFromDrag, CAMERA_FOV, MAX_FLOORPLAN_VIEWS, drawFloorplanCamera } from '../src/lib/floorplanCamera.js';
const start = { x: 160, y: 90 };
assert.equal(MAX_FLOORPLAN_VIEWS, 4);
assert.equal(CAMERA_FOV, 90);
for (const [x, y, direction] of [[160, 10, 0], [240, 90, 90], [160, 170, 180], [80, 90, 270]]) {
  assert.deepEqual(cameraFromDrag(start, { x, y }, 320, 180), { x: 50, y: 50, direction, fov: CAMERA_FOV });
}
assert.equal(cameraFromDrag(start, start, 320, 180), null);
const calls = [];
drawFloorplanCamera(new Proxy({}, { get: (_, key) => (...args) => calls.push([key, ...args]) }), { x: 50, y: 40, direction: 90 }, 640, 480);
assert.deepEqual(calls.find(([key]) => key === 'translate'), ['translate', 320, 192]);
const arc = calls.find(([key]) => key === 'arc');
assert.ok(Math.abs(arc[5] - arc[4] - Math.PI / 3) < 1e-8);
console.log('PASS: four headings, image-space coordinates, 90-degree default and legacy 60-degree overlay.');
