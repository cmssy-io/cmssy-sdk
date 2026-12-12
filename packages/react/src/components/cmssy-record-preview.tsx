"use client";

import { useEffect, useRef } from "react";
import {
  CMSSY_EDIT_TOKEN_CAPABILITY,
  CMSSY_PREVIEW_QUERY_PARAM,
  CMSSY_RECORD_REFRESH_CAPABILITY,
  CMSSY_SECRET_QUERY_PARAM,
  DEFAULT_CMSSY_EDITOR_ORIGINS,
  parseRecordSavedMessage,
  postRecordPreviewReady,
  postRecordRefreshing,
  recordPreviewTargets,
} from "@cmssy/core";

const RETURN_KEY = "cmssy:record-preview-return";

interface PreviewReturn {
  path: string;
  x: number;
  y: number;
  editor: string;
}

export interface CmssyRecordPreviewProps {
  editorOrigin?: string | string[];
  refresh?: (url: string) => void;
}

export function isCmssyRecordPreview(view: Window): boolean {
  if (view.parent === view) return false;
  return new URLSearchParams(view.location.search)
    .getAll(CMSSY_PREVIEW_QUERY_PARAM)
    .includes("1");
}

function takeReturn(view: Window): PreviewReturn | null {
  try {
    const stored = view.sessionStorage.getItem(RETURN_KEY);
    if (!stored) return null;
    view.sessionStorage.removeItem(RETURN_KEY);
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { path, x, y, editor } = parsed as Record<string, unknown>;
    if (
      typeof path !== "string" ||
      typeof x !== "number" ||
      typeof y !== "number" ||
      typeof editor !== "string"
    ) {
      return null;
    }
    return { path, x, y, editor };
  } catch {
    return null;
  }
}

function keepReturn(view: Window, editor: string): void {
  try {
    const kept: PreviewReturn = {
      path: view.location.pathname,
      x: view.scrollX,
      y: view.scrollY,
      editor,
    };
    view.sessionStorage.setItem(RETURN_KEY, JSON.stringify(kept));
  } catch {
    return;
  }
}

export function savedPreviewUrl(href: string, credential?: string): string {
  const next = new URL(href);
  if (credential) next.searchParams.set(CMSSY_SECRET_QUERY_PARAM, credential);
  return next.href;
}

export function reloadSavedPreview(
  view: Window,
  editor: string,
  credential?: string,
): void {
  keepReturn(view, editor);
  const next = savedPreviewUrl(view.location.href, credential);
  if (next === view.location.href) view.location.reload();
  else view.location.replace(next);
}

function originList(editorOrigin: string | string[] | undefined): string[] {
  if (editorOrigin === undefined) return DEFAULT_CMSSY_EDITOR_ORIGINS;
  return Array.isArray(editorOrigin) ? editorOrigin : [editorOrigin];
}

export function CmssyRecordPreview({
  editorOrigin,
  refresh,
}: CmssyRecordPreviewProps = {}): null {
  const origins = originList(editorOrigin).join(",");
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    if (!isCmssyRecordPreview(window)) return;
    const allowed = origins.split(",");

    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest?.("a[href]")) return;
      event.preventDefault();
    };
    const onSubmit = (event: SubmitEvent) => event.preventDefault();
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const saved = parseRecordSavedMessage(event.data, event.origin, allowed);
      if (!saved) return;
      postRecordRefreshing(window.parent, event.origin);
      const soft = refreshRef.current;
      if (soft) {
        soft(savedPreviewUrl(window.location.href, saved.credential));
        return;
      }
      reloadSavedPreview(window, event.origin, saved.credential);
    };

    const returned = takeReturn(window);
    const restore = () => {
      if (returned?.path === window.location.pathname) {
        window.scrollTo(returned.x, returned.y);
      }
    };
    restore();
    if (document.readyState !== "complete") {
      window.addEventListener("load", restore, { once: true });
    }

    document.addEventListener("click", onClick, true);
    document.addEventListener("auxclick", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("message", onMessage);
    postRecordPreviewReady(
      window.parent,
      recordPreviewTargets(allowed, returned?.editor ?? null),
      [CMSSY_EDIT_TOKEN_CAPABILITY, CMSSY_RECORD_REFRESH_CAPABILITY],
    );
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("auxclick", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("message", onMessage);
      window.removeEventListener("load", restore);
    };
  }, [origins]);
  return null;
}
