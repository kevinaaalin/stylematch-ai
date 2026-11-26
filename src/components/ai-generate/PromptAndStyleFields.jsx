import React from "react";
import { Link } from "react-router-dom";
import { AlertCircle, SlidersHorizontal } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createPageUrl } from "@/utils";
import {
  STYLE_PROMPT_CHIPS,
  buildDefaultTrialPrompt,
  colorOptions,
  creativeModeOptions,
  inputTypeOptions,
  lightingOptions,
  materialOptions,
  stylePresets,
} from "./aiGeneratePresets";

/**
 * Style/lighting/material/color selector grid, floorplan guardrail notice,
 * quick prompt chips, requirements textarea, and advanced GPU parameters accordion.
 */
export function PromptAndStyleFields({
  mode = "image",
  space = "",
  style = "",
  inputType = "",
  creativeMode = "",
  lighting = "",
  material = "",
  colorPalette = "",
  requirements = "",
  trialPrompt = "",
  trialNegativePrompt = "",
  trialBusy = false,
  isTextOnlyMode = false,
  onInputTypeChange,
  onCreativeModeChange,
  onStyleChange,
  onLightingChange,
  onMaterialChange,
  onColorPaletteChange,
  onRequirementsChange,
  onTrialPromptChange,
  onTrialNegativePromptChange,
}) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <div>
          <label className="mb-2 block text-sm font-medium">輸入類型</label>
          <select
            className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm"
            value={inputType}
            onChange={(event) => onInputTypeChange?.(event.target.value)}
          >
            {inputTypeOptions.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-2 block text-sm font-medium">創意模式</label>
          <select
            className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm"
            value={creativeMode}
            onChange={(event) => onCreativeModeChange?.(event.target.value)}
          >
            {creativeModeOptions.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-2 block text-sm font-medium">風格分類</label>
          <select
            className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm"
            value={style}
            onChange={(event) => onStyleChange?.(event.target.value)}
          >
            {stylePresets.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-2 block text-sm font-medium">照明選項</label>
          <select
            className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm"
            value={lighting}
            onChange={(event) => onLightingChange?.(event.target.value)}
          >
            {lightingOptions.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-2 block text-sm font-medium">材質（選填）</label>
          <select
            className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm"
            value={material}
            onChange={(event) => onMaterialChange?.(event.target.value)}
          >
            {materialOptions.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-2 block text-sm font-medium">顏色（選填）</label>
          <select
            className="h-10 w-full rounded-md border border-stone-300 bg-white px-3 text-sm"
            value={colorPalette}
            onChange={(event) => onColorPaletteChange?.(event.target.value)}
          >
            {colorOptions.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </div>
      </div>

      {mode === "image" && (
        <p
          className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
          data-testid="floorplan-guardrail"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            上傳的是 2D 平面圖？請改用
            <Link to={createPageUrl("FloorPlanVisualizer")} className="mx-0.5 font-semibold underline">
              〈平面圖轉 3D 彩現〉
            </Link>
          </span>
        </p>
      )}

      {mode === "image" && (
        <div className="space-y-2">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-semibold text-stone-700">材質與光影膠囊 (點選免打字)</label>
              <button
                type="button"
                onClick={() => onTrialPromptChange?.(buildDefaultTrialPrompt(style, space))}
                className="text-[11px] text-amber-700 hover:underline"
              >
                重設建議
              </button>
            </div>
            <div className="mb-1.5 grid grid-cols-3 gap-1">
              {STYLE_PROMPT_CHIPS.map((chip) => (
                <button
                  key={chip.short}
                  type="button"
                  onClick={() => onTrialPromptChange?.(`${style}風格${space}，${chip.full}，俐落家具配置`)}
                  className="rounded-full bg-stone-100 hover:bg-amber-100 hover:text-amber-900 border border-stone-200 px-1.5 py-1 text-[11px] font-medium text-stone-700 transition whitespace-nowrap text-center"
                >
                  {chip.short}
                </button>
              ))}
            </div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">AI 風格提示詞 (Prompt)</label>
            <Input
              id="input-trial-prompt"
              className="h-8 w-full text-xs font-mono"
              value={trialPrompt}
              disabled={trialBusy}
              onChange={(e) => onTrialPromptChange?.(e.target.value)}
              placeholder="點選上方膠囊或自訂描述..."
            />
          </div>
        </div>
      )}

      <div>
        <label className="mb-2 block text-sm font-medium">設計需求（補充說明）</label>
        <Textarea
          rows={4}
          maxLength={2000}
          placeholder="描述下拉選單無法涵蓋的細節，例如必須保留的物件、收納、動線或品牌需求。"
          value={requirements}
          onChange={(event) => onRequirementsChange?.(event.target.value)}
        />
        <p className="mt-1 text-right text-xs text-stone-500">{requirements.length}/2000</p>
      </div>

      {mode === "image" && (
        <details
          id="advanced-gpu-accordion"
          className="rounded-lg border border-stone-200 bg-stone-50/70 p-2.5 text-xs transition"
        >
          <summary className="cursor-pointer font-semibold text-stone-700 select-none flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-amber-600" />
              進階運算參數 (負向提示詞、尺寸規格與取樣細節)
            </span>
            <span className="text-[10px] text-stone-500 font-normal">點擊展開</span>
          </summary>
          <div className="mt-2 space-y-2 pt-2 border-t border-stone-200">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-stone-700">
                負向提示詞 (negative_prompt)
              </label>
              <Input
                id="input-negative-prompt"
                className="h-8 w-full text-xs font-mono"
                value={trialNegativePrompt}
                disabled={trialBusy}
                onChange={(e) => onTrialNegativePromptChange?.(e.target.value)}
                placeholder="例如：雜亂、昏暗、變形、畸形家具、低解析度、過曝..."
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-0.5 block text-[10px] text-stone-600">輸出規格 (解析度)</label>
                <div className="rounded border border-stone-200 bg-white px-2 py-1 text-[11px] font-mono text-stone-700">
                  {isTextOnlyMode ? "1024 × 1024 (vgpumcp SDXL)" : "1024 × 768 (標準 L4 格式)"}
                </div>
              </div>
              <div>
                <label className="mb-0.5 block text-[10px] text-stone-600">GPU 取樣器規格</label>
                <div className="rounded border border-stone-200 bg-white px-2 py-1 text-[11px] font-mono text-stone-700">
                  DPM++ 2M Karras (30 steps)
                </div>
              </div>
            </div>
          </div>
        </details>
      )}
    </>
  );
}
