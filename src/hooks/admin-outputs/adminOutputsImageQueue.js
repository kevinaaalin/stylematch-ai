import { fetchAdminOutputBlobUrl } from "../../api/adminOutputsApi.js";

// Bound simultaneous admin image/thumbnail requests so 50 rows never stampede connections;
// expanded full-res panels jump to the front of the queue ahead of list thumbnails.
export const MAX_IMAGE_FETCH_CONCURRENCY = 6;

let activeImageFetches = 0;
const imageFetchQueue = [];

function pumpImageFetchQueue() {
  while (activeImageFetches < MAX_IMAGE_FETCH_CONCURRENCY && imageFetchQueue.length > 0) {
    const next = imageFetchQueue.shift();
    if (next.cancelled) continue;
    activeImageFetches += 1;
    Promise.resolve()
      .then(() => next.run())
      .then(next.resolve, next.reject)
      .finally(() => {
        activeImageFetches -= 1;
        pumpImageFetchQueue();
      });
  }
}

/**
 * Enqueue an authenticated admin output image fetch with bounded concurrency and cancellation.
 */
export function enqueueImageFetch(path, { priority = false, fetcher = fetchAdminOutputBlobUrl } = {}) {
  let task;
  const promise = new Promise((resolve, reject) => {
    task = { cancelled: false, run: () => fetcher(path), resolve, reject };
    if (priority) imageFetchQueue.unshift(task);
    else imageFetchQueue.push(task);
    pumpImageFetchQueue();
  });
  return {
    promise,
    cancel() {
      if (task) task.cancelled = true;
    },
  };
}

/**
 * Priority image loader compatible with `AdminPanorama360Viewer`'s `loadImage` prop.
 */
export function loadPriorityAdminImage(path) {
  return enqueueImageFetch(path, { priority: true });
}

/**
 * Open an authenticated admin output image in a new browser tab via an object URL.
 */
export async function openAdminImageInNewTab(path, { fetcher = fetchAdminOutputBlobUrl } = {}) {
  const tab = typeof window !== "undefined" ? window.open("", "_blank") : null;
  try {
    const url = await fetcher(path);
    if (tab) {
      tab.location.href = url;
    } else if (typeof window !== "undefined") {
      window.location.href = url;
    }
    return url;
  } catch (err) {
    if (tab) tab.close();
    if (typeof window !== "undefined" && typeof window.alert === "function") {
      window.alert(err?.message || "圖片開啟失敗");
    }
    return null;
  }
}
