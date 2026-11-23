// Background StyleTest delivery queue.
// Free StyleTest reference images are generated server-side, ONE AT A TIME (the vgpumcp daemon has a single
// run slot), then the result mail is sent with every image that succeeded. Persistence is SQLite only.
//
// Statuses: queued -> generating -> sent | sent_partial | sent_analysis_only | failed
// Retry policy per image (vgpumcp guidance):
//   - VMCP_JOB_BUSY (not-run, uncharged): wait and re-submit, bounded.
//   - VMCP_SESSION_CREATE_UNDECIDED with teardown VMCP_OK: re-submit at most ONCE after a pause, starting at the
//     next account in priority order.
//   - Any other failure / indeterminate outcome: no retry.

export const STYLE_TEST_IMAGE_TOTAL = 4;
export const STYLE_TEST_SPACES = Object.freeze(["living room", "bedroom", "kitchen", "dining room"]);
export const PENDING_STATUSES = Object.freeze(["queued", "generating"]);
export const TERMINAL_STATUSES = Object.freeze(["sent", "sent_partial", "sent_analysis_only", "failed"]);

const intEnv = (env, key, fallback, min = 0) => {
  const raw = env[key];
  if (raw === undefined || raw === null || String(raw).trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= min ? Math.floor(n) : fallback;
};

export function styleTestQueueConfigFromEnv(env = process.env) {
  return {
    maxPending: intEnv(env, "STYLEMATCH_STYLETEST_QUEUE_MAX_PENDING", 15, 1),
    maxPendingPerIp: intEnv(env, "STYLEMATCH_STYLETEST_QUEUE_MAX_PER_IP", 3, 1),
    busyWaitMs: intEnv(env, "STYLEMATCH_STYLETEST_BUSY_WAIT_MS", 60_000),
    maxBusyResubmits: intEnv(env, "STYLEMATCH_STYLETEST_MAX_BUSY_RESUBMITS", 10),
    undecidedPauseMs: intEnv(env, "STYLEMATCH_STYLETEST_UNDECIDED_PAUSE_MS", 300_000),
    maxUndecidedResubmits: 1,
    perImageMinutesMin: 3.5,
    perImageMinutesMax: 4.5,
  };
}

function parseJson(text, fallback) {
  try { return JSON.parse(text); } catch { return fallback; }
}

function freshImages() {
  return STYLE_TEST_SPACES.map((space, index) => ({ index, space, status: "pending", ai_task_id: null, current_ai_task_id: null, error_code: null, attempts: [] }));
}

export function createStyleTestDeliveryQueue(db, {
  now = () => new Date().toISOString(),
  uid,
  runImage,
  sendResult,
  recoverInFlightTask = () => null,
  sleep = (ms) => new Promise((resolve) => { const t = setTimeout(resolve, ms); t.unref?.(); }),
  config = styleTestQueueConfigFromEnv(),
  logger = console,
} = {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS style_test_background_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      delivery_id TEXT NOT NULL UNIQUE,
      lead_id TEXT NOT NULL,
      style_test_id TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      client_ip TEXT NOT NULL DEFAULT 'unknown',
      requester_kind TEXT NOT NULL DEFAULT 'anonymous',
      requester_user_id TEXT,
      allow_images INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'queued',
      images_total INTEGER NOT NULL DEFAULT ${STYLE_TEST_IMAGE_TOTAL},
      images_succeeded INTEGER NOT NULL DEFAULT 0,
      images_json TEXT NOT NULL DEFAULT '[]',
      payload_json TEXT NOT NULL DEFAULT '{}',
      mail_delivery_id TEXT,
      mail_status TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_st_bg_status ON style_test_background_deliveries(status, id);
    CREATE INDEX IF NOT EXISTS idx_st_bg_ip ON style_test_background_deliveries(client_ip, status);
    CREATE INDEX IF NOT EXISTS idx_st_bg_lead ON style_test_background_deliveries(lead_id);
  `);

  let running = false;
  let stopped = false;
  let idleWaiters = [];

  const getRow = (deliveryId) => db.prepare("SELECT * FROM style_test_background_deliveries WHERE delivery_id=?").get(deliveryId);
  const persistImages = (deliveryId, images) => {
    const succeeded = images.filter((img) => img.status === "succeeded").length;
    db.prepare("UPDATE style_test_background_deliveries SET images_json=?,images_succeeded=?,updated_at=? WHERE delivery_id=?")
      .run(JSON.stringify(images), succeeded, now(), deliveryId);
  };

  function pendingRowsAhead(rowId) {
    return db.prepare(`SELECT id, images_json, allow_images FROM style_test_background_deliveries
      WHERE status IN ('queued','generating') AND id<=? ORDER BY id`).all(rowId);
  }

  function queueInfo(row) {
    if (!PENDING_STATUSES.includes(row.status)) return { queue_position: 0, eta_minutes: { min: 0, max: 0 } };
    const ahead = pendingRowsAhead(row.id);
    const remainingImages = ahead.reduce((sum, r) => {
      if (!r.allow_images) return sum;
      const imgs = parseJson(r.images_json, []);
      return sum + imgs.filter((img) => img.status === "pending" || img.status === "running").length;
    }, 0);
    return {
      queue_position: ahead.length,
      eta_minutes: {
        min: Math.ceil(remainingImages * config.perImageMinutesMin),
        max: Math.ceil(remainingImages * config.perImageMinutesMax) + 5,
      },
    };
  }

  function publicView(row) {
    if (!row) return null;
    return {
      delivery_id: row.delivery_id,
      status: row.status,
      images_total: row.images_total,
      images_succeeded: row.images_succeeded,
      mail_status: row.mail_status || null,
      created_at: row.created_at,
      started_at: row.started_at || null,
      finished_at: row.finished_at || null,
      ...queueInfo(row),
    };
  }

  function enqueue({ leadId, styleTestId, email, clientIp = "unknown", requesterKind = "anonymous", requesterUserId = null, allowImages = true, payload }) {
    const ip = String(clientIp || "unknown");
    db.exec("BEGIN IMMEDIATE");
    try {
      const existing = db.prepare("SELECT * FROM style_test_background_deliveries WHERE style_test_id=? AND status IN ('queued','generating') ORDER BY id DESC LIMIT 1").get(String(styleTestId));
      if (existing) {
        db.exec("COMMIT");
        return { ...publicView(existing), duplicate: true };
      }
      const pendingTotal = db.prepare("SELECT COUNT(*) AS n FROM style_test_background_deliveries WHERE status IN ('queued','generating')").get().n;
      if (pendingTotal >= config.maxPending) {
        const err = new Error("目前參考圖產生排隊人數已滿，請稍後再試；您的風格分析結果不受影響，可先查看。");
        err.code = "STYLE_TEST_QUEUE_FULL"; err.status = 429; err.details = { max_pending: config.maxPending };
        throw err;
      }
      if (ip !== "unknown") {
        const pendingIp = db.prepare("SELECT COUNT(*) AS n FROM style_test_background_deliveries WHERE client_ip=? AND status IN ('queued','generating')").get(ip).n;
        if (pendingIp >= config.maxPendingPerIp) {
          const err = new Error("同一網路已有測驗結果正在產生參考圖，請待完成後再送出；您的風格分析結果不受影響，可先查看。");
          err.code = "STYLE_TEST_QUEUE_IP_LIMIT"; err.status = 429; err.details = { max_per_ip: config.maxPendingPerIp };
          throw err;
        }
      }
      const deliveryId = uid("stbg");
      const at = now();
      db.prepare(`INSERT INTO style_test_background_deliveries
        (delivery_id,lead_id,style_test_id,recipient_email,client_ip,requester_kind,requester_user_id,allow_images,status,images_total,images_json,payload_json,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,'queued',?,?,?,?,?)`)
        .run(deliveryId, leadId, String(styleTestId), email, ip, requesterKind, requesterUserId, allowImages ? 1 : 0, STYLE_TEST_IMAGE_TOTAL, JSON.stringify(freshImages()), JSON.stringify(payload || {}), at, at);
      db.exec("COMMIT");
      const row = getRow(deliveryId);
      kick();
      return { ...publicView(row), duplicate: false };
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* already committed */ }
      throw error;
    }
  }

  async function generateOne(row, images, index) {
    const image = images[index];
    let busyResubmits = 0;
    let undecidedResubmits = 0;
    let preferAccountAfter = null;
    for (;;) {
      if (stopped) return;
      image.status = "running";
      image.current_ai_task_id = null;
      persistImages(row.delivery_id, images);
      let outcome;
      try {
        outcome = await runImage({
          deliveryId: row.delivery_id,
          index,
          space: image.space,
          attempt: image.attempts.length + 1,
          payload: parseJson(row.payload_json, {}),
          requesterKind: row.requester_kind,
          requesterUserId: row.requester_user_id,
          preferAccountAfter,
          onTaskCreated: (aiTaskId) => {
            image.current_ai_task_id = aiTaskId;
            persistImages(row.delivery_id, images);
          },
        });
      } catch (error) {
        outcome = { ok: false, code: error?.code || "STYLE_TEST_IMAGE_FAILED", message: error?.message || null };
      }
      const record = {
        at: now(),
        ai_task_id: outcome?.ai_task_id || image.current_ai_task_id || null,
        ok: Boolean(outcome?.ok),
        code: outcome?.code || null,
        outcome_class: outcome?.outcome_class || null,
        teardown_code: outcome?.teardown_code || null,
        account: outcome?.account || null,
      };
      image.attempts.push(record);
      image.current_ai_task_id = null;
      if (outcome?.ok && outcome.ai_task_id) {
        image.status = "succeeded";
        image.ai_task_id = outcome.ai_task_id;
        image.error_code = null;
        persistImages(row.delivery_id, images);
        return;
      }
      if (record.code === "VMCP_JOB_BUSY" && busyResubmits < config.maxBusyResubmits) {
        busyResubmits += 1;
        persistImages(row.delivery_id, images);
        await sleep(config.busyWaitMs);
        continue;
      }
      if (record.code === "VMCP_SESSION_CREATE_UNDECIDED" && record.teardown_code === "VMCP_OK" && undecidedResubmits < config.maxUndecidedResubmits) {
        undecidedResubmits += 1;
        preferAccountAfter = record.account;
        persistImages(row.delivery_id, images);
        await sleep(config.undecidedPauseMs);
        continue;
      }
      image.status = "failed";
      image.error_code = record.code || "STYLE_TEST_IMAGE_FAILED";
      persistImages(row.delivery_id, images);
      return;
    }
  }

  async function processRow(row) {
    const images = parseJson(row.images_json, freshImages());
    if (row.allow_images) {
      for (let index = 0; index < images.length; index += 1) {
        if (images[index].status === "succeeded" || images[index].status === "failed") continue;
        if (getRow(row.delivery_id)?.status !== "generating") return; // lead deleted / cancelled meanwhile
        await generateOne(row, images, index);
        if (stopped) return;
      }
    } else {
      images.forEach((img) => { if (img.status === "pending") { img.status = "failed"; img.error_code = "STYLE_TEST_IMAGES_DISABLED"; } });
      persistImages(row.delivery_id, images);
    }
    const aiTaskIds = images.filter((img) => img.status === "succeeded").map((img) => img.ai_task_id);
    const outcomeStatus = aiTaskIds.length === STYLE_TEST_IMAGE_TOTAL ? "sent" : aiTaskIds.length > 0 ? "sent_partial" : "sent_analysis_only";
    let finalStatus = outcomeStatus;
    let mailDeliveryId = null;
    let mailStatus = null;
    let error = null;
    if (getRow(row.delivery_id)?.status !== "generating") return; // never mail a lead that was deleted meanwhile
    try {
      const mail = await sendResult({
        deliveryId: row.delivery_id,
        leadId: row.lead_id,
        email: row.recipient_email,
        payload: parseJson(row.payload_json, {}),
        aiTaskIds,
        imagesTotal: STYLE_TEST_IMAGE_TOTAL,
        outcome: outcomeStatus,
      });
      mailDeliveryId = mail?.delivery_id || null;
      mailStatus = mail?.delivery_status || null;
      if (mailStatus === "failed") { finalStatus = "failed"; error = mail?.error || "EMAIL_DELIVERY_FAILED"; }
    } catch (sendError) {
      finalStatus = "failed";
      error = sendError?.code || sendError?.message || "EMAIL_DELIVERY_FAILED";
    }
    const at = now();
    // PII is kept on the lead row; the queue copy is scrubbed once the delivery is terminal.
    db.prepare(`UPDATE style_test_background_deliveries SET status=?,mail_delivery_id=?,mail_status=?,error=?,payload_json='{}',finished_at=?,updated_at=? WHERE delivery_id=? AND status='generating'`)
      .run(finalStatus, mailDeliveryId, mailStatus, error, at, at, row.delivery_id);
  }

  async function drain() {
    while (!stopped) {
      const next = db.prepare("SELECT * FROM style_test_background_deliveries WHERE status='queued' ORDER BY id LIMIT 1").get();
      if (!next) break;
      const claimed = db.prepare("UPDATE style_test_background_deliveries SET status='generating',started_at=COALESCE(started_at,?),updated_at=? WHERE delivery_id=? AND status='queued'")
        .run(now(), now(), next.delivery_id);
      if (!claimed.changes) continue;
      try {
        await processRow(getRow(next.delivery_id));
      } catch (error) {
        logger.error?.("[StyleTestQueue] delivery failed:", error?.message || error);
        const at = now();
        db.prepare("UPDATE style_test_background_deliveries SET status='failed',error=?,payload_json='{}',finished_at=?,updated_at=? WHERE delivery_id=? AND status='generating'")
          .run(String(error?.message || error).slice(0, 500), at, at, next.delivery_id);
      }
    }
  }

  function kick() {
    if (running || stopped) return;
    running = true;
    Promise.resolve()
      .then(drain)
      .catch((error) => logger.error?.("[StyleTestQueue] worker crashed:", error?.message || error))
      .finally(() => {
        running = false;
        const waiters = idleWaiters;
        idleWaiters = [];
        waiters.forEach((resolve) => resolve());
        if (!stopped && db.prepare("SELECT 1 FROM style_test_background_deliveries WHERE status='queued' LIMIT 1").get()) kick();
      });
  }

  // Restart policy: rows left in 'generating' are re-queued and resume at the next unattempted image.
  // An image that was in flight when the process died is NOT re-submitted (its upstream job may still be
  // running, so a re-submit would be a blind retry); its persisted ai_task outcome is used if it already
  // finished, otherwise it is marked failed with STYLE_TEST_INTERRUPTED_BY_RESTART.
  function recoverAfterRestart() {
    const stuck = db.prepare("SELECT * FROM style_test_background_deliveries WHERE status='generating' ORDER BY id").all();
    for (const row of stuck) {
      const images = parseJson(row.images_json, freshImages());
      for (const img of images) {
        if (img.status !== "running") continue;
        const recovered = img.current_ai_task_id ? recoverInFlightTask(img.current_ai_task_id) : null;
        img.attempts.push({ at: now(), ai_task_id: img.current_ai_task_id || null, ok: recovered === "completed", code: recovered === "completed" ? null : "STYLE_TEST_INTERRUPTED_BY_RESTART", outcome_class: null, teardown_code: null, account: null });
        if (recovered === "completed") {
          img.status = "succeeded";
          img.ai_task_id = img.current_ai_task_id;
        } else {
          img.status = "failed";
          img.error_code = "STYLE_TEST_INTERRUPTED_BY_RESTART";
        }
        img.current_ai_task_id = null;
      }
      persistImages(row.delivery_id, images);
      db.prepare("UPDATE style_test_background_deliveries SET status='queued',updated_at=? WHERE delivery_id=?").run(now(), row.delivery_id);
    }
    return stuck.length;
  }

  return {
    config,
    enqueue,
    kick,
    get: (deliveryId) => publicView(getRow(deliveryId)),
    recoverAfterRestart,
    start() {
      const recovered = recoverAfterRestart();
      kick();
      return recovered;
    },
    deleteForLead(leadId) {
      db.prepare("DELETE FROM style_test_background_deliveries WHERE lead_id=? AND status NOT IN ('queued','generating')").run(leadId);
      db.prepare("UPDATE style_test_background_deliveries SET payload_json='{}',status='failed',error='LEAD_DELETED',finished_at=?,updated_at=? WHERE lead_id=? AND status IN ('queued','generating')").run(now(), now(), leadId);
    },
    whenIdle() {
      if (!running) return Promise.resolve();
      return new Promise((resolve) => idleWaiters.push(resolve));
    },
    stop() { stopped = true; },
  };
}
