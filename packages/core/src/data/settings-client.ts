import {
  resolveApiUrl,
  type CmssyClientConfig,
} from "../content/content-client";
import { graphqlRequest, type GraphqlRequestOptions } from "./graphql-request";
import { SITE_CONFIG_QUERY, type CmssySiteConfig } from "./queries";

export async function fetchSiteConfig(
  config: CmssyClientConfig,
  options: GraphqlRequestOptions = {},
): Promise<CmssySiteConfig | null> {
  const data = await graphqlRequest(
    config,
    SITE_CONFIG_QUERY,
    { workspaceSlug: config.workspaceSlug },
    { ...options, public: true, retry: options.retry ?? "build" },
    "site config query",
  );
  return data.public?.siteConfig ?? null;
}

export async function resolveWorkspaceId(
  config: CmssyClientConfig,
  options: GraphqlRequestOptions = {},
): Promise<string> {
  const siteConfig = await fetchSiteConfig(config, options);
  if (!siteConfig?.workspaceId) {
    throw new Error(
      `cmssy: could not resolve workspaceId for "${config.workspaceSlug}"`,
    );
  }
  return siteConfig.workspaceId;
}

const MAX_ENTRIES = 64;
const TTL_MS = 60_000;
let workspaceIdCache = new Map<string, { id: string; expires: number }>();
const pending = new Map<string, Promise<string>>();

function cacheKey(config: CmssyClientConfig): string {
  return `${resolveApiUrl(config.apiUrl)}::${config.org}::${config.workspaceSlug}`;
}

export async function cachedWorkspaceId(
  config: CmssyClientConfig,
  options: GraphqlRequestOptions = {},
): Promise<string> {
  options.signal?.throwIfAborted();
  const key = cacheKey(config);
  const existing = workspaceIdCache.get(key);
  if (existing && existing.expires > Date.now()) return existing.id;

  // A caller may cancel only its own request. Share completed IDs, but never
  // attach another caller to a transport controlled by an AbortSignal.
  if (options.signal) {
    const cache = workspaceIdCache;
    const id = await resolveWorkspaceId(config, options);
    options.signal.throwIfAborted();
    if (cache === workspaceIdCache && cache.get(key) === existing) {
      primeWorkspaceId(config, id);
    }
    return id;
  }
  const lookup = pending.get(key);
  if (lookup) return lookup;
  const fresh = resolveWorkspaceId(config, options);
  if (pending.size < MAX_ENTRIES) pending.set(key, fresh);
  try {
    const id = await fresh;
    if (pending.get(key) === fresh) primeWorkspaceId(config, id);
    return id;
  } finally {
    if (pending.get(key) === fresh) pending.delete(key);
  }
}

export function primeWorkspaceId(
  config: CmssyClientConfig,
  workspaceId: string,
): void {
  const key = cacheKey(config);
  pending.delete(key);
  workspaceIdCache.delete(key);
  if (workspaceIdCache.size >= MAX_ENTRIES) {
    const oldest = workspaceIdCache.keys().next().value;
    if (oldest !== undefined) workspaceIdCache.delete(oldest);
  }
  workspaceIdCache.set(key, { id: workspaceId, expires: Date.now() + TTL_MS });
}

export function clearWorkspaceIdCache(): void {
  pending.clear();
  workspaceIdCache = new Map();
}
