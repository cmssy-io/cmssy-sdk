import { draftMode, headers } from "next/headers";
import {
  CMSSY_RECORD_DRAFT_HEADER,
  verifyCmssyRecordDraft,
  type CmssyConfig,
} from "@cmssy/core";
import { perRequest } from "./per-request";

export interface ApplyCmssyRecordDraftOptions {
  locale?: string;
}

export interface AppliedCmssyRecordDraft {
  digest: string | null;
  fields: string[];
}

interface AppliedStore {
  digest: string | null;
  fields: Set<string>;
}

const requestAppliedStore = perRequest((): AppliedStore => ({
  digest: null,
  fields: new Set(),
}));

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function replaceable(data: Record<string, unknown>, key: string): boolean {
  if (key === "__proto__") return false;
  if (!Object.prototype.hasOwnProperty.call(data, key)) return true;
  const current = data[key];
  return (
    typeof current === "string" || current === null || current === undefined
  );
}

export async function applyCmssyRecordDraft<
  T extends { id: string; data: unknown },
>(
  config: Pick<CmssyConfig, "draftSecret">,
  record: T,
  options: ApplyCmssyRecordDraftOptions = {},
): Promise<T> {
  try {
    if (!(await draftMode()).isEnabled) return record;
    const header = (await headers()).get(CMSSY_RECORD_DRAFT_HEADER);
    if (!header) return record;
    const separator = header.indexOf(" ");
    if (separator === -1) return record;
    const verified = await verifyCmssyRecordDraft(
      header.slice(separator + 1),
      header.slice(0, separator),
      config.draftSecret,
    );
    if (!verified) return record;
    const { draft, digest } = verified;
    if (draft.recordId !== record.id) return record;
    if (options.locale !== undefined && draft.locale !== options.locale) {
      return record;
    }
    const stored = record.data;
    if (!isObject(stored)) return record;
    const data = { ...stored };
    const fields: string[] = [];
    for (const [key, value] of Object.entries(draft.values)) {
      if (!replaceable(stored, key)) continue;
      data[key] = value;
      fields.push(key);
    }
    const applied = requestAppliedStore();
    applied.digest = digest;
    for (const field of fields) applied.fields.add(field);
    return { ...record, data };
  } catch {
    return record;
  }
}

export function readAppliedCmssyRecordDraft(): AppliedCmssyRecordDraft {
  const applied = requestAppliedStore();
  return { digest: applied.digest, fields: [...applied.fields] };
}
