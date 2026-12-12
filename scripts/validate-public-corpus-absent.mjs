import { lstatSync } from "node:fs";

const target = process.argv[2];
if (target !== "public" && target !== "dist") {
  throw new Error("Expected public or dist as the build check target.");
}

const corpus = new URL(`../${target}/tigi-corpus`, import.meta.url);
let found;
try {
  found = lstatSync(corpus, { throwIfNoEntry: false });
} catch (error) {
  throw new Error(`Could not verify ${target}/tigi-corpus is absent.`, { cause: error });
}
if (found) {
  throw new Error(`Refusing public build: ${target}/tigi-corpus must not be present.`);
}
console.log(`Checked: ${target}/tigi-corpus is absent.`);
