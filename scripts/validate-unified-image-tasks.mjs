import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const [client, canvas, floorplan, contact, store, server] = await Promise.all([
  read("../src/lib/aiImageTasks.js"),
  read("../src/pages/ReferenceCanvas.jsx"),
  read("../src/pages/FloorPlanVisualizer.jsx"),
  read("../src/components/styletest/ContactForm.jsx"),
  read("../src/lib/localStore.js"),
  read("../local-api/server.mjs"),
]);

for (const outputType of [
  "reference_image_revision",
  "floorplan_birdseye",
  "floorplan_region_redraw",
  "floorplan_room_view",
]) {
  assert.match(`${canvas}\n${floorplan}`, new RegExp(`outputType:\\s*["']${outputType}["']`));
}
// StyleTest reference images are generated server-side by the background delivery queue (serial, one GPU slot);
// the browser only enqueues the delivery and never polls image tasks.
assert.match(contact, /mode:\s*["']background["']/);
assert.doesNotMatch(contact, /createAndWaitForImageTask/);
assert.match(server, /output_type:\s*["']style_test_reference["']/);
assert.match(server, /charge_member_points:\s*false/);
for (const header of ["X-Server-Role", "X-Case-Role", "X-Case-Authorization"]) {
  assert.match(client, new RegExp(header));
}
assert.match(client, /\/ai\/image-tasks/);
assert.doesNotMatch(canvas, /local_sdk_fallback|await GenerateImage\(/);
assert.match(canvas, /await createAndWaitForImageTask/);
assert.doesNotMatch(floorplan, /local_sdk_fallback|await GenerateImage\(/);
assert.match(store, /authoritative:\s*data\.authoritative === true/);
assert.match(store, /workflow_version:\s*data\.workflow_version/);

console.log("Unified AI image task contract: PASS");
