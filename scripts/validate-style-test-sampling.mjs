import assert from "node:assert/strict";
import { styleTestImages } from "../src/data/styleTestImageManifest.js";
import { createStyleTestQuestionSet } from "../src/lib/styleTestSampling.js";

for (const extraGroup of ["A", "B"]) {
  const questions = createStyleTestQuestionSet(styleTestImages, { extraGroup, random: () => 0.25 });
  assert.equal(questions.length, 30);
  assert.equal(new Set(questions.map((item) => item.id)).size, 30);
  const counts = Object.fromEntries(styleTestImages.map((item) => [item.primary_style, 0]));
  questions.forEach((item) => { counts[item.primary_style] += 1; });
  const expectedExtraIds = new Set((extraGroup === "A" ? styleTestImages.slice(0, 10) : styleTestImages.slice(10)).map((item) => item.primary_style));
  Object.entries(counts).forEach(([styleId, count]) => assert.equal(count, expectedExtraIds.has(styleId) ? 2 : 1));
  for (const styleId of expectedExtraIds) {
    const pair = questions.filter((item) => item.primary_style === styleId);
    assert.equal(pair.length, 2);
    assert.notEqual(pair[0].src, pair[1].src);
  }
}

console.log("30-question A/B alternating style sampling: PASS");
