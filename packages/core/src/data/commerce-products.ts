import { modelIdentity } from "./resource-records";
import type { CollectionData } from "@cmssy/types";
import type { CmssyPriceTier } from "./buyer-prices";
import type { DeliveryRuntime, RequestOptions } from "./delivery-runtime";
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
import type {
  DataOf,
  DefaultModels,
  FilterOf,
  SortKey,
} from "./resource-records";
import type { CmssyPublicPricedRecordData } from "./public-prices";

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
  async function list<Slug extends keyof Models & string>(
    options: CmssyProductListOptions<Models, Slug>,
  ): Promise<CmssyProductList<DataOf<Models[Slug]>>> {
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
    iterate<Slug extends keyof Models & string>(
      options: CmssyProductListOptions<Models, Slug>,
    ) {
      return iterate(() => list<Slug>(options));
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
