// Web visitor <-> LINE support chat relay (linebotweb proxy). Visitor conversations are
// ephemeral: when the visitor stops polling for SUPPORT_OFFLINE_SECONDS the conversation is
// dropped and its content is deleted at once; only non-personal counters remain.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const SUPPORT_DEFAULTS = {
  offlineSeconds: 90,
  dailyPushLimit: 30,
  maxMessageChars: 500,
  maxNameChars: 30,
  timestampToleranceSec: 300,
  pushRetries: 3,
  historyLimit: 20,
};

export function supportConfigFromEnv(env = process.env) {
  const list = (v) => String(v || "").split(",").map((s) => s.trim()).filter(Boolean);
  return {
    ...SUPPORT_DEFAULTS,
    enabled: env.SUPPORT_CHAT_ENABLED === "true",
    sendUrl: env.SUPPORT_LINE_SEND_URL || "http://192.168.100.165:3015/linebot/api/agent/send",
    bearerToken: env.STYLEMATCH_BEARER_TOKEN || "",
    hmacSecret: env.STYLEMATCH_HMAC_SECRET || "",
    groupIds: list(env.STYLEMATCH_SUPPORT_GROUP_IDS),
    adminUserIds: list(env.STYLEMATCH_ADMIN_USER_IDS),
    allowedInboundIps: list(env.SUPPORT_INBOUND_ALLOWED_IPS || "192.168.100.165"),
    offlineSeconds: Number(env.SUPPORT_OFFLINE_SECONDS) || SUPPORT_DEFAULTS.offlineSeconds,
    dailyPushLimit: Number(env.SUPPORT_DAILY_PUSH_LIMIT) || SUPPORT_DEFAULTS.dailyPushLimit,
  };
}

export function supportError(message, code, status = 400) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

const sha256 = (v) => createHash("sha256").update(String(v)).digest("hex");
// Taipei calendar day for the daily push counter.
const taipeiDay = (ms) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 10);

export function ensureSupportSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS support_tickets (
      ticket_no INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT UNIQUE,
      visitor_name TEXT,
      status TEXT NOT NULL,
      visitor_messages INTEGER NOT NULL DEFAULT 0,
      agent_messages INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      dropped_at TEXT
    );
    CREATE TABLE IF NOT EXISTS support_messages (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_no INTEGER NOT NULL,
      sender TEXT NOT NULL,
      body TEXT NOT NULL,
      delivery TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS support_line_messages (
      line_message_id TEXT PRIMARY KEY,
      ticket_no INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS support_inbound_events (
      message_id TEXT PRIMARY KEY,
      outcome INTEGER NOT NULL,
      received_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS support_daily_counter (
      day TEXT PRIMARY KEY,
      pushes INTEGER NOT NULL DEFAULT 0
    );
  `);
}

export const formatTicket = (n) => `T${String(n).padStart(3, "0")}`;

export function formatPushMessage(ticketNo, name, text) {
  return `【StyleMatch 客服 #${formatTicket(ticketNo)}】稱呼：${name}\n${text}\n（長按此訊息「回覆」即可回給訪客）`;
}

// Emoji and control characters are removed; the result is always plain text.
export function cleanText(value, max) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .slice(0, max);
}

export function verifySignature(rawBody, header, secret) {
  if (!secret || typeof header !== "string" || !header.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const provided = header.slice(7).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(provided)) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(provided, "hex"));
}

export function parseTimestampMs(value) {
  if (typeof value === "number" || /^\d+$/.test(String(value))) {
    const n = Number(value);
    return n < 1e12 ? n * 1000 : n;
  }
  const t = Date.parse(String(value || ""));
  return Number.isFinite(t) ? t : NaN;
}

/**
 * Support relay service. Dependencies are injected so tests run without network:
 * fetchImpl(url, init) -> Response-like; nowMs() -> epoch ms; sleep(ms) for retry backoff.
 */
export function createSupportService(db, cfg, { fetchImpl = fetch, nowMs = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log } = {}) {
  ensureSupportSchema(db);
  const iso = () => new Date(nowMs()).toISOString();

  function ticketByToken(token) {
    if (!token || typeof token !== "string" || token.length < 32) throw supportError("對話已結束，請重新開始。", "SUPPORT_TOKEN_INVALID", 401);
    const row = db.prepare("SELECT * FROM support_tickets WHERE token_hash=?").get(sha256(token));
    if (!row) throw supportError("對話已結束，請重新開始。", "SUPPORT_TOKEN_INVALID", 401);
    if (row.status !== "open") throw supportError("對話已結束，請重新開始。", "SUPPORT_TICKET_DROPPED", 410);
    return row;
  }

  function touch(ticketNo) {
    db.prepare("UPDATE support_tickets SET last_seen_at=? WHERE ticket_no=?").run(iso(), ticketNo);
  }

  // Drop: content is deleted immediately; only counters and timestamps remain on the ticket row.
  function drop(ticketNo, reason) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("DELETE FROM support_messages WHERE ticket_no=?").run(ticketNo);
      db.prepare("UPDATE support_tickets SET status='dropped', token_hash=NULL, visitor_name=NULL, dropped_at=? WHERE ticket_no=? AND status='open'").run(iso(), ticketNo);
      db.exec("COMMIT");
    } catch (error) { db.exec("ROLLBACK"); throw error; }
    log(`[Support] ticket ${formatTicket(ticketNo)} dropped reason=${reason}`);
  }

  function sweepOffline() {
    const cutoff = new Date(nowMs() - cfg.offlineSeconds * 1000).toISOString();
    const stale = db.prepare("SELECT ticket_no FROM support_tickets WHERE status='open' AND last_seen_at < ?").all(cutoff);
    stale.forEach(({ ticket_no: n }) => drop(n, "offline"));
    // Inbound idempotency keys older than 7 days are no longer needed.
    db.prepare("DELETE FROM support_inbound_events WHERE received_at < ?").run(new Date(nowMs() - 7 * 86400_000).toISOString());
    return stale.length;
  }

  function reservePush() {
    const day = taipeiDay(nowMs());
    db.prepare("INSERT INTO support_daily_counter (day,pushes) VALUES (?,0) ON CONFLICT(day) DO NOTHING").run(day);
    const changed = db.prepare("UPDATE support_daily_counter SET pushes=pushes+1 WHERE day=? AND pushes < ?").run(day, cfg.dailyPushLimit).changes;
    return changed === 1;
  }

  function releasePush() {
    db.prepare("UPDATE support_daily_counter SET pushes=MAX(0,pushes-1) WHERE day=?").run(taipeiDay(nowMs()));
  }

  async function pushToLine(message) {
    let lastError = null;
    for (let attempt = 1; attempt <= cfg.pushRetries; attempt += 1) {
      try {
        const response = await fetchImpl(cfg.sendUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.bearerToken}` },
          body: JSON.stringify({ target: cfg.groupIds[0], message, push: true }),
        });
        const data = await response.json().catch(() => ({}));
        if (response.ok) return Array.isArray(data.sent_message_ids) ? data.sent_message_ids.map(String) : [];
        lastError = `http_${response.status}`;
        if (response.status < 500 && response.status !== 429) break;
      } catch (error) {
        lastError = error.code || "network_error";
      }
      if (attempt < cfg.pushRetries) await sleep(500 * attempt);
    }
    throw supportError("客服訊息暫時無法送出，請稍後再試。", "SUPPORT_PUSH_FAILED", 502, lastError);
  }

  return {
    sweepOffline,
    drop,
    // Public status for the contact page: no counts, no identifiers.
    status() {
      const row = db.prepare("SELECT pushes FROM support_daily_counter WHERE day=?").get(taipeiDay(nowMs()));
      return { enabled: cfg.enabled, accepting: cfg.enabled && (row?.pushes || 0) < cfg.dailyPushLimit, offline_seconds: cfg.offlineSeconds, max_message_chars: cfg.maxMessageChars };
    },
    start({ name, honeypot } = {}) {
      if (!cfg.enabled) throw supportError("線上客服尚未開放。", "SUPPORT_DISABLED", 503);
      if (honeypot) throw supportError("請求無效。", "SUPPORT_REJECTED", 400);
      const visitorName = cleanText(name, cfg.maxNameChars);
      if (!visitorName) throw supportError("請輸入稱呼。", "SUPPORT_NAME_REQUIRED", 400);
      const token = randomBytes(32).toString("base64url");
      const at = iso();
      const info = db.prepare("INSERT INTO support_tickets (token_hash,visitor_name,status,created_at,last_seen_at) VALUES (?,?,'open',?,?)").run(sha256(token), visitorName, at, at);
      const ticketNo = Number(info.lastInsertRowid);
      return { token, ticket: formatTicket(ticketNo), offline_seconds: cfg.offlineSeconds };
    },
    async send(token, { text, honeypot } = {}) {
      if (!cfg.enabled) throw supportError("線上客服尚未開放。", "SUPPORT_DISABLED", 503);
      if (honeypot) throw supportError("請求無效。", "SUPPORT_REJECTED", 400);
      const ticket = ticketByToken(token);
      const body = cleanText(text, cfg.maxMessageChars);
      if (!body) throw supportError("請輸入訊息內容。", "SUPPORT_MESSAGE_REQUIRED", 400);
      touch(ticket.ticket_no);
      if (!reservePush()) throw supportError("今日線上客服已達服務上限，暫停受理新訊息，請改寄 service@stylematchai.com。", "SUPPORT_DAILY_LIMIT", 429);
      let ids;
      try { ids = await pushToLine(formatPushMessage(ticket.ticket_no, ticket.visitor_name, body)); }
      catch (error) { releasePush(); throw error; }
      const at = iso();
      db.prepare("INSERT INTO support_messages (ticket_no,sender,body,delivery,created_at) VALUES (?,'visitor',?,'sent',?)").run(ticket.ticket_no, body, at);
      db.prepare("UPDATE support_tickets SET visitor_messages=visitor_messages+1 WHERE ticket_no=?").run(ticket.ticket_no);
      const map = db.prepare("INSERT OR IGNORE INTO support_line_messages (line_message_id,ticket_no) VALUES (?,?)");
      ids.forEach((id) => map.run(id, ticket.ticket_no));
      return { ok: true, at };
    },
    poll(token, { afterSeq = 0 } = {}) {
      const ticket = ticketByToken(token);
      touch(ticket.ticket_no);
      const rows = db.prepare("SELECT seq,sender,body,created_at FROM support_messages WHERE ticket_no=? AND seq>? ORDER BY seq DESC LIMIT ?")
        .all(ticket.ticket_no, Number(afterSeq) || 0, cfg.historyLimit).reverse();
      return { ticket: formatTicket(ticket.ticket_no), messages: rows };
    },
    end(token) {
      const ticket = ticketByToken(token);
      drop(ticket.ticket_no, "visitor_left");
      return { ok: true };
    },
    /** Returns HTTP status: 200 accepted / duplicate, 401 bad signature or stale, 410 unknown or dropped. */
    inbound(rawBody, headers, remoteIp) {
      if (cfg.allowedInboundIps.length && !cfg.allowedInboundIps.includes(remoteIp)) return { status: 403, code: "SUPPORT_INBOUND_FORBIDDEN" };
      if (!verifySignature(rawBody, headers["x-linebotweb-signature"], cfg.hmacSecret)) return { status: 401, code: "SUPPORT_SIGNATURE_INVALID" };
      let event;
      try { event = JSON.parse(rawBody); } catch { return { status: 400, code: "SUPPORT_PAYLOAD_INVALID" }; }
      const ts = parseTimestampMs(event.timestamp);
      if (!Number.isFinite(ts) || Math.abs(nowMs() - ts) > cfg.timestampToleranceSec * 1000) return { status: 401, code: "SUPPORT_TIMESTAMP_STALE" };
      const messageId = String(event.message?.id || "");
      if (!messageId) return { status: 400, code: "SUPPORT_PAYLOAD_INVALID" };
      const seen = db.prepare("SELECT outcome FROM support_inbound_events WHERE message_id=?").get(messageId);
      if (seen) return { status: seen.outcome, code: "SUPPORT_DUPLICATE", duplicate: true };
      if (cfg.groupIds.length && event.source?.group_id && !cfg.groupIds.includes(event.source.group_id)) return this.recordInbound(messageId, 410, "SUPPORT_GROUP_UNKNOWN");
      let ticketNo = null;
      const quoted = event.message?.quoted_message_id ? db.prepare("SELECT ticket_no FROM support_line_messages WHERE line_message_id=?").get(String(event.message.quoted_message_id)) : null;
      let text = cleanText(event.message?.text, 2000);
      if (quoted) ticketNo = quoted.ticket_no;
      else {
        const m = text.match(/^#?T(\d+)\s*/i);
        if (m) { ticketNo = Number(m[1]); text = text.slice(m[0].length).trim(); }
      }
      if (!ticketNo) return this.recordInbound(messageId, 410, "SUPPORT_TICKET_UNMATCHED");
      const ticket = db.prepare("SELECT status FROM support_tickets WHERE ticket_no=?").get(ticketNo);
      if (!ticket || ticket.status !== "open") return this.recordInbound(messageId, 410, "SUPPORT_TICKET_DROPPED");
      if (!text) return this.recordInbound(messageId, 200, "SUPPORT_EMPTY_IGNORED");
      db.prepare("INSERT INTO support_messages (ticket_no,sender,body,delivery,created_at) VALUES (?,'agent',?,'received',?)").run(ticketNo, text, iso());
      db.prepare("UPDATE support_tickets SET agent_messages=agent_messages+1 WHERE ticket_no=?").run(ticketNo);
      return this.recordInbound(messageId, 200, "SUPPORT_DELIVERED");
    },
    recordInbound(messageId, status, code) {
      db.prepare("INSERT OR IGNORE INTO support_inbound_events (message_id,outcome,received_at) VALUES (?,?,?)").run(messageId, status, iso());
      return { status, code };
    },
  };
}
