import {
  fetchPage,
  fetchPageById,
  fetchLayouts,
  type CmssyPageSummary,
} from "../content/content-client";
import {
  type DeliveryRuntime,
  type RequestOptions,
  CmssyError,
} from "./delivery-runtime";
import { typedOperation } from "./document";
import {
  deliverySort,
  nextCursor,
  nextPage,
  pageSize,
  type ListResult,
  type Sort,
} from "./pagination";
import { fetchCmssyPageSummaries } from "./page-summaries";
import type { DataOf, FilterOf, SortKey } from "./resource-records";
import { pageTree, type TreeOptions, type PageTreeNode } from "./page-tree";
export type { PageTreeNode } from "./page-tree";

type Text = Record<string, string> | string | null;
export interface PageRow {
  id: string;
  slug: string;
  fullSlug: string;
  pageType: string;
  publishedAt: string | null;
  displayName: Text;
  seoTitle: Text;
  seoDescription: Text;
  customFields:
    { fieldKey: string; value: unknown }[] | Record<string, unknown>;
}
export interface PageVariables {
  workspaceId: string;
  parentSlug?: string;
  pageType?: string;
  limit: number;
  search?: string;
  locale?: string;
  sortBy?: "publishedAt_desc" | "order_asc";
  customFieldSort?: { fieldKey: string; direction: "asc" | "desc" };
  customFieldFilters?: Array<{
    fieldKey: string;
    value: string | number | boolean;
  }>;
  previewSecret?: string;
  includeDrafts: boolean;
}
export interface PageRows {
  items: PageRow[];
  total: number;
  hasMore: boolean;
  nextCursor?: string | null;
}
type PageResponse = { public: { page: { byType: PageRows } } };
export const PAGES_BY_TYPE_QUERY = typedOperation<
  PageResponse,
  PageVariables & { offset: number }
>(
  `query DeliveryPages($workspaceId:String!, $parentSlug:String, $pageType:String, $limit:Int!, $offset:Int!, $locale:String, $search:String, $sortBy:PageSortBy, $customFieldFilters:[PageCustomFieldFilterInput!], $customFieldSort:PageCustomFieldSortInput, $includeDrafts:Boolean!, $previewSecret:String){
 public { page { byType(workspaceId:$workspaceId,parentSlug:$parentSlug,pageType:$pageType,limit:$limit,offset:$offset,locale:$locale,search:$search,sortBy:$sortBy,customFieldFilters:$customFieldFilters,customFieldSort:$customFieldSort,includeDrafts:$includeDrafts,previewSecret:$previewSecret) {
 items { id slug fullSlug pageType displayName seoTitle seoDescription publishedAt customFields }
 total hasMore
 } } }
}`,
);
export const PAGES_BY_TYPE_CURSOR_QUERY = typedOperation<
  PageResponse,
  PageVariables & { after?: string }
>(
  `query DeliveryPagesCursor($workspaceId:String!, $parentSlug:String, $pageType:String, $limit:Int!, $after:String, $locale:String, $search:String, $sortBy:PageSortBy, $customFieldFilters:[PageCustomFieldFilterInput!], $customFieldSort:PageCustomFieldSortInput, $includeDrafts:Boolean!, $previewSecret:String){
 public { page { byType(workspaceId:$workspaceId,parentSlug:$parentSlug,pageType:$pageType,limit:$limit,after:$after,locale:$locale,search:$search,sortBy:$sortBy,customFieldFilters:$customFieldFilters,customFieldSort:$customFieldSort,includeDrafts:$includeDrafts,previewSecret:$previewSecret) {
 items { id slug fullSlug pageType displayName seoTitle seoDescription publishedAt customFields }
 total hasMore nextCursor
 } } }
}`,
);
async function readWindow(
  runtime: DeliveryRuntime,
  request: RequestOptions,
  vars: PageVariables,
  cursor: boolean,
  offset: number,
  after?: string,
) {
  const data = cursor
    ? await runtime.execute(
        PAGES_BY_TYPE_CURSOR_QUERY,
        { ...vars, after },
        request,
      )
    : await runtime.execute(PAGES_BY_TYPE_QUERY, { ...vars, offset }, request);
  return data.public.page.byType;
}

type PageSort =
  | { publishedAt: "desc"; order?: never }
  | { order: "asc"; publishedAt?: never };
type FieldSort<K extends string> = Sort<Exclude<K, "order" | "publishedAt">> & {
  order?: never;
  publishedAt?: never;
};
type PageOptions<T, K extends keyof T & string> = RequestOptions & {
  locale?: string;
  search?: string;
  limit?: number;
} & (
    | { pagination?: "offset"; offset?: number; after?: never }
    | { pagination?: "cursor"; after?: string; offset?: never }
  ) &
  (
    | { parent: string; type?: never; filter?: never; sort?: PageSort }
    | {
        type: K;
        parent?: string;
        filter?: FilterOf<T[K]>;
        sort?: PageSort | FieldSort<SortKey<T[K]>>;
      }
  );
// A parent alone may contain unrelated page types, even when only one
// page schema was generated. Narrow custom fields only for an explicit type.
type Fields<T, K extends keyof T> = [K] extends [never]
  ? Record<string, unknown>
  : Partial<DataOf<T[K]>>;
export interface PageItem<F = Record<string, unknown>> extends Omit<
  PageRow,
  "displayName" | "seoTitle" | "seoDescription" | "customFields"
> {
  customFields: { fieldKey: string; value: unknown }[];
  displayName: string;
  seoTitle: string | null;
  seoDescription: string | null;
  fields: F;
}
function text(value: Text, locale: string | undefined, fallback: string) {
  if (!value || typeof value === "string") return value ?? null;
  return (
    value[locale ?? fallback] ||
    value[fallback] ||
    Object.values(value).find(Boolean) ||
    null
  );
}
function pageItem<F>(
  row: PageRow,
  locale: string | undefined,
  fallback: string,
): PageItem<F> {
  const customFields = Array.isArray(row.customFields)
    ? row.customFields
    : Object.entries(row.customFields).map(([fieldKey, value]) => ({
        fieldKey,
        value,
      }));
  return {
    ...row,
    customFields,
    displayName: text(row.displayName, locale, fallback) ?? "",
    seoTitle: text(row.seoTitle, locale, fallback),
    seoDescription: text(row.seoDescription, locale, fallback),
    fields: Object.fromEntries(
      customFields.map((f) => [f.fieldKey, f.value]),
    ) as F,
  };
}

export function createPages<T>(runtime: DeliveryRuntime) {
  function one(read: typeof fetchPageById) {
    return (value: string, options: RequestOptions = {}) =>
      runtime.read(
        async (o, workspaceId) =>
          read(runtime.config, value, {
            ...o,
            devToken: runtime.devToken,
            devPreview: Boolean(runtime.devToken),
            workspaceId: runtime.devToken ? await workspaceId() : undefined,
            previewSecret: runtime.previewSecret,
          }),
        options,
      );
  }
  async function published(
    options: RequestOptions & { limit?: number; after?: string } = {},
  ): Promise<ListResult<CmssyPageSummary>> {
    if (runtime.previewSecret)
      throw new CmssyError(
        "UNSUPPORTED",
        "cmssy: use type or parent for draft lists",
      );
    const page = await runtime.read(
      (o) =>
        fetchCmssyPageSummaries(runtime.config, {
          ...o,
          limit: pageSize(options.limit, 100),
          after: options.after,
        }),
      options,
    );
    return nextPage(page, () =>
      published({
        ...options,
        after: nextCursor(page.nextCursor, options.after),
      }),
    );
  }
  async function list<K extends keyof T & string = never>(
    options: PageOptions<T, K>,
  ): Promise<ListResult<PageItem<Fields<T, K>>>> {
    const { parent, type, offset = 0, search, filter, after } = options;
    const pagination =
      options.pagination ?? (after === undefined ? "offset" : "cursor");
    const cursor = pagination === "cursor";
    if (cursor ? options.offset !== undefined : after !== undefined)
      throw new TypeError("cmssy: use either offset or cursor pagination");
    if (after !== undefined && (typeof after !== "string" || !after.trim()))
      throw new TypeError("cmssy: after requires a non-empty cursor");
    if (!parent && !type)
      throw new TypeError("cmssy: pages.list requires a parent or type");
    if (!Number.isInteger(offset) || offset < 0)
      throw new RangeError("cmssy: offset must be a non-negative integer");
    if (offset > 10000)
      throw new CmssyError(
        "PAGINATION_ERROR",
        "cmssy: narrow the page query before offset 10000",
      );
    const locale = options.locale ?? runtime.locale;
    const sort = deliverySort(options.sort);
    const custom = Object.entries(options.sort ?? {})[0];
    if (
      custom &&
      (custom[0] === "order" || custom[0] === "publishedAt") &&
      sort !== "order_asc" &&
      sort !== "publishedAt_desc"
    )
      throw new TypeError(
        "cmssy: use order ascending or publishedAt descending",
      );
    const limit = pageSize(options.limit);
    const request = runtime.bind(options);
    const site = await runtime.identity(request);
    const vars: PageVariables = {
      workspaceId: site.id,
      parentSlug: parent,
      pageType: type,
      locale,
      limit,
      search,
      includeDrafts: !!runtime.previewSecret,
      previewSecret: runtime.previewSecret,
      customFieldFilters: filter
        ? Object.entries(filter).map(([fieldKey, value]) => {
            if (
              typeof value !== "string" &&
              typeof value !== "number" &&
              typeof value !== "boolean"
            )
              throw new TypeError("cmssy: expected a scalar page filter");
            return { fieldKey, value };
          })
        : undefined,
    };
    if (sort === "order_asc" || sort === "publishedAt_desc") vars.sortBy = sort;
    else if (custom)
      vars.customFieldSort = { fieldKey: custom[0], direction: custom[1] };
    async function read(
      skip: number,
      token?: string,
    ): Promise<ListResult<PageItem<Fields<T, K>>>> {
      const result = await readWindow(
        runtime,
        request,
        vars,
        cursor,
        skip,
        token,
      );
      if (!Array.isArray(result?.items) || typeof result.hasMore !== "boolean")
        throw new CmssyError("INVALID_RESPONSE", "cmssy: invalid page list");
      const next =
        cursor && result.hasMore
          ? nextCursor(result.nextCursor ?? null, token)
          : null;
      const items = result.items.map((row) =>
        pageItem<Fields<T, K>>(row, locale, site.defaultLanguage ?? "en"),
      );
      return nextPage({ ...result, items, nextCursor: next }, async () => {
        if (next !== null) return read(0, next);
        if (skip + items.length > 10000)
          throw new CmssyError(
            "PAGINATION_ERROR",
            "cmssy: narrow the page query before offset 10000",
          );
        return read(skip + items.length);
      });
    }
    return read(offset, after);
  }

  async function* all<K extends keyof T & string = never>(
    options: PageOptions<T, K>,
  ) {
    const seen = new Set<string>();
    if (options.after) seen.add(options.after);
    let result: ListResult<PageItem<Fields<T, K>>> | null = await list(options);
    while (result) {
      if (result.nextCursor) {
        if (seen.has(result.nextCursor))
          throw new CmssyError(
            "PAGINATION_ERROR",
            "cmssy: repeated page cursor",
          );
        seen.add(result.nextCursor);
      }
      yield* result.items;
      result = await result.next();
    }
  }

  function tree<K extends keyof T & string = never>(
    options: TreeOptions<K>,
  ): Promise<PageTreeNode<Fields<T, K>>[]> {
    return pageTree<Fields<T, K>>(runtime, options, readWindow, pageItem);
  }
  return {
    get: one(fetchPage),
    getById: one(fetchPageById),
    list,
    iterate: all,
    published,
    tree,
  };
}
export function createLayouts(runtime: DeliveryRuntime) {
  return {
    get: (path: string, options?: RequestOptions) =>
      runtime.read(
        (o) =>
          fetchLayouts(runtime.config, path, {
            ...o,
            previewSecret: runtime.previewSecret,
          }),
        options,
      ),
  };
}
