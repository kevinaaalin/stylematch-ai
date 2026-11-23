import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { createStyleTestDeliveryQueue, STYLE_TEST_IMAGE_TOTAL } from "./style-test-delivery-queue.mjs";

const uid = (prefix) => `${prefix}_${randomUUID()}`;
const baseConfig = {
  maxPending: 15,
  maxPendingPerIp: 3,
  busyWaitMs: 60_000,
  maxBusyResubmits: 10,
  undecidedPauseMs: 300_000,
  maxUndecidedResubmits: 1,
  perImageMinutesMin: 3.5,
  perImageMinutesMax: 4.5,
};

// Builds a queue whose provider is a scripted mock. `script(index, attempt)` returns the outcome for one attempt.
function harness(script, { config = {}, db = new DatabaseSync(":memory:"), autoStart = true } = {}) {
  const calls = [];
  const sleeps = [];
  const mails = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let taskSeq = 0;
  const queue = createStyleTestDeliveryQueue(db, {
    uid,
    config: { ...baseConfig, ...config },
    sleep: async (ms) => { sleeps.push(ms); },
    logger: { error() {} },
    runImage: async (job) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      calls.push({ index: job.index, attempt: job.attempt, preferAccountAfter: job.preferAccountAfter, deliveryId: job.deliveryId });
      const aiTaskId = `aitask_${++taskSeq}`;
      job.onTaskCreated(aiTaskId);
      await new Promise((r) => setImmediate(r));
      inFlight -= 1;
      const outcome = script(job.index, job.attempt);
      return { ai_task_id: aiTaskId, ...outcome };
    },
    sendResult: async (job) => {
      mails.push(job);
      return { delivery_id: `mail_${mails.length}`, delivery_status: "outbox_only" };
    },
  });
  if (!autoStart) queue.stop();
  return { queue, db, calls, sleeps, mails, maxInFlight: () => maxInFlight };
}

const enqueueArgs = (n = 1, ip = "198.51.100.7") => ({
  leadId: `lead_${n}`,
  styleTestId: `st_${n}`,
  email: `user${n}@example.com`,
  clientIp: ip,
  payload: { lead: { style_test_id: `st_${n}`, name: "Tester" }, result: { primary_style: "nordic" } },
});

const row = (db, deliveryId) => db.prepare("SELECT * FROM style_test_background_deliveries WHERE delivery_id=?").get(deliveryId);

test("enqueue returns a queued delivery with queue_position and ETA; all 4 images succeed -> sent", async () => {
  const h = harness(() => ({ ok: true }));
  const q = h.queue.enqueue(enqueueArgs(1));
  assert.equal(q.status, "queued");
  assert.equal(q.queue_position, 1);
  assert.equal(q.eta_minutes.min, Math.ceil(STYLE_TEST_IMAGE_TOTAL * 3.5));
  assert.equal(q.duplicate, false);
  await h.queue.whenIdle();
  const done = row(h.db, q.delivery_id);
  assert.equal(done.status, "sent");
  assert.equal(done.images_succeeded, 4);
  assert.equal(h.mails.length, 1);
  assert.equal(h.mails[0].outcome, "sent");
  assert.equal(h.mails[0].aiTaskIds.length, 4);
  assert.equal(done.payload_json, "{}", "queue copy of the payload is scrubbed once terminal");
});

test("jobs run strictly serially across images and across deliveries", async () => {
  const h = harness(() => ({ ok: true }));
  const a = h.queue.enqueue(enqueueArgs(1, "198.51.100.1"));
  const b = h.queue.enqueue(enqueueArgs(2, "198.51.100.2"));
  assert.equal(b.queue_position, 2);
  await h.queue.whenIdle();
  assert.equal(h.maxInFlight(), 1);
  assert.deepEqual(h.calls.map((c) => [c.deliveryId === a.delivery_id ? "a" : "b", c.index]),
    [["a", 0], ["a", 1], ["a", 2], ["a", 3], ["b", 0], ["b", 1], ["b", 2], ["b", 3]]);
});

test("VMCP_JOB_BUSY -> wait and re-submit the same image", async () => {
  const h = harness((index, attempt) => (index === 1 && attempt <= 2 ? { ok: false, code: "VMCP_JOB_BUSY" } : { ok: true }));
  const q = h.queue.enqueue(enqueueArgs(1));
  await h.queue.whenIdle();
  const image1Calls = h.calls.filter((c) => c.index === 1);
  assert.equal(image1Calls.length, 3);
  assert.deepEqual(h.sleeps, [60_000, 60_000]);
  assert.equal(row(h.db, q.delivery_id).status, "sent");
});

test("VMCP_JOB_BUSY re-submits are bounded", async () => {
  const h = harness((index) => (index === 0 ? { ok: false, code: "VMCP_JOB_BUSY" } : { ok: true }), { config: { maxBusyResubmits: 2 } });
  const q = h.queue.enqueue(enqueueArgs(1));
  await h.queue.whenIdle();
  assert.equal(h.calls.filter((c) => c.index === 0).length, 3);
  assert.equal(row(h.db, q.delivery_id).status, "sent_partial");
});

test("SESSION_CREATE_UNDECIDED + teardown VMCP_OK -> exactly one re-submit, pinned after the failing account", async () => {
  const h = harness((index) => (index === 2
    ? { ok: false, code: "VMCP_SESSION_CREATE_UNDECIDED", outcome_class: "indeterminate", teardown_code: "VMCP_OK", account: "kinmencabin" }
    : { ok: true }));
  const q = h.queue.enqueue(enqueueArgs(1));
  await h.queue.whenIdle();
  const image2Calls = h.calls.filter((c) => c.index === 2);
  assert.equal(image2Calls.length, 2, "one original attempt + exactly one re-submit");
  assert.equal(image2Calls[0].preferAccountAfter, null);
  assert.equal(image2Calls[1].preferAccountAfter, "kinmencabin");
  assert.deepEqual(h.sleeps, [300_000]);
  const done = row(h.db, q.delivery_id);
  assert.equal(done.status, "sent_partial");
  assert.equal(done.images_succeeded, 3);
});

test("SESSION_CREATE_UNDECIDED without teardown VMCP_OK, and other indeterminate outcomes, are never retried", async () => {
  const h = harness((index) => {
    if (index === 0) return { ok: false, code: "VMCP_SESSION_CREATE_UNDECIDED", outcome_class: "indeterminate", teardown_code: null };
    if (index === 1) return { ok: false, code: "VGPUMCP_RUN_INDETERMINATE", outcome_class: "indeterminate" };
    if (index === 2) return { ok: false, code: "VMCP_SESSION_CREATE_UNDECIDED", outcome_class: "indeterminate", teardown_code: "VMCP_TEARDOWN_UNKNOWN" };
    return { ok: true };
  });
  h.queue.enqueue(enqueueArgs(1));
  await h.queue.whenIdle();
  assert.equal(h.calls.length, 4, "one attempt per image, no re-submits");
  assert.deepEqual(h.sleeps, []);
});

test("partial success sends a sent_partial mail with only the successful task ids", async () => {
  const h = harness((index) => (index % 2 === 0 ? { ok: true } : { ok: false, code: "VGPUMCP_JOB_FAILED" }));
  const q = h.queue.enqueue(enqueueArgs(1));
  await h.queue.whenIdle();
  assert.equal(h.mails[0].outcome, "sent_partial");
  assert.equal(h.mails[0].aiTaskIds.length, 2);
  assert.equal(row(h.db, q.delivery_id).status, "sent_partial");
});

test("all images failed sends the analysis-only mail", async () => {
  const h = harness(() => ({ ok: false, code: "VGPUMCP_ALL_ACCOUNTS_EXHAUSTED" }));
  const q = h.queue.enqueue(enqueueArgs(1));
  await h.queue.whenIdle();
  assert.equal(h.mails.length, 1);
  assert.equal(h.mails[0].outcome, "sent_analysis_only");
  assert.deepEqual(h.mails[0].aiTaskIds, []);
  assert.equal(row(h.db, q.delivery_id).status, "sent_analysis_only");
});

test("queue caps: per-IP pending cap, global pending cap, and duplicate style_test_id", () => {
  const h = harness(() => ({ ok: true }), { config: { maxPending: 4, maxPendingPerIp: 2 }, autoStart: false });
  h.queue.enqueue(enqueueArgs(1, "203.0.113.9"));
  h.queue.enqueue(enqueueArgs(2, "203.0.113.9"));
  assert.throws(() => h.queue.enqueue(enqueueArgs(3, "203.0.113.9")), (e) => e.code === "STYLE_TEST_QUEUE_IP_LIMIT" && e.status === 429);
  const dup = h.queue.enqueue(enqueueArgs(1, "203.0.113.9"));
  assert.equal(dup.duplicate, true);
  h.queue.enqueue(enqueueArgs(4, "203.0.113.10"));
  h.queue.enqueue(enqueueArgs(5, "203.0.113.11"));
  assert.throws(() => h.queue.enqueue(enqueueArgs(6, "203.0.113.12")), (e) => e.code === "STYLE_TEST_QUEUE_FULL" && e.status === 429);
});

test("restart recovery: 'generating' row is re-queued; finished images kept, in-flight image not blindly re-submitted", async () => {
  const db = new DatabaseSync(":memory:");
  // Process 1: enqueue but never run, then simulate a crash mid-generation by editing persisted state.
  const first = harness(() => ({ ok: true }), { db, autoStart: false });
  const q = first.queue.enqueue(enqueueArgs(1));
  db.prepare("CREATE TABLE IF NOT EXISTS ai_image_tasks (ai_task_id TEXT PRIMARY KEY, status TEXT)").run();
  const images = JSON.parse(row(db, q.delivery_id).images_json);
  images[0] = { ...images[0], status: "succeeded", ai_task_id: "aitask_done_0" };
  images[1] = { ...images[1], status: "running", current_ai_task_id: "aitask_inflight_1" };
  db.prepare("UPDATE style_test_background_deliveries SET status='generating',images_json=? WHERE delivery_id=?").run(JSON.stringify(images), q.delivery_id);

  // Process 2 boots: in-flight task never finished upstream (status 'running').
  const calls = [];
  const mails = [];
  const second = createStyleTestDeliveryQueue(db, {
    uid,
    config: baseConfig,
    sleep: async () => {},
    logger: { error() {} },
    recoverInFlightTask: (id) => (id === "aitask_inflight_1" ? "running" : null),
    runImage: async (job) => { calls.push(job.index); job.onTaskCreated(`aitask_new_${job.index}`); return { ok: true, ai_task_id: `aitask_new_${job.index}` }; },
    sendResult: async (job) => { mails.push(job); return { delivery_id: "mail_r", delivery_status: "outbox_only" }; },
  });
  assert.equal(second.start(), 1);
  await second.whenIdle();
  assert.deepEqual(calls, [2, 3], "image 0 kept, image 1 (in flight at crash) not re-submitted");
  const done = row(db, q.delivery_id);
  assert.equal(done.status, "sent_partial");
  assert.deepEqual(mails[0].aiTaskIds, ["aitask_done_0", "aitask_new_2", "aitask_new_3"]);
  const recovered = JSON.parse(done.images_json);
  assert.equal(recovered[1].error_code, "STYLE_TEST_INTERRUPTED_BY_RESTART");
});

test("restart recovery uses the persisted outcome when the in-flight task already completed", async () => {
  const db = new DatabaseSync(":memory:");
  const first = harness(() => ({ ok: true }), { db, autoStart: false });
  const q = first.queue.enqueue(enqueueArgs(1));
  const images = JSON.parse(row(db, q.delivery_id).images_json);
  images[0] = { ...images[0], status: "running", current_ai_task_id: "aitask_finished_0" };
  db.prepare("UPDATE style_test_background_deliveries SET status='generating',images_json=? WHERE delivery_id=?").run(JSON.stringify(images), q.delivery_id);
  const calls = [];
  const second = createStyleTestDeliveryQueue(db, {
    uid, config: baseConfig, sleep: async () => {}, logger: { error() {} },
    recoverInFlightTask: () => "completed",
    runImage: async (job) => { calls.push(job.index); return { ok: true, ai_task_id: `aitask_new_${job.index}` }; },
    sendResult: async () => ({ delivery_id: "m", delivery_status: "outbox_only" }),
  });
  second.start();
  await second.whenIdle();
  assert.deepEqual(calls, [1, 2, 3]);
  assert.equal(row(db, q.delivery_id).status, "sent");
});

test("lead deleted while queued: no images generated and no mail sent", async () => {
  const h = harness(() => ({ ok: true }), { autoStart: false });
  const q = h.queue.enqueue(enqueueArgs(1));
  h.queue.deleteForLead("lead_1");
  assert.equal(row(h.db, q.delivery_id).status, "failed");
  assert.equal(row(h.db, q.delivery_id).error, "LEAD_DELETED");
  assert.equal(h.calls.length, 0);
  assert.equal(h.mails.length, 0);
});
