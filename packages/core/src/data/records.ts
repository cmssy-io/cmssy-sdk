import type { CmssyConfig } from "../config";
import { isVerifiedPreviewUrl } from "../edit-request";
import { createCmssyClient } from "./client";
import type { GraphqlRequestOptions } from "./graphql-request";
import {
  DELIVERY_RECORDS_QUERY,
  type CmssyModelRecord,
  type CmssyRecordList,
  type CmssyRecordSort,
} from "./queries";

type RecordsConfig = Pick<
  CmssyConfig,
  "apiUrl" | "org" | "workspaceSlug" | "channel" | "apiToken" | "draftSecret"
>;

export interface FetchCmssyRecordsOptions extends Pick<
  GraphqlRequestOptions,
  "fetch" | "signal" | "retry"
> {
  filter?: Record<string, unknown>;
  sort?: CmssyRecordSort;
  locale?: string;
  limit?: number;
  offset?: number;
  after?: string;
  populate?: string[];
  preview?: boolean;
}

export type FetchCmssyRecordOptions = Omit<
  FetchCmssyRecordsOptions,
  "filter" | "limit" | "offset" | "after"
>;

export async function fetchCmssyRecords(
  config: RecordsConfig,
  modelSlug: string,
  options: FetchCmssyRecordsOptions = {},
): Promise<CmssyRecordList> {
  const { fetch, signal, retry, preview, ...variables } = options;
  const client = createCmssyClient({
    apiUrl: config.apiUrl,
    org: config.org,
    workspaceSlug: config.workspaceSlug,
    channel: config.channel,
    apiToken: config.apiToken,
  });
  const data = await client.queryScoped(
    DELIVERY_RECORDS_QUERY,
    {
      ...variables,
      modelSlug,
      previewSecret: preview ? config.draftSecret : null,
    },
    { fetch, signal, retry },
  );
  return data.public.model.records;
}

export async function fetchCmssyRecord(
  config: RecordsConfig,
  modelSlug: string,
  filter: Record<string, unknown>,
  options: FetchCmssyRecordOptions = {},
): Promise<CmssyModelRecord | null> {
  const records = await fetchCmssyRecords(config, modelSlug, {
    ...options,
    filter,
    limit: 1,
  });
  return records.items[0] ?? null;
}

async function previewFor(
  config: RecordsConfig,
  request: { url: string },
  preview: boolean | undefined,
): Promise<boolean> {
  return preview ?? isVerifiedPreviewUrl(new URL(request.url), config);
}

export async function getCmssyRecords(
  config: RecordsConfig,
  request: { url: string },
  modelSlug: string,
  options: FetchCmssyRecordsOptions = {},
): Promise<CmssyRecordList> {
  return fetchCmssyRecords(config, modelSlug, {
    ...options,
    retry: options.retry ?? "interactive",
    preview: await previewFor(config, request, options.preview),
  });
}

export async function getCmssyRecord(
  config: RecordsConfig,
  request: { url: string },
  modelSlug: string,
  filter: Record<string, unknown>,
  options: FetchCmssyRecordOptions = {},
): Promise<CmssyModelRecord | null> {
  return fetchCmssyRecord(config, modelSlug, filter, {
    ...options,
    retry: options.retry ?? "interactive",
    preview: await previewFor(config, request, options.preview),
  });
}
