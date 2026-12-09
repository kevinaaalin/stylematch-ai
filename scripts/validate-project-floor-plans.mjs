import assert from "node:assert/strict";
import { appendProjectFloorPlan, projectFloorPlans } from "../src/lib/projectFloorPlans.js";

assert.deepEqual(projectFloorPlans(null), []);
assert.deepEqual(projectFloorPlans({ space_photos: { floor_plan: "invalid" } }), []);
const project = {
  floor_plan_url: "/plan.png",
  proposal_media: { space_photos: { floor_plan: ["/plan.png", "https://example.com/second.png", "javascript:alert(1)", null] } },
};
const before = JSON.stringify(project);
assert.deepEqual(projectFloorPlans(project), ["/plan.png", "https://example.com/second.png"]);
assert.equal(JSON.stringify(project), before);
assert.deepEqual(projectFloorPlans({ space_photos: { floor_plan: ["./local.png"] } }), ["./local.png"]);
assert.deepEqual(projectFloorPlans({ floor_plan_url: "//untrusted.example/image.png" }), []);
const pdf = "data:application/pdf;base64,JVBERg==";
assert.deepEqual(projectFloorPlans({ floor_plan_url: pdf }), [pdf]);
assert.deepEqual(projectFloorPlans({ floor_plan_url: "data:text/html;base64,YQ==" }), []);
const withUpload = appendProjectFloorPlan(project, pdf);
assert.deepEqual(projectFloorPlans(withUpload), [pdf, "/plan.png", "https://example.com/second.png"]);
assert.equal(appendProjectFloorPlan(withUpload, pdf), withUpload);
assert.equal(appendProjectFloorPlan(project, "/plan.png"), project);
assert.throws(() => appendProjectFloorPlan(project, "blob:temporary"), /無法儲存/);
assert.equal(JSON.stringify(project), before);
console.log("Project floor plan source tests passed.");
