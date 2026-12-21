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
  iterate,
  nextCursor,
  nextPage,
  pageSize,
  type ListResult,
  type Sort,
} from "./pagination";
import { fetchCmssyPageSummaries } from "./page-summaries";
import type { DataOf, FilterOf, SortKey } from "./resource-records";

type Text = Record<string, string> | string | null;
interface Row {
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
interface PageVariables {
  workspaceId: string;
  parentSlug?: string;
  pageType?: string;
  limit: number;
  offset: number;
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
export const PAGES_BY_TYPE_QUERY = typedOperation<
  {
    public: {
      page: { byType: { items: Row[]; hasMore: boolean; total: number } };
    };
  },
  PageVariables
>(
  `query DeliveryPages($workspaceId:String!, $parentSlug:String, $pageType:String, $limit:Int!, $offset:Int!, $locale:String, $search:String, $sortBy:PageSortBy, $customFieldFilters:[PageCustomFieldFilterInput!], $customFieldSort:PageCustomFieldSortInput, $includeDrafts:Boolean!, $previewSecret:String){
 public { page { byType(workspaceId:$workspaceId,parentSlug:$parentSlug,pageType:$pageType,limit:$limit,offset:$offset,locale:$locale,search:$search,sortBy:$sortBy,customFieldFilters:$customFieldFilters,customFieldSort:$customFieldSort,includeDrafts:$includeDrafts,previewSecret:$previewSecret) {
 items { id slug fullSlug pageType displayName seoTitle seoDescription publishedAt customFields }
 total hasMore
 } } }
}`,
);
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
  offset?: number;
} & (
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
  Row,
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
export function createPages<T>(runtime: DeliveryRuntime) {
  function get(path: string, options: RequestOptions = {}) {
    return runtime.read(
      async (o, workspaceId) =>
        fetchPage(runtime.config, path, {
          ...o,
          devToken: runtime.devToken,
          devPreview: Boolean(runtime.devToken),
          workspaceId: runtime.devToken ? await workspaceId() : undefined,
          previewSecret: runtime.previewSecret,
        }),
      options,
    );
  }
  async function getById(id: string, options: RequestOptions = {}) {
    if (runtime.previewSecret)
      throw new CmssyError("UNSUPPORTED", "cmssy: draft pages require a path");
    return runtime.read((o) => fetchPageById(runtime.config, id, o), options);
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
    const { parent, type, offset = 0, search, filter } = options;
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
      offset,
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
    const data = await runtime.execute(PAGES_BY_TYPE_QUERY, vars, request);
    const result = data.public.page.byType;
    const items = result.items.map((row) => {
      const customFields = Array.isArray(row.customFields)
        ? row.customFields
        : Object.entries(row.customFields).map(([fieldKey, value]) => ({
            fieldKey,
            value,
          }));
      return {
        ...row,
        customFields,
        displayName:
          text(row.displayName, locale, site.defaultLanguage ?? "en") ?? "",
        seoTitle: text(row.seoTitle, locale, site.defaultLanguage ?? "en"),
        seoDescription: text(
          row.seoDescription,
          locale,
          site.defaultLanguage ?? "en",
        ),
        fields: Object.fromEntries(
          customFields.map((f) => [f.fieldKey, f.value]),
        ) as Fields<T, K>,
      };
    });
    return nextPage({ ...result, items, nextCursor: null }, () =>
      list<K>({ ...options, offset: offset + items.length }),
    );
  }
  function all<K extends keyof T & string = never>(options: PageOptions<T, K>) {
    return iterate(() => list<K>(options));
  }
  return { get, getById, list, iterate: all, published };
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
