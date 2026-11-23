#!/usr/bin/env bun
/**
 * Thin Bun stdio bridge for the official `vgpumcp/service` SDK.
 * Reads newline-delimited JSON requests on stdin and writes JSON responses on stdout.
 * Used when `VGPU_TXT2IMG_RUNNER=bun` (or auto-detected Bun + vgpumcp SDK); never logs secrets.
 */
import readline from "node:readline";
import { VgpuServiceClient, readServiceBearer } from "vgpumcp/service";
import { TokenSource } from "vgpumcp/token-source";
import { readPinnedCa } from "vgpumcp/proxy";

const clientCache = new Map();
const tokenSourceCache = new Map();

function sanitizeError(err) {
  return {
    code: err?.code || "VGPUMCP_RUNNER_ERROR",
    message: err?.message || String(err),
    status: Number(err?.status || 502),
    details: err?.details || null,
  };
}

function getTokenSource(accountsRoot, accountName) {
  const key = `${accountsRoot}::${accountName}`;
  if (!tokenSourceCache.has(key)) {
    tokenSourceCache.set(key, new TokenSource({ accountsRoot, account: accountName }));
  }
  return tokenSourceCache.get(key);
}

async function getClient(config) {
  const key = JSON.stringify([config.serverUrl, config.caPath, config.bearerPath, config.serviceId]);
  if (!clientCache.has(key)) {
    const bearer = await readServiceBearer(config.bearerPath);
    const ca = await readPinnedCa(config.caPath);
    const client = new VgpuServiceClient({
      serverUrl: config.serverUrl,
      serviceBearer: bearer,
      ca,
      serviceId: config.serviceId,
    });
    clientCache.set(key, client);
  }
  return clientCache.get(key);
}

async function resolveCredentialsHeader(config, accountName) {
  if (!accountName) return undefined;
  const source = getTokenSource(config.accountsRoot, accountName);
  const cred = await source.getCredential(accountName);
  return Array.isArray(cred) ? cred : [cred];
}

async function handleRequest(req) {
  const { op, config = {} } = req;
  if (op === "ping") {
    return { ok: true, runtime: "bun", version: typeof Bun !== "undefined" ? Bun.version : null };
  }
  const client = await getClient(config);
  const credentials = req.credentials || (await resolveCredentialsHeader(config, req.account));
  if (op === "call_tool") {
    const result = await client.callTool(req.name, req.args || {}, {
      credentials,
      timeoutMs: req.timeoutMs,
    });
    return { ok: true, result };
  }
  if (op === "read_resource") {
    const result = await client.readResource(req.uri, {
      credentials,
      timeoutMs: req.timeoutMs,
    });
    return { ok: true, result };
  }
  throw Object.assign(new Error(`Unsupported runner op: ${op}`), {
    code: "VGPUMCP_RUNNER_UNSUPPORTED_OP",
    status: 400,
  });
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch (err) {
    process.stdout.write(`${JSON.stringify({ id: null, ok: false, error: sanitizeError(err) })}\n`);
    return;
  }
  try {
    const payload = await handleRequest(req);
    process.stdout.write(`${JSON.stringify({ id: req.id ?? null, ...payload })}\n`);
  } catch (err) {
    process.stdout.write(`${JSON.stringify({ id: req.id ?? null, ok: false, error: sanitizeError(err) })}\n`);
  }
});
