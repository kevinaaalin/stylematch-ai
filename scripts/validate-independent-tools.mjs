import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const routes = await read('src/pages.config.js');
const app = await read('src/App.jsx');
for (const page of ['FloorPlanVisualizer', 'ImageRender', 'Panorama', 'ProposalReview']) {
  assert.ok(routes.includes(`"${page}": ${page}`));
  assert.ok(app.includes(`"${page}"`));
}
assert.ok(routes.includes('"StyleMix": StyleMix'));
const floorplan = await read('src/pages/FloorPlanVisualizer.jsx');
assert.ok(!floorplan.includes('<StructuredSpacePanel'));
assert.ok(!floorplan.includes('開啟空間配置'));
assert.ok(floorplan.includes('<FloorplanCameraCanvas'));
assert.ok(!routes.includes('SpaceLayout'));
assert.ok(!app.includes('SpaceLayout'));
assert.ok(!(await read('src/Layout.jsx')).includes('SpaceLayout'));
await assert.rejects(read('src/pages/SpaceLayout.jsx'), { code: 'ENOENT' });
assert.ok((await read('src/pages/ReferenceCanvas.jsx')).includes('domain="proposal"'));
assert.ok((await read('src/pages/Panorama.jsx')).includes('fixedMode="panorama"'));
assert.ok((await read('src/pages/ImageRender.jsx')).includes('fixedMode="image"'));
assert.ok((await read('src/pages/AIGenerate.jsx')).includes('四張不同的照片'));
console.log('PASS independent tool route and panel contracts; no provider or browser E2E claim.');
