import React, { useState } from "react";
import { ArrowRight, CheckCircle2, CreditCard, ExternalLink, FolderKanban, Loader2, Sparkles, UserCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { Alert, AlertDescription } from "@/components/ui/alert";
import IconTooltipButton from "@/components/IconTooltipButton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ProjectRequirement, SendEmail } from "@/lib/localAdapters";
import { createPageUrl } from "@/utils";

const options = [
  {
    id: "ai_proposal",
    icon: Sparkles,
    title: "AI 裝修規劃設計提案",
    description: "依已填寫的格局、照片、風格與預算，產生個人化空間規劃與設計提案。",
    price: "原價 NT$ 1,999｜優惠 NT$ 999／次",
    features: ["AI需求分析", "3至5組空間方向", "材料與配色建議", "預算配置摘要"],
    action: "選擇AI設計提案",
    highlighted: true,
  },
  {
    id: "platform_matching",
    icon: UserCheck,
    title: "專業設計師媒合",
    description: "將完整需求交由平台整理，媒合適合的專業設計師進一步確認與實作。",
    price: "免費提出需求",
    features: ["依需求條件媒合", "設計師資料比較", "後續洽談安排", "提案內容作為溝通基礎"],
    action: "提出媒合需求",
  },
  {
    id: "twcid_platform",
    icon: ExternalLink,
    title: "TWCID平台招標媒合",
    description: "把需求轉入TWCID平台，進行會員確認、設計服務媒合或後續招標。",
    price: "依平台規則",
    features: ["會員與資格確認", "正式需求登錄", "設計服務媒合", "保留後續案件銜接"],
    action: "前往TWCID服務",
  },
];

function buildRegistrationEmail({ option, project, origin = "" }) {
  const projectUrl = project?.project_id
    ? `${origin}${createPageUrl("ProjectDetail")}?project=${encodeURIComponent(project.project_id)}`
    : `${origin}${createPageUrl("MyProjects")}`;

  const nextStepNote =
    option.id === "ai_proposal"
      ? "付款確認並完成生成後，請登入網站到「我的專案」查看提案內容。"
      : "請登入網站到「我的專案」查看案件登記紀錄與最新狀態。";

  return {
    subject: `【需求登記確認】${option.title}（案件 ${project.case_code}）`,
    body: [
      "您的 StyleMatch AI 需求已完成登記。此信件僅為需求登記確認通知，不包含設計提案內容。",
      "",
      `案件代碼：${project.case_code}`,
      `選擇方案：${option.title}`,
      "",
      nextStepNote,
      `查看我的專案：${projectUrl}`,
    ].join("\n"),
  };
}

export default function ServiceOptions({ formData, isSubmitting, setIsSubmitting }) {
  const [selectedOption, setSelectedOption] = useState(formData.preferred_service || "");
  const [completedProject, setCompletedProject] = useState(null);
  const [error, setError] = useState("");

  const handleOptionSelect = async (option) => {
    if (isSubmitting) return;
    setSelectedOption(option.id);
    setError("");
    setIsSubmitting(true);
    try {
      const project = await ProjectRequirement.create({
        ...formData,
        completion_status: "需求已完成",
        service_option: option.id,
      });
      let notificationWarning = "";
      try {
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        const { subject, body } = buildRegistrationEmail({ option, project, origin });
        await SendEmail({
          to: formData.user_email,
          subject,
          body,
          from_name: "StyleMatch AI",
          project_id: project.project_id,
          case_code: project.case_code,
        });
      } catch (notificationError) {
        notificationWarning = notificationError.message || "案件已建立，但通知尚未送出。";
      }
      setCompletedProject({ ...project, notification_warning: notificationWarning });
    } catch (requestError) {
      setError(requestError.message || "需求登記失敗，請稍後再試。");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (completedProject) {
    const selectedService = options.find((option) => option.id === completedProject.service_option);
    const completionCopy = {
      ai_proposal: {
        title: "AI 規劃設計提案案件已建立",
        description: "下一步先進入單次方案付費頁；完成付款確認後，再到我的專案查看提案結果。",
      },
      platform_matching: {
        title: "專業設計師媒合需求已建立",
        description: "案件已進入 TWCID 媒合待處理；平台建立正式媒合後才會產生 TWCID 媒合識別碼。",
      },
      twcid_platform: {
        title: "TWCID 平台需求草稿已建立",
        description: "StyleMatch AI 已保存需求與案件代碼；前往 TWCID 後仍須完成會員確認及正式媒合或招標程序。",
      },
    }[completedProject.service_option];

    return (
      <Card className="border-emerald-200 bg-emerald-50 shadow-sm">
        <CardContent className="p-8 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
          <p className="mt-4 text-sm font-semibold text-emerald-800">{selectedService?.title}</p>
          <h2 className="mt-1 text-2xl font-bold text-stone-900">{completionCopy?.title || "需求已完成登記"}</h2>
          <p className="mt-2 text-stone-600">案件代碼：{completedProject.case_code}</p>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-stone-600">{completionCopy?.description}</p>
          {completedProject.notification_warning && (
            <Alert className="mt-5 border-amber-200 bg-amber-50 text-left text-amber-900">
              <AlertDescription>案件已成功建立；通知寄送待處理：{completedProject.notification_warning}</AlertDescription>
            </Alert>
          )}
          {completedProject.service_option === "ai_proposal" && (
            <IconTooltipButton
              asChild
              variant="default"
              size="icon"
              label="前往單次方案付費頁"
              className="mt-5 bg-stone-900 text-white hover:bg-stone-800"
            >
              <Link to={`${createPageUrl("PricingPlans")}?checkout=single&project=${completedProject.project_id}`}>
                <CreditCard className="h-4 w-4" />
              </Link>
            </IconTooltipButton>
          )}
          {completedProject.service_option === "platform_matching" && (
            <IconTooltipButton
              asChild
              variant="default"
              size="icon"
              label="查看媒合案件進度"
              className="mt-5 bg-stone-900 text-white hover:bg-stone-800"
            >
              <Link to={createPageUrl("MyProjects")}>
                <FolderKanban className="h-4 w-4" />
              </Link>
            </IconTooltipButton>
          )}
          {completedProject.service_option === "twcid_platform" && (
            <IconTooltipButton
              asChild
              variant="default"
              size="icon"
              label="前往 TWCID 平台"
              className="mt-5 bg-stone-900 text-white hover:bg-stone-800"
            >
              <a href="https://twcid.net" target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4" />
              </a>
            </IconTooltipButton>
          )}
          <div className="mt-4">
            <Link to={createPageUrl("MyProjects")} className="inline-flex items-center text-sm font-medium text-stone-600 hover:text-stone-950">
              查看我的專案<ArrowRight className="ml-1 h-4 w-4" />
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <section className="space-y-5">
      <div className="text-center">
        <p className="text-sm font-medium text-amber-700">需求填寫完成</p>
        <h2 className="mt-1 text-2xl font-bold text-stone-900">選擇三種後續方案之一</h2>
        <p className="mt-2 text-stone-600">以下方案說明只會在完成需求與預算分析後顯示。</p>
      </div>

      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

      <div className="grid gap-4 lg:grid-cols-3">
        {options.map((option) => {
          const isPreferred = formData.preferred_service === option.id;
          return (
          <Card key={option.id} className={`flex flex-col border-stone-200 shadow-sm ${option.highlighted || isPreferred ? "ring-2 ring-amber-400" : ""}`}>
            <CardHeader>
              <div className={`mb-3 flex h-11 w-11 items-center justify-center rounded-md ${option.highlighted ? "bg-amber-500 text-white" : "bg-stone-100 text-stone-700"}`}>
                <option.icon className="h-5 w-5" />
              </div>
              {isPreferred && <p className="text-xs font-semibold text-amber-700">風格測驗後預選</p>}
              <CardTitle className="text-lg">{option.title}</CardTitle>
              <p className="font-semibold text-amber-700">{option.price}</p>
              <p className="text-sm leading-6 text-stone-600">{option.description}</p>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col">
              <ul className="space-y-2">
                {option.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2 text-sm text-stone-700">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 flex-none text-emerald-600" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              <IconTooltipButton
                type="button"
                size="icon"
                className={`mt-6 w-full ${option.highlighted ? "bg-amber-500 text-white hover:bg-amber-600" : ""}`}
                variant={option.highlighted ? "default" : "outline"}
                disabled={isSubmitting}
                onClick={() => handleOptionSelect(option)}
                label={option.action}
                icon={
                  isSubmitting && selectedOption === option.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : option.id === "ai_proposal" ? (
                    <CreditCard className="h-4 w-4" />
                  ) : option.id === "twcid_platform" ? (
                    <ExternalLink className="h-4 w-4" />
                  ) : (
                    <UserCheck className="h-4 w-4" />
                  )
                }
              />
            </CardContent>
          </Card>
          );
        })}
      </div>
    </section>
  );
}
