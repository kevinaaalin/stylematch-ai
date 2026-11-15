import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { createSupportService, supportConfigFromEnv, formatPushMessage, verifySignature } from "./support-chat.mjs";

const SECRET = "test-hmac-secret";
const GROUP = "Cgroup-test";
const sign = (raw) => `sha256=${createHmac("sha256", SECRET).update(raw).digest("hex")}`;

function setup({ limit = 30, failPush = 0 } = {}) {
  let now = Date.parse("2026-11-01T02:00:00Z");
  const pushes = [];
  let failures = failPush;
  let nextId = 1000;
  const fetchImpl = async (url, init) => {
    pushes.push({ url, init });
    if (failures > 0) { failures -= 1; return { ok: false, status: 503, json: async () => ({}) }; }
    return { ok: true, status: 200, json: async () => ({ sent_message_ids: [String(nextId++)] }) };
  };
  const cfg = { ...supportConfigFromEnv({ SUPPORT_CHAT_ENABLED: "true", STYLEMATCH_BEARER_TOKEN: "bearer", STYLEMATCH_HMAC_SECRET: SECRET, STYLEMATCH_SUPPORT_GROUP_IDS: GROUP }), dailyPushLimit: limit };
  const db = new DatabaseSync(":memory:");
  const svc = createSupportService(db, cfg, { fetchImpl, nowMs: () => now, sleep: async () => {}, log: () => {} });
  return { svc, db, pushes, advance: (s) => { now += s * 1000; }, now: () => now };
}

function inboundBody({ id, text, quoted = null, ts, group = GROUP }) {
  return JSON.stringify({ event_id: `ev-${id}`, timestamp: ts, source: { type: "group", group_id: group, user_id: "Uadmin" }, message: { id, text, quoted_message_id: quoted } });
}

test("push format and signature helper", () => {
  assert.equal(formatPushMessage(12, "王先生", "想詢問報價"), "【StyleMatch 客服 #T012】稱呼：王先生\n想詢問報價\n（長按此訊息「回覆」即可回給訪客）");
  assert.equal(verifySignature("{}", sign("{}"), SECRET), true);
  assert.equal(verifySignature("{}", sign("{ }"), SECRET), false);
  assert.equal(verifySignature("{}", "sha256=zz", SECRET), false);
  assert.equal(verifySignature("{}", undefined, SECRET), false);
});

test("visitor message is pushed to the support group with ticket number T001", async () => {
  const { svc, pushes } = setup();
  const s = svc.start({ name: "王先生" });
  assert.equal(s.ticket, "T001");
  await svc.send(s.token, { text: "你好" });
  assert.equal(pushes.length, 1);
  const body = JSON.parse(pushes[0].init.body);
  assert.equal(body.target, GROUP);
  assert.equal(body.push, true);
  assert.match(body.message, /#T001】稱呼：王先生\n你好/);
  assert.equal(pushes[0].init.headers.Authorization, "Bearer bearer");
});

test("inbound: wrong signature rejected; quoted reply mapped; resend idempotent; #T prefix mapped", async () => {
  const { svc, now } = setup();
  const s = svc.start({ name: "A" });
  await svc.send(s.token, { text: "hi" });
  const raw = inboundBody({ id: "m1", text: "您好，我們稍後回覆", quoted: "1000", ts: now() });
  assert.equal(svc.inbound(raw, { "x-linebotweb-signature": "sha256=" + "0".repeat(64) }, "192.168.100.165").status, 401);
  assert.equal(svc.inbound(raw, { "x-linebotweb-signature": sign(raw) }, "10.0.0.9").status, 403);
  assert.equal(svc.inbound(raw, { "x-linebotweb-signature": sign(raw) }, "192.168.100.165").status, 200);
  const dup = svc.inbound(raw, { "x-linebotweb-signature": sign(raw) }, "192.168.100.165");
  assert.equal(dup.status, 200); assert.equal(dup.duplicate, true);
  const raw2 = inboundBody({ id: "m2", text: "#T001 第二則", ts: now() });
  assert.equal(svc.inbound(raw2, { "x-linebotweb-signature": sign(raw2) }, "192.168.100.165").status, 200);
  const msgs = svc.poll(s.token).messages.filter((m) => m.sender === "agent").map((m) => m.body);
  assert.deepEqual(msgs, ["您好，我們稍後回覆", "第二則"]);
});

test("inbound: stale timestamp 401, unmatched 410, unknown group 410", () => {
  const { svc, now } = setup();
  const stale = inboundBody({ id: "s1", text: "#T001 x", ts: now() - 10 * 60_000 });
  assert.equal(svc.inbound(stale, { "x-linebotweb-signature": sign(stale) }, "192.168.100.165").status, 401);
  const none = inboundBody({ id: "u1", text: "沒有編號", ts: now() });
  assert.equal(svc.inbound(none, { "x-linebotweb-signature": sign(none) }, "192.168.100.165").status, 410);
  const other = inboundBody({ id: "g1", text: "#T001 x", ts: now(), group: "Cother" });
  assert.equal(svc.inbound(other, { "x-linebotweb-signature": sign(other) }, "192.168.100.165").status, 410);
});

test("visitor offline > 90 s: ticket dropped, content deleted, inbound 410, visitor 410", async () => {
  const { svc, db, advance, now } = setup();
  const s = svc.start({ name: "B" });
  await svc.send(s.token, { text: "會被刪除的內容" });
  advance(91);
  assert.equal(svc.sweepOffline(), 1);
  assert.equal(db.prepare("SELECT count(*) n FROM support_messages").get().n, 0);
  const row = db.prepare("SELECT status, visitor_name, token_hash, visitor_messages FROM support_tickets").get();
  assert.deepEqual({ ...row }, { status: "dropped", visitor_name: null, token_hash: null, visitor_messages: 1 });
  const raw = inboundBody({ id: "d1", text: "#T001 還在嗎", ts: now() });
  assert.equal(svc.inbound(raw, { "x-linebotweb-signature": sign(raw) }, "192.168.100.165").status, 410);
  assert.throws(() => svc.poll(s.token), (e) => e.status === 401 || e.status === 410);
});

test("polling keeps the ticket alive; visitor end drops it", async () => {
  const { svc, advance } = setup();
  const s = svc.start({ name: "C" });
  for (let i = 0; i < 5; i += 1) { advance(60); svc.poll(s.token); assert.equal(svc.sweepOffline(), 0); }
  svc.end(s.token);
  assert.throws(() => svc.poll(s.token), (e) => e.status === 401);
});

test("daily push limit stops LINE pushes and tells the visitor", async () => {
  const { svc, pushes } = setup({ limit: 2 });
  const s = svc.start({ name: "D" });
  await svc.send(s.token, { text: "1" });
  await svc.send(s.token, { text: "2" });
  await assert.rejects(svc.send(s.token, { text: "3" }), (e) => e.code === "SUPPORT_DAILY_LIMIT" && e.status === 429);
  assert.equal(pushes.length, 2);
});

test("push failure is retried; total failure does not consume the daily limit", async () => {
  const { svc, pushes } = setup({ limit: 1, failPush: 2 });
  const s = svc.start({ name: "E" });
  await svc.send(s.token, { text: "retry ok" });
  assert.equal(pushes.length, 3);
  const { svc: svc2 } = setup({ limit: 1, failPush: 9 });
  const s2 = svc2.start({ name: "F" });
  await assert.rejects(svc2.send(s2.token, { text: "x" }), (e) => e.code === "SUPPORT_PUSH_FAILED");
});

test("honeypot, length cap, disabled service", async () => {
  const { svc, pushes } = setup();
  assert.throws(() => svc.start({ name: "bot", honeypot: "x" }), (e) => e.code === "SUPPORT_REJECTED");
  const s = svc.start({ name: "G".repeat(80) });
  await svc.send(s.token, { text: "字".repeat(900) });
  const body = JSON.parse(pushes[0].init.body).message;
  assert.ok(body.includes("G".repeat(30)) && !body.includes("G".repeat(31)));
  assert.ok(body.includes("字".repeat(500)) && !body.includes("字".repeat(501)));
  const off = createSupportService(new DatabaseSync(":memory:"), supportConfigFromEnv({}), { log: () => {} });
  assert.throws(() => off.start({ name: "x" }), (e) => e.code === "SUPPORT_DISABLED" && e.status === 503);
});
