import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const sourceRoot = resolve("public/style-reference-db/synthetic/comfyui-taiwan-25");
const targetRoot = resolve("public/style-reference-db/synthetic/comfyui-taiwan-20");

const plan = [
  ["現代風_modern", [["現代風_modern", 50]]],
  ["北歐風_scandinavian", [["北歐風_scandinavian", 50]]],
  ["簡約風_minimalist", [["簡約風_minimalist", 50]]],
  ["工業風_industrial", [["工業風_industrial", 25], ["LOFT風_loft", 25]]],
  ["奶油風_cream", [["奶油風_cream", 50]]],
  ["英式風格_british", [["英式風格_british", 50]]],
  ["輕奢風格_light_luxury", [["輕奢風_light_luxury", 50]]],
  ["歐式古典風格_european_classic", [["歐式古典風格_european_classic", 25], ["新古典風_neoclassical", 25]]],
  ["裝飾藝術風_art_deco", [["裝飾藝術風_art_deco", 50]]],
  ["新東方風_new_oriental", [["新東方風_new_oriental", 50]]],
  ["人文風_humanistic", [["人文風_humanistic", 50]]],
  ["日式禪風_japanese", [["日式風格_japanese", 25], ["侘寂風_wabi_sabi", 25]]],
  ["地中海風_mediterranean", [["地中海風_mediterranean", 50]]],
  ["法式風格_french", [["法式風格_french", 50]]],
  ["前衛風_avant_garde", [["前衛風_avant_garde", 50]]],
  ["鄉村風_country", [["鄉村風_country", 50]]],
  ["美式風格_american", [["美式風_american", 50]]],
  ["度假別墅風_resort_villa", [["休閒villa風_resort_villa", 50]]],
  ["藝術混搭風_artistic_eclectic", [["混搭風_artistic_eclectic", 50]]],
  ["復古風_retro", [["復古風_retro", 50]]],
];

if (existsSync(targetRoot) && readdirSync(targetRoot).length) {
  throw new Error(`Target already exists and is not empty: ${targetRoot}`);
}
mkdirSync(targetRoot, { recursive: true });

const manifest = [];
for (const [targetName, sources] of plan) {
  const targetFolder = join(targetRoot, targetName);
  mkdirSync(targetFolder, { recursive: true });
  let written = 0;
  for (const [sourceName, count] of sources) {
    const sourceFolder = join(sourceRoot, sourceName);
    const files = readdirSync(sourceFolder)
      .filter((name) => /\.(?:png|jpe?g|webp)$/i.test(name))
      .sort((a, b) => a.localeCompare(b, "zh-Hant"))
      .slice(0, count);
    if (files.length !== count) throw new Error(`${sourceName}: expected ${count}, found ${files.length}`);
    for (const file of files) {
      written += 1;
      const targetFile = `${String(written).padStart(2, "0")}_${sourceName.replace(/[^a-z0-9_]+/gi, "-")}_${basename(file)}`;
      copyFileSync(join(sourceFolder, file), join(targetFolder, targetFile));
    }
  }
  if (written !== 50) throw new Error(`${targetName}: expected 50 output images, wrote ${written}`);
  manifest.push({ category: targetName, count: written, sources: Object.fromEntries(sources) });
}

writeFileSync(join(targetRoot, "library-manifest.json"), JSON.stringify({
  schema_version: "stylematch.reference-library.taiwan20.v1",
  category_count: plan.length,
  images_per_category: 50,
  total_images: plan.length * 50,
  categories: manifest,
  tags: {
    element: { light_luxury: ["modern", "french", "european_classic", "art_deco"] },
    context: { boutique_hotel: ["modern", "japanese", "art_deco"], loft: ["industrial"] },
  },
}, null, 2), "utf8");

console.log(`Taiwan-20 library built: ${plan.length} categories, ${plan.length * 50} images`);
