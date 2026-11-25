import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";

export const DEFAULT_VGPU_CLIENT_BIN = "/usr/local/bin/vgpumcp-client";

export function resolveVgpuClientBin(env = process.env) {
  const configured = String(env?.VGPU_CLIENT_BIN || "").trim();
  return configured || DEFAULT_VGPU_CLIENT_BIN;
}

export const DEFAULT_DAV_SOCKET_PATH =
  process.env.STYLEMATCH_VGPUMCP_DAV_SOCKET ||
  process.env.VGPU_CLIENT_DAV_SOCKET ||
  (existsSync(resolveVgpuClientBin()) ? "/run/stylematch-ai/dav.sock" : null);

export function createWebDavSocketClient({ davSocketPath = DEFAULT_DAV_SOCKET_PATH, timeoutMs = 30000 } = {}) {
  if (!davSocketPath) return null;
  let defaultDavPrefix = "";

  function request(method, reqPath, headers = {}, body = null) {
    return new Promise((resolvePromise, reject) => {
      let cleanPath = reqPath.startsWith("/") ? reqPath : `/${reqPath}`;
      if (defaultDavPrefix && !cleanPath.startsWith("/dav/")) {
        const prefix = defaultDavPrefix.endsWith("/") ? defaultDavPrefix : `${defaultDavPrefix}/`;
        cleanPath = `${prefix}${cleanPath.replace(/^\//, "")}`;
      }
      const req = http.request({
        socketPath: davSocketPath,
        path: cleanPath,
        method,
        headers: {
          ...headers,
          ...(body ? { "Content-Length": Buffer.byteLength(body) } : {}),
        },
        timeout: timeoutMs,
      }, (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const resBuffer = Buffer.concat(chunks);
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolvePromise({ statusCode: res.statusCode, headers: res.headers, body: resBuffer });
          } else {
            const bodyText = resBuffer.toString("utf8");
            let parsedCode = null;
            try {
              const parsed = JSON.parse(bodyText);
              parsedCode = parsed?.code || parsed?.error_code || parsed?.error?.code || parsed?.data?.code || null;
            } catch {
              // Non-JSON WebDAV error body
            }
            const vgpumcpCode = parsedCode
              || (bodyText.includes("VMCP_WORKSPACE_FULL") ? "VMCP_WORKSPACE_FULL" : null)
              || (res.statusCode === 507 ? "VMCP_WORKSPACE_FULL" : null);
            const err = new Error(`WebDAV HTTP ${res.statusCode}: ${bodyText.slice(0, 500)}`);
            err.statusCode = res.statusCode;
            err.code = "WEBDAV_REQUEST_FAILED";
            if (vgpumcpCode) err.vgpumcpCode = vgpumcpCode;
            err.details = {
              outcome_class: "not-run",
              status_code: res.statusCode,
              ...(vgpumcpCode ? { vgpumcp_code: vgpumcpCode } : {}),
            };
            reject(err);
          }
        });
      });
      req.on("error", (err) => {
        const error = new Error(`WebDAV socket error on ${davSocketPath}: ${err.message}`);
        error.code = "WEBDAV_SOCKET_ERROR";
        error.cause = err;
        reject(error);
      });
      req.on("timeout", () => {
        req.destroy();
        const err = new Error(`WebDAV socket request timed out after ${timeoutMs}ms`);
        err.code = "WEBDAV_TIMEOUT";
        reject(err);
      });
      if (body) req.write(body);
      req.end();
    });
  }

  return {
    davSocketPath,
    setDavPrefix(prefix) { defaultDavPrefix = prefix; },
    getDavPrefix() { return defaultDavPrefix; },
    async putInput(relativePath, buffer, contentType = "image/png") {
      try {
        await request("PUT", relativePath, { "Content-Type": contentType }, buffer);
        return relativePath;
      } catch (err) {
        if (err && typeof err === "object") {
          err.details = { ...(err.details || {}), outcome_class: "not-run" };
        }
        throw err;
      }
    },
    async getOutput(relativePath) {
      const res = await request("GET", relativePath);
      return res.body;
    },
    async deletePath(relativePath) {
      const target = typeof relativePath === "string" ? relativePath.trim() : "";
      if (!target || target === "/" || /^\/dav\/[^/]+\/?$/.test(target)) return false;
      try {
        await request("DELETE", target);
        return true;
      } catch {
        // Best-effort cleanup: ignore 404/405/network/timeout errors so cleanup never fails a job.
        return false;
      }
    },
    async ping() {
      try {
        const res = await request("GET", "/");
        return res.statusCode >= 200 && res.statusCode < 400;
      } catch {
        return false;
      }
    },
  };
}

export function isWorkspaceFullError(error) {
  if (!error) return false;
  if (error.statusCode === 507 || error.details?.status_code === 507) return true;
  const vCode = error.vgpumcpCode || error.details?.vgpumcp_code || "";
  if (vCode === "VMCP_WORKSPACE_FULL") return true;
  return String(error.message || "").includes("VMCP_WORKSPACE_FULL");
}

export function extractWorkspaceToken(wsData, prefix) {
  if (wsData && typeof wsData === "object") {
    const direct = wsData.token || wsData.workspace_token || wsData.workspace_id || wsData.cache_id || wsData.id;
    if (typeof direct === "string" && direct.trim()) return direct.trim();
  }
  const m = String(prefix || "").match(/^\/dav\/([^/]+)\/?/);
  return m ? m[1] : null;
}

export function isWorkspaceRootPath(targetPath) {
  const clean = String(targetPath || "").trim();
  return !clean || clean === "/" || /^\/dav\/[^/]+\/?$/.test(clean);
}

export function markPreExecWebDavError(error) {
  if (!error || typeof error !== "object") return error;
  const vgpumcpCode = error.vgpumcpCode
    || error.details?.vgpumcp_code
    || (isWorkspaceFullError(error) ? "VMCP_WORKSPACE_FULL" : null);
  error.details = {
    ...(error.details || {}),
    outcome_class: "not-run",
    ...(error.statusCode ? { status_code: error.statusCode } : {}),
    ...(vgpumcpCode ? { vgpumcp_code: vgpumcpCode } : {}),
  };
  return error;
}

/**
 * Manages WebDAV workspace provisioning, VMCP_WORKSPACE_FULL rotation, in-flight guards, and cleanup.
 */
export function createWebDavStager({ webdavClient = null, callTool = null } = {}) {
  const workspaceInFlightCounts = new Map();

  function getWorkspaceInFlightCount(token) {
    return workspaceInFlightCounts.get(token || "") || 0;
  }

  function trackWorkspaceInFlight(token, delta) {
    const key = token || "";
    const next = Math.max(0, (workspaceInFlightCounts.get(key) || 0) + delta);
    if (next === 0) workspaceInFlightCounts.delete(key);
    else workspaceInFlightCounts.set(key, next);
  }

  function jobOutputDavDir(prefixOrInputPath, jobId) {
    if (!jobId) return null;
    const pfx = String(prefixOrInputPath || "").match(/^(\/dav\/[^/]+\/)/)?.[1] || webdavClient?.getDavPrefix() || "";
    return pfx ? `${pfx}outputs/${jobId}` : `outputs/${jobId}`;
  }

  async function cleanupPaths(paths) {
    if (!webdavClient || typeof webdavClient.deletePath !== "function") return;
    const seen = new Set();
    for (const p of paths || []) {
      const target = typeof p === "string" ? p.trim() : "";
      if (!target || isWorkspaceRootPath(target) || seen.has(target)) continue;
      seen.add(target);
      try {
        await webdavClient.deletePath(target);
      } catch {
        // Best-effort cleanup never fails a job.
      }
    }
  }

  async function provisionPrefix(acct, { forceFresh = false, previousPrefix = "", previousWorkspace = null } = {}) {
    if (!webdavClient) return { prefix: "", workspace: null };
    if (forceFresh) {
      const prevToken = extractWorkspaceToken(previousWorkspace, previousPrefix);
      if (getWorkspaceInFlightCount(prevToken) > 0) {
        return { prefix: previousPrefix, workspace: previousWorkspace, blockedByInFlight: true };
      }
      if (prevToken && typeof callTool === "function") {
        try {
          await callTool(acct, "vgpumcp_cache_close", { token: prevToken });
        } catch {
          // Best-effort: server may not expose vgpumcp_cache_close or workspace is already closed.
        }
      }
      webdavClient.setDavPrefix("");
    }
    let prefix = webdavClient.getDavPrefix() || "";
    let workspace = null;
    if (forceFresh && typeof callTool === "function") {
      const freshSubjectId = `stylematch_${Date.now()}_${randomUUID().slice(0, 8)}`;
      try {
        const ws = await callTool(acct, "vgpumcp_cache_provision", { subject_id: freshSubjectId });
        if (ws?.status === "ok") {
          workspace = ws.data || null;
          if (ws?.data?.dav_path) {
            prefix = ws.data.dav_path;
            webdavClient.setDavPrefix(prefix);
          }
          return { prefix, workspace };
        }
      } catch {
        // Fall through to empty-args provision if server rejects subject_id argument.
      }
    }
    if (typeof callTool === "function") {
      try {
        const ws = await callTool(acct, "vgpumcp_cache_provision", {});
        workspace = ws?.data || workspace;
        if (ws?.data?.dav_path) {
          prefix = ws.data.dav_path;
          webdavClient.setDavPrefix(prefix);
        }
      } catch {
        // Provisioning not supported or already provisioned.
      }
    }
    return { prefix, workspace };
  }

  async function stageFiles(acct, files) {
    let { prefix, workspace } = await provisionPrefix(acct, { forceFresh: false });
    const attemptUpload = async (activePrefix) => {
      const uploadedPaths = [];
      for (const item of files) {
        const fullDavPath = activePrefix ? `${activePrefix}${item.relPath}` : item.relPath;
        const payload = item.bytes ?? readFileSync(item.filePath);
        await webdavClient.putInput(fullDavPath, payload);
        uploadedPaths.push(fullDavPath);
      }
      return uploadedPaths;
    };
    try {
      const uploadedPaths = await attemptUpload(prefix);
      return { prefix, workspace, uploadedPaths };
    } catch (firstErr) {
      if (!isWorkspaceFullError(firstErr)) {
        throw markPreExecWebDavError(firstErr);
      }
      const rotated = await provisionPrefix(acct, {
        forceFresh: true,
        previousPrefix: prefix,
        previousWorkspace: workspace,
      });
      if (rotated.blockedByInFlight) {
        throw markPreExecWebDavError(firstErr);
      }
      prefix = rotated.prefix;
      workspace = rotated.workspace;
      try {
        const uploadedPaths = await attemptUpload(prefix);
        return { prefix, workspace, uploadedPaths };
      } catch (retryErr) {
        throw markPreExecWebDavError(retryErr);
      }
    }
  }

  return {
    webdavClient,
    getWorkspaceInFlightCount,
    trackWorkspaceInFlight,
    jobOutputDavDir,
    cleanupPaths,
    provisionPrefix,
    stageFiles,
  };
}
