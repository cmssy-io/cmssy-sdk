import { draftMode } from "next/headers";
import {
  CmssyRecordPreview,
  type CmssyRecordPreviewProps,
} from "@cmssy/next/client";
import { readAppliedCmssyRecordDraft } from "./record-draft";

export type CmssyRecordDraftPreviewProps = Omit<
  CmssyRecordPreviewProps,
  "applied"
>;

async function draftModeEnabled(): Promise<boolean> {
  try {
    return (await draftMode()).isEnabled;
  } catch {
    return false;
  }
}

export async function CmssyRecordDraftPreview(
  props: CmssyRecordDraftPreviewProps = {},
) {
  if (!(await draftModeEnabled())) return <CmssyRecordPreview {...props} />;
  const applied = {
    id: crypto.randomUUID(),
    ...readAppliedCmssyRecordDraft(),
  };
  return <CmssyRecordPreview {...props} applied={applied} />;
}
