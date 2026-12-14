import type {
  CmssyClientConfig,
  CmssyPageSummary,
  FetchPageOptions,
} from "../content/content-client";
import { typedOperation } from "./document";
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
    throw new Error("Invalid page summaries cursor");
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

/** For sitemaps and static paths. A failed batch must fail the whole build. */
export async function fetchAllCmssyPageSummaries(
  config: CmssyClientConfig,
  options: ReadOptions = {},
): Promise<CmssyPageSummary[]> {
  const results: OrderedSummary[] = [];
  const seen = new Set<string>();
  let after: string | undefined;
  for (;;) {
    const { items, hasMore, nextCursor } = await readWindow(
      config,
      { ...options, limit: 100, after },
      false,
    );
    results.push(...items);
    // Stable sort preserves creation time and ID within an editor position.
    if (!hasMore) return results.sort((a, b) => a.order - b.order).map(summary);
    if (!nextCursor || seen.has(nextCursor)) {
      throw new Error("Page summaries cursor did not advance");
    }
    seen.add(nextCursor);
    after = nextCursor;
  }
}
