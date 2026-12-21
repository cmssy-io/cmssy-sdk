import type {
  CmssyClientConfig,
  CmssyPageSummary,
  FetchPageOptions,
} from "../content/content-client";
import { itemBudget, type IterationOptions } from "./pagination";
import { CmssyError } from "./delivery-runtime";
import { typedOperation } from "./document";
import { CmssyGraphqlError, CmssyRequestError } from "./http";
import { graphqlRequest } from "./graphql-request";

type ReadOptions = Pick<FetchPageOptions, "fetch" | "signal" | "retry">;

export interface FetchCmssyPageSummariesOptions extends ReadOptions {
  limit?: number;
  offset?: number;
  after?: string | null;
}

export interface CmssyPageSummaryList {
  items: CmssyPageSummary[];
  total: number;
  hasMore: boolean;
  nextCursor: string | null;
}

interface PublicPageSummariesVariables {
  workspaceSlug: string;
  limit?: number;
  offset?: number;
  after?: string | null;
  includeTotal: boolean;
}

type OrderedSummary = CmssyPageSummary & { order: number };
type SummaryWindow = Omit<CmssyPageSummaryList, "total" | "items"> & {
  items: OrderedSummary[];
  total?: number;
};

function summary({
  id,
  slug,
  updatedAt,
  publishedAt,
}: OrderedSummary): CmssyPageSummary {
  return { id, slug, updatedAt, publishedAt };
}

export const PUBLIC_PAGE_SUMMARIES_QUERY = typedOperation<
  { public: { page: { listPage: SummaryWindow } } },
  PublicPageSummariesVariables
>(`query PublicPageSummaries(
  $workspaceSlug: String!
  $limit: Int
  $offset: Int
  $after: String
  $includeTotal: Boolean!
) {
  public {
    page {
      listPage(workspaceSlug: $workspaceSlug, limit: $limit, offset: $offset, after: $after) {
        items { id slug updatedAt publishedAt order }
        total @include(if: $includeTotal)
        hasMore
        nextCursor
      }
    }
  }
}`);

async function readWindow(
  config: CmssyClientConfig,
  {
    fetch,
    signal,
    retry,
    limit = 50,
    offset,
    after,
  }: FetchCmssyPageSummariesOptions,
  includeTotal: boolean,
): Promise<SummaryWindow> {
  const data = await graphqlRequest(
    config,
    PUBLIC_PAGE_SUMMARIES_QUERY,
    { workspaceSlug: config.workspaceSlug, limit, offset, after, includeTotal },
    { public: true, retry: retry ?? "build", fetch, signal },
    "pages fetch",
  );
  const window = data?.public?.page?.listPage;
  if (!Array.isArray(window?.items) || typeof window.hasMore !== "boolean") {
    throw new Error("Invalid page summaries response");
  }
  const { hasMore, nextCursor, items } = window;
  if (
    hasMore
      ? typeof nextCursor !== "string" || !nextCursor || !items.length
      : nextCursor !== null
  ) {
    throw new CmssyError("PAGINATION_ERROR", "Invalid page summaries cursor");
  }
  return window;
}

export async function fetchCmssyPageSummaries(
  config: CmssyClientConfig,
  options: FetchCmssyPageSummariesOptions = {},
): Promise<CmssyPageSummaryList> {
  const window = await readWindow(config, options, true);
  if (typeof window.total !== "number") throw new Error("Missing page count");
  return { ...window, items: window.items.map(summary), total: window.total };
}

class EmptyContinuation extends Error {}

function sameRoutes(first: CmssyPageSummary[], current: CmssyPageSummary[]) {
  if (first.length !== current.length) return false;
  const byId = new Map(first.map((page) => [page.id, page]));
  return current.every(({ id, slug, publishedAt }) => {
    const previous = byId.get(id);
    return !!previous && previous.slug === slug && !!previous.publishedAt === !!publishedAt;
  });
}

/** Read the complete list. Verification requires independent, uncached requests. */
export async function fetchAllCmssyPageSummaries(
  config: CmssyClientConfig,
  { fetch, signal, retry, verifyRoutes = false, literalSlugs = false, maxItems }: ReadOptions & IterationOptions & {
    /** Compare route membership on multi-window lists and restart once on an empty continuation. */
    verifyRoutes?: boolean;
    /** Compare raw slugs for routers that preserve trailing slashes. */
    literalSlugs?: boolean;
  } = {},
): Promise<CmssyPageSummary[]> {
  const budget = itemBudget(maxItems);
  const transport = fetch ?? globalThis.fetch;
  const options: ReadOptions = {
    signal,
    retry,
    fetch: verifyRoutes && transport
      ? (url, init) => {
          const request = { ...init, cache: "no-store" as const };
          return transport(url, request);
        }
      : fetch,
  };
  let limit = 100;
  let restarted = false;
  for (;;) {
    try {
      const first = await scan(config, options, limit, literalSlugs, budget);
      if (!verifyRoutes || !first.multiple) return first.pages;
      const current = await scan(config, options, limit, literalSlugs, budget);
      if (!sameRoutes(first.pages, current.pages)) {
        throw new Error("Published pages changed during pagination. Retry the read.");
      }
      return current.pages;
    } catch (error) {
      if (!verifyRoutes || signal?.aborted) throw error;
      if (!restarted && error instanceof EmptyContinuation) {
        restarted = true;
        continue;
      }
      if (limit > 1 &&
          (error instanceof CmssyGraphqlError ||
            (error instanceof CmssyRequestError && error.status === 400)) &&
          /Query is too expensive: \d+ exceeds the delivery budget of \d+ per request\./.test(error.message)) {
        limit = Math.floor(limit / 2);
        continue;
      }
      throw error;
    }
  }
}

async function scan(config: CmssyClientConfig, options: ReadOptions, limit: number, literalSlugs: boolean, budget: number) {
  const results: OrderedSummary[] = [];
  const seen = new Set<string>();
  let after: string | undefined;
  for (;;) {
    const { items, hasMore, nextCursor } = await readWindow(
      config,
      { ...options, limit: Math.min(limit, budget - results.length), after },
      false,
    );
    if (after && items.length === 0) {
      throw new EmptyContinuation("Empty continuation. Retry the page list.");
    }
    if (
      results.length + items.length > budget ||
      (hasMore && results.length + items.length === budget)
    )
      throw new CmssyError(
        "PAGINATION_LIMIT_EXCEEDED",
        "cmssy: published routes exceed maxItems. Raise the budget before publishing.",
      );
    results.push(...items);
    if (!hasMore) break;
    if (!nextCursor || seen.has(nextCursor)) {
      throw new CmssyError("PAGINATION_ERROR", "Page summaries cursor did not advance");
    }
    seen.add(nextCursor);
    after = nextCursor;
  }
  // A rename can move a slug from one page to another between requests.
  // Never publish the torn result as a sitemap or as static paths.
  const paths = new Set<string>();
  const ids = new Set<string>();
  for (const { id, slug } of results) {
    const path = literalSlugs ? slug : slug.split("/").filter(Boolean).join("/");
    if (paths.has(path)) throw new Error("Duplicate page path. Retry the page list.");
    if (ids.has(id)) throw new Error("Duplicate page ID. Retry the page list.");
    paths.add(path);
    ids.add(id);
  }
  // Stable sort preserves creation time and ID within an editor position.
  const pages = results.sort((a, b) => a.order - b.order).map(summary);
  return { pages, multiple: seen.size > 0 };
}
