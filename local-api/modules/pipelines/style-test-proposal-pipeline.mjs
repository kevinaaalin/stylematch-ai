import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { connect as connectNet } from "node:net";
import { join } from "node:path";
import { connect as connectTls } from "node:tls";
import {
  buildMimeMessage as buildTemplateMime,
  mailConfigFromEnv,
  renderStyleTestResultEmail,
} from "../../email-templates.mjs";
import {
  STYLE_TEST_IMAGE_TOTAL,
  createStyleTestDeliveryQueue,
} from "../../style-test-delivery-queue.mjs";

export { STYLE_TEST_IMAGE_TOTAL };

/**
 * Identifies unauthenticated/free StyleTest reference image generation payloads.
 */
export function isStyleTestAiPayload(payload = {}) {
  if (!payload || typeof payload !== "object") return false;
  const sourcePage = payload.source_page ? String(payload.source_page).trim() : null;
  const taskScope = payload.task_scope ? String(payload.task_scope).trim() : null;
  if (sourcePage !== "style_test" && taskScope !== "style_test") return false;
  if (sourcePage && sourcePage !== "style_test") return false;
  if (taskScope && taskScope !== "style_test") return false;
  if (payload.output_type === "equirectangular_2_1") return false;
  if (Array.isArray(payload.source_media_urls) && payload.source_media_urls.some(Boolean)) return false;
  if (payload.stylematch_project_id || payload.case_code) return false;
  if (payload.operation?.derived_direction_task_id) return false;
  return true;
}

function waitForSmtpResponse(socket) {
  return new Promise((resolve, reject) => {
    let response = "";
    const timer = setTimeout(() => finish(new Error("SMTP response timed out.")), 20000);
    const onData = (chunk) => {
      response += chunk.toString("utf8");
      const lines = response.split("\r\n").filter(Boolean);
      if (lines.some((line) => /^\d{3} /.test(line))) finish(null, response);
    };
    const onError = (error) => finish(error);
    const finish = (error, value) => {
      clearTimeout(timer);
      socket.off("data", onData);
      socket.off("error", onError);
      if (error) reject(error);
      else resolve(value);
    };
    socket.on("data", onData);
    socket.on("error", onError);
  });
}

async function smtpCommand(socket, command, acceptedCodes) {
  const responsePromise = waitForSmtpResponse(socket);
  socket.write(`${command}\r\n`);
  const response = await responsePromise;
  const code = Number(response.slice(0, 3));
  if (!acceptedCodes.includes(code)) throw new Error(`SMTP rejected ${command.split(" ")[0]} with ${response.trim()}`);
  return response;
}

function connectSmtpSocket(factory, eventName) {
  return new Promise((resolve, reject) => {
    const socket = factory();
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error("SMTP connection timed out."));
    }, 20000);
    socket.once(eventName, () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

export function createSmtpMailer(env = process.env) {
  const SMTP_HOST = env.SMTP_HOST || "";
  const SMTP_PORT = Number(env.SMTP_PORT || 587);
  const SMTP_SECURE = env.SMTP_SECURE === "true";
  const SMTP_USER = env.SMTP_USER || "";
  const SMTP_PASS = env.SMTP_PASS || "";
  const SMTP_FROM = env.SMTP_FROM || "";
  const SMTP_ALLOW_INSECURE = env.SMTP_ALLOW_INSECURE === "true";
  const SMTP_SERVERNAME = env.SMTP_SERVERNAME || (SMTP_HOST === "192.168.100.40" ? "mail.sob.com.tw" : SMTP_HOST);
  const SMTP_EHLO_NAME = env.SMTP_EHLO_NAME || "stylematchai.com";
  const mailConfig = mailConfigFromEnv(env);

  async function sendSmtpMail(message) {
    let socket = SMTP_SECURE
      ? await connectSmtpSocket(
          () => connectTls({ host: SMTP_HOST, port: SMTP_PORT, servername: SMTP_SERVERNAME, rejectUnauthorized: !SMTP_ALLOW_INSECURE }),
          "secureConnect",
        )
      : await connectSmtpSocket(() => connectNet({ host: SMTP_HOST, port: SMTP_PORT }), "connect");
    try {
      const greeting = await waitForSmtpResponse(socket);
      if (Number(greeting.slice(0, 3)) !== 220) throw new Error(`SMTP greeting failed: ${greeting.trim()}`);
      let capabilities = await smtpCommand(socket, `EHLO ${SMTP_EHLO_NAME}`, [250]);
      if (!SMTP_SECURE && capabilities.includes("STARTTLS")) {
        await smtpCommand(socket, "STARTTLS", [220]);
        socket = await connectSmtpSocket(
          () => connectTls({ socket, servername: SMTP_SERVERNAME, rejectUnauthorized: !SMTP_ALLOW_INSECURE }),
          "secureConnect",
        );
        capabilities = await smtpCommand(socket, `EHLO ${SMTP_EHLO_NAME}`, [250]);
      } else if (!SMTP_SECURE && !SMTP_ALLOW_INSECURE) {
        throw new Error("SMTP server does not offer STARTTLS. Refusing an insecure connection.");
      }
      if (SMTP_USER) {
        await smtpCommand(socket, "AUTH LOGIN", [334]);
        await smtpCommand(socket, Buffer.from(SMTP_USER).toString("base64"), [334]);
        await smtpCommand(socket, Buffer.from(SMTP_PASS).toString("base64"), [235]);
      }
      await smtpCommand(socket, `MAIL FROM:<${SMTP_FROM}>`, [250]);
      await smtpCommand(socket, `RCPT TO:<${message.to}>`, [250, 251]);
      await smtpCommand(socket, "DATA", [354]);
      const messageId = `<${randomUUID()}@${mailConfig.messageIdDomain}>`;
      const mime = buildTemplateMime(message, mailConfig, { messageId }).replace(/(^|\r\n)\./g, "$1..");
      const dataResponse = await smtpCommand(socket, `${mime}\r\n.`, [250]);
      await smtpCommand(socket, "QUIT", [221]);
      return { messageId, queueId: dataResponse.trim() };
    } finally {
      socket.destroy();
    }
  }

  return {
    mailConfig,
    isSmtpConfigured: Boolean(SMTP_HOST && SMTP_FROM),
    sendSmtpMail,
  };
}

/**
 * A56 StyleTest & Proposal Delivery Pipeline.
 * Handles StyleTest lead validation, outbox + SMTP mail delivery, and serial 4-image background queue.
 */
export function createStyleTestProposalPipeline({
  db,
  dataDir,
  rootDir,
  env = process.env,
  now = () => new Date().toISOString(),
  uid = (p) => `${p}_${randomUUID()}`,
  fail,
  assertMemberTier,
  memberContext,
  createImageTask,
  refreshImageTask,
  readImageTaskOutput,
} = {}) {
  const mailer = createSmtpMailer(env);
  const STYLE_TEST_TASK_POLL_MS = Math.max(200, Number(env.STYLEMATCH_STYLETEST_TASK_POLL_MS || 5000));
  const STYLE_TEST_TASK_MAX_WAIT_MS = Math.max(60_000, Number(env.STYLEMATCH_STYLETEST_TASK_MAX_WAIT_MS || 30 * 60_000));

  function validateStyleTestLeadAndConsent(payload) {
    if (!payload || typeof payload !== "object") fail("A delivery payload is required.", "STYLE_TEST_LEAD_REQUIRED");
    const email = String(payload.to || payload.lead?.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("A valid recipient email is required.", "INVALID_EMAIL");
    if (!payload.lead?.style_test_id || !String(payload.lead?.name || "").trim() || !String(payload.lead?.phone || "").trim()) {
      fail("Style test lead name and phone are required.", "STYLE_TEST_LEAD_REQUIRED");
    }
    if (payload.consent?.result_delivery_consent !== true) {
      fail("Result delivery consent is required.", "RESULT_DELIVERY_CONSENT_REQUIRED");
    }
    if (!payload.consent?.privacy_notice_version || !payload.consent?.consent_recorded_at || !payload.consent?.retention_until) {
      fail("Consent evidence is incomplete.", "CONSENT_EVIDENCE_REQUIRED");
    }
    return email;
  }

  function validateStyleTestDelivery(payload) {
    const email = validateStyleTestLeadAndConsent(payload);
    const taskIds = Array.isArray(payload.ai_task_ids) ? payload.ai_task_ids : null;
    if (
      !taskIds ||
      taskIds.length < 1 ||
      taskIds.length > 4 ||
      taskIds.some((id) => typeof id !== "string" || !id.trim()) ||
      new Set(taskIds.map((id) => id.trim())).size !== taskIds.length
    ) {
      fail("Between one and four unique generated reference images are required.", "REFERENCE_IMAGES_REQUIRED");
    }
    if (!String(payload.subject || "").trim() || !String(payload.body || "").trim()) {
      fail("Email subject and body are required.", "EMAIL_CONTENT_REQUIRED");
    }
    return email;
  }

  async function loadStyleTestAttachments(payload) {
    const attachments = [];
    const aiTaskIds = Array.isArray(payload) ? payload : payload?.ai_task_ids || [];
    for (let i = 0; i < aiTaskIds.length; i += 1) {
      const aiTaskId = aiTaskIds[i];
      try {
        const task = await refreshImageTask(aiTaskId);
        if (task && task.status === "completed") {
          const output = await readImageTaskOutput(task);
          attachments.push({
            filename: `stylematch-ai-reference-${i + 1}.png`,
            content: output.bytes,
            contentType: output.contentType,
          });
        }
      } catch {
        // offline ComfyUI or synthetic library references
      }
    }

    if (attachments.length === 0) {
      const distDir = join(rootDir, "..", "dist");
      const referencePaths = (payload && !Array.isArray(payload) && payload.reference_image_paths) || [];

      for (let i = 0; i < referencePaths.length; i += 1) {
        try {
          const rawPath = decodeURIComponent(String(referencePaths[i])).replace(/^\/+/, "");
          const fullPath = join(distDir, rawPath);
          if (existsSync(fullPath)) {
            attachments.push({
              filename: `stylematch-reference-${i + 1}.png`,
              content: readFileSync(fullPath),
              contentType: "image/png",
            });
          }
        } catch {
          // ignore
        }
      }

      if (attachments.length < 4 && payload?.result?.ranked_style_ids) {
        const styleDbDir = join(distDir, "style-reference-db", "synthetic", "comfyui-taiwan-25");
        if (existsSync(styleDbDir)) {
          try {
            const allSubdirs = readdirSync(styleDbDir);
            for (const styleId of payload.result.ranked_style_ids) {
              const sid = String(styleId).toLowerCase();
              const matchedDir = allSubdirs.find((d) => d.toLowerCase().includes(sid));
              if (matchedDir) {
                const files = readdirSync(join(styleDbDir, matchedDir)).filter((f) => f.endsWith(".png") || f.endsWith(".jpg"));
                for (const file of files) {
                  const fullPath = join(styleDbDir, matchedDir, file);
                  const bytes = readFileSync(fullPath);
                  if (!attachments.some((a) => a.content.length === bytes.length)) {
                    attachments.push({
                      filename: `stylematch-reference-${attachments.length + 1}.png`,
                      content: bytes,
                      contentType: "image/png",
                    });
                    break;
                  }
                }
              }
              if (attachments.length >= 4) break;
            }
          } catch {
            // ignore
          }
        }
      }
    }

    return attachments;
  }

  function upsertStyleTestLead(payload, email) {
    const at = now();
    const leadId = `lead_${createHash("sha256").update(`${payload.lead.style_test_id}:${email}`).digest("hex").slice(0, 20)}`;
    const marketingConsent = payload.consent.marketing_consent === true;

    db.prepare(`INSERT INTO style_test_leads
      (lead_id,style_test_id,name,email,phone,result_payload,result_delivery_consent,marketing_consent,marketing_consent_status,privacy_notice_version,consent_recorded_at,retention_until,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(style_test_id) DO UPDATE SET
        name=excluded.name,email=excluded.email,phone=excluded.phone,result_payload=excluded.result_payload,
        result_delivery_consent=excluded.result_delivery_consent,marketing_consent=excluded.marketing_consent,
        marketing_consent_status=excluded.marketing_consent_status,privacy_notice_version=excluded.privacy_notice_version,
        consent_recorded_at=excluded.consent_recorded_at,retention_until=excluded.retention_until,updated_at=excluded.updated_at`)
      .run(
        leadId,
        payload.lead.style_test_id,
        String(payload.lead.name).trim(),
        email,
        String(payload.lead.phone || "").trim() || null,
        JSON.stringify(payload.result || {}),
        1,
        marketingConsent ? 1 : 0,
        marketingConsent ? "opted_in" : "declined",
        payload.consent.privacy_notice_version,
        payload.consent.consent_recorded_at,
        payload.consent.retention_until,
        at,
        at,
      );
    return leadId;
  }

  async function composeAndSendStyleTestMail({ leadId, email, payload, aiTaskIds, attachments, notice = "" }) {
    const at = now();
    const deliveryId = uid("mail");
    const marketingConsent = payload.consent?.marketing_consent === true || payload.marketing_consent === true;
    const display = payload.result_display || {};
    const rawRanked = Array.isArray(display.ranked)
      ? display.ranked
      : Array.isArray(display.ranked_styles)
        ? display.ranked_styles
        : [];
    const rendered = renderStyleTestResultEmail(
      {
        name: String(payload.lead.name).trim().slice(0, 60),
        primaryStyle: String(display.primary_style_name || payload.result?.primary_style || "").slice(0, 40),
        secondaryStyle: String(display.secondary_style_name || payload.result?.secondary_style || "").slice(0, 40),
        ranked: rawRanked.slice(0, 5).map((r) => ({ name: String(r?.name || "").slice(0, 40), score: Number(r?.score) || 0 })),
        attachmentCount: attachments.length,
        marketingConsent,
        notice,
      },
      mailer.mailConfig,
    );
    const emailOutboxDir = join(dataDir, "email-outbox");
    mkdirSync(emailOutboxDir, { recursive: true });
    const outboxPath = join(emailOutboxDir, `${deliveryId}.json`);
    let status = "outbox_only";
    let providerMessageId = null;
    let deliveryError = null;

    writeFileSync(
      outboxPath,
      JSON.stringify(
        {
          delivery_id: deliveryId,
          lead_id: leadId,
          to: email,
          subject: rendered.subject,
          body: rendered.text,
          ai_task_ids: aiTaskIds,
          attachment_count: attachments.length,
          marketing_consent: marketingConsent,
          created_at: at,
        },
        null,
        2,
      ),
      "utf8",
    );

    if (mailer.isSmtpConfigured) {
      try {
        const info = await mailer.sendSmtpMail({
          to: email,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          attachments,
        });
        status = "sent";
        providerMessageId = info.messageId || null;
        console.log(`[Mail] style-test result mail accepted message_id=${info.messageId} queue="${info.queueId}"`);
      } catch (error) {
        status = "failed";
        deliveryError = error.message;
      }
    }

    db.prepare(`INSERT INTO style_test_email_deliveries
      (delivery_id,lead_id,recipient_email,subject,ai_task_ids,status,provider_message_id,outbox_path,error,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(deliveryId, leadId, email, rendered.subject, JSON.stringify(aiTaskIds || []), status, providerMessageId, outboxPath, deliveryError, at, now());
    return { delivery_id: deliveryId, delivery_status: status, error: deliveryError, attachment_count: attachments.length };
  }

  async function deliverStyleTestResult(payload) {
    const email = validateStyleTestDelivery(payload);
    const leadId = upsertStyleTestLead(payload, email);
    const attachments = await loadStyleTestAttachments(payload);
    const mail = await composeAndSendStyleTestMail({
      leadId,
      email,
      payload,
      aiTaskIds: payload.ai_task_ids,
      attachments,
    });
    if (mail.delivery_status === "failed") {
      console.error("[Mail] style-test result mail failed:", mail.error);
      fail("結果信暫時無法寄出，我們已保留您的結果，稍後會再次嘗試寄送。", "EMAIL_DELIVERY_FAILED", 502, {
        delivery_id: mail.delivery_id,
      });
    }
    return {
      success: true,
      delivery_id: mail.delivery_id,
      lead_id: leadId,
      delivery_status: mail.delivery_status,
      marketing_consent: payload.consent.marketing_consent === true,
      message: mail.delivery_status === "sent" ? `郵件已寄至 ${email}。` : `您的結果已保留，將盡快寄至 ${email}。`,
    };
  }

  async function runStyleTestBackgroundImage({
    deliveryId,
    index,
    space,
    attempt,
    payload,
    requesterKind,
    requesterUserId,
    preferAccountAfter,
    onTaskCreated,
  }) {
    const primaryStyleName = String(payload?.result_display?.primary_style_name || payload?.result?.primary_style || "modern")
      .replace(/[\r\n]+/g, " ")
      .slice(0, 40);
    const base = {
      tenant_id: "public_trial",
      organization_id: "public_trial",
      user_id: "anonymous_style_test",
      user_email: null,
      member_tier: "anonymous_trial",
      case_authorization: null,
      case_role: "reviewer",
      server_role: null,
      purpose: "stylematch_style_test_reference",
      consent_ref: "consent_style_test_background",
    };
    const member =
      requesterKind === "member" && requesterUserId
        ? db.prepare("SELECT * FROM users WHERE user_id=?").get(requesterUserId)
        : null;
    const taskCtx = {
      ...(member ? memberContext(base, member) : base),
      trace_id: `tr_stbg_${deliveryId}_${index}_${attempt}`,
      idempotency_key: `style_test_bg:${deliveryId}:${index}:${attempt}`,
      charge_member_points: false,
      vgpu_start_after_account: preferAccountAfter || null,
    };
    const created = await createImageTask(
      {
        prompt: `${primaryStyleName} ${space} interior design, Taiwan residence, practical storage, professional interior photography, natural lighting`,
        output_type: "style_test_reference",
        purpose: "stylematch_style_test_reference",
        source_page: "style_test",
        task_scope: "style_test",
        width: 1024,
        height: 1024,
        operation: {
          source_page: "style_test",
          task_scope: "style_test",
          primary_style: payload?.result?.primary_style || null,
          reference_index: index,
          style_test_id: payload?.lead?.style_test_id || null,
          background_delivery_id: deliveryId,
        },
      },
      taskCtx,
    );
    const aiTaskId = created.task.ai_task_id;
    onTaskCreated?.(aiTaskId);
    const deadline = Date.now() + STYLE_TEST_TASK_MAX_WAIT_MS;
    for (;;) {
      const row = await refreshImageTask(aiTaskId);
      if (row.status === "completed") return { ok: true, ai_task_id: aiTaskId };
      if (row.status === "failed") {
        let meta = {};
        try { meta = JSON.parse(row.provider_metadata || "{}"); } catch { meta = {}; }
        return {
          ok: false,
          ai_task_id: aiTaskId,
          code: meta.error_code || "STYLE_TEST_IMAGE_FAILED",
          outcome_class: meta.outcome_class || null,
          teardown_code: meta.teardown_code || null,
          account: meta.account || null,
        };
      }
      if (Date.now() >= deadline) return { ok: false, ai_task_id: aiTaskId, code: "STYLE_TEST_IMAGE_WAIT_TIMEOUT" };
      await new Promise((resolve) => {
        const t = setTimeout(resolve, STYLE_TEST_TASK_POLL_MS);
        t.unref?.();
      });
    }
  }

  async function sendStyleTestBackgroundResult({ leadId, email, payload, aiTaskIds, imagesTotal, outcome }) {
    if (!db.prepare("SELECT 1 FROM style_test_leads WHERE lead_id=?").get(leadId)) {
      return { delivery_id: null, delivery_status: "failed", error: "LEAD_DELETED" };
    }
    const attachments = await loadStyleTestAttachments({ ai_task_ids: aiTaskIds, result: payload.result || {} });
    let notice = "";
    if (outcome === "sent_partial") {
      notice = `部分參考圖暫時無法產生（成功 ${aiTaskIds.length}/${imagesTotal}），本信先附上可用的參考圖。`;
    } else if (outcome === "sent_analysis_only") {
      notice = attachments.length
        ? "AI 參考圖服務暫時忙碌，本次未能產生您的專屬參考圖；本信附上的是風格資料庫中的範例圖片，您的風格分析結果不受影響。"
        : "AI 參考圖服務暫時忙碌，本次未能產生您的專屬參考圖；本信先提供您的風格分析結果。";
    }
    return composeAndSendStyleTestMail({ leadId, email, payload, aiTaskIds, attachments, notice });
  }

  const queue = createStyleTestDeliveryQueue(db, {
    now,
    uid,
    runImage: (job) => runStyleTestBackgroundImage(job),
    sendResult: (job) => sendStyleTestBackgroundResult(job),
    recoverInFlightTask: (aiTaskId) => db.prepare("SELECT status FROM ai_image_tasks WHERE ai_task_id=?").get(aiTaskId)?.status || null,
  });

  function listStyleTestLeads(ctx, marketingOnly) {
    assertMemberTier(ctx, ["headquarter"], "style_test_leads_read");
    const where = marketingOnly
      ? "WHERE marketing_consent=1 AND marketing_consent_status='opted_in' AND retention_until>?"
      : "WHERE retention_until>?";
    return db
      .prepare(
        `SELECT lead_id,style_test_id,name,email,phone,result_payload,marketing_consent,marketing_consent_status,privacy_notice_version,consent_recorded_at,retention_until,marketing_withdrawn_at,created_at,updated_at
        FROM style_test_leads ${where} ORDER BY created_at DESC`,
      )
      .all(now())
      .map((lead) => ({
        ...lead,
        result: JSON.parse(lead.result_payload),
        result_payload: undefined,
        marketing_consent: Boolean(lead.marketing_consent),
      }));
  }

  function updateStyleTestLeadPrivacy(leadId, action, ctx) {
    assertMemberTier(ctx, ["headquarter"], "style_test_lead_privacy");
    const lead = db.prepare("SELECT * FROM style_test_leads WHERE lead_id=?").get(leadId);
    if (!lead) fail("Style test lead not found.", "STYLE_TEST_LEAD_NOT_FOUND", 404);
    if (action === "withdraw-marketing") {
      const at = now();
      db.prepare("UPDATE style_test_leads SET marketing_consent=0,marketing_consent_status='withdrawn',marketing_withdrawn_at=?,updated_at=? WHERE lead_id=?")
        .run(at, at, leadId);
      return { lead_id: leadId, marketing_consent: false, marketing_consent_status: "withdrawn", marketing_withdrawn_at: at };
    }

    queue.deleteForLead(leadId);
    const deliveries = db.prepare("SELECT outbox_path FROM style_test_email_deliveries WHERE lead_id=?").all(leadId);
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("DELETE FROM style_test_email_deliveries WHERE lead_id=?").run(leadId);
      db.prepare("DELETE FROM style_test_leads WHERE lead_id=?").run(leadId);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    deliveries.forEach(({ outbox_path: outboxPath }) => {
      if (!outboxPath) return;
      try { unlinkSync(outboxPath); } catch { /* The database deletion remains authoritative. */ }
    });
    return { lead_id: leadId, deleted: true };
  }

  function cleanupExpiredStyleTestLeads() {
    const expired = db.prepare("SELECT lead_id FROM style_test_leads WHERE retention_until<=?").all(now());
    expired.forEach(({ lead_id: leadId }) => updateStyleTestLeadPrivacy(leadId, "delete", { member_tier: "headquarter" }));
  }

  return {
    queue,
    mailer,
    sendSmtpMail: mailer.sendSmtpMail,
    validateStyleTestLeadAndConsent,
    validateStyleTestDelivery,
    loadStyleTestAttachments,
    upsertStyleTestLead,
    composeAndSendStyleTestMail,
    deliverStyleTestResult,
    runStyleTestBackgroundImage,
    sendStyleTestBackgroundResult,
    listStyleTestLeads,
    updateStyleTestLeadPrivacy,
    cleanupExpiredStyleTestLeads,
  };
}
