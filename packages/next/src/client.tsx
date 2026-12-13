"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  CmssyRecordPreview as RecordPreview,
  type CmssyRecordPreviewProps as RecordPreviewProps,
} from "@cmssy/react/client";

export type CmssyRecordPreviewProps = Omit<
  RecordPreviewProps,
  "refresh" | "navigate"
>;

export function CmssyRecordPreview(props: CmssyRecordPreviewProps) {
  const router = useRouter();
  const show = useCallback(
    (url: string) => {
      if (url !== window.location.href) {
        window.history.replaceState(null, "", url);
      }
      window.setTimeout(() => router.refresh(), 0);
    },
    [router],
  );
  return <RecordPreview {...props} refresh={show} navigate={show} />;
}
