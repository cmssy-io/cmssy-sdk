"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  CmssyRecordPreview as RecordPreview,
  type CmssyRecordPreviewProps as RecordPreviewProps,
} from "@cmssy/react/client";

export type CmssyRecordPreviewProps = Omit<RecordPreviewProps, "refresh">;

export function CmssyRecordPreview(props: CmssyRecordPreviewProps) {
  const router = useRouter();
  const refresh = useCallback(
    (url: string) => {
      if (url === window.location.href) router.refresh();
      else router.replace(url, { scroll: false });
    },
    [router],
  );
  return <RecordPreview {...props} refresh={refresh} />;
}
