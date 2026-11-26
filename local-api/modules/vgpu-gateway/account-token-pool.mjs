import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { providerError } from "./receipt-normalizer.mjs";

export const DEFAULT_VGPU_ACCOUNT_PRIORITY = Object.freeze([
  "kinmencabin",
  "braworm",
  "bigdatadog",
  "fraworm",
  "jewery-101",
  "buyao2014",
  "raw.sob.com.tw",
  "yeatsluo",
]);

export const DEFAULT_TXT2IMG_ACCOUNT_PRIORITY = DEFAULT_VGPU_ACCOUNT_PRIORITY;
export const BLOCKED_VGPU_ACCOUNT_LABELS = new Set(["miatlab.api"]);
export const BLOCKED_ACCOUNTS = BLOCKED_VGPU_ACCOUNT_LABELS;
export const BLOCKED_VGPU_ACCOUNTS = BLOCKED_VGPU_ACCOUNT_LABELS;

// Canonical vgpumcp account ids: sha256("https://accounts.google.com\n" + Google subject).
export const DEFAULT_CANONICAL_ACCOUNT_IDS = Object.freeze({
  kinmencabin: "8046c41ea0829fe5e26333c7f8bbc163d27cdfd12827a1799d7fa7e2e284b1f3",
  braworm: "680d5a072d270f80751e6b5f6ac2808450b0b6b6f05c0dadf355d8dad32cb0d0",
  bigdatadog: "bafdc89819d5cf708be3718bdbc85f3d06817ca138cb4bc5dc2a717dd2c7d007",
  fraworm: "9c95f43294ffed5b7beba4dc01b6b7cb9d20e0d3cf5e8203a7f147dec4dfda1d",
  "jewery-101": "a1ff530baf44b87bd632c5aea57a1663e784389e36de6d0b991cd3e4f75e3a82",
  buyao2014: "050039ee22d22544a3e69caca702e4f03523f909dbf98917ccc23fe57c31e83c",
  "raw.sob.com.tw": "40a197a403266eacc410040cc8c48fb433c199a17f445e57489ea2db736e0534",
  yeatsluo: "766ca0e6704451857e856cd6e09dfdb92a66449831179d0ee16dc44cb0de1cbf",
});

export const MAX_ACCOUNTS_PER_JOB_ENV = "STYLEMATCH_VGPU_MAX_ACCOUNTS_PER_JOB";
export const DEFAULT_MAX_ACCOUNTS_PER_JOB = 8;
export const MAX_ACCOUNTS_PER_JOB_LIMIT = 16;

export const DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS = 900; // 15 min (>= vgpumcp 600s warm shutdown margin)
export const WARM_RENEW_TOKEN_REFRESH_MARGIN_SECONDS = 1500; // 25 min so warmRenew advances token_expires_at

export const STARTUP_ACCOUNT_ERROR_CODES = new Set([
  "VGPU_CLIENT_ACCOUNT_UNKNOWN",
  "VGPU_CLIENT_CREDENTIAL_UNREADABLE",
  "VGPU_CLIENT_CREDENTIAL_EXPOSED",
  "VGPU_CLIENT_CREDENTIAL_UNSUPPORTED",
  "VGPU_CLIENT_REFRESH_FAILED",
  "VGPU_CLIENT_IDENTITY_FAILED",
]);

export const CREDENTIAL_INVALIDATION_CODES = new Set([
  "VMCP_CREDENTIALS_EXPIRED",
  "VMCP_OAUTH_REFRESH_FAILED",
]);

export const PRE_S1_FAILOVER_CODES = new Set([
  "VMCP_ACCOUNT_MONTHLY_CAP_EXCEEDED",
  "VMCP_ACCOUNT_COOLDOWN_ACTIVE",
  "VMCP_ACCOUNT_COOLDOWN",
  "VMCP_ACCOUNT_QUOTA_EXCEEDED",
  "VMCP_ACCOUNT_UNAVAILABLE",
  "VMCP_ACCOUNT_DISABLED",
  "VMCP_CREDENTIALS_EXPIRED",
  "VMCP_OAUTH_REFRESH_FAILED",
  "VMCP_QUOTA_EXCEEDED",
]);

export const VIDEOMCP_PRE_S1_FAILOVER_CODES = new Set([
  "VMCP_INSUFFICIENT_CREDITS",
  "VMCP_ACCOUNT_COOLDOWN_ACTIVE",
  "VMCP_ACCOUNT_COOLDOWN",
  "VMCP_CREDENTIAL_EXPIRED",
  "VMCP_CREDENTIAL_INVALID",
  "VMCP_OAUTH_REFRESH_FAILED",
  "VMCP_ACCOUNT_NOT_AUTHORIZED",
  "VMCP_ACCOUNT_UNKNOWN",
  "VGPU_CLIENT_ACCOUNT_NOT_FOUND",
]);

export const NON_RETRYABLE_INPUT_CODES = new Set([
  "VMCP_PROMPT_UNSAFE",
  "VGPUMCP_INVALID_CLIPS",
  "VGPUMCP_INVALID_RENDER_PARAMS",
  "VGPUMCP_PROMPT_REQUIRED",
  "VGPUMCP_SOURCE_IMAGES_UNSUPPORTED",
  "VGPUMCP_PANORAMA_UNSUPPORTED",
]);

const HEX64_RE = /^[a-f0-9]{64}$/u;
const GOOGLE_ISSUER = "https://accounts.google.com";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

function parseIdOverride(raw) {
  if (!raw) return {};
  if (typeof raw === "object" && !Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function accountIdFallback(accountName) {
  return createHash("sha256").update(String(accountName)).digest("hex");
}

export function resolveCanonicalAccountId(
  accountName,
  explicitAccountId = null,
  accountIdsOverride = process.env.VGPU_TXT2IMG_ACCOUNT_IDS_JSON,
) {
  const direct = typeof explicitAccountId === "string" ? explicitAccountId.trim().toLowerCase() : "";
  if (HEX64_RE.test(direct)) return direct;

  const key = String(accountName || "").trim();
  const normalizedKey = key.toLowerCase();
  const lookupMap = (map) => {
    if (!map || typeof map !== "object") return null;
    let candidate = map[key] ?? map[normalizedKey];
    if (candidate === undefined) {
      for (const [entryKey, entryVal] of Object.entries(map)) {
        if (String(entryKey).trim().toLowerCase() === normalizedKey) {
          candidate = entryVal;
          break;
        }
      }
    }
    const normalized = typeof candidate === "string" ? candidate.trim().toLowerCase() : "";
    return HEX64_RE.test(normalized) ? normalized : null;
  };

  return (
    lookupMap(parseIdOverride(accountIdsOverride)) ||
    lookupMap(DEFAULT_CANONICAL_ACCOUNT_IDS) ||
    accountIdFallback(accountName)
  );
}

/** Maps a 64-hex account_id from a receipt back to the supplied label that owns it (null when unknown). */
export function labelForAccountId(accountId, labels = [], idsOverride = process.env.VGPU_TXT2IMG_ACCOUNT_IDS_JSON) {
  const id = String(accountId || "").trim().toLowerCase();
  if (!HEX64_RE.test(id)) return null;
  const map = { ...DEFAULT_CANONICAL_ACCOUNT_IDS, ...parseIdOverride(idsOverride) };
  for (const label of labels) {
    const entry = Object.entries(map).find(([key]) => key.toLowerCase() === String(label).toLowerCase());
    if (entry && String(entry[1]).toLowerCase() === id) return label;
  }
  return null;
}

export function resolveMaxAccountsPerJob(raw = process.env[MAX_ACCOUNTS_PER_JOB_ENV]) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return DEFAULT_MAX_ACCOUNTS_PER_JOB;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) return DEFAULT_MAX_ACCOUNTS_PER_JOB;
  return Math.min(MAX_ACCOUNTS_PER_JOB_LIMIT, parsed);
}

/** Ordered, de-duplicated, blocked-label-free account list from a comma list (falls back to the default priority). */
export function normalizeAccountPriority(raw, fallback = DEFAULT_VGPU_ACCOUNT_PRIORITY) {
  const input = Array.isArray(raw)
    ? raw
    : typeof raw === "string" && raw.trim()
      ? raw.split(",")
      : [...fallback];
  const seen = new Set();
  const out = [];
  for (const item of input) {
    const name = String(item || "").trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (BLOCKED_VGPU_ACCOUNT_LABELS.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

export function parseAccountPriority(raw = process.env.VGPU_TXT2IMG_ACCOUNT_PRIORITY || process.env.VGPU_CLIENT_ACCOUNT_PRIORITY) {
  return normalizeAccountPriority(typeof raw === "string" ? raw : undefined, DEFAULT_TXT2IMG_ACCOUNT_PRIORITY)
    .filter((name) => !BLOCKED_VGPU_ACCOUNT_LABELS.has(name.toLowerCase()));
}

export function resolveVideoMcpAccountPriority(env = process.env) {
  const rawPriority = typeof env?.VGPU_CLIENT_ACCOUNT_PRIORITY === "string"
    ? env.VGPU_CLIENT_ACCOUNT_PRIORITY.trim()
    : "";
  if (rawPriority) {
    const out = normalizeAccountPriority(rawPriority, []);
    if (!out.length) {
      throw providerError("No permitted vgpumcp account is configured (miatlab.api is blocked).", "VGPU_ACCOUNT_BLOCKED", 500);
    }
    return out;
  }
  const single = typeof env?.VGPU_CLIENT_ACCOUNT === "string" ? env.VGPU_CLIENT_ACCOUNT.trim() : "";
  if (single) {
    if (BLOCKED_VGPU_ACCOUNT_LABELS.has(single.toLowerCase())) {
      throw providerError("Account miatlab.api is blocked.", "VGPU_ACCOUNT_BLOCKED", 500);
    }
    return [single];
  }
  return [...DEFAULT_VGPU_ACCOUNT_PRIORITY];
}

export function selectJobAccounts(priority, { max = DEFAULT_MAX_ACCOUNTS_PER_JOB, exclude = [] } = {}) {
  const excluded = new Set([...exclude].map((item) => String(item).toLowerCase()));
  return normalizeAccountPriority(priority, []).filter((name) => !excluded.has(name.toLowerCase())).slice(0, Math.max(1, max));
}

export function partitionAccountGroups(priority, max = DEFAULT_MAX_ACCOUNTS_PER_JOB) {
  const list = normalizeAccountPriority(priority, []);
  const size = Math.max(1, max);
  const groups = [];
  for (let index = 0; index < list.length; index += size) groups.push(list.slice(index, index + size));
  return groups;
}

export function accountGroupKey(labels) {
  return labels.map((label) => String(label).trim()).filter(Boolean).join(",");
}

export function parseAccountGroupKey(key) {
  return String(key || "").split(",").map((label) => label.trim()).filter(Boolean);
}

export function accountArgv(labels) {
  return labels.flatMap((label) => ["--account", label]);
}

export function parseStartupAccountFailure(stderr = "") {
  const text = String(stderr || "");
  for (const match of text.matchAll(/\b(VGPU_CLIENT_[A-Z_]+):\s*account\s+([^\s:]+)/g)) {
    if (STARTUP_ACCOUNT_ERROR_CODES.has(match[1])) return { code: match[1], account: match[2] };
  }
  return null;
}

/** Builds the unpinned multi-account credential header array (x-vmcp-colab-credentials); never logged. */
export function buildCredentialsHeader(group) {
  return group.map((entry) => ({
    account_id: entry.credential.account_id,
    access_token: entry.credential.access_token,
    expires_at: entry.credential.expires_at,
  }));
}

function listJsonFilesInDir(dirPath) {
  try {
    return readdirSync(dirPath)
      .filter((name) => {
        if (!name.endsWith(".json")) return false;
        try {
          return statSync(join(dirPath, name)).isFile();
        } catch {
          return false;
        }
      })
      .sort();
  } catch {
    return [];
  }
}

export function readAccountFileFromDir(
  accountDir,
  accountName,
  accountIdsOverride = process.env.VGPU_TXT2IMG_ACCOUNT_IDS_JSON,
) {
  if (!existsSync(accountDir)) return null;

  const gcloudDir = join(accountDir, "gcloud");
  const gcloudFiles = [];
  if (existsSync(gcloudDir)) {
    const adcFile = "application_default_credentials.json";
    const adcPath = join(gcloudDir, adcFile);
    try {
      if (existsSync(adcPath) && statSync(adcPath).isFile()) gcloudFiles.push(adcPath);
    } catch {
      // ignore unreadable ADC path
    }
    for (const name of listJsonFilesInDir(gcloudDir)) {
      if (name !== adcFile) gcloudFiles.push(join(gcloudDir, name));
    }
  }

  const candidates = ["credentials.json", "token.json", "account.json", "oauth.json"];
  let topLevelFiles = candidates
    .map((f) => join(accountDir, f))
    .filter((filePath) => {
      try {
        return existsSync(filePath) && statSync(filePath).isFile();
      } catch {
        return false;
      }
    });
  if (!topLevelFiles.length) {
    topLevelFiles = listJsonFilesInDir(accountDir).map((f) => join(accountDir, f));
  }

  const filePaths = [...gcloudFiles, ...topLevelFiles];
  if (!filePaths.length) return null;

  const merged = {};
  for (const filePath of filePaths) {
    try {
      const parsed = JSON.parse(readFileSync(filePath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) Object.assign(merged, parsed);
    } catch {
      // ignore malformed non-credential json
    }
  }
  if (!merged.access_token && !merged.refresh_token) return null;
  merged.account_id = resolveCanonicalAccountId(accountName, merged.account_id, accountIdsOverride);
  return merged;
}

function loadCredentialsMapFromEnv(env = process.env) {
  const raw = env?.VGPU_TXT2IMG_CREDENTIALS_JSON;
  const file = env?.VGPU_TXT2IMG_CREDENTIALS_FILE;
  let parsed = null;
  try {
    if (raw) parsed = JSON.parse(raw);
    else if (file && existsSync(file)) parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  return parsed;
}

export async function maybeRefreshOAuthToken(
  rawCred,
  fetchImpl = fetch,
  tokenCache = null,
  nowFn = () => Math.floor(Date.now() / 1000),
  refreshMarginSeconds = DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS,
) {
  const nowSec = nowFn();
  const marginSec = Math.max(DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS, Number(refreshMarginSeconds) || DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS);
  const accountId = String(rawCred?.account_id || "").trim().toLowerCase();
  const access = rawCred?.access_token;
  const expiresAt = Number(rawCred?.expires_at || 0);
  if (access && expiresAt > nowSec + marginSec) {
    const valid = { account_id: accountId, access_token: access, expires_at: expiresAt };
    if (tokenCache && accountId) tokenCache.set(accountId, valid);
    return valid;
  }

  if (tokenCache && accountId) {
    const cached = tokenCache.get(accountId);
    if (cached && cached.access_token && Number(cached.expires_at || 0) > nowSec + marginSec) {
      return { account_id: accountId, access_token: cached.access_token, expires_at: Number(cached.expires_at) };
    }
    if (cached) tokenCache.delete(accountId);
  }

  const refreshToken = rawCred?.refresh_token;
  const clientId = rawCred?.client_id;
  const clientSecret = rawCred?.client_secret;
  if (!refreshToken || !clientId || !clientSecret) {
    return access ? { account_id: accountId, access_token: access, expires_at: expiresAt } : null;
  }
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  let response;
  try {
    response = await fetchImpl("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
  } catch (err) {
    if (tokenCache && accountId) tokenCache.delete(accountId);
    throw providerError(`OAuth token refresh error: ${err.message}`, "VMCP_OAUTH_REFRESH_FAILED", 502);
  }
  if (!response.ok) {
    if (tokenCache && accountId) tokenCache.delete(accountId);
    throw providerError(`OAuth token refresh failed (${response.status}).`, "VMCP_CREDENTIALS_EXPIRED", 502);
  }
  const tokenPayload = await response.json();
  if (!tokenPayload?.access_token) {
    if (tokenCache && accountId) tokenCache.delete(accountId);
    throw providerError("OAuth token refresh returned no access_token.", "VMCP_CREDENTIALS_EXPIRED", 502);
  }
  const refreshed = {
    account_id: accountId,
    access_token: tokenPayload.access_token,
    expires_at: nowSec + Number(tokenPayload.expires_in || 3600),
  };
  if (tokenCache && accountId) tokenCache.set(accountId, refreshed);
  return refreshed;
}

/**
 * A41 Unified Account & OAuth Token Pool.
 * Owns one shared `tokenCache`, `miatlab.api` blocklist, 900s/1500s refresh margins, and up-to-16 unpinned grouping.
 */
export function createAccountTokenPool(options = {}) {
  const env = options.env || process.env;
  const accountsRoot = options.accountsRoot || env.VGPU_CLIENT_ACCOUNTS_ROOT || "/opt/stylematch-main/config/accounts";
  const accountPriority = Array.isArray(options.accountPriority)
    ? normalizeAccountPriority(options.accountPriority, [])
    : parseAccountPriority(options.accountPriority ?? (env.VGPU_TXT2IMG_ACCOUNT_PRIORITY || env.VGPU_CLIENT_ACCOUNT_PRIORITY));
  const accountIdsOverride = options.accountIds ?? env.VGPU_TXT2IMG_ACCOUNT_IDS_JSON;
  const maxAccountsPerJob = Number.isInteger(options.maxAccountsPerJob) && options.maxAccountsPerJob >= 1
    ? Math.min(MAX_ACCOUNTS_PER_JOB_LIMIT, options.maxAccountsPerJob)
    : resolveMaxAccountsPerJob(env[MAX_ACCOUNTS_PER_JOB_ENV]);
  const fetchImpl = options.fetch || globalThis.fetch;
  const nowSecFn = options.nowSec || (() => Math.floor(Date.now() / 1000));
  const tokenCache = options.tokenCache instanceof Map ? options.tokenCache : new Map();
  const provenIdCache = new Map();
  const logFn = options.log || ((line) => console.warn(line));

  function hasMappedAccountId(accountName) {
    return resolveCanonicalAccountId(accountName, null, accountIdsOverride) !== accountIdFallback(accountName);
  }

  async function proveAccountId(accountName, credential) {
    if (provenIdCache.has(accountName)) return provenIdCache.get(accountName);
    const explicit = typeof credential?.account_id === "string" ? credential.account_id.trim().toLowerCase() : "";
    if (hasMappedAccountId(accountName) || (HEX64_RE.test(explicit) && explicit !== accountIdFallback(accountName))) {
      const resolved = explicit || resolveCanonicalAccountId(accountName, null, accountIdsOverride);
      provenIdCache.set(accountName, resolved);
      return resolved;
    }
    let info = null;
    try {
      const reply = await fetchImpl(GOOGLE_USERINFO_URL, { headers: { authorization: `Bearer ${credential.access_token}` } });
      info = reply.ok ? await reply.json().catch(() => null) : null;
    } catch {
      info = null;
    }
    const subject = info?.sub;
    if (typeof subject !== "string" || !/^[0-9]{1,255}$/.test(subject)) {
      throw providerError(`account ${accountName}: userinfo returned no Google subject`, "VGPU_CLIENT_IDENTITY_FAILED", 502, { account: accountName, pre_s1: true });
    }
    const id = createHash("sha256").update(`${GOOGLE_ISSUER}\n${subject}`).digest("hex");
    provenIdCache.set(accountName, id);
    return id;
  }

  async function loadCredentialsForAccount(accountName, { refreshMarginSeconds = DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS } = {}) {
    if (BLOCKED_VGPU_ACCOUNT_LABELS.has(String(accountName || "").toLowerCase())) {
      return null;
    }
    if (options.loadAccountCredentials) {
      const custom = await options.loadAccountCredentials(accountName, { refreshMarginSeconds });
      if (!custom) return null;
      const list = Array.isArray(custom) ? custom : [custom];
      return list.map((item) => ({
        ...item,
        account_id: resolveCanonicalAccountId(accountName, item?.account_id, accountIdsOverride),
      }));
    }
    const envMap = loadCredentialsMapFromEnv(env);
    if (envMap) {
      const entry = Array.isArray(envMap)
        ? envMap.find((x) => x.account === accountName || x.name === accountName || x.account_id === accountName)
        : envMap[accountName];
      if (entry) {
        const refreshed = await maybeRefreshOAuthToken(
          { ...entry, account_id: resolveCanonicalAccountId(accountName, entry.account_id, accountIdsOverride) },
          fetchImpl,
          tokenCache,
          nowSecFn,
          refreshMarginSeconds,
        );
        return refreshed ? [refreshed] : null;
      }
    }
    const fromDir = readAccountFileFromDir(join(accountsRoot, accountName), accountName, accountIdsOverride);
    if (!fromDir) return null;
    const refreshed = await maybeRefreshOAuthToken(fromDir, fetchImpl, tokenCache, nowSecFn, refreshMarginSeconds);
    return refreshed ? [refreshed] : null;
  }

  async function loadGroupEntry(accountName, { refreshMarginSeconds = DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS } = {}) {
    const credentials = await loadCredentialsForAccount(accountName, { refreshMarginSeconds });
    if (!credentials || !credentials.length) return null;
    const credential = credentials[0];
    const accountId = options.loadAccountCredentials
      ? String(credential.account_id).toLowerCase()
      : await proveAccountId(accountName, credential);
    return { label: accountName, credential: { ...credential, account_id: accountId } };
  }

  async function refreshActiveGroupIfNeeded(activeGroup, marginSeconds = DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS) {
    const next = [];
    for (const entry of activeGroup) {
      const exp = Number(entry.credential.expires_at || 0);
      if (exp > 0 && exp <= nowSecFn() + marginSeconds) {
        tokenCache.delete(String(entry.credential.account_id).toLowerCase());
        const refreshed = await loadCredentialsForAccount(entry.label, { refreshMarginSeconds: marginSeconds }).catch(() => null);
        if (refreshed?.length) {
          next.push({ label: entry.label, credential: { ...refreshed[0], account_id: entry.credential.account_id } });
          continue;
        }
      }
      next.push(entry);
    }
    return next;
  }

  async function loadAllWarmCredentialsGroup({ refreshMarginSeconds = DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS } = {}) {
    const entries = [];
    for (const accountName of accountPriority) {
      if (entries.length >= maxAccountsPerJob) break;
      if (BLOCKED_VGPU_ACCOUNT_LABELS.has(accountName.toLowerCase())) continue;
      try {
        const entry = await loadGroupEntry(accountName, { refreshMarginSeconds });
        if (entry) entries.push(entry);
      } catch (err) {
        if (CREDENTIAL_INVALIDATION_CODES.has(err?.code)) {
          const acctId = resolveCanonicalAccountId(accountName, null, accountIdsOverride);
          if (acctId) tokenCache.delete(acctId);
        }
        logFn(`[vgpumcp:warm] skipped account ${accountName}: ${err?.code || err?.message || "CREDENTIALS_UNAVAILABLE"}`);
      }
    }
    return entries;
  }

  function hasDiskCredentials() {
    if (options.loadAccountCredentials) return true;
    const envMap = loadCredentialsMapFromEnv(env);
    if (envMap && accountPriority.some((acct) => envMap[acct])) return true;
    if (!existsSync(accountsRoot)) return false;
    return accountPriority.some((acct) => Boolean(readAccountFileFromDir(join(accountsRoot, acct), acct, accountIdsOverride)));
  }

  function invalidateGroup(group) {
    for (const entry of group || []) {
      const id = String(entry?.credential?.account_id || "").toLowerCase();
      if (id) tokenCache.delete(id);
    }
  }

  function invalidateAccount(accountName) {
    const acctId = resolveCanonicalAccountId(accountName, null, accountIdsOverride);
    if (acctId) tokenCache.delete(acctId);
  }

  function clear() {
    tokenCache.clear();
    provenIdCache.clear();
  }

  return {
    accountPriority,
    accountsRoot,
    maxAccountsPerJob,
    tokenCache,
    nowSecFn,
    resolveAccountId: (name, explicitId = null) => resolveCanonicalAccountId(name, explicitId, accountIdsOverride),
    labelForId: (id, labels = accountPriority) => labelForAccountId(id, labels, accountIdsOverride),
    hasDiskCredentials,
    loadCredentialsForAccount,
    loadGroupEntry,
    refreshActiveGroupIfNeeded,
    loadAllWarmCredentialsGroup,
    invalidateGroup,
    invalidateAccount,
    clear,
  };
}
