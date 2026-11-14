#!/usr/bin/env node
/**
 * VideoMCP Stdio Bridge Wrapper & Provenance Observer
 *
 * Runs on WSL under Key 1 (forced-command).
 * Acts as a transparent JSON-RPC 2.0 stdio proxy between CT100 StdioClient and
 * the installed VideoMCP stdio launcher (/opt/opencode-apps/videomcp/bin/videomcp-stdio).
 *
 * Security & Provenance Invariants (B1):
 * 1. Passes all MCP JSON-RPC protocol messages untouched and unmutated.
 * 2. When a `tools/call` request for `video_job_create` is observed:
 *    - Captures the request ID and extracts the staging ID from `reference_images[0]`.
 * 3. When the successful response arrives from videomcp-stdio:
 *    - Extracts `data.job_id`.
 *    - Atomically writes a trusted create record to `staging/created_jobs/<job_id>.json`.
 * 4. This establishes process-level proof on WSL that `job_id` was created by the
 *    authenticated Key 1 SSH session using that specific `stage_id`, preventing
 *    foreign jobs with identical image bytes from being bound.
 */

import { spawn } from "node:child_process";
import {
  closeSync,
  constants,
  existsSync,
  linkSync,
  mkdirSync,
  openSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";

const DEFAULT_STAGING_DIR = join(homedir(), ".cache", "scratch", "videomcp", "staging");
const STAGING_DIR = process.env.VMCP_STAGING_DIR || DEFAULT_STAGING_DIR;
const CREATED_JOBS_DIR = join(STAGING_DIR, "created_jobs");

const DEFAULT_LAUNCHER = "/opt/opencode-apps/videomcp/bin/videomcp-stdio";
const LAUNCHER_BIN = process.env.VMCP_LAUNCHER_BIN || DEFAULT_LAUNCHER;

// Ensure created_jobs directory exists with 0700 permissions
mkdirSync(CREATED_JOBS_DIR, { recursive: true, mode: 0o700 });

// Pending requests map: requestId -> { stageId, stagedPath }
const pendingCreateRequests = new Map();

// Spawn backend launcher
const child = spawn(LAUNCHER_BIN, process.argv.slice(2), {
  stdio: ["pipe", "pipe", "inherit"],
  env: {
    ...process.env,
    HOME: process.env.HOME || homedir(),
    XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || "/run/user/1000",
    VMCP_COLAB_BIN: process.env.VMCP_COLAB_BIN || join(homedir(), ".local", "bin", "colab"),
  },
});

child.on("error", (err) => {
  console.error(`[vmcp-stdio-wrapper] Failed to spawn launcher ${LAUNCHER_BIN}:`, err.message);
  process.exit(1);
});

child.on("close", (code) => {
  process.exit(code ?? 0);
});

// Process stdin (CT100 -> Launcher)
const rlStdin = createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
  terminal: false,
});

rlStdin.on("line", (line) => {
  if (!line.trim()) return;
  try {
    const msg = JSON.parse(line);
    if (msg.method === "tools/call" && msg.params?.name === "video_job_create") {
      const args = msg.params.arguments || {};
      const refImg = Array.isArray(args.reference_images) ? args.reference_images[0] : null;
      if (typeof refImg === "string") {
        const fileBase = basename(refImg);
        const match = fileBase.match(/^([a-zA-Z0-9_-]+)\.png$/);
        if (match) {
          pendingCreateRequests.set(String(msg.id), {
            stageId: match[1],
            stagedPath: refImg,
            timestamp: new Date().toISOString(),
          });
        }
      }
    }
  } catch {}

  // Forward untouched to child
  child.stdin.write(line + "\n");
});

rlStdin.on("close", () => {
  try { child.stdin.end(); } catch {}
});

// Process stdout (Launcher -> CT100)
const rlStdout = createInterface({
  input: child.stdout,
  crlfDelay: Infinity,
  terminal: false,
});

rlStdout.on("line", (line) => {
  if (!line.trim()) return;
  try {
    const msg = JSON.parse(line);
    const reqId = msg.id != null ? String(msg.id) : null;
    if (reqId && pendingCreateRequests.has(reqId)) {
      const pending = pendingCreateRequests.get(reqId);
      pendingCreateRequests.delete(reqId);

      // Check if response indicates success
      let payload = null;
      if (msg.result?.structuredContent) {
        payload = msg.result.structuredContent;
      } else if (msg.result?.content?.[0]?.text) {
        try { payload = JSON.parse(msg.result.content[0].text); } catch {}
      } else if (msg.result) {
        payload = msg.result;
      }
      const jobId = payload?.data?.job_id || payload?.job_id;
      if (jobId && typeof jobId === "string") {
        recordTrustedJobCreation(jobId, pending.stageId, pending.stagedPath);
      }
    }
  } catch {}

  // Forward untouched to stdout
  process.stdout.write(line + "\n");
});

function recordTrustedJobCreation(jobId, stageId, stagedPath) {
  try {
    const record = {
      job_id: jobId,
      stage_id: stageId,
      staged_path: stagedPath,
      created_at: new Date().toISOString(),
      source: "vmcp-stdio-wrapper",
    };
    const targetFile = join(CREATED_JOBS_DIR, `${jobId}.json`);
    const tmpFile = join(CREATED_JOBS_DIR, `.${jobId}.${Date.now()}.tmp`);
    writeFileSync(tmpFile, JSON.stringify(record, null, 2) + "\n", { mode: 0o600 });
    try {
      linkSync(tmpFile, targetFile);
      unlinkSync(tmpFile);
    } catch (linkErr) {
      if (linkErr.code === "EEXIST") {
        unlinkSync(tmpFile);
      } else {
        throw linkErr;
      }
    }
  } catch (err) {
    console.error(`[vmcp-stdio-wrapper] Failed to record trusted job creation for ${jobId}:`, err.message);
  }
}
