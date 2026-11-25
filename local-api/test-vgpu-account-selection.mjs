import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { encodePngRgb } from "./png-utils.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_VGPU_ACCOUNT_PRIORITY, accountArgv, parseStartupAccountFailure, partitionAccountGroups,
  resolveMaxAccountsPerJob, selectJobAccounts,
} from "./vgpu-account-selection.mjs";
import { resolveVideoMcpCommand, createVideoMcpAdapter } from "./videomcp-adapter.mjs";
import { createVgpuTxt2ImgProvider } from "./vgpumcp-txt2img-provider.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const sha = (s) => createHash("sha256").update(s).digest("hex");
const PRIORITY = ["kinmencabin", "braworm", "bigdatadog", "fraworm", "jewery-101", "buyao2014", "raw.sob.com.tw", "yeatsluo"];

test("default priority is the WO order and includes buyao2014; miatlab.api never appears", () => {
  assert.deepEqual([...DEFAULT_VGPU_ACCOUNT_PRIORITY], PRIORITY);
  assert.equal(selectJobAccounts(["miatlab.api", ...PRIORITY], { max: 16 }).includes("miatlab.api"), false);
});

test("cap: STYLEMATCH_VGPU_MAX_ACCOUNTS_PER_JOB defaults to 3, clamps to 1..16", () => {
  assert.equal(resolveMaxAccountsPerJob(undefined), 3);
  assert.equal(resolveMaxAccountsPerJob(""), 3);
  assert.equal(resolveMaxAccountsPerJob("5"), 5);
  assert.equal(resolveMaxAccountsPerJob("0"), 3);
  assert.equal(resolveMaxAccountsPerJob("abc"), 3);
  assert.equal(resolveMaxAccountsPerJob("40"), 16);
  assert.deepEqual(selectJobAccounts(PRIORITY, { max: 3 }), ["kinmencabin", "braworm", "bigdatadog"]);
  assert.deepEqual(selectJobAccounts(PRIORITY, { max: 3, exclude: ["braworm"] }), ["kinmencabin", "bigdatadog", "fraworm"]);
  assert.deepEqual(partitionAccountGroups(PRIORITY, 3), [
    ["kinmencabin", "braworm", "bigdatadog"], ["fraworm", "jewery-101", "buyao2014"], ["raw.sob.com.tw", "yeatsluo"],
  ]);
});

test("stdio argv: one repeated --account per label in priority order, capped, no pin", () => {
  const env = {
    VGPU_CLIENT_BIN: "/opt/stylematch-main/bin/vgpumcp-client",
    VGPU_CLIENT_ACCOUNTS_ROOT: "/opt/stylematch-main/config/accounts",
    VGPU_CLIENT_CA: "/opt/stylematch-main/config/server-ca.pem",
    VGPU_CLIENT_SERVER: "https://192.168.100.141:8100/mcp",
    VGPU_CLIENT_DAV_SOCKET: "/run/stylematch-main/dav.sock",
  };
  const argv = resolveVideoMcpCommand(undefined, { env });
  assert.deepEqual(argv.slice(-6), ["--account", "kinmencabin", "--account", "braworm", "--account", "bigdatadog"]);
  assert.equal(argv.filter((a) => a === "--account").length, 3);
  assert.equal(argv.some((a) => /pin/i.test(a)), false);
  const group = resolveVideoMcpCommand(undefined, { env, account: "fraworm,jewery-101,buyao2014" });
  assert.deepEqual(group.slice(-6), accountArgv(["fraworm", "jewery-101", "buyao2014"]));
  const five = resolveVideoMcpCommand(undefined, { env: { ...env, STYLEMATCH_VGPU_MAX_ACCOUNTS_PER_JOB: "5" } });
  assert.equal(five.filter((a) => a === "--account").length, 5);
});

test("parses the client start-up per-account refusal", () => {
  assert.deepEqual(parseStartupAccountFailure("VGPU_CLIENT_REFRESH_FAILED: account braworm: token endpoint returned HTTP 400"), { code: "VGPU_CLIENT_REFRESH_FAILED", account: "braworm" });
  assert.deepEqual(parseStartupAccountFailure("VGPU_CLIENT_ACCOUNT_UNKNOWN: account buyao2014 has no credential under /x"), { code: "VGPU_CLIENT_ACCOUNT_UNKNOWN", account: "buyao2014" });
  assert.equal(parseStartupAccountFailure("VGPU_CLIENT_DUPLICATE_ACCOUNT: two selected labels"), null);
});

test("videomcp adapter: create/consent/run carry the unpinned 3-account group; no account_pin in tool args", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const seen = [];
  const dataDir = join(__dirname, "data", `test_vgpu_sel_vm_${Date.now()}`);
  mkdirSync(dataDir, { recursive: true });
  try {
    const adapter = createVideoMcpAdapter(new DatabaseSync(":memory:"), {
      dataDir, runEnabled: true, davSocketPath: null, accountPriority: PRIORITY, maxAccountsPerJob: 3, log: () => {},
      callTool: async (name, body, meta) => {
        seen.push({ name, body, meta });
        if (name === "video_job_create") return { status: "ok", data: { job_id: "j1" } };
        if (name === "video_consent_request") return { status: "ok", data: { request_id: "r1", disclosure: { account_id: sha("braworm") } } };
        if (name === "video_consent_grant") return { status: "ok", data: { token: "t1" } };
        if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
        throw new Error(name);
      },
    });
    const image = `data:image/png;base64,${spawnSync("convert", ["-size", "1216x832", "xc:gray", "PNG:-"]).stdout.toString("base64")}`;
    const member = { user_id: "user-a", tenant_id: "tenant-a", member_tier: "certified_member", trace_id: "trace-a" };
    const created = await adapter.create({ reference_image: image, style_id: "modern", room: "客廳" }, member, { authenticated: true });
    await adapter.authorizeAndRun(created.render_id, member, { authenticated: true });
    assert.deepEqual(seen.map((c) => c.name), ["video_job_create", "video_consent_request", "video_consent_grant", "video_job_run"]);
    for (const call of seen) {
      assert.deepEqual(call.meta.accounts, ["kinmencabin", "braworm", "bigdatadog"]);
      assert.equal(Object.hasOwn(call.body || {}, "account_pin"), false);
    }
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("txt2img provider: unpinned header holds the first 3 accounts in order; rotated account is recorded", async () => {
  const tempDir = join(__dirname, "data", `test_vgpu_sel_${Date.now()}`);
  mkdirSync(tempDir, { recursive: true });
  const creds = (name) => [{ account_id: sha(name), access_token: `tok_${name}`, expires_at: Math.floor(Date.now() / 1000) + 3600 }];
  const calls = [];
  try {
    const provider = createVgpuTxt2ImgProvider({
      dataDir: tempDir, pollIntervalMs: 1, sleep: async () => {}, log: () => {},
      accountPriority: PRIORITY.join(","),
      loadAccountCredentials: async (name) => creds(name),
      executor: {
        async callTool(name, args, opts) {
          calls.push({ name, args, opts });
          if (name === "video_job_create") return { status: "ok", data: { job_id: "job_rot" } };
          if (name === "video_consent_request") return { status: "ok", data: { token: "tok", account_id: sha("kinmencabin") } };
          if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          if (name === "video_job_status") return { status: "ok", data: { final: true, charged_account_id: sha("braworm"), shape_attempts: [{ gpu_shape: "L4" }, { gpu_shape: "A100" }], result: { status: "ok", data: { gpu_hardware: "NVIDIA L4" } } } };
          throw new Error(name);
        },
        async readResource(uri) {
          if (uri.endsWith("result.json")) return { contents: [{ text: "{}" }] };
          const png = encodePngRgb(1024, 1024, Buffer.alloc(1024 * 1024 * 3, 200), 3);
          return { contents: [{ blob: png.toString("base64"), _meta: { bytes: png.length, sha256: sha(png) } }] };
        },
      },
    });
    assert.deepEqual(provider.health().account_priority, PRIORITY);
    assert.equal(provider.health().max_accounts_per_job, 3);
    const out = await provider.generate({ taskId: "t_sel", prompt: "Calm bedroom" });
    const create = calls.find((c) => c.name === "video_job_create");
    assert.deepEqual(create.opts.credentials.map((c) => c.account_id), ["kinmencabin", "braworm", "bigdatadog"].map(sha));
    assert.equal(Object.hasOwn(create.args, "account_pin"), false);
    for (const c of calls) assert.equal(c.opts.credentials.length, 3);
    assert.equal(out.account, "braworm", "attributed to the account the server rotated to");
    assert.equal(out.accountId, sha("braworm"));
    assert.deepEqual(out.suppliedAccounts, ["kinmencabin", "braworm", "bigdatadog"]);
    assert.equal(out.rotation.charged_account_id, sha("braworm"));
    assert.equal(out.rotation.shape_attempts.length, 2);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("txt2img provider: a pre-S1 refusal excludes the refusing account and the next group adds the next priority account", async () => {
  const tempDir = join(__dirname, "data", `test_vgpu_sel2_${Date.now()}`);
  mkdirSync(tempDir, { recursive: true });
  const groups = [];
  const logs = [];
  try {
    const provider = createVgpuTxt2ImgProvider({
      dataDir: tempDir, pollIntervalMs: 1, sleep: async () => {}, log: (l) => logs.push(l),
      accountPriority: PRIORITY.join(","),
      // bigdatadog has no credential -> dropped and logged, never silent.
      loadAccountCredentials: async (name) => (name === "bigdatadog" ? null : [{ account_id: sha(name), access_token: `tok_${name}`, expires_at: Math.floor(Date.now() / 1000) + 3600 }]),
      executor: {
        async callTool(name, _args, opts) {
          if (name === "video_job_create") { groups.push(opts.credentials.map((c) => c.account_id)); return { status: "ok", data: { job_id: `j${groups.length}` } }; }
          if (name === "video_consent_request") {
            if (groups.length === 1) return { status: "not-run", code: "VMCP_ACCOUNT_MONTHLY_CAP_EXCEEDED", data: { charged: false, account_id: sha("kinmencabin") } };
            return { status: "ok", data: { token: "tok", account_id: sha("braworm") } };
          }
          if (name === "video_job_run") return { status: "ok", code: "VMCP_JOB_ACCEPTED", data: { final: false } };
          if (name === "video_job_status") return { status: "ok", data: { final: true, result: "ok" } };
          throw new Error(name);
        },
        async readResource(uri) {
          if (uri.endsWith("result.json")) return { contents: [{ text: "{}" }] };
          const png = encodePngRgb(1024, 1024, Buffer.alloc(1024 * 1024 * 3, 120), 3);
          return { contents: [{ blob: png.toString("base64"), _meta: { bytes: png.length, sha256: sha(png) } }] };
        },
      },
    });
    const out = await provider.generate({ taskId: "t_sel2", prompt: "Warm study" });
    assert.deepEqual(groups[0], ["kinmencabin", "braworm", "fraworm"].map(sha));
    assert.deepEqual(groups[1], ["braworm", "fraworm", "jewery-101"].map(sha));
    assert.equal(out.account, "braworm");
    assert.ok(logs.some((l) => l.includes("bigdatadog") && l.includes("CREDENTIALS_MISSING")));
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
