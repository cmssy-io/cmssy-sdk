import {
  fetchPage,
  fetchPageById,
  fetchLayouts,
  type CmssyPageSummary,
} from "../content/content-client";
import {
  type DeliveryRuntime,
  type RequestOptions,
  bindList,
  CmssyError,
} from "./delivery-runtime";
import { typedOperation } from "./document";
import {
  deliverySort,
  iterate,
  nextCursor,
  nextPage,
  pageSize,
  type IterationOptions,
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
type PageResponse = {
  public: {
    siteConfig: { defaultLanguage: string } | null;
    page: { byType: PageRows };
  };
};
export const PAGES_BY_TYPE_QUERY = typedOperation<
  PageResponse,
  PageVariables & { offset: number }
>(
  `query DeliveryPages($parentSlug:String, $pageType:String, $limit:Int!, $offset:Int!, $locale:String, $search:String, $sortBy:PageSortBy, $customFieldFilters:[PageCustomFieldFilterInput!], $customFieldSort:PageCustomFieldSortInput, $includeDrafts:Boolean!, $previewSecret:String){
 public { siteConfig { defaultLanguage } page { byType(parentSlug:$parentSlug,pageType:$pageType,limit:$limit,offset:$offset,locale:$locale,search:$search,sortBy:$sortBy,customFieldFilters:$customFieldFilters,customFieldSort:$customFieldSort,includeDrafts:$includeDrafts,previewSecret:$previewSecret) {
 items { id slug fullSlug pageType displayName seoTitle seoDescription publishedAt customFields }
 total hasMore
 } } }
}`,
);
export const PAGES_BY_TYPE_CURSOR_QUERY = typedOperation<
  PageResponse,
  PageVariables & { after?: string }
>(
  `query DeliveryPagesCursor($parentSlug:String, $pageType:String, $limit:Int!, $after:String, $locale:String, $search:String, $sortBy:PageSortBy, $customFieldFilters:[PageCustomFieldFilterInput!], $customFieldSort:PageCustomFieldSortInput, $includeDrafts:Boolean!, $previewSecret:String){
 public { siteConfig { defaultLanguage } page { byType(parentSlug:$parentSlug,pageType:$pageType,limit:$limit,after:$after,locale:$locale,search:$search,sortBy:$sortBy,customFieldFilters:$customFieldFilters,customFieldSort:$customFieldSort,includeDrafts:$includeDrafts,previewSecret:$previewSecret) {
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
  return {
    rows: data.public.page.byType,
    language: data.public.siteConfig?.defaultLanguage ?? "en",
  };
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
        (o) =>
          read(runtime.config, value, {
            ...o,
            devToken: runtime.devToken,
            devPreview: Boolean(runtime.devToken),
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
  async function windows<K extends keyof T & string>(
    options: PageOptions<T, K>,
    walk: { language?: string },
  ): Promise<ListResult<PageItem<Fields<T, K>>>> {
    const request = bindList(runtime, options, "pages");
    const { parent, type, offset = 0, search, filter, after } = request;
    const pagination =
      request.pagination ?? (after === undefined ? "offset" : "cursor");
    const cursor = pagination === "cursor";
    if (cursor ? request.offset !== undefined : after !== undefined)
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
    const locale = request.locale ?? runtime.locale;
    const sort = deliverySort(request.sort);
    const custom = Object.entries(request.sort ?? {})[0];
    if (
      custom &&
      (custom[0] === "order" || custom[0] === "publishedAt") &&
      sort !== "order_asc" &&
      sort !== "publishedAt_desc"
    )
      throw new TypeError(
        "cmssy: use order ascending or publishedAt descending",
      );
    const limit = pageSize(request.limit);
    const customFieldFilters = filter
      ? Object.entries(filter).map(([fieldKey, value]) => {
          if (
            typeof value !== "string" &&
            typeof value !== "number" &&
            typeof value !== "boolean"
          )
            throw new TypeError("cmssy: expected a scalar page filter");
          return { fieldKey, value };
        })
      : undefined;
    const vars: PageVariables = {
      parentSlug: parent,
      pageType: type,
      locale,
      limit,
      search,
      includeDrafts: !!runtime.previewSecret,
      previewSecret: runtime.previewSecret,
      customFieldFilters,
    };
    if (sort === "order_asc" || sort === "publishedAt_desc") vars.sortBy = sort;
    else if (custom)
      vars.customFieldSort = { fieldKey: custom[0], direction: custom[1] };
    async function read(
      skip: number,
      token?: string,
    ): Promise<ListResult<PageItem<Fields<T, K>>>> {
      const { rows: result, language } = await readWindow(
        runtime,
        request,
        vars,
        cursor,
        skip,
        token,
      );
      if (!Array.isArray(result?.items) || typeof result.hasMore !== "boolean")
        throw new CmssyError("INVALID_RESPONSE", "cmssy: invalid page list");
      const fallback = (walk.language ??= language);
      const next =
        cursor && result.hasMore
          ? nextCursor(result.nextCursor ?? null, token)
          : null;
      const items = result.items.map((row) =>
        pageItem<Fields<T, K>>(row, locale, fallback),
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

  function list<K extends keyof T & string = never>(
    options: PageOptions<T, K>,
  ) {
    return windows<K>(options, {});
  }

  function all<K extends keyof T & string = never>(
    options: PageOptions<T, K> & IterationOptions,
  ) {
    const request = bindList(runtime, options, "pages");
    const walk = {};
    return iterate(
      request,
      (window: typeof request) => windows<K>(window, walk),
      request.pagination !== "cursor" && request.after === undefined,
    );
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
