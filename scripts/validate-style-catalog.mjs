import assert from "node:assert/strict";
import { STYLE_CATALOG, STYLE_KEYS, STYLE_LABELS, getStyleById, normalizeStyleId } from "../src/data/styleCatalog.js";
import { styleCatalogDocument } from "../src/lib/styleCatalogSchema.js";

assert.equal(styleCatalogDocument.styles.length, 20);
assert.equal(STYLE_KEYS.length, 20);
assert.equal(Object.keys(STYLE_LABELS).length, 20);
assert.equal(normalizeStyleId("light_luxury"), "light_luxury");
assert.equal(normalizeStyleId("chinese_classic"), "new_oriental");
assert.equal(normalizeStyleId("boutique_hotel"), "modern");
assert.equal(normalizeStyleId("wabi_sabi"), "japanese");
assert.equal(getStyleById("侘寂風").name, "日式禪風");
assert.equal(new Set(STYLE_CATALOG.map(({ id }) => id)).size, 20);
assert.equal(new Set(STYLE_CATALOG.map(({ name }) => name)).size, 20);
console.log(`style catalog validated: ${STYLE_CATALOG.length} styles (${styleCatalogDocument.schema_version})`);
