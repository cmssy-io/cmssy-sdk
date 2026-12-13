"use client";

import { useEffect, useRef } from "react";
import {
  CMSSY_EDIT_TOKEN_CAPABILITY,
  CMSSY_PREVIEW_QUERY_PARAM,
  CMSSY_RECORD_DRAFT_CAPABILITY,
  CMSSY_RECORD_DRAFT_QUERY_PARAM,
  CMSSY_RECORD_DRAFT_TOKEN_QUERY_PARAM,
  CMSSY_RECORD_REFRESH_CAPABILITY,
  CMSSY_SECRET_QUERY_PARAM,
  DEFAULT_CMSSY_EDITOR_ORIGINS,
  parseRecordDraftMessage,
  parseRecordSavedMessage,
  postRecordDraftApplied,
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

export interface CmssyRecordDraftApplied {
  id: string;
  digest: string | null;
  fields: string[];
  reason?: string;
}

export interface CmssyRecordPreviewProps {
  editorOrigin?: string | string[];
  refresh?: (url: string) => void;
  navigate?: (url: string, options: { refresh: boolean; from: string }) => void;
  applied?: CmssyRecordDraftApplied;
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

export function hasRecordDraftParams(href: string): boolean {
  const { searchParams } = new URL(href);
  return (
    searchParams.has(CMSSY_RECORD_DRAFT_QUERY_PARAM) ||
    searchParams.has(CMSSY_RECORD_DRAFT_TOKEN_QUERY_PARAM)
  );
}

export function recordDraftUrl(
  href: string,
  draft: { draft: string; token: string } | null,
  credential?: string,
): string {
  const next = new URL(href);
  if (draft) {
    next.searchParams.set(CMSSY_RECORD_DRAFT_QUERY_PARAM, draft.draft);
    next.searchParams.set(CMSSY_RECORD_DRAFT_TOKEN_QUERY_PARAM, draft.token);
  } else {
    next.searchParams.delete(CMSSY_RECORD_DRAFT_QUERY_PARAM);
    next.searchParams.delete(CMSSY_RECORD_DRAFT_TOKEN_QUERY_PARAM);
  }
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
  navigate,
  applied,
}: CmssyRecordPreviewProps = {}): null {
  const origins = originList(editorOrigin).join(",");
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const appliedRef = useRef(applied);
  appliedRef.current = applied;
  const originsRef = useRef(origins);
  originsRef.current = origins;
  const editorRef = useRef<string | null>(null);
  const requestedRef = useRef<{ from: string; url: string } | null>(null);
  const canDraft = navigate !== undefined && applied !== undefined;
  const appliedId = applied?.id;

  useEffect(() => {
    if (!isCmssyRecordPreview(window)) return;
    const allowed = origins.split(",");

    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest?.("a[href]")) return;
      event.preventDefault();
    };
    const onSubmit = (event: SubmitEvent) => event.preventDefault();
    const heading = (): string => {
      const here = window.location.href;
      const requested = requestedRef.current;
      if (requested && requested.from === here) return requested.url;
      requestedRef.current = null;
      return here;
    };
    const move = (
      go: NonNullable<CmssyRecordPreviewProps["navigate"]>,
      from: string,
      url: string,
      refresh: boolean,
    ) => {
      requestedRef.current = { from: window.location.href, url };
      go(url, { refresh, from });
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const saved = parseRecordSavedMessage(event.data, event.origin, allowed);
      const go = canDraft ? navigateRef.current : undefined;
      if (!saved) {
        if (!go) return;
        const draft = parseRecordDraftMessage(
          event.data,
          event.origin,
          allowed,
        );
        if (!draft) return;
        editorRef.current = event.origin;
        const from = heading();
        move(
          go,
          from,
          recordDraftUrl(
            from,
            draft.draft !== undefined && draft.token !== undefined
              ? { draft: draft.draft, token: draft.token }
              : null,
            draft.credential,
          ),
          false,
        );
        return;
      }
      editorRef.current = event.origin;
      postRecordRefreshing(window.parent, event.origin);
      const from = go ? heading() : window.location.href;
      if (go && hasRecordDraftParams(from)) {
        move(go, from, recordDraftUrl(from, null, saved.credential), true);
        return;
      }
      const soft = refreshRef.current;
      if (soft) {
        soft(savedPreviewUrl(window.location.href, saved.credential));
        return;
      }
      reloadSavedPreview(window, event.origin, saved.credential);
    };

    const returned = takeReturn(window);
    if (returned) editorRef.current = returned.editor;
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
      [
        CMSSY_EDIT_TOKEN_CAPABILITY,
        CMSSY_RECORD_REFRESH_CAPABILITY,
        ...(canDraft ? [CMSSY_RECORD_DRAFT_CAPABILITY] : []),
      ],
    );
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("auxclick", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("message", onMessage);
      window.removeEventListener("load", restore);
    };
  }, [origins, canDraft]);

  useEffect(() => {
    const current = appliedRef.current;
    if (appliedId === undefined || !current) return;
    if (!isCmssyRecordPreview(window)) return;
    const targets = recordPreviewTargets(
      originsRef.current.split(","),
      editorRef.current,
    );
    for (const target of targets) {
      postRecordDraftApplied(window.parent, target, {
        digest: current.digest,
        fields: current.fields,
        ...(current.reason ? { reason: current.reason } : {}),
      });
    }
  }, [appliedId]);
  return null;
}
