import assert from "node:assert/strict";
import { test } from "node:test";

import {
  enqueueImageFetch,
  MAX_IMAGE_FETCH_CONCURRENCY,
  openAdminImageInNewTab,
} from "../src/hooks/admin-outputs/adminOutputsImageQueue.js";
import {
  DEFAULT_ADMIN_OUTPUTS_FILTERS,
  featureLabel,
  formatGpuHardware,
  isPanorama360Item,
  refundSummary,
  senderName,
  toDisplayText,
} from "../src/components/admin-outputs/outputFormatters.js";

test("adminOutputsImageQueue enforces bounded concurrency, priority ordering, and cancellation", async () => {
  assert.equal(MAX_IMAGE_FETCH_CONCURRENCY, 6);

  const started = [];
  const gates = new Map();
  const mockFetcher = (path) =>
    new Promise((resolve) => {
      started.push(path);
      gates.set(path, () => resolve(`blob:${path}`));
    });

  const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

  // Fill all 6 active slots.
  const activeJobs = Array.from({ length: 6 }, (_, i) =>
    enqueueImageFetch(`/api/v1/admin/outputs/image_task/active_${i}/thumb`, { fetcher: mockFetcher }),
  );
  await flushMicrotasks();
  assert.equal(started.length, 6);

  // Queue a normal job, a cancelled job, and a priority job while slots are full.
  const queuedNormal = enqueueImageFetch("/api/v1/admin/outputs/image_task/queued_normal/thumb", {
    fetcher: mockFetcher,
  });
  const cancelledJob = enqueueImageFetch("/api/v1/admin/outputs/image_task/cancelled/thumb", {
    fetcher: mockFetcher,
  });
  cancelledJob.cancel();
  const priorityJob = enqueueImageFetch("/api/v1/admin/outputs/image_task/priority/image", {
    priority: true,
    fetcher: mockFetcher,
  });

  // Release 1 active slot -> priority job must start next.
  gates.get("/api/v1/admin/outputs/image_task/active_0/thumb")();
  await activeJobs[0].promise;
  await flushMicrotasks();
  assert.equal(started[6], "/api/v1/admin/outputs/image_task/priority/image");

  // Release remaining active slots + priority + normal; cancelled must never run.
  for (let i = 1; i < 6; i += 1) {
    gates.get(`/api/v1/admin/outputs/image_task/active_${i}/thumb`)();
  }
  await Promise.all(activeJobs.slice(1).map((j) => j.promise));
  await flushMicrotasks();
  gates.get("/api/v1/admin/outputs/image_task/priority/image")();
  assert.equal(await priorityJob.promise, "blob:/api/v1/admin/outputs/image_task/priority/image");
  await flushMicrotasks();
  gates.get("/api/v1/admin/outputs/image_task/queued_normal/thumb")();
  assert.equal(await queuedNormal.promise, "blob:/api/v1/admin/outputs/image_task/queued_normal/thumb");
  assert.equal(started.includes("/api/v1/admin/outputs/image_task/cancelled/thumb"), false);
});

test("openAdminImageInNewTab opens returned object URL and closes tab on failure", async () => {
  const prevWindow = globalThis.window;
  try {
    const tab = { location: { href: "" }, closed: false, close() { this.closed = true; } };
    const alerts = [];
    globalThis.window = {
      open: () => tab,
      alert: (msg) => alerts.push(msg),
    };

    const okUrl = await openAdminImageInNewTab("/api/v1/admin/outputs/render/r1/image", {
      fetcher: async () => "blob:ok-url",
    });
    assert.equal(okUrl, "blob:ok-url");
    assert.equal(tab.location.href, "blob:ok-url");
    assert.equal(tab.closed, false);

    const errTab = { location: { href: "" }, closed: false, close() { this.closed = true; } };
    globalThis.window.open = () => errTab;
    const failed = await openAdminImageInNewTab("/api/v1/admin/outputs/render/r2/image", {
      fetcher: async () => {
        throw new Error("權限不足");
      },
    });
    assert.equal(failed, null);
    assert.equal(errTab.closed, true);
    assert.deepEqual(alerts, ["權限不足"]);
  } finally {
    globalThis.window = prevWindow;
  }
});

test("outputFormatters defaults and safe scalar formatters work consistently", () => {
  assert.equal(DEFAULT_ADMIN_OUTPUTS_FILTERS.status, "completed");
  assert.deepEqual(refundSummary({ points_charged: 15, points_refunded: true, points_refunded_amount: 15, points_net: 0 }), {
    charged: 15,
    refunded: true,
    refundedAmt: 15,
    net: 0,
  });
  assert.equal(featureLabel({ purpose: "stylemix_v1" }), "StyleMix");
  assert.equal(featureLabel({ feature_key: "ai_panorama_360" }), "360° 環景");
  assert.equal(isPanorama360Item({ feature_key: "ai_img2img", output_type: "equirectangular_2_1" }), true);
  assert.equal(
    formatGpuHardware({ devices: [{ name: "NVIDIA L4", vram_total_mib: 23034, driver_version: "550.54.15" }] }),
    "NVIDIA L4 · 23034 MiB · driver 550.54.15",
  );
  assert.equal(toDisplayText({ primary: "japandi" }), '{"primary":"japandi"}');
  assert.equal(senderName({ email: "designer@example.com" }), "designer");
});
