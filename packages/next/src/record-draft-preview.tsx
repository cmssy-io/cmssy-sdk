import { draftMode } from "next/headers";
import {
  CmssyRecordPreview,
  type CmssyRecordPreviewProps,
} from "@cmssy/next/client";
import type {
  CmssyRecordDraftReason,
  CmssyRecordDraftResult,
} from "@cmssy/core";
import {
  readAppliedCmssyRecordDraft,
  warnCmssyRecordDraft,
} from "./record-draft";

export interface CmssyRecordDraftPreviewProps
  extends Omit<CmssyRecordPreviewProps, "applied" | "outsideDraftMode"> {
  applied?: CmssyRecordDraftResult;
}

const UNWIRED: ReadonlySet<CmssyRecordDraftReason> = new Set([
  "draft-mode-off",
  "headers-unavailable",
  "no-proxy",
  "no-secret",
  "not-applied",
]);

async function draftModeEnabled(): Promise<boolean> {
  try {
    return (await draftMode()).isEnabled;
  } catch {
    return false;
  }
}

export async function CmssyRecordDraftPreview({
  applied: given,
  ...props
}: CmssyRecordDraftPreviewProps = {}) {
  if (!(await draftModeEnabled())) {
    return <CmssyRecordPreview {...props} outsideDraftMode />;
  }
  const result = given ?? readAppliedCmssyRecordDraft();
  if (result.reason && UNWIRED.has(result.reason)) {
    warnCmssyRecordDraft(
      result.reason === "draft-mode-off" ? "headers-unavailable" : result.reason,
    );
    return <CmssyRecordPreview {...props} />;
  }
  const applied = {
    id: crypto.randomUUID(),
    digest: result.digest,
    fields: result.fields,
    ...(result.reason ? { reason: result.reason } : {}),
  };
  return <CmssyRecordPreview {...props} applied={applied} />;
}
