import { localStore } from "./localStore.js";
import { aiTaskHeaders, createAndWaitForImageTask } from "./aiImageTasks.js";
import { API_ORIGIN } from './deploymentConfig.js';

const referenceImages = [
  "https://images.unsplash.com/photo-1600210492493-0946911123ea?auto=format&fit=crop&w=1200&q=80",
  "https://images.unsplash.com/photo-1618221195710-dd6b41faaea6?auto=format&fit=crop&w=1200&q=80",
  "https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?auto=format&fit=crop&w=1200&q=80",
  "https://images.unsplash.com/photo-1616046229478-9901c5536a45?auto=format&fit=crop&w=1200&q=80",
];

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("本地圖片讀取失敗"));
    reader.readAsDataURL(file);
  });
}

export const StyleTest = {
  create: async (data) => localStore.createStyleTest(data),
};

export const ProjectRequirement = {
  create: async (data) => localStore.createProject(data),
};

export async function UploadFile({ file }) {
  return { file_url: await fileToDataUrl(file) };
}

export async function GenerateImage({ prompt, style, outputType = "perspective_draft", purpose = "local_adapter_generate", project = null, sourceMediaUrls = [] }) {
  return createAndWaitForImageTask({
    project,
    prompt,
    outputType,
    purpose,
    sourceMediaUrls,
    operation: style ? { style } : {},
  });
}

export async function SendEmail(message) {
  const isStyleTestDelivery = Boolean(message.lead) && (message.mode === "background" || Array.isArray(message.ai_task_ids));
  if (!isStyleTestDelivery) {
    const response = await fetch(`${API_ORIGIN}/api/v1/stylematch/notifications/email`, {
      method: "POST",
      headers: aiTaskHeaders({
        idempotencyKey: `notify-email-${crypto.randomUUID()}`,
        purpose: "transactional_email_notification",
      }),
      body: JSON.stringify({
        to: message.to,
        subject: message.subject,
        body: message.body,
        from_name: message.from_name || "StyleMatch AI",
        project_id: message.project_id || null,
        case_code: message.case_code || null,
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || `郵件通知服務回應錯誤 (${response.status})`);
    localStore.addNotification({
      ...message,
      delivery_status: payload.delivery_status === "sent" ? "已寄出" : "系統待寄佇列",
      notification_id: payload.notification_id,
    });
    return payload;
  }
  const response = await fetch(`${API_ORIGIN}/api/v1/stylematch/style-test-deliveries`, {
    method: "POST",
    headers: aiTaskHeaders({
      idempotencyKey: `style-test-delivery-${crypto.randomUUID()}`,
      purpose: "style_test_result_delivery",
    }),
    body: JSON.stringify(message),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || `寄送服務回應錯誤 (${response.status})`);
  localStore.addNotification({
    ...message,
    body: undefined,
    ai_task_ids: undefined,
    delivery_status: payload.delivery_status,
    delivery_id: payload.delivery_id,
    marketing_consent: payload.marketing_consent,
  });
  return payload;
}
