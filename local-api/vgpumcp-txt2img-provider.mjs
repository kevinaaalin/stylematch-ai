import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import https from "node:https";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

export const VGPUMCP_TXT2IMG_BACKEND = "txt2img-sdxl-colab";
export const VGPUMCP_TXT2IMG_GPU_SHAPE = "L4";
export const FIXED_TXT2IMG_CANVAS = Object.freeze({ width: 1024, height: 1024 });
export const MIN_EXEC_TIMEOUT_SECONDS = 600;
export const MAX_EXEC_TIMEOUT_SECONDS = 3600;
export const DEFAULT_EXEC_TIMEOUT_SECONDS = 900;
export const MIN_POLL_INTERVAL_MS = 30_000;
export const DEFAULT_BUSY_RETRY_SECONDS = 15;
export const MAX_BUSY_RETRIES = 3;
export const MAX_BUSY_BACKOFF_MS = 60_000;

export const DEFAULT_TXT2IMG_ACCOUNT_PRIORITY = Object.freeze([
  "kinmencabin",
  "braworm",
  "bigdatadog",
  "fraworm",
  "jewery-101",
  "raw.sob.com.tw",
  "yeatsluo",
]);

export const BLOCKED_ACCOUNTS = new Set(["miatlab.api"]);

export const DEFAULT_CANONICAL_ACCOUNT_IDS = Object.freeze({
  kinmencabin: "8046c41ea0829fe5e26333c7f8bbc163d27cdfd12827a1799d7fa7e2e284b1f3",
  braworm: "680d5a072d270f80751e6b5f6ac2808450b0b6b6f05c0dadf355d8dad32cb0d0",
  bigdatadog: "bafdc89819d5cf708be3718bdbc85f3d06817ca138cb4bc5dc2a717dd2c7d007",
  fraworm: "9c95f43294ffed5b7beba4dc01b6b7cb9d20e0d3cf5e8203a7f147dec4dfda1d",
  "jewery-101": "a1ff530baf44b87bd632c5aea57a1663e784389e36de6d0b991cd3e4f75e3a82",
  "raw.sob.com.tw": "40a197a403266eacc410040cc8c48fb433c199a17f445e57489ea2db736e0534",
  yeatsluo: "766ca0e6704451857e856cd6e09dfdb92a66449831179d0ee16dc44cb0de1cbf",
});

const CREDENTIAL_INVALIDATION_CODES = new Set([
  "VMCP_CREDENTIALS_EXPIRED",
  "VMCP_OAUTH_REFRESH_FAILED",
]);

const PRE_S1_FAILOVER_CODES = new Set([
  "VMCP_ACCOUNT_MONTHLY_CAP_EXCEEDED",
  "VMCP_ACCOUNT_COOLDOWN_ACTIVE",
  "VMCP_ACCOUNT_COOLDOWN",
  "VMCP_ACCOUNT_QUOTA_EXCEEDED",
  "VMCP_ACCOUNT_UNAVAILABLE",
  "VMCP_ACCOUNT_DISABLED",
  "VMCP_CREDENTIALS_EXPIRED",
  "VMCP_OAUTH_REFRESH_FAILED",
  "VMCP_QUOTA_EXCEEDED",
]);

const NON_RETRYABLE_INPUT_CODES = new Set([
  "VMCP_PROMPT_UNSAFE",
  "VGPUMCP_INVALID_CLIPS",
  "VGPUMCP_INVALID_RENDER_PARAMS",
  "VGPUMCP_PROMPT_REQUIRED",
  "VGPUMCP_SOURCE_IMAGES_UNSUPPORTED",
  "VGPUMCP_PANORAMA_UNSUPPORTED",
]);

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const HEX64_RE = /^[a-f0-9]{64}$/u;

export function providerError(message, code = "VGPUMCP_ERROR", status = 502, details = {}) {
  const err = new Error(message);
  err.code = code;
  err.status = status;
  err.details = details;
  return err;
}

export function parseAccountPriority(raw = process.env.VGPU_TXT2IMG_ACCOUNT_PRIORITY) {
  const input = typeof raw === "string" && raw.trim()
    ? raw.split(",").map((s) => s.trim()).filter(Boolean)
    : [...DEFAULT_TXT2IMG_ACCOUNT_PRIORITY];
  const seen = new Set();
  const out = [];
  for (const name of input) {
    const normalized = name.toLowerCase();
    if (BLOCKED_ACCOUNTS.has(normalized)) continue;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(name);
  }
  return out;
}

/**
 * Builds strict `video_job_create` arguments for `txt2img-sdxl-colab`.
 * Enforces `clips[]` contains ONLY `{ prompt, negative_prompt?, denoise: 1.0, seed? }`
 * (never `index`, `steps`, or `cfg` inside `clips[]`).
 */
export function buildTxt2ImgJobCreateArgs({
  prompt,
  negativePrompt,
  seed,
  steps,
  cfg,
  execTimeoutSeconds,
  accountPin,
  clips,
} = {}) {
  const rawClips = Array.isArray(clips) && clips.length
    ? clips
    : [{ prompt, negative_prompt: negativePrompt, seed }];
  if (rawClips.length < 1 || rawClips.length > 8) {
    throw providerError("clips must contain between 1 and 8 items.", "VGPUMCP_INVALID_CLIPS", 422);
  }
  const normalizedClips = rawClips.map((item, idx) => {
    if (!item || typeof item !== "object") {
      throw providerError(`clips[${idx}] must be an object.`, "VGPUMCP_INVALID_CLIPS", 422);
    }
    for (const forbidden of ["index", "steps", "cfg"]) {
      if (Object.hasOwn(item, forbidden) && item[forbidden] !== undefined) {
        throw providerError(`clips[${idx}] must not contain ${forbidden}.`, "VGPUMCP_INVALID_CLIPS", 422);
      }
    }
    const text = String(item.prompt || "").trim();
    if (!text) {
      throw providerError("Text-to-image prompt is required.", "VGPUMCP_PROMPT_REQUIRED", 422);
    }
    const clip = {
      prompt: text,
      denoise: 1.0,
    };
    const neg = typeof item.negative_prompt === "string" ? item.negative_prompt.trim() : "";
    if (neg) clip.negative_prompt = neg;
    if (item.seed !== undefined && item.seed !== null) {
      const parsedSeed = Number(item.seed);
      if (!Number.isInteger(parsedSeed) || parsedSeed < 0) {
        throw providerError(`clips[${idx}].seed must be a non-negative integer.`, "VGPUMCP_INVALID_CLIPS", 422);
      }
      clip.seed = parsedSeed;
    }
    return clip;
  });

  const render = {};
  if (steps !== undefined && steps !== null) {
    const parsedSteps = Number(steps);
    if (!Number.isInteger(parsedSteps) || parsedSteps < 10 || parsedSteps > 60) {
      throw providerError("render.steps must be an integer between 10 and 60.", "VGPUMCP_INVALID_RENDER_PARAMS", 422);
    }
    render.steps = parsedSteps;
  }
  if (cfg !== undefined && cfg !== null) {
    const parsedCfg = Number(cfg);
    if (!Number.isFinite(parsedCfg) || parsedCfg < 1 || parsedCfg > 15) {
      throw providerError("render.cfg must be a number between 1 and 15.", "VGPUMCP_INVALID_RENDER_PARAMS", 422);
    }
    render.cfg = parsedCfg;
  }

  const rawTimeout = Number(execTimeoutSeconds);
  const timeout = Number.isFinite(rawTimeout)
    ? Math.min(MAX_EXEC_TIMEOUT_SECONDS, Math.max(MIN_EXEC_TIMEOUT_SECONDS, Math.round(rawTimeout)))
    : DEFAULT_EXEC_TIMEOUT_SECONDS;

  return {
    backend: VGPUMCP_TXT2IMG_BACKEND,
    gpu_shape: VGPUMCP_TXT2IMG_GPU_SHAPE,
    reference_images: [],
    exec_timeout_seconds: timeout,
    clips: normalizedClips,
    ...(Object.keys(render).length ? { render } : {}),
    ...(accountPin ? { account_pin: String(accountPin) } : {}),
  };
}

export function isPromptUnsafe(code, message = "") {
  return code === "VMCP_PROMPT_UNSAFE" || String(message).includes("VMCP_PROMPT_UNSAFE");
}

export function isIndeterminateCode(code = "", status = "") {
  const c = String(code || "");
  const s = String(status || "");
  return s === "indeterminate" || c === "VMCP_STATE_STALE" || c === "VGPUMCP_INDETERMINATE" || c.endsWith("_UNKNOWN");
}

export function formatUserErrorMessage(error) {
  const code = error?.code || error?.details?.code || "";
  if (isPromptUnsafe(code, error?.message)) {
    return "提示詞未通過安全過濾檢查 (VMCP_PROMPT_UNSAFE)，請修改提示詞後再試。";
  }
  if (code === "VMCP_JOB_BUSY") {
    return "目前 GPU 忙碌中，請稍後再試。";
  }
  if (isIndeterminateCode(code, error?.details?.result_status)) {
    return "GPU 任務狀態未明 (indeterminate)，系統已停止自動重試以避免重複計費，請聯繫管理員確認。";
  }
  if (code === "VGPUMCP_ALL_ACCOUNTS_EXHAUSTED") {
    return "目前所有 GPU 帳號額度已達上限或暫時無法使用，請稍後再試。";
  }
  return error?.message || "vgpumcp 純文字生圖失敗，請稍後再試。";
}

function readServiceBearerToken({ bearer, bearerPath }) {
  const inline = String(bearer || process.env.VGPU_SERVICE_BEARER || "").trim().toLowerCase();
  if (HEX64_RE.test(inline)) return inline;
  if (bearerPath && existsSync(bearerPath)) {
    const fileToken = readFileSync(bearerPath, "utf8").trim().toLowerCase();
    if (HEX64_RE.test(fileToken)) return fileToken;
  }
  return null;
}

function resolveCaPem({ caPem, caPath }) {
  if (caPem) return caPem;
  if (caPath && existsSync(caPath)) return readFileSync(caPath, "utf8");
  return null;
}

function validateHttpsEndpoint(serverUrl) {
  let parsed;
  try {
    parsed = new URL(serverUrl);
  } catch {
    throw providerError("VGPU_CLIENT_SERVER is not a valid URL.", "VGPUMCP_INVALID_SERVER_URL", 500);
  }
  if (parsed.protocol !== "https:") {
    throw providerError("vgpumcp endpoint must use HTTPS.", "VGPUMCP_INSECURE_ENDPOINT", 500);
  }
  return parsed;
}

function accountIdFallback(accountName) {
  return createHash("sha256").update(String(accountName)).digest("hex");
}

function parseAccountIdsOverride(rawOverride = process.env.VGPU_TXT2IMG_ACCOUNT_IDS_JSON) {
  if (!rawOverride) return {};
  if (typeof rawOverride === "object" && !Array.isArray(rawOverride)) return rawOverride;
  if (typeof rawOverride !== "string" || !rawOverride.trim()) return {};
  try {
    const parsed = JSON.parse(rawOverride);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function resolveCanonicalAccountId(
  accountName,
  explicitAccountId = null,
  accountIdsOverride = process.env.VGPU_TXT2IMG_ACCOUNT_IDS_JSON
) {
  const direct = typeof explicitAccountId === "string" ? explicitAccountId.trim().toLowerCase() : "";
  if (HEX64_RE.test(direct)) return direct;

  const key = String(accountName || "").trim();
  const normalizedKey = key.toLowerCase();
  const lookupMap = (map) => {
    if (!map || typeof map !== "object") return null;
    let candidate = map[key] ?? map[normalizedKey];
    if (candidate === undefined) {
      for (const [entryKey, entryVal] of Object.entries(map)) {
        if (String(entryKey).trim().toLowerCase() === normalizedKey) {
          candidate = entryVal;
          break;
        }
      }
    }
    const normalized = typeof candidate === "string" ? candidate.trim().toLowerCase() : "";
    return HEX64_RE.test(normalized) ? normalized : null;
  };

  return (
    lookupMap(parseAccountIdsOverride(accountIdsOverride)) ||
    lookupMap(DEFAULT_CANONICAL_ACCOUNT_IDS) ||
    accountIdFallback(accountName)
  );
}

async function maybeRefreshOAuthToken(
  rawCred,
  fetchImpl = fetch,
  tokenCache = null,
  nowFn = () => Math.floor(Date.now() / 1000)
) {
  const nowSec = nowFn();
  const accountId = String(rawCred?.account_id || "").trim().toLowerCase();
  const access = rawCred?.access_token;
  const expiresAt = Number(rawCred?.expires_at || 0);
  if (access && expiresAt > nowSec + 120) {
    const valid = {
      account_id: accountId,
      access_token: access,
      expires_at: expiresAt,
    };
    if (tokenCache && accountId) tokenCache.set(accountId, valid);
    return valid;
  }

  if (tokenCache && accountId) {
    const cached = tokenCache.get(accountId);
    if (cached && cached.access_token && Number(cached.expires_at || 0) > nowSec + 120) {
      return {
        account_id: accountId,
        access_token: cached.access_token,
        expires_at: Number(cached.expires_at),
      };
    }
    if (cached) tokenCache.delete(accountId);
  }

  const refreshToken = rawCred?.refresh_token;
  const clientId = rawCred?.client_id;
  const clientSecret = rawCred?.client_secret;
  if (!refreshToken || !clientId || !clientSecret) {
    return access ? { account_id: accountId, access_token: access, expires_at: expiresAt } : null;
  }
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  let response;
  try {
    response = await fetchImpl("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
  } catch (err) {
    if (tokenCache && accountId) tokenCache.delete(accountId);
    throw providerError(`OAuth token refresh error: ${err.message}`, "VMCP_OAUTH_REFRESH_FAILED", 502);
  }
  if (!response.ok) {
    if (tokenCache && accountId) tokenCache.delete(accountId);
    throw providerError(`OAuth token refresh failed (${response.status}).`, "VMCP_CREDENTIALS_EXPIRED", 502);
  }
  const tokenPayload = await response.json();
  if (!tokenPayload?.access_token) {
    if (tokenCache && accountId) tokenCache.delete(accountId);
    throw providerError("OAuth token refresh returned no access_token.", "VMCP_CREDENTIALS_EXPIRED", 502);
  }
  const refreshed = {
    account_id: accountId,
    access_token: tokenPayload.access_token,
    expires_at: nowSec + Number(tokenPayload.expires_in || 3600),
  };
  if (tokenCache && accountId) tokenCache.set(accountId, refreshed);
  return refreshed;
}

function listJsonFilesInDir(dirPath) {
  try {
    return readdirSync(dirPath)
      .filter((name) => {
        if (!name.endsWith(".json")) return false;
        try {
          return statSync(join(dirPath, name)).isFile();
        } catch {
          return false;
        }
      })
      .sort();
  } catch {
    return [];
  }
}

function readAccountFileFromDir(
  accountDir,
  accountName,
  accountIdsOverride = process.env.VGPU_TXT2IMG_ACCOUNT_IDS_JSON
) {
  if (!existsSync(accountDir)) return null;

  const gcloudDir = join(accountDir, "gcloud");
  const gcloudFiles = [];
  if (existsSync(gcloudDir)) {
    const adcFile = "application_default_credentials.json";
    const adcPath = join(gcloudDir, adcFile);
    try {
      if (existsSync(adcPath) && statSync(adcPath).isFile()) {
        gcloudFiles.push(adcPath);
      }
    } catch {
      // ignore unreadable ADC path
    }
    for (const name of listJsonFilesInDir(gcloudDir)) {
      if (name !== adcFile) gcloudFiles.push(join(gcloudDir, name));
    }
  }

  const candidates = ["credentials.json", "token.json", "account.json", "oauth.json"];
  let topLevelFiles = candidates
    .map((f) => join(accountDir, f))
    .filter((filePath) => {
      try {
        return existsSync(filePath) && statSync(filePath).isFile();
      } catch {
        return false;
      }
    });
  if (!topLevelFiles.length) {
    topLevelFiles = listJsonFilesInDir(accountDir).map((f) => join(accountDir, f));
  }

  const filePaths = [...gcloudFiles, ...topLevelFiles];
  if (!filePaths.length) return null;

  const merged = {};
  for (const filePath of filePaths) {
    try {
      const parsed = JSON.parse(readFileSync(filePath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) Object.assign(merged, parsed);
    } catch {
      // ignore malformed non-credential json
    }
  }
  if (!merged.access_token && !merged.refresh_token) return null;
  merged.account_id = resolveCanonicalAccountId(accountName, merged.account_id, accountIdsOverride);
  return merged;
}

function loadCredentialsMapFromEnv() {
  const raw = process.env.VGPU_TXT2IMG_CREDENTIALS_JSON;
  const file = process.env.VGPU_TXT2IMG_CREDENTIALS_FILE;
  let parsed = null;
  try {
    if (raw) parsed = JSON.parse(raw);
    else if (file && existsSync(file)) parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  return parsed;
}

/**
 * Pure Node.js MCP Streamable HTTP (2025-06-18) client over pinned TLS CA & IPv4 LAN.
 * Used natively under Node v22 when Bun/vgpumcp SDK runner is unavailable or disabled.
 */
export function createNodeHttpsMcpClient({ serverUrl, caPem, serviceBearer, defaultTimeoutMs = 30_000 } = {}) {
  const parsedUrl = validateHttpsEndpoint(serverUrl);
  let sessionId = null;
  let nextRpcId = 1;
  let initialized = false;

  function postJsonRpc(payload, { credentialsHeader, timeoutMs = defaultTimeoutMs } = {}) {
    const body = JSON.stringify(payload);
    return new Promise((resolve, reject) => {
      const headers = {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Host: parsedUrl.host,
        "Content-Length": Buffer.byteLength(body),
        "x-vgpu-service-authorization": `Bearer ${serviceBearer}`,
      };
      if (credentialsHeader) {
        headers["x-vmcp-colab-credentials"] = JSON.stringify(credentialsHeader);
      }
      if (sessionId) {
        headers["mcp-session-id"] = sessionId;
      }

      const req = https.request(
        {
          protocol: "https:",
          hostname: parsedUrl.hostname,
          port: parsedUrl.port ? Number(parsedUrl.port) : 443,
          path: `${parsedUrl.pathname}${parsedUrl.search}`,
          method: "POST",
          ca: caPem,
          rejectUnauthorized: true,
          family: 4,
          headers,
          timeout: timeoutMs,
        },
        (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400) {
            res.resume();
            reject(providerError(`MCP endpoint returned unexpected redirect (${res.statusCode}).`, "VGPUMCP_REDIRECT_FORBIDDEN", 502));
            return;
          }
          const respSession = res.headers["mcp-session-id"];
          if (typeof respSession === "string" && respSession.trim()) {
            sessionId = respSession.trim();
          }
          const chunks = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () => {
            const rawText = Buffer.concat(chunks).toString("utf8");
            if (res.statusCode === 202 && payload.id === undefined) {
              resolve(null);
              return;
            }
            if (res.statusCode < 200 || res.statusCode >= 300) {
              reject(providerError(`MCP HTTP ${res.statusCode}: ${rawText.slice(0, 300)}`, "VGPUMCP_HTTP_ERROR", res.statusCode === 401 ? 502 : res.statusCode));
              return;
            }
            const contentType = String(res.headers["content-type"] || "").toLowerCase();
            if (contentType.includes("text/event-stream")) {
              const events = rawText.split(/\r?\n\r?\n/);
              for (const block of events) {
                const dataLines = block
                  .split(/\r?\n/)
                  .filter((line) => line.startsWith("data:"))
                  .map((line) => line.slice(5).trim());
                if (!dataLines.length) continue;
                const joined = dataLines.join("\n");
                try {
                  const msg = JSON.parse(joined);
                  if (msg && (payload.id === undefined || msg.id === payload.id)) {
                    resolve(msg);
                    return;
                  }
                } catch {
                  // continue scanning SSE events
                }
              }
              reject(providerError("MCP SSE response contained no matching JSON-RPC message.", "VGPUMCP_SSE_EMPTY", 502));
              return;
            }
            if (!rawText.trim()) {
              resolve(null);
              return;
            }
            try {
              resolve(JSON.parse(rawText));
            } catch (err) {
              reject(providerError(`MCP invalid JSON response: ${err.message}`, "VGPUMCP_JSON_INVALID", 502));
            }
          });
        }
      );

      req.on("timeout", () => {
        req.destroy(providerError(`MCP request timed out after ${timeoutMs}ms`, "VGPUMCP_TIMEOUT_UNKNOWN", 504, { outcome_class: "indeterminate" }));
      });
      req.on("error", (err) => {
        if (err.code) reject(err);
        else reject(providerError(`MCP transport error: ${err.message}`, "VGPUMCP_TRANSPORT_ERROR", 502));
      });
      req.write(body);
      req.end();
    });
  }

  async function ensureInitialized(credentialsHeader) {
    if (initialized) return;
    const id = nextRpcId++;
    const initResp = await postJsonRpc(
      {
        jsonrpc: "2.0",
        id,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "stylematch-local-api", version: "1.0.0" },
        },
      },
      { credentialsHeader }
    );
    if (initResp?.error) {
      throw providerError(initResp.error.message || "MCP initialize failed.", "VGPUMCP_INIT_FAILED", 502);
    }
    await postJsonRpc({ jsonrpc: "2.0", method: "notifications/initialized" }, { credentialsHeader }).catch(() => null);
    initialized = true;
  }

  function unwrapRpcResult(resp, methodName) {
    if (resp?.error) {
      const code = resp.error.data?.code || resp.error.code || "VGPUMCP_RPC_ERROR";
      throw providerError(resp.error.message || `${methodName} failed`, String(code), 502, {
        outcome_class: resp.error.data?.class || undefined,
        rpc_error: resp.error,
      });
    }
    return resp?.result;
  }

  return {
    async callTool(name, args, { credentials, timeoutMs = defaultTimeoutMs } = {}) {
      await ensureInitialized(credentials);
      const id = nextRpcId++;
      const resp = await postJsonRpc(
        { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } },
        { credentialsHeader: credentials, timeoutMs }
      );
      const result = unwrapRpcResult(resp, `tools/call:${name}`);
      if (result?.structuredContent) return result.structuredContent;
      const text = result?.content?.[0]?.text;
      if (typeof text === "string") {
        try {
          return JSON.parse(text);
        } catch {
          return { status: result.isError ? "error" : "ok", message: text };
        }
      }
      return result;
    },
    async readResource(uri, { credentials, timeoutMs = defaultTimeoutMs } = {}) {
      await ensureInitialized(credentials);
      const id = nextRpcId++;
      const resp = await postJsonRpc(
        { jsonrpc: "2.0", id, method: "resources/read", params: { uri } },
        { credentialsHeader: credentials, timeoutMs }
      );
      return unwrapRpcResult(resp, `resources/read:${uri}`);
    },
  };
}

/**
 * Stdio JSON bridge client spawning `bun local-api/vgpumcp-service-runner.mjs`.
 */
export function createBunRunnerClient({
  bunBin = process.env.BUN_BIN || "bun",
  runnerPath = join(__dirname, "vgpumcp-service-runner.mjs"),
  config = {},
  timeoutMs = 120_000,
} = {}) {
  let child = null;
  let buffer = "";
  let nextId = 1;
  const pending = new Map();

  function failAll(error) {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  }

  function ensureStarted() {
    if (child) return;
    child = spawn(bunBin, [runnerPath], { stdio: ["pipe", "pipe", "pipe"] });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      for (let idx = buffer.indexOf("\n"); idx >= 0; idx = buffer.indexOf("\n")) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        const entry = pending.get(msg.id);
        if (!entry) continue;
        pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.ok) entry.resolve(msg.result);
        else {
          entry.reject(providerError(msg.error?.message || "Bun runner failed.", msg.error?.code || "VGPUMCP_RUNNER_ERROR", msg.error?.status || 502, msg.error?.details || {}));
        }
      }
    });
    const onDown = (cause) => {
      child = null;
      buffer = "";
      failAll(providerError(`Bun runner exited (${cause}).`, "VGPUMCP_RUNNER_EXITED", 502, { outcome_class: "indeterminate" }));
    };
    child.on("exit", (code, sig) => onDown(code ?? sig));
    child.on("error", (err) => onDown(err.message));
  }

  function sendOp(payload, opTimeoutMs = timeoutMs) {
    ensureStarted();
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(providerError(`Bun runner timed out after ${opTimeoutMs}ms.`, "VGPUMCP_TIMEOUT_UNKNOWN", 504, { outcome_class: "indeterminate" }));
      }, opTimeoutMs);
      pending.set(id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify({ id, config, ...payload })}\n`);
    });
  }

  return {
    callTool: (name, args, opts = {}) => sendOp({ op: "call_tool", name, args, account: opts.account, credentials: opts.credentials, timeoutMs: opts.timeoutMs }, opts.timeoutMs || timeoutMs),
    readResource: (uri, opts = {}) => sendOp({ op: "read_resource", uri, account: opts.account, credentials: opts.credentials, timeoutMs: opts.timeoutMs }, opts.timeoutMs || timeoutMs),
    close() {
      if (child) {
        child.stdin.end();
        child.kill();
      }
    },
  };
}

function normalizeResourcePayload(resourceResponse) {
  const first = Array.isArray(resourceResponse?.contents) ? resourceResponse.contents[0] : resourceResponse;
  if (!first || typeof first !== "object") {
    throw providerError("MCP resources/read returned no contents.", "VGPUMCP_ARTIFACT_EMPTY", 502);
  }
  const meta = first._meta || resourceResponse?._meta || {};
  let bytes = null;
  if (Buffer.isBuffer(first.bytes)) bytes = first.bytes;
  else if (typeof first.blob === "string") bytes = Buffer.from(first.blob, "base64");
  else if (typeof first.text === "string") bytes = Buffer.from(first.text, "utf8");
  return { first, meta, bytes };
}

export function verifyPngArtifact({ resourceResponse, resultJson = null, clipIndex = 1 }) {
  const { meta, bytes } = normalizeResourcePayload(resourceResponse);
  if (!bytes || !bytes.length) {
    throw providerError("Output PNG artifact is empty.", "VGPUMCP_ARTIFACT_VERIFICATION_FAILED", 502);
  }
  if (!bytes.subarray(0, 8).equals(PNG_MAGIC)) {
    throw providerError("Output artifact is not a valid PNG.", "VGPUMCP_ARTIFACT_VERIFICATION_FAILED", 502);
  }
  const actualSha = createHash("sha256").update(bytes).digest("hex");
  const expectedBytes = meta.bytes !== undefined ? Number(meta.bytes) : null;
  const expectedSha = typeof meta.sha256 === "string" ? meta.sha256.trim().toLowerCase() : null;

  if (!Number.isInteger(expectedBytes) || expectedBytes <= 0 || bytes.length !== expectedBytes) {
    throw providerError(
      `Artifact byte-length mismatch (expected ${expectedBytes}, got ${bytes.length}).`,
      "VGPUMCP_ARTIFACT_VERIFICATION_FAILED",
      502
    );
  }
  if (!expectedSha || !HEX64_RE.test(expectedSha) || actualSha !== expectedSha) {
    throw providerError("Artifact SHA-256 verification failed.", "VGPUMCP_ARTIFACT_VERIFICATION_FAILED", 502);
  }

  if (resultJson && Array.isArray(resultJson.clips)) {
    const clipMeta = resultJson.clips.find((c) => Number(c?.index) === clipIndex) || resultJson.clips[clipIndex - 1];
    if (clipMeta?.sha256 && String(clipMeta.sha256).toLowerCase() !== actualSha) {
      throw providerError("Artifact SHA-256 differs from result.json.", "VGPUMCP_ARTIFACT_VERIFICATION_FAILED", 502);
    }
    if (clipMeta?.bytes && Number(clipMeta.bytes) !== bytes.length) {
      throw providerError("Artifact bytes differ from result.json.", "VGPUMCP_ARTIFACT_VERIFICATION_FAILED", 502);
    }
  }

  return { bytes, sha256: actualSha, bytesLength: bytes.length };
}

/**
 * Factory creating the vgpumcp txt2img-sdxl-colab provider.
 */
export function createVgpuTxt2ImgProvider(options = {}) {
  const serverUrl = options.serverUrl || process.env.VGPU_CLIENT_SERVER || "https://192.168.100.141:8100/mcp";
  const serviceId = options.serviceId || process.env.VGPU_SERVICE_ID || "stylematch-main";
  const caPath = options.caPath || process.env.VGPU_CLIENT_CA || "/opt/stylematch-main/config/server-ca.pem";
  const bearerPath = options.bearerPath || process.env.VGPU_SERVICE_BEARER_FILE || "/opt/stylematch-main/config/vgpu-service-bearer";
  const accountsRoot = options.accountsRoot || process.env.VGPU_CLIENT_ACCOUNTS_ROOT || "/opt/stylematch-main/config/accounts";
  const dataDir = options.dataDir || process.env.ISAFE_DATA_DIR || join(__dirname, "data");
  const accountPriority = parseAccountPriority(options.accountPriority);
  const pollIntervalMs = options.pollIntervalMs !== undefined
    ? Number(options.pollIntervalMs)
    : Math.max(MIN_POLL_INTERVAL_MS, Number(process.env.VGPU_TXT2IMG_POLL_INTERVAL_MS || MIN_POLL_INTERVAL_MS));
  const maxBusyRetries = Number.isInteger(options.maxBusyRetries) ? options.maxBusyRetries : MAX_BUSY_RETRIES;
  const maxBusyBackoffMs = Number(options.maxBusyBackoffMs || MAX_BUSY_BACKOFF_MS);
  const minBusyBackoffMs = options.minBusyBackoffMs !== undefined ? Number(options.minBusyBackoffMs) : 1000;
  const sleepFn = options.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const runnerPreference = options.runner || process.env.VGPU_TXT2IMG_RUNNER || "http";
  const fetchImpl = options.fetch || globalThis.fetch;
  const nowSecFn = options.nowSec || (() => Math.floor(Date.now() / 1000));
  const tokenCache = options.tokenCache instanceof Map ? options.tokenCache : new Map();
  const accountIdsOverride = options.accountIds ?? process.env.VGPU_TXT2IMG_ACCOUNT_IDS_JSON;

  let queueTail = Promise.resolve();
  let bunRunner = null;

  function runSlot(fn) {
    const next = queueTail.then(fn, fn);
    queueTail = next.catch(() => {});
    return next;
  }

  function hasDiskCredentials() {
    if (options.loadAccountCredentials) return true;
    const envMap = loadCredentialsMapFromEnv();
    if (envMap && accountPriority.some((acct) => envMap[acct])) return true;
    if (!existsSync(accountsRoot)) return false;
    return accountPriority.some((acct) => Boolean(readAccountFileFromDir(join(accountsRoot, acct), acct, accountIdsOverride)));
  }

  async function loadCredentialsForAccount(accountName) {
    if (BLOCKED_ACCOUNTS.has(accountName.toLowerCase())) {
      return null;
    }
    if (options.loadAccountCredentials) {
      const custom = await options.loadAccountCredentials(accountName);
      if (!custom) return null;
      const list = Array.isArray(custom) ? custom : [custom];
      return list.map((item) => ({
        ...item,
        account_id: resolveCanonicalAccountId(accountName, item?.account_id, accountIdsOverride),
      }));
    }
    const envMap = loadCredentialsMapFromEnv();
    if (envMap) {
      const entry = Array.isArray(envMap)
        ? envMap.find((x) => x.account === accountName || x.name === accountName || x.account_id === accountName)
        : envMap[accountName];
      if (entry) {
        const refreshed = await maybeRefreshOAuthToken(
          {
            ...entry,
            account_id: resolveCanonicalAccountId(accountName, entry.account_id, accountIdsOverride),
          },
          fetchImpl,
          tokenCache,
          nowSecFn
        );
        return refreshed ? [refreshed] : null;
      }
    }
    const fromDir = readAccountFileFromDir(join(accountsRoot, accountName), accountName, accountIdsOverride);
    if (!fromDir) return null;
    const refreshed = await maybeRefreshOAuthToken(fromDir, fetchImpl, tokenCache, nowSecFn);
    return refreshed ? [refreshed] : null;
  }

  function isConfigured() {
    if (options.executor) return true;
    try {
      validateHttpsEndpoint(serverUrl);
    } catch {
      return false;
    }
    if (runnerPreference === "bun") {
      return existsSync(caPath) && Boolean(readServiceBearerToken({ bearer: options.serviceBearer, bearerPath }));
    }
    const bearer = readServiceBearerToken({ bearer: options.serviceBearer, bearerPath });
    const ca = resolveCaPem({ caPem: options.caPem, caPath });
    return Boolean(bearer && ca && hasDiskCredentials());
  }

  function getTransportClient() {
    if (options.executor) return options.executor;
    if (runnerPreference === "bun") {
      if (!bunRunner) {
        bunRunner = createBunRunnerClient({
          config: { serverUrl, caPath, bearerPath, accountsRoot, serviceId },
        });
      }
      return bunRunner;
    }
    const serviceBearer = readServiceBearerToken({ bearer: options.serviceBearer, bearerPath });
    const caPem = resolveCaPem({ caPem: options.caPem, caPath });
    if (!serviceBearer || !caPem) {
      throw providerError("vgpumcp HTTPS client is not configured (missing service bearer or pinned CA).", "VGPUMCP_NOT_CONFIGURED", 503);
    }
    return createNodeHttpsMcpClient({ serverUrl, caPem, serviceBearer });
  }

  function isPreS1AccountRejection(code, status, charged) {
    if (NON_RETRYABLE_INPUT_CODES.has(code) || isIndeterminateCode(code, status)) return false;
    if (PRE_S1_FAILOVER_CODES.has(code)) return true;
    if (status === "not-run" && charged === false && code !== "VMCP_JOB_BUSY") return true;
    return false;
  }

  async function callWithBusyBackoff(fn, { isAcceptedRef }) {
    let attempt = 0;
    while (true) {
      const result = await fn();
      const code = result?.code || result?.data?.code || "";
      const status = result?.status || result?.data?.status || "";
      const accepted = result?.data?.final === false || code === "VMCP_JOB_ACCEPTED";
      if (accepted) return result;
      if (code === "VMCP_JOB_BUSY" && !isAcceptedRef.accepted && attempt < maxBusyRetries) {
        const retryAfterS = Number(result?.data?.retry_after_s ?? result?.retry_after_s ?? DEFAULT_BUSY_RETRY_SECONDS);
        const waitMs = Math.min(maxBusyBackoffMs, Math.max(minBusyBackoffMs, retryAfterS * 1000));
        attempt += 1;
        await sleepFn(waitMs);
        continue;
      }
      return result;
    }
  }

  async function runAttemptForAccount({ accountName, credentials, client, params }) {
    let activeCredentials = credentials;
    const canonicalAccountId = String(activeCredentials?.[0]?.account_id || resolveCanonicalAccountId(accountName, null, accountIdsOverride)).toLowerCase();
    const accountPin = canonicalAccountId || accountName;

    function invalidateIfCredentialError(code) {
      if (CREDENTIAL_INVALIDATION_CODES.has(String(code || "")) && canonicalAccountId) {
        tokenCache.delete(canonicalAccountId);
      }
    }

    async function getCallOpts() {
      const exp = Number(activeCredentials?.[0]?.expires_at || 0);
      if (exp > 0 && exp <= nowSecFn() + 120) {
        if (canonicalAccountId) tokenCache.delete(canonicalAccountId);
        const refreshed = await loadCredentialsForAccount(accountName).catch(() => null);
        if (refreshed?.length) activeCredentials = refreshed;
      }
      return { account: accountName, credentials: activeCredentials };
    }

    const createArgs = buildTxt2ImgJobCreateArgs({
      prompt: params.prompt,
      negativePrompt: params.negativePrompt,
      seed: params.seed,
      steps: params.steps,
      cfg: params.cfg,
      execTimeoutSeconds: params.execTimeoutSeconds,
      accountPin,
    });

    const acceptedRef = { accepted: false };

    // 1. video_job_create (pre-S1 busy backoff permitted)
    let createRes;
    try {
      const callOpts = await getCallOpts();
      createRes = await callWithBusyBackoff(() => client.callTool("video_job_create", createArgs, callOpts), { isAcceptedRef: acceptedRef });
    } catch (err) {
      invalidateIfCredentialError(err?.code);
      if (isPromptUnsafe(err.code, err.message)) throw providerError("提示詞未通過安全過濾檢查 (VMCP_PROMPT_UNSAFE)", "VMCP_PROMPT_UNSAFE", 422);
      if (err.details?.outcome_class === "indeterminate" || isIndeterminateCode(err.code)) throw err;
      throw err;
    }

    const createCode = createRes?.code || "";
    invalidateIfCredentialError(createCode);
    if (isPromptUnsafe(createCode, createRes?.message)) {
      throw providerError("提示詞未通過安全過濾檢查 (VMCP_PROMPT_UNSAFE)", "VMCP_PROMPT_UNSAFE", 422);
    }
    if (createRes?.status !== "ok" || !createRes?.data?.job_id) {
      const charged = createRes?.data?.charged ?? createRes?.charged ?? false;
      const err = providerError(createRes?.message || `video_job_create refused (${createCode || createRes?.status})`, createCode || "VGPUMCP_CREATE_REFUSED", createCode === "VMCP_JOB_BUSY" ? 503 : 502, {
        account: accountName,
        status: createRes?.status,
        charged,
        pre_s1: isPreS1AccountRejection(createCode, createRes?.status, charged),
      });
      throw err;
    }

    const jobId = createRes.data.job_id;

    // 2. video_consent_request
    let consentRes;
    try {
      const callOpts = await getCallOpts();
      consentRes = await client.callTool("video_consent_request", { job_id: jobId }, callOpts);
    } catch (err) {
      invalidateIfCredentialError(err?.code);
      throw err;
    }
    const consentCode = consentRes?.code || "";
    invalidateIfCredentialError(consentCode);
    if (consentRes?.status !== "ok" || !consentRes?.data) {
      const charged = consentRes?.data?.charged ?? consentRes?.charged ?? false;
      throw providerError(consentRes?.message || `video_consent_request refused (${consentCode})`, consentCode || "VGPUMCP_CONSENT_REFUSED", 502, {
        job_id: jobId,
        account: accountName,
        status: consentRes?.status,
        charged,
        pre_s1: isPreS1AccountRejection(consentCode, consentRes?.status, charged),
      });
    }
    let consentToken = consentRes.data.token;
    if (!consentToken && consentRes.data.request_id) {
      const callOpts = await getCallOpts();
      const grantRes = await client.callTool("video_consent_grant", { request_id: consentRes.data.request_id }, callOpts);
      consentToken = grantRes?.data?.token;
    }
    if (!consentToken) {
      throw providerError("vgpumcp consent did not yield a token.", "VGPUMCP_CONSENT_TOKEN_MISSING", 502, {
        job_id: jobId,
        account: accountName,
        charged: false,
        pre_s1: true,
      });
    }

    // 3. video_job_run (CRITICAL BOUNDARY: once accepted or indeterminate, NEVER retry/failover)
    let runRes;
    try {
      const callOpts = await getCallOpts();
      runRes = await callWithBusyBackoff(
        () => client.callTool("video_job_run", { job_id: jobId, consent_token: consentToken }, { ...callOpts, timeoutMs: 120_000 }),
        { isAcceptedRef: acceptedRef }
      );
    } catch (err) {
      invalidateIfCredentialError(err?.code);
      // Any thrown transport/timeout during video_job_run MUST be treated as indeterminate -> NO RETRY!
      throw providerError(
        err.message || "video_job_run outcome unknown.",
        isIndeterminateCode(err.code) ? err.code : "VGPUMCP_RUN_INDETERMINATE",
        504,
        { job_id: jobId, account: accountName, outcome_class: "indeterminate", pre_s1: false }
      );
    }

    const runCode = runRes?.code || "";
    const runStatus = runRes?.status || "";
    const runCharged = runRes?.data?.charged ?? runRes?.charged;
    invalidateIfCredentialError(runCode);

    if (isPromptUnsafe(runCode, runRes?.message)) {
      throw providerError("提示詞未通過安全過濾檢查 (VMCP_PROMPT_UNSAFE)", "VMCP_PROMPT_UNSAFE", 422, { job_id: jobId, account: accountName, pre_s1: false });
    }
    if (isIndeterminateCode(runCode, runStatus)) {
      throw providerError(runRes?.message || "video_job_run returned indeterminate state.", runCode || "VGPUMCP_RUN_INDETERMINATE", 502, {
        job_id: jobId,
        account: accountName,
        outcome_class: "indeterminate",
        // Surfaced for callers' retry policy only; this provider itself never retries an indeterminate outcome.
        teardown_code: runRes?.data?.teardown?.code ?? null,
        pre_s1: false,
      });
    }

    const isAccepted =
      runCode === "VMCP_JOB_ACCEPTED" ||
      (runStatus === "ok" && runRes?.data?.final === false);

    if (!isAccepted && runStatus !== "ok") {
      throw providerError(
        runRes?.message || `video_job_run refused (${runCode || runStatus})`,
        runCode || "VGPUMCP_RUN_REFUSED",
        runCode === "VMCP_JOB_BUSY" ? 503 : 502,
        {
          job_id: jobId,
          account: accountName,
          status: runStatus,
          charged: runCharged === true,
          pre_s1: runStatus === "not-run" && runCharged === false ? isPreS1AccountRejection(runCode, runStatus, false) : isPreS1AccountRejection(runCode, runStatus, runCharged),
        }
      );
    }

    acceptedRef.accepted = true;

    // 4. video_job_status polling (>= 30s interval in production)
    const timeoutAtMs = Date.now() + createArgs.exec_timeout_seconds * 1000 + 60_000;
    let statusRes;
    while (true) {
      await sleepFn(pollIntervalMs);
      try {
        const callOpts = await getCallOpts();
        statusRes = await client.callTool("video_job_status", { job_id: jobId }, callOpts);
      } catch (err) {
        invalidateIfCredentialError(err?.code);
        throw err;
      }
      const topCode = statusRes?.code || "";
      invalidateIfCredentialError(topCode);
      if (isIndeterminateCode(topCode, statusRes?.status)) {
        throw providerError(statusRes?.message || "Job status indeterminate.", topCode || "VGPUMCP_STATUS_INDETERMINATE", 502, {
          job_id: jobId,
          account: accountName,
          outcome_class: "indeterminate",
          pre_s1: false,
        });
      }
      const data = statusRes?.data || {};
      if (data.final === true) break;
      if (Date.now() >= timeoutAtMs) {
        throw providerError("Timed out polling vgpumcp job status.", "VGPUMCP_POLL_TIMEOUT_UNKNOWN", 504, {
          job_id: jobId,
          account: accountName,
          outcome_class: "indeterminate",
          pre_s1: false,
        });
      }
    }

    // Evaluate final receipt (never retry/failover post-acceptance)
    const rawResult = statusRes?.data?.result;
    const resultStatus = typeof rawResult === "string" ? rawResult : rawResult?.status;
    const resultCode = typeof rawResult === "object" ? rawResult?.code || statusRes?.code : statusRes?.code;
    const resultMsg = typeof rawResult === "object" ? rawResult?.message || statusRes?.message : statusRes?.message;
    invalidateIfCredentialError(resultCode);

    if (isPromptUnsafe(resultCode, resultMsg)) {
      throw providerError("提示詞未通過安全過濾檢查 (VMCP_PROMPT_UNSAFE)", "VMCP_PROMPT_UNSAFE", 422, {
        job_id: jobId,
        account: accountName,
        pre_s1: false,
      });
    }
    if (isIndeterminateCode(resultCode, resultStatus)) {
      throw providerError(resultMsg || "Job completed with indeterminate outcome.", resultCode || "VGPUMCP_JOB_INDETERMINATE", 502, {
        job_id: jobId,
        account: accountName,
        result_status: resultStatus,
        outcome_class: "indeterminate",
        // vgpumcp worstOf() carries the S6 teardown result next to the pipeline result. Surfaced for callers'
        // retry policy only; this provider itself never retries an indeterminate outcome.
        teardown_code: (typeof rawResult === "object" ? rawResult?.data?.teardown?.code : null) ?? statusRes?.data?.teardown?.code ?? null,
        pre_s1: false,
      });
    }
    if (resultStatus !== "ok") {
      throw providerError(resultMsg || `vgpumcp job ended with result=${resultStatus}`, resultCode || "VGPUMCP_JOB_FAILED", 502, {
        job_id: jobId,
        account: accountName,
        result_status: resultStatus,
        pre_s1: false,
      });
    }

    // 5. Fetch result.json + output/clip_1.png via MCP resources/read
    let resultJson = null;
    try {
      const callOpts = await getCallOpts();
      const resultRes = await client.readResource(`vgpumcp://jobs/${jobId}/result.json`, callOpts);
      const { first, meta, bytes } = normalizeResourcePayload(resultRes);
      if (bytes && (meta.bytes !== undefined || meta.sha256)) {
        if (meta.bytes !== undefined && bytes.length !== Number(meta.bytes)) {
          throw providerError("result.json byte-length mismatch.", "VGPUMCP_ARTIFACT_VERIFICATION_FAILED", 502);
        }
        if (meta.sha256) {
          const actual = createHash("sha256").update(bytes).digest("hex");
          if (actual !== String(meta.sha256).trim().toLowerCase()) {
            throw providerError("result.json SHA-256 verification failed.", "VGPUMCP_ARTIFACT_VERIFICATION_FAILED", 502);
          }
        }
      }
      const jsonText = first.text || bytes?.toString("utf8");
      if (jsonText) resultJson = JSON.parse(jsonText);
    } catch (err) {
      invalidateIfCredentialError(err?.code);
      if (err?.code === "VGPUMCP_ARTIFACT_VERIFICATION_FAILED") throw err;
    }

    let clipRes;
    try {
      const callOpts = await getCallOpts();
      clipRes = await client.readResource(`vgpumcp://jobs/${jobId}/output/clip_1.png`, callOpts);
    } catch (err) {
      invalidateIfCredentialError(err?.code);
      throw err;
    }
    const verified = verifyPngArtifact({ resourceResponse: clipRes, resultJson, clipIndex: 1 });

    const outputDir = params.outputDir || join(dataDir, "vgpumcp-txt2img");
    mkdirSync(outputDir, { recursive: true, mode: 0o700 });
    const outputPath = join(outputDir, `${params.taskId || jobId}.png`);
    writeFileSync(outputPath, verified.bytes, { mode: 0o600 });

    return {
      provider: "vgpumcp",
      backend: VGPUMCP_TXT2IMG_BACKEND,
      jobId,
      account: accountName,
      accountId: consentRes.data.account_id || credentials?.[0]?.account_id || null,
      outputPath,
      mimeType: "image/png",
      bytes: verified.bytes,
      bytesLength: verified.bytesLength,
      sha256: verified.sha256,
      width: FIXED_TXT2IMG_CANVAS.width,
      height: FIXED_TXT2IMG_CANVAS.height,
      receipt: resultJson || rawResult,
    };
  }

  return {
    provider: "vgpumcp",
    backend: VGPUMCP_TXT2IMG_BACKEND,
    accountPriority,
    isConfigured,
    health() {
      return {
        provider: "vgpumcp",
        backend: VGPUMCP_TXT2IMG_BACKEND,
        canvas: FIXED_TXT2IMG_CANVAS,
        account_priority: accountPriority,
        server_url: serverUrl,
        service_id: serviceId,
        runner: runnerPreference,
        configured: isConfigured(),
      };
    },
    generate(params) {
      return runSlot(async () => {
        if (typeof params?.onSlotAcquired === "function") {
          await params.onSlotAcquired();
        }
        const client = getTransportClient();
        const attemptErrors = [];
        // Optional: a caller re-submitting after an undecided session create may start at the NEXT account in priority order.
        const startAfter = params?.startAfterAccount ? accountPriority.indexOf(params.startAfterAccount) : -1;
        const orderedAccounts = startAfter >= 0
          ? [...accountPriority.slice(startAfter + 1), ...accountPriority.slice(0, startAfter + 1)]
          : accountPriority;
        for (const accountName of orderedAccounts) {
          if (BLOCKED_ACCOUNTS.has(accountName.toLowerCase())) continue;
          let credentials;
          try {
            credentials = await loadCredentialsForAccount(accountName);
          } catch (err) {
            if (CREDENTIAL_INVALIDATION_CODES.has(err?.code) || err?.details?.pre_s1 === true) {
              const acctId = resolveCanonicalAccountId(accountName, null, accountIdsOverride);
              if (acctId) tokenCache.delete(acctId);
              attemptErrors.push({ account: accountName, code: err.code || "VMCP_CREDENTIALS_EXPIRED" });
              continue;
            }
            throw err;
          }
          if (!credentials || !credentials.length) {
            attemptErrors.push({ account: accountName, code: "CREDENTIALS_MISSING" });
            continue;
          }
          try {
            return await runAttemptForAccount({ accountName, credentials, client, params });
          } catch (err) {
            if (CREDENTIAL_INVALIDATION_CODES.has(err?.code)) {
              const acctId = String(credentials?.[0]?.account_id || resolveCanonicalAccountId(accountName, null, accountIdsOverride)).toLowerCase();
              if (acctId) tokenCache.delete(acctId);
            }
            if (err?.details?.pre_s1 === true) {
              attemptErrors.push({ account: accountName, code: err.code || "PRE_S1_REFUSED" });
              continue;
            }
            throw err;
          }
        }
        throw providerError(
          "All prioritized vgpumcp accounts are unavailable or exhausted.",
          "VGPUMCP_ALL_ACCOUNTS_EXHAUSTED",
          503,
          { attempts: attemptErrors }
        );
      });
    },
    close() {
      tokenCache.clear();
      bunRunner?.close();
      bunRunner = null;
    },
  };
}
