import { RECORDS_BY_IDS_QUERY, type RecordsByIdsResult, type RecordsByIdsVariables } from "./block-content";
import {
  bindList,
  CmssyError,
  type DeliveryRuntime,
  type RequestOptions,
} from "./delivery-runtime";
import { typedOperation, withoutWorkspaceId } from "./document";
import {
  MODEL_RECORDS_QUERY,
  type CmssyModelRecord,
  type ModelRecordsVariables,
  type ModelRecordsResult,
} from "./queries";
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

export type DefaultModels = Record<string, Record<string, unknown>>;
export type DataOf<M> = M extends {
  data: infer D;
  filter: unknown;
  relations: unknown;
  sort: unknown;
}
  ? D
  : M;
export type FilterOf<M> = M extends { filter: infer F; relations: unknown }
  ? F
  : Partial<M>;
export type SortKey<M> = M extends {
  sort: infer K extends string;
  relations: unknown;
}
  ? K
  : keyof M & string;
type Relations<M> = M extends { relations: infer R }
  ? R
  : string extends keyof M
    ? Record<string, string>
    : never;
type RelationKey<M> = [Relations<M>] extends [never]
  ? never
  : keyof Relations<M> & string;
type PopulatedData<M> = M extends { populatedData: infer D } ? D : DataOf<M>;
export type RecordTranslations = "legacy" | "localized" | "raw";
type RawData<M> = M extends { populatedData: infer D }
  ? D
  : { [K in keyof DataOf<M>]: unknown };
type RootData<M, T> = T extends "raw" ? RawData<M> : DataOf<M>;
type RelationData<M, T> = T extends "localized" ? DataOf<M>
  : T extends "raw" ? RawData<M> : PopulatedData<M>;
type Related<Models, Slug, T> = Pick<
  CmssyModelRecord<
    Slug extends keyof Models
      ? RelationData<Models[Slug], T>
      : Record<string, unknown>
  >,
  "id" | "data" | "status" | "createdAt"
>;
type Selected<Models, M, P, T> = CmssyModelRecord<{
  [K in keyof RootData<M, T>]: K extends P & keyof Relations<M>
    ? K extends keyof DataOf<M>
      ? NonNullable<DataOf<M>[K]> extends readonly unknown[]
        ? Related<Models, Relations<M>[K], T>[]
        : Related<Models, Relations<M>[K], T> | null
      : never
    : RootData<M, T>[K];
}>;
type Options<M, P, T = RecordTranslations> = RequestOptions & {
  filter?: FilterOf<M>;
  sort?: Sort<SortKey<M> | "status" | "createdAt" | "updatedAt">;
  locale?: string;
  translations?: T;
  populate?: readonly P[];
};
type Window = { limit?: number } & (
  { after?: string; offset?: never } | { offset?: number; after?: never }
);

interface Identity {
  id: string;
  slug: string;
  productRoles: { price: string } | null;
}

export const DELIVERY_RECORDS_QUERY = typedOperation<
  ModelRecordsResult,
  Omit<ModelRecordsVariables, "workspaceId">
>(withoutWorkspaceId(MODEL_RECORDS_QUERY));

export const DELIVERY_RECORDS_BY_IDS_QUERY = typedOperation<
  RecordsByIdsResult,
  Omit<RecordsByIdsVariables, "workspaceId">
>(withoutWorkspaceId(RECORDS_BY_IDS_QUERY));

export const SINGLE_RECORD_QUERY = typedOperation<
  { public: { model: { records: { items: CmssyModelRecord[] } } } },
  Omit<ModelRecordsVariables, "limit" | "offset" | "after">
>(`query DeliveryFirstRecord($workspaceId:String!, $modelSlug:String!, $filter:JSON, $sort:String, $locale:String, $populate:[String!], $previewSecret:String){
  public { model {
    records(workspaceId:$workspaceId,modelSlug:$modelSlug,limit:1,filter:$filter,sort:$sort,locale:$locale,populate:$populate,previewSecret:$previewSecret) {
      items { id modelId data status createdAt updatedAt }
    }
  } }
}`);

type TranslationVariables = { translations: "RAW" | "LOCALIZED" };
function translationMode(mode?: RecordTranslations): TranslationVariables["translations"] | undefined {
  if (mode === "raw") return "RAW";
  if (mode === "localized") return "LOCALIZED";
  return undefined;
}

// Keep legacy documents valid on servers without RecordTranslationMode.
export const TRANSLATED_RECORDS_QUERY = typedOperation<
  ModelRecordsResult, ModelRecordsVariables & TranslationVariables
>(`query TranslatedRecords($workspaceId:String!, $modelSlug:String!, $filter:JSON, $sort:String, $locale:String, $populate:[String!], $previewSecret:String, $translations:RecordTranslationMode!, $limit:Int, $offset:Int, $after:String){
  public { model {
    records(workspaceId:$workspaceId,modelSlug:$modelSlug,limit:$limit,offset:$offset,after:$after,filter:$filter,sort:$sort,locale:$locale,populate:$populate,previewSecret:$previewSecret,translations:$translations) {
      items { id modelId data status createdAt updatedAt }
      total hasMore nextCursor
    }
  } }
}`);

export const TRANSLATED_RECORDS_BY_IDS_QUERY = typedOperation<
  RecordsByIdsResult, RecordsByIdsVariables & TranslationVariables
>(`query TranslatedRecordsByIds($workspaceId:String!, $ids:[String!]!, $locale:String, $previewSecret:String, $translations:RecordTranslationMode!) {
  public { model {
    recordsByIds(workspaceId:$workspaceId,ids:$ids,locale:$locale,previewSecret:$previewSecret,translations:$translations) {
      id modelId data status createdAt updatedAt
    }
  } }
}`);

export const MODEL_IDENTITIES_QUERY = typedOperation<
  { public: { model: { definitions: Identity[] } } },
  { workspaceId: string; offset: number }
>(`query ModelIdentities($workspaceId:String!, $offset:Int!){
  public { model { definitions(workspaceId:$workspaceId,limit:50,offset:$offset){id slug productRoles {price}} } }
}`);

export async function modelIdentity(
  runtime: DeliveryRuntime,
  modelId: string,
  options: RequestOptions,
) {
  // Normally one read (the current service caps definitions at 25).
  // Keep paging for deployments with a higher bound.
  const seen = new Set<string>();
  for (let offset = 0; ; offset += 50) {
    const result = await runtime.execute(
      MODEL_IDENTITIES_QUERY,
      { offset },
      options,
    );
    const defs = result.public.model.definitions;
    const match = defs.find((d) => d.id === modelId);
    if (match || defs.length < 50) return match;
    const first = defs[0]!.id;
    if (seen.has(first))
      throw new CmssyError(
        "PAGINATION_ERROR",
        "cmssy: model definitions did not advance",
      );
    seen.add(first);
  }
}

export function createRecords<Models>(runtime: DeliveryRuntime) {
  async function get<S extends keyof Models & string, T extends RecordTranslations = "legacy">(
    model: S,
    id: string,
    options: RequestOptions & { locale?: string; translations?: T } = {},
  ): Promise<CmssyModelRecord<RootData<Models[S], T>> | null> {
    const translations = translationMode(options.translations);
    const variables = {
      ids: [id],
      locale: options.locale ?? runtime.locale,
      previewSecret: runtime.previewSecret,
    };
    const data = translations
      ? await runtime.execute(TRANSLATED_RECORDS_BY_IDS_QUERY, { ...variables, translations }, options)
      : await runtime.execute(RECORDS_BY_IDS_QUERY, variables, options);
    const record = data.public.model.recordsByIds[0];
    if (!record) return null;
    // IDs can reference any model. Never type a different model as the requested one.
    const match = await modelIdentity(runtime, record.modelId, options);
    return match?.slug === model
      ? (record as CmssyModelRecord<RootData<Models[S], T>>)
      : null;
  }

  function selectors<M, P extends string>(
    model: string,
    options: Options<M, P>,
  ) {
    return {
      modelSlug: model,
      locale: options.locale ?? runtime.locale,
      filter: options.filter as Record<string, unknown> | undefined,
      sort: deliverySort(options.sort),
      populate: options.populate ? [...options.populate] : undefined,
      previewSecret: runtime.previewSecret ?? null,
    };
  }
  async function list<
    S extends keyof Models & string,
    P extends RelationKey<Models[S]> = never,
    T extends RecordTranslations = "legacy",
  >(
    model: S,
    options: Options<Models[S], P, T> & Window = {},
  ): Promise<ListResult<Selected<Models, Models[S], P, T>>> {
    options = bindList(runtime, options);
    const { after, offset } = options;
    const variables = {
      ...selectors<Models[S], P>(model, options),
      after,
      offset,
      limit: pageSize(options.limit),
    };
    const translations = translationMode(options.translations);
    const data = translations
      ? await runtime.execute(TRANSLATED_RECORDS_QUERY, { ...variables, translations }, options)
      : await runtime.execute(MODEL_RECORDS_QUERY, variables, options);
    const result = data.public.model.records;
    return nextPage(
      { ...result, items: result.items as Selected<Models, Models[S], P, T>[] },
      () =>
        list<S, P, T>(model, {
          ...options,
          offset: undefined,
          after: nextCursor(result.nextCursor, after),
        }),
    );
  }
  async function findOne<
    S extends keyof Models & string,
    P extends RelationKey<Models[S]> = never,
    T extends RecordTranslations = "legacy",
  >(model: S, options: Options<Models[S], P, T> = {}): Promise<Selected<Models, Models[S], P, T> | null> {
    if (translationMode(options.translations)) {
      const first = await list<S, P, T>(model, { ...options, limit: 1 });
      return first.items[0] ?? null;
    }
    const data = await runtime.execute(
      SINGLE_RECORD_QUERY,
      selectors<Models[S], P>(model, options),
      options,
    );
    return (
      (data.public.model.records.items[0] as
        Selected<Models, Models[S], P, T> | undefined) ?? null
    );
  }
  function all<
    S extends keyof Models & string,
    P extends RelationKey<Models[S]> = never,
    T extends RecordTranslations = "legacy",
  >(model: S, options: Options<Models[S], P, T> & Window & IterationOptions = {}) {
    return iterate(bindList(runtime,options), (window) => list<S, P, T>(model, window));
  }
  return { get, list, findOne, iterate: all };
}
