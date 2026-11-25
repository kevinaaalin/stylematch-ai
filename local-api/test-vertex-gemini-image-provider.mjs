import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildFloorplanVertexPrompt,
  DEFAULT_FLOORPLAN_OUTPUT_TYPE,
  generateVertexGeminiImage,
  isVertexGeminiConfigured,
  vertexGenerateContentUrl,
  VERTEX_DEFAULT_IMAGE_MODEL,
  VERTEX_FLOORPLAN_OUTPUT_TYPES,
} from "./vertex-gemini-image-provider.mjs";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5f1b6c10000000049454e44ae426082", "hex");

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const { status = 200, json } = handler(url, init) || {};
    return { ok: status >= 200 && status < 300, status, json: async () => json };
  };
  fn.calls = calls;
  return fn;
}

const okPayload = {
  candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Here is the rendering." }, { inlineData: { mimeType: "image/png", data: PNG.toString("base64") } }] } }],
  usageMetadata: { promptTokenCount: 1290, candidatesTokenCount: 1300, totalTokenCount: 2590 },
};

test("isVertexGeminiConfigured requires project + credential source", () => {
  assert.equal(isVertexGeminiConfigured({}), false);
  assert.equal(isVertexGeminiConfigured({ VERTEX_PROJECT_ID: "p" }), false);
  assert.equal(isVertexGeminiConfigured({ VERTEX_PROJECT_ID: "p", VERTEX_ACCESS_TOKEN: "t" }), true);
  assert.equal(isVertexGeminiConfigured({ VERTEX_PROJECT: "p", GOOGLE_APPLICATION_CREDENTIALS: "/x.json" }), true);
  assert.equal(isVertexGeminiConfigured({ VERTEX_PROJECT_ID: "p", VERTEX_SA_JSON: "/sa.json" }), true);
  assert.equal(isVertexGeminiConfigured({ VERTEX_PROJECT_ID: "p", VERTEX_USE_ADC: "1" }), true);
});

test("endpoint URL: global vs regional", () => {
  assert.equal(
    vertexGenerateContentUrl({ projectId: "sobraw-1", location: "global", model: VERTEX_DEFAULT_IMAGE_MODEL }),
    "https://aiplatform.googleapis.com/v1/projects/sobraw-1/locations/global/publishers/google/models/gemini-2.5-flash-image:generateContent",
  );
  assert.equal(
    vertexGenerateContentUrl({ projectId: "sobraw-1", location: "us-central1", model: "gemini-2.5-flash-image" }),
    "https://us-central1-aiplatform.googleapis.com/v1/projects/sobraw-1/locations/us-central1/publishers/google/models/gemini-2.5-flash-image:generateContent",
  );
});

test("generateVertexGeminiImage: body shape, inlineData, bearer, usage + finishReason extraction", async () => {
  const fetch = fakeFetch(() => ({ json: okPayload }));
  const result = await generateVertexGeminiImage(
    { prompt: "3D cutaway", width: 1024, height: 768, sourceImages: [{ mimeType: "image/png", bytes: PNG }, { mimeType: "image/jpeg", base64: "QUJD" }] },
    { env: { VERTEX_PROJECT_ID: "proj-x" }, fetch, getAccessToken: async () => "fake-access-token" },
  );
  assert.equal(fetch.calls.length, 1);
  const call = fetch.calls[0];
  assert.equal(call.url, "https://aiplatform.googleapis.com/v1/projects/proj-x/locations/global/publishers/google/models/gemini-2.5-flash-image:generateContent");
  assert.equal(call.init.headers.Authorization, "Bearer fake-access-token");
  assert.deepEqual(call.body.generationConfig.responseModalities, ["TEXT", "IMAGE"]);
  assert.equal(call.body.generationConfig.imageConfig.aspectRatio, "4:3");
  const parts = call.body.contents[0].parts;
  assert.equal(call.body.contents[0].role, "user");
  assert.equal(parts[0].text, "3D cutaway");
  assert.deepEqual(parts[1], { inlineData: { mimeType: "image/png", data: PNG.toString("base64") } });
  assert.deepEqual(parts[2], { inlineData: { mimeType: "image/jpeg", data: "QUJD" } });
  assert.ok(result.bytes.equals(PNG));
  assert.equal(result.mimeType, "image/png");
  assert.equal(result.model, "gemini-2.5-flash-image");
  assert.equal(result.location, "global");
  assert.deepEqual(result.usage, { input_tokens: 1290, output_tokens: 1300, total_tokens: 2590 });
  assert.equal(result.finishReason, "STOP");
  assert.equal(result.textResponse, "Here is the rendering.");
});

test("regional location from env reaches the regional host", async () => {
  const fetch = fakeFetch(() => ({ json: okPayload }));
  await generateVertexGeminiImage({ prompt: "x" }, { env: { VERTEX_PROJECT_ID: "p", VERTEX_LOCATION: "asia-east1", VERTEX_IMAGE_MODEL: "gemini-2.5-flash-image" }, fetch, getAccessToken: async () => "t" });
  assert.match(fetch.calls[0].url, /^https:\/\/asia-east1-aiplatform\.googleapis\.com\/v1\/projects\/p\/locations\/asia-east1\//);
});

test("error mapping: not configured, HTTP error, missing image, auth failure; token never in message", async () => {
  await assert.rejects(generateVertexGeminiImage({ prompt: "x" }, { env: {} }), (e) => e.code === "VERTEX_IMAGE_NOT_CONFIGURED" && e.status === 503);
  const env = { VERTEX_PROJECT_ID: "p" };
  const secret = "ya29.SECRET_TOKEN_VALUE";
  await assert.rejects(
    generateVertexGeminiImage({ prompt: "x" }, { env, getAccessToken: async () => secret, fetch: fakeFetch(() => ({ status: 403, json: { error: { message: "Permission denied on aiplatform.endpoints.predict" } } })) }),
    (e) => e.code === "VERTEX_IMAGE_REQUEST_FAILED" && e.status === 403 && !e.message.includes(secret),
  );
  await assert.rejects(
    generateVertexGeminiImage({ prompt: "x" }, { env, getAccessToken: async () => secret, fetch: fakeFetch(() => ({ status: 503, json: {} })) }),
    (e) => e.code === "VERTEX_IMAGE_REQUEST_FAILED" && e.status === 502,
  );
  await assert.rejects(
    generateVertexGeminiImage({ prompt: "x" }, { env, getAccessToken: async () => secret, fetch: fakeFetch(() => ({ json: { candidates: [{ finishReason: "IMAGE_SAFETY", content: { parts: [{ text: "no" }] } }] } })) }),
    (e) => e.code === "VERTEX_IMAGE_MISSING" && /IMAGE_SAFETY/.test(e.message),
  );
  await assert.rejects(
    generateVertexGeminiImage({ prompt: "x" }, { env, getAccessToken: async () => { throw new Error("Could not load the default credentials"); }, fetch: fakeFetch(() => ({ json: okPayload })) }),
    (e) => e.code === "VERTEX_AUTH_FAILED" && e.status === 503,
  );
});

test("floor-plan prompts: floorplan_topdown is #1 default with 90° orthographic 1:1 CAD alignment; birdseye and room view stay supported", () => {
  assert.equal(DEFAULT_FLOORPLAN_OUTPUT_TYPE, "floorplan_topdown");
  assert.deepEqual([...VERTEX_FLOORPLAN_OUTPUT_TYPES], ["floorplan_topdown", "floorplan_birdseye", "floorplan_room_view"]);

  const topdown = buildFloorplanVertexPrompt("floorplan_topdown", { userPrompt: "現代簡約", operation: { style: "現代簡約", area: "32", height: "280", beam_notes: "BH 40" } });
  assert.match(topdown, /90-degree vertical top-down orthographic/);
  assert.match(topdown, /ZERO isometric angle/);
  assert.match(topdown, /ZERO 3D perspective slant/);
  assert.match(topdown, /ZERO rotation, ZERO mirroring/);
  assert.match(topdown, /strict 1:1 geometric alignment/);
  assert.match(topdown, /remove ALL CAD text labels/);
  assert.match(topdown, /現代簡約/);

  const defaulted = buildFloorplanVertexPrompt(undefined, { operation: { style: "侘寂" } });
  assert.match(defaulted, /90-degree vertical top-down orthographic/);
  assert.match(defaulted, /strict 1:1 geometric alignment/);

  const bird = buildFloorplanVertexPrompt("floorplan_birdseye", { userPrompt: "北歐風", operation: { style: "北歐", area: "30", height: "280", beam_notes: "BH 40" } });
  assert.match(bird, /3D top-down cutaway/);
  assert.match(bird, /dollhouse/);
  assert.match(bird, /remove ALL Chinese and English text labels/);
  assert.match(bird, /Strictly preserve every room partition/);
  assert.match(bird, /北歐/);
  const room = buildFloorplanVertexPrompt("floorplan_room_view", { operation: { camera_point: { x: 30, y: 60 }, direction: 90, fov: 60, style: "日式" } });
  assert.match(room, /eye-level interior perspective/);
  assert.match(room, /30% from the left and 60% from the top/);
  assert.match(room, /facing 90 degrees/);
  assert.match(room, /no text, labels, dimensions/);
});
