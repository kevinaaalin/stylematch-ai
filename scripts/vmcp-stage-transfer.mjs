#!/usr/bin/env node
/**
 * VideoMCP Staging Transfer Server (WSL 2pkcs12)
 * Restricted Forced Command implementation for SSH Key 2 (stylematch-ct100-transfer).
 *
 * Implements Security-R4 Architecture:
 * - B1: Trusted create/job provenance via created_jobs/<job_id>.json written by vmcp-stdio-wrapper.
 * - B3: Fully asynchronous bounded header/payload/EOF deadlines with deterministic destroy & cleanup.
 * - Atomic single-use stage claim (via linkSync into claims/) eliminating concurrency & crash windows.
 * - Recoverable bind acknowledgement (idempotent retry with identical credentials).
 * - Full descriptor-relative ancestor confinement for all opens, links, and unlinks.
 * - Canonical result.json schema (receipt.data.clips ONLY, exact VMCP_OK, exact index, fail closed).
 * - Buffer isolation in handleGet (zero shared-buffer corruption on slow sinks).
 * - Safe stream drain without premature process.exit truncation.
 * - Redaction of both 36-char UUIDs and 64-char hex bearer secrets in logs/stderr.
 */

import {
  closeSync,
  constants,
  createReadStream,
  createWriteStream,
  existsSync,
  fdatasyncSync,
  fstatSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { isAbsolute, join, normalize, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { Writable } from "node:stream";

export const DEFAULT_JOBS_ROOT = "/home/pkcs12/.cache/scratch/videomcp/jobs";
export const DEFAULT_STAGING_ROOT = "/home/pkcs12/.cache/scratch/videomcp-staging";
export const DEFAULT_EXPORT_ROOT = "/home/pkcs12/Pictures/videomcp";

export class TransferError extends Error {
  constructor(code, message, exitCode = 126) {
    super(message);
    this.code = code;
    this.exitCode = exitCode;
  }
}

export function getJobsRoot() {
  const root = resolve(process.env.VMCP_JOBS_DIR || DEFAULT_JOBS_ROOT);
  assertExistingDirectory(root, "JOBS_ROOT_INVALID");
  return root;
}

export function getStagingRoot() {
  const root = resolve(process.env.VMCP_STAGING_DIR || DEFAULT_STAGING_ROOT);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  mkdirSync(join(root, "tokens"), { recursive: true, mode: 0o700 });
  mkdirSync(join(root, "claims"), { recursive: true, mode: 0o700 });
  mkdirSync(join(root, "bindings"), { recursive: true, mode: 0o700 });
  mkdirSync(join(root, "created_jobs"), { recursive: true, mode: 0o700 });
  assertExistingDirectory(root, "STAGING_ROOT_INVALID");
  return root;
}

export function getExportRoot() {
  const root = resolve(process.env.VMCP_EXPORT_DIR || DEFAULT_EXPORT_ROOT);
  assertExistingDirectory(root, "EXPORT_ROOT_INVALID");
  return root;
}

function assertExistingDirectory(dirPath, errorCode) {
  try {
    const fd = openSync(dirPath, constants.O_RDONLY | constants.O_DIRECTORY);
    const stat = fstatSync(fd);
    closeSync(fd);
    if (!stat.isDirectory()) {
      throw new TransferError(errorCode, `Path is not a directory: ${dirPath}`, 126);
    }
  } catch (err) {
    if (err instanceof TransferError) throw err;
    throw new TransferError(errorCode, `Required root directory missing or inaccessible (${dirPath}): ${err.message}`, 126);
  }
}

/**
 * Confines a directory walk from filesystem root to target, asserting O_DIRECTORY | O_NOFOLLOW
 * at every step via /proc/self/fd/${parentFd}/${segment}.
 */
export function openDirConfined(targetPath) {
  const resolved = resolve(normalize(targetPath));
  if (!isAbsolute(resolved)) {
    throw new TransferError("CONFINEMENT_FAILED", "Target path must be absolute", 126);
  }
  const parts = resolved.split("/").filter(Boolean);
  let currentFd = openSync("/", constants.O_RDONLY | constants.O_DIRECTORY);

  for (let i = 0; i < parts.length; i++) {
    const segment = parts[i];
    let nextFd;
    try {
      nextFd = openSync(`/proc/self/fd/${currentFd}/${segment}`, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    } catch (err) {
      closeSync(currentFd);
      throw new TransferError("CONFINEMENT_FAILED", `Failed confined traverse through ancestor '${segment}': ${err.message}`, 126);
    }
    closeSync(currentFd);
    currentFd = nextFd;
  }
  return currentFd;
}

export function safeUnlinkFd(dirFd, fileName) {
  try {
    unlinkSync(`/proc/self/fd/${dirFd}/${fileName}`);
  } catch {}
}

export function hashFd(fd, totalBytes) {
  const hash = createHash("sha256");
  const buf = Buffer.alloc(65536);
  let bytesReadTotal = 0;
  let offset = 0;
  while (bytesReadTotal < totalBytes) {
    const toRead = Math.min(buf.length, totalBytes - bytesReadTotal);
    const n = readSync(fd, buf, 0, toRead, offset);
    if (n === 0) break;
    hash.update(buf.subarray(0, n));
    bytesReadTotal += n;
    offset += n;
  }
  return hash.digest("hex");
}

/**
 * Reads bounded protocol JSON line asynchronously from a Readable stream up to maxBytes.
 * B3 Fix: Enforces async timeout via setTimeout / stream.destroy.
 */
export function readBoundedJsonLine(stream = process.stdin, maxBytes = 65536, timeoutMs = 5000) {
  return new Promise((resolvePromise, rejectPromise) => {
    let raw = "";
    let completed = false;
    let timer = null;

    function cleanup() {
      if (timer) clearTimeout(timer);
      stream.removeListener("data", onData);
      stream.removeListener("end", onEnd);
      stream.removeListener("error", onError);
    }

    timer = setTimeout(() => {
      if (completed) return;
      completed = true;
      cleanup();
      try { stream.destroy(); } catch {}
      rejectPromise(new TransferError("HEADER_TIMEOUT", `Protocol header read timed out (${timeoutMs}ms)`, 126));
    }, timeoutMs);

    function onData(chunk) {
      if (completed) return;
      raw += chunk.toString("utf8");
      if (raw.length > maxBytes) {
        completed = true;
        cleanup();
        try { stream.destroy(); } catch {}
        return rejectPromise(new TransferError("HEADER_TOO_LARGE", "Protocol header exceeds 64KB limit", 126));
      }
      const newlineIdx = raw.indexOf("\n");
      if (newlineIdx !== -1) {
        completed = true;
        cleanup();
        const line = raw.slice(0, newlineIdx).trim();
        const remainder = chunk.subarray(chunk.indexOf(10) + 1);
        try {
          const parsed = JSON.parse(line);
          resolvePromise({ header: parsed, remainder });
        } catch (err) {
          rejectPromise(new TransferError("HEADER_INVALID_JSON", `Malformed JSON header: ${err.message}`, 126));
        }
      }
    }

    function onEnd() {
      if (completed) return;
      completed = true;
      cleanup();
      rejectPromise(new TransferError("PREMATURE_EOF", "Stdin closed before protocol header newline", 126));
    }

    function onError(err) {
      if (completed) return;
      completed = true;
      cleanup();
      rejectPromise(new TransferError("STREAM_ERROR", `Stdin error: ${err.message}`, 126));
    }

    stream.on("data", onData);
    stream.on("end", onEnd);
    stream.on("error", onError);
  });
}

/**
 * Handle PUT: Stages input reference image asynchronously with bounded deadlines (B3).
 * Hashes actual streamed bytes through file descriptor.
 */
export async function handlePut({ stage_id, sha256, size_bytes, tenant_id, user_id, render_id }, stream = process.stdin, initialRemainder = Buffer.alloc(0)) {
  const stageId = String(stage_id || "");
  if (!/^[a-zA-Z0-9_-]{16,64}$/.test(stageId)) {
    throw new TransferError("STAGE_ID_INVALID", `Invalid stage_id format: ${stageId}`, 126);
  }
  const expectedSha256 = String(sha256 || "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expectedSha256)) {
    throw new TransferError("SHA256_INVALID", `Invalid sha256 format: ${expectedSha256}`, 126);
  }
  const size = Number(size_bytes);
  if (!Number.isInteger(size) || size <= 0 || size > 20 * 1024 * 1024) {
    throw new TransferError("SIZE_INVALID", `Invalid size_bytes: ${size_bytes}`, 126);
  }
  const tenantId = String(tenant_id || "default");
  const userId = String(user_id || "default");
  const renderId = String(render_id || stageId);
  if (!/^[a-zA-Z0-9_.-]{1,128}$/.test(tenantId) || !/^[a-zA-Z0-9_.-]{1,128}$/.test(userId) || !/^[a-zA-Z0-9_.-]{1,128}$/.test(renderId)) {
    throw new TransferError("IDENTITY_INVALID", "Invalid tenant/user/render identifier format", 126);
  }

  const stagingRoot = getStagingRoot();
  const stagingDirFd = openDirConfined(stagingRoot);
  const tokensDirFd = openDirConfined(join(stagingRoot, "tokens"));

  const targetName = `${stageId}.png`;
  const targetPath = join(stagingRoot, targetName);
  const tmpName = `.${stageId}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  let tmpFd = null;

  try {
    tmpFd = openSync(`/proc/self/fd/${stagingDirFd}/${tmpName}`, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);

    const hash = createHash("sha256");
    let bytesReceived = 0;
    let firstChunk = true;

    // Helper write to tmp file
    function writeChunk(chunk) {
      if (firstChunk) {
        if (chunk.length < 8 || chunk[0] !== 0x89 || chunk[1] !== 0x50 || chunk[2] !== 0x4e || chunk[3] !== 0x47 || chunk[4] !== 0x0d || chunk[5] !== 0x0a || chunk[6] !== 0x1a || chunk[7] !== 0x0a) {
          throw new TransferError("PNG_MAGIC_INVALID", "File does not start with valid PNG header magic", 126);
        }
        firstChunk = false;
      }
      writeSync(tmpFd, chunk);
      hash.update(chunk);
      bytesReceived += chunk.length;
    }

    // Process initial remainder if present
    if (initialRemainder && initialRemainder.length > 0) {
      if (initialRemainder.length > size) {
        throw new TransferError("TRAILING_DATA", "Payload stream contains trailing bytes beyond declared size", 126);
      }
      writeChunk(initialRemainder);
    }

    // B3: Asynchronous bounded payload stream consumption with AbortController
    if (bytesReceived < size) {
      await new Promise((resolvePromise, rejectPromise) => {
        let finished = false;
        let timer = null;

        function cleanup() {
          if (timer) clearTimeout(timer);
          stream.removeListener("data", onData);
          stream.removeListener("end", onEnd);
          stream.removeListener("error", onError);
        }

        timer = setTimeout(() => {
          if (finished) return;
          finished = true;
          cleanup();
          try { stream.destroy(); } catch {}
          rejectPromise(new TransferError("READ_DEADLINE_EXCEEDED", "Upload read deadline exceeded 30s", 126));
        }, 30000);

        function onData(chunk) {
          if (finished) return;
          try {
            if (bytesReceived >= size) {
              finished = true;
              cleanup();
              try { stream.destroy(); } catch {}
              return rejectPromise(new TransferError("TRAILING_DATA", "Payload stream contains trailing bytes beyond declared size", 126));
            }
            const needed = size - bytesReceived;
            if (chunk.length > needed) {
              finished = true;
              cleanup();
              try { stream.destroy(); } catch {}
              return rejectPromise(new TransferError("TRAILING_DATA", "Payload stream contains trailing bytes beyond declared size", 126));
            }
            writeChunk(chunk);
            if (bytesReceived === size && stream.readableEnded) {
              finished = true;
              cleanup();
              resolvePromise();
            }
          } catch (err) {
            finished = true;
            cleanup();
            try { stream.destroy(); } catch {}
            rejectPromise(err);
          }
        }

        function onEnd() {
          if (finished) return;
          finished = true;
          cleanup();
          if (bytesReceived < size) {
            rejectPromise(new TransferError("SIZE_MISMATCH", `Premature EOF: received ${bytesReceived} bytes, expected ${size}`, 126));
          } else {
            resolvePromise();
          }
        }

        function onError(err) {
          if (finished) return;
          finished = true;
          cleanup();
          rejectPromise(new TransferError("READ_ERROR", `Failed reading stdin: ${err.message}`, 126));
        }

        stream.on("data", onData);
        stream.on("end", onEnd);
        stream.on("error", onError);
      });
    }

    const actualDigest = hash.digest("hex");
    if (actualDigest !== expectedSha256) {
      throw new TransferError("HASH_MISMATCH", `SHA256 mismatch: calculated ${actualDigest}, expected ${expectedSha256}`, 126);
    }

    fdatasyncSync(tmpFd);
    closeSync(tmpFd);
    tmpFd = null;

    // Atomic NO-CLOBBER publish of staged image
    let isIdempotent = false;
    try {
      linkSync(`/proc/self/fd/${stagingDirFd}/${tmpName}`, `/proc/self/fd/${stagingDirFd}/${targetName}`);
      safeUnlinkFd(stagingDirFd, tmpName);
    } catch (err) {
      if (err.code === "EEXIST") {
        let existingFd = null;
        try {
          existingFd = openSync(`/proc/self/fd/${stagingDirFd}/${targetName}`, constants.O_RDONLY | constants.O_NOFOLLOW);
          const stat = fstatSync(existingFd);
          const existingHash = hashFd(existingFd, stat.size);
          closeSync(existingFd);
          existingFd = null;

          if (existingHash === actualDigest) {
            isIdempotent = true;
            safeUnlinkFd(stagingDirFd, tmpName);
          } else {
            safeUnlinkFd(stagingDirFd, tmpName);
            throw new TransferError("STAGE_CONFLICT", `Staged file exists with differing SHA256 (existing: ${existingHash}, incoming: ${actualDigest})`, 126);
          }
        } catch (inner) {
          if (existingFd !== null) { try { closeSync(existingFd); } catch {} }
          safeUnlinkFd(stagingDirFd, tmpName);
          throw inner;
        }
      } else {
        safeUnlinkFd(stagingDirFd, tmpName);
        throw new TransferError("PUBLISH_FAILED", `Atomic publish linkSync failed: ${err.message}`, 126);
      }
    }

    // Generate or preserve stage secret via CSPRNG
    const tokenName = `${stageId}.token.json`;
    const tokenTmpName = `.${stageId}.${process.pid}.token.tmp`;
    const stageSecret = randomBytes(32).toString("hex");

    const tokenRecord = {
      stage_id: stageId,
      sha256: actualDigest,
      size_bytes: size,
      tenant_id: tenantId,
      user_id: userId,
      render_id: renderId,
      stage_secret: stageSecret,
      staged_at: new Date().toISOString(),
    };

    const tokenTmpFd = openSync(`/proc/self/fd/${tokensDirFd}/${tokenTmpName}`, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    writeSync(tokenTmpFd, `${JSON.stringify(tokenRecord, null, 2)}\n`);
    fdatasyncSync(tokenTmpFd);
    closeSync(tokenTmpFd);

    try {
      linkSync(`/proc/self/fd/${tokensDirFd}/${tokenTmpName}`, `/proc/self/fd/${tokensDirFd}/${tokenName}`);
      safeUnlinkFd(tokensDirFd, tokenTmpName);
    } catch (err) {
      safeUnlinkFd(tokensDirFd, tokenTmpName);
      if (err.code === "EEXIST") {
        // Read existing token record
        const existFd = openSync(`/proc/self/fd/${tokensDirFd}/${tokenName}`, constants.O_RDONLY | constants.O_NOFOLLOW);
        const buf = Buffer.alloc(fstatSync(existFd).size);
        readSync(existFd, buf, 0, buf.length, 0);
        closeSync(existFd);
        const existing = JSON.parse(buf.toString("utf8"));
        return {
          status: "ok",
          code: "VMCP_STAGE_IDEMPOTENT",
          stage_id: stageId,
          stage_secret: existing.stage_secret,
          sha256: actualDigest,
          path: targetPath,
        };
      }
      throw new TransferError("TOKEN_PUBLISH_FAILED", `Failed publishing stage token: ${err.message}`, 126);
    }

    return {
      status: "ok",
      code: isIdempotent ? "VMCP_STAGE_IDEMPOTENT" : "VMCP_STAGE_OK",
      stage_id: stageId,
      stage_secret: stageSecret,
      sha256: actualDigest,
      path: targetPath,
    };
  } finally {
    if (tmpFd !== null) { try { closeSync(tmpFd); } catch {} }
    safeUnlinkFd(stagingDirFd, tmpName);
    closeSync(stagingDirFd);
    closeSync(tokensDirFd);
  }
}

/**
 * Handle BIND: Atomically claims single-use stage token and binds to job_id with correlation verification.
 * B1 Fix: Verifies trusted process creation record from vmcp-stdio-wrapper in created_jobs/<jobId>.json.
 * B4 Fix: Authenticates stage_secret BEFORE linkSync to claims/.
 */
export function handleBind({ job_id, stage_id, stage_secret, tenant_id, user_id, render_id }) {
  const jobId = String(job_id || "");
  if (!/^[a-z0-9]{8,16}-[a-f0-9]{8,16}$/.test(jobId)) {
    throw new TransferError("JOB_ID_INVALID", `Invalid job_id format: ${jobId}`, 126);
  }
  const stageId = String(stage_id || "");
  if (!/^[a-zA-Z0-9_-]{16,64}$/.test(stageId)) {
    throw new TransferError("STAGE_ID_INVALID", `Invalid stage_id format: ${stageId}`, 126);
  }
  const stageSecret = String(stage_secret || "");
  if (!/^[a-f0-9-]{32,128}$/i.test(stageSecret)) {
    throw new TransferError("STAGE_SECRET_INVALID", "Invalid stage_secret format", 126);
  }
  const tenantId = String(tenant_id || "default");
  const userId = String(user_id || "default");
  const renderId = String(render_id || stageId);

  const stagingRoot = getStagingRoot();
  const jobsRoot = getJobsRoot();

  const tokensDirFd = openDirConfined(join(stagingRoot, "tokens"));
  const claimsDirFd = openDirConfined(join(stagingRoot, "claims"));
  const bindingsDirFd = openDirConfined(join(stagingRoot, "bindings"));
  const createdJobsDirFd = openDirConfined(join(stagingRoot, "created_jobs"));

  const bindingName = `${jobId}.binding.json`;
  const bindingTmpName = `.${jobId}.${process.pid}.binding.tmp`;

  try {
    // 1. Recoverable Bind Acknowledgement Check: Check if binding already exists
    let existingBindingFd = null;
    try {
      existingBindingFd = openSync(`/proc/self/fd/${bindingsDirFd}/${bindingName}`, constants.O_RDONLY | constants.O_NOFOLLOW);
      const stat = fstatSync(existingBindingFd);
      const buf = Buffer.alloc(stat.size);
      readSync(existingBindingFd, buf, 0, buf.length, 0);
      closeSync(existingBindingFd);
      existingBindingFd = null;
      const existingRecord = JSON.parse(buf.toString("utf8"));

      if (existingRecord.stage_id === stageId && existingRecord.tenant_id === tenantId && existingRecord.user_id === userId && existingRecord.render_id === renderId) {
        return {
          status: "ok",
          code: "VMCP_BIND_IDEMPOTENT",
          job_id: jobId,
          export_token: existingRecord.export_token,
        };
      }
      throw new TransferError("JOB_ALREADY_BOUND", `Job ${jobId} is already bound to differing stage/identity`, 126);
    } catch (err) {
      if (existingBindingFd !== null) { try { closeSync(existingBindingFd); } catch {} }
      if (err instanceof TransferError) throw err;
      // ENOENT is expected for new bindings; continue
    }

    // 2. Read and authenticate against token in tokens/ BEFORE claiming! (B4 fix)
    const tokenName = `${stageId}.token.json`;
    const claimName = `${stageId}.claim.json`;
    let tokenFd = null;
    let tokenRecord = null;
    try {
      tokenFd = openSync(`/proc/self/fd/${tokensDirFd}/${tokenName}`, constants.O_RDONLY | constants.O_NOFOLLOW);
      const tokenStat = fstatSync(tokenFd);
      const tokenBuf = Buffer.alloc(tokenStat.size);
      readSync(tokenFd, tokenBuf, 0, tokenBuf.length, 0);
      closeSync(tokenFd);
      tokenFd = null;
      tokenRecord = JSON.parse(tokenBuf.toString("utf8"));
    } catch (err) {
      if (tokenFd !== null) { try { closeSync(tokenFd); } catch {} }
      if (err.code === "ENOENT") {
        let checkClaimFd = null;
        try {
          checkClaimFd = openSync(`/proc/self/fd/${claimsDirFd}/${claimName}`, constants.O_RDONLY | constants.O_NOFOLLOW);
          closeSync(checkClaimFd);
          throw new TransferError("STAGE_ALREADY_CLAIMED", `Stage token ${stageId} has already been claimed`, 126);
        } catch (inner) {
          if (inner instanceof TransferError) throw inner;
          throw new TransferError("STAGE_TOKEN_NOT_FOUND", `Stage token ${stageId} not found`, 126);
        }
      }
      throw new TransferError("STAGE_TOKEN_UNREADABLE", `Cannot read stage token: ${err.message}`, 126);
    }

    // Authenticate stage secret with timing-safe comparison BEFORE touching disk claims
    const expectedSecretBuf = Buffer.from(tokenRecord.stage_secret, "utf8");
    const actualSecretBuf = Buffer.from(stageSecret, "utf8");
    if (expectedSecretBuf.length !== actualSecretBuf.length || !timingSafeEqual(expectedSecretBuf, actualSecretBuf)) {
      throw new TransferError("STAGE_SECRET_MISMATCH", "Stage secret authorization failed", 126);
    }

    // Authenticate tenant / user / render scope
    if (tokenRecord.tenant_id !== tenantId || tokenRecord.user_id !== userId || tokenRecord.render_id !== renderId) {
      throw new TransferError("IDENTITY_MISMATCH", "Tenant/user/render scope mismatch against staged token", 126);
    }

    // 2.5 B1 Trusted Process Provenance Check: Verify created_jobs/<jobId>.json from vmcp-stdio-wrapper
    let createdFd = null;
    let createdRecord = null;
    try {
      createdFd = openSync(`/proc/self/fd/${createdJobsDirFd}/${jobId}.json`, constants.O_RDONLY | constants.O_NOFOLLOW);
      const stat = fstatSync(createdFd);
      const buf = Buffer.alloc(stat.size);
      readSync(createdFd, buf, 0, buf.length, 0);
      closeSync(createdFd);
      createdFd = null;
      createdRecord = JSON.parse(buf.toString("utf8"));
    } catch (err) {
      if (createdFd !== null) { try { closeSync(createdFd); } catch {} }
      throw new TransferError("JOB_NOT_PROVENANCED", `Job ${jobId} has no trusted creation record from stdio wrapper: ${err.message}`, 126);
    }

    if (createdRecord.stage_id !== stageId) {
      throw new TransferError("STAGE_JOB_MISMATCH", `Job ${jobId} was created with stage ${createdRecord.stage_id}, not ${stageId}`, 126);
    }

    // 3. Verify job specification exists and matches staged reference image SHA-256
    const jobDirFd = openDirConfined(join(jobsRoot, jobId));
    let specFd = null;
    let spec = null;
    try {
      specFd = openSync(`/proc/self/fd/${jobDirFd}/spec.json`, constants.O_RDONLY | constants.O_NOFOLLOW);
      const specStat = fstatSync(specFd);
      const specBuf = Buffer.alloc(specStat.size);
      readSync(specFd, specBuf, 0, specBuf.length, 0);
      closeSync(specFd);
      specFd = null;
      spec = JSON.parse(specBuf.toString("utf8"));
    } catch (err) {
      if (specFd !== null) { try { closeSync(specFd); } catch {} }
      closeSync(jobDirFd);
      throw new TransferError("JOB_SPEC_UNREADABLE", `Cannot read job spec.json: ${err.message}`, 126);
    }
    closeSync(jobDirFd);

    if (spec.job_kind !== "real") {
      throw new TransferError("JOB_KIND_INVALID", "Only real jobs may be bound", 126);
    }
    if (!Array.isArray(spec.reference_image_sha256) || spec.reference_image_sha256[0] !== tokenRecord.sha256) {
      throw new TransferError("REFERENCE_HASH_MISMATCH", "Job reference image SHA256 does not match staged file", 126);
    }

    // 4. NOW perform atomic single-use claim: link from tokens/ to claims/
    try {
      linkSync(`/proc/self/fd/${tokensDirFd}/${tokenName}`, `/proc/self/fd/${claimsDirFd}/${claimName}`);
      safeUnlinkFd(tokensDirFd, tokenName);
    } catch (err) {
      if (err.code === "EEXIST") {
        throw new TransferError("STAGE_ALREADY_CLAIMED", `Stage token ${stageId} has already been claimed`, 126);
      }
      throw new TransferError("STAGE_CLAIM_FAILED", `Failed claiming stage token: ${err.message}`, 126);
    }

    // 5. Mint and atomically publish export capability token via CSPRNG
    const exportToken = randomBytes(32).toString("hex");
    const bindingRecord = {
      job_id: jobId,
      stage_id: stageId,
      tenant_id: tenantId,
      user_id: userId,
      render_id: renderId,
      export_token: exportToken,
      sha256: tokenRecord.sha256,
      bound_at: new Date().toISOString(),
    };

    const bindingTmpFd = openSync(`/proc/self/fd/${bindingsDirFd}/${bindingTmpName}`, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    writeSync(bindingTmpFd, `${JSON.stringify(bindingRecord, null, 2)}\n`);
    fdatasyncSync(bindingTmpFd);
    closeSync(bindingTmpFd);

    try {
      linkSync(`/proc/self/fd/${bindingsDirFd}/${bindingTmpName}`, `/proc/self/fd/${bindingsDirFd}/${bindingName}`);
      safeUnlinkFd(bindingsDirFd, bindingTmpName);
    } catch (err) {
      safeUnlinkFd(bindingsDirFd, bindingTmpName);
      if (err.code === "EEXIST") {
        throw new TransferError("JOB_ALREADY_BOUND", `Job ${jobId} was bound concurrently`, 126);
      }
      throw new TransferError("BINDING_PUBLISH_FAILED", `Failed publishing binding: ${err.message}`, 126);
    }

    return {
      status: "ok",
      code: "VMCP_BIND_OK",
      job_id: jobId,
      export_token: exportToken,
    };
  } finally {
    safeUnlinkFd(bindingsDirFd, bindingTmpName);
    closeSync(tokensDirFd);
    closeSync(claimsDirFd);
    closeSync(bindingsDirFd);
    closeSync(createdJobsDirFd);
  }
}

/**
 * Handle GET: Validates export token against binding, checks canonical result.json, and streams image with backpressure.
 */
export function handleGet({ job_id, clip_index, expected_sha256, export_token }, stdoutStream = process.stdout) {
  const jobId = String(job_id || "");
  if (!/^[a-z0-9]{8,16}-[a-f0-9]{8,16}$/.test(jobId)) {
    throw new TransferError("JOB_ID_INVALID", `Invalid job_id format: ${jobId}`, 126);
  }
  const clipIndex = Number(clip_index);
  if (!Number.isInteger(clipIndex) || clipIndex < 1 || clipIndex > 32) {
    throw new TransferError("CLIP_INDEX_INVALID", `Invalid clip_index: ${clip_index}`, 126);
  }
  const expectedHash = String(expected_sha256 || "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expectedHash)) {
    throw new TransferError("SHA256_INVALID", `Invalid expected_sha256 format: ${expected_sha256}`, 126);
  }
  const exportToken = String(export_token || "");
  if (!/^[a-f0-9-]{32,128}$/i.test(exportToken)) {
    throw new TransferError("EXPORT_TOKEN_INVALID", "Invalid export_token format", 126);
  }

  const stagingRoot = getStagingRoot();
  const jobsRoot = getJobsRoot();
  const exportRoot = getExportRoot();

  // 1. Verify export capability token in bindings
  const bindingsDirFd = openDirConfined(join(stagingRoot, "bindings"));
  let bindingFd = null;
  let bindingRecord = null;
  try {
    bindingFd = openSync(`/proc/self/fd/${bindingsDirFd}/${jobId}.binding.json`, constants.O_RDONLY | constants.O_NOFOLLOW);
    const stat = fstatSync(bindingFd);
    const buf = Buffer.alloc(stat.size);
    readSync(bindingFd, buf, 0, buf.length, 0);
    closeSync(bindingFd);
    bindingFd = null;
    bindingRecord = JSON.parse(buf.toString("utf8"));
  } catch (err) {
    if (bindingFd !== null) { try { closeSync(bindingFd); } catch {} }
    closeSync(bindingsDirFd);
    throw new TransferError("UNAUTHORIZED_JOB", `Job ${jobId} has no export authorization binding`, 126);
  }
  closeSync(bindingsDirFd);

  const expectedTokenBuf = Buffer.from(bindingRecord.export_token, "utf8");
  const actualTokenBuf = Buffer.from(exportToken, "utf8");
  if (expectedTokenBuf.length !== actualTokenBuf.length || !timingSafeEqual(expectedTokenBuf, actualTokenBuf)) {
    throw new TransferError("EXPORT_TOKEN_UNAUTHORIZED", "Invalid export token for this job", 126);
  }

  // 2. Validate Canonical result.json Schema (receipt.data.clips ONLY, exact final ok)
  const jobDirFd = openDirConfined(join(jobsRoot, jobId));
  let resultFd = null;
  let receipt = null;
  try {
    resultFd = openSync(`/proc/self/fd/${jobDirFd}/result.json`, constants.O_RDONLY | constants.O_NOFOLLOW);
    const stat = fstatSync(resultFd);
    const buf = Buffer.alloc(stat.size);
    readSync(resultFd, buf, 0, buf.length, 0);
    closeSync(resultFd);
    resultFd = null;
    receipt = JSON.parse(buf.toString("utf8"));
  } catch (err) {
    if (resultFd !== null) { try { closeSync(resultFd); } catch {} }
    closeSync(jobDirFd);
    throw new TransferError("JOB_RECEIPT_UNREADABLE", `Cannot read job result.json: ${err.message}`, 126);
  }
  closeSync(jobDirFd);

  if (receipt?.status !== "ok" || receipt?.code !== "VMCP_OK" || receipt?.data?.final !== true) {
    throw new TransferError("JOB_NOT_FINAL", `Job ${jobId} result.json is not terminal ok`, 126);
  }
  if (!Array.isArray(receipt.data?.clips)) {
    throw new TransferError("RECEIPT_SCHEMA_INVALID", `Job ${jobId} receipt data.clips is not an array`, 126);
  }

  // Exact index matching ONLY; no positional fallback
  const clip = receipt.data.clips.find((c) => c && Number(c.index) === clipIndex);
  if (!clip || clip.status !== "ok") {
    throw new TransferError("CLIP_NOT_FOUND", `Clip ${clipIndex} not found or status not ok in job ${jobId}`, 126);
  }
  if (clip.sha256 !== expectedHash) {
    throw new TransferError("CLIP_HASH_MISMATCH", `Receipt clip SHA256 ${clip.sha256} does not match requested ${expectedHash}`, 126);
  }

  // 3. Open Exported Image from EXPORT_ROOT
  const exportDirFd = openDirConfined(exportRoot);
  const exportFileName = `${jobId}_clip_${clipIndex}.png`;
  let imgFd = null;
  let imgStat = null;
  try {
    imgFd = openSync(`/proc/self/fd/${exportDirFd}/${exportFileName}`, constants.O_RDONLY | constants.O_NOFOLLOW);
    imgStat = fstatSync(imgFd);
    if (!imgStat.isFile() || imgStat.size <= 0) {
      closeSync(imgFd);
      closeSync(exportDirFd);
      throw new TransferError("EXPORT_INVALID", "Exported image is not a non-empty regular file", 126);
    }
  } catch (err) {
    closeSync(exportDirFd);
    if (err instanceof TransferError) throw err;
    throw new TransferError("EXPORT_OPEN_FAILED", `Failed to open export file: ${err.message}`, 126);
  }
  closeSync(exportDirFd);

  // 4. Stream binary with backpressure, isolated chunk buffers, and natural exit (B3 & B4)
  return new Promise((resolvePromise, rejectPromise) => {
    let offset = 0;
    const totalSize = imgStat.size;
    const CHUNK_SIZE = 65536;

    function cleanup() {
      if (imgFd !== null) {
        try { closeSync(imgFd); } catch {}
        imgFd = null;
      }
    }

    function pump() {
      while (offset < totalSize) {
        const toRead = Math.min(CHUNK_SIZE, totalSize - offset);
        // B3 Fix: Allocate FRESH buffer for every chunk so outstanding writes are NEVER mutated
        const freshBuffer = Buffer.allocUnsafe(toRead);
        let readBytes = 0;
        try {
          readBytes = readSync(imgFd, freshBuffer, 0, toRead, offset);
        } catch (err) {
          cleanup();
          return rejectPromise(new TransferError("EXPORT_READ_FAILED", `Error reading export file: ${err.message}`, 126));
        }
        if (readBytes === 0) break;
        offset += readBytes;

        const writeSlice = readBytes === toRead ? freshBuffer : freshBuffer.subarray(0, readBytes);
        const canContinue = stdoutStream.write(writeSlice);
        if (!canContinue) {
          stdoutStream.once("drain", pump);
          return;
        }
      }
      cleanup();
      // B4 Fix: Natural stream finish; do not call process.exit(0)
      resolvePromise({ ok: true, bytesStreamed: offset });
    }

    stdoutStream.on("error", (err) => {
      cleanup();
      if (err.code === "EPIPE") {
        resolvePromise({ ok: false, epipe: true });
      } else {
        rejectPromise(new TransferError("STREAM_WRITE_FAILED", `Error streaming to stdout: ${err.message}`, 126));
      }
    });

    pump();
  });
}

function redactError(err) {
  const msg = err.message || "";
  return msg
    .replace(/[a-f0-9-]{36}/gi, "[REDACTED_UUID]")
    .replace(/[a-f0-9]{64}/gi, "[REDACTED_SECRET]");
}

// CLI Execution Entry Point (Standard IO protocol)
if (import.meta.url === `file://${process.argv[1]}`) {
  const origCommand = (process.env.SSH_ORIGINAL_COMMAND || process.argv.slice(2).join(" ")).trim();

  readBoundedJsonLine(process.stdin, 65536, 5000)
    .then(async ({ header, remainder }) => {
      const action = header.action || origCommand.split(/\s+/)[0];

      if (action === "put") {
        const receipt = await handlePut(header, process.stdin, remainder);
        process.stdout.write(JSON.stringify(receipt) + "\n");
        process.exitCode = 0;
      } else if (action === "bind") {
        const receipt = handleBind(header);
        process.stdout.write(JSON.stringify(receipt) + "\n");
        process.exitCode = 0;
      } else if (action === "get") {
        await handleGet(header, process.stdout);
        process.exitCode = 0;
      } else {
        process.stderr.write(`VMCP_TRANSFER_ERROR [UNKNOWN_ACTION]: Unrecognized action '${action}'\n`);
        process.exit(126);
      }
    })
    .catch((err) => {
      const exitCode = err instanceof TransferError ? err.exitCode : 126;
      const redacted = redactError(err);
      process.stderr.write(`VMCP_TRANSFER_ERROR [${err.code || "INTERNAL_ERROR"}]: ${redacted}\n`);
      process.exit(exitCode);
    });
}
