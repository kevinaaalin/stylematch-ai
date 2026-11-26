import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ORIG_COMFY_TXT2IMG_BACKEND,
  SDXL_ALLOWED_SAMPLERS,
  SDXL_ALLOWED_SCHEDULERS,
  isValidSdxlCanvas,
  resolveTxt2ImgBackend,
} from "../../comfy-parity.mjs";
import {
  BLOCKED_VGPU_ACCOUNT_LABELS,
  CREDENTIAL_INVALIDATION_CODES,
  DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS,
  buildCredentialsHeader,
  labelForAccountId,
  parseAccountGroupKey,
} from "./account-token-pool.mjs";
import {
  extractWarmReceiptFields,
  interpretVideoJobStatus,
  isIndeterminateCode,
  isPromptUnsafe,
  normalizeResourcePayload,
  pickRotationInfo,
  providerError,
  verifyPngArtifact,
} from "./receipt-normalizer.mjs";
import {
  extractFailoverErrorCode,
  isPreS1AccountRejection,
  isPreS1FailoverCandidate,
} from "./unified-transport.mjs";
import { extractWorkspaceToken } from "./webdav-staging.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

export const VGPUMCP_TXT2IMG_BACKEND = resolveTxt2ImgBackend(process.env);
export { ORIG_COMFY_TXT2IMG_BACKEND, resolveTxt2ImgBackend };
export const VGPUMCP_TXT2IMG_GPU_SHAPE = "L4";
export const FIXED_TXT2IMG_CANVAS = Object.freeze({ width: 1024, height: 1024 });
export const MIN_EXEC_TIMEOUT_SECONDS = 600;
export const MAX_EXEC_TIMEOUT_SECONDS = 3600;
export const DEFAULT_EXEC_TIMEOUT_SECONDS = 900;
export const MIN_POLL_INTERVAL_MS = 30_000;
export const DEFAULT_BUSY_RETRY_SECONDS = 15;
export const MAX_BUSY_RETRIES = 3;
export const MAX_BUSY_BACKOFF_MS = 60_000;

/**
 * Builds strict `video_job_create` arguments for `txt2img-sdxl-colab`.
 */
export function buildTxt2ImgJobCreateArgs({
  prompt,
  negativePrompt,
  seed,
  steps,
  cfg,
  sampler_name,
  samplerName,
  scheduler,
  denoise,
  width,
  height,
  backend,
  execTimeoutSeconds,
  accountPin,
  clips,
} = {}) {
  let defaultClipDenoise = 1.0;
  if (denoise !== undefined && denoise !== null) {
    const parsedDenoise = Number(denoise);
    if (!Number.isFinite(parsedDenoise) || parsedDenoise < 0.1 || parsedDenoise > 1.0) {
      throw providerError("denoise must be a number between 0.1 and 1.0.", "VGPUMCP_INVALID_RENDER_PARAMS", 422);
    }
    defaultClipDenoise = parsedDenoise;
  }

  const rawClips = Array.isArray(clips) && clips.length
    ? clips
    : [{ prompt, negative_prompt: negativePrompt, seed, denoise: defaultClipDenoise }];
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
    const rawItemDenoise = item.denoise !== undefined && item.denoise !== null ? item.denoise : defaultClipDenoise;
    const clipDenoise = Number(rawItemDenoise);
    if (!Number.isFinite(clipDenoise) || clipDenoise < 0.1 || clipDenoise > 1.0) {
      throw providerError(`clips[${idx}].denoise must be a number between 0.1 and 1.0.`, "VGPUMCP_INVALID_CLIPS", 422);
    }
    const clip = { prompt: text, denoise: clipDenoise };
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
  const hasW = width !== undefined && width !== null && Number(width) > 0;
  const hasH = height !== undefined && height !== null && Number(height) > 0;
  if (hasW !== hasH) {
    throw providerError("Both render.width and render.height must be provided together.", "VMCP_CANVAS_UNSUPPORTED", 422);
  }
  if (hasW && hasH) {
    const parsedW = Number(width);
    const parsedH = Number(height);
    if (!isValidSdxlCanvas(parsedW, parsedH)) {
      throw providerError("render width/height must be multiples of 64 within 512..2048 and 262144..2097152 pixels.", "VMCP_CANVAS_UNSUPPORTED", 422);
    }
    render.width = parsedW;
    render.height = parsedH;
  }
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
  const rawSampler = sampler_name ?? samplerName;
  if (rawSampler !== undefined && rawSampler !== null && String(rawSampler).trim() !== "") {
    const parsedSampler = String(rawSampler).trim();
    if (!SDXL_ALLOWED_SAMPLERS.includes(parsedSampler)) {
      throw providerError(`Unsupported sampler_name: ${parsedSampler}`, "VGPUMCP_INVALID_RENDER_PARAMS", 422);
    }
    render.sampler_name = parsedSampler;
  }
  if (scheduler !== undefined && scheduler !== null && String(scheduler).trim() !== "") {
    const parsedScheduler = String(scheduler).trim();
    if (!SDXL_ALLOWED_SCHEDULERS.includes(parsedScheduler)) {
      throw providerError(`Unsupported scheduler: ${parsedScheduler}`, "VGPUMCP_INVALID_RENDER_PARAMS", 422);
    }
    render.scheduler = parsedScheduler;
  }

  const rawTimeout = Number(execTimeoutSeconds);
  const timeout = Number.isFinite(rawTimeout)
    ? Math.min(MAX_EXEC_TIMEOUT_SECONDS, Math.max(MIN_EXEC_TIMEOUT_SECONDS, Math.round(rawTimeout)))
    : DEFAULT_EXEC_TIMEOUT_SECONDS;

  return {
    backend: String(backend || "").trim() || VGPUMCP_TXT2IMG_BACKEND,
    gpu_shape: VGPUMCP_TXT2IMG_GPU_SHAPE,
    reference_images: [],
    exec_timeout_seconds: timeout,
    clips: normalizedClips,
    ...(Object.keys(render).length ? { render } : {}),
    ...(accountPin ? { account_pin: String(accountPin) } : {}),
  };
}

export function createTxt2ImgExecutor({ tokenPool, transport, options = {} }) {
  const env = options.env || process.env;
  const dataDir = options.dataDir || env.ISAFE_DATA_DIR || join(__dirname, "../../data");
  const pollIntervalMs = options.pollIntervalMs !== undefined
    ? Number(options.pollIntervalMs)
    : Math.max(MIN_POLL_INTERVAL_MS, Number(env.VGPU_TXT2IMG_POLL_INTERVAL_MS || MIN_POLL_INTERVAL_MS));
  const maxBusyRetries = Number.isInteger(options.maxBusyRetries) ? options.maxBusyRetries : MAX_BUSY_RETRIES;
  const maxBusyBackoffMs = Number(options.maxBusyBackoffMs || MAX_BUSY_BACKOFF_MS);
  const minBusyBackoffMs = options.minBusyBackoffMs !== undefined ? Number(options.minBusyBackoffMs) : 1000;
  const sleepFn = options.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const logFn = options.log || ((line) => console.warn(line));
  const defaultBackend = options.backend || resolveTxt2ImgBackend(env);

  async function callWithBusyBackoff(fn, { isAcceptedRef }) {
    let attempt = 0;
    while (true) {
      const result = await fn();
      const code = result?.code || result?.data?.code || "";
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

  async function runAttemptForAccount({ group, client, params }) {
    const accountName = group[0].label;
    const groupLabels = group.map((entry) => entry.label);
    const canonicalAccountId = String(group[0].credential.account_id || "").toLowerCase();
    let activeGroup = group;
    const labelForId = (id) => {
      const normalized = String(id || "").toLowerCase();
      return activeGroup.find((entry) => String(entry.credential.account_id).toLowerCase() === normalized)?.label || null;
    };

    function invalidateIfCredentialError(code) {
      if (CREDENTIAL_INVALIDATION_CODES.has(String(code || ""))) {
        tokenPool.invalidateGroup(activeGroup);
      }
    }

    async function getCallOpts() {
      activeGroup = await tokenPool.refreshActiveGroupIfNeeded(activeGroup, DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS);
      const serviceAuthorization = transport.getServiceAuthorization?.() || null;
      return {
        account: accountName,
        accounts: groupLabels,
        credentials: buildCredentialsHeader(activeGroup),
        ...(serviceAuthorization ? { headers: { "x-vgpu-service-authorization": serviceAuthorization }, serviceAuthorization } : {}),
      };
    }

    const createArgs = buildTxt2ImgJobCreateArgs({
      prompt: params.prompt,
      negativePrompt: params.negativePrompt,
      seed: params.seed,
      steps: params.steps,
      cfg: params.cfg,
      sampler_name: params.sampler_name ?? params.samplerName,
      scheduler: params.scheduler,
      denoise: params.denoise,
      width: params.width,
      height: params.height,
      backend: params.backend || defaultBackend,
      execTimeoutSeconds: params.execTimeoutSeconds,
    });

    const acceptedRef = { accepted: false };

    let createRes;
    try {
      const callOpts = await getCallOpts();
      createRes = await callWithBusyBackoff(() => client.callTool("video_job_create", createArgs, callOpts), { isAcceptedRef: acceptedRef });
    } catch (err) {
      invalidateIfCredentialError(err?.code);
      if (isPromptUnsafe(err.code, err.message)) throw providerError("提示詞未通過安全過濾檢查 (VMCP_PROMPT_UNSAFE)", "VMCP_PROMPT_UNSAFE", 422);
      throw err;
    }

    const createCode = createRes?.code || "";
    invalidateIfCredentialError(createCode);
    if (isPromptUnsafe(createCode, createRes?.message)) {
      throw providerError("提示詞未通過安全過濾檢查 (VMCP_PROMPT_UNSAFE)", "VMCP_PROMPT_UNSAFE", 422);
    }
    if (createRes?.status !== "ok" || !createRes?.data?.job_id) {
      const charged = createRes?.data?.charged ?? createRes?.charged ?? false;
      throw providerError(createRes?.message || `video_job_create refused (${createCode || createRes?.status})`, createCode || "VGPUMCP_CREATE_REFUSED", createCode === "VMCP_JOB_BUSY" ? 503 : 502, {
        account: accountName,
        status: createRes?.status,
        charged,
        pre_s1: isPreS1AccountRejection(createCode, createRes?.status, charged),
        refused_account: labelForId(createRes?.data?.account_id) || accountName,
      });
    }

    const jobId = createRes.data.job_id;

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
        refused_account: labelForId(consentRes?.data?.account_id) || accountName,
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

    let runRes;
    try {
      const callOpts = await getCallOpts();
      runRes = await callWithBusyBackoff(
        () => client.callTool("video_job_run", { job_id: jobId, consent_token: consentToken }, { ...callOpts, timeoutMs: 120_000 }),
        { isAcceptedRef: acceptedRef },
      );
    } catch (err) {
      invalidateIfCredentialError(err?.code);
      throw providerError(
        err.message || "video_job_run outcome unknown.",
        isIndeterminateCode(err.code) ? err.code : "VGPUMCP_RUN_INDETERMINATE",
        504,
        { job_id: jobId, account: accountName, outcome_class: "indeterminate", pre_s1: false },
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
          refused_account: labelForId(runRes?.data?.account_id) || labelForId(consentRes?.data?.account_id) || accountName,
        },
      );
    }

    acceptedRef.accepted = true;

    const timeoutAtMs = Date.now() + createArgs.exec_timeout_seconds * 1000 + 60_000;
    let statusRes;
    let statusInfo;
    while (true) {
      await sleepFn(pollIntervalMs);
      try {
        const callOpts = await getCallOpts();
        statusRes = await client.callTool("video_job_status", { job_id: jobId }, callOpts);
      } catch (err) {
        invalidateIfCredentialError(err?.code);
        throw err;
      }
      invalidateIfCredentialError(statusRes?.code);
      statusInfo = interpretVideoJobStatus(statusRes);
      invalidateIfCredentialError(statusInfo.code);
      if (statusInfo.terminal) break;
      if (Date.now() >= timeoutAtMs) {
        throw providerError("Timed out polling vgpumcp job status.", "VGPUMCP_POLL_TIMEOUT_UNKNOWN", 504, {
          job_id: jobId,
          account: accountName,
          outcome_class: "indeterminate",
          phase: statusInfo.phase,
          pre_s1: false,
        });
      }
    }

    const rawResult = statusRes?.data?.result;
    const resultStatus = statusInfo.receiptStatus || statusInfo.outcome || undefined;
    const meaningfulCode = statusInfo.code && statusInfo.code !== "VMCP_OK" ? statusInfo.code : null;
    const resultMsg = statusInfo.message;

    if (isPromptUnsafe(meaningfulCode, resultMsg)) {
      throw providerError("提示詞未通過安全過濾檢查 (VMCP_PROMPT_UNSAFE)", "VMCP_PROMPT_UNSAFE", 422, {
        job_id: jobId,
        account: accountName,
        phase: statusInfo.phase,
        outcome: statusInfo.outcome,
        pre_s1: false,
      });
    }
    if (statusInfo.indeterminate || isIndeterminateCode(meaningfulCode, resultStatus)) {
      throw providerError(resultMsg || "Job completed with indeterminate outcome.", meaningfulCode || "VGPUMCP_JOB_INDETERMINATE", 502, {
        job_id: jobId,
        account: accountName,
        result_status: resultStatus,
        outcome: statusInfo.outcome,
        phase: statusInfo.phase,
        outcome_class: "indeterminate",
        teardown_code: statusInfo.teardownCode,
        pre_s1: false,
      });
    }
    if (!statusInfo.ok) {
      throw providerError(
        resultMsg || `vgpumcp job ended with result=${resultStatus}`,
        meaningfulCode || "VGPUMCP_JOB_FAILED",
        502,
        {
          job_id: jobId,
          account: accountName,
          result_status: resultStatus,
          outcome: statusInfo.outcome,
          phase: statusInfo.phase,
          outcome_class: statusInfo.outcome || "failed",
          teardown_code: statusInfo.teardownCode,
          pre_s1: false,
        },
      );
    }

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

    const rotation = pickRotationInfo(
      statusRes?.data,
      typeof rawResult === "object" ? rawResult?.data : null,
      typeof rawResult === "object" ? rawResult : null,
      resultJson,
    );
    const warm = extractWarmReceiptFields(
      resultJson,
      resultJson?.data,
      resultJson?.run_report,
      typeof rawResult === "object" ? rawResult?.data : null,
      typeof rawResult === "object" ? rawResult : null,
      statusRes?.data,
      statusRes,
    );
    const ranAccountId = rotation?.charged_account_id || rotation?.account_id || consentRes.data.account_id || canonicalAccountId || null;
    const ranAccount = labelForId(ranAccountId) || labelForId(consentRes.data.account_id) || accountName;
    return {
      provider: "vgpumcp",
      backend: createArgs.backend,
      jobId,
      account: ranAccount,
      accountId: ranAccountId,
      suppliedAccounts: groupLabels,
      rotated: ranAccount !== labelForId(consentRes.data.account_id) && Boolean(labelForId(consentRes.data.account_id)),
      rotation,
      ...warm,
      outputPath,
      mimeType: "image/png",
      bytes: verified.bytes,
      bytesLength: verified.bytesLength,
      sha256: verified.sha256,
      width: createArgs.render?.width || FIXED_TXT2IMG_CANVAS.width,
      height: createArgs.render?.height || FIXED_TXT2IMG_CANVAS.height,
      receipt: resultJson || rawResult,
    };
  }

  function generate(params) {
    return transport.runSlot(async () => {
      if (typeof params?.onSlotAcquired === "function") {
        await params.onSlotAcquired();
      }
      const client = transport.getMcpClient();
      const attemptErrors = [];
      const accountPriority = tokenPool.accountPriority;
      const startAfter = params?.startAfterAccount ? accountPriority.indexOf(params.startAfterAccount) : -1;
      const orderedAccounts = startAfter >= 0
        ? [...accountPriority.slice(startAfter + 1), ...accountPriority.slice(0, startAfter + 1)]
        : accountPriority;
      const excluded = new Set();
      const loaded = new Map();
      for (;;) {
        const group = [];
        for (const accountName of orderedAccounts) {
          if (group.length >= tokenPool.maxAccountsPerJob) break;
          if (excluded.has(accountName) || BLOCKED_VGPU_ACCOUNT_LABELS.has(accountName.toLowerCase())) continue;
          if (loaded.has(accountName)) {
            group.push(loaded.get(accountName));
            continue;
          }
          try {
            const entry = await tokenPool.loadGroupEntry(accountName);
            if (!entry) {
              excluded.add(accountName);
              attemptErrors.push({ account: accountName, code: "CREDENTIALS_MISSING" });
              logFn(`[vgpumcp] account ${accountName} dropped from job group: CREDENTIALS_MISSING`);
              continue;
            }
            loaded.set(accountName, entry);
            group.push(entry);
          } catch (err) {
            if (CREDENTIAL_INVALIDATION_CODES.has(err?.code) || err?.details?.pre_s1 === true) {
              excluded.add(accountName);
              tokenPool.invalidateAccount(accountName);
              attemptErrors.push({ account: accountName, code: err.code || "VMCP_CREDENTIALS_EXPIRED" });
              logFn(`[vgpumcp] account ${accountName} dropped from job group: ${err.code || "VMCP_CREDENTIALS_EXPIRED"}`);
              continue;
            }
            throw err;
          }
        }
        if (!group.length) break;
        try {
          return await runAttemptForAccount({ group, client, params });
        } catch (err) {
          if (CREDENTIAL_INVALIDATION_CODES.has(err?.code)) {
            tokenPool.invalidateGroup(group);
          }
          if (err?.details?.pre_s1 === true) {
            const refused = err.details.refused_account || group[0].label;
            excluded.add(refused);
            loaded.delete(refused);
            attemptErrors.push({ account: refused, supplied_accounts: group.map((entry) => entry.label), code: err.code || "PRE_S1_REFUSED" });
            continue;
          }
          if (err?.details && !err.details.supplied_accounts) err.details.supplied_accounts = group.map((entry) => entry.label);
          throw err;
        }
      }
      throw providerError(
        "All prioritized vgpumcp accounts are unavailable or exhausted.",
        "VGPUMCP_ALL_ACCOUNTS_EXHAUSTED",
        503,
        { attempts: attemptErrors },
      );
    });
  }

  return { defaultBackend, generate };
}

/**
 * Executes a WebDAV-staged Colab compute job (used for Floorplan Object-Lock and stdio/WebDAV pipelines).
 */
export async function executeWebDavColabJob({
  accountList,
  effectiveGroupKey,
  callToolForAccount,
  stager,
  retrieveSingleClip,
  jobSpec,
  taskId,
  workDir,
  execTimeoutSeconds = 900,
  pollIntervalMs = 1500,
  onJobStarted = null,
}) {
  if (!jobSpec || typeof jobSpec !== "object" || !jobSpec.backend_id) {
    throw providerError("Valid floorplan object-lock jobSpec is required.", "FLOORPLAN_LOCK_JOBSPEC_INVALID", 400);
  }
  const refPaths = Array.isArray(jobSpec.reference_images) ? jobSpec.reference_images.filter(Boolean) : [];
  if (!refPaths.length) {
    throw providerError("jobSpec.reference_images must include at least one image path.", "FLOORPLAN_LOCK_IMAGE_MISSING", 400);
  }
  for (const refPath of refPaths) {
    if (!existsSync(refPath)) {
      throw providerError(`Floorplan lock reference image does not exist: ${refPath}`, "FLOORPLAN_LOCK_IMAGE_MISSING", 400, { refPath });
    }
  }
  if (!workDir) {
    throw providerError("workDir is required for floorplan lock execution.", "FLOORPLAN_LOCK_WORKDIR_REQUIRED", 400);
  }
  mkdirSync(workDir, { recursive: true, mode: 0o700 });

  const startedMs = Date.now();
  const renderKey = String(taskId || `fp_${randomUUID()}`).replace(/[^A-Za-z0-9_-]/g, "_");
  let activeAccount = accountList[0];
  let jobId = null;
  let davInputPath = null;
  let requestData = null;
  let runResult = null;

  const uploadedDavPathsToClean = new Set();
  const retrievedOutputDavPaths = [];
  let activeWsToken = null;

  try {
    for (let accountIdx = 0; accountIdx < accountList.length; accountIdx += 1) {
      const acct = accountList[accountIdx];
      activeAccount = acct;
      requestData = null;
      runResult = null;
      let runAttempted = false;
      const attemptUploadedPaths = [];
      let attemptWsToken = null;
      try {
        let stagedRefs = [...refPaths];
        if (stager?.webdavClient) {
          const filesToStage = refPaths.map((refPath, i) => ({
            relPath: i === 0 ? `inputs/${renderKey}.png` : `inputs/${renderKey}_ref_${i}.png`,
            filePath: refPath,
          }));
          const staged = await stager.stageFiles(acct, filesToStage);
          attemptUploadedPaths.push(...staged.uploadedPaths);
          for (const p of staged.uploadedPaths) uploadedDavPathsToClean.add(p);
          davInputPath = staged.uploadedPaths[0] || null;
          stagedRefs = filesToStage.map((f) => f.relPath);
          attemptWsToken = extractWorkspaceToken(staged.workspace, staged.prefix);
          if (attemptWsToken) {
            stager.trackWorkspaceInFlight(attemptWsToken, 1);
            activeWsToken = attemptWsToken;
          }
        }

        const createBody = {
          backend: jobSpec.backend_id,
          gpu_shape: "L4",
          reference_images: stagedRefs,
          clips: [jobSpec.vgpumcp_clip],
          render: jobSpec.vgpumcp_render,
          exec_timeout_seconds: Number(execTimeoutSeconds) || 900,
          high_memory: false,
        };
        const createResult = await callToolForAccount(acct, "video_job_create", createBody);
        if (createResult?.status !== "ok" || !createResult.data) {
          throw providerError("videomcp job creation was refused.", createResult?.code || "VIDEOMCP_REFUSED", 502, { result: createResult });
        }
        jobId = createResult.data.job_id;

        const consentRes = await callToolForAccount(acct, "video_consent_request", { job_id: jobId });
        if (consentRes?.status !== "ok" || !consentRes.data) {
          throw providerError("videomcp consent request was refused.", consentRes?.code || "VIDEOMCP_REFUSED", 502, { result: consentRes });
        }
        requestData = consentRes.data;

        const grantRes = await callToolForAccount(acct, "video_consent_grant", { request_id: requestData.request_id });
        if (grantRes?.status !== "ok" || !grantRes.data) {
          throw providerError("videomcp consent grant was refused.", grantRes?.code || "VIDEOMCP_REFUSED", 502, { result: grantRes });
        }
        runAttempted = true;
        runResult = await callToolForAccount(acct, "video_job_run", { job_id: jobId, consent_token: grantRes.data.token });
        if (runResult?.status !== "ok") {
          throw providerError("videomcp run was refused.", runResult?.code || "VIDEOMCP_RUN_REFUSED", 502, { result: runResult, job_id: jobId });
        }
        break;
      } catch (error) {
        const refused = !runAttempted || runResult !== undefined || error.details?.outcome_class === "not-run";
        const canFailover = refused && accountIdx + 1 < accountList.length && (isPreS1FailoverCandidate(runResult) || isPreS1FailoverCandidate(error));
        if (canFailover) {
          extractFailoverErrorCode(error);
          if (attemptWsToken && stager) {
            stager.trackWorkspaceInFlight(attemptWsToken, -1);
            if (activeWsToken === attemptWsToken) activeWsToken = null;
          }
          if (stager) await stager.cleanupPaths(attemptUploadedPaths);
          for (const p of attemptUploadedPaths) uploadedDavPathsToClean.delete(p);
          continue;
        }
        throw error;
      }
    }

    const activeGroup = effectiveGroupKey(activeAccount);
    const suppliedAccounts = parseAccountGroupKey(activeGroup);
    const consentAccountId = requestData?.disclosure?.account_id ?? null;
    if (typeof onJobStarted === "function") {
      onJobStarted({
        jobId,
        account: activeGroup,
        accountId: consentAccountId,
        requestId: requestData?.request_id ?? null,
      });
    }

    const pollDeadline = Date.now() + ((Number(execTimeoutSeconds) || 900) * 1000);
    const pollWait = Math.max(5, Number(pollIntervalMs) || 1500);
    let statusResult = await callToolForAccount(activeGroup, "video_job_status", { job_id: jobId });
    let statusInfo = interpretVideoJobStatus(statusResult);
    while (!statusInfo.terminal && Date.now() < pollDeadline) {
      await new Promise((r) => setTimeout(r, pollWait));
      statusResult = await callToolForAccount(activeGroup, "video_job_status", { job_id: jobId });
      statusInfo = interpretVideoJobStatus(statusResult);
    }

    if (!statusInfo.terminal) {
      throw providerError(`vgpumcp floorplan lock job ${jobId} timed out waiting for completion.`, "VIDEOMCP_TIMEOUT", 504, {
        job_id: jobId,
        outcome_class: "indeterminate",
        phase: statusInfo.phase,
        account: consentAccountId,
      });
    }
    if (!statusInfo.ok) {
      const outcomeClass = statusInfo.indeterminate ? "indeterminate" : (statusInfo.outcome || "failed");
      const errorCode = (statusInfo.code && statusInfo.code !== "VMCP_OK" ? statusInfo.code : null)
        || (statusInfo.indeterminate ? "VGPUMCP_JOB_INDETERMINATE" : "VGPUMCP_FLOORPLAN_LOCK_FAILED");
      throw providerError(
        statusInfo.message || `vgpumcp floorplan lock render ${outcomeClass} (${errorCode})`,
        errorCode,
        502,
        {
          job_id: jobId,
          outcome_class: outcomeClass,
          outcome: statusInfo.outcome,
          phase: statusInfo.phase,
          teardown_code: statusInfo.teardownCode,
          account: consentAccountId,
          backend_result: statusResult,
        },
      );
    }

    const receipt = statusResult?.data?.result;
    const clips = Array.isArray(receipt?.data?.clips) ? receipt.data.clips.filter((c) => c?.status === "ok") : [];
    if (!clips.length) {
      throw providerError("vgpumcp receipt lists no ok clip.", "FLOORPLAN_LOCK_OUTPUT_MISSING", 502, { job_id: jobId, backend_result: statusResult });
    }
    const destination = join(workDir, `rendered_${renderKey}.png`);
    const fetched = await retrieveSingleClip({
      clip: clips[0],
      destination,
      davInputPath,
      clientAccount: activeGroup,
      jobId,
      wsOutputs: statusResult?.data?.workspace_outputs,
    });
    if (fetched.davOutputPath) retrievedOutputDavPaths.push(fetched.davOutputPath);
    if (!fetched.ok) {
      throw providerError(`Floorplan lock output verification failed: ${fetched.reason}`, "FLOORPLAN_LOCK_OUTPUT_INVALID", 502, {
        job_id: jobId,
        ...fetched.details,
      });
    }

    const receiptData = receipt?.data && typeof receipt.data === "object" ? receipt.data : {};
    const spend = receiptData.spend?.data && typeof receiptData.spend.data === "object" ? receiptData.spend.data : null;
    const rotation = pickRotationInfo(statusResult?.data, receiptData, receipt) || null;
    const warm = extractWarmReceiptFields(receiptData, receipt, statusResult?.data, statusResult);
    const receiptAccountId = receiptData.account_id ?? consentAccountId ?? null;
    const accountLabel = labelForAccountId(receiptAccountId, suppliedAccounts) || activeGroup;

    return {
      renderedPath: destination,
      bytes: fetched.bytes,
      mimeType: "image/png",
      sha256: fetched.sha256,
      jobId,
      account: receiptAccountId,
      accountLabel,
      suppliedAccounts,
      rotation,
      ...warm,
      gpuHardware: rotation?.gpu_hardware ?? statusResult?.data?.gpu_hardware ?? null,
      spendUnits: spend?.spent_units ?? 0,
      backendResult: statusResult,
      durationMs: Date.now() - startedMs,
    };
  } finally {
    if (activeWsToken && stager) stager.trackWorkspaceInFlight(activeWsToken, -1);
    if (stager) {
      const outDir = stager.jobOutputDavDir(davInputPath, jobId);
      await stager.cleanupPaths([...uploadedDavPathsToClean, ...(outDir ? [outDir] : retrievedOutputDavPaths)]);
    }
  }
}
