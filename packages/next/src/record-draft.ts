import { draftMode, headers } from "next/headers";
import {
  CMSSY_RECORD_DRAFT_HEADER,
  CMSSY_RECORD_DRAFT_PROXY_HEADER,
  resolveCmssyRecordDraft,
  type CmssyConfig,
  type CmssyNumericDraftField,
  type CmssyRecordDraftReason,
  type CmssyRecordDraftResult,
  type ResolvedCmssyRecordDraft,
} from "@cmssy/core";
import { perRequest } from "./per-request";

export interface ApplyCmssyRecordDraftOptions<Key extends string = never> {
  /** Existing numeric fields that can display signed nonnegative amounts in preview. */
  numericFields?: readonly Key[];
  locale?: string;
}

interface AppliedStore {
  calls: number;
  digest: string | null;
  fields: Set<string>;
  reason: CmssyRecordDraftReason | undefined;
}

const requestAppliedStore = perRequest((): AppliedStore => ({
  calls: 0,
  digest: null,
  fields: new Set(),
  reason: undefined,
}));

const WARNINGS: Partial<Record<CmssyRecordDraftReason, string>> = {
  "headers-unavailable":
    "applyCmssyRecordDraft could not read the request headers. Call it after the fetch, " +
    "outside any `use cache` scope and outside unstable_cache.",
  "no-proxy":
    `this request did not pass through createCmssyProxy (no ${CMSSY_RECORD_DRAFT_PROXY_HEADER} request header). ` +
    "proxy.ts must export createCmssyProxy(cmssy) and its config.matcher must cover this path - copy cmssyProxyMatcher.",
  "not-applied":
    "CmssyRecordDraftPreview rendered before applyCmssyRecordDraft ran in this request. " +
    "Read the record with withCmssyRecordDraft(cmssy, record) and pass its `applied` to <CmssyRecordDraftPreview applied={applied} />.",
  "no-secret": "config.draftSecret is empty. Set CMSSY_DRAFT_SECRET.",
  malformed:
    "the draft on the request could not be read - it is too long or not a record draft.",
  "token-expired":
    "the draft's token had expired before the render. Check the clock on the server.",
  "token-invalid":
    "the draft's token did not verify against config.draftSecret. The site and the workspace must share one draft secret.",
  "other-locale":
    "the draft was typed in another language than the `locale` passed to applyCmssyRecordDraft.",
};

const warned = new Set<CmssyRecordDraftReason>();

export function warnCmssyRecordDraft(
  reason: CmssyRecordDraftReason | undefined,
): void {
  if (!reason || process.env.NODE_ENV === "production") return;
  const message = WARNINGS[reason];
  if (!message || warned.has(reason)) return;
  warned.add(reason);
  console.warn(
    `[cmssy] The editor cannot show unsaved record changes on this page: ${message}`,
  );
}

function refused<T>(
  record: T,
  reason: CmssyRecordDraftReason,
): ResolvedCmssyRecordDraft<T> {
  return { record, applied: { digest: null, fields: [], reason } };
}

async function resolve<
  T extends { id: string; data: unknown },
  K extends string,
>(
  config: Pick<CmssyConfig, "draftSecret">,
  record: T,
  options: ApplyCmssyRecordDraftOptions<CmssyNumericDraftField<T["data"], K>>,
): Promise<ResolvedCmssyRecordDraft<T>> {
  try {
    if (!(await draftMode()).isEnabled) {
      return refused(record, "draft-mode-off");
    }
  } catch {
    return refused(record, "draft-mode-off");
  }
  let requestHeaders: Awaited<ReturnType<typeof headers>>;
  try {
    requestHeaders = await headers();
  } catch {
    return refused(record, "headers-unavailable");
  }
  try {
    return await resolveCmssyRecordDraft<T, K>(record, {
      header: requestHeaders.get(CMSSY_RECORD_DRAFT_HEADER),
      proxy: requestHeaders.get(CMSSY_RECORD_DRAFT_PROXY_HEADER),
      draftSecret: config.draftSecret,
      numericFields: options.numericFields ?? [],
      ...(options.locale === undefined ? {} : { locale: options.locale }),
    });
  } catch {
    return refused(record, "malformed");
  }
}

function note(applied: CmssyRecordDraftResult): void {
  if (applied.reason === "draft-mode-off") return;
  warnCmssyRecordDraft(applied.reason);
  let store: AppliedStore;
  try {
    store = requestAppliedStore();
  } catch {
    return;
  }
  store.calls += 1;
  if (applied.digest !== null) {
    store.digest = applied.digest;
    store.reason = undefined;
    for (const field of applied.fields) store.fields.add(field);
  } else if (store.digest === null) {
    store.reason = applied.reason;
  }
}

export async function withCmssyRecordDraft<
  T extends { id: string; data: unknown },
>(
  config: Pick<CmssyConfig, "draftSecret">,
  record: T,
  options?: ApplyCmssyRecordDraftOptions<
    CmssyNumericDraftField<T["data"], string>
  >,
): Promise<ResolvedCmssyRecordDraft<T>>;
export async function withCmssyRecordDraft<
  T extends { id: string; data: unknown },
  const K extends string = string,
>(
  config: Pick<CmssyConfig, "draftSecret">,
  record: T,
  options?: ApplyCmssyRecordDraftOptions<CmssyNumericDraftField<T["data"], K>>,
): Promise<ResolvedCmssyRecordDraft<T>>;
export async function withCmssyRecordDraft<
  T extends { id: string; data: unknown },
  const K extends string = string,
>(
  config: Pick<CmssyConfig, "draftSecret">,
  record: T,
  options: ApplyCmssyRecordDraftOptions<
    CmssyNumericDraftField<T["data"], K>
  > = {},
): Promise<ResolvedCmssyRecordDraft<T>> {
  const resolved = await resolve<T, K>(config, record, options);
  note(resolved.applied);
  return resolved;
}

export async function applyCmssyRecordDraft<
  T extends { id: string; data: unknown },
>(
  config: Pick<CmssyConfig, "draftSecret">,
  record: T,
  options?: ApplyCmssyRecordDraftOptions<
    CmssyNumericDraftField<T["data"], string>
  >,
): Promise<T>;
export async function applyCmssyRecordDraft<
  T extends { id: string; data: unknown },
  const K extends string = string,
>(
  config: Pick<CmssyConfig, "draftSecret">,
  record: T,
  options?: ApplyCmssyRecordDraftOptions<CmssyNumericDraftField<T["data"], K>>,
): Promise<T>;
export async function applyCmssyRecordDraft<
  T extends { id: string; data: unknown },
  const K extends string = string,
>(
  config: Pick<CmssyConfig, "draftSecret">,
  record: T,
  options: ApplyCmssyRecordDraftOptions<
    CmssyNumericDraftField<T["data"], K>
  > = {},
): Promise<T> {
  return (await withCmssyRecordDraft<T, K>(config, record, options)).record;
}

export function readAppliedCmssyRecordDraft(): CmssyRecordDraftResult {
  const store = requestAppliedStore();
  if (store.calls === 0) {
    return { digest: null, fields: [], reason: "not-applied" };
  }
  return {
    digest: store.digest,
    fields: [...store.fields],
    ...(store.reason ? { reason: store.reason } : {}),
  };
}
