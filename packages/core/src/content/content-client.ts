import { API_TOKEN_HEADER_NAME } from "@cmssy/types";
import type {
  CmssyClientConfig as CmssyBaseClientConfig,
  RawBlock,
  CmssyPageData,
  RawLayoutBlock,
  CmssyLayoutGroup,
  CmssyPageSummary,
  CmssyLocalizedValue,
  CmssyPageMeta,
} from "@cmssy/types";

import { typedOperation } from "../data/document";
import { postGraphql, type RetryOption } from "../data/http";

export interface CmssyClientConfig extends CmssyBaseClientConfig {
  channel?: string;
  apiToken?: string;
}

export type {
  RawBlock,
  CmssyPageData,
  RawLayoutBlock,
  CmssyLayoutGroup,
  CmssyPageSummary,
  CmssyLocalizedValue,
  CmssyPageMeta,
};

export const DEFAULT_CMSSY_API_URL = "https://api.cmssy.io/graphql";

export function resolveApiUrl(apiUrl: string | undefined): string {
  const explicit = apiUrl?.trim();
  if (explicit) return explicit;
  const env = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env;
  const fromEnv = env?.CMSSY_API_URL?.trim() ?? "";
  return fromEnv.length > 0 ? fromEnv : DEFAULT_CMSSY_API_URL;
}

export function resolvePublicUrl(config: CmssyClientConfig): string {
  const base = resolveApiUrl(config.apiUrl).replace(/\/graphql\/?$/, "");
  return `${base}/public/${config.org}/${config.workspaceSlug}/graphql`;
}

export function deliveryTokenHeaders(
  config: Pick<CmssyClientConfig, "apiToken">,
): Record<string, string> {
  const token = config.apiToken?.trim();
  if (!token || typeof window !== "undefined") return {};
  return { [API_TOKEN_HEADER_NAME]: token };
}

export function withDeliveryToken(
  config: Pick<CmssyClientConfig, "apiToken">,
  headers: Record<string, string> = {},
): Record<string, string> {
  const own = Object.keys(headers).some(
    (name) => name.toLowerCase() === API_TOKEN_HEADER_NAME,
  );
  return own ? headers : { ...deliveryTokenHeaders(config), ...headers };
}

export interface FetchLikeResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  headers?: { get: (name: string) => string | null };
}

export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
  },
) => Promise<FetchLikeResponse>;

export interface FetchPageOptions {
  previewSecret?: string;
  devPreview?: boolean;
  devToken?: string;
  /** @deprecated The delivery route names the workspace, so leave it out. Removed in v21. */
  workspaceId?: string;
  fetch?: FetchLike;
  signal?: AbortSignal;
  retry?: RetryOption;
}

export interface PublicPageVariables {
  workspaceSlug: string;
  slug: string;
  previewSecret?: string | null;
}

export interface PublicPageDevVariables extends PublicPageVariables {
  devPreview?: boolean | null;
}

interface DeliveryPage {
  id: string;
  slug?: string | null;
  pageType?: string | null;
  blocks?: RawBlock[] | null;
  publishedBlocks?: RawBlock[] | null;
  devPreviewApplied?: boolean | null;
}
export interface PublicPageResult {
  public?: { page?: { get?: DeliveryPage | null } | null } | null;
}

export const PUBLIC_PAGE_QUERY = typedOperation<
  PublicPageResult,
  PublicPageVariables
>(`query PublicPage($workspaceSlug: String!, $slug: String!, $previewSecret: String) {
  public {
    page {
      get(workspaceSlug: $workspaceSlug, slug: $slug, previewSecret: $previewSecret) {
        id
        slug
        pageType
        blocks { id type content style advanced }
        publishedBlocks { id type content style advanced }
      }
    }
  }
}`);

export const PUBLIC_PAGE_DEV_QUERY = typedOperation<
  PublicPageResult,
  PublicPageDevVariables
>(`query PublicPage($workspaceSlug: String!, $slug: String!, $previewSecret: String, $devPreview: Boolean) {
  public {
    page {
      get(workspaceSlug: $workspaceSlug, slug: $slug, previewSecret: $previewSecret, devPreview: $devPreview) {
        id
        slug
        pageType
        devPreviewApplied
        blocks { id type content style advanced }
        publishedBlocks { id type content style advanced }
      }
    }
  }
}`);

export interface PublicPageByIdVariables {
  workspaceSlug: string;
  pageId: string;
}

export interface PublicPageByIdResult {
  public?: { page?: { getById?: DeliveryPage | null } | null } | null;
}

export const PUBLIC_PAGE_BY_ID_PREVIEW_QUERY = typedOperation<
  PublicPageByIdResult,
  PublicPageByIdVariables & { previewSecret?: string | null; devPreview: boolean }
>(`query PublicPageByIdPreview($workspaceSlug: String!, $pageId: ID!, $previewSecret: String, $devPreview: Boolean!) {
  public {
    page {
      getById(workspaceSlug: $workspaceSlug, pageId: $pageId, previewSecret: $previewSecret, devPreview: $devPreview) {
        id
        slug
        pageType
        devPreviewApplied
        blocks { id type content style advanced }
        publishedBlocks { id type content style advanced }
      }
    }
  }
}`);

export const PUBLIC_PAGE_BY_ID_QUERY = typedOperation<
  PublicPageByIdResult,
  PublicPageByIdVariables
>(`query PublicPageById($workspaceSlug: String!, $pageId: ID!) {
  public {
    page {
      getById(workspaceSlug: $workspaceSlug, pageId: $pageId) {
        id
        slug
        pageType
        publishedBlocks { id type content style advanced }
      }
    }
  }
}`);

export interface PublicPagesVariables {
  workspaceSlug: string;
}

export interface PublicPagesResult {
  public?: {
    page?: { list?: CmssyPageSummary[] | null } | null;
  } | null;
}

export const PUBLIC_PAGES_QUERY = typedOperation<
  PublicPagesResult,
  PublicPagesVariables
>(`query PublicPages($workspaceSlug: String!) {
  public {
    page {
      list(workspaceSlug: $workspaceSlug) {
        id
        slug
        updatedAt
        publishedAt
      }
    }
  }
}`);

export interface PublicPageMetaVariables {
  workspaceSlug: string;
  slug: string;
}

export interface PublicPageMetaResult {
  public?: {
    page?: { get?: CmssyPageMeta | null } | null;
  } | null;
}

export const PUBLIC_PAGE_META_QUERY = typedOperation<
  PublicPageMetaResult,
  PublicPageMetaVariables
>(`query PublicPageMeta($workspaceSlug: String!, $slug: String!) {
  public {
    page {
      get(workspaceSlug: $workspaceSlug, slug: $slug) {
        id
        seoTitle
        seoDescription
        seoKeywords
        displayName
      }
    }
  }
}`);

export interface PublicPageLayoutsVariables {
  workspaceSlug: string;
  pageSlug: string;
  previewSecret?: string | null;
}

export interface PublicPageLayoutsResult {
  public?: {
    page?: { layouts?: CmssyLayoutGroup[] | null } | null;
  } | null;
}

export const PUBLIC_PAGE_LAYOUTS_QUERY = typedOperation<
  PublicPageLayoutsResult,
  PublicPageLayoutsVariables
>(`query PublicPageLayouts($workspaceSlug: String!, $pageSlug: String!, $previewSecret: String) {
  public {
    page {
      layouts(workspaceSlug: $workspaceSlug, pageSlug: $pageSlug, previewSecret: $previewSecret) {
        region
        blocks { id type content style advanced order isActive }
        settings
      }
    }
  }
}`);

export interface PublicPageLayoutKeyVariables {
  workspaceSlug: string;
  pageSlug: string;
}

export interface PublicPageLayoutKeyResult {
  public?: {
    page?: { layoutKey?: string | null } | null;
  } | null;
}

export const PUBLIC_PAGE_LAYOUT_KEY_QUERY = typedOperation<
  PublicPageLayoutKeyResult,
  PublicPageLayoutKeyVariables
>(`query PublicPageLayoutKey($workspaceSlug: String!, $pageSlug: String!) {
  public {
    page {
      layoutKey(workspaceSlug: $workspaceSlug, pageSlug: $pageSlug)
    }
  }
}`);

export interface PublicPageLayoutsByKeyVariables {
  workspaceSlug: string;
  layoutKey: string;
}

export interface PublicPageLayoutsByKeyResult {
  public?: {
    page?: { layoutsByKey?: CmssyLayoutGroup[] | null } | null;
  } | null;
}

export const PUBLIC_PAGE_LAYOUTS_BY_KEY_QUERY = typedOperation<
  PublicPageLayoutsByKeyResult,
  PublicPageLayoutsByKeyVariables
>(`query PublicPageLayoutsByKey($workspaceSlug: String!, $layoutKey: String!) {
  public {
    page {
      layoutsByKey(workspaceSlug: $workspaceSlug, layoutKey: $layoutKey) {
        region
        blocks { id type content style advanced order isActive }
        settings
      }
    }
  }
}`);

export function normalizeSlug(path: string | string[] | undefined): string {
  if (Array.isArray(path)) {
    const joined = path.filter(Boolean).join("/");
    return joined ? `/${joined}` : "/";
  }
  if (!path || path === "/") return "/";
  return path.startsWith("/") ? path : `/${path}`;
}

const devPreviewRefusalsWarned = new Set<string>();

function warnDevPreviewRefused(config: CmssyClientConfig): void {
  const key = `${config.org}/${config.workspaceSlug}`;
  if (devPreviewRefusalsWarned.has(key)) return;
  devPreviewRefusalsWarned.add(key);
  console.warn(
    `cmssy: devToken was not accepted for dev preview on ${key} - its user must own the workspace or hold site:preview_dev there. Rendering published content; the editor's dev draft will not show on this host until the token is fixed.`,
  );
}

export function resetDevPreviewRefusalWarnings(): void {
  devPreviewRefusalsWarned.clear();
}

function pageRequest(
  config: CmssyClientConfig,
  options: FetchPageOptions,
  label: string,
) {
  const trimmedSecret = options.previewSecret?.trim();
  const previewSecret = trimmedSecret ? trimmedSecret : null;
  const devToken = options.devToken?.trim();
  const devPreview = Boolean(options.devPreview && devToken);
  const headers: Record<string, string> = deliveryTokenHeaders(config);
  if (devPreview && devToken) {
    headers["authorization"] = `Bearer ${devToken}`;
    if (options.workspaceId) {
      headers["x-workspace-id"] = options.workspaceId;
    }
  }

  const requestOptions = {
    fetch: options.fetch,
    signal: options.signal,
    headers,
    retry: options.retry ?? "build",
    label,
  } as const;
  return { previewSecret, devPreview, requestOptions };
}

function deliveredPage(
  config: CmssyClientConfig,
  page: DeliveryPage | null | undefined,
  { previewSecret, devPreview }: ReturnType<typeof pageRequest>,
  fallbackSlug?: string,
): CmssyPageData | null {
  if (!page) return null;
  const devApplied = devPreview && page.devPreviewApplied === true;
  if (devPreview && !devApplied) warnDevPreviewRefused(config);
  const draft = previewSecret !== null || devApplied;
  const slug = page.slug ?? fallbackSlug;
  return {
    id: page.id,
    blocks: (draft ? page.blocks : page.publishedBlocks) ?? [],
    ...(slug ? { slug } : {}),
    pageType: page.pageType ?? null,
  };
}

export async function fetchPage(
  config: CmssyClientConfig,
  path: string | string[] | undefined,
  options: FetchPageOptions = {},
): Promise<CmssyPageData | null> {
  const slug = normalizeSlug(path);
  const request = pageRequest(config, options, "page fetch");
  const { previewSecret, devPreview, requestOptions } = request;
  const url = resolvePublicUrl(config);
  const data = devPreview
    ? await postGraphql(
        url,
        PUBLIC_PAGE_DEV_QUERY,
        {
          workspaceSlug: config.workspaceSlug,
          slug,
          previewSecret,
          devPreview: true,
        },
        requestOptions,
      )
    : await postGraphql(
        url,
        PUBLIC_PAGE_QUERY,
        { workspaceSlug: config.workspaceSlug, slug, previewSecret },
        requestOptions,
      );
  return deliveredPage(config, data?.public?.page?.get, request, slug);
}

export async function fetchPageById(
  config: CmssyClientConfig,
  pageId: string,
  options: FetchPageOptions = {},
): Promise<CmssyPageData | null> {
  const request = pageRequest(config, options, "page-by-id fetch");
  const { previewSecret, devPreview, requestOptions } = request;
  const variables = { workspaceSlug: config.workspaceSlug, pageId };
  const url = resolvePublicUrl(config);
  const data =
    previewSecret || devPreview
      ? await postGraphql(
          url,
          PUBLIC_PAGE_BY_ID_PREVIEW_QUERY,
          { ...variables, previewSecret, devPreview },
          requestOptions,
        )
      : await postGraphql(
          url,
          PUBLIC_PAGE_BY_ID_QUERY,
          variables,
          requestOptions,
        );
  return deliveredPage(config, data?.public?.page?.getById, request);
}

export async function fetchPageMeta(
  config: CmssyClientConfig,
  path: string | string[] | undefined,
  options: Pick<FetchPageOptions, "fetch" | "signal" | "retry"> = {},
): Promise<CmssyPageMeta | null> {
  const slug = normalizeSlug(path);

  const data = await postGraphql(
    resolvePublicUrl(config),
    PUBLIC_PAGE_META_QUERY,
    { workspaceSlug: config.workspaceSlug, slug },
    {
      fetch: options.fetch,
      signal: options.signal,
      headers: deliveryTokenHeaders(config),
      retry: options.retry ?? "build",
      label: "page meta fetch",
    },
  );
  return data?.public?.page?.get ?? null;
}

export async function fetchLayouts(
  config: CmssyClientConfig,
  path: string | string[] | undefined,
  options: FetchPageOptions = {},
): Promise<CmssyLayoutGroup[]> {
  const pageSlug = normalizeSlug(path);
  const trimmedSecret = options.previewSecret?.trim();
  const previewSecret = trimmedSecret ? trimmedSecret : null;

  const data = await postGraphql(
    resolvePublicUrl(config),
    PUBLIC_PAGE_LAYOUTS_QUERY,
    { workspaceSlug: config.workspaceSlug, pageSlug, previewSecret },
    {
      fetch: options.fetch,
      signal: options.signal,
      headers: deliveryTokenHeaders(config),
      retry: options.retry ?? "build",
      label: "layouts fetch",
    },
  );
  return data?.public?.page?.layouts ?? [];
}

export async function fetchLayoutKey(
  config: CmssyClientConfig,
  path: string | string[] | undefined,
  options: Pick<FetchPageOptions, "fetch" | "signal" | "retry"> = {},
): Promise<string | null> {
  const data = await postGraphql(
    resolvePublicUrl(config),
    PUBLIC_PAGE_LAYOUT_KEY_QUERY,
    { workspaceSlug: config.workspaceSlug, pageSlug: normalizeSlug(path) },
    {
      fetch: options.fetch,
      signal: options.signal,
      headers: deliveryTokenHeaders(config),
      retry: options.retry ?? "build",
      label: "layout key fetch",
    },
  );
  return data?.public?.page?.layoutKey ?? null;
}

export async function fetchLayoutsByKey(
  config: CmssyClientConfig,
  layoutKey: string,
  options: Pick<FetchPageOptions, "fetch" | "signal" | "retry"> = {},
): Promise<CmssyLayoutGroup[]> {
  const data = await postGraphql(
    resolvePublicUrl(config),
    PUBLIC_PAGE_LAYOUTS_BY_KEY_QUERY,
    { workspaceSlug: config.workspaceSlug, layoutKey },
    {
      fetch: options.fetch,
      signal: options.signal,
      headers: deliveryTokenHeaders(config),
      retry: options.retry ?? "build",
      label: "layouts by key fetch",
    },
  );
  return data?.public?.page?.layoutsByKey ?? [];
}
