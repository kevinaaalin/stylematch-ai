import assert from "node:assert/strict";
import test from "node:test";
import {
  generateGeminiContentImage,
  generateGeminiImage,
  generateGeminiImageBatch,
  geminiFloorplanConfig,
  geminiGenerateContentUrl,
  isGeminiFloorplanConfigured,
  selectGeminiImageModel,
  GEMINI_FLOORPLAN_DEFAULT_MODEL,
} from "./gemini-image-provider.mjs";

const png = Buffer.from("test-png").toString("base64");
const response = () => ({ ok: true, status: 200, json: async () => ({ outputs: [{ type: "image", data: png }] }) });

test("standard and high quality route to the intended Gemini Image models", () => {
  assert.equal(selectGeminiImageModel("standard"), "gemini-3.1-flash-image");
  assert.equal(selectGeminiImageModel("high"), "gemini-3-pro-image");
});

test("request uses the single-image Interactions contract and records SynthID provenance", async () => {
  let request;
  const result = await generateGeminiImage({ apiKey: "test", prompt: "interior", width: 1024, height: 768 }, { fetch: async (url, init) => { request = { url, body: JSON.parse(init.body) }; return response(); } });
  assert.match(request.url, /\/interactions$/);
  assert.equal(request.body.model, "gemini-3.1-flash-image");
  assert.equal("numberOfImages" in request.body, false);
  assert.equal(result.synthid, true);
  assert.equal(result.bytes.toString(), "test-png");
});

test("four references are four independent provider calls", async () => {
  let calls = 0;
  const results = await generateGeminiImageBatch({ apiKey: "test", count: 4, prompt: (index) => `room ${index}` }, { fetch: async () => { calls += 1; return response(); } });
  assert.equal(calls, 4);
  assert.equal(results.length, 4);
});

test("missing API key fails without disabling ComfyUI", async () => {
  await assert.rejects(() => generateGeminiImage({ apiKey: "", prompt: "interior" }, { fetch: async () => response() }), { code: "GOOGLE_IMAGE_PROVIDER_NOT_CONFIGURED" });
});

test("geminiFloorplanConfig resolves FLOORPLAN_GEMINI_API_KEY -> GEMINI_API_KEY and model fallback", () => {
  assert.equal(isGeminiFloorplanConfigured({}), false);
  assert.equal(isGeminiFloorplanConfigured({ GEMINI_API_KEY: "k1" }), true);
  assert.equal(isGeminiFloorplanConfigured({ FLOORPLAN_GEMINI_API_KEY: "k2" }), true);
  assert.deepEqual(geminiFloorplanConfig({ GEMINI_API_KEY: "k1" }), {
    apiKey: "k1",
    model: GEMINI_FLOORPLAN_DEFAULT_MODEL,
    baseUrl: null,
  });
  assert.deepEqual(
    geminiFloorplanConfig({
      FLOORPLAN_GEMINI_API_KEY: "k-fp",
      GEMINI_API_KEY: "k-gen",
      FLOORPLAN_GEMINI_MODEL: "gemini-3-pro-image-preview",
      GEMINI_IMAGE_MODEL: "gemini-2.5-flash-image",
      GEMINI_API_BASE_URL: "http://127.0.0.1:9999/",
    }),
    {
      apiKey: "k-fp",
      model: "gemini-3-pro-image-preview",
      baseUrl: "http://127.0.0.1:9999",
    },
  );
  assert.equal(
    geminiGenerateContentUrl({ model: "gemini-2.5-flash-image" }),
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent",
  );
  assert.equal(
    geminiGenerateContentUrl({ model: "gemini-2.5-flash-image", baseUrl: "http://127.0.0.1:9999/v1beta" }),
    "http://127.0.0.1:9999/v1beta/models/gemini-2.5-flash-image:generateContent",
  );
});

test("generateGeminiContentImage sends x-goog-api-key, inlineData, responseModalities, aspectRatio, and parses usage", async () => {
  let seen;
  const result = await generateGeminiContentImage(
    {
      prompt: "3D dollhouse cutaway",
      width: 1024,
      height: 768,
      sourceImages: [{ mimeType: "image/png", bytes: Buffer.from("src-png") }],
    },
    {
      env: { FLOORPLAN_GEMINI_API_KEY: "sobraw-secret-key", GEMINI_IMAGE_MODEL: "gemini-2.5-flash-image" },
      fetch: async (url, init) => {
        seen = { url, headers: init.headers, body: JSON.parse(init.body) };
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{ finishReason: "STOP", content: { parts: [{ text: "ok" }, { inlineData: { mimeType: "image/png", data: png } }] } }],
            usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 250, totalTokenCount: 350 },
          }),
        };
      },
    },
  );
  assert.equal(seen.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent");
  assert.equal(seen.headers["x-goog-api-key"], "sobraw-secret-key");
  assert.deepEqual(seen.body.generationConfig, { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "4:3" } });
  assert.equal(seen.body.contents[0].parts[0].text, "3D dollhouse cutaway");
  assert.equal(seen.body.contents[0].parts[1].inlineData.data, Buffer.from("src-png").toString("base64"));
  assert.equal(result.provider, "gemini-api");
  assert.equal(result.model, "gemini-2.5-flash-image");
  assert.deepEqual(result.usage, { input_tokens: 100, output_tokens: 250, total_tokens: 350 });
});

test("generateGeminiContentImage error mapping: missing key, upstream error with key redaction, no image, timeout", async () => {
  await assert.rejects(
    () => generateGeminiContentImage({ prompt: "x" }, { env: {} }),
    (e) => e.code === "FLOORPLAN_IMAGE_NOT_CONFIGURED" && e.status === 503,
  );
  const secret = "AIza-SECRET-VALUE-999";
  await assert.rejects(
    () => generateGeminiContentImage(
      { prompt: "x" },
      {
        env: { GEMINI_API_KEY: secret },
        fetch: async () => ({ ok: false, status: 500, json: async () => ({ error: { message: `bad key ${secret}` } }) }),
      },
    ),
    (e) => e.code === "GEMINI_IMAGE_UPSTREAM_ERROR" && e.status === 502 && !e.message.includes(secret),
  );
  await assert.rejects(
    () => generateGeminiContentImage(
      { prompt: "x" },
      {
        env: { GEMINI_API_KEY: secret },
        fetch: async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: "SAFETY", content: { parts: [{ text: "nope" }] } }] }) }),
      },
    ),
    (e) => e.code === "GEMINI_IMAGE_NO_IMAGE" && e.status === 502 && /SAFETY/.test(e.message),
  );
  await assert.rejects(
    () => generateGeminiContentImage(
      { prompt: "x" },
      {
        env: { GEMINI_API_KEY: secret },
        fetch: async () => { throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }); },
      },
    ),
    (e) => e.code === "GEMINI_IMAGE_TIMEOUT" && e.status === 504,
  );
});
