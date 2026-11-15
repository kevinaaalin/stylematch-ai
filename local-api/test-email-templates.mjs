import { test } from "node:test";
import assert from "node:assert/strict";
import { MAIL_DEFAULTS, mailConfigFromEnv, renderCodeEmail, renderStyleTestResultEmail, buildHeaders, buildMimeMessage } from "./email-templates.mjs";

const FORBIDDEN = ["192.168.", "10.", "127.0.0.1", "localhost", ":4180", ":587", "CT100", "rawdb", "sob.com.tw", "mock", "dev_code"];
// "10." also matches decimal text such as "10.5"; templates contain no such numbers, so any hit is a leak.

function assertClean(label, value) {
  const lower = String(value).toLowerCase();
  for (const term of FORBIDDEN) assert.ok(!lower.includes(term.toLowerCase()), `${label} contains forbidden "${term}"`);
}

const cfg = mailConfigFromEnv({ SMTP_FROM: "service@stylematchai.com" });
const samples = {
  register: renderCodeEmail({ kind: "register", code: "482913" }, cfg),
  verify: renderCodeEmail({ kind: "verify", code: "482913" }, cfg),
  reset: renderCodeEmail({ kind: "reset", code: "482913" }, cfg),
  styleTest: renderStyleTestResultEmail({
    name: "王小明", primaryStyle: "日式無印", secondaryStyle: "北歐",
    ranked: [{ name: "日式無印", score: 92 }, { name: "北歐", score: 85 }, { name: "現代簡約", score: 70 }],
    attachmentCount: 4, marketingConsent: false,
  }, cfg),
};

for (const [name, mail] of Object.entries(samples)) {
  test(`${name}: html, text and headers contain no internal infrastructure`, () => {
    assertClean(`${name}.subject`, mail.subject);
    assertClean(`${name}.text`, mail.text);
    assertClean(`${name}.html`, mail.html);
    const headers = buildHeaders({ to: "user@example.com", subject: mail.subject }, cfg);
    assertClean(`${name}.headers`, headers.map(([k, v]) => `${k}: ${v}`).join("\n"));
    const mime = buildMimeMessage({ to: "user@example.com", ...mail }, cfg);
    assertClean(`${name}.mime`, mime);
  });

  test(`${name}: product layout contract`, () => {
    assert.ok(mail.html.includes("max-width:600px"));
    assert.ok(mail.html.includes("StyleMatch AI"));
    assert.ok(mail.html.includes('name="color-scheme"'));
    assert.ok(!/<img\b/i.test(mail.html), "no images");
    assert.ok(!/<(script|link|style)\b/i.test(mail.html), "inline CSS only");
    const links = [...mail.html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    for (const href of links) assert.ok(href.startsWith(`${cfg.publicBaseUrl}/`) || href === `mailto:${cfg.replyTo}`, `unexpected link ${href}`);
    for (const part of [mail.text, mail.html]) {
      assert.ok(part.includes("twcid.net"));
      assert.ok(part.includes("service@stylematchai.com"));
      assert.ok(part.includes("此信由系統自動發送"));
    }
  });
}

test("code mails: code, 15-minute validity, single use, ignore line", () => {
  for (const kind of ["register", "verify", "reset"]) {
    const mail = samples[kind];
    assert.ok(mail.text.includes("482913"));
    assert.ok(mail.html.includes("4 8 2 9 1 3"), "spaced code in HTML");
    for (const part of [mail.text, mail.html]) {
      assert.ok(part.includes("15 分鐘內有效"));
      assert.ok(part.includes("僅能使用一次"));
      assert.ok(part.includes("若非您本人操作，請忽略此信，您的帳號不會有任何變更"));
    }
  }
  assert.equal(samples.register.subject, "StyleMatch AI 驗證碼：482913");
  assert.equal(samples.reset.subject, "重設您的 StyleMatch AI 密碼");
});

test("headers: From display name, Reply-To, Message-ID domain", () => {
  const map = Object.fromEntries(buildHeaders({ to: "user@example.com", subject: "s" }, cfg));
  assert.equal(map.From, "StyleMatch AI <service@stylematchai.com>");
  assert.equal(map["Reply-To"], "service@stylematchai.com");
  assert.match(map["Message-ID"], /^<[0-9a-f-]{36}@stylematchai\.com>$/);
  assert.ok(!("X-Mailer" in map));
  const mime = buildMimeMessage({ to: "user@example.com", ...samples.verify }, cfg);
  assert.ok(mime.includes("multipart/alternative"));
  assert.ok(mime.includes("Content-Type: text/plain; charset=UTF-8"));
  assert.ok(mime.includes("Content-Type: text/html; charset=UTF-8"));
});

test("user-supplied values are escaped and header injection is blocked", () => {
  const evil = renderStyleTestResultEmail({ name: "<script>x</script>", primaryStyle: "A\r\nBcc: x@example.com", ranked: [] }, cfg);
  assert.ok(!evil.html.includes("<script>"));
  const head = buildHeaders({ to: "u@example.com", subject: evil.subject }, cfg).map(([k, v]) => `${k}: ${v}`).join("\r\n");
  assert.ok(!/\r\nBcc:/i.test(head));
});

test("privacy link slot: hidden until configured, shown once configured", () => {
  assert.ok(!samples.verify.html.includes("隱私權政策"));
  const withPrivacy = renderCodeEmail({ kind: "verify", code: "111111" }, { ...cfg, privacyUrl: `${cfg.publicBaseUrl}/privacy.html` });
  assert.ok(withPrivacy.html.includes("隱私權政策"));
  assert.ok(withPrivacy.text.includes(`${cfg.publicBaseUrl}/privacy.html`));
});

test("PUBLIC_BASE_URL drives links; default is the public beta URL", () => {
  assert.equal(MAIL_DEFAULTS.publicBaseUrl, "https://beta.stylematchai.com");
  const c2 = mailConfigFromEnv({ PUBLIC_BASE_URL: "https://stylematchai.com/" });
  const mail = renderStyleTestResultEmail({ name: "a", primaryStyle: "b" }, c2);
  assert.ok(mail.html.includes('href="https://stylematchai.com/#/AIGenerate"'));
});
