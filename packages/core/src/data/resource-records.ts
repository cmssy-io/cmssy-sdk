import { RECORDS_BY_IDS_QUERY } from "./block-content";
import {
  CmssyError,
  type DeliveryRuntime,
  type RequestOptions,
} from "./delivery-runtime";
import { typedOperation } from "./document";
import {
  MODEL_RECORDS_QUERY,
  type CmssyModelRecord,
  type ModelRecordsVariables,
} from "./queries";
import {
  deliverySort,
  iterate,
  nextCursor,
  nextPage,
  pageSize,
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
type Related<Models, Slug> = Pick<
  CmssyModelRecord<
    Slug extends keyof Models
      ? PopulatedData<Models[Slug]>
      : Record<string, unknown>
  >,
  "id" | "data" | "status" | "createdAt"
>;
type Selected<Models, M, P> = CmssyModelRecord<{
  [K in keyof DataOf<M>]: K extends P & keyof Relations<M>
    ? NonNullable<DataOf<M>[K]> extends readonly unknown[]
      ? Related<Models, Relations<M>[K]>[]
      : Related<Models, Relations<M>[K]> | null
    : DataOf<M>[K];
}>;
type Options<M, P> = RequestOptions & {
  filter?: FilterOf<M>;
  sort?: Sort<SortKey<M> | "status" | "createdAt" | "updatedAt">;
  locale?: string;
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
  async function get<S extends keyof Models & string>(
    model: S,
    id: string,
    options: RequestOptions & { locale?: string } = {},
  ): Promise<CmssyModelRecord<DataOf<Models[S]>> | null> {
    const data = await runtime.execute(
      RECORDS_BY_IDS_QUERY,
      {
        ids: [id],
        locale: options.locale ?? runtime.locale,
        previewSecret: runtime.previewSecret,
      },
      options,
    );
    const record = data.public.model.recordsByIds[0];
    if (!record) return null;
    // IDs can reference any model. Never type a different model as the requested one.
    const match = await modelIdentity(runtime, record.modelId, options);
    return match?.slug === model
      ? (record as CmssyModelRecord<DataOf<Models[S]>>)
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
  >(
    model: S,
    options: Options<Models[S], P> & Window = {},
  ): Promise<ListResult<Selected<Models, Models[S], P>>> {
    const { after, offset } = options;
    const variables = {
      ...selectors<Models[S], P>(model, options),
      after,
      offset,
      limit: pageSize(options.limit),
    };
    const data = await runtime.execute(MODEL_RECORDS_QUERY, variables, options);
    const result = data.public.model.records;
    return nextPage(
      { ...result, items: result.items as Selected<Models, Models[S], P>[] },
      () =>
        list<S, P>(model, {
          ...options,
          offset: undefined,
          after: nextCursor(result.nextCursor, after),
        }),
    );
  }
  async function findOne<
    S extends keyof Models & string,
    P extends RelationKey<Models[S]> = never,
  >(model: S, options: Options<Models[S], P> = {}) {
    const data = await runtime.execute(
      SINGLE_RECORD_QUERY,
      selectors<Models[S], P>(model, options),
      options,
    );
    return (
      (data.public.model.records.items[0] as
        Selected<Models, Models[S], P> | undefined) ?? null
    );
  }
  function all<
    S extends keyof Models & string,
    P extends RelationKey<Models[S]> = never,
  >(model: S, options: Options<Models[S], P> & Window = {}) {
    return iterate(() => list<S, P>(model, options));
  }
  return { get, list, findOne, iterate: all };
}
