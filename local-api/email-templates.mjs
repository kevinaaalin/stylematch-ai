// Transactional email templates (zh-TW). Pure functions: no network, no secrets.
// Every mail is multipart/alternative (plain text + HTML). HTML uses inline CSS and
// table layout only, no remote images, no tracking. Links point only at publicBaseUrl.
import { randomUUID } from "node:crypto";

export const MAIL_DEFAULTS = {
  brand: "StyleMatch AI",
  operator: "twcid.net",
  fromAddress: "service@stylematchai.com",
  replyTo: "service@stylematchai.com",
  publicBaseUrl: "https://beta.stylematchai.com",
  messageIdDomain: "stylematchai.com",
  privacyUrl: "",
};

export function mailConfigFromEnv(env = process.env) {
  return {
    ...MAIL_DEFAULTS,
    fromAddress: env.SMTP_FROM || MAIL_DEFAULTS.fromAddress,
    replyTo: env.MAIL_REPLY_TO || MAIL_DEFAULTS.replyTo,
    publicBaseUrl: String(env.PUBLIC_BASE_URL || MAIL_DEFAULTS.publicBaseUrl).replace(/\/+$/, ""),
    privacyUrl: env.MAIL_PRIVACY_URL || "",
  };
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const C = { bg: "#f4f1ec", card: "#ffffff", ink: "#292524", muted: "#57534e", line: "#e7e2da", accent: "#92400e", codeBg: "#fef3c7" };
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang TC','Microsoft JhengHei','Noto Sans TC',sans-serif;";

function footerText(cfg) {
  return [
    "——",
    `${cfg.brand} · ${cfg.operator}`,
    `客服信箱：${cfg.replyTo}`,
    ...(cfg.privacyUrl ? [`隱私權政策：${cfg.privacyUrl}`] : []),
    "此信由系統自動發送，如需協助請直接回覆本信或來信客服信箱。",
  ].join("\n");
}

function footerHtml(cfg) {
  const privacy = cfg.privacyUrl
    ? `<br><a href="${escapeHtml(cfg.privacyUrl)}" style="color:${C.muted};text-decoration:underline;">隱私權政策</a>`
    : "";
  return `<tr><td style="padding:20px 28px 28px;border-top:1px solid ${C.line};${FONT}font-size:12px;line-height:1.7;color:${C.muted};">`
    + `${escapeHtml(cfg.brand)} · ${escapeHtml(cfg.operator)}<br>`
    + `客服信箱：<a href="mailto:${escapeHtml(cfg.replyTo)}" style="color:${C.muted};">${escapeHtml(cfg.replyTo)}</a>${privacy}<br>`
    + "此信由系統自動發送，如需協助請直接回覆本信或來信客服信箱。</td></tr>";
}

function layoutHtml(cfg, title, preheader, innerRows) {
  return `<!DOCTYPE html><html lang="zh-Hant-TW"><head><meta charset="utf-8">`
    + `<meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">`
    + `<title>${escapeHtml(title)}</title></head>`
    + `<body style="margin:0;padding:0;background:${C.bg};">`
    + `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.bg};">`
    + `<tr><td align="center" style="padding:24px 12px;">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background:${C.card};border:1px solid ${C.line};border-radius:12px;">`
    + `<tr><td style="padding:22px 28px;border-bottom:3px solid ${C.accent};${FONT}font-size:20px;font-weight:700;letter-spacing:0.5px;color:${C.ink};">${escapeHtml(cfg.brand)}</td></tr>`
    + innerRows
    + footerHtml(cfg)
    + `</table></td></tr></table></body></html>`;
}

function para(text, extra = "") {
  return `<tr><td style="padding:8px 28px;${FONT}font-size:15px;line-height:1.7;color:${C.ink};${extra}">${text}</td></tr>`;
}

function button(href, label) {
  return `<tr><td style="padding:16px 28px 8px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>`
    + `<td style="background:${C.accent};border-radius:8px;"><a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 22px;${FONT}font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;">${escapeHtml(label)}</a></td>`
    + `</tr></table></td></tr>`;
}

function codeBlock(code) {
  const spaced = String(code).split("").join(" ");
  return `<tr><td align="center" style="padding:18px 28px;">`
    + `<div style="display:inline-block;padding:14px 26px;background:${C.codeBg};border:1px solid #f59e0b;border-radius:10px;`
    + `font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#78350f;">${escapeHtml(spaced)}</div>`
    + `</td></tr>`;
}

const IGNORE_LINE = "若非您本人操作，請忽略此信，您的帳號不會有任何變更。";

const CODE_KINDS = {
  register: { subject: (c) => `StyleMatch AI 驗證碼：${c}`, title: "完成註冊驗證", lead: "感謝您註冊 StyleMatch AI。請在註冊視窗輸入以下驗證碼，完成電子信箱驗證：" },
  verify: { subject: (c) => `StyleMatch AI 驗證碼：${c}`, title: "驗證您的電子信箱", lead: "請在網站上輸入以下驗證碼，完成電子信箱驗證：" },
  reset: { subject: () => "重設您的 StyleMatch AI 密碼", title: "重設密碼", lead: "我們收到重設您 StyleMatch AI 帳號密碼的申請。請在重設密碼視窗輸入以下驗證碼：" },
};

/** Verification / reset code mail. kind: register | verify | reset */
export function renderCodeEmail({ kind, code, minutes = 15 }, cfg = MAIL_DEFAULTS) {
  const k = CODE_KINDS[kind];
  if (!k) throw new Error(`Unknown code mail kind: ${kind}`);
  const subject = k.subject(code);
  const validity = `此驗證碼 ${minutes} 分鐘內有效，且僅能使用一次。`;
  const text = [
    "您好，", "", k.lead, "", `    ${code}`, "", validity, IGNORE_LINE, "",
    `前往 StyleMatch AI：${cfg.publicBaseUrl}/`, "", footerText(cfg),
  ].join("\n");
  const html = layoutHtml(cfg, subject, `${k.title}：驗證碼 ${minutes} 分鐘內有效`,
    para(`<strong style="font-size:18px;">${escapeHtml(k.title)}</strong>`, "padding-top:22px;")
    + para("您好，")
    + para(escapeHtml(k.lead))
    + codeBlock(code)
    + para(escapeHtml(validity), `color:${C.muted};font-size:14px;`)
    + para(escapeHtml(IGNORE_LINE), `color:${C.muted};font-size:14px;padding-bottom:18px;`));
  return { subject, text, html };
}

/** Style test result mail. All values come from structured fields and are escaped. */
export function renderStyleTestResultEmail({ name, primaryStyle, secondaryStyle, ranked = [], attachmentCount = 0, marketingConsent = false, notice = "" }, cfg = MAIL_DEFAULTS) {
  const subject = `您的 StyleMatch AI 風格結果：${primaryStyle}`;
  const rankedLines = ranked.slice(0, 5).map((r, i) => `${i + 1}. ${r.name}：${r.score} 分`);
  const tryUrl = `${cfg.publicBaseUrl}/#/AIGenerate`;
  const attachLine = attachmentCount ? `本信附上 ${attachmentCount} 張與您風格相符的空間設計參考圖。` : "";
  const consentLine = marketingConsent
    ? "您已同意接收 StyleMatch AI 的設計服務與活動資訊，可隨時回覆本信取消。"
    : "您未同意接收行銷資訊，本信僅寄送測驗結果。";
  const text = [
    `${name} 您好，`, "", "感謝您完成 StyleMatch AI 喜好風格測驗，以下是您的結果：", "",
    `主要風格：${primaryStyle}`, ...(secondaryStyle ? [`次要風格：${secondaryStyle}`] : []), "",
    ...(rankedLines.length ? ["風格分數排名：", ...rankedLines, ""] : []),
    ...(notice ? [notice, ""] : []),
    ...(attachLine ? [attachLine, ""] : []),
    "想看看這個風格放進您家的樣子？可以到「AI 創意彩現」上傳空間照片試試：", tryUrl, "",
    consentLine, "", footerText(cfg),
  ].join("\n");
  const rows = ranked.slice(0, 5).map((r, i) => `<tr><td style="padding:6px 0;${FONT}font-size:14px;color:${C.ink};border-bottom:1px solid ${C.line};">${i + 1}. ${escapeHtml(r.name)}</td>`
    + `<td align="right" style="padding:6px 0;${FONT}font-size:14px;color:${C.muted};border-bottom:1px solid ${C.line};">${escapeHtml(r.score)} 分</td></tr>`).join("");
  const html = layoutHtml(cfg, subject, `主要風格：${primaryStyle}`,
    para(`${escapeHtml(name)} 您好，`, "padding-top:22px;")
    + para("感謝您完成 StyleMatch AI 喜好風格測驗，以下是您的結果：")
    + para(`<span style="color:${C.muted};font-size:13px;">主要風格</span><br><strong style="font-size:22px;color:${C.accent};">${escapeHtml(primaryStyle)}</strong>`
      + (secondaryStyle ? `<br><span style="color:${C.muted};font-size:13px;">次要風格</span><br><strong style="font-size:16px;">${escapeHtml(secondaryStyle)}</strong>` : ""))
    + (rows ? `<tr><td style="padding:8px 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table></td></tr>` : "")
    + (notice ? para(escapeHtml(notice)) : "")
    + (attachLine ? para(escapeHtml(attachLine)) : "")
    + para("想看看這個風格放進您家的樣子？可以到「AI 創意彩現」上傳空間照片試試。")
    + button(tryUrl, "前往 AI 創意彩現")
    + para(escapeHtml(consentLine), `color:${C.muted};font-size:13px;padding-bottom:18px;`));
  return { subject, text, html };
}

function encodeHeader(value) {
  const safe = String(value || "").replace(/[\r\n]+/g, " ").trim();
  return /^[\x20-\x7e]*$/.test(safe) ? safe : `=?UTF-8?B?${Buffer.from(safe, "utf8").toString("base64")}?=`;
}

function b64(buffer) {
  return buffer.toString("base64").match(/.{1,76}/g)?.join("\r\n") || "";
}

/** Header names/values the app sets on every message (MTA-added headers are not included). */
export function buildHeaders({ to, subject }, cfg = MAIL_DEFAULTS, { date = new Date(), messageId } = {}) {
  return [
    ["From", `${encodeHeader(cfg.brand)} <${cfg.fromAddress}>`],
    ["Reply-To", cfg.replyTo],
    ["To", `<${to}>`],
    ["Subject", encodeHeader(subject)],
    ["Date", date.toUTCString()],
    ["Message-ID", messageId || `<${randomUUID()}@${cfg.messageIdDomain}>`],
    ["MIME-Version", "1.0"],
    ["Auto-Submitted", "auto-generated"],
  ];
}

/** Full RFC 5322 message: multipart/mixed > multipart/alternative (text, html) + attachments. */
export function buildMimeMessage({ to, subject, text, html, attachments = [] }, cfg = MAIL_DEFAULTS, opts = {}) {
  const mixed = `sm-mixed-${randomUUID()}`;
  const alt = `sm-alt-${randomUUID()}`;
  const head = buildHeaders({ to, subject }, cfg, opts).map(([k, v]) => `${k}: ${v}`);
  const lines = [
    ...head,
    `Content-Type: multipart/mixed; boundary="${mixed}"`, "",
    `--${mixed}`, `Content-Type: multipart/alternative; boundary="${alt}"`, "",
    `--${alt}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", b64(Buffer.from(text, "utf8")),
    `--${alt}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", b64(Buffer.from(html, "utf8")),
    `--${alt}--`,
  ];
  for (const a of attachments) {
    const fname = String(a.filename).replace(/[^\w.-]/g, "_");
    lines.push(`--${mixed}`, `Content-Type: ${a.contentType}; name="${fname}"`, "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${fname}"`, "", b64(a.content));
  }
  lines.push(`--${mixed}--`, "");
  return lines.join("\r\n");
}
