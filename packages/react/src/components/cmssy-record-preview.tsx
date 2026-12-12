"use client";

import { useEffect } from "react";
import { CMSSY_PREVIEW_QUERY_PARAM } from "@cmssy/core";

export function isCmssyRecordPreview(view: Window): boolean {
  if (view.parent === view) return false;
  return new URLSearchParams(view.location.search)
    .getAll(CMSSY_PREVIEW_QUERY_PARAM)
    .includes("1");
}

export function CmssyRecordPreview(): null {
  useEffect(() => {
    if (!isCmssyRecordPreview(window)) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest?.("a[href]")) return;
      event.preventDefault();
    };
    const onSubmit = (event: SubmitEvent) => event.preventDefault();
    document.addEventListener("click", onClick, true);
    document.addEventListener("auxclick", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("auxclick", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, []);
  return null;
}
