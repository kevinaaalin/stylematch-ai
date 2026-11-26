import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = posix.normalize(join(dirname(fileURLToPath(import.meta.url)), "..").replace(/\\/g, "/"));

export const PAGE_SHELL_LOC_CEILING = 350;
export const LEAF_LOC_CEILING = 450;
export const TARGET_PAGES = new Set([
  "src/pages/AdminOutputs.jsx",
  "src/pages/AdminPoints.jsx",
  "src/pages/AIGenerate.jsx",
]);
export const MODULAR_DOMAINS = ["admin-outputs", "admin-points", "ai-generate"];
export const MANIFEST_REL_PATH = "src/data/styleTestImageManifest.js";
export const EXPECTED_MANIFEST_SHA256 = "16c3701e3fe1375688ab11ba8a7bdd4a49c9809eec90c66ed7d64324d1c50e2c";

const DOMAIN_SUBDIR_RE = new RegExp(`^src/(?:hooks|components)/(?:${MODULAR_DOMAINS.join("|")})/`);
const PURE_HELPER_FOR_HOOKS = new Set([
  "src/components/admin-outputs/outputFormatters.js",
  "src/components/admin-points/adminPointsFormatters.js",
  "src/components/ai-generate/aiGeneratePresets.js",
]);
const ALLOWED_EXTENSIONS = [
  "", ".js", ".jsx", ".mjs", ".ts", ".tsx",
  "/index.js", "/index.jsx", "/index.mjs", "/index.ts", "/index.tsx",
];

export function countLines(source) {
  if (!source) return 0;
  const lines = source.split("\n");
  return source.endsWith("\n") ? lines.length - 1 : lines.length;
}

export function sha256Hex(content) {
  return createHash("sha256").update(String(content ?? ""), "utf8").digest("hex");
}

function normalizeRelPath(relPath) {
  return posix.normalize(String(relPath).replace(/\\/g, "/")).replace(/^\.\//, "");
}

export function stripJsComments(source) {
  let out = "";
  for (let i = 0; i < source.length; ) {
    const ch = source[i], next = source[i + 1];
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch;
      out += ch;
      i += 1;
      while (i < source.length) {
        const c = source[i];
        out += c;
        if (c === "\\" && i + 1 < source.length) {
          out += source[i + 1];
          i += 2;
          continue;
        }
        i += 1;
        if (c === q) break;
      }
      continue;
    }
    if (ch === "/" && next === "/") {
      for (i += 2; i < source.length && source[i] !== "\n"; i += 1);
      continue;
    }
    if (ch === "/" && next === "*") {
      for (i += 2; i < source.length && !(source[i] === "*" && source[i + 1] === "/"); i += 1) {
        if (source[i] === "\n") out += "\n";
      }
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

export function extractModuleSpecifiers(strippedSource) {
  const specifiers = [];
  const patterns = [
    /\b(?:import|export)\s+(?:[^"'`]*?\s+from\s+)?["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const re of patterns) {
    let match;
    while ((match = re.exec(strippedSource)) !== null) specifiers.push(match[1]);
  }
  return specifiers;
}

function resolveImportTarget(fromRelPath, specifier, files) {
  let base = null;
  if (specifier.startsWith("@/")) base = normalizeRelPath(`src/${specifier.slice(2)}`);
  else if (specifier.startsWith(".")) base = normalizeRelPath(posix.join(posix.dirname(normalizeRelPath(fromRelPath)), specifier));
  if (!base) return null;
  for (const ext of ALLOWED_EXTENSIONS) {
    const candidate = `${base}${ext}`;
    if (!files || files.has(candidate)) return candidate;
  }
  return base;
}

function classifyLayer(relPath) {
  const p = normalizeRelPath(relPath);
  if (p.startsWith("src/contracts/") || p.startsWith("src/api/")) return "api-contracts";
  if (p.startsWith("src/hooks/")) return "hooks";
  if (p.startsWith("src/components/")) return "components";
  if (p.startsWith("src/pages/")) return "pages";
  if (p === "src/utils" || p.startsWith("src/utils/") || p.startsWith("src/lib/") || p.startsWith("src/data/")) return "shared-lib";
  return "app-entry";
}

function checkDagEdgeAllowed(fromPath, fromLayer, targetPath, targetLayer) {
  if (fromLayer === "api-contracts" && ["hooks", "components", "pages", "app-entry"].includes(targetLayer)) {
    return `${fromLayer} (${fromPath}) must not import ${targetLayer} (${targetPath})`;
  }
  if (fromLayer === "hooks") {
    if (["pages", "app-entry"].includes(targetLayer)) return `${fromLayer} (${fromPath}) must not import ${targetLayer} (${targetPath})`;
    if (targetLayer === "components" && !PURE_HELPER_FOR_HOOKS.has(targetPath)) return `${fromLayer} (${fromPath}) must not import UI component ${targetPath}`;
  }
  if (fromLayer === "components") {
    if (["pages", "app-entry"].includes(targetLayer)) return `${fromLayer} (${fromPath}) must not import ${targetLayer} (${targetPath})`;
    if (DOMAIN_SUBDIR_RE.test(fromPath) && (targetLayer === "hooks" || targetPath.startsWith("src/api/"))) {
      return `modular component (${fromPath}) must stay pure and must not import ${targetPath}`;
    }
  }
  if (fromLayer === "pages" && targetLayer === "app-entry") {
    return `${fromLayer} (${fromPath}) must not import ${targetLayer} (${targetPath})`;
  }
  return null;
}

function detectCycles(adjacency) {
  const color = new Map(), stack = [], cycles = [], seen = new Set();
  function dfs(node) {
    color.set(node, 1);
    stack.push(node);
    for (const next of adjacency.get(node) || []) {
      const state = color.get(next) || 0;
      if (state === 1) {
        const cyclePath = [...stack.slice(stack.indexOf(next)), next];
        const sig = cyclePath.join(" -> ");
        if (!seen.has(sig)) { seen.add(sig); cycles.push(cyclePath); }
      } else if (state === 0 && adjacency.has(next)) {
        dfs(next);
      }
    }
    stack.pop();
    color.set(node, 2);
  }
  for (const node of [...adjacency.keys()].sort()) if ((color.get(node) || 0) === 0) dfs(node);
  return cycles;
}

/** Scan `<IconTooltipButton ...>` opening tags for top-level `title=` and missing `label=`. */
function findIconTooltipTagErrors(strippedSource, relPath) {
  const errors = [];
  const tagRe = /<IconTooltipButton(?=\s|\/|>)/g;
  for (let match; (match = tagRe.exec(strippedSource)) !== null; ) {
    let i = match.index + match[0].length, braceDepth = 0, quote = null, topLevelProps = "";
    while (i < strippedSource.length) {
      const ch = strippedSource[i];
      if (quote) {
        if (braceDepth === 0) topLevelProps += ch;
        if (ch === "\\" && i + 1 < strippedSource.length) { i += 2; continue; }
        if (ch === quote) quote = null;
        i += 1;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") { quote = ch; if (braceDepth === 0) topLevelProps += ch; }
      else if (ch === "{") { braceDepth += 1; if (braceDepth === 1) topLevelProps += "{"; }
      else if (ch === "}") { if (braceDepth === 1) topLevelProps += "}"; braceDepth = Math.max(0, braceDepth - 1); }
      else if (braceDepth === 0) {
        if (ch === ">" || (ch === "/" && strippedSource[i + 1] === ">")) break;
        topLevelProps += ch;
      }
      i += 1;
    }
    if (/(?:^|\s)title\s*=/.test(topLevelProps)) {
      errors.push({ code: "ICON_TOOLTIP_NATIVE_TITLE", file: relPath, message: `${relPath}: <IconTooltipButton> must never set native title attribute` });
    }
    if (!/(?:^|\s)label\s*=/.test(topLevelProps) && !/\{\s*\.\.\./.test(topLevelProps)) {
      errors.push({ code: "ICON_TOOLTIP_NATIVE_TITLE", file: relPath, message: `${relPath}: <IconTooltipButton> must specify an accessible label prop` });
    }
  }
  return errors;
}

export function analyzeFrontendBoundaries(filesInput, options = {}) {
  const strict = Boolean(options.strict);
  const files = new Map();
  const entries = filesInput instanceof Map ? filesInput.entries() : Object.entries(filesInput);
  for (const [rawPath, content] of entries) {
    files.set(normalizeRelPath(rawPath), String(content ?? ""));
  }

  const violations = [];
  const adjacency = new Map();
  const pageShellTelemetry = {};
  let edgeCount = 0;

  for (const [relPath, source] of [...files.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const layer = classifyLayer(relPath);
    const stripped = stripJsComments(source);
    const specifiers = extractModuleSpecifiers(stripped);
    const resolvedTargets = [];

    for (const spec of specifiers) {
      const target = resolveImportTarget(relPath, spec, files);
      if (!target) continue;
      resolvedTargets.push(target);
      edgeCount += 1;
      const dagErr = checkDagEdgeAllowed(relPath, layer, target, classifyLayer(target));
      if (dagErr) violations.push({ code: "FRONTEND_DAG_VIOLATION", file: relPath, target, message: dagErr });
    }

    if (["api-contracts", "hooks", "components", "pages"].includes(layer)) {
      adjacency.set(relPath, resolvedTargets);
    }

    const loc = countLines(source);
    const isModularLeaf = relPath.startsWith("src/contracts/") || relPath.startsWith("src/api/") || DOMAIN_SUBDIR_RE.test(relPath);
    if (isModularLeaf && loc > LEAF_LOC_CEILING) {
      violations.push({
        code: "LEAF_MODULE_LOC_EXCEEDED",
        file: relPath,
        loc,
        ceiling: LEAF_LOC_CEILING,
        message: `${relPath} has ${loc} LOC, exceeding leaf ceiling of ${LEAF_LOC_CEILING} LOC`,
      });
    }

    const hasMigratedImport = resolvedTargets.some((t) => DOMAIN_SUBDIR_RE.test(t));
    if (TARGET_PAGES.has(relPath)) {
      const migrated = hasMigratedImport || loc <= PAGE_SHELL_LOC_CEILING;
      pageShellTelemetry[relPath] = { loc, migrated, status: migrated ? "enforced" : "guard_not_run_unmigrated" };
      if ((strict || migrated) && loc > PAGE_SHELL_LOC_CEILING) {
        violations.push({
          code: "PAGE_SHELL_LOC_EXCEEDED",
          file: relPath,
          loc,
          ceiling: PAGE_SHELL_LOC_CEILING,
          message: `${relPath} has ${loc} LOC, exceeding page shell ceiling of ${PAGE_SHELL_LOC_CEILING} LOC`,
        });
      }
      if ((strict || hasMigratedImport) && /(?<![.\w$])fetch\s*\(/.test(stripped)) {
        violations.push({
          code: "COMPONENT_DIRECT_FETCH",
          file: relPath,
          message: `${relPath} must not call fetch() directly once modularized; use src/api/*`,
        });
      }
    }

    if (DOMAIN_SUBDIR_RE.test(relPath) && /(?<![.\w$])fetch\s*\(/.test(stripped)) {
      violations.push({
        code: "COMPONENT_DIRECT_FETCH",
        file: relPath,
        message: `${relPath} must not call fetch() directly; route network calls through src/api/*`,
      });
    }

    violations.push(...findIconTooltipTagErrors(stripped, relPath));
  }

  for (const cyclePath of detectCycles(adjacency)) {
    violations.push({
      code: "FRONTEND_DAG_VIOLATION",
      file: cyclePath[0],
      cycle: cyclePath,
      message: `Circular frontend import detected: ${cyclePath.join(" -> ")}`,
    });
  }

  const manifestSource = options.manifestSource ?? files.get(MANIFEST_REL_PATH);
  const manifestSha256 = typeof manifestSource === "string" ? sha256Hex(manifestSource) : null;
  if (manifestSha256 && manifestSha256 !== EXPECTED_MANIFEST_SHA256) {
    violations.push({
      code: "MANIFEST_CHECKSUM_DRIFT",
      file: MANIFEST_REL_PATH,
      actual: manifestSha256,
      expected: EXPECTED_MANIFEST_SHA256,
      message: `${MANIFEST_REL_PATH} SHA-256 drifted (${manifestSha256}); never run npm run build`,
    });
  }

  return {
    ok: violations.length === 0,
    violations,
    telemetry: {
      strict,
      scannedFiles: files.size,
      edgeCount,
      manifestSha256,
      pageShellTelemetry,
    },
  };
}

export function loadFrontendSourceFiles(repoRoot = REPO_ROOT) {
  const files = new Map();
  function walk(absDir) {
    if (!existsSync(absDir)) return;
    for (const entry of readdirSync(absDir, { withFileTypes: true })) {
      const abs = join(absDir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === "dist") continue;
        walk(abs);
      } else if (entry.isFile() && /\.(?:js|jsx|mjs|ts|tsx)$/.test(entry.name)) {
        const rel = normalizeRelPath(abs.slice(repoRoot.length + 1));
        files.set(rel, readFileSync(abs, "utf8"));
      }
    }
  }
  walk(join(repoRoot, "src"));
  return files;
}

// --- Real Repository Guard ---

test("real repo: frontend DAG, leaf LOC, IconTooltipButton rules, and manifest SHA-256 pass", (t) => {
  const strict = process.env.STYLEMATCH_FRONTEND_ARCH_STRICT === "1";
  const files = loadFrontendSourceFiles(REPO_ROOT);
  const report = analyzeFrontendBoundaries(files, { strict });
  t.diagnostic(
    `telemetry: scanned=${report.telemetry.scannedFiles}, edges=${report.telemetry.edgeCount}, strict=${strict}, ` +
      `pages=${JSON.stringify(report.telemetry.pageShellTelemetry)}`,
  );
  assert.equal(
    report.ok,
    true,
    `Frontend architecture boundary violations:\n${report.violations.map((v) => `[${v.code}] ${v.message}`).join("\n")}`,
  );
  assert.equal(report.telemetry.manifestSha256, EXPECTED_MANIFEST_SHA256);
});

// --- Positive & Negative Self-Tests ---

test("positive self-test: 4-layer DAG, clean IconTooltipButton, within LOC, exact manifest passes", () => {
  const files = {
    "src/contracts/frontendOutcomeContracts.js": "export const ok = true;\n",
    "src/api/demoApi.js": `import { ok } from "../contracts/frontendOutcomeContracts.js"; export const load = () => ok;\n`,
    "src/components/admin-outputs/outputFormatters.js": `export const fmt = (v) => String(v);\n`,
    "src/hooks/admin-outputs/useDemo.js": `import { load } from "@/api/demoApi.js"; import { fmt } from "@/components/admin-outputs/outputFormatters.js"; export const useDemo = () => fmt(load());\n`,
    "src/components/admin-outputs/DemoPanel.jsx": `import IconTooltipButton from "@/components/IconTooltipButton"; import { fmt } from "./outputFormatters"; export function DemoPanel() { return <IconTooltipButton label="重新整理" icon={<RefreshCw title="inner" />} />; }\n`,
    "src/pages/AdminOutputs.jsx": `import { useDemo } from "@/hooks/admin-outputs/useDemo"; import { DemoPanel } from "@/components/admin-outputs/DemoPanel"; export default function AdminOutputs() { return <DemoPanel v={useDemo()} />; }\n`,
  };
  const report = analyzeFrontendBoundaries(files, {
    strict: true,
    manifestSource: readFileSync(join(REPO_ROOT, MANIFEST_REL_PATH), "utf8"),
  });
  assert.equal(report.ok, true, JSON.stringify(report.violations));
});

test("negative self-test 1: catches DAG inversion and circular dependency (FRONTEND_DAG_VIOLATION)", () => {
  const report = analyzeFrontendBoundaries({
    "src/api/badApi.js": `import { useBad } from "@/hooks/admin-outputs/useBad.js"; export const x = useBad;\n`,
    "src/hooks/admin-outputs/useBad.js": `import { BadComp } from "@/components/admin-outputs/BadComp.jsx"; export const useBad = () => BadComp;\n`,
    "src/components/admin-outputs/BadComp.jsx": `import AdminOutputs from "@/pages/AdminOutputs.jsx"; export const BadComp = AdminOutputs;\n`,
    "src/pages/AdminOutputs.jsx": `import { x } from "@/api/badApi.js"; export default x;\n`,
  });
  const dagViolations = report.violations.filter((v) => v.code === "FRONTEND_DAG_VIOLATION");
  assert.ok(dagViolations.some((v) => v.file === "src/api/badApi.js"));
  assert.ok(dagViolations.some((v) => v.file === "src/hooks/admin-outputs/useBad.js"));
  assert.ok(dagViolations.some((v) => v.file === "src/components/admin-outputs/BadComp.jsx"));
  assert.ok(dagViolations.some((v) => Array.isArray(v.cycle)));
});

test("negative self-test 2: catches direct fetch() in modular components, hooks, and strict pages (COMPONENT_DIRECT_FETCH)", () => {
  const report = analyzeFrontendBoundaries({
    "src/components/ai-generate/LeakyPanel.jsx": `export function Leaky() { return fetch("/api/v1/ai/health"); }\n`,
    "src/hooks/admin-points/useLeaky.js": `export function useLeaky() { return fetch("/api/v1/admin/members"); }\n`,
    "src/pages/AIGenerate.jsx": `export default function AIGenerate() { fetch("/api/v1/ai/health"); return null; }\n`,
  }, { strict: true });
  const hits = report.violations.filter((v) => v.code === "COMPONENT_DIRECT_FETCH");
  assert.equal(hits.length, 3);
});

test("negative self-test 3: catches native title= or missing label on <IconTooltipButton> (ICON_TOOLTIP_NATIVE_TITLE)", () => {
  const report = analyzeFrontendBoundaries({
    "src/components/admin-outputs/BadButtons.jsx": `
      export function BadButtons() {
        return <>
          <IconTooltipButton title="原生提示" label="儲存" />
          <IconTooltipButton variant="ghost" />
        </>;
      }
    `,
  });
  const titleViolations = report.violations.filter((v) => v.code === "ICON_TOOLTIP_NATIVE_TITLE");
  assert.equal(titleViolations.length, 2);
});

test("negative self-test 4: catches leaf LOC > 450 and strict/migrated page LOC > 350", () => {
  const over360 = Array.from({ length: 360 }, (_, i) => `const a${i} = ${i};`).join("\n") + "\n";
  const over460 = Array.from({ length: 460 }, (_, i) => `export const b${i} = ${i};`).join("\n") + "\n";
  const report = analyzeFrontendBoundaries({
    "src/api/bloatedApi.js": over460,
    "src/pages/AdminPoints.jsx": `import { x } from "@/hooks/admin-points/useConsole";\n${over360}`,
  }, { strict: true });
  assert.ok(report.violations.some((v) => v.code === "LEAF_MODULE_LOC_EXCEEDED" && v.file === "src/api/bloatedApi.js"));
  assert.ok(report.violations.some((v) => v.code === "PAGE_SHELL_LOC_EXCEEDED" && v.file === "src/pages/AdminPoints.jsx"));
});

test("negative self-test 5: catches styleTestImageManifest.js SHA-256 drift (MANIFEST_CHECKSUM_DRIFT)", () => {
  const report = analyzeFrontendBoundaries({}, { manifestSource: "export const STYLES = []; // mutated\n" });
  assert.equal(report.ok, false);
  assert.ok(report.violations.some((v) => v.code === "MANIFEST_CHECKSUM_DRIFT"));
});
