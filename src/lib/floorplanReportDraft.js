// Keep only the latest handoff; large render images do not fit in sessionStorage.
export async function floorplanReportDraft(value, key="latest") {
  const db = await new Promise((resolve,reject) => {
    const req = indexedDB.open("stylematch-floorplan-report",1);
    req.onupgradeneeded = () => req.result.createObjectStore("draft");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve,reject) => {
      const tx = db.transaction("draft",value ? "readwrite" : "readonly");
      const store = tx.objectStore("draft");
      const req = value ? store.put(value,key) : store.get(key);
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error || new Error("無法讀寫報告草稿。"));
    });
  } finally { db.close(); }
}
