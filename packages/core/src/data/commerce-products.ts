import { modelIdentity } from "./resource-records";
import type { CollectionData } from "@cmssy/types";
import type {
  CmssyBuyerPrice,
  CmssyPriceDisplayMode,
  CmssyPriceTier,
} from "./buyer-prices";
import {
  bindList,
  CmssyError,
  type DeliveryRuntime,
  type RequestOptions,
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
import type {
  DataOf,
  DefaultModels,
  FilterOf,
  SortKey,
} from "./resource-records";
import type {
  CmssyPriceWithheldReason,
  CmssyPublicPricedRecordData,
} from "./public-prices";

export interface CmssyProduct<Data = Record<string, unknown>> extends Omit<
  CmssyPublicPricedRecordData,
  "data"
> {
  data: Data;
  published: boolean;
  priceTiers: CmssyPriceTier[];
  variantPriceRange: { min: number; max: number } | null;
}

export type CmssyProductList<Data = Record<string, unknown>> = ListResult<
  CmssyProduct<Data>
>;

export interface CmssyProductVariant {
  id: string;
  sku: string | null;
  price: number;
  inventory: number | null;
  selectedOptions: { name: string; value: string }[];
  tiers: CmssyPriceTier[];
}

export type CmssyVariantPage = CollectionData<CmssyProductVariant>;

interface ProductFilters {
  modelSlug: string;
  filter?: Record<string, unknown>;
  stockState?: "in" | "low" | "out";
  sku?: string;
  locale?: string;
  limit?: number;
  offset?: number;
  after?: string;
}

export type CmssyProductListOptions<
  Models = DefaultModels,
  Slug extends keyof Models & string = keyof Models & string,
> = RequestOptions &
  Pick<ProductFilters, "stockState" | "sku" | "locale" | "limit"> &
  ({ after?: string; offset?: never } | { offset?: number; after?: never }) & {
    modelSlug: Slug;
    filter?: FilterOf<Models[Slug]>;
    sort?: Sort<SortKey<Models[Slug]> | "status" | "createdAt" | "updatedAt">;
  };

export interface CmssyVariantOptions extends RequestOptions {
  /** Up to five detailed variants per request, including tiers and options. */
  limit?: number;
  offset?: number;
}

const PRODUCT_FIELDS = `
  id modelId data status published createdAt updatedAt
  available quantityIncrement variantCount
  variantPriceRange { min max }
  priceTiers { minQty price }
`;

interface ProductScope {
  workspaceId: string;
  previewSecret?: string;
}

type CatalogRelation<Model> = Model extends { relations: infer R }
  ? keyof R & string
  : keyof DataOf<Model> & string;

export type CmssyCatalogOptions<
  Models = DefaultModels,
  Slug extends keyof Models & string = keyof Models & string,
> = RequestOptions & {
  modelSlug: Slug;
  filter?: FilterOf<Models[Slug]>;
  search?: string;
  scope?: { field: CatalogRelation<Models[Slug]>; values: readonly string[] };
  facet?: {
    field: CatalogRelation<Models[Slug]>;
    values?: readonly string[];
    labels?: Record<string, string>;
  };
  stockStates?: readonly ("in" | "low" | "out")[];
  sku?: string;
  priceMin?: number;
  priceMax?: number;
  sort?: "title" | "price" | "-price";
  locale?: string;
  channel?: string;
  accessToken?: string;
  limit?: number;
  offset?: number;
};

export interface CmssyCatalogPage<Data = Record<string, unknown>> {
  items: { record: CmssyProduct<Data>; price: CmssyBuyerPrice | null }[];
  total: number;
  hasMore: boolean;
  currency: string | null;
  displayMode: CmssyPriceDisplayMode;
  priceWithheld: CmssyPriceWithheldReason | null;
  nextChangeAt: string | null;
  /** Server clock in milliseconds at the start of price resolution. */
  serverTime: number;
  facets: {
    values: Record<string, number>;
    stock: Record<string, number>;
    ceiling: number;
    bins: number[];
  };
  next(): Promise<CmssyCatalogPage<Data> | null>;
}

type CatalogVariables = ProductScope & {
  modelSlug: string;
  channel?: string;
  filter?: Record<string, unknown>;
  sku?: string;
  locale?: string;
  search?: string;
  scopeField?: string;
  scopeValues?: readonly string[];
  facetField?: string;
  facetValues?: readonly string[];
  facetLabels?: Record<string, string>;
  stockStates?: readonly string[];
  priceMin?: number;
  priceMax?: number;
  sort?: string;
  limit: number;
  offset: number;
};

const CATALOG_ARGS = `(
  $workspaceId: String!, $modelSlug: String!, $channel: String, $locale: String,
  $previewSecret: String, $filter: JSON, $search: String, $sku: String,
  $scopeField: String, $scopeValues: [String!], $facetField: String,
  $facetValues: [String!], $facetLabels: JSON, $stockStates: [String!],
  $priceMin: Int, $priceMax: Int, $sort: String, $limit: Int!, $offset: Int!
)`;
const CATALOG_FIELDS = `catalog(
  workspaceId: $workspaceId, modelSlug: $modelSlug, channel: $channel, locale: $locale,
  previewSecret: $previewSecret, filter: $filter, search: $search, sku: $sku,
  scopeField: $scopeField, scopeValues: $scopeValues, facetField: $facetField,
  facetValues: $facetValues, facetLabels: $facetLabels, stockStates: $stockStates,
  priceMin: $priceMin, priceMax: $priceMax, sort: $sort, limit: $limit, offset: $offset
) {
  total hasMore currency displayMode priceWithheld nextChangeAt serverTime facets
  items {
    record { ${PRODUCT_FIELDS} }
    price {
      recordId variantKey currency price priceMax listed basePrice source listSource
      minQuantity maxQuantity increment tiers { minQty price }
      displayMode taxRate taxTreatmentKind
      priceAmount { net tax gross }
      priceMaxAmount { net tax gross }
      basePriceAmount { net tax gross }
    }
  }
}`;
type CatalogResult = { catalog: Omit<CmssyCatalogPage, "next"> };
export const PRODUCT_CATALOG_QUERY = typedOperation<
  { public: { pricing: CatalogResult } },
  CatalogVariables
>(
  `query ProductCatalog${CATALOG_ARGS} { public { pricing { ${CATALOG_FIELDS} } } }`,
);
export const MEMBER_CATALOG_QUERY = typedOperation<
  { account: CatalogResult },
  CatalogVariables
>(`query MemberCatalog${CATALOG_ARGS} { account { ${CATALOG_FIELDS} } }`);

export const COMMERCE_PRODUCT_QUERY = typedOperation<
  { public: { model: { recordsByIds: CmssyProduct[] } } },
  ProductScope & { ids: string[]; locale?: string }
>(`query CommerceProduct(
  $workspaceId: String!, $ids: [String!]!, $locale: String, $previewSecret: String
) {
  public {
    model {
      recordsByIds(
        workspaceId: $workspaceId, ids: $ids, locale: $locale, previewSecret: $previewSecret
      ) { ${PRODUCT_FIELDS} }
    }
  }
}`);

export const COMMERCE_PRODUCTS_QUERY = typedOperation<
  { public: { model: { records: Omit<CmssyProductList, "next"> } } },
  ProductScope & ProductFilters & { sort?: string }
>(`query CommerceProducts(
  $workspaceId: String!, $modelSlug: String!, $filter: JSON, $sort: String,
  $stockState: String, $sku: String, $locale: String, $limit: Int, $offset: Int,
  $after: String, $previewSecret: String
) {
  public {
    model {
      records(
        workspaceId: $workspaceId, modelSlug: $modelSlug, filter: $filter, sort: $sort,
        stockState: $stockState, sku: $sku, locale: $locale, limit: $limit, offset: $offset,
        after: $after, previewSecret: $previewSecret
      ) {
        items { ${PRODUCT_FIELDS} }
        total hasMore nextCursor
      }
    }
  }
}`);

interface VariantRecord {
  variantCount: number;
  variants: CmssyProductVariant[];
}

export const COMMERCE_VARIANTS_QUERY = typedOperation<
  { public: { model: { recordsByIds: VariantRecord[] } } },
  ProductScope & { ids: string[]; limit: number; offset: number }
>(`query CommerceVariants(
  $workspaceId: String!, $ids: [String!]!, $limit: Int!, $offset: Int!, $previewSecret: String
) {
  public {
    model {
      recordsByIds(workspaceId: $workspaceId, ids: $ids, previewSecret: $previewSecret) {
        variantCount
        variants(limit: $limit, offset: $offset) {
          id sku price inventory
          selectedOptions { name value }
          tiers { minQty price }
        }
      }
    }
  }
}`);

// Delivery charges recordsByIds for 50 rows even with one id. Each variant
// includes up to 20 option pairs and 10 tiers. Stay below the 20k budget.
const MAX_DETAILED_VARIANTS = 5;

export function createProducts<Models>(runtime: DeliveryRuntime) {
  async function catalog<Slug extends keyof Models & string>(
    options: CmssyCatalogOptions<Models, Slug>,
  ): Promise<CmssyCatalogPage<DataOf<Models[Slug]>>> {
    options = bindList(runtime, options);
    const { scope, facet, accessToken, offset = 0 } = options;
    if (!Number.isInteger(offset) || offset < 0 || offset > 10_000)
      throw new CmssyError(
        "PAGINATION_ERROR",
        "cmssy: catalog offset must be from 0 to 10000. Narrow the filter.",
      );
    if (accessToken !== undefined && !accessToken.trim())
      throw new CmssyError(
        "BAD_USER_INPUT",
        "cmssy: expected a member access token",
      );
    const variables = {
      modelSlug: options.modelSlug,
      channel: options.channel ?? runtime.config.channel,
      locale: options.locale ?? runtime.locale,
      previewSecret: runtime.previewSecret,
      filter: options.filter as Record<string, unknown> | undefined,
      search: options.search,
      sku: options.sku,
      scopeField: scope?.field,
      scopeValues: scope?.values,
      facetField: facet?.field,
      facetValues: facet?.values,
      facetLabels: facet?.labels,
      stockStates: options.stockStates,
      priceMin: options.priceMin,
      priceMax: options.priceMax,
      sort: options.sort,
      limit: pageSize(options.limit),
      offset,
    };
    const request = options;
    const { catalog: page } = accessToken
      ? (
          await runtime.execute(MEMBER_CATALOG_QUERY, variables, {
            ...request,
            cache: "no-store",
            headers: {
              ...request.headers,
              authorization: `Bearer ${accessToken.trim()}`,
            },
          })
        ).account
      : (await runtime.execute(PRODUCT_CATALOG_QUERY, variables, request))
          .public.pricing;
    if (
      !Array.isArray(page?.items) ||
      page.items.length > variables.limit ||
      typeof page.hasMore !== "boolean" ||
      (page.hasMore && !page.items.length)
    )
      throw new CmssyError("PAGINATION_ERROR", "cmssy: invalid catalog page");
    const count = page.items.length;
    return {
      ...page,
      items: page.items as CmssyCatalogPage<DataOf<Models[Slug]>>["items"],
      async next() {
        return page.hasMore
          ? catalog<Slug>({ ...options, offset: offset + count })
          : null;
      },
    };
  }

  async function list<Slug extends keyof Models & string>(
    options: CmssyProductListOptions<Models, Slug>,
  ): Promise<CmssyProductList<DataOf<Models[Slug]>>> {
    options = bindList(runtime, options);
    const {
      modelSlug,
      filter,
      stockState,
      sku,
      sort,
      limit,
      offset,
      after,
      locale,
    } = options;
    const result = await runtime.execute(
      COMMERCE_PRODUCTS_QUERY,
      {
        modelSlug,
        filter: filter as Record<string, unknown> | undefined,
        stockState,
        sku,
        limit: pageSize(limit),
        offset,
        after,
        locale: locale ?? runtime.locale,
        sort: deliverySort(sort),
        previewSecret: runtime.previewSecret,
      },
      options,
    );
    const page = result.public.model.records;
    return nextPage(
      { ...page, items: page.items as CmssyProduct<DataOf<Models[Slug]>>[] },
      () =>
        list<Slug>({
          ...options,
          offset: undefined,
          after: nextCursor(page.nextCursor, after),
        }),
    );
  }

  return {
    /** Read a product record by id. Use variants() for its individual SKUs. */
    async get(
      id: string,
      {
        locale = runtime.locale,
        ...options
      }: RequestOptions & { locale?: string } = {},
    ) {
      const result = await runtime.execute(
        COMMERCE_PRODUCT_QUERY,
        { ids: [id], locale, previewSecret: runtime.previewSecret },
        options,
      );
      const product = result.public.model.recordsByIds[0];
      if (!product) return null;
      const model = await modelIdentity(runtime, product.modelId, options);
      return model?.productRoles ? product : null;
    },

    list,
    catalog,
    iterate<Slug extends keyof Models & string>(
      options: CmssyProductListOptions<Models, Slug> & IterationOptions,
    ) {
      return iterate(bindList(runtime,options), list<Slug>);
    },

    async variants(
      id: string,
      {
        offset = 0,
        limit = MAX_DETAILED_VARIANTS,
        ...options
      }: CmssyVariantOptions = {},
    ): Promise<CmssyVariantPage | null> {
      if (!Number.isInteger(offset) || offset < 0) {
        throw new RangeError(
          "cmssy: variants offset must be a non-negative integer",
        );
      }
      const result = await runtime.execute(
        COMMERCE_VARIANTS_QUERY,
        {
          ids: [id],
          limit: pageSize(limit, MAX_DETAILED_VARIANTS),
          offset,
          previewSecret: runtime.previewSecret,
        },
        options,
      );
      const record = result.public.model.recordsByIds[0];
      if (!record) return null;
      const { variants: items, variantCount: total } = record;
      return { items, total, hasMore: offset + items.length < total };
    },
  };
}
