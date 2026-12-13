"use client";

import { useCallback, useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CMSSY_PREVIEW_QUERY_PARAM,
  CMSSY_RECORD_DRAFT_QUERY_PARAM,
  CMSSY_RECORD_DRAFT_TOKEN_QUERY_PARAM,
  CMSSY_SECRET_QUERY_PARAM,
} from "@cmssy/core";
import {
  CmssyRecordPreview as RecordPreview,
  type CmssyRecordPreviewProps as RecordPreviewProps,
} from "@cmssy/react/client";

export interface CmssyRecordPreviewProps
  extends Omit<RecordPreviewProps, "refresh" | "navigate"> {
  outsideDraftMode?: boolean;
}

let warnedOutsideDraftMode = false;

function warnFramedOutsideDraftMode(): void {
  if (process.env.NODE_ENV === "production" || warnedOutsideDraftMode) return;
  if (window.parent === window) return;
  const search = new URLSearchParams(window.location.search);
  if (!search.getAll(CMSSY_PREVIEW_QUERY_PARAM).includes("1")) return;
  if (!search.has(CMSSY_SECRET_QUERY_PARAM)) return;
  warnedOutsideDraftMode = true;
  console.warn(
    "[cmssy] This page is framed as a record preview but rendered outside draft mode, so the editor " +
      "shows the published record and no unsaved changes. createCmssyProxy did not handle the request " +
      "(no proxy.ts, or its config.matcher skips this path - copy cmssyProxyMatcher), the draft route " +
      "did not turn draft mode on, or the preview credential has expired.",
  );
}

const STALLED_MS = 10_000;

interface RefreshState {
  credential: string | null;
  wanted: string | null;
  asked: number;
  fetched: number;
  phase: "idle" | "queued" | "flying";
  pending: boolean;
  since: number;
  sawPending: boolean;
}

function settledPreviewUrl(href: string): string {
  const url = new URL(href);
  url.searchParams.delete(CMSSY_RECORD_DRAFT_QUERY_PARAM);
  url.searchParams.delete(CMSSY_RECORD_DRAFT_TOKEN_QUERY_PARAM);
  url.searchParams.delete(CMSSY_SECRET_QUERY_PARAM);
  return url.href;
}

function rewriteAddress(url: string): void {
  if (url !== window.location.href) window.history.replaceState(null, "", url);
}

export function CmssyRecordPreview({
  outsideDraftMode,
  ...props
}: CmssyRecordPreviewProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const state = useRef<RefreshState>({
    credential: null,
    wanted: null,
    asked: 0,
    fetched: 0,
    phase: "idle",
    pending: false,
    since: 0,
    sawPending: false,
  });
  state.current.pending = pending;
  const fetchLater = useCallback(() => {
    const current = state.current;
    current.phase = "queued";
    window.setTimeout(() => {
      current.phase = "flying";
      current.since = Date.now();
      current.sawPending = current.pending;
      current.fetched = current.asked;
      startTransition(() => router.refresh());
    }, 0);
  }, [router]);
  const show = useCallback(
    (url: string) => {
      const current = state.current;
      const next = new URL(url);
      const sent = next.searchParams.get(CMSSY_SECRET_QUERY_PARAM);
      if (sent) current.credential = sent;
      else if (current.credential) {
        next.searchParams.set(CMSSY_SECRET_QUERY_PARAM, current.credential);
      }
      current.wanted = sent ? url : next.href;
      current.asked += 1;
      const flying =
        current.phase === "flying" && Date.now() - current.since < STALLED_MS;
      if (flying) return;
      rewriteAddress(current.wanted);
      if (current.phase !== "queued") fetchLater();
    },
    [fetchLater],
  );
  useEffect(() => {
    if (outsideDraftMode) warnFramedOutsideDraftMode();
  }, [outsideDraftMode]);
  useEffect(() => {
    const current = state.current;
    if (pending) {
      current.sawPending = true;
      return;
    }
    if (current.phase !== "flying" || !current.sawPending) return;
    current.phase = "idle";
    if (current.wanted !== null && current.fetched !== current.asked) {
      rewriteAddress(current.wanted);
      fetchLater();
      return;
    }
    current.wanted = null;
    if (outsideDraftMode) warnFramedOutsideDraftMode();
    rewriteAddress(settledPreviewUrl(window.location.href));
  }, [pending, fetchLater, outsideDraftMode]);
  return <RecordPreview {...props} refresh={show} navigate={show} />;
}
