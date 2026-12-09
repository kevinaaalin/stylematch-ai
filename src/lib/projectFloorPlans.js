export function projectFloorPlans(project) {
  if (!project) return [];
  const media = project.proposal_media?.space_photos || project.space_photos || {};
  const images = Array.isArray(media.floor_plan) ? media.floor_plan : [];
  const uploaded = Array.isArray(project.floor_plan_urls) ? project.floor_plan_urls : [];
  return [...new Set([...uploaded, project.floor_plan_url, ...images])].filter(isProjectFloorPlanSource);
}
export const isPdfFloorPlan = (url) => typeof url === "string" && /^data:application\/pdf;base64,/i.test(url);

export const isProjectFloorPlanSource = (url) => typeof url === "string"
  && (isPdfFloorPlan(url) || /^(https?:\/\/|data:image\/|blob:|\/(?!\/)|\.\/)/i.test(url));

export function appendProjectFloorPlan(project, source) {
  if (!isProjectFloorPlanSource(source) || /^blob:/i.test(source)) throw new Error("無法儲存此平面圖來源。");
  if (projectFloorPlans(project).includes(source)) return project;
  const existing = Array.isArray(project.floor_plan_urls) ? project.floor_plan_urls : [];
  return { ...project, floor_plan_urls: [source, ...existing] };
}
