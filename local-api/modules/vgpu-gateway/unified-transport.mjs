import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import https from "node:https";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BLOCKED_VGPU_ACCOUNT_LABELS,
  CREDENTIAL_INVALIDATION_CODES,
  DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS,
  NON_RETRYABLE_INPUT_CODES,
  PRE_S1_FAILOVER_CODES,
  VIDEOMCP_PRE_S1_FAILOVER_CODES,
  accountArgv,
  accountGroupKey,
  buildCredentialsHeader,
  parseAccountGroupKey,
  parseStartupAccountFailure,
  resolveMaxAccountsPerJob,
  resolveVideoMcpAccountPriority,
} from "./account-token-pool.mjs";
import {
  isIndeterminateCode,
  normalizeWarmRenewResult,
  normalizeWarmStopResult,
  normalizeWarmToolException,
  providerError,
} from "./receipt-normalizer.mjs";
import {
  DEFAULT_DAV_SOCKET_PATH,
  createWebDavSocketClient,
  createWebDavStager,
  resolveVgpuClientBin,
} from "./webdav-staging.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const HEX64_RE = /^[a-f0-9]{64}$/u;

export const MCP_APPS_PATH = "/etc/opencode/mcp-apps.json";
export const DEFAULT_TOOL_TIMEOUT_MS = 15_000;
export const RUN_TOOL_TIMEOUT_MS = 120_000;
const MCP_PROTOCOL_VERSION = "2025-06-18";

export function readServiceBearerToken({ bearer, bearerPath, env = process.env } = {}) {
  const inline = String(bearer || env?.VGPU_SERVICE_BEARER || "").trim().toLowerCase();
  if (HEX64_RE.test(inline)) return inline;
  if (bearerPath && existsSync(bearerPath)) {
    const fileToken = readFileSync(bearerPath, "utf8").trim().toLowerCase();
    if (HEX64_RE.test(fileToken)) return fileToken;
  }
  return null;
}

export function resolveCaPem({ caPem, caPath } = {}) {
  if (caPem) return caPem;
  if (caPath && existsSync(caPath)) return readFileSync(caPath, "utf8");
  return null;
}

export function validateHttpsEndpoint(serverUrl) {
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

export function createFifoSlotQueue() {
  let queueTail = Promise.resolve();
  return function runSlot(fn) {
    const next = queueTail.then(fn, fn);
    queueTail = next.catch(() => {});
    return next;
  };
}

export function isPreS1AccountRejection(code, status, charged) {
  if (NON_RETRYABLE_INPUT_CODES.has(code) || isIndeterminateCode(code, status)) return false;
  if (PRE_S1_FAILOVER_CODES.has(code)) return true;
  if (status === "not-run" && charged === false && code !== "VMCP_JOB_BUSY") return true;
  return false;
}

export function extractFailoverErrorCode(errOrResult) {
  if (!errOrResult) return null;
  const candidates = [
    errOrResult.details?.result?.code,
    errOrResult.details?.vmcp_code,
    errOrResult.code,
  ];
  return candidates.find((code) => code && VIDEOMCP_PRE_S1_FAILOVER_CODES.has(code))
    || candidates.find(Boolean)
    || null;
}

export function isPreS1FailoverCandidate(errOrResult) {
  if (!errOrResult) return false;
  const outcomeClass = errOrResult.details?.outcome_class || errOrResult.status;
  if (outcomeClass === "indeterminate") return false;
  if (errOrResult.code === "VIDEOMCP_TIMEOUT" || errOrResult.code === "VIDEOMCP_INDETERMINATE") return false;
  const code = extractFailoverErrorCode(errOrResult);
  return Boolean(code && VIDEOMCP_PRE_S1_FAILOVER_CODES.has(code));
}

/**
 * Pure Node.js MCP Streamable HTTP (2025-06-18) client over pinned TLS CA & IPv4 LAN.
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
        ...(serviceBearer ? { "x-vgpu-service-authorization": `Bearer ${serviceBearer}` } : {}),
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
        },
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
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: "stylematch-local-api", version: "1.0.0" },
        },
      },
      { credentialsHeader },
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
        { credentialsHeader: credentials, timeoutMs },
      );
      const result = unwrapRpcResult(resp, `tools/call:${name}`);
      if (result?.structuredContent && typeof result.structuredContent === "object" && Object.keys(result.structuredContent).length > 0) {
        return result.structuredContent;
      }
      const text = result?.content?.find((item) => typeof item?.text === "string")?.text;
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
        { credentialsHeader: credentials, timeoutMs },
      );
      return unwrapRpcResult(resp, `resources/read:${uri}`);
    },
  };
}

/**
 * Stdio JSON bridge client spawning `bun local-api/modules/vgpu-gateway/vgpumcp-service-runner.mjs`.
 */
export function createBunRunnerClient({
  bunBin = process.env.BUN_BIN || "bun",
  runnerPath = join(__dirname, "./vgpumcp-service-runner.mjs"),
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

/** The registered stdio command of `vgpumcp-client` / `videomcp`; fails loud when absent or disabled. */
export function resolveVideoMcpCommand(mcpAppsPath = MCP_APPS_PATH, { account, env = process.env } = {}) {
  const envCmd = env.VIDEOMCP_COMMAND || env.VGPU_CLIENT_COMMAND;
  if (envCmd) {
    try {
      const parsed = JSON.parse(envCmd);
      if (Array.isArray(parsed) && parsed.length) return parsed.map(String);
    } catch {
      return envCmd.split(/\s+/).filter(Boolean);
    }
  }
  const explicitBin = String(env.VGPU_CLIENT_BIN || "").trim();
  const clientBin = resolveVgpuClientBin(env);
  if (explicitBin || existsSync(clientBin)) {
    const accountsRoot = env.VGPU_CLIENT_ACCOUNTS_ROOT || "/opt/stylematch-ai/config/accounts";
    const ca = env.VGPU_CLIENT_CA || "/opt/stylematch-ai/config/server-ca.pem";
    const server = env.VGPU_CLIENT_SERVER || "https://192.168.100.141:8100/mcp";
    const davSocket = env.STYLEMATCH_VGPUMCP_DAV_SOCKET || env.VGPU_CLIENT_DAV_SOCKET || "/run/stylematch-ai/dav.sock";
    const selected = account
      ? parseAccountGroupKey(account)
      : resolveVideoMcpAccountPriority(env).slice(0, resolveMaxAccountsPerJob(env.STYLEMATCH_VGPU_MAX_ACCOUNTS_PER_JOB));
    if (!selected.length || selected.some((label) => BLOCKED_VGPU_ACCOUNT_LABELS.has(label.toLowerCase()))) {
      throw providerError("Account miatlab.api is blocked.", "VGPU_ACCOUNT_BLOCKED", 500);
    }
    return [
      clientBin,
      "stdio",
      "--accounts-root", accountsRoot,
      "--ca", ca,
      "--server", server,
      "--dav-socket", davSocket,
      ...accountArgv(selected),
    ];
  }
  let registry;
  try {
    registry = JSON.parse(readFileSync(mcpAppsPath, "utf8"));
  } catch (error) {
    if (mcpAppsPath === MCP_APPS_PATH && existsSync("/opt/opencode-apps/videomcp/bin/videomcp-stdio")) {
      return ["/opt/opencode-apps/videomcp/bin/videomcp-stdio"];
    }
    throw providerError("The MCP app registry could not be read.", "VIDEOMCP_NOT_REGISTERED", 503, { path: mcpAppsPath, cause: error.message });
  }
  const app = registry?.apps?.videomcp;
  if (!app || app.enabled === false || !Array.isArray(app.command) || !app.command.length) {
    if (mcpAppsPath === MCP_APPS_PATH && existsSync("/opt/opencode-apps/videomcp/bin/videomcp-stdio")) {
      return ["/opt/opencode-apps/videomcp/bin/videomcp-stdio"];
    }
    throw providerError("The videomcp MCP app is not registered or is disabled.", "VIDEOMCP_NOT_REGISTERED", 503, { path: mcpAppsPath });
  }
  return app.command.map(String);
}

/**
 * One long-lived MCP stdio client (JSON-RPC 2.0, newline-delimited).
 */
export function createStdioMcpClient({ command, timeouts = {}, spawnOptions = {} } = {}) {
  const defaultTimeout = timeouts.default ?? DEFAULT_TOOL_TIMEOUT_MS;
  const runTimeout = timeouts.run ?? RUN_TOOL_TIMEOUT_MS;
  let child = null;
  let ready = null;
  let initialized = false;
  let stderrTail = "";
  let nextId = 1;
  let buffer = "";
  const pending = new Map();

  function failAll(error) {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  }
  function send(message) { child.stdin.write(`${JSON.stringify(message)}\n`); }
  function rpc(method, params, timeoutMs, onTimeout) {
    const id = nextId++;
    return new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(onTimeout());
      }, timeoutMs);
      pending.set(id, { resolve: resolvePromise, reject, timer });
      send({ jsonrpc: "2.0", id, method, params });
    });
  }
  function onData(chunk) {
    buffer += chunk;
    for (let index = buffer.indexOf("\n"); index >= 0; index = buffer.indexOf("\n")) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      const entry = message.id == null ? null : pending.get(message.id);
      if (!entry) continue;
      pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.error) {
        const outcomeClass = message.error.data?.class || "failed";
        entry.reject(providerError(`videomcp bridge error: ${message.error.message}`, outcomeClass === "indeterminate" ? "VIDEOMCP_INDETERMINATE" : "VIDEOMCP_BRIDGE_ERROR", 502, {
          outcome_class: outcomeClass,
          vmcp_code: message.error.data?.code || null,
          message: message.error.message,
        }));
      } else {
        entry.resolve(message.result);
      }
    }
  }
  function start() {
    const [file, ...args] = command || resolveVideoMcpCommand();
    initialized = false;
    stderrTail = "";
    child = spawn(file, args, { stdio: ["pipe", "pipe", "pipe"], ...spawnOptions });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", onData);
    child.stderr.on("data", (chunk) => {
      stderrTail = `${stderrTail}${chunk.toString("utf8")}`.slice(-2000);
    });
    const lost = (cause) => {
      const wasInitialized = initialized;
      const stderrCopy = stderrTail;
      child = null; ready = null; initialized = false; buffer = "";
      if (!wasInitialized) {
        const codeMatch = stderrCopy.match(/\b(VGPU_CLIENT_[A-Z0-9_]+|VMCP_[A-Z0-9_]+)\b/);
        failAll(providerError("videomcp stdio bridge failed during initialize.", "VIDEOMCP_UNAVAILABLE", 503, {
          outcome_class: "not-run",
          vmcp_code: codeMatch ? codeMatch[1] : null,
          startup_account_failure: parseStartupAccountFailure(stderrCopy),
          cause,
        }));
        return;
      }
      failAll(providerError("videomcp stdio bridge exited.", "VIDEOMCP_INDETERMINATE", 502, { outcome_class: "indeterminate", cause }));
    };
    child.on("exit", (code, signal) => lost(`exit ${code ?? signal}`));
    child.on("error", (error) => lost(error.message));
    ready = rpc("initialize", { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "stylematch-local-api", version: "1.0.0" } }, defaultTimeout,
      () => providerError("videomcp initialize timed out.", "VIDEOMCP_UNAVAILABLE", 503, { outcome_class: "not-run" }))
      .then(() => {
        initialized = true;
        send({ jsonrpc: "2.0", method: "notifications/initialized" });
      });
    ready.catch(() => { if (child) child.kill(); });
    return ready;
  }

  return {
    get pid() { return child?.pid ?? null; },
    async callTool(name, body) {
      if (!child) start();
      try {
        await ready;
      } catch (error) {
        throw error.details?.outcome_class ? error : providerError("videomcp is unavailable.", "VIDEOMCP_UNAVAILABLE", 503, { outcome_class: "not-run", cause: error.message });
      }
      const timeoutMs = name === "video_job_run" ? runTimeout : defaultTimeout;
      const result = await rpc("tools/call", { name, arguments: body }, timeoutMs,
        () => providerError(`videomcp ${name} timed out after ${timeoutMs} ms.`, "VIDEOMCP_TIMEOUT", 504, { outcome_class: "indeterminate", tool: name, timeout_ms: timeoutMs }));
      if (result?.structuredContent) return result.structuredContent;
      try {
        return JSON.parse(result?.content?.[0]?.text);
      } catch {
        throw providerError("videomcp returned no ToolResult.", "VIDEOMCP_RESPONSE_INVALID", 502, { outcome_class: "indeterminate" });
      }
    },
    close() {
      if (child) {
        child.stdin.end();
        child.kill();
      }
    },
  };
}

/**
 * Manages per-group stdio MCP clients and pre-S1 startup account replacement/failover.
 */
export function createStdioAccountRouter({
  configuredAccounts = [],
  accountList = [],
  command = null,
  timeouts = undefined,
  callTool = null,
  mcpAppsPath = MCP_APPS_PATH,
  log = (line) => console.warn(line),
} = {}) {
  const singleClient = !callTool && command
    ? createStdioMcpClient({ command, timeouts })
    : null;
  const clientsByAccount = new Map();
  const groupReplacements = new Map();
  const effectiveGroupKey = (key) => groupReplacements.get(key) || key;

  function clientForAccount(account) {
    if (singleClient) return singleClient;
    const key = effectiveGroupKey(account || accountList[0]);
    if (!clientsByAccount.has(key)) {
      clientsByAccount.set(key, createStdioMcpClient({
        command: resolveVideoMcpCommand(mcpAppsPath, { account: key }),
        timeouts,
      }));
    }
    return clientsByAccount.get(key);
  }

  function replacementGroup(key, failedLabel) {
    const labels = parseAccountGroupKey(key);
    const kept = labels.filter((label) => label.toLowerCase() !== String(failedLabel).toLowerCase());
    if (kept.length === labels.length) return null;
    const lastIndex = Math.max(...labels.map((label) => configuredAccounts.indexOf(label)));
    const next = configuredAccounts.slice(lastIndex + 1).find((label) => !labels.includes(label));
    const result = next ? [...kept, next] : kept;
    return result.length ? accountGroupKey(result) : null;
  }

  async function callToolForAccount(account, name, body) {
    const key = effectiveGroupKey(account || accountList[0]);
    if (callTool) return callTool(name, body, { account: key, accounts: parseAccountGroupKey(key) });
    try {
      return await clientForAccount(key).callTool(name, body);
    } catch (error) {
      const failed = error?.details?.startup_account_failure;
      if (singleClient || !failed || error.details?.outcome_class !== "not-run") throw error;
      const replacement = replacementGroup(key, failed.account);
      log(`[vgpumcp] stdio start-up refused account ${failed.account} (${failed.code}); dropped from group ${key}${replacement ? `, retrying once with ${replacement}` : ", no replacement left"}`);
      if (!replacement) throw error;
      clientsByAccount.get(key)?.close();
      clientsByAccount.delete(key);
      groupReplacements.set(account || accountList[0], replacement);
      return clientForAccount(replacement).callTool(name, body);
    }
  }

  return {
    effectiveGroupKey,
    callToolForAccount,
    close() {
      singleClient?.close();
      for (const c of clientsByAccount.values()) c.close();
      clientsByAccount.clear();
    },
  };
}

/**
 * A42 Unified Transport: HTTPS/Bun MCP service runner, stdio bridge, WebDAV staging, and FIFO slot queue.
 */
export function createUnifiedTransport(options = {}) {
  const env = options.env || process.env;
  const serverUrl = options.serverUrl || env.VGPU_CLIENT_SERVER || "https://192.168.100.141:8100/mcp";
  const serviceId = options.serviceId || env.VGPU_SERVICE_ID || "stylematch-main";
  const caPath = options.caPath || env.VGPU_CLIENT_CA || "/opt/stylematch-main/config/server-ca.pem";
  const bearerPath = options.bearerPath || env.VGPU_SERVICE_BEARER_FILE || "/opt/stylematch-main/config/vgpu-service-bearer";
  const accountsRoot = options.accountsRoot || env.VGPU_CLIENT_ACCOUNTS_ROOT || "/opt/stylematch-main/config/accounts";
  const runnerPreference = options.runner || env.VGPU_TXT2IMG_RUNNER || "http";
  const davSocketPath = options.davSocketPath !== undefined ? options.davSocketPath : DEFAULT_DAV_SOCKET_PATH;
  const webdavClient = options.webdavClient || (davSocketPath ? createWebDavSocketClient({ davSocketPath }) : null);
  const runSlot = createFifoSlotQueue();
  let bunRunner = null;

  function isConfigured(tokenPool) {
    if (options.executor || options.callTool) return true;
    try {
      validateHttpsEndpoint(serverUrl);
    } catch {
      return false;
    }
    if (runnerPreference === "bun") {
      return existsSync(caPath) && Boolean(readServiceBearerToken({ bearer: options.serviceBearer, bearerPath, env }));
    }
    const bearer = readServiceBearerToken({ bearer: options.serviceBearer, bearerPath, env });
    const ca = resolveCaPem({ caPem: options.caPem, caPath });
    return Boolean(bearer && ca && tokenPool?.hasDiskCredentials?.());
  }

  function getMcpClient() {
    if (options.executor) return options.executor;
    if (runnerPreference === "bun") {
      if (!bunRunner) {
        bunRunner = createBunRunnerClient({
          config: { serverUrl, caPath, bearerPath, accountsRoot, serviceId },
        });
      }
      return bunRunner;
    }
    const serviceBearer = readServiceBearerToken({ bearer: options.serviceBearer, bearerPath, env });
    const caPem = resolveCaPem({ caPem: options.caPem, caPath });
    if (!serviceBearer || !caPem) {
      throw providerError("vgpumcp HTTPS client is not configured (missing service bearer or pinned CA).", "VGPUMCP_NOT_CONFIGURED", 503);
    }
    return createNodeHttpsMcpClient({ serverUrl, caPem, serviceBearer });
  }

  function getServiceAuthorization() {
    const token = readServiceBearerToken({ bearer: options.serviceBearer, bearerPath, env });
    return token ? `Bearer ${token}` : null;
  }

  async function callWarmTool(toolName, args, {
    tokenPool,
    listKey,
    fallbackCode,
    refreshMarginSeconds = DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS,
  } = {}) {
    const serviceAuthorization = getServiceAuthorization();
    const serviceHeaders = serviceAuthorization ? { "x-vgpu-service-authorization": serviceAuthorization } : null;
    if (options.callTool) {
      const accountList = (tokenPool?.accountPriority || []).slice(0, tokenPool?.maxAccountsPerJob || 16);
      const labelById = (accountId) => tokenPool?.labelForId?.(accountId, accountList) || null;
      try {
        const res = await options.callTool(toolName, args, {
          account: accountGroupKey(accountList),
          accounts: accountList,
          ...(serviceHeaders ? { headers: serviceHeaders, serviceAuthorization } : {}),
        });
        return listKey === "renewed"
          ? normalizeWarmRenewResult(res, labelById)
          : normalizeWarmStopResult(res, labelById);
      } catch (err) {
        return normalizeWarmToolException(err, listKey, fallbackCode);
      }
    }
    if (!isConfigured(tokenPool)) {
      return { status: "unsupported", outcome_class: "not-run", code: "VGPUMCP_NOT_CONFIGURED", [listKey]: [] };
    }
    const entries = await tokenPool.loadAllWarmCredentialsGroup({ refreshMarginSeconds });
    if (!entries.length) {
      return { status: "empty", outcome_class: "empty", code: "CREDENTIALS_MISSING", [listKey]: [] };
    }
    const labelById = (accountId) => {
      const normalized = String(accountId || "").trim().toLowerCase();
      return entries.find((entry) => String(entry.credential.account_id).toLowerCase() === normalized)?.label || null;
    };
    const credentials = buildCredentialsHeader(entries);
    const callOpts = {
      account: entries[0].label,
      accounts: entries.map((entry) => entry.label),
      credentials,
      ...(serviceHeaders ? { headers: serviceHeaders, serviceAuthorization } : {}),
    };
    try {
      const client = getMcpClient();
      const res = await client.callTool(toolName, args, callOpts);
      if (CREDENTIAL_INVALIDATION_CODES.has(String(res?.code || ""))) {
        tokenPool.invalidateGroup(entries);
      }
      return listKey === "renewed"
        ? normalizeWarmRenewResult(res, labelById)
        : normalizeWarmStopResult(res, labelById);
    } catch (err) {
      if (CREDENTIAL_INVALIDATION_CODES.has(String(err?.code || ""))) {
        tokenPool.invalidateGroup(entries);
      }
      return normalizeWarmToolException(err, listKey, fallbackCode);
    }
  }

  return {
    serverUrl,
    serviceId,
    caPath,
    bearerPath,
    accountsRoot,
    runnerPreference,
    davSocketPath,
    webdavClient,
    runSlot,
    isConfigured,
    getMcpClient,
    getServiceAuthorization,
    callWarmTool,
    createWebDavStager: (callToolFn) => createWebDavStager({ webdavClient, callTool: callToolFn }),
    close() {
      bunRunner?.close();
      bunRunner = null;
    },
  };
}
