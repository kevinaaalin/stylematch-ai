import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { STYLE_KEYS } from "../src/data/styleCatalog.js";
import { styleTestImages, STYLE_TEST_IMAGE_MANIFEST_VERSION } from "../src/data/styleTestImageManifest.js";

if (styleTestImages.length !== STYLE_KEYS.length) throw new Error("Style test manifest must contain exactly one question per canonical style");
const ids = styleTestImages.flatMap((item) => item.styles);
if (new Set(ids).size !== STYLE_KEYS.length || STYLE_KEYS.some((id) => !ids.includes(id))) throw new Error("Style test manifest does not cover all canonical styles");
for (const item of styleTestImages) {
  if (item.src.startsWith("/")) throw new Error(`Style-test image must use an app-relative URL for GitHub Pages: ${item.id}`);
  const decoded = decodeURIComponent(item.src).replace(/^\//, "");
  if (!existsSync(resolve("public", decoded))) throw new Error(`Missing style-test image: ${item.src}`);
  if (!item.source || !item.primary_style) throw new Error(`Missing provenance: ${item.id}`);
  if (!Array.isArray(item.variants) || item.variants.length === 0) throw new Error(`Missing local image variants: ${item.id}`);
  for (const variant of item.variants) {
    const variantPath = decodeURIComponent(variant).replace(/^\//, "");
    if (!existsSync(resolve("public", variantPath))) throw new Error(`Missing style-test variant: ${variant}`);
  }
  if (item.source !== "synthetic_comfyui") throw new Error(`Non-synthetic image is not allowed in the current style test: ${item.id}`);
  if (item.src.includes("/twcid/")) throw new Error(`TWCID image must not enter the current style test: ${item.id}`);
  if (!item.source_library) throw new Error(`Missing source library provenance: ${item.id}`);
}
for (const item of styleTestImages) {
  if (new Set(item.variants).size < 2) throw new Error(`Two distinct published variants required: ${item.primary_style}`);
  if (!["comfyui-taiwan-20", "published-reference-fallback"].includes(item.source_library)) throw new Error("Unknown reference source");
}
const styleTestSource = readFileSync(resolve("src/pages/StyleTest.jsx"), "utf8");
if (!styleTestSource.includes("createStyleTestQuestionSet(styleImages, { extraGroup")) throw new Error("Style test must sample and shuffle the local image library with an A/B extra group");
if (!styleTestSource.includes("grid-cols-5")) throw new Error("Expanded style test must provide five-star rating controls");
if (!styleTestSource.includes("五星評分方式")) throw new Error("Style test must explain the five-star rating scale");
if (!styleTestSource.includes('"quick_30_ab"')) throw new Error("Quick style test mode must be versioned as quick_30_ab");
if (styleTestSource.includes('"quick_15"')) throw new Error("Legacy quick_15 mode must not remain in the active test flow");
console.log(`style test image manifest validated: ${styleTestImages.length} local images (${STYLE_TEST_IMAGE_MANIFEST_VERSION})`);
