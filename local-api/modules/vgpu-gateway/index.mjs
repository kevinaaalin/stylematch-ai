import { isOrigComfyParityEnabled } from "../../comfy-parity.mjs";
import {
  DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS,
  WARM_RENEW_TOKEN_REFRESH_MARGIN_SECONDS,
  createAccountTokenPool,
} from "./account-token-pool.mjs";
import {
  FIXED_TXT2IMG_CANVAS,
  buildTxt2ImgJobCreateArgs,
  createTxt2ImgExecutor,
  executeWebDavColabJob,
} from "./compute-executor.mjs";
import {
  normalizeWarmToolException,
} from "./receipt-normalizer.mjs";
import {
  createUnifiedTransport,
} from "./unified-transport.mjs";
import {
  createWarmManager,
  resolveWarmRenewConfig,
} from "./warm-lease-manager.mjs";

export * from "./account-token-pool.mjs";
export * from "./webdav-staging.mjs";
export * from "./unified-transport.mjs";
export * from "./warm-lease-manager.mjs";
export * from "./receipt-normalizer.mjs";
export * from "./compute-executor.mjs";

/**
 * Unified A4 VGPU Compute Gateway Facade.
 * Shares ONE OAuth `tokenCache` (`A41`), ONE transport layer (`A42`), ONE warm lease manager (`A43`),
 * and ONE canonical receipt normalizer (`A44`).
 */
export function createVgpuGateway(options = {}) {
  const env = options.env || process.env;
  const tokenPool = options.tokenPool || createAccountTokenPool(options);
  const transport = options.transport || createUnifiedTransport(options);
  const txt2img = createTxt2ImgExecutor({ tokenPool, transport, options });

  const gateway = {
    provider: "vgpumcp",
    backend: txt2img.defaultBackend,
    accountPriority: tokenPool.accountPriority,
    tokenCache: tokenPool.tokenCache,
    tokenPool,
    transport,
    isConfigured() {
      return transport.isConfigured(tokenPool);
    },
    async warmRenew({ leaseId } = {}) {
      try {
        const args = {};
        if (typeof leaseId === "string" && leaseId.trim()) args.lease_id = leaseId.trim();
        return await transport.callWarmTool("video_warm_renew", args, {
          tokenPool,
          listKey: "renewed",
          fallbackCode: "VGPUMCP_WARM_RENEW_FAILED",
          refreshMarginSeconds: WARM_RENEW_TOKEN_REFRESH_MARGIN_SECONDS,
        });
      } catch (err) {
        return normalizeWarmToolException(err, "renewed", "VGPUMCP_WARM_RENEW_FAILED");
      }
    },
    async warmStop({ leaseId, stopAfterCurrent } = {}) {
      try {
        const args = {};
        if (typeof leaseId === "string" && leaseId.trim()) args.lease_id = leaseId.trim();
        if (typeof stopAfterCurrent === "boolean") args.stop_after_current = stopAfterCurrent;
        return await transport.callWarmTool("video_warm_stop", args, {
          tokenPool,
          listKey: "stopped",
          fallbackCode: "VGPUMCP_WARM_STOP_FAILED",
          refreshMarginSeconds: DEFAULT_TOKEN_REFRESH_MARGIN_SECONDS,
        });
      } catch (err) {
        return normalizeWarmToolException(err, "stopped", "VGPUMCP_WARM_STOP_FAILED");
      }
    },
    health() {
      return {
        provider: "vgpumcp",
        backend: txt2img.defaultBackend,
        orig_comfy_parity: isOrigComfyParityEnabled(env),
        canvas: FIXED_TXT2IMG_CANVAS,
        account_priority: tokenPool.accountPriority,
        max_accounts_per_job: tokenPool.maxAccountsPerJob,
        account_pinning: "unpinned",
        server_url: transport.serverUrl,
        service_id: transport.serviceId,
        runner: transport.runnerPreference,
        configured: transport.isConfigured(tokenPool),
        ...(warmManager ? warmManager.getHealthState() : {}),
      };
    },
    generate(params) {
      return txt2img.generate(params);
    },
    executeComputeJob(params = {}) {
      if (params?.jobSpec) {
        return executeWebDavColabJob(params);
      }
      return txt2img.generate(params);
    },
    close() {
      warmManager?.stop();
      tokenPool.clear();
      transport.close();
    },
  };

  let warmManager = options.warmManager || null;
  if (!warmManager && options.enableWarmManager) {
    const warmCfg = resolveWarmRenewConfig(env, { isVgpuConfigured: gateway.isConfigured() });
    warmManager = createWarmManager({
      provider: gateway,
      trafficTracker: options.trafficTracker || null,
      enabled: warmCfg.enabled,
      intervalMs: warmCfg.intervalMs,
      policyCheckIntervalMs: warmCfg.policyCheckIntervalMs,
    });
  }
  gateway.warmManager = warmManager;

  return gateway;
}

export function createVgpuTxt2ImgProvider(options = {}) {
  return createVgpuGateway(options);
}

export async function executeComputeJob(params, options = {}) {
  const gateway = createVgpuGateway(options);
  try {
    return await gateway.executeComputeJob(params);
  } finally {
    gateway.close();
  }
}

export async function warmRenew(args = {}, options = {}) {
  const gateway = createVgpuGateway(options);
  try {
    return await gateway.warmRenew(args);
  } finally {
    gateway.close();
  }
}

export async function warmStop(args = {}, options = {}) {
  const gateway = createVgpuGateway(options);
  try {
    return await gateway.warmStop(args);
  } finally {
    gateway.close();
  }
}

export function health(options = {}) {
  const gateway = createVgpuGateway(options);
  try {
    return gateway.health();
  } finally {
    gateway.close();
  }
}

export { buildTxt2ImgJobCreateArgs };
