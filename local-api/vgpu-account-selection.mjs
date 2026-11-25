// Thin Strangler-Fig compatibility shim -> A41/A44 (`modules/vgpu-gateway/`).
export {
  DEFAULT_VGPU_ACCOUNT_PRIORITY,
  BLOCKED_VGPU_ACCOUNT_LABELS,
  DEFAULT_CANONICAL_ACCOUNT_IDS,
  labelForAccountId,
  MAX_ACCOUNTS_PER_JOB_ENV,
  DEFAULT_MAX_ACCOUNTS_PER_JOB,
  MAX_ACCOUNTS_PER_JOB_LIMIT,
  STARTUP_ACCOUNT_ERROR_CODES,
  resolveMaxAccountsPerJob,
  normalizeAccountPriority,
  selectJobAccounts,
  partitionAccountGroups,
  accountGroupKey,
  parseAccountGroupKey,
  accountArgv,
  parseStartupAccountFailure,
} from "./modules/vgpu-gateway/account-token-pool.mjs";

export {
  pickRotationInfo,
  OK_VGPU_JOB_OUTCOMES,
  FAILED_VGPU_JOB_OUTCOMES,
  TERMINAL_VGPU_JOB_OUTCOMES,
  UNDECIDED_VGPU_STATUS_CODES,
  isIndeterminateVgpuStatus,
  interpretVideoJobStatus,
} from "./modules/vgpu-gateway/receipt-normalizer.mjs";
