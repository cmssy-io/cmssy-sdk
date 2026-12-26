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
interface WorkspaceSlot {
  revision: number;
  value?: { id: string; expires: number; revision: number };
  pending?: { revision: number; promise: Promise<string> };
}
const workspaceIdCache = new Map<string, WorkspaceSlot>();

function cacheKey(config: CmssyClientConfig): string {
  return `${resolveApiUrl(config.apiUrl)}::${config.org}::${config.workspaceSlug}`;
}

// Reserve at request start, not on completion. Older responses can never
// overwrite a newer resolution, even after eviction or cache invalidation.
export function beginWorkspaceIdLookup(config: CmssyClientConfig) {
  const key = cacheKey(config);
  const previous = workspaceIdCache.get(key);
  workspaceIdCache.delete(key);
  if (workspaceIdCache.size >= MAX_ENTRIES) {
    const oldest = workspaceIdCache.keys().next().value;
    if (oldest !== undefined) workspaceIdCache.delete(oldest);
  }
  const slot: WorkspaceSlot = previous ?? { revision: 0 };
  workspaceIdCache.set(key, slot);
  const revision = ++slot.revision;
  return {
    slot,
    revision,
    commit(id: string): boolean {
      // Only successful lookups supersede previous requests.
      if (slot.value && revision <= slot.value.revision) return false;
      slot.value = { id, revision, expires: Date.now() + TTL_MS };
      if (slot.pending && slot.pending.revision < revision) delete slot.pending;
      return workspaceIdCache.get(key) === slot;
    },
  };
}

export function knownWorkspaceId(config: CmssyClientConfig): string | undefined {
  const value = workspaceIdCache.get(cacheKey(config))?.value;
  return value && value.expires > Date.now() ? value.id : undefined;
}

export async function cachedWorkspaceId(
  config: CmssyClientConfig,
  options: GraphqlRequestOptions = {},
): Promise<string> {
  options.signal?.throwIfAborted();
  const known = knownWorkspaceId(config);
  if (known) return known;
  const existing = workspaceIdCache.get(cacheKey(config));
  // Never attach another caller to a transport controlled by an AbortSignal.
  if (!options.signal && existing?.pending) return existing.pending.promise;
  const { slot, revision, commit } = beginWorkspaceIdLookup(config);
  const fresh = resolveWorkspaceId(config, options);
  if (!options.signal) slot.pending = { revision, promise: fresh };
  try {
    const id = await fresh;
    options.signal?.throwIfAborted();
    commit(id);
    return id;
  } finally {
    if (slot.pending?.promise === fresh) delete slot.pending;
  }
}

export function clearWorkspaceIdCache(): void {
  workspaceIdCache.clear();
}
