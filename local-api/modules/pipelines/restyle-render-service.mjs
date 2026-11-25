import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  BLOCKED_VGPU_ACCOUNTS,
  DEFAULT_DAV_SOCKET_PATH,
  MCP_APPS_PATH,
  VIDEOMCP_PRE_S1_FAILOVER_CODES,
  accountGroupKey,
  classifyStatus,
  createStdioAccountRouter,
  createVgpuGateway,
  createWebDavSocketClient,
  createWebDavStager,
  executeWebDavColabJob,
  extractFailoverErrorCode,
  extractWarmReceiptFields,
  extractWorkspaceToken,
  interpretVideoJobStatus,
  isPreS1FailoverCandidate,
  labelForAccountId,
  parseAccountGroupKey,
  partitionAccountGroups,
  pickRotationInfo,
  resolveMaxAccountsPerJob,
  resolveVideoMcpAccountPriority,
} from "../vgpu-gateway/index.mjs";
import {
  assessRenderChange,
  ensureRenderJobTables,
  jobInputDavPaths,
  retrieveRenderOutput,
  retrieveRenderSingleClip,
  serializeRenderRow,
} from "./restyle-output-helpers.mjs";
import {
  CANVAS_POLICY,
  CONSERVATIVE_JOB_MAX_UNITS,
  DAILY_LIMIT_ENV,
  DAILY_RENDER_LIMIT,
  LOW_CHANGE_MESSAGE,
  LOW_CHANGE_RMSE_THRESHOLD,
  QUOTA_TIME_ZONE,
  RENDER_MEMBER_TIERS,
  RUN_ENABLED_ENV,
  SDXL_ALLOWED_SAMPLERS,
  SDXL_ALLOWED_SCHEDULERS,
  SDXL_CANVAS_POLICY,
  SDXL_DEFAULT_DENOISE,
  SDXL_DEFAULT_GROW_MASK_BY,
  SDXL_DENOISE_BOUNDS,
  SDXL_IMG2IMG_BACKEND,
  SDXL_IMG2IMG_LOW_CHANGE_THRESHOLD,
  SDXL_INPAINT_BACKEND,
  SDXL_INPAINT_LOW_CHANGE_THRESHOLD,
  SDXL_IPADAPTER_BACKEND,
  SDXL_IPADAPTER_DEFAULT_DENOISE,
  STAGING_BACKEND,
  STAGING_ENABLED_ENV,
  STAGING_LOW_CHANGE_RMSE_THRESHOLD,
  STAGING_REFUSAL_MESSAGES,
  TERMINAL_STATUSES,
  TRIAL_BUDGET_CAP_ENV,
  TRIAL_BUDGET_TOTAL_CAP,
  VIDEOMCP_BACKEND,
  adapterError,
  assertRenderIdentity,
  assertStagingDisclosure,
  compareCapabilityTokens,
  composeRestyleCreateSpec,
  createDailyQuotaStore,
  createTrialBudgetStore,
  decodeImageDataUrl,
  filterLightingTerms,
  generateCapabilityToken,
  normalizeReferenceImage,
  normalizeStyleReferenceImage,
  normalizedCanvas,
  prepareSdxlInpaintSpec,
  prepareStagingMaskFile,
  resolveDailyRenderLimit,
  resolveDenoiseList,
  resolveStagingRender,
  resolveTrialBudgetCap,
  sanitizeSdxlRenderParams,
  selectRenderStrength,
  sha256Hex,
  suggestFloorMask,
} from "./restyle-prompt-builder.mjs";

export {
  CANVAS_POLICY,
  CONSERVATIVE_JOB_MAX_UNITS,
  DAILY_LIMIT_ENV,
  DAILY_RENDER_LIMIT,
  LOW_CHANGE_MESSAGE,
  QUOTA_TIME_ZONE,
  RENDER_MEMBER_TIERS,
  RUN_ENABLED_ENV,
  SDXL_ALLOWED_SAMPLERS,
  SDXL_ALLOWED_SCHEDULERS,
  SDXL_CANVAS_POLICY,
  SDXL_DEFAULT_DENOISE,
  SDXL_DEFAULT_GROW_MASK_BY,
  SDXL_DENOISE_BOUNDS,
  SDXL_IMG2IMG_BACKEND,
  SDXL_IMG2IMG_LOW_CHANGE_THRESHOLD,
  SDXL_INPAINT_BACKEND,
  SDXL_INPAINT_LOW_CHANGE_THRESHOLD,
  SDXL_IPADAPTER_BACKEND,
  SDXL_IPADAPTER_DEFAULT_DENOISE,
  STAGING_REFUSAL_MESSAGES,
  TRIAL_BUDGET_CAP_ENV,
  TRIAL_BUDGET_TOTAL_CAP,
  VIDEOMCP_BACKEND,
  assertRenderIdentity,
  compareCapabilityTokens,
  createDailyQuotaStore,
  createTrialBudgetStore,
  filterLightingTerms,
  generateCapabilityToken,
  normalizeReferenceImage,
  normalizeStyleReferenceImage,
  normalizedCanvas,
  resolveDailyRenderLimit,
  resolveDenoiseList,
  resolveTrialBudgetCap,
  sanitizeSdxlRenderParams,
};

/**
 * A5 Restyle / Staging / SDXL Direct Render Lifecycle Service.
 * Routes all VGPU transport, WebDAV staging, account pooling, and warm-lease calls through A4 (`modules/vgpu-gateway/index.mjs`).
 */
export function createRestyleRenderService(db, options = {}) {
  const dataDir = resolve(options.dataDir || ".");
  const exportDir = resolve(options.exportDir || join(homedir(), "Pictures", "videomcp"));
  const configuredAccounts = Array.isArray(options.accountPriority) && options.accountPriority.length
    ? options.accountPriority.map((a) => String(a).trim()).filter((a) => a && !BLOCKED_VGPU_ACCOUNTS.has(a.toLowerCase()))
    : resolveVideoMcpAccountPriority();
  if (!configuredAccounts.length) {
    throw adapterError("No permitted vgpumcp account is configured (miatlab.api is blocked).", "VGPU_ACCOUNT_BLOCKED", 500);
  }
  const maxAccountsPerJob = Number.isInteger(options.maxAccountsPerJob) && options.maxAccountsPerJob >= 1
    ? Math.min(16, options.maxAccountsPerJob)
    : resolveMaxAccountsPerJob();
  const accountList = partitionAccountGroups(configuredAccounts, maxAccountsPerJob).map(accountGroupKey);
  const logFn = options.log || ((line) => console.warn(line));

  const router = createStdioAccountRouter({
    configuredAccounts,
    accountList,
    command: options.command || null,
    timeouts: options.timeouts,
    callTool: options.callTool || null,
    mcpAppsPath: MCP_APPS_PATH,
    log: logFn,
  });
  const { effectiveGroupKey, callToolForAccount } = router;
  const callTool = (name, body) => callToolForAccount(accountList[0], name, body);

  const davSocketPath = options.davSocketPath !== undefined ? options.davSocketPath : DEFAULT_DAV_SOCKET_PATH;
  const webdavClient = options.webdavClient || (davSocketPath ? createWebDavSocketClient({ davSocketPath }) : null);
  const stager = createWebDavStager({ webdavClient, callTool: callToolForAccount });

  const gateway = createVgpuGateway({
    accountPriority: configuredAccounts,
    davSocketPath,
    webdavClient,
    callTool: (name, args, meta) => callToolForAccount(meta?.account || accountList[0], name, args),
  });

  const runEnabled = options.runEnabled ?? process.env[RUN_ENABLED_ENV] === "true";
  const quota = createDailyQuotaStore(db, options.quota);
  const trialBudget = options.trialBudgetStore || createTrialBudgetStore(db, options.trialBudget);
  const conservativeJobMax = Number(options.conservativeJobMaxUnits) || CONSERVATIVE_JOB_MAX_UNITS;
  const anonymousTrialEnabled = options.anonymousTrial !== false;
  const lowChangeThreshold = Number.isFinite(options.lowChangeThreshold) ? options.lowChangeThreshold : LOW_CHANGE_RMSE_THRESHOLD;
  const stagingEnabled = options.stagingEnabled ?? process.env[STAGING_ENABLED_ENV] === "true";
  const stagingLowChangeThreshold = Number.isFinite(options.stagingLowChangeThreshold) ? options.stagingLowChangeThreshold : STAGING_LOW_CHANGE_RMSE_THRESHOLD;

  ensureRenderJobTables(db);

  async function submitCreateForAccount(acct, { renderId, staging, backend = null, hasMask = false, normalizedPath, extraReferencePaths = [], maskPath, promptFiltered, negativeFiltered, denoiseList, renderSettings, execTimeoutSeconds, seed, maskExpectedSha }) {
    const targetBackend = backend || (staging ? STAGING_BACKEND : VIDEOMCP_BACKEND);
    const sendMask = Boolean(hasMask || staging);
    let referenceImages = [normalizedPath, ...(Array.isArray(extraReferencePaths) ? extraReferencePaths : [])];
    let maskImage = sendMask ? maskPath : null;
    let davInputPath = null;
    let uploadedDavPaths = [];
    if (webdavClient) {
      const filesToStage = [{ relPath: `inputs/${renderId}.png`, filePath: normalizedPath }];
      for (let i = 0; i < (extraReferencePaths || []).length; i += 1) {
        filesToStage.push({ relPath: `inputs/${renderId}_ref_${i + 1}.png`, filePath: extraReferencePaths[i] });
      }
      if (sendMask && maskPath) {
        filesToStage.push({ relPath: `inputs/${renderId}_mask.png`, filePath: maskPath });
        maskImage = `inputs/${renderId}_mask.png`;
      }
      const staged = await stager.stageFiles(acct, filesToStage);
      uploadedDavPaths = staged.uploadedPaths;
      davInputPath = staged.uploadedPaths[0] || null;
      referenceImages = filesToStage
        .filter((f) => !sendMask || !maskPath || f.relPath !== `inputs/${renderId}_mask.png`)
        .map((f) => f.relPath);
    }

    let result;
    let jobId;
    try {
      result = await callToolForAccount(acct, "video_job_create", {
        backend: targetBackend,
        gpu_shape: "L4",
        reference_images: referenceImages,
        ...(sendMask && maskImage ? { mask_image: maskImage } : {}),
        clips: denoiseList.map((denoise) => ({ prompt: promptFiltered, negative_prompt: negativeFiltered, denoise, ...(seed == null ? {} : { seed }) })),
        render: renderSettings,
        exec_timeout_seconds: execTimeoutSeconds,
        high_memory: false,
      });
      if (sendMask && result?.status !== "ok" && STAGING_REFUSAL_MESSAGES[result?.code]) {
        throw adapterError(STAGING_REFUSAL_MESSAGES[result.code], result.code, 422, { outcome_class: result.status, vmcp_message: result.message ?? null });
      }
      const data = requireOk(result, "job creation");
      jobId = data.job_id;
      if (sendMask && maskExpectedSha && (staging || data.mask?.sha256) && data.mask?.sha256 !== maskExpectedSha) {
        throw adapterError("擺設範圍遮罩核對失敗，請重設遮罩後再試。", "VIDEO_MASK_DIGEST_MISMATCH", 502, { videomcp_job_id: jobId, expected: maskExpectedSha, served: data.mask ?? null });
      }
    } catch (err) {
      await stager.cleanupPaths(uploadedDavPaths);
      throw err;
    }
    return { result, jobId, davInputPath };
  }

  const now = () => new Date().toISOString();
  function audit(renderId, action, ctx, detail) {
    db.prepare("INSERT INTO stylematch_video_audit_log VALUES (?,?,?,?,?,?,?)").run(`va_${randomUUID()}`, renderId, action, ctx.user_id || "anonymous", JSON.stringify(detail), ctx.trace_id || `tr_${Date.now()}`, now());
  }
  function requireOk(result, action) {
    if (result?.status !== "ok" || !result.data) throw adapterError(`videomcp ${action} was refused.`, result?.code || "VIDEOMCP_REFUSED", 502, { result });
    return result.data;
  }
  function assertStagingEnabled() {
    if (!stagingEnabled) throw adapterError(`Mask-based staging is not enabled; ${STAGING_ENABLED_ENV} stays off until the staging backend is validated.`, "VIDEO_STAGING_DISABLED", 503);
  }
  async function stagingDescriptor() {
    const result = await callTool("video_backends", {});
    const list = Array.isArray(result?.data) ? result.data : [];
    const descriptor = list.find((item) => item?.backend_id === STAGING_BACKEND);
    if (result?.status !== "ok" || !descriptor) throw adapterError("The staging backend is not registered.", "VIDEO_STAGING_NOT_READY", 503, { backend: STAGING_BACKEND });
    if (descriptor.readiness !== "ready") throw adapterError("The staging backend is not ready.", "VIDEO_STAGING_NOT_READY", 503, { backend: STAGING_BACKEND, readiness: descriptor.readiness, reasons: descriptor.readiness_reasons || [] });
    return descriptor;
  }
  async function prepareStaging(payload, directory, normalized) {
    const maskPrep = prepareStagingMaskFile(payload, directory, normalized, {
      convertCommand: options.convertCommand,
      identifyCommand: options.identifyCommand,
    });
    const descriptor = await stagingDescriptor();
    return { ...maskPrep, ...resolveStagingRender(descriptor) };
  }

  const retrieveSingleClipFn = (params) =>
    retrieveRenderSingleClip({
      ...params,
      webdavClient,
      exportDir,
      accountList,
      callToolForAccount,
    });

  return {
    quota,
    trialBudget,
    capabilities() {
      const quotaSnapshot = quota.inspect();
      return {
        backend: VIDEOMCP_BACKEND,
        sdxl_inpaint_backend: SDXL_INPAINT_BACKEND,
        sdxl_img2img_backend: SDXL_IMG2IMG_BACKEND,
        sdxl_ipadapter_backend: SDXL_IPADAPTER_BACKEND,
        daily_limit: quotaSnapshot.limit,
        quota_time_zone: QUOTA_TIME_ZONE,
        quota: quotaSnapshot,
        trial_budget: trialBudget.inspect(),
        anonymous_trial_enabled: anonymousTrialEnabled,
        authentication_required: !anonymousTrialEnabled,
        member_tiers: RENDER_MEMBER_TIERS,
        run_enabled: runEnabled,
        run_enable_env: RUN_ENABLED_ENV,
        run_requires_explicit_endpoint: true,
        canvas: CANVAS_POLICY,
        sdxl_canvas: SDXL_CANVAS_POLICY,
        webdav_socket_enabled: Boolean(davSocketPath),
        dav_socket_path: davSocketPath,
        staging_enabled: stagingEnabled,
        staging_backend: STAGING_BACKEND,
        staging_enable_env: STAGING_ENABLED_ENV,
      };
    },
    suggestMask(payload = {}) {
      assertStagingEnabled();
      const directory = join(dataDir, "videomcp-mask-suggest", randomUUID());
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      try {
        const sourcePath = join(directory, "source-image");
        const normalizedPath = join(directory, "normalized.png");
        writeFileSync(sourcePath, decodeImageDataUrl(payload.reference_image), { mode: 0o600 });
        const normalized = normalizeReferenceImage({ sourcePath, outputPath: normalizedPath, convertCommand: options.convertCommand, identifyCommand: options.identifyCommand });
        const suggestion = suggestFloorMask({ referencePath: normalizedPath, convertCommand: options.convertCommand, identifyCommand: options.identifyCommand });
        const { mask_png: maskPng, ...meta } = suggestion;
        return {
          ...meta,
          reference_sha256: normalized.sha256,
          normalized_image: `data:image/png;base64,${readFileSync(normalizedPath).toString("base64")}`,
          mask_image: `data:image/png;base64,${maskPng.toString("base64")}`,
        };
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
    async create(payload, ctx = {}, auth = {}) {
      const isAnonymous = !auth?.authenticated || !ctx?.user_id || ctx.user_id === "anonymous" || ctx.user_id === "local-admin";
      if (!isAnonymous) {
        assertRenderIdentity(ctx, auth);
      } else if (!anonymousTrialEnabled) {
        throw adapterError("An authenticated user is required for online rendering.", "VIDEO_AUTH_REQUIRED", 401);
      }
      const effectiveUserId = isAnonymous ? "anonymous" : String(ctx.user_id);
      const effectiveTenantId = isAnonymous ? "public_trial" : (String(ctx.tenant_id) || "public_trial");
      const isStaging = payload.mode === "staging";
      const isSdxlInpaint = payload.mode === "sdxl_inpaint";
      const isSdxlImg2Img = payload.mode === "sdxl_img2img";
      const isSdxlIpAdapter = payload.mode === "sdxl_ipadapter";
      const isSdxlDirect = isSdxlInpaint || isSdxlImg2Img || isSdxlIpAdapter;
      if (isStaging) assertStagingEnabled();

      const extraRefsInput = Array.isArray(payload.extra_reference_images) ? payload.extra_reference_images.filter(Boolean) : [];
      if (isSdxlIpAdapter && (extraRefsInput.length < 1 || extraRefsInput.length > 3)) {
        throw adapterError("sdxl-ipadapter-colab requires 2 to 4 reference images (1 base + 1 to 3 style refs).", "VIDEO_IMAGE_COUNT_INVALID", 422, { count: 1 + extraRefsInput.length });
      }

      const bypassBudget = auth?.bypassTrialBudget === true;
      if (!bypassBudget) {
        const budgetState = trialBudget.inspect();
        if (!budgetState.can_cover_job) {
          throw adapterError(
            "全站試用預算剩餘額度不足以支付單次彩現上限，新生成已暫停。",
            "TRIAL_BUDGET_EXHAUSTED",
            429,
            budgetState,
          );
        }
      }

      const renderId = `render_${randomUUID()}`;
      const directory = join(dataDir, "videomcp-renders", renderId);
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const sourcePath = join(directory, "source-image");
      const normalizedPath = join(directory, "normalized.png");
      writeFileSync(sourcePath, decodeImageDataUrl(payload.reference_image), { mode: 0o600 });
      const targetCanvas = isSdxlDirect && payload.target_width && payload.target_height
        ? { width: Number(payload.target_width), height: Number(payload.target_height) }
        : null;
      const normalized = normalizeReferenceImage({
        sourcePath,
        outputPath: normalizedPath,
        canvasPolicy: isSdxlDirect ? SDXL_CANVAS_POLICY : CANVAS_POLICY,
        targetCanvas,
        convertCommand: options.convertCommand,
        identifyCommand: options.identifyCommand,
      });
      const extraReferencePaths = [];
      if (isSdxlIpAdapter) {
        for (let idx = 0; idx < extraRefsInput.length; idx += 1) {
          const extraSrc = join(directory, `style-ref-source-${idx + 1}`);
          const extraOut = join(directory, `style-ref-${idx + 1}.png`);
          writeFileSync(extraSrc, decodeImageDataUrl(extraRefsInput[idx]), { mode: 0o600 });
          normalizeStyleReferenceImage({
            sourcePath: extraSrc,
            outputPath: extraOut,
            convertCommand: options.convertCommand,
            identifyCommand: options.identifyCommand,
          });
          extraReferencePaths.push(extraOut);
        }
      }
      const isAdmin = ctx.member_tier === "headquarter";
      const allowOverrides = isAdmin || auth?.allowServerRenderOverrides === true;
      if ((payload.denoise != null || payload.denoise_sweep != null || payload.render != null) && !allowOverrides) {
        throw adapterError("Only administrators may override denoise.", "VIDEO_DENOISE_FORBIDDEN", 403, { member_tier: ctx.member_tier || null });
      }
      const staging = isStaging ? await prepareStaging(payload, directory, normalized) : null;
      const sdxlInpaint = isSdxlInpaint
        ? prepareSdxlInpaintSpec(payload, directory, normalized, {
            convertCommand: options.convertCommand,
            identifyCommand: options.identifyCommand,
          })
        : null;
      const {
        composed,
        denoiseList,
        renderSettings,
        renderMode,
        backendId,
        prompt,
        negative,
        activeMaskPrep,
        execTimeoutSeconds,
        createSpec,
      } = composeRestyleCreateSpec({
        payload,
        isStaging,
        isSdxlInpaint,
        isSdxlImg2Img,
        isSdxlIpAdapter,
        isSdxlDirect,
        allowOverrides,
        staging,
        sdxlInpaint,
        extraReferencePaths,
      });

      audit(renderId, "video.image.normalized", ctx, normalized);
      audit(renderId, "video.prompt.filtered", ctx, { removed: [...prompt.removed, ...negative.removed] });
      audit(renderId, "video.prompt.composed", ctx, { backend: backendId, style_id: composed.style_id, room_key: composed.room_key, mode: renderMode, reference_count: 1 + extraReferencePaths.length, denoise: denoiseList, render: renderSettings, ...(activeMaskPrep ? { mask_sha256: activeMaskPrep.mask.sha256, mask_coverage: activeMaskPrep.mask.coverage } : {}) });

      let result;
      let jobId;
      let davInputPath = null;
      let activeAccount = accountList[0];
      for (let accountIdx = 0; accountIdx < accountList.length; accountIdx += 1) {
        const acct = accountList[accountIdx];
        activeAccount = acct;
        try {
          const submitted = await submitCreateForAccount(acct, {
            renderId,
            staging,
            backend: backendId,
            hasMask: Boolean(activeMaskPrep),
            normalizedPath,
            extraReferencePaths,
            maskPath: activeMaskPrep?.path ?? null,
            promptFiltered: prompt.filtered,
            negativeFiltered: negative.filtered,
            denoiseList,
            renderSettings,
            execTimeoutSeconds,
            seed: payload.seed,
            maskExpectedSha: activeMaskPrep?.mask?.sha256 ?? null,
          });
          result = submitted.result;
          jobId = submitted.jobId;
          davInputPath = submitted.davInputPath;
          break;
        } catch (error) {
          if (error?.code === "VIDEO_MASK_DIGEST_MISMATCH") {
            audit(renderId, "video.job.mask_digest_mismatch", ctx, error.details || {});
            throw error;
          }
          if (activeMaskPrep && STAGING_REFUSAL_MESSAGES[error?.code]) {
            audit(renderId, "video.job.create_refused", ctx, { code: error.code, message: error.details?.vmcp_message ?? error.message });
            throw error;
          }
          const rawOutcome = error?.details?.result;
          const canFailover = accountIdx + 1 < accountList.length && (isPreS1FailoverCandidate(error) || isPreS1FailoverCandidate(rawOutcome));
          if (canFailover) {
            const failCode = extractFailoverErrorCode(rawOutcome) || extractFailoverErrorCode(error);
            audit(renderId, "video.account.failover", ctx, {
              stage: "create",
              from: acct,
              to: accountList[accountIdx + 1],
              code: failCode,
            });
            continue;
          }
          if (error?.code === "VIDEOMCP_REFUSED") {
            throw error;
          }
          audit(renderId, "video.job.create_failed", ctx, { error: error.message, code: error.code, details: error.details });
          throw adapterError(
            `videomcp job creation failed: ${error.message}`,
            error.code || "VIDEOMCP_CREATE_FAILED",
            error.status || error.statusCode || 502,
            { ...(error.details || {}), outcome_class: error.details?.outcome_class || "indeterminate", cause: error.message },
          );
        }
      }
      activeAccount = effectiveGroupKey(activeAccount);
      const at = now();
      const capabilityToken = generateCapabilityToken();

      db.prepare(`INSERT INTO stylematch_video_render_jobs
        (render_id,videomcp_job_id,user_id,tenant_id,project_id,status,normalized_image_path,prompt,negative_prompt,removed_terms,quota_day,backend_result,trace_id,capability_token,reserved_units,webdav_input_path,render_mode,mask_path,mask_sha256,client_account,create_spec,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(renderId, jobId, effectiveUserId, effectiveTenantId, payload.project_id || null, "awaiting_authorization", normalizedPath, prompt.filtered, negative.filtered, JSON.stringify([...prompt.removed, ...negative.removed]), null, JSON.stringify(result), ctx.trace_id || `tr_${Date.now()}`, capabilityToken, 0.0, davInputPath, renderMode, activeMaskPrep?.path ?? null, activeMaskPrep?.mask.sha256 ?? null, activeAccount, JSON.stringify(createSpec), at, at);
      audit(renderId, "video.job.created", ctx, { backend: backendId, videomcp_job_id: jobId, capability_token: capabilityToken, client_account: activeAccount });
      return {
        render_id: renderId,
        backend: backendId,
        capability_token: capabilityToken,
        videomcp_job_id: jobId,
        status: "awaiting_authorization",
        normalization: normalized,
        removed_terms: [...prompt.removed, ...negative.removed],
        mode: renderMode,
        denoise: denoiseList,
        ...(activeMaskPrep ? { mask: activeMaskPrep.mask } : {}),
      };
    },
    async authorizeAndRun(renderId, ctx = {}, auth = {}, optionsCall = {}) {
      if (!runEnabled) throw adapterError(`Billable online rendering is disabled; set ${RUN_ENABLED_ENV}=true to enable it.`, "VIDEO_RUN_DISABLED", 503);
      const capabilityToken = optionsCall.capabilityToken || ctx?.capabilityToken;
      const row = ownedRow(renderId, ctx, capabilityToken);
      if (row.status !== "awaiting_authorization") throw adapterError("Video render is not awaiting authorization.", "VIDEO_RENDER_STATE_INVALID", 409, { status: row.status });

      let quotaReservation = null;
      if (!optionsCall.bypassDailyQuota) {
        try { quotaReservation = quota.reserve(); } catch (error) {
          audit(renderId, "video.quota.refused", ctx, { code: error.code, ...error.details });
          throw error;
        }
      }
      let budgetReservation;
      if (optionsCall.bypassTrialBudget === true) {
        budgetReservation = { reserved_amount: 0, remaining_units: trialBudget.inspect().remaining_units };
      } else {
        try {
          budgetReservation = trialBudget.reserve(conservativeJobMax);
        } catch (error) {
          if (quotaReservation) quota.release(quotaReservation.day);
          audit(renderId, "video.budget.refused", ctx, { code: error.code, ...error.details });
          throw error;
        }
      }
      audit(renderId, "video.budget.reserved", ctx, { budget: budgetReservation, quota: quotaReservation });
      db.prepare("UPDATE stylematch_video_render_jobs SET reserved_units=? WHERE render_id=?").run(budgetReservation.reserved_amount, renderId);

      const initialAccount = row.client_account || accountList[0];
      const startIndex = Math.max(0, accountList.findIndex((key) => key === initialAccount || effectiveGroupKey(key) === initialAccount));
      let activeJobId = row.videomcp_job_id;
      let activeAccount = initialAccount;
      let parsedSpec = null;
      try {
        parsedSpec = row.create_spec ? JSON.parse(row.create_spec) : null;
      } catch {
        parsedSpec = null;
      }

      let requestData;
      let runResult;
      let activeWsToken = extractWorkspaceToken(null, row.webdav_input_path);
      let wsInFlightTracked = false;
      const trackActiveWorkspace = (davPath) => {
        const nextToken = extractWorkspaceToken(null, davPath);
        if (wsInFlightTracked && activeWsToken !== nextToken) {
          stager.trackWorkspaceInFlight(activeWsToken, -1);
          wsInFlightTracked = false;
        }
        activeWsToken = nextToken;
        if (!wsInFlightTracked && activeWsToken) {
          stager.trackWorkspaceInFlight(activeWsToken, 1);
          wsInFlightTracked = true;
        }
      };
      if (webdavClient && activeWsToken) {
        stager.trackWorkspaceInFlight(activeWsToken, 1);
        wsInFlightTracked = true;
      }
      for (let accountIdx = startIndex; accountIdx < accountList.length; accountIdx += 1) {
        const acct = accountList[accountIdx];
        activeAccount = acct;
        requestData = undefined;
        runResult = undefined;
        let runAttempted = false;
        try {
          if (accountIdx > startIndex) {
            const isStaging = row.render_mode === "staging";
            const isSdxlInpaint = row.render_mode === "sdxl_inpaint";
            const isSdxlImg2Img = row.render_mode === "sdxl_img2img";
            const isSdxlIpAdapter = row.render_mode === "sdxl_ipadapter";
            const fallbackBackend = isStaging ? STAGING_BACKEND : isSdxlInpaint ? SDXL_INPAINT_BACKEND : isSdxlIpAdapter ? SDXL_IPADAPTER_BACKEND : isSdxlImg2Img ? SDXL_IMG2IMG_BACKEND : VIDEOMCP_BACKEND;
            const spec = parsedSpec || {
              backend: fallbackBackend,
              hasMask: isStaging || isSdxlInpaint,
              extraReferencePaths: [],
              denoiseList: [isSdxlIpAdapter ? SDXL_IPADAPTER_DEFAULT_DENOISE : (isSdxlInpaint || isSdxlImg2Img) ? SDXL_DEFAULT_DENOISE : selectRenderStrength(row.render_mode || "restyle").denoise],
              renderSettings: isSdxlInpaint ? { grow_mask_by: SDXL_DEFAULT_GROW_MASK_BY } : (isSdxlImg2Img || isSdxlIpAdapter) ? {} : selectRenderStrength(row.render_mode || "restyle").render,
              execTimeoutSeconds: isStaging ? 600 : isSdxlInpaint ? 900 : 1800,
              seed: null,
            };
            const recreated = await submitCreateForAccount(acct, {
              renderId,
              staging: isStaging,
              backend: spec.backend || fallbackBackend,
              hasMask: Boolean(spec.hasMask || isStaging || isSdxlInpaint),
              normalizedPath: row.normalized_image_path,
              extraReferencePaths: spec.extraReferencePaths || [],
              maskPath: row.mask_path || null,
              promptFiltered: row.prompt,
              negativeFiltered: row.negative_prompt,
              denoiseList: spec.denoiseList,
              renderSettings: spec.renderSettings,
              execTimeoutSeconds: spec.execTimeoutSeconds,
              seed: spec.seed,
              maskExpectedSha: row.mask_sha256 || null,
            });
            activeJobId = recreated.jobId;
            trackActiveWorkspace(recreated.davInputPath);
            db.prepare("UPDATE stylematch_video_render_jobs SET videomcp_job_id=?,client_account=?,webdav_input_path=?,updated_at=? WHERE render_id=?")
              .run(activeJobId, effectiveGroupKey(acct), recreated.davInputPath, now(), renderId);
          }

          requestData = requireOk(await callToolForAccount(acct, "video_consent_request", { job_id: activeJobId }), "consent request");
          if (row.render_mode === "staging") assertStagingDisclosure(requestData.disclosure, row);
          const grantData = requireOk(await callToolForAccount(acct, "video_consent_grant", { request_id: requestData.request_id }), "consent grant");
          runAttempted = true;
          runResult = await callToolForAccount(acct, "video_job_run", { job_id: activeJobId, consent_token: grantData.token });
          if (runResult?.status !== "ok") throw adapterError("videomcp run was refused.", runResult?.code || "VIDEOMCP_RUN_REFUSED", 502, { result: runResult });
          break;
        } catch (error) {
          const refused = !runAttempted || runResult !== undefined || error.details?.outcome_class === "not-run";
          const canFailover = refused && accountIdx + 1 < accountList.length && (isPreS1FailoverCandidate(runResult) || isPreS1FailoverCandidate(error));
          if (canFailover) {
            const failCode = extractFailoverErrorCode(runResult) || extractFailoverErrorCode(error);
            audit(renderId, "video.account.failover", ctx, {
              stage: "authorize_and_run",
              from: acct,
              to: accountList[accountIdx + 1],
              code: failCode,
            });
            continue;
          }
          if (refused) {
            if (wsInFlightTracked) {
              stager.trackWorkspaceInFlight(activeWsToken, -1);
              wsInFlightTracked = false;
            }
            trialBudget.release(budgetReservation.reserved_amount);
            if (quotaReservation) quota.release(quotaReservation.day);
            db.prepare("UPDATE stylematch_video_render_jobs SET reserved_units=0 WHERE render_id=?").run(renderId);
          }
          const requestId = requestData?.request_id ?? null;
          const accountId = requestData?.disclosure?.account_id ?? null;
          const newStatus = refused ? "awaiting_authorization" : "unknown";
          db.prepare("UPDATE stylematch_video_render_jobs SET status=?,quota_day=?,request_id=?,account_id=?,backend_result=?,updated_at=? WHERE render_id=?")
            .run(newStatus, refused ? null : (quotaReservation?.day || null), requestId, accountId, JSON.stringify(error.details || { message: error.message }), now(), renderId);
          audit(renderId, refused ? "video.job.run_refused" : "video.job.run_unknown", ctx, {
            code: error.code,
            request_id: requestId,
            account: accountId,
            client_account: acct,
            budget_released: refused,
            reserved_held: !refused,
            details: error.details || null,
          });
          throw error;
        }
      }
      const accountId = requestData.disclosure?.account_id ?? null;
      db.prepare("UPDATE stylematch_video_render_jobs SET status='running',quota_day=?,request_id=?,account_id=?,client_account=?,backend_result=?,updated_at=? WHERE render_id=?")
        .run(quotaReservation?.day || null, requestData.request_id, accountId, effectiveGroupKey(activeAccount), JSON.stringify(runResult), now(), renderId);
      audit(renderId, "video.job.run_authorized", ctx, { request_id: requestData.request_id, account: accountId, client_account: activeAccount, max_cost_units: requestData.disclosure?.max_cost_units ?? null, budget: budgetReservation, run: runResult });
      return { render_id: renderId, status: "running", budget: budgetReservation, quota: quotaReservation, disclosure: requestData, backend: runResult };
    },
    async status(renderId, ctx = {}, auth = {}, optionsCall = {}) {
      const capabilityToken = optionsCall.capabilityToken || ctx?.capabilityToken;
      const row = ownedRow(renderId, ctx, capabilityToken);
      if (TERMINAL_STATUSES.has(row.status) || row.status === "awaiting_authorization") return serializeRow(row, { polled: false });
      let result;
      try {
        result = await callToolForAccount(row.client_account || accountList[0], "video_job_status", { job_id: row.videomcp_job_id });
      } catch (error) {
        markPolled(renderId, "unknown", { transport_error: error.code, details: error.details || null });
        return serializeRow(ownedRow(renderId, ctx, capabilityToken), { polled: true, transport_error: error.code });
      }
      const decision = classifyStatus(result);
      const interpreted = interpretVideoJobStatus(result);
      const statusWsToken = extractWorkspaceToken(null, row.webdav_input_path);
      if (!decision.final) {
        markPolled(renderId, decision.status, result);
        if (interpreted.isFinal || interpreted.isSettled) {
          if (webdavClient && statusWsToken) stager.trackWorkspaceInFlight(statusWsToken, -1);
          const outDir = stager.jobOutputDavDir(row.webdav_input_path, row.videomcp_job_id);
          await stager.cleanupPaths([...jobInputDavPaths(row, webdavClient), ...(outDir ? [outDir] : [])]);
        }
        return serializeRow(ownedRow(renderId, ctx, capabilityToken), { polled: true, backend: result });
      }
      const receipt = result?.data?.result;
      let outcome = { status: decision.status, code: interpreted.code ?? receipt?.code ?? result?.code ?? null, output: null, verification: null };
      let change = null;
      const retrievedDavPaths = [];
      try {
        if (decision.status === "completed") {
          const retrieved = await retrieveRenderOutput({ renderId, receipt, row, backendResult: result, dataDir, retrieveSingleClipFn });
          if (Array.isArray(retrieved.retrievedPaths)) retrievedDavPaths.push(...retrieved.retrievedPaths);
          const { retrievedPaths: _ignoredPaths, ...retrievedOutcome } = retrieved;
          outcome = { ...outcome, ...retrievedOutcome };
          if (outcome.status === "completed") {
            change = assessRenderChange({
              renderId,
              row,
              copies: retrieved.copies,
              dataDir,
              options,
              lowChangeThreshold,
              stagingLowChangeThreshold,
            });
            if (change.low_change) outcome = { ...outcome, status: "low_change", code: "STYLEMATCH_LOW_CHANGE" };
          }
        }
        const receiptData = receipt?.data && typeof receipt.data === "object" ? receipt.data : {};
        const spend = receiptData.spend?.data && typeof receiptData.spend.data === "object" ? receiptData.spend.data : null;
        const accountId = receiptData.account_id ?? row.account_id ?? null;
        const actualSpend = spend?.spent_units ?? 0;
        const reservedUnits = Number(row.reserved_units || 0);
        const at = now();
        const changed = db.prepare(`UPDATE stylematch_video_render_jobs SET status=?,receipt_code=?,account_id=?,output_path=?,output_sha256=?,actual_cost_units=?,backend_result=?,settled_at=?,updated_at=?
          WHERE render_id=? AND status IN ('running','unknown')`)
          .run(outcome.status, outcome.code, accountId, outcome.output?.path ?? null, outcome.output?.sha256 ?? null, actualSpend, JSON.stringify(result), at, at, renderId);
        if (Number(changed.changes) === 1) {
          let quotaReleased = false;
          if (outcome.status === "completed") {
            if (reservedUnits > 0) trialBudget.settle(reservedUnits, actualSpend);
          } else if (["failed", "failed_verification", "low_change"].includes(outcome.status)) {
            if (reservedUnits > 0) {
              if (actualSpend > 0) trialBudget.settle(reservedUnits, actualSpend);
              else trialBudget.release(reservedUnits);
            }
            if (row.quota_day) { quota.release(row.quota_day); quotaReleased = true; }
          }
          const warmAudit = extractWarmReceiptFields(receiptData, receipt, result?.data, result);
          audit(renderId, "video.job.settled", ctx, {
            status: outcome.status, receipt_status: receipt?.status ?? null, receipt_code: outcome.code,
            request_id: row.request_id ?? null, account: accountId,
            actual_cost: actualSpend, actual_cost_method: spend?.method ?? null, spend_code: receiptData.spend?.code ?? null,
            videomcp_job_id: row.videomcp_job_id, output_sha256: outcome.output?.sha256 ?? null, verification: outcome.verification,
            supplied_accounts: parseAccountGroupKey(row.client_account), rotation: pickRotationInfo(result?.data, receiptData, receipt),
            ...(Object.keys(warmAudit).length ? { warm: warmAudit } : {}),
            change, quota_released: quotaReleased,
          });
        }
      } finally {
        if (webdavClient && statusWsToken) stager.trackWorkspaceInFlight(statusWsToken, -1);
        const outDir = stager.jobOutputDavDir(row.webdav_input_path, row.videomcp_job_id);
        await stager.cleanupPaths([...jobInputDavPaths(row, webdavClient), ...(outDir ? [outDir] : retrievedDavPaths)]);
      }
      return serializeRow(ownedRow(renderId, ctx, capabilityToken), { polled: true, backend: result });
    },
    readImage(renderId, ctx = {}, kind, auth = {}, optionsCall = {}) {
      const capabilityToken = optionsCall.capabilityToken || ctx?.capabilityToken;
      const row = ownedRow(renderId, ctx, capabilityToken);
      if (kind === "before") return { bytes: readFileSync(row.normalized_image_path), contentType: "image/png" };
      if (row.status !== "completed" || !row.output_path) throw adapterError("Rendered image is not available.", "VIDEO_OUTPUT_NOT_READY", 409, { status: row.status });
      const bytes = readFileSync(row.output_path);
      if (sha256Hex(bytes) !== row.output_sha256) throw adapterError("Local render copy no longer matches its verified sha256.", "VIDEO_OUTPUT_TAMPERED", 500);
      return { bytes, contentType: "image/png" };
    },
    manualSettleUnknown(renderId, { action = "release", actualSpend = 0, ctx = {} } = {}) {
      const row = db.prepare("SELECT * FROM stylematch_video_render_jobs WHERE render_id=?").get(renderId);
      if (!row) throw adapterError("Render job not found.", "VIDEO_RENDER_NOT_FOUND", 404);
      if (row.status !== "unknown") throw adapterError("Only unknown jobs can be manually settled.", "VIDEO_RENDER_NOT_UNKNOWN", 409, { status: row.status });
      const reserved = Number(row.reserved_units || 0);
      const at = now();
      if (action === "spend") {
        trialBudget.settle(reserved, actualSpend);
        db.prepare("UPDATE stylematch_video_render_jobs SET status='settled_manual',actual_cost_units=?,updated_at=? WHERE render_id=?")
          .run(actualSpend, at, renderId);
      } else {
        trialBudget.release(reserved);
        db.prepare("UPDATE stylematch_video_render_jobs SET status='released_manual',updated_at=? WHERE render_id=?")
          .run(at, renderId);
      }
      audit(renderId, "video.job.manual_settled", ctx, { action, reserved, actualSpend });
      return { render_id: renderId, status: action === "spend" ? "settled_manual" : "released_manual", reserved_units: 0 };
    },
    async runFloorplanComfyLockJob({
      jobSpec,
      taskId,
      workDir,
      execTimeoutSeconds = 900,
      pollIntervalMs = 1500,
      onJobStarted = null,
    } = {}) {
      if (!runEnabled) {
        throw adapterError(`Billable online rendering is disabled; set ${RUN_ENABLED_ENV}=true to enable it.`, "VIDEO_RUN_DISABLED", 503);
      }
      return executeWebDavColabJob({
        accountList,
        effectiveGroupKey,
        callToolForAccount,
        stager,
        retrieveSingleClip: retrieveSingleClipFn,
        jobSpec,
        taskId,
        workDir,
        execTimeoutSeconds,
        pollIntervalMs,
        onJobStarted,
      });
    },
    warmRenew: (args) => gateway.warmRenew(args),
    warmStop: (args) => gateway.warmStop(args),
    close() {
      gateway.close();
      router.close();
    },
  };

  function ownedRow(renderId, ctx = {}, capabilityToken = null) {
    const row = db.prepare("SELECT * FROM stylematch_video_render_jobs WHERE render_id=?").get(renderId);
    if (!row) throw adapterError("Video render was not found.", "VIDEO_RENDER_NOT_FOUND", 404);
    if (capabilityToken && compareCapabilityTokens(row.capability_token, capabilityToken)) return row;
    if (ctx?.user_id && row.user_id === ctx.user_id) {
      if (!ctx.tenant_id || row.tenant_id === ctx.tenant_id) return row;
    }
    if (ctx?.user_id && row.user_id !== ctx.user_id) {
      throw adapterError("Only the authenticated creator or capability holder may access this render.", "VIDEO_RENDER_FORBIDDEN", 403);
    }
    throw adapterError("Video render was not found.", "VIDEO_RENDER_NOT_FOUND", 404);
  }
  function markPolled(renderId, status, backend) {
    db.prepare("UPDATE stylematch_video_render_jobs SET status=?,backend_result=?,updated_at=? WHERE render_id=? AND status IN ('running','unknown')").run(status, JSON.stringify(backend), now(), renderId);
  }
  function serializeRow(row, extra) {
    return serializeRenderRow(row, extra, { effectiveGroupKey, labelForAccountId });
  }
}

export const createVideoMcpAdapter = createRestyleRenderService;

export async function executeFloorplanComfyLockJob({
  jobSpec,
  taskId,
  workDir,
  env = process.env,
  config = {},
  runCommand = null,
  videoMcp = null,
  callTool = null,
  webdavClient = null,
  execTimeoutSeconds = 900,
  pollIntervalMs = 1500,
  onJobStarted = null,
} = {}) {
  if (videoMcp && typeof videoMcp.runFloorplanComfyLockJob === "function") {
    return videoMcp.runFloorplanComfyLockJob({
      jobSpec,
      taskId,
      workDir,
      execTimeoutSeconds,
      pollIntervalMs,
      onJobStarted,
    });
  }
  const toolFn = typeof runCommand === "function" ? runCommand : callTool;
  const cmdOverride = Array.isArray(runCommand) ? runCommand : (config.command || null);
  const resolvedDavSock = config.davSocketPath !== undefined
    ? config.davSocketPath
    : (env?.STYLEMATCH_VGPUMCP_DAV_SOCKET || env?.VGPU_CLIENT_DAV_SOCKET || DEFAULT_DAV_SOCKET_PATH);
  const ephemeralDb = new DatabaseSync(":memory:");
  const adapter = createRestyleRenderService(ephemeralDb, {
    dataDir: config.dataDir || workDir || ".",
    exportDir: config.exportDir,
    davSocketPath: resolvedDavSock,
    webdavClient: webdavClient || undefined,
    callTool: toolFn || undefined,
    command: cmdOverride || undefined,
    accountPriority: config.accountPriority || resolveVideoMcpAccountPriority(env),
    maxAccountsPerJob: config.maxAccountsPerJob,
    runEnabled: config.runEnabled ?? (env?.[RUN_ENABLED_ENV] === "true" || Boolean(toolFn)),
    timeouts: config.timeouts,
  });
  try {
    return await adapter.runFloorplanComfyLockJob({
      jobSpec,
      taskId,
      workDir,
      execTimeoutSeconds,
      pollIntervalMs,
      onJobStarted,
    });
  } finally {
    adapter.close();
    ephemeralDb.close();
  }
}
