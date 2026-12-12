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
  const refresh = useCallback(
    (url: string) => {
      if (url === window.location.href) router.refresh();
      else router.replace(url, { scroll: false });
    },
    [router],
  );
  const navigate = useCallback(
    (url: string, options: { refresh: boolean; from: string }) => {
      const moved = url !== options.from;
      if (moved) router.replace(url, { scroll: false });
      if (options.refresh || !moved) router.refresh();
    },
    [router],
  );
  return <RecordPreview {...props} refresh={refresh} navigate={navigate} />;
}
