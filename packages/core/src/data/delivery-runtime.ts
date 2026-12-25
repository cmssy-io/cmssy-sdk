import { isDevelopment } from "../config";
import {
  resolveApiUrl,
  type CmssyClientConfig,
  type FetchLike,
} from "../content/content-client";
import type { ScopedVariables } from "./client";
import { isGraphqlRead, type CmssyOperation } from "./document";
import { graphqlRequest, type GraphqlRequestOptions } from "./graphql-request";
import { CmssyGraphqlError, CmssyRequestError, type RetryOption } from "./http";
import { SITE_CONFIG_QUERY, type CmssySiteConfig } from "./queries";

export interface RequestOptions {
  signal?: AbortSignal;
  timeout?: number;
  retry?: RetryOption;
  headers?: Record<string, string>;
  cache?: "no-store";
}

export interface ClientOptions extends CmssyClientConfig, RequestOptions {
  locale?: string;
  draftSecret?: string;
  /** Server-side page overlays in development only. */
  devToken?: string;
  preview?: boolean;
  fetch?: FetchLike;
}

export class CmssyError extends Error {
  readonly code: string;
  /** Why the API refused, more precise than `code`. Set only when it says so. */
  readonly reason?: string;
  readonly status?: number;
  readonly requestId?: string;
  readonly retryAfterMs?: number;
  readonly retryable: boolean;

  constructor(code: string, message: string, cause?: unknown, reason?: string) {
    super(message, { cause });
    this.name = "CmssyError";
    this.code = code;
    if (cause instanceof CmssyRequestError) {
      this.status = cause.status;
      this.retryAfterMs = cause.retryAfterMs;
    }
    if (
      cause instanceof CmssyRequestError ||
      cause instanceof CmssyGraphqlError
    )
      this.requestId = cause.requestId;
    const why = cause instanceof CmssyGraphqlError ? cause.reason : reason;
    if (why !== undefined) this.reason = why;
    this.retryable = [
      "RATE_LIMITED",
      "UNAVAILABLE",
      "TIMEOUT",
      "NETWORK_ERROR",
    ].includes(code);
  }
}
export function isCmssyError(
  error: unknown,
  code?: string,
): error is CmssyError {
  return (
    error instanceof Error &&
    error.name === "CmssyError" &&
    "code" in error &&
    typeof error.code === "string" &&
    (code === undefined || error.code === code)
  );
}

export function normalize(error: unknown, signal?: AbortSignal): never {
  if (signal?.aborted) {
    if (signal.reason?.name === "TimeoutError")
      throw new CmssyError("TIMEOUT", "cmssy: request timed out", error);
    throw signal.reason;
  }
  if (
    isCmssyError(error) ||
    (error instanceof Error && error.name === "AbortError")
  )
    throw error;
  if (error instanceof CmssyRequestError) {
    const code =
      error.status === 429
        ? "RATE_LIMITED"
        : error.status === 503
          ? "UNAVAILABLE"
          : "HTTP_ERROR";
    throw new CmssyError(code, error.message, error);
  }
  if (error instanceof CmssyGraphqlError)
    throw new CmssyError(
      error.code === "TOO_MANY_REQUESTS"
        ? "RATE_LIMITED"
        : (error.code ?? "GRAPHQL_ERROR"),
      error.message,
      error,
    );
  throw new CmssyError(
    "INVALID_RESPONSE",
    error instanceof Error ? error.message : "cmssy: request failed",
    error,
  );
}

type WorkspaceIdentity = Readonly<{
  transport: FetchLike;
  id: string;
  defaultLanguage: string;
  expires: number;
}>;
export type SharedIdentity = { workspace?: WorkspaceIdentity };
type PageScope = {
  identity?: Pick<WorkspaceIdentity, "id" | "defaultLanguage">;
};
const pageScope = Symbol("cmssy.pageScope");
type DeliveryRequest = GraphqlRequestOptions & {
  [pageScope]?: PageScope;
  shareIdentity: boolean;
  transport: FetchLike;
};
const pinnedFetch = Symbol("cmssy.fetch");
type BoundOptions = RequestOptions & {
  [pinnedFetch]?: FetchLike;
  [pageScope]?: PageScope;
};

// Use the actual variable name so custom toJSON(key) receives the same
// key as it would in the GraphQL request, including omitted values.
function wireValue(key: string, value: unknown): unknown {
  const snapshot = JSON.parse(JSON.stringify({ [key]: value }));
  return Object.hasOwn(snapshot, key) ? snapshot[key] : undefined;
}

function listValue(key: string, value: unknown, pages: boolean): unknown {
  if (value === null || typeof value !== "object") return value;
  // Page filters and sort objects are enumerated and validated by the SDK.
  if (key === "sort" || (pages && key === "filter"))
    return Object.fromEntries(Object.entries(value));
  if (key === "populate") return [...(value as readonly string[])];
  if (key === "filter" || key === "stockStates") return wireValue(key, value);
  // These containers are flattened into separate GraphQL variables.
  if (key === "scope" || key === "facet")
    return {
      field: Reflect.get(value, "field"),
      values: wireValue(key + "Values", Reflect.get(value, "values")),
      ...(key === "facet"
        ? { labels: wireValue("facetLabels", Reflect.get(value, "labels")) }
        : {}),
    };
  return value;
}

// Only a single page walk owns this binding. Keep signals and retry callbacks
// live while taking a copy of the query, headers and buyer credentials.
export function bindList<O extends RequestOptions>(
  runtime: DeliveryRuntime,
  options: O,
  kind?: "pages",
): O {
  if ((options as BoundOptions)[pageScope]) return options;
  const bound: BoundOptions = runtime.bind(options);
  bound[pageScope] = {};
  if (bound.headers) bound.headers = { ...bound.headers };
  // Pick only public query inputs. Object spread misses prototype getters.
  const keys = [
    "limit",
    "offset",
    "after",
    "pagination",
    "maxItems",
    "locale",
    "type",
    "parent",
    "filter",
    "sort",
    "search",
    "populate",
    "translations",
    "modelSlug",
    "channel",
    "accessToken",
    "sku",
    "stockState",
    "stockStates",
    "priceMin",
    "priceMax",
    "scope",
    "facet",
  ];
  for (const key of keys) {
    const value: unknown = Reflect.get(options, key);
    if (value !== undefined)
      Object.assign(bound, { [key]: listValue(key, value, kind === "pages") });
  }
  return bound as O;
}
type ReadOperation<T> = (
  options: DeliveryRequest,
  workspaceId: () => Promise<string>,
) => Promise<T>;

export interface DeliveryRuntime {
  bind(options?: RequestOptions): RequestOptions;
  readonly devToken?: string;
  readonly sharedIdentity: SharedIdentity;
  readonly config: CmssyClientConfig;
  readonly locale?: string;
  readonly previewSecret?: string;
  identity(
    options?: RequestOptions,
  ): Promise<{ id: string; defaultLanguage: string }>;
  resolveWorkspaceId(options?: RequestOptions): Promise<string>;
  settings(options?: RequestOptions): Promise<CmssySiteConfig | null>;
  execute<T, V>(
    document: CmssyOperation<T, V>,
    variables: ScopedVariables<V>,
    options?: RequestOptions,
  ): Promise<T>;
  request<T>(
    document: string,
    variables: Record<string, unknown>,
    options?: RequestOptions,
    write?: boolean,
  ): Promise<T>;
  read<T>(operation: ReadOperation<T>, options?: RequestOptions): Promise<T>;
}

export function createRuntime(
  input: ClientOptions,
  sharedIdentity: SharedIdentity = {},
): DeliveryRuntime {
  const { org, workspaceSlug, apiUrl, apiToken, channel, locale } = input;
  if (!org?.trim() || !workspaceSlug?.trim())
    throw new TypeError("cmssy: org and workspaceSlug are required");
  const config = {
    org,
    workspaceSlug,
    apiUrl: resolveApiUrl(apiUrl),
    apiToken,
    channel,
  };
  const previewSecret = input.preview ? input.draftSecret?.trim() : undefined;
  if (input.preview && !previewSecret)
    throw new TypeError("cmssy: preview needs a draftSecret");
  const devToken =
    isDevelopment() && typeof window === "undefined"
      ? input.devToken?.trim() || undefined
      : undefined;
  const defaultHeaders = { ...input.headers };
  // Share the resolved value with the clients derived on the same fetch. Never
  // cache promises with a caller's signal, member context or failures.
  let revision = 0;
  let pending: {
    transport: FetchLike;
    revision: number;
    retry: RetryOption | undefined;
    result: Promise<CmssySiteConfig | null>;
  } | undefined;
  async function read<T>(
    operation: ReadOperation<T>,
    options: BoundOptions = {},
  ) {
    const timeout = options.timeout ?? input.timeout;
    const signals = [input.signal, options.signal].filter(
      (s): s is AbortSignal => !!s,
    );
    if (timeout !== undefined) signals.push(AbortSignal.timeout(timeout));
    const signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];
    const headers = new Headers(defaultHeaders);
    for (const [key, value] of Object.entries(options.headers ?? {}))
      headers.set(key, value);
    headers.delete("x-workspace-id");
    const noStore =
      previewSecret ||
      devToken ||
      input.cache ||
      options.cache ||
      !headers.keys().next().done;
    const transport = options[pinnedFetch] ?? input.fetch ?? globalThis.fetch;
    const fetch: FetchLike = async (url, init) => {
      signal?.throwIfAborted();
      try {
        return await transport(url, {
          ...init,
          headers: { ...Object.fromEntries(headers), ...init.headers },
          ...(noStore ? { cache: "no-store" as const } : {}),
        });
      } catch (error) {
        if (error instanceof TypeError)
          throw new CmssyError("NETWORK_ERROR", error.message, error);
        throw error;
      }
    };
    try {
      signal?.throwIfAborted();
      const request: DeliveryRequest = {
        [pageScope]: options[pageScope],
        transport,
        shareIdentity: !signal && !noStore && !input.fetch,
        fetch,
        signal,
        retry: options.retry ?? input.retry ?? "interactive",
        public: true,
      };
      const result = await operation(request, () => resolveId(request));
      signal?.throwIfAborted();
      return result;
    } catch (error) {
      return normalize(error, signal);
    }
  }
  async function configRead(options: DeliveryRequest) {
    const version = ++revision;
    const data = await graphqlRequest(
      config,
      SITE_CONFIG_QUERY,
      { workspaceSlug },
      options,
    );
    options.signal?.throwIfAborted();
    if (!data.public || !("siteConfig" in data.public))
      throw new CmssyError("INVALID_RESPONSE", "cmssy: missing site config");
    const site = data.public.siteConfig;
    if (version === revision)
      sharedIdentity.workspace = site?.workspaceId
        ? {
            id: site.workspaceId,
            transport: options.transport,
            defaultLanguage: site.defaultLanguage ?? "en",
            expires: Date.now() + 60_000,
          }
        : undefined;
    return site;
  }
  function coldSettings(options: DeliveryRequest) {
    const { retry, transport } = options;
    if (!options.shareIdentity || typeof retry === "object")
      return configRead(options);
    if (
      pending &&
      pending.transport === transport &&
      pending.revision === revision &&
      pending.retry === retry
    )
      return pending.result;
    const result = configRead(options).finally(() => {
      if (pending?.result === result) pending = undefined;
    });
    pending = { transport, revision, retry, result };
    return result;
  }
  async function identity(options: DeliveryRequest) {
    const scope = options[pageScope];
    if (scope?.identity) return scope.identity;
    const site = await currentIdentity(options);
    if (scope) scope.identity = site;
    return site;
  }
  async function currentIdentity(options: DeliveryRequest) {
    const { workspace } = sharedIdentity;
    if (
      workspace &&
      workspace.transport === options.transport &&
      workspace.expires > Date.now()
    )
      return { id: workspace.id, defaultLanguage: workspace.defaultLanguage };
    const site = await coldSettings(options);
    if (!site?.workspaceId)
      throw new CmssyError("NOT_FOUND", "cmssy: workspace unavailable");
    return {
      id: site.workspaceId,
      defaultLanguage: site.defaultLanguage ?? "en",
    };
  }
  async function resolveId(options: DeliveryRequest) {
    return (await identity(options)).id;
  }
  function request<T>(
    document: string,
    variables: Record<string, unknown>,
    options: RequestOptions = {},
    write = false,
  ) {
    const mutation = write || !isGraphqlRead(document);
    return read(
      async (transport) => {
        const scoped = { ...variables };
        if (/\$workspaceId\b/.test(document)) {
          const id = await resolveId(transport);
          if (scoped.workspaceId != null && scoped.workspaceId !== id)
            throw new CmssyError(
              "BAD_USER_INPUT",
              "cmssy: workspaceId does not match the client",
            );
          scoped.workspaceId = id;
          transport.headers = { "x-workspace-id": id };
        }
        return graphqlRequest<T>(
          config,
          document,
          scoped,
          mutation ? { ...transport, retry: false } : transport,
        );
      },
      mutation ? { ...options, cache: "no-store" } : options,
    );
  }
  return {
    config,
    locale,
    previewSecret,
    devToken,
    sharedIdentity,
    // Keep multi-step operations on the fetch they started with.
    bind: (options = {}) => ({
      signal: options.signal,
      timeout: options.timeout,
      headers: options.headers,
      retry: options.retry,
      cache: options.cache,
      [pinnedFetch]: input.fetch ?? globalThis.fetch,
    }),
    read,
    request,
    identity: (options) => read(identity, options),
    settings: (options) => read(configRead, options),
    resolveWorkspaceId: (options) => read(resolveId, options),
    execute: (document, variables, options) =>
      request(document, variables as Record<string, unknown>, options),
  };
}
