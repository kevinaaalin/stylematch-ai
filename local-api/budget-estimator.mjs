const SPACE_COLORS = Object.freeze({
  living_room: "#3B5BDB",
  kitchen: "#F59E0B",
  master_bedroom: "#10B981",
  storage: "#A78BFA",
  other: "#CBD5E1",
});

function parseBudgetRangeTwd(budgetRange = "", squareFootage = 25) {
  const text = String(budgetRange || "").replace(/,/g, "");
  const matches = [...text.matchAll(/(\d+(?:\.\d+)?)\s*萬/g)].map((m) => Number(m[1]));
  if (matches.length >= 2) {
    return Math.round(((matches[0] + matches[1]) / 2) * 10000);
  }
  if (matches.length === 1) {
    const val = matches[0] * 10000;
    if (/以下|以內|under/i.test(text)) return Math.round(val * 0.85);
    if (/以上|up|over/i.test(text)) return Math.round(val * 1.15);
    return Math.round(val);
  }
  const numeric = Number(text);
  if (Number.isFinite(numeric) && numeric >= 100000) return Math.round(numeric);
  const ping = Math.max(8, Math.min(200, Number(squareFootage) || 25));
  return Math.round(ping * 80000);
}

function baseEngineeringShare(houseAge = "", houseType = "") {
  const age = String(houseAge || "");
  const type = String(houseType || "");
  if (/毛胚/.test(age) || /毛胚/.test(type)) return 0.62;
  if (/30年以上|30年|40/.test(age)) return 0.58;
  if (/15-30|15~30|20|中古/.test(age) || /透天|中古/.test(type)) return 0.50;
  if (/5-15|5~15|10/.test(age)) return 0.40;
  if (/新成屋|預售|0-5|5年以下|全新/.test(age)) return 0.30;
  return 0.45;
}

function gradeMultiplier(materialGrade = "") {
  const text = String(materialGrade || "");
  if (/頂級|奢華|精品|luxury/i.test(text)) return { factor: 1.25, label: "頂級／訂製" };
  if (/高|實木|進口|high/i.test(text)) return { factor: 1.12, label: "高級建材" };
  if (/經濟|實惠|基礎|basic|standard/i.test(text)) return { factor: 0.88, label: "經濟實用" };
  return { factor: 1.0, label: text || "中等級" };
}

function formatWan(twd) {
  const wan = twd / 10000;
  return wan >= 10 ? `NT$${Math.round(wan)}萬` : `NT$${wan.toFixed(1)}萬`;
}

export function estimateRenovationBudget(input = {}) {
  const ping = Math.max(5, Math.min(300, Number(input.square_footage) || 25));
  const rawTotal = parseBudgetRangeTwd(input.budget_range, ping);
  const grade = gradeMultiplier(input.material_grade);
  const estimatedTotal = Math.round(rawTotal * grade.factor);
  const engShare = baseEngineeringShare(input.house_age, input.house_type);
  const designShare = Number((1 - engShare).toFixed(2));
  const engTotal = Math.round(estimatedTotal * engShare);
  const designTotal = estimatedTotal - engTotal;

  const baseWeights = [
    { key: "masonry", name: "泥作工程", share: 0.24, color: "#78716c" },
    { key: "electrical_plumbing", name: "水電更新工程", share: 0.22, color: "#0ea5e9" },
    { key: "doors_windows", name: "門窗與防水工程", share: 0.16, color: "#0891b2" },
    { key: "kitchen_equipment", name: "廚具設備工程", share: 0.19, color: "#d97706" },
    { key: "bathroom", name: "衛浴設備工程", share: 0.19, color: "#14b8a6" },
  ];
  const spaceWeights = [
    { key: "living_room", name: "客廳公領域", share: 0.30, color: SPACE_COLORS.living_room },
    { key: "kitchen", name: "餐廳／廚房空間", share: 0.22, color: SPACE_COLORS.kitchen },
    { key: "master_bedroom", name: "主臥與私領域", share: 0.20, color: SPACE_COLORS.master_bedroom },
    { key: "storage", name: "木作／系統櫃收納", share: 0.16, color: SPACE_COLORS.storage },
    { key: "other", name: "燈光／軟裝／預備金", share: 0.12, color: SPACE_COLORS.other },
  ];

  const baseItems = baseWeights.map((item) => {
    const amountTwd = Math.round(engTotal * item.share);
    return {
      key: item.key,
      name: item.name,
      value: Math.round(engShare * item.share * 1000) / 10,
      amount_twd: amountTwd,
      amount: formatWan(amountTwd),
      color: item.color,
    };
  });

  const spaceItems = spaceWeights.map((item) => {
    const amountTwd = Math.round(designTotal * item.share);
    return {
      key: item.key,
      name: item.name,
      value: Math.round(designShare * item.share * 1000) / 10,
      amount_twd: amountTwd,
      amount: formatWan(amountTwd),
      color: item.color,
    };
  });

  // Top-level 5-slice chart summarizing key allocation buckets across whole budget
  const chartSpaces = spaceWeights.map((item) => {
    const shareOfTotal = Math.round(item.share * 1000) / 10;
    const amountTwd = Math.round(estimatedTotal * item.share);
    return {
      key: item.key,
      name: item.name,
      value: shareOfTotal,
      amount_twd: amountTwd,
      amount: formatWan(amountTwd),
      color: item.color,
    };
  });

  const perPingTwd = Math.round(estimatedTotal / ping);
  const notes = [
    `依屋齡（${input.house_age || "未指定"}）與屋型（${input.house_type || "住宅"}），建議先保留 ${Math.round(engShare * 100)}% 作為基礎工項安全墊。`,
    `平均單坪預算參考約 ${formatWan(perPingTwd)} / 坪（含設計規劃與基礎工項級距試算，依實地丈量後報價為準）。`,
    `建材等級設定為「${grade.label}」（係數 ${grade.factor.toFixed(2)}×）。`,
  ];

  return {
    schema_version: "StyleMatch.BudgetEstimate/1.0",
    advisory_only: true,
    inputs: {
      house_type: input.house_type || "大樓",
      house_age: input.house_age || "15-30年",
      square_footage: ping,
      room_layout: input.room_layout || "3房2廳2衛",
      material_grade: grade.label,
      budget_range: input.budget_range || `${Math.round(rawTotal / 10000)}萬`,
    },
    estimated_total_twd: estimatedTotal,
    estimated_total_formatted: formatWan(estimatedTotal),
    per_ping_twd: perPingTwd,
    per_ping_formatted: formatWan(perPingTwd),
    base_engineering_share: Math.round(engShare * 100),
    space_design_share: Math.round(designShare * 100),
    groups: [
      {
        group_key: "base_engineering",
        group_label: "基礎工程預算",
        subtotal_percent: Math.round(engShare * 100),
        amount_twd: engTotal,
        amount: formatWan(engTotal),
        items: baseItems,
      },
      {
        group_key: "space_design",
        group_label: "空間設計與系統收納預算",
        subtotal_percent: Math.round(designShare * 100),
        amount_twd: designTotal,
        amount: formatWan(designTotal),
        items: spaceItems,
      },
    ],
    spaces: chartSpaces,
    advisory_notes: notes,
  };
}
