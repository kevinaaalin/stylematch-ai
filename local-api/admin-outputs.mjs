// Thin compatibility re-export shim -> A6 (`modules/outputs/outputs-facade.mjs`).
export {
  ADMIN_OUTPUTS_DEFAULT_LIMIT,
  ADMIN_OUTPUTS_MAX_LIMIT,
  ADMIN_THUMB_MAX_CONCURRENCY,
  ADMIN_THUMB_MAX_DIM,
  ADMIN_THUMB_QUALITY,
  STATUS_GROUPS,
  createAdminOutputs,
  decodeCursor,
  encodeCursor,
  formatGpuHardware,
  serializeImageTaskOutput,
  serializeRenderOutput,
  statusGroup,
  warmAdminOutputThumbs,
} from "./modules/outputs/outputs-facade.mjs";
