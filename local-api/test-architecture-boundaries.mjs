import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

export const FACADE_LOC_CEILING = 500;
export const LEAF_LOC_CEILING = 1000;
export const SERVER_FINAL_LOC_LIMIT = 500;

export const LEGACY_VGPU_SHIM_ALLOWLIST = new Set([
  "server.mjs",
  "videomcp-adapter.mjs",
  "vgpumcp-txt2img-provider.mjs",
]);

export const LEGACY_LEDGER_ALLOWLIST = new Set([
  "points-ledger.mjs",
]);

const PROTECTED_LEDGER_TABLES = [
  "user_point_wallets",
  "user_point_transactions",
  "usage_cost_records",
  "point_grant_expiries",
];

const VGPU_IMPORT_PATTERN = /(?:^|\/)(?:vgpumcp(?:-client|-txt2img-provider)?|videomcp(?:-stdio|-adapter)?)(?:\.mjs)?(?:$|\/)/i;
const VGPU_TRANSPORT_REF_PATTERN = /\b(?:dav\.sock|video_warm_renew|video_warm_stop|vgpumcp-client|videomcp-stdio)\b|dav\.sock/;
const LEDGER_MUTATION_PATTERN = new RegExp(
  `\\b(?:INSERT\\s+(?:OR\\s+\\w+\\s+)?INTO|UPDATE|DELETE\\s+FROM)\\s+[\\x60"\\[]?(?:${PROTECTED_LEDGER_TABLES.join("|")})\\b`,
  "i",
);

/**
 * Count lines matching `wc -l` semantics (trailing newline does not add an empty line).
 */
export function countLines(source) {
  if (!source) return 0;
  const lines = source.split("\n");
  return source.endsWith("\n") ? lines.length - 1 : lines.length;
}

/**
 * Strip `//` line comments and `/* ... *\/` block comments while preserving string/template literals.
 */
export function stripJsComments(source) {
  let out = "";
  let i = 0;
  const len = source.length;
  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < len) {
        const c = source[i];
        out += c;
        if (c === "\\" && i + 1 < len) {
          out += source[i + 1];
          i += 2;
          continue;
        }
        if (c === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && source[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") out += "\n";
        i += 1;
      }
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * Extract ESM static import/export-from and static-literal dynamic import specifiers.
 */
export function extractModuleSpecifiers(strippedSource) {
  const specifiers = [];
  const patterns = [
    /\b(?:import|export)\s+(?:[^"'`]*?\s+from\s+)?["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const re of patterns) {
    let match;
    while ((match = re.exec(strippedSource)) !== null) {
      specifiers.push(match[1]);
    }
  }
  return specifiers;
}

function normalizeRelPath(relPath) {
  return posix.normalize(relPath.replace(/\\/g, "/")).replace(/^\.\//, "");
}

function resolveImportTarget(fromRelPath, specifier) {
  if (!specifier.startsWith(".")) return null;
  const baseDir = posix.dirname(normalizeRelPath(fromRelPath));
  return normalizeRelPath(posix.join(baseDir, specifier));
}

function classifyLayer(relPath) {
  const p = normalizeRelPath(relPath);
  if (p === "server.mjs") return "root";
  if (p.startsWith("modules/auth/")) return "auth";
  if (p.startsWith("modules/ledger/")) return "ledger";
  if (p.startsWith("modules/media/")) return "media";
  if (p.startsWith("modules/vgpu-gateway/")) return "vgpu-gateway";
  if (p.startsWith("modules/pipelines/")) return "pipelines";
  if (p.startsWith("modules/outputs/")) return "outputs";
  if (p.startsWith("modules/governance/")) return "governance";
  if (p.startsWith("modules/routes/")) return "routes";
  if (p.startsWith("modules/")) return "modules-other";
  return "legacy-root";
}

function isFacadeFile(relPath) {
  const p = normalizeRelPath(relPath);
  return (
    p === "modules/vgpu-gateway/index.mjs" ||
    p === "modules/pipelines/job-runner.mjs" ||
    p.startsWith("modules/routes/") ||
    /-facade\.mjs$/.test(p)
  );
}

const FORBIDDEN_LAYER_TARGETS = {
  "vgpu-gateway": new Set(["pipelines", "ledger", "auth", "outputs", "media", "routes", "governance", "root"]),
  pipelines: new Set(["outputs", "routes", "governance", "root"]),
  auth: new Set(["ledger", "media", "vgpu-gateway", "pipelines", "outputs", "routes", "governance", "root"]),
  ledger: new Set(["vgpu-gateway", "pipelines", "media", "outputs", "routes", "governance", "root"]),
  media: new Set(["vgpu-gateway", "pipelines", "ledger", "outputs", "routes", "governance", "root"]),
  outputs: new Set(["pipelines", "vgpu-gateway", "routes", "governance", "root"]),
  governance: new Set(["routes", "root", "pipelines", "vgpu-gateway"]),
  routes: new Set(["root"]),
};

function checkLayerEdgeAllowed(fromPath, fromLayer, targetPath, targetLayer) {
  if (fromLayer === "legacy-root") return null;

  if (targetPath === "server.mjs" && fromLayer !== "root") {
    return `${fromLayer} (${fromPath}) must not import server.mjs`;
  }

  const forbidden = FORBIDDEN_LAYER_TARGETS[fromLayer];
  if (forbidden && forbidden.has(targetLayer)) {
    return `${fromLayer} (${fromPath}) must not import ${targetLayer} (${targetPath})`;
  }

  if (fromLayer === "pipelines" && targetLayer === "vgpu-gateway" && targetPath !== "modules/vgpu-gateway/index.mjs") {
    return `pipelines (${fromPath}) must import modules/vgpu-gateway/index.mjs, not internal file ${targetPath}`;
  }

  if (fromLayer === "routes") {
    if (targetLayer === "vgpu-gateway" && targetPath !== "modules/vgpu-gateway/index.mjs") {
      return `routes (${fromPath}) must not import internal vgpu-gateway file ${targetPath}`;
    }
    if (targetLayer === "pipelines" && targetPath !== "modules/pipelines/job-runner.mjs") {
      return `routes (${fromPath}) must dispatch via modules/pipelines/job-runner.mjs, not ${targetPath}`;
    }
  }

  return null;
}

function detectCycles(adjacency) {
  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const color = new Map();
  const stack = [];
  const cycles = [];
  const seenSignatures = new Set();

  function dfs(node) {
    color.set(node, GRAY);
    stack.push(node);
    const neighbors = adjacency.get(node) || [];
    for (const next of neighbors) {
      const state = color.get(next) ?? WHITE;
      if (state === GRAY) {
        const startIdx = stack.indexOf(next);
        const cyclePath = [...stack.slice(startIdx), next];
        const sig = cyclePath.join(" -> ");
        if (!seenSignatures.has(sig)) {
          seenSignatures.add(sig);
          cycles.push(cyclePath);
        }
      } else if (state === WHITE && adjacency.has(next)) {
        dfs(next);
      }
    }
    stack.pop();
    color.set(node, BLACK);
  }

  for (const node of [...adjacency.keys()].sort()) {
    if ((color.get(node) ?? WHITE) === WHITE) {
      dfs(node);
    }
  }
  return cycles;
}

/**
 * Pure static analyzer for IDEF0 / GRAFCET architecture boundaries.
 * @param {Record<string, string> | Map<string, string>} filesInput - Map of local-api-relative `.mjs` paths to file contents.
 * @param {{ strictFinal?: boolean }} [options]
 */
export function analyzeArchitectureBoundaries(filesInput, options = {}) {
  const strictFinal = Boolean(options.strictFinal);
  const files = new Map();
  const entries = filesInput instanceof Map ? filesInput.entries() : Object.entries(filesInput);
  for (const [rawPath, content] of entries) {
    files.set(normalizeRelPath(rawPath), String(content ?? ""));
  }

  const violations = [];
  const adjacency = new Map();
  const moduleFiles = [];
  let hasRoutesDir = false;
  let serverLoc = null;
  let edgeCount = 0;

  for (const [relPath, source] of [...files.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const layer = classifyLayer(relPath);
    if (relPath === "server.mjs") {
      serverLoc = countLines(source);
    }
    if (relPath.startsWith("modules/")) {
      moduleFiles.push(relPath);
      if (relPath.startsWith("modules/routes/")) hasRoutesDir = true;
    }

    const stripped = stripJsComments(source);
    const specifiers = extractModuleSpecifiers(stripped);
    const resolvedTargets = [];

    for (const spec of specifiers) {
      const target = resolveImportTarget(relPath, spec);
      if (target) {
        resolvedTargets.push(target);
        edgeCount += 1;
        const targetLayer = classifyLayer(target);
        const dagError = checkLayerEdgeAllowed(relPath, layer, target, targetLayer);
        if (dagError) {
          violations.push({
            code: "ARCH_DAG_VIOLATION",
            file: relPath,
            target,
            message: dagError,
          });
        }
      }

      // Single VGPU transport boundary check on imports:
      // - Always enforced on all files under `modules/` outside `modules/vgpu-gateway/`.
      // - Enforced on root files when `STYLEMATCH_ARCH_STRICT_FINAL=1` (legacy shims allowlisted until Slice 4).
      const isVgpuModule = layer === "vgpu-gateway";
      const isModuleFile = relPath.startsWith("modules/");
      const isAllowedLegacyVgpu = !strictFinal && LEGACY_VGPU_SHIM_ALLOWLIST.has(relPath);
      const enforceVgpuImport = !isVgpuModule && (isModuleFile || strictFinal) && !isAllowedLegacyVgpu;
      if (enforceVgpuImport && VGPU_IMPORT_PATTERN.test(spec)) {
        violations.push({
          code: "ARCH_VGPU_TRANSPORT_LEAK",
          file: relPath,
          specifier: spec,
          message: `${relPath} must not import VGPU transport module "${spec}" outside modules/vgpu-gateway/`,
        });
      }
    }

    if (relPath.startsWith("modules/") || relPath === "server.mjs") {
      adjacency.set(relPath, resolvedTargets);
    }

    // Single VGPU transport boundary check on code references (dav.sock, video_warm_renew, video_warm_stop, etc.)
    // Only root shims `server.mjs`, `videomcp-adapter.mjs`, `vgpumcp-txt2img-provider.mjs` are allowlisted until Slice 4.
    const isVgpuModule = layer === "vgpu-gateway";
    const isAllowedLegacyVgpu = !strictFinal && LEGACY_VGPU_SHIM_ALLOWLIST.has(relPath);
    if (!isVgpuModule && !isAllowedLegacyVgpu && VGPU_TRANSPORT_REF_PATTERN.test(stripped)) {
      const hit = stripped.match(VGPU_TRANSPORT_REF_PATTERN)?.[0] || "vgpu-transport";
      violations.push({
        code: "ARCH_VGPU_TRANSPORT_LEAK",
        file: relPath,
        detail: hit,
        message: `${relPath} references VGPU transport primitive "${hit}" outside modules/vgpu-gateway/`,
      });
    }

    // Single SQLite ledger mutation boundary check
    const isLedgerModule = layer === "ledger";
    const isLegacyLedger = LEGACY_LEDGER_ALLOWLIST.has(relPath);
    if (!isLedgerModule && !isLegacyLedger && LEDGER_MUTATION_PATTERN.test(stripped)) {
      const hit = stripped.match(LEDGER_MUTATION_PATTERN)?.[0] || "ledger SQL write";
      violations.push({
        code: "ARCH_LEDGER_MUTATION_LEAK",
        file: relPath,
        detail: hit,
        message: `${relPath} mutates protected ledger table outside modules/ledger/ (${hit})`,
      });
    }

    // LOC ceiling checks for extracted modules
    if (relPath.startsWith("modules/")) {
      const loc = countLines(source);
      const ceiling = isFacadeFile(relPath) ? FACADE_LOC_CEILING : LEAF_LOC_CEILING;
      if (loc > ceiling) {
        violations.push({
          code: "ARCH_LOC_CEILING_EXCEEDED",
          file: relPath,
          loc,
          ceiling,
          message: `${relPath} has ${loc} LOC, exceeding ceiling of ${ceiling} LOC`,
        });
      }
    }
  }

  // Acyclic DAG check
  const cycles = detectCycles(adjacency);
  for (const cyclePath of cycles) {
    violations.push({
      code: "ARCH_DAG_VIOLATION",
      file: cyclePath[0],
      cycle: cyclePath,
      message: `Circular dependency detected: ${cyclePath.join(" -> ")}`,
    });
  }

  // Strict final checks (Slice 3+ / Slice 4)
  if (strictFinal) {
    for (const shim of ["videomcp-adapter.mjs", "vgpumcp-txt2img-provider.mjs"]) {
      if (files.has(shim)) {
        violations.push({
          code: "ARCH_VGPU_TRANSPORT_LEAK",
          file: shim,
          message: `Legacy VGPU shim ${shim} must be retired when STYLEMATCH_ARCH_STRICT_FINAL=1`,
        });
      }
    }
  }

  if ((strictFinal || hasRoutesDir) && serverLoc !== null && serverLoc >= SERVER_FINAL_LOC_LIMIT) {
    violations.push({
      code: "ARCH_LOC_CEILING_EXCEEDED",
      file: "server.mjs",
      loc: serverLoc,
      ceiling: SERVER_FINAL_LOC_LIMIT - 1,
      message: `server.mjs has ${serverLoc} LOC, must be < ${SERVER_FINAL_LOC_LIMIT} LOC once routes exist or STYLEMATCH_ARCH_STRICT_FINAL=1`,
    });
  }

  return {
    ok: violations.length === 0,
    violations,
    telemetry: {
      serverLoc,
      moduleCount: moduleFiles.length,
      edgeCount,
      hasRoutesDir,
      strictFinal,
    },
  };
}

function collectFilesRecursive(dirAbs, baseAbs, out) {
  if (!existsSync(dirAbs)) return;
  for (const entry of readdirSync(dirAbs, { withFileTypes: true })) {
    const abs = join(dirAbs, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "__pycache__" || entry.name === "data") continue;
      collectFilesRecursive(abs, baseAbs, out);
    } else if (entry.isFile() && entry.name.endsWith(".mjs")) {
      const rel = abs.slice(baseAbs.length + 1).replace(/\\/g, "/");
      out.set(rel, readFileSync(abs, "utf8"));
    }
  }
}

export function loadLocalApiRuntimeFiles(localApiDir = __dirname) {
  const files = new Map();
  if (existsSync(localApiDir)) {
    for (const entry of readdirSync(localApiDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".mjs")) continue;
      if (entry.name.startsWith("test-") || entry.name.endsWith(".test.mjs")) continue;
      files.set(entry.name, readFileSync(join(localApiDir, entry.name), "utf8"));
    }
  }
  collectFilesRecursive(join(localApiDir, "modules"), localApiDir, files);
  return files;
}

// --- Real Repository Guard ---

test("real repo: local-api modules and runtime obey DAG, VGPU boundary, ledger boundary, and LOC ceilings", (t) => {
  const strictFinal = process.env.STYLEMATCH_ARCH_STRICT_FINAL === "1";
  const files = loadLocalApiRuntimeFiles(__dirname);
  const report = analyzeArchitectureBoundaries(files, { strictFinal });

  t.diagnostic(
    `telemetry: server.mjs=${report.telemetry.serverLoc} LOC, modules=${report.telemetry.moduleCount}, ` +
      `edges=${report.telemetry.edgeCount}, hasRoutesDir=${report.telemetry.hasRoutesDir}, strictFinal=${report.telemetry.strictFinal}`,
  );
  assert.equal(
    report.ok,
    true,
    `Architecture boundary violations found:\n${report.violations.map((v) => `[${v.code}] ${v.message}`).join("\n")}`,
  );
});

// --- Positive & Negative Self-Tests ---

test("positive self-test: valid DAG across A1->A2/A3->A5->A6 and A4->A5 passes with 0 violations", () => {
  const report = analyzeArchitectureBoundaries({
    "server.mjs": `
      import { createRoutes } from "./modules/routes/ai-generation-routes.mjs";
      console.log(createRoutes);
    `,
    "modules/auth/auth-facade.mjs": `export function getAuthUser() {}`,
    "modules/ledger/ledger-facade.mjs": `
      import { getAuthUser } from "../auth/auth-facade.mjs";
      export function holdPoints() { return getAuthUser; }
    `,
    "modules/ledger/billing-settlement.mjs": `
      export function debit(db) { db.prepare("UPDATE user_point_wallets SET balance = balance - 1").run(); }
    `,
    "modules/media/media-facade.mjs": `
      import { getAuthUser } from "../auth/auth-facade.mjs";
      export function prep() { return getAuthUser; }
    `,
    "modules/vgpu-gateway/index.mjs": `
      import { runTransport } from "./unified-transport.mjs";
      export function dispatch() { return runTransport(); }
    `,
    "modules/vgpu-gateway/unified-transport.mjs": `
      const sock = "/run/stylematch-ai/dav.sock";
      export function runTransport() { return sock; }
    `,
    "modules/pipelines/job-runner.mjs": `
      import { holdPoints } from "../ledger/ledger-facade.mjs";
      import { prep } from "../media/media-facade.mjs";
      import { dispatch } from "../vgpu-gateway/index.mjs";
      export function runJob() { return [holdPoints, prep, dispatch]; }
    `,
    "modules/outputs/outputs-facade.mjs": `
      import { getAuthUser } from "../auth/auth-facade.mjs";
      import { holdPoints } from "../ledger/ledger-facade.mjs";
      export function listOutputs() { return [getAuthUser, holdPoints]; }
    `,
    "modules/routes/ai-generation-routes.mjs": `
      import { runJob } from "../pipelines/job-runner.mjs";
      import { listOutputs } from "../outputs/outputs-facade.mjs";
      export function createRoutes() { return [runJob, listOutputs]; }
    `,
  }, { strictFinal: true });

  assert.equal(report.ok, true, JSON.stringify(report.violations));
});

test("negative self-test 1: catches circular dependency (A5 -> A4 -> A5)", () => {
  const report = analyzeArchitectureBoundaries({
    "modules/pipelines/job-runner.mjs": `
      import { dispatch } from "../vgpu-gateway/index.mjs";
      export const run = () => dispatch();
    `,
    "modules/vgpu-gateway/index.mjs": `
      import { run } from "../pipelines/job-runner.mjs";
      export const dispatch = () => run();
    `,
  });

  assert.equal(report.ok, false);
  const cycleViolation = report.violations.find((v) => v.code === "ARCH_DAG_VIOLATION" && Array.isArray(v.cycle));
  assert.ok(cycleViolation, `Expected cycle ARCH_DAG_VIOLATION, got: ${JSON.stringify(report.violations)}`);
  assert.ok(cycleViolation.cycle.includes("modules/pipelines/job-runner.mjs"));
  assert.ok(cycleViolation.cycle.includes("modules/vgpu-gateway/index.mjs"));
});

test("negative self-test 2: catches ARCH_VGPU_TRANSPORT_LEAK (dav.sock ref & videomcp-adapter import outside vgpu-gateway)", () => {
  const report = analyzeArchitectureBoundaries({
    "modules/pipelines/bad-sock.mjs": `
      const sock = "/run/stylematch-ai/dav.sock";
      export default sock;
    `,
    "modules/pipelines/bad-import.mjs": `
      import { createVideoMcpAdapter } from "../../videomcp-adapter.mjs";
      export default createVideoMcpAdapter;
    `,
    "modules/outputs/bad-warm.mjs": `
      export const tool = "video_warm_renew";
    `,
  });

  assert.equal(report.ok, false);
  const leaks = report.violations.filter((v) => v.code === "ARCH_VGPU_TRANSPORT_LEAK");
  assert.ok(leaks.some((v) => v.file === "modules/pipelines/bad-sock.mjs"));
  assert.ok(leaks.some((v) => v.file === "modules/pipelines/bad-import.mjs"));
  assert.ok(leaks.some((v) => v.file === "modules/outputs/bad-warm.mjs"));
});

test("negative self-test 3: catches ARCH_LEDGER_MUTATION_LEAK (SQL mutation outside modules/ledger/)", () => {
  const report = analyzeArchitectureBoundaries({
    "modules/outputs/bad.mjs": `
      export function tamperWallet(db, userId) {
        db.prepare("UPDATE user_point_wallets SET balance = balance + 100 WHERE user_id = ?").run(userId);
      }
    `,
    "modules/pipelines/bad-insert.mjs": `
      export function fakeGrant(db) {
        db.prepare("INSERT INTO point_grant_expiries (id) VALUES ('x')").run();
      }
    `,
  });

  assert.equal(report.ok, false);
  const ledgerLeaks = report.violations.filter((v) => v.code === "ARCH_LEDGER_MUTATION_LEAK");
  assert.equal(ledgerLeaks.length, 2);
  assert.ok(ledgerLeaks.some((v) => v.file === "modules/outputs/bad.mjs"));
  assert.ok(ledgerLeaks.some((v) => v.file === "modules/pipelines/bad-insert.mjs"));
});

test("negative self-test 4: catches ARCH_LOC_CEILING_EXCEEDED on facade (>500), leaf (>1000), and final server.mjs (>=500)", () => {
  const over500 = Array.from({ length: 505 }, (_, i) => `export const f${i} = ${i};`).join("\n") + "\n";
  const over1000 = Array.from({ length: 1005 }, (_, i) => `export const l${i} = ${i};`).join("\n") + "\n";
  const report = analyzeArchitectureBoundaries({
    "server.mjs": over500,
    "modules/vgpu-gateway/index.mjs": over500,
    "modules/pipelines/txt2img-pipeline.mjs": over1000,
    "modules/routes/ai-generation-routes.mjs": "export const ok = true;\n",
  });

  assert.equal(report.ok, false);
  const locViolations = report.violations.filter((v) => v.code === "ARCH_LOC_CEILING_EXCEEDED");
  assert.ok(locViolations.some((v) => v.file === "modules/vgpu-gateway/index.mjs" && v.loc === 505));
  assert.ok(locViolations.some((v) => v.file === "modules/pipelines/txt2img-pipeline.mjs" && v.loc === 1005));
  assert.ok(locViolations.some((v) => v.file === "server.mjs" && v.loc === 505));
});

test("negative self-test 5: catches forbidden DAG imports (A4 -> A1, A5 -> vgpu-gateway internal)", () => {
  const report = analyzeArchitectureBoundaries({
    "modules/vgpu-gateway/index.mjs": `
      import { getAuthUser } from "../auth/auth-facade.mjs";
      export const x = getAuthUser;
    `,
    "modules/pipelines/txt2img-pipeline.mjs": `
      import { runTransport } from "../vgpu-gateway/unified-transport.mjs";
      export const y = runTransport;
    `,
  });

  assert.equal(report.ok, false);
  const dagViolations = report.violations.filter((v) => v.code === "ARCH_DAG_VIOLATION");
  assert.ok(dagViolations.some((v) => v.file === "modules/vgpu-gateway/index.mjs"));
  assert.ok(dagViolations.some((v) => v.file === "modules/pipelines/txt2img-pipeline.mjs"));
});
