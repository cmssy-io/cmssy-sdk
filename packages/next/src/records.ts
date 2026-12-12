import { draftMode } from "next/headers";
import {
  fetchCmssyRecord,
  fetchCmssyRecords,
  type CmssyConfig,
  type CmssyModelRecord,
  type CmssyRecordList,
  type FetchCmssyRecordOptions,
  type FetchCmssyRecordsOptions,
} from "@cmssy/core";
import { cmssyCachedFetch, type CmssyDataCacheOptions } from "./data-cache";
import { applyCmssyRecordDraft } from "./record-draft";
import { nextRetryMode } from "./retry-mode";

export interface GetCmssyRecordsOptions extends FetchCmssyRecordsOptions {
  cache?: CmssyDataCacheOptions;
}

export interface GetCmssyRecordOptions extends FetchCmssyRecordOptions {
  cache?: CmssyDataCacheOptions;
}

async function draftModeEnabled(): Promise<boolean> {
  try {
    return (await draftMode()).isEnabled;
  } catch {
    return false;
  }
}

async function withPreview<Options extends GetCmssyRecordOptions>(
  options: Options,
): Promise<Omit<Options, "cache">> {
  const { cache, ...rest } = options;
  return {
    ...rest,
    fetch: rest.fetch ?? (cache ? cmssyCachedFetch(cache) : undefined),
    retry: rest.retry ?? nextRetryMode(),
    preview: rest.preview ?? (await draftModeEnabled()),
  };
}

export async function getCmssyRecords(
  config: CmssyConfig,
  modelSlug: string,
  options: GetCmssyRecordsOptions = {},
): Promise<CmssyRecordList> {
  return fetchCmssyRecords(config, modelSlug, await withPreview(options));
}

export async function getCmssyRecord(
  config: CmssyConfig,
  modelSlug: string,
  filter: Record<string, unknown>,
  options: GetCmssyRecordOptions = {},
): Promise<CmssyModelRecord | null> {
  const record = await fetchCmssyRecord(
    config,
    modelSlug,
    filter,
    await withPreview(options),
  );
  if (!record || options.preview === false) return record;
  return applyCmssyRecordDraft(
    config,
    record,
    options.locale === undefined ? {} : { locale: options.locale },
  );
}
