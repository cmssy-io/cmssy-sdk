import {
  CmssyError,
  type DeliveryRuntime,
  type RequestOptions,
} from "./delivery-runtime";
import { typedOperation } from "./document";
import { nextCursor } from "./pagination";
import type {
  PageItem,
  PageRow,
  PageRows,
  PageVariables,
} from "./resource-pages";

export interface PageTreeNode<F = Record<string, unknown>> extends PageItem<F> {
  translations: Pick<PageRow, "displayName" | "seoTitle" | "seoDescription">;
  children: PageTreeNode<F>[];
}

export interface TreeOptions<K extends string> extends RequestOptions {
  parent: string;
  type?: K;
  locale?: string;
  depth?: number;
  limit?: number;
  maxNodes?: number;
  pagination?: "cursor" | "offset";
}

type BranchVariables = Pick<
  PageVariables,
  | "pageType"
  | "locale"
  | "limit"
  | "sortBy"
  | "previewSecret"
  | "includeDrafts"
> & {
  parentSlug: string;
  parentSlug1: string;
  parentSlug2?: string;
  parentSlug3?: string;
  include2: boolean;
  include3: boolean;
};
type BranchResponse = {
  public: {
    siteConfig: { defaultLanguage: string } | null;
    page: Record<string, PageRows>;
  };
};

function branchesDocument(cursor: boolean) {
  return `query DeliveryTree${cursor ? "Cursor" : "Offset"}(
    $parentSlug:String!, $parentSlug1:String!, $parentSlug2:String, $parentSlug3:String,
    $include2:Boolean!, $include3:Boolean!, $pageType:String, $limit:Int!, $locale:String,
    $sortBy:PageSortBy, $includeDrafts:Boolean!, $previewSecret:String
  ) {
    public { siteConfig { defaultLanguage } page {
      ${[0, 1, 2, 3]
        .map(
          (i) => `${i ? `branch${i}: ` : ""}byType(
        parentSlug:$parentSlug${i || ""}, pageType:$pageType,
        limit:$limit, locale:$locale, sortBy:$sortBy, includeDrafts:$includeDrafts, previewSecret:$previewSecret
      )${i > 1 ? ` @include(if:$include${i})` : ""} { ...Branch }`,
        )
        .join("\n")}
    } }
  }
  fragment Branch on PublicPagesListResult {
    items { id slug fullSlug pageType displayName seoTitle seoDescription publishedAt customFields }
    total hasMore ${cursor ? "nextCursor" : ""}
  }`;
}
export const PAGE_TREE_QUERY = typedOperation<BranchResponse, BranchVariables>(
  branchesDocument(true),
);
export const PAGE_TREE_OFFSET_QUERY = typedOperation<
  BranchResponse,
  BranchVariables
>(branchesDocument(false));

type ReadWindow = (
  runtime: DeliveryRuntime,
  request: RequestOptions,
  variables: PageVariables,
  cursor: boolean,
  offset: number,
  after?: string,
) => Promise<{ rows: PageRows; language?: string }>;

function paginationError(reason: string): never {
  throw new CmssyError("PAGINATION_ERROR", "cmssy: " + reason);
}

function checkLimit(name: string, value: number, max: number) {
  if (!Number.isInteger(value) || value < 1 || value > max)
    throw new RangeError(`cmssy: ${name} must be from 1 to ${max}`);
}

function route(slug: string) {
  return "/" + slug.split("/").filter(Boolean).join("/");
}

export async function pageTree<F>(
  runtime: DeliveryRuntime,
  options: TreeOptions<string>,
  read: ReadWindow,
  item: (
    row: PageRow,
    locale: string | undefined,
    fallback: string,
  ) => PageItem<F>,
): Promise<PageTreeNode<F>[]> {
  const {
    parent,
    depth = 1,
    maxNodes = 200,
    limit,
    locale = runtime.locale,
    pagination = "cursor",
  } = options;
  if (!parent?.trim())
    throw new TypeError("cmssy: pages.tree requires a parent");
  checkLimit("depth", depth, 8);
  checkLimit("maxNodes", maxNodes, 1000);
  if (limit !== undefined) checkLimit("limit", limit, 1000);
  const cursor = pagination === "cursor";
  const request = runtime.bind(options);
  let language: string | undefined;
  const vars = {
    locale,
    pageType: options.type,
    sortBy: "order_asc" as const,
    previewSecret: runtime.previewSecret,
    includeDrafts: !!runtime.previewSecret,
    limit: Math.min(50, limit ?? maxNodes, maxNodes),
  };

  async function one(slug: string, offset = 0, after?: string) {
    const window = await read(
      runtime,
      request,
      {
        ...vars,
        parentSlug: slug,
        limit: Math.min(vars.limit, (limit ?? maxNodes) - offset),
      },
      cursor,
      offset,
      after,
    );
    language ??= window.language;
    return window.rows;
  }

  async function first(slugs: string[]) {
    if (slugs.length === 1) return [await one(slugs[0]!)];
    const response = await runtime.execute(
      cursor ? PAGE_TREE_QUERY : PAGE_TREE_OFFSET_QUERY,
      {
        ...vars,
        parentSlug: slugs[0]!,
        parentSlug1: slugs[1]!,
        parentSlug2: slugs[2],
        parentSlug3: slugs[3],
        include2: slugs.length > 2,
        include3: slugs.length > 3,
      },
      request,
    );
    language ??= response.public.siteConfig?.defaultLanguage;
    return slugs.map(
      (_, i) => response.public.page[i ? "branch" + i : "byType"],
    );
  }

  const ids = new Set<string>();
  const paths = new Set([route(parent)]);
  async function scan(slug: string, start: PageRows | undefined) {
    const rows: PageRow[] = [];
    const total = start?.total;
    if (total === undefined || !Number.isSafeInteger(total) || total < 0)
      paginationError("incomplete child page list");
    const count = Math.min(limit ?? total, total);
    if (ids.size + count > maxNodes)
      paginationError("page tree exceeds maxNodes");
    const cursors = new Set<string>();
    let window = start;
    let paginated = false;
    while (true) {
      if (
        !window ||
        !Array.isArray(window.items) ||
        window.total !== total ||
        window.items.length > vars.limit
      )
        paginationError("incomplete child page list");
      rows.push(...window.items);
      const hasMore = rows.length < total;
      if (
        rows.length > count ||
        window.hasMore !== hasMore ||
        (window.hasMore && !window.items.length)
      )
        paginationError("incomplete child page list");
      if (rows.length === count) return { rows, paginated };
      const token = cursor ? nextCursor(window.nextCursor ?? null) : undefined;
      if (token) {
        if (cursors.has(token)) paginationError("repeated page cursor");
        cursors.add(token);
      }
      paginated = true;
      window = await one(slug, rows.length, token);
    }
  }

  async function children(slug: string, window: PageRows | undefined) {
    const result = await scan(slug, window);
    if (cursor || !result.paginated) return result.rows;
    const verified = await scan(slug, await one(slug));
    if (
      result.rows.length !== verified.rows.length ||
      result.rows.some(
        (row, i) =>
          row.id !== verified.rows[i]?.id ||
          row.fullSlug !== verified.rows[i]?.fullSlug,
      )
    )
      paginationError("child page order or slug changed");
    return verified.rows;
  }

  const roots: PageTreeNode<F>[] = [];
  let frontier = [{ slug: parent, into: roots }];
  for (let level = 0; level < depth && frontier.length; level++) {
    const next: typeof frontier = [];
    for (let i = 0; i < frontier.length; i += 4) {
      const group = frontier.slice(i, i + 4);
      const windows = await first(group.map((entry) => entry.slug));
      const rows = await Promise.all(
        group.map((entry, j) => children(entry.slug, windows[j])),
      );
      for (const [j, entry] of group.entries()) {
        for (const row of rows[j]!) {
          if (
            !row.id ||
            !row.fullSlug ||
            ids.has(row.id) ||
            paths.has(route(row.fullSlug))
          )
            paginationError("incomplete child page list");
          if (ids.size >= maxNodes)
            paginationError("page tree exceeds maxNodes");
          ids.add(row.id);
          paths.add(route(row.fullSlug));
          const { displayName, seoTitle, seoDescription } = row;
          const node: PageTreeNode<F> = {
            ...item(row, locale, language ?? "en"),
            translations: { displayName, seoTitle, seoDescription },
            children: [],
          };
          entry.into.push(node);
          next.push({ slug: row.fullSlug, into: node.children });
        }
      }
    }
    frontier = next;
  }
  return roots;
}
