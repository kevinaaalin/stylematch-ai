import { STYLE_CATALOG, getStyleById } from "../../data/styleCatalog.js";
import { isPdfMediaUrl, normalizeImageSourceMediaUrls } from "../../lib/floorPlanMedia.js";
import { projectClaimSnapshot } from "../../lib/structuredSpaceApi.js";

export const AI_TASK_SESSION_KEY = "stylematch_ai_current_task_v1";
export const TRIAL_HISTORY_STORAGE_KEY = "stylematch_trial_renders";

// Fallbacks only; UI reads server /api/v1/points/pricing via useAuth().pointsPricing.
export const IMAGE_GENERATION_COST = 10;
export const PANORAMA_GENERATION_COST = 15;
export const DIRECTION_FILL_COST_PER_IMAGE = 10;

export const DEFAULT_REQUIREMENTS = "自然採光、動線清楚、材質一致，保留實際住宅尺度。";
export const DEFAULT_HEIGHT_NOTES = "FH 280 cm；如有樑位請依平面圖 BH／UBH 標示。";
export const DEFAULT_VIEWPOINT = "空間中央，視線高度 150 cm";
export const DEFAULT_ROOM_SIZE = { length: "5.2", width: "4.0", clearHeight: "2.8" };
export const EMPTY_PANORAMA_SOURCES = { front: "", right: "", back: "", left: "", ceiling: "", floor: "" };

export const stylePresets = STYLE_CATALOG.map(({ name }) => name);
export const roomPresets = [
  "客廳",
  "餐廳",
  "客餐廳（開放式）",
  "主臥室",
  "次臥室",
  "書房",
  "廚房",
  "衛浴",
  "辦公室",
  "商業空間",
  "接待／門市",
  "其他",
];
export const inputTypeOptions = [
  "空間實景照片",
  "3D 設計圖／場景",
  "手繪草圖",
  "平面配置圖",
  "無圖片，純文字生成",
];
export const creativeModeOptions = [
  "維持格局與主要物件",
  "保留格局，重新設計家具與材質",
  "保留主要物件，調整風格與照明",
  "自由創意重新設計",
];
export const lightingOptions = [
  "自然光",
  "自然光＋室內燈具",
  "明亮均勻照明",
  "溫暖情境照明",
  "商業展示照明",
  "維持原圖光線",
];
export const materialOptions = [
  "不指定",
  "自然木質",
  "石材與金屬",
  "清水模與灰泥",
  "玻璃與霧面金屬",
  "織品與藤編",
  "維持原圖材質",
];
export const colorOptions = [
  "不指定",
  "米白與暖灰",
  "大地色系",
  "黑白灰",
  "自然木色",
  "低飽和莫蘭迪",
  "品牌識別色",
  "維持原圖色彩",
];

export const STYLE_PROMPT_CHIPS = [
  { short: "✨ 溫潤木質", full: "溫潤木質自然採光" },
  { short: "🏛️ 現代奢石", full: "現代奢石金屬收邊" },
  { short: "🌿 簡約通透", full: "簡約開放通透動線" },
  { short: "🎨 工業鐵件", full: "個性工業復古鐵件" },
  { short: "🪵 日式侘寂", full: "日式侘寂靜謐留白" },
  { short: "🛋️ 輕奢軟裝", full: "輕奢軟裝精緻收納" },
];

export const panoramaCaptureDirections = [
  { id: "front", label: "前方 0°", yaw: 0 },
  { id: "right", label: "右方 90°", yaw: 90 },
  { id: "back", label: "後方 180°", yaw: 180 },
  { id: "left", label: "左方 270°", yaw: 270 },
];

export const panoramaPolarDirections = [
  { id: "ceiling", label: "天花板（上 / Zenith，選填推薦）", pitch: 90, yaw: 0 },
  { id: "floor", label: "地板（下 / Nadir，選填推薦）", pitch: -90, yaw: 0 },
];

export const roomMediaKeys = {
  客廳: ["living_room"],
  餐廳: ["dining_room"],
  "客餐廳（開放式）": ["living_room", "dining_room"],
  主臥室: ["master_bedroom"],
  次臥室: ["bedroom1", "bedroom2"],
  書房: ["study_room", "study"],
  廚房: ["kitchen"],
  衛浴: ["bathroom"],
  辦公室: ["office"],
  商業空間: ["commercial_space"],
  "接待／門市": ["reception", "commercial_space"],
  其他: [],
};

export const roomStyleOffsets = {
  客廳: 0,
  餐廳: 1,
  "客餐廳（開放式）": 0,
  主臥室: 2,
  次臥室: 3,
  書房: 4,
  廚房: 5,
  衛浴: 6,
  辦公室: 1,
  商業空間: 5,
  "接待／門市": 0,
  其他: 7,
};

/** Classify the active UI configuration across the 5 AI generation modes. */
export function resolveAiModeSummary({ mode, inputType, stagingActive = false }) {
  if (mode === "panorama") {
    return { id: "panorama", label: "單一空間 360°", outputSpec: "1536×768 2:1 預覽", pricingKey: "ai_panorama_360" };
  }
  if (inputType === "無圖片，純文字生成") {
    return { id: "txt2img", label: "純文字文生圖", outputSpec: "1024 × 1024 (vgpumcp SDXL)", pricingKey: "ai_txt2img" };
  }
  if (stagingActive) {
    return { id: "inpaint", label: "軟裝擺設遮罩重繪", outputSpec: "1024 × 768 (標準 L4 格式)", pricingKey: "ai_staging" };
  }
  if (inputType === "平面配置圖") {
    return { id: "floorplan", label: "平面配置圖參考", outputSpec: "1024 × 768 (標準 L4 格式)", pricingKey: "ai_restyle" };
  }
  return { id: "img2img", label: "空間創意彩現", outputSpec: "1024 × 768 (標準 L4 格式)", pricingKey: "ai_restyle" };
}

/** Build the default trial prompt string for a given style and room label. */
export function buildDefaultTrialPrompt(style, space) {
  return `${style}風格${space}，自然採光、動線清楚、開闊格局與溫潤質感`;
}

/** Resolve the full prompt string combining trial prompt, requirements, lighting, material, and color palette. */
export function buildResolvedPrompt({
  trialPrompt,
  style,
  space,
  requirements,
  lighting,
  material,
  colorPalette,
}) {
  const parts = [];
  const promptText = trialPrompt?.trim();
  parts.push(promptText || `${style}風格${space}`);

  const reqText = requirements?.trim();
  if (reqText && reqText !== DEFAULT_REQUIREMENTS && !parts.some((p) => p.includes(reqText))) {
    parts.push(`需求：${reqText}`);
  }
  if (lighting && lighting !== "不指定" && lighting !== "維持原圖光線" && !parts.some((p) => p.includes(lighting))) {
    parts.push(`照明：${lighting}`);
  }
  if (material && material !== "不指定" && material !== "維持原圖材質" && !parts.some((p) => p.includes(material))) {
    parts.push(`材質：${material}`);
  }
  if (colorPalette && colorPalette !== "不指定" && colorPalette !== "維持原圖色彩" && !parts.some((p) => p.includes(colorPalette))) {
    parts.push(`色系：${colorPalette}`);
  }
  return parts.join("；");
}

/** Select room-appropriate proposal reference images from project media or fallback style catalog images. */
export function proposalImagesFor(project, room, styleKey, fallbackLibrary = []) {
  if (!project) return [];
  const roomKeys = roomMediaKeys[room] || [];
  const proposalSpaces =
    project.design_proposal?.spaces ||
    project.proposal_media?.design_proposal ||
    project.proposal_images_by_room ||
    {};
  const directRoomImages = roomKeys
    .flatMap((key) => proposalSpaces[key]?.images || proposalSpaces[key] || [])
    .filter(Boolean);
  if (directRoomImages.length) return [...new Set(directRoomImages)].slice(0, 6);

  const generated = project.proposal_images || project.generated_images || project.design_images || [];
  const offset = roomStyleOffsets[room] ?? 0;
  const count = room === "客餐廳（開放式）" ? 4 : 3;
  if (generated.length) {
    const start = offset % generated.length;
    return Array.from({ length: Math.min(count, generated.length) }, (_, idx) => generated[(start + idx) % generated.length]).filter(Boolean);
  }
  if (!fallbackLibrary.length) return [];
  const candidates = fallbackLibrary.filter((image) => image.style?.includes(styleKey));
  const library = candidates.length ? candidates : fallbackLibrary;
  const start = offset % library.length;
  return Array.from({ length: Math.min(count, library.length) }, (_, idx) => library[(start + idx) % library.length]?.src).filter(Boolean);
}

/** Collect project floor plan (excluding PDFs for GPU image tasks), space photos, and reference URLs. */
export function collectProjectMedia(project, room, proposalImages) {
  if (!project) return { floorPlan: "", excludedPdfFloorPlan: false, roomImages: [], referenceImages: [], all: [] };
  const media = project.proposal_media || {};
  const spacePhotos = media.space_photos || project.space_photos || {};
  const roomImages = (roomMediaKeys[room] || []).flatMap((key) => spacePhotos[key] || []).filter(Boolean);
  const rawFloorPlan = spacePhotos.floor_plan?.[0] || project.floor_plan_url || "";
  const excludedPdfFloorPlan = isPdfMediaUrl(rawFloorPlan);
  const floorPlan = excludedPdfFloorPlan ? "" : rawFloorPlan;
  const referenceImages = [...new Set((proposalImages || []).filter(Boolean))];
  return {
    floorPlan,
    excludedPdfFloorPlan,
    roomImages,
    referenceImages,
    all: normalizeImageSourceMediaUrls([floorPlan, ...roomImages, ...referenceImages]),
  };
}

/** Format a project's design constraints into the default requirements text. */
export function projectRequirements(project) {
  if (!project) return DEFAULT_REQUIREMENTS;
  return (
    [
      project.atmosphere_description,
      project.special_requirements,
      project.room_layout && `格局：${project.room_layout}`,
      project.material_grade && `材質等級：${project.material_grade}`,
      project.budget_range && `預算範圍：${project.budget_range}`,
    ]
      .filter(Boolean)
      .join("；") || DEFAULT_REQUIREMENTS
  );
}

/** Build the `/api/v1/ai/image-tasks` payload for pure text-to-image (`txt2img`) generation. */
export function buildTxt2ImgTaskPayload({
  resolvedPrompt,
  trialNegativePrompt,
  style,
  space,
  selectedProject,
  projectId,
}) {
  const selectedStyleProfile = getStyleById(style);
  return {
    prompt: resolvedPrompt,
    negative_prompt: trialNegativePrompt?.trim() || selectedStyleProfile.negative_prompt,
    style_id: selectedStyleProfile.id,
    style_catalog_version: "stylematch.style-catalog.v1",
    stylematch_project_id: selectedProject?.stylematch_project_id || projectId || null,
    case_code: selectedProject?.case_code || null,
    project: projectClaimSnapshot(selectedProject),
    width: 1024,
    height: 1024,
    output_type: "perspective_draft",
    proposal_scope: "stylematch_pre_match_concept",
    source_media_urls: [],
    source_media_count: 0,
    operation: {
      input_type: "無圖片，純文字生成",
      space,
      style,
    },
  };
}

/** Build the `/api/v1/ai/image-tasks` payload for panorama (360° / direction completion) or project image generation. */
export function buildPanoramaOrImageTaskPayload({
  mode,
  completeDirections = false,
  space,
  style,
  roomSize,
  heightNotes,
  viewpoint,
  inputType,
  creativeMode,
  lighting,
  material,
  colorPalette,
  requirements,
  selectedProject,
  projectId,
  sourceRevisionId,
  sourceImage,
  selectedPhoto,
  panoramaSources,
  pano360Mode = "pitch_locked_4dir",
  captureConfirmed,
  directionSet,
  directionReviewed,
  importedMedia,
  floorPlan,
}) {
  const panorama = mode === "panorama";
  const panoramaSourceEntries = panoramaCaptureDirections.map((direction) => ({
    ...direction,
    media_url: panoramaSources[direction.id],
  }));
  const polarSourceEntries = panoramaPolarDirections
    .filter((direction) => Boolean(panoramaSources[direction.id]))
    .map((direction) => ({
      ...direction,
      media_url: panoramaSources[direction.id],
    }));
  const hasCeilingAndFloor = Boolean(panoramaSources?.ceiling && panoramaSources?.floor);
  const resolvedPano360Mode = hasCeilingAndFloor
    ? "full_6dir_stitch"
    : pano360Mode === "ai_polar_4dir"
      ? "ai_polar_4dir"
      : "pitch_locked_4dir";
  const allOrderedPanoramaEntries = completeDirections
    ? panoramaSourceEntries.filter((entry) => entry.media_url)
    : [...panoramaSourceEntries, ...polarSourceEntries];
  const hasPanoramaSources = panoramaSourceEntries.some((entry) => entry.media_url);
  const openPlanNote =
    space === "客餐廳（開放式）"
      ? "The living and dining zones are one continuous open-plan room. Preserve a single shared ceiling, floor, wall openings, circulation axis and coherent furniture scale across both zones."
      : "";
  const geometry = `${roomSize.length}m x ${roomSize.width}m, clear height ${roomSize.clearHeight}m. ${heightNotes}`;
  const controlledDesign = `Input type: ${inputType}. Creative mode: ${creativeMode}. Lighting: ${lighting}. Material: ${material}. Color palette: ${colorPalette}.`;
  const selectedStyleProfile = getStyleById(style);
  const styleDirection = `${selectedStyleProfile.prompt}. Preferred palette: ${selectedStyleProfile.palette.join(", ")}. Preferred materials: ${selectedStyleProfile.materials.join(", ")}.`;

  const basePrompt = panorama
    ? `Create one seamless 360-degree equirectangular panorama of one ${space}, ${style} interior from four ordered source photos: front 0 degrees, right 90 degrees, back 180 degrees, and left 270 degrees. Calibrate the shared camera center and horizon before perspective-to-ERP projection; stitch geometry first, then fill only missing ceiling or floor regions and inpaint seams. ${styleDirection} ${openPlanNote} ${controlledDesign} Room geometry: ${geometry}. Camera: ${viewpoint}. ${requirements}. Preserve wall openings, furniture identity, scale, material and lighting consistency around the entire room. Photorealistic architectural visualization, exact 2:1 projection, no people, no text, no duplicated furniture, seamless left and right edges.`
    : `Professional interior design visualization of a ${space}, ${style} style. ${styleDirection} ${openPlanNote} ${controlledDesign} ${requirements}. Room geometry: ${geometry}. Photorealistic, practical layout, coherent lighting, wide angle, no people.`;

  const prompt = completeDirections
    ? hasPanoramaSources
      ? `${basePrompt} Some directions are unknown. Infer missing views only inside the masked region of the same room. One fixed camera center, shared wall layout, consistent materials and lighting. Unknown regions are an AI design hypothesis, not a measured reconstruction.`
      : `Create one seamless full-sphere 360-degree equirectangular 2:1 concept panorama of a single ${space}. No site photos exist; all geometry is hypothetical. ${styleDirection} ${openPlanNote} ${controlledDesign} Requested room dimensions: ${geometry}. ${requirements}. One shared camera center and level horizon, continuous floor and ceiling, coherent furniture and lighting, seamless wrap boundary, not an ordinary perspective photograph.`
    : basePrompt;

  const sourceMediaUrls = normalizeImageSourceMediaUrls(
    panorama
      ? [...panoramaSourceEntries, ...polarSourceEntries].map((entry) => entry.media_url)
      : selectedPhoto
        ? [selectedPhoto.url]
        : [sourceImage, ...(importedMedia?.referenceImages || []), floorPlan, ...(importedMedia?.all || [])],
  );

  return {
    prompt,
    negative_prompt: selectedStyleProfile.negative_prompt,
    style_id: selectedStyleProfile.id,
    style_catalog_version: "stylematch.style-catalog.v1",
    stylematch_project_id: selectedProject?.stylematch_project_id || projectId || null,
    case_code: selectedProject?.case_code || null,
    project: projectClaimSnapshot(selectedProject),
    width: panorama ? 1536 : 1024,
    height: 768,
    output_type: panorama ? "equirectangular_2_1" : "perspective_draft",
    proposal_scope: "stylematch_pre_match_concept",
    operation: {
      parent_asset_id: panorama ? null : sourceRevisionId || null,
      source_image_url: panorama ? null : sourceImage || null,
      space,
      ...(!panorama ? { creative_mode: creativeMode } : {}),
      ...(selectedPhoto && !panorama
        ? { source_photo_room: selectedPhoto.room, source_photo_number: selectedPhoto.index + 1 }
        : {}),
      ...(panorama
        ? {
            direction_completion: completeDirections,
            derived_direction_task_id: !completeDirections ? directionSet?.task_id || null : null,
            direction_review_confirmed: !completeDirections && directionReviewed,
          }
        : {}),
    },
    room: space,
    room_geometry: { ...roomSize, height_notes: heightNotes },
    viewpoint,
    source_media_urls: sourceMediaUrls,
    source_media_count: sourceMediaUrls.length,
    source_content: {
      atmosphere_description: selectedProject?.atmosphere_description || null,
      special_requirements: selectedProject?.special_requirements || null,
      room_layout: selectedProject?.room_layout || null,
      material_grade: selectedProject?.material_grade || null,
      primary_style: selectedProject?.primary_style || null,
      input_type: inputType,
      creative_mode: creativeMode,
      lighting,
      material,
      color_palette: colorPalette,
      panorama_capture: panorama
        ? {
            input_mode: completeDirections
              ? hasPanoramaSources
                ? "partial_direction_completion"
                : "concept_direction_completion"
              : hasCeilingAndFloor
                ? "six_direction_photos"
                : "four_direction_photos",
            pano360_mode: resolvedPano360Mode,
            ceiling_image: !completeDirections && panoramaSources?.ceiling ? panoramaSources.ceiling : null,
            floor_image: !completeDirections && panoramaSources?.floor ? panoramaSources.floor : null,
            concept_only_confirmed: completeDirections && !hasPanoramaSources && captureConfirmed,
            ordered_sources: allOrderedPanoramaEntries,
            shared_center_confirmed: captureConfirmed,
            horizontal_fov_degrees: 100,
            processing_order: [
              "camera_calibration",
              "perspective_to_equirectangular_projection",
              "four_direction_stitching",
              "missing_area_fill",
              "seam_inpainting",
            ],
            output_projection: "equirectangular_2_1",
          }
        : null,
    },
    ...(panorama && !completeDirections ? { pano360_mode: resolvedPano360Mode } : {}),
  };
}

/** Merge a newly created trial render entry into the capped (20-item) local history list. */
export function mergeTrialHistory(history, item) {
  const list = Array.isArray(history) ? history : [];
  return [item, ...list.filter((entry) => entry.render_id !== item.render_id)].slice(0, 20);
}

/** Update the status of a matching render ID inside the trial render history list. */
export function updateTrialHistoryStatus(history, renderId, status) {
  return (Array.isArray(history) ? history : []).map((entry) =>
    entry.render_id === renderId ? { ...entry, status } : entry,
  );
}

/** Format a human-readable engine label from `/api/v1/ai/health`. */
export function getProviderLabel(health) {
  if (health?.adapter === "vgpumcp" && health?.vgpumcp?.configured) return "vGPUMCP L4 GPU";
  if (health?.cloud_image?.configured) return "Google Gemini AI";
  return "ComfyUI / AI 算圖引擎";
}
