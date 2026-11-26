import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * HTTP Route Group: AI Health/Schemas, Member & Anonymous AI Image Tasks,
 * VideoMCP Render Lifecycle, and Case-Scoped AI Image Task Endpoints.
 */
export function createAiGenerationRoutes({
  auth,
  ledger,
  outputs,
  jobRunner,
  mediaService,
  videoMcp,
  aiHealthConfig,
  isStyleTestAiPayload,
  videomcpBackendName,
  db,
  dataDir,
  rootDir,
  comfyUrl,
  comfyPython,
  send,
  readBody,
  corsHeaders,
  clientIp,
  uid,
  fail,
}) {
  async function handlePreAuthAiHealth(req, res, url) {
    if (req.method === "GET" && url.pathname === "/api/v1/ai/direction-completion/schema") {
      return send(req, res, 200, aiHealthConfig.buildDirectionSchema());
    }
    if (req.method === "GET" && url.pathname === "/api/v1/ai/health") {
      return send(req, res, 200, await aiHealthConfig.buildAiHealth());
    }
    if (req.method === "GET" && url.pathname === "/api/v1/ai/style-vision/health") {
      let models = [];
      try {
        const response = await fetch(`${comfyUrl}/object_info/CLIPVisionLoader`);
        if (response.ok) {
          const objectInfo = await response.json();
          models = objectInfo?.CLIPVisionLoader?.input?.required?.clip_name?.[0] || [];
        }
      } catch { /* ComfyUI CLIPVision offline; local PIL/Node trait analyzer handles StyleMix requests. */ }
      const localAnalyzerAvailable = existsSync(join(rootDir, "stylemix-vision.py")) && existsSync(join(rootDir, "stylemix-vision.mjs"));
      return send(req, res, 200, {
        status: models.length || localAnalyzerAvailable ? "ready" : "fallback_only",
        adapter: models.length ? "comfyui_clip_vision" : localAnalyzerAvailable ? "local_pil_trait_analyzer_v1" : "offline_color_geometry_heuristic_v1",
        models,
        confidence_cap: models.length ? null : 59,
        requires_confirmation: true,
        message: models.length ? "CLIP Vision model is available." : localAnalyzerAvailable ? "Local PIL/Node trait analyzer is active for StyleMix image analysis." : "Only low-confidence heuristic candidates are available.",
      });
    }
    return false;
  }

  async function handleMemberOrAnonAiRoutes(req, res, url, ctx) {
    if (req.method === "POST") {
      const memberCheckout = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/checkout-session$/);
      const memberSandboxCheckout = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/sandbox-checkout$/);
      const memberUnlockWithPoints = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/unlock-with-points$/);
      const memberImageTask = url.pathname === "/api/v1/ai/image-tasks";

      if (memberCheckout || memberSandboxCheckout || memberUnlockWithPoints || memberImageTask) {
        if (memberImageTask && auth.allowAnonStyleTestAi && !req.authUser && !req.oidcClaims) {
          const hasForeignBearer = Boolean(req.headers.authorization && req.headers.authorization !== `Bearer ${auth.localToken}`);
          if (!hasForeignBearer) {
            const payload = await readBody(req);
            if (isStyleTestAiPayload(payload)) {
              const anonCtx = {
                ...ctx,
                tenant_id: "public_trial",
                organization_id: "public_trial",
                user_id: "anonymous_style_test",
                user_email: null,
                member_tier: "anonymous_trial",
                case_authorization: null,
                purpose: ctx.purpose || "stylematch_style_test_reference",
                consent_ref: ctx.consent_ref || "consent_style_test_anon",
                trace_id: ctx.trace_id || `tr_anon_st_${Date.now()}`,
                idempotency_key: `anon_style_test:${req.headers["idempotency-key"] || uid("idem")}`,
              };
              const capToken = `aitok_${randomBytes(24).toString("hex")}`;
              const operation = {
                ...(payload.operation && typeof payload.operation === "object" ? payload.operation : {}),
                source_page: "style_test",
                task_scope: "style_test",
              };
              const result = await jobRunner.createImageTask({
                ...payload,
                user_id: undefined,
                stylematch_project_id: null,
                case_code: null,
                operation,
              }, anonCtx);
              db.prepare("UPDATE ai_image_tasks SET capability_token=? WHERE ai_task_id=? AND capability_token IS NULL")
                .run(capToken, result.task.ai_task_id);
              const storedToken = db.prepare("SELECT capability_token FROM ai_image_tasks WHERE ai_task_id=?").get(result.task.ai_task_id)?.capability_token || capToken;
              return send(req, res, result.created ? 202 : 200, { ...result, capability_token: storedToken });
            }
          }
        }

        const member = auth.requireVerifiedMember(req);
        const memberKey = `${member.user_id}:${req.headers["idempotency-key"] || uid("idem")}`;

        if (memberCheckout) {
          const task = auth.assertMemberOwnsAiTask(decodeURIComponent(memberCheckout[1]), member);
          const body = await readBody(req).catch(() => ({}));
          if (body?.mode === "sandbox" && !ledger.stripeSecretKey) {
            const fulfilled = ledger.fulfillCheckoutSession({
              id: `sandbox_${task.ai_task_id}`,
              client_reference_id: task.ai_task_id,
              payment_status: "paid",
              amount_total: 29900,
              currency: "twd",
              metadata: { ai_task_id: task.ai_task_id, mode: "sandbox_dev" },
            });
            return send(req, res, 200, { entitlement: fulfilled, checkout_url: null, sandbox_confirmed: true });
          }
          return send(req, res, 200, await ledger.createDownloadCheckout(task.ai_task_id));
        }

        if (memberSandboxCheckout) {
          const task = auth.assertMemberOwnsAiTask(decodeURIComponent(memberSandboxCheckout[1]), member);
          if (task.status !== "completed") fail("The generated file must be completed before checkout.", "AI_TASK_NOT_COMPLETED", 409);
          const body = await readBody(req).catch(() => ({}));
          const method = ["sandbox_dev", "bank_transfer"].includes(body?.payment_method) ? body.payment_method : "sandbox_dev";
          const fulfilled = ledger.fulfillCheckoutSession({
            id: `${method}_${task.ai_task_id}`,
            client_reference_id: task.ai_task_id,
            payment_status: "paid",
            amount_total: Number(body?.amount_total) || 29900,
            currency: "twd",
            metadata: { ai_task_id: task.ai_task_id, payment_method: method },
          });
          return send(req, res, 200, { entitlement: fulfilled, payment_method: method, sandbox_confirmed: true });
        }

        if (memberUnlockWithPoints) {
          const task = auth.assertMemberOwnsAiTask(decodeURIComponent(memberUnlockWithPoints[1]), member);
          return send(req, res, 200, ledger.unlockTaskWithPoints(task, member));
        }

        const { project: projectSnapshot, ...payload } = await readBody(req);
        const projectRef = payload.stylematch_project_id || payload.case_code || null;
        const project = payload.stylematch_project_id
          ? auth.ensureMemberProject(payload.stylematch_project_id, member, projectSnapshot)
          : (projectRef ? auth.assertMemberOwnsProject(projectRef, member) : null);
        if (payload.operation?.derived_direction_task_id) auth.assertMemberOwnsAiTask(payload.operation.derived_direction_task_id, member);
        const freeStyleTest = isStyleTestAiPayload(payload);
        const mctx = {
          ...auth.memberContext(ctx, member, project ? [project.stylematch_project_id, project.case_code] : []),
          idempotency_key: memberKey,
          charge_member_points: !freeStyleTest,
        };
        const result = await jobRunner.createImageTask({ ...payload, user_id: undefined }, mctx);
        return send(req, res, result.created ? 202 : 200, result);
      }
    }

    if (req.method === "GET" && req.authUser && (!String(req.headers["x-tenant-id"] || "").trim() || !String(req.headers["x-server-role"] || "").trim())) {
      const mTaskMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)$/);
      const mEntMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/download-entitlement$/);
      const mDlMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/download$/);
      const mImgMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/image$/);
      if (mTaskMatch || mEntMatch || mDlMatch || mImgMatch) {
        const aiTaskId = decodeURIComponent((mTaskMatch || mEntMatch || mDlMatch || mImgMatch)[1]);
        const ownedTask = auth.assertMemberOwnsAiTask(aiTaskId, req.authUser);
        if (mEntMatch) return send(req, res, 200, { entitlement: ledger.getDownloadEntitlement(ownedTask.ai_task_id) });
        const refreshed = await outputs.refreshImageTask(ownedTask.ai_task_id);
        if (mTaskMatch) return send(req, res, 200, { task: outputs.serializeImageTask(refreshed) });
        if (mDlMatch) {
          const entitlement = ledger.getDownloadEntitlement(ownedTask.ai_task_id);
          if (!entitlement.download_unlocked) fail("Payment is required before downloading this file.", "DOWNLOAD_PAYMENT_REQUIRED", 402);
        }
        if (refreshed.status !== "completed") fail("Image is not ready.", "AI_IMAGE_NOT_READY", 409);
        const output = await mediaService.readImageTaskOutput(refreshed);
        const bytes = output.bytes;
        res.writeHead(200, {
          "Content-Type": output.contentType,
          "Content-Length": bytes.length,
          ...(mDlMatch ? { "Content-Disposition": `attachment; filename="${ownedTask.ai_task_id}.png"`, "Cache-Control": "private, no-store" } : { "Cache-Control": "no-store" }),
          "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"],
          "X-AI-Task-Id": refreshed.ai_task_id,
          "X-Trace-Id": refreshed.trace_id,
        });
        return res.end(bytes);
      }
    }

    const anonStyleTestRead = auth.getAnonymousStyleTestTaskForRead(req, url);
    if (anonStyleTestRead) {
      const refreshed = await outputs.refreshImageTask(anonStyleTestRead.row.ai_task_id);
      if (anonStyleTestRead.isImage) {
        if (refreshed.status !== "completed") fail("Image is not ready.", "AI_IMAGE_NOT_READY", 409);
        const output = await mediaService.readImageTaskOutput(refreshed);
        const bytes = output.bytes;
        res.writeHead(200, { "Content-Type": output.contentType, "Content-Length": bytes.length, "Cache-Control": "no-store", "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"], "X-AI-Task-Id": refreshed.ai_task_id, "X-Trace-Id": refreshed.trace_id });
        return res.end(bytes);
      }
      return send(req, res, 200, { task: outputs.serializeImageTask(refreshed) });
    }

    return false;
  }

  async function handleVideoMcpRoutes(req, res, url, ctx) {
    if (req.method === "GET" && url.pathname === "/api/v1/stylematch/videomcp/capabilities") {
      return send(req, res, 200, videoMcp.capabilities());
    }
    const videoCapabilityToken = req.headers["x-render-capability"]
      || req.headers["x-capability-token"]
      || url.searchParams.get("token")
      || url.searchParams.get("capability_token")
      || null;

    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/videomcp/renders") {
      const authMember = req.authUser ? auth.requireVerifiedMember(req) : null;
      const isAnonymousTrial = !authMember && !req.headers.authorization && !req.oidcClaims;
      if (!authMember && !isAnonymousTrial) auth.assertWriteAccess(req);
      const payload = await readBody(req);
      if (authMember && payload.project_id) {
        auth.assertMemberOwnsProject(payload.project_id, authMember);
      } else if (!isAnonymousTrial && payload.project_id) {
        auth.assertStyleMatchCaseAuthorization(payload.project_id, ctx);
      }
      const effectiveCtx = authMember
        ? { ...auth.memberContext(ctx, authMember), member_tier: ["headquarter", "dealer", "certified_member"].includes(authMember.tier) ? authMember.tier : "certified_member" }
        : isAnonymousTrial
          ? { user_id: "anonymous", tenant_id: "public_trial", member_tier: "anonymous_trial", trace_id: `tr_anon_${Date.now()}` }
          : ctx;
      return send(req, res, 201, await videoMcp.create(payload, effectiveCtx, { authenticated: auth.isAuthenticatedRenderUser(req), anonymous: isAnonymousTrial, bypassTrialBudget: Boolean(authMember) }));
    }

    if (req.method === "POST" && url.pathname === "/api/v1/stylematch/videomcp/mask-suggestions") {
      auth.enforceRateLimit(`mask-suggest:ip:${clientIp(req)}`, { limit: 30, windowMs: 10 * 60 * 1000 });
      return send(req, res, 200, videoMcp.suggestMask(await readBody(req)));
    }

    const videoRenderRunMatch = url.pathname.match(/^\/api\/v1\/stylematch\/videomcp\/renders\/([^/]+)\/run$/);
    if (req.method === "POST" && videoRenderRunMatch) {
      const renderId = decodeURIComponent(videoRenderRunMatch[1]);
      const body = await readBody(req).catch(() => ({}));
      const token = videoCapabilityToken || body?.capability_token || null;
      const authMember = req.authUser ? auth.requireVerifiedMember(req) : null;
      const isAnonymousTrial = !authMember && ((!req.headers.authorization && !req.oidcClaims) || Boolean(token));
      if (!authMember && !token) auth.assertWriteAccess(req);
      const effectiveCtx = authMember
        ? { ...auth.memberContext(ctx, authMember), member_tier: ["headquarter", "dealer", "certified_member"].includes(authMember.tier) ? authMember.tier : "certified_member" }
        : isAnonymousTrial
          ? { user_id: "anonymous", tenant_id: "public_trial", member_tier: "anonymous_trial", trace_id: `tr_anon_${Date.now()}` }
          : ctx;

      const renderRow = db.prepare("SELECT render_id, user_id, status, render_mode, client_account FROM stylematch_video_render_jobs WHERE render_id=?").get(renderId);
      let spendResult = null;
      const renderFeatureKey = renderRow?.render_mode === "staging" ? "ai_staging" : "ai_restyle";
      if (authMember && ledger.enforced) {
        if (!renderRow) fail("Video render was not found.", "VIDEO_RENDER_NOT_FOUND", 404);
        if (renderRow.user_id !== authMember.user_id) fail("Only the authenticated creator may run this render.", "VIDEO_RENDER_FORBIDDEN", 403);
        if (renderRow.status !== "awaiting_authorization") fail("Video render is not awaiting authorization.", "VIDEO_RENDER_STATE_INVALID", 409, { status: renderRow.status });
        spendResult = ledger.spendForFeature({
          userId: authMember.user_id,
          featureKey: renderFeatureKey,
          referenceId: renderId,
          note: renderRow.render_mode === "staging" ? "空屋虛擬佈置 (Virtual Staging)" : "實景照片改風格 (Interior Restyle)",
        });
      }

      if (renderRow) {
        ledger.recordUsageCostStart({
          txId: spendResult?.tx?.id ?? null,
          userId: authMember?.user_id || effectiveCtx.user_id || renderRow.user_id || "anonymous",
          email: authMember?.email || null,
          featureKey: renderFeatureKey,
          referenceId: renderId,
          pointsCharged: spendResult?.charged || 0,
          provider: "vgpumcp",
          modelName: videomcpBackendName,
          colabAccount: renderRow.client_account || null,
        });
      }

      let runResult;
      try {
        runResult = await videoMcp.authorizeAndRun(
          renderId,
          effectiveCtx,
          { authenticated: auth.isAuthenticatedRenderUser(req) },
          { capabilityToken: token, bypassDailyQuota: Boolean(authMember), bypassTrialBudget: Boolean(authMember) },
        );
        aiHealthConfig.recordWarmSettlement?.(null);
      } catch (runError) {
        let refundRes = null;
        if (authMember && spendResult?.charged) {
          refundRes = ledger.refundFeature({ userId: authMember.user_id, referenceId: renderId, reason: runError?.message || "AI 彩現啟動失敗自動退回點數" });
        }
        ledger.finalizeUsageCost({
          referenceId: renderId,
          status: refundRes?.refunded ? "refunded" : "failed",
          pointsRefunded: refundRes?.refunded ? refundRes.amount : 0,
          provider: "vgpumcp",
          modelName: videomcpBackendName,
          colabAccount: renderRow?.client_account || null,
        });
        throw runError;
      }
      return send(req, res, 202, {
        ...runResult,
        ...(spendResult ? { points_charged: spendResult.charged, points_balance_after: spendResult.balance_after, feature_key: renderFeatureKey } : {}),
      });
    }

    const videoRenderImageMatch = url.pathname.match(/^\/api\/v1\/stylematch\/videomcp\/renders\/([^/]+)\/(before|after)$/);
    if (req.method === "GET" && videoRenderImageMatch) {
      const effectiveCtx = req.authUser ? { ...ctx, user_id: req.authUser.user_id, tenant_id: aiHealthConfig.defaultTenant } : ctx;
      const image = videoMcp.readImage(decodeURIComponent(videoRenderImageMatch[1]), effectiveCtx, videoRenderImageMatch[2], { authenticated: auth.isAuthenticatedRenderUser(req) }, { capabilityToken: videoCapabilityToken });
      res.writeHead(200, { "Content-Type": image.contentType, "Content-Length": image.bytes.length, "Cache-Control": "private, no-store", "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"] });
      return res.end(image.bytes);
    }

    const videoRenderMatch = url.pathname.match(/^\/api\/v1\/stylematch\/videomcp\/renders\/([^/]+)$/);
    if (req.method === "GET" && videoRenderMatch) {
      const renderId = decodeURIComponent(videoRenderMatch[1]);
      const effectiveCtx = req.authUser ? { ...ctx, user_id: req.authUser.user_id, tenant_id: aiHealthConfig.defaultTenant } : ctx;
      const statusPayload = await videoMcp.status(renderId, effectiveCtx, { authenticated: auth.isAuthenticatedRenderUser(req) }, { capabilityToken: videoCapabilityToken });
      const isFailureOutcome = ["failed", "failed_verification", "low_change"].includes(statusPayload?.status);
      if (statusPayload?.status === "completed" || isFailureOutcome) {
        aiHealthConfig.recordWarmSettlement({
          ...aiHealthConfig.extractWarmReceiptFields(statusPayload),
          ...(statusPayload?.account ? { account_id: statusPayload.account } : {}),
          ...(statusPayload?.account_label ? { account_label: statusPayload.account_label } : {}),
        });
        const renderJobRow = db.prepare("SELECT user_id, client_account, account_id, created_at, settled_at, actual_cost_units, backend_result FROM stylematch_video_render_jobs WHERE render_id=?").get(renderId);
        ledger.settleVideoRenderUsage({ renderId, statusPayload, renderJobRow, modelName: videomcpBackendName });
      }
      return send(req, res, 200, statusPayload);
    }

    const videoRenderManualSettleMatch = url.pathname.match(/^\/api\/v1\/stylematch\/videomcp\/renders\/([^/]+)\/manual-settle$/);
    if (req.method === "POST" && videoRenderManualSettleMatch) {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter"], "video_manual_settle");
      const renderId = decodeURIComponent(videoRenderManualSettleMatch[1]);
      return send(req, res, 200, videoMcp.manualSettleUnknown(renderId, { ...(await readBody(req)), ctx }));
    }

    return false;
  }

  async function handleCaseAiImageRoutes(req, res, url, ctx) {
    if (req.method === "POST" && url.pathname === "/api/v1/ai/image-tasks") {
      auth.assertWriteAccess(req);
      auth.assertMemberTier(ctx, ["headquarter", "dealer", "certified_member"], "ai_image_task");
      const payload = await readBody(req);
      auth.assertStyleMatchCaseAuthorization(payload.case_code, ctx);
      const result = await jobRunner.createImageTask(payload, ctx);
      return send(req, res, result.created ? 202 : 200, result);
    }

    const checkoutMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/checkout-session$/);
    if (req.method === "POST" && checkoutMatch) {
      auth.assertWriteAccess(req);
      const id = decodeURIComponent(checkoutMatch[1]);
      auth.assertAiTaskAuthorization(id, ctx);
      return send(req, res, 200, await ledger.createDownloadCheckout(id));
    }

    const entitlementMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/download-entitlement$/);
    if (req.method === "GET" && entitlementMatch) {
      const id = decodeURIComponent(entitlementMatch[1]);
      auth.assertAiTaskAuthorization(id, ctx);
      const sessionId = url.searchParams.get("session_id");
      if (sessionId) {
        const session = await ledger.retrieveStripeSession(sessionId);
        const sessionTaskId = session?.metadata?.ai_task_id || session?.client_reference_id;
        if (sessionTaskId !== id) fail("Checkout session does not belong to this AI task.", "PAYMENT_SESSION_TASK_MISMATCH", 403);
        ledger.fulfillCheckoutSession(session);
      }
      return send(req, res, 200, { entitlement: ledger.getDownloadEntitlement(id) });
    }

    const imageTaskMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)$/);
    if (req.method === "GET" && imageTaskMatch) {
      const id = decodeURIComponent(imageTaskMatch[1]);
      auth.assertAiTaskAuthorization(id, ctx);
      return send(req, res, 200, { task: outputs.serializeImageTask(await outputs.refreshImageTask(id)) });
    }

    const directionReferencesMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/direction-references$/);
    if (req.method === "GET" && directionReferencesMatch) {
      auth.assertWriteAccess(req);
      const id = decodeURIComponent(directionReferencesMatch[1]);
      auth.assertAiTaskAuthorization(id, ctx);
      const task = await outputs.refreshImageTask(id);
      if (task.tenant_id !== ctx.tenant_id || task.organization_id !== ctx.organization_id) fail("Direction task belongs to another tenant", "DIRECTION_SCOPE_MISMATCH", 403);
      const operation = JSON.parse(task.operation_metadata || "{}");
      if (!["stylematch-partial-room-completion-v1", "stylematch-concept-room-v1"].includes(operation.panorama_capture?.workflow_version)) fail("Not a direction completion task", "DIRECTION_TASK_REQUIRED", 400);
      if (task.status !== "completed") fail("方向補生成尚未完成", "DIRECTION_TASK_PENDING", 409);
      const directory = join(dataDir, "panorama-tasks", task.ai_task_id);
      writeFileSync(join(directory, "generated.png"), (await mediaService.readImageTaskOutput(task)).bytes);
      const result = spawnSync(comfyPython, [join(rootDir, "scripts", "complete_direction_views.py"), directory], { cwd: rootDir, timeout: 120000, encoding: "utf8", windowsHide: true });
      if (result.error || result.status !== 0) fail("四方向取景或尺寸檢查失敗", "DIRECTION_EXTRACTION_FAILED", 422);
      return send(req, res, 200, { task_id: id, ...JSON.parse(readFileSync(join(directory, "direction-references.json"), "utf8")) });
    }

    const downloadFileMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/download$/);
    if (req.method === "GET" && downloadFileMatch) {
      const aiTaskId = decodeURIComponent(downloadFileMatch[1]);
      auth.assertAiTaskAuthorization(aiTaskId, ctx);
      const entitlement = ledger.getDownloadEntitlement(aiTaskId);
      if (!entitlement.download_unlocked) fail("Payment is required before downloading this file.", "DOWNLOAD_PAYMENT_REQUIRED", 402);
      const task = await outputs.refreshImageTask(aiTaskId);
      if (task.status !== "completed") fail("Image is not ready.", "AI_IMAGE_NOT_READY", 409);
      const output = await mediaService.readImageTaskOutput(task);
      const bytes = output.bytes;
      res.writeHead(200, { "Content-Type": output.contentType, "Content-Length": bytes.length, "Content-Disposition": `attachment; filename="${aiTaskId}.png"`, "Cache-Control": "private, no-store", "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"], "X-AI-Task-Id": task.ai_task_id, "X-Trace-Id": task.trace_id });
      return res.end(bytes);
    }

    const imageFileMatch = url.pathname.match(/^\/api\/v1\/ai\/image-tasks\/([^/]+)\/image$/);
    if (req.method === "GET" && imageFileMatch) {
      const task = await outputs.refreshImageTask(decodeURIComponent(imageFileMatch[1]));
      if (task.status !== "completed") fail("Image is not ready.", "AI_IMAGE_NOT_READY", 409);
      const output = await mediaService.readImageTaskOutput(task);
      const bytes = output.bytes;
      res.writeHead(200, { "Content-Type": output.contentType, "Content-Length": bytes.length, "Cache-Control": "no-store", "Access-Control-Allow-Origin": corsHeaders(req)["Access-Control-Allow-Origin"], "X-AI-Task-Id": task.ai_task_id, "X-Trace-Id": task.trace_id });
      return res.end(bytes);
    }

    return false;
  }

  return {
    handlePreAuthAiHealth,
    handleMemberOrAnonAiRoutes,
    handleVideoMcpRoutes,
    handleCaseAiImageRoutes,
  };
}
