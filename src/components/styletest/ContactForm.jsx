import React, { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import IconTooltipButton from "@/components/IconTooltipButton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle, CheckCircle, Loader2, Mail, Phone, ShieldCheck, User } from "lucide-react";
import { StyleTest, SendEmail } from "@/lib/localAdapters";
import { getStyleById } from "@/data/styleCatalog";

const PRIVACY_NOTICE_VERSION = "stylematch-style-test-20260818-v2";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9]{8,15}$/;
const REFERENCE_IMAGE_TOTAL = 4;

// The 4 reference images are generated in the BACKGROUND by the server (serially, one GPU slot) and mailed
// when done. The browser only enqueues the delivery and shows the analysis immediately.
function backgroundDeliveryMessage(email) {
  return `${REFERENCE_IMAGE_TOTAL} 張專屬參考圖正在產生，完成後會寄到 ${email}（約 15–30 分鐘，依排隊狀況而定），您可以關閉此頁。`;
}

function toAsciiText(value) {
  return String(value || "")
    .replace(/[\uFF01-\uFF5E]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xFEE0))
    .replace(/[\u3000\u00A0]/g, " ");
}

function normalizeEmail(value) {
  return toAsciiText(value).trim().toLowerCase();
}

function normalizePhone(value) {
  const ascii = toAsciiText(value).replace(/[—–−]/g, "-").trim();
  const compact = ascii.replace(/[\s\-()]/g, "");
  if (compact.startsWith("+8860")) return `0${compact.slice(5)}`;
  if (compact.startsWith("+886")) return `0${compact.slice(4)}`;
  if (/^8869\d{8}$/.test(compact)) return `0${compact.slice(3)}`;
  return compact;
}

function retentionUntil(marketingConsent) {
  const date = new Date();
  date.setDate(date.getDate() + (marketingConsent ? 730 : 90));
  return date.toISOString();
}

export default function ContactForm({ testResult, onSubmit, isSubmitting, setIsSubmitting }) {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    result_delivery_consent: false,
    marketing_consent: false,
  });
  const [error, setError] = useState("");
  const [showValidation, setShowValidation] = useState(false);
  const [submitPhase, setSubmitPhase] = useState("");
  const [failedSubmission, setFailedSubmission] = useState(null);

  const handleInputChange = (field, value) => {
    setFormData((previous) => ({ ...previous, [field]: value }));
    if (error) setError("");
    if (failedSubmission) setFailedSubmission(null);
  };

  const trimmedName = toAsciiText(formData.name).trim();
  const normalizedEmail = normalizeEmail(formData.email);
  const normalizedPhone = normalizePhone(formData.phone);
  const isEmailValid = EMAIL_PATTERN.test(normalizedEmail);
  const isPhoneValid = PHONE_PATTERN.test(normalizedPhone);

  const incompleteItems = [];
  if (!trimmedName) {
    incompleteItems.push({ id: "name", label: "姓名" });
  }
  if (!normalizedEmail) {
    incompleteItems.push({ id: "email", label: "電子郵件" });
  } else if (!isEmailValid) {
    incompleteItems.push({ id: "email", label: "電子郵件（格式須正確）" });
  }
  if (!normalizedPhone) {
    incompleteItems.push({ id: "phone", label: "聯絡電話" });
  } else if (!isPhoneValid) {
    incompleteItems.push({ id: "phone", label: "聯絡電話（須為 8～15 位數字）" });
  }
  if (!formData.result_delivery_consent) {
    incompleteItems.push({ id: "result_delivery_consent", label: "必要個人資料蒐集同意" });
  }

  const hasIncompleteItems = incompleteItems.length > 0;

  const scrollToField = (fieldId) => {
    const element = document.getElementById(fieldId);
    if (!element) return;
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    if (typeof element.focus === "function") {
      window.setTimeout(() => element.focus({ preventScroll: true }), 250);
    }
  };

  const handleProceedWithoutDelivery = () => {
    if (!failedSubmission) return;
    onSubmit({
      ...formData,
      name: trimmedName,
      email: normalizedEmail,
      phone: normalizedPhone,
      delivery: {
        delivery_status: failedSubmission.phase === "queueing" ? "delivery_failed" : "local_only",
        message: failedSubmission.message,
        image_urls: [],
      },
    });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSubmitting) return;
    setError("");
    setFailedSubmission(null);

    if (hasIncompleteItems) {
      setShowValidation(true);
      setError(`請先完成必填項目：${incompleteItems.map((item) => item.label).join("、")}`);
      scrollToField(incompleteItems[0].id);
      return;
    }

    setIsSubmitting(true);
    setSubmitPhase("saving");

    let currentPhase = "saving";

    try {
      const consentRecordedAt = new Date().toISOString();
      const primaryStyleName = getStyleById(testResult.primary_style).name;
      const secondaryStyleName = testResult.secondary_style
        ? getStyleById(testResult.secondary_style).name
        : null;
      const consent = {
        privacy_notice_version: PRIVACY_NOTICE_VERSION,
        result_delivery_consent: true,
        marketing_consent: formData.marketing_consent,
        marketing_consent_status: formData.marketing_consent ? "opted_in" : "declined",
        consent_recorded_at: consentRecordedAt,
        consent_source: "style_test",
        retention_until: retentionUntil(formData.marketing_consent),
      };

      const styleTestRecord = await StyleTest.create({
        user_name: trimmedName,
        user_email: normalizedEmail,
        user_phone: normalizedPhone,
        ratings: testResult.ratings,
        test_score: testResult.test_score,
        test_score_details: testResult.test_score_details,
        ranked_style_ids: testResult.ranked_style_ids,
        primary_style: testResult.primary_style,
        secondary_style: testResult.secondary_style,
        style_catalog_version: testResult.style_catalog_version,
        image_manifest_version: testResult.image_manifest_version,
        style_images_sent: false,
        ...consent,
      });

      currentPhase = "queueing";
      setSubmitPhase("queueing");
      const delivery = await SendEmail({
        mode: "background",
        lead: {
          style_test_id: styleTestRecord.id,
          name: trimmedName,
          email: normalizedEmail,
          phone: normalizedPhone,
        },
        consent,
        result: {
          primary_style: testResult.primary_style,
          secondary_style: testResult.secondary_style,
          test_score: testResult.test_score,
          ranked_style_ids: testResult.ranked_style_ids,
        },
        result_display: {
          primary_style_name: primaryStyleName,
          secondary_style_name: secondaryStyleName,
          ranked: (testResult.ranked_style_ids || []).slice(0, 5).map((id) => ({
            id,
            name: getStyleById(id).name,
            score: testResult.test_score[id],
          })),
        },
        to: normalizedEmail,
        from_name: "StyleMatch AI",
      });

      onSubmit({
        ...formData,
        name: trimmedName,
        email: normalizedEmail,
        phone: normalizedPhone,
        delivery: {
          ...delivery,
          delivery_status: "queued_background",
          message: backgroundDeliveryMessage(normalizedEmail),
          image_urls: [],
          reference_images_total: REFERENCE_IMAGE_TOTAL,
        },
      });
    } catch (submitError) {
      const errorMessage = submitError?.message || "送出時發生錯誤，請稍後再試。";
      setError(errorMessage);
      setFailedSubmission({
        message: errorMessage,
        phase: currentPhase,
      });
    } finally {
      setIsSubmitting(false);
      setSubmitPhase("");
    }
  };

  return (
    <Card className="mx-auto w-full max-w-2xl border-stone-200 shadow-lg">
      <CardHeader className="text-center">
        <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-amber-100 text-amber-800">
          <Mail className="h-5 w-5" />
        </div>
        <CardTitle className="text-2xl font-bold text-stone-800">寄送風格分析與 4 張參考圖</CardTitle>
        <p className="text-stone-600">填妥資料並確認寄送後，立即顯示完整排名；4 張專屬參考圖會在背景產生，完成後寄到您的信箱。行銷資訊可自由選擇。</p>
      </CardHeader>
      <CardContent>
        {error && <Alert variant="destructive" className="mb-6"><AlertDescription>{error}</AlertDescription></Alert>}

        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="name">姓名 *</Label>
            <div className="relative">
              <User className="absolute left-3 top-3 h-4 w-4 text-stone-400" />
              <Input
                id="name"
                value={formData.name}
                onChange={(event) => handleInputChange("name", event.target.value)}
                className={`pl-10 ${showValidation && !trimmedName ? "border-amber-500 focus-visible:ring-amber-500" : ""}`}
                autoComplete="name"
              />
            </div>
            {showValidation && !trimmedName && (
              <p className="text-xs text-amber-800">請輸入您的姓名</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="email">電子郵件 *</Label>
            <div className="relative">
              <Mail className="absolute left-3 top-3 h-4 w-4 text-stone-400" />
              <Input
                id="email"
                type="email"
                value={formData.email}
                onChange={(event) => handleInputChange("email", event.target.value)}
                className={`pl-10 ${showValidation && (!normalizedEmail || !isEmailValid) ? "border-amber-500 focus-visible:ring-amber-500" : ""}`}
                autoComplete="email"
              />
            </div>
            {((showValidation && !normalizedEmail) || (normalizedEmail && !isEmailValid)) && (
              <p className="text-xs text-amber-800">請輸入有效的電子郵件格式（例如 name@example.com）</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="phone">聯絡電話 *</Label>
            <div className="relative">
              <Phone className="absolute left-3 top-3 h-4 w-4 text-stone-400" />
              <Input
                id="phone"
                type="tel"
                value={formData.phone}
                onChange={(event) => handleInputChange("phone", event.target.value)}
                maxLength={30}
                className={`pl-10 ${showValidation && (!normalizedPhone || !isPhoneValid) ? "border-amber-500 focus-visible:ring-amber-500" : ""}`}
                autoComplete="tel"
                placeholder="例如 0912 345 678 或 0912-345-678"
              />
            </div>
            {((showValidation && !normalizedPhone) || (normalizedPhone && !isPhoneValid)) && (
              <p className="text-xs text-amber-800">請輸入 8 至 15 位數字（支援空白、連字號、+886 與全形數字）</p>
            )}
          </div>

          <div className="space-y-3 rounded-lg border border-stone-200 bg-stone-50 p-4 text-sm text-stone-700">
            <div className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
              <div>
                <p className="font-semibold text-stone-900">個人資料蒐集告知</p>
                <p className="mt-1 leading-6">蒐集者為 StyleMatch AI；蒐集姓名、Email、聯絡電話及測驗結果，用於寄送本次分析、客服與您另行同意的行銷聯絡。資料在本機保存：僅寄結果者 90 天；同意行銷者最長 24 個月或撤回為止。</p>
                <p className="mt-1 leading-6">利用地區為本機服務所在地及所設定郵件服務商的處理地區；利用對象為 StyleMatch AI 營運者與寄信所必要的郵件服務商，方式為本機儲存、自動分析及電子郵件寄送。</p>
                <p className="mt-1 leading-6">您可向營運者請求查詢、更正、停止使用、撤回行銷同意或刪除。不提供姓名、Email 與聯絡電話將無法完成結果寄送，但不影響重新測驗。正式上線前須在隱私權頁面補入營運者法定名稱與聯絡方式。</p>
              </div>
            </div>

            <label htmlFor="result_delivery_consent" className="flex cursor-pointer items-start gap-3 rounded-md bg-white p-3">
              <input id="result_delivery_consent" type="checkbox" checked={formData.result_delivery_consent} onChange={(event) => handleInputChange("result_delivery_consent", event.target.checked)} className="mt-1 h-4 w-4 accent-amber-600" />
              <span><strong>必要：</strong>我已閱讀上述告知，並同意使用資料寄送本次結果與附件。</span>
            </label>

            <label className="flex cursor-pointer items-start gap-3 rounded-md bg-white p-3">
              <input type="checkbox" checked={formData.marketing_consent} onChange={(event) => handleInputChange("marketing_consent", event.target.checked)} className="mt-1 h-4 w-4 accent-amber-600" />
              <span><strong>選填：</strong>我願意接收設計服務、活動與優惠資訊；可隨時免費取消，不影響取得本次結果。</span>
            </label>
          </div>

          {!isSubmitting && hasIncompleteItems && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="font-semibold">
                    尚缺必填項目：{incompleteItems.map((item) => item.label).join("、")}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {incompleteItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => scrollToField(item.id)}
                        className="inline-flex items-center rounded-md border border-amber-400 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 shadow-sm transition hover:bg-amber-100"
                      >
                        前往填寫：{item.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {error && (
            <Alert variant="destructive">
              <AlertDescription className="space-y-2">
                <p>{error}</p>
                {failedSubmission && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleProceedWithoutDelivery}
                    className="border-rose-300 bg-white text-rose-900 hover:bg-rose-50"
                  >
                    略過寄信，先查看風格結果與服務選項
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          )}

          {isSubmitting && (
            <div role="status" aria-live="polite" className="rounded-lg border border-stone-200 bg-stone-50 p-3.5 text-sm text-stone-700">
              {submitPhase === "queueing"
                ? "正在排入參考圖產生佇列…"
                : "正在保存測驗紀錄…"}
            </div>
          )}

          <IconTooltipButton
            type="submit"
            variant="default"
            size="lg"
            disabled={isSubmitting}
            aria-disabled={isSubmitting || hasIncompleteItems}
            label={isSubmitting ? "正在送出" : "寄送結果並查看服務選項"}
            className={`w-full text-white ${
              hasIncompleteItems && !isSubmitting
                ? "bg-stone-500 hover:bg-stone-600"
                : "bg-stone-900 hover:bg-stone-800"
            }`}
            icon={isSubmitting ? <Loader2 className="h-5 w-5 animate-spin" /> : <CheckCircle className="h-5 w-5" />}
          />
        </form>
      </CardContent>
    </Card>
  );
}
