import {
  PROTOCOL_VERSION,
  type AppToEditorMessage,
  type EditorToAppMessage,
  type RecordDraftAppliedMessage,
  type RecordDraftMessage,
  type RecordPreviewReadyMessage,
  type RecordRefreshingMessage,
  type RecordSavedMessage,
} from "./protocol";

export interface PostTarget {
  postMessage: (message: unknown, targetOrigin: string) => void;
}

export function normalizeOrigin(origin: string): string {
  const trimmed = origin.trim();
  if (trimmed === "*") return "*";
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed;
  }
}

export function postToEditor(
  target: PostTarget,
  editorOrigin: string,
  message: AppToEditorMessage,
): void {
  target.postMessage(message, normalizeOrigin(editorOrigin));
}

export function isOriginAllowed(
  origin: string,
  allowed: string | string[],
): boolean {
  const list = Array.isArray(allowed) ? allowed : [allowed];
  const actual = normalizeOrigin(origin);
  return list.some((candidate) => {
    const expected = normalizeOrigin(candidate);
    return expected === "*" || expected === actual;
  });
}

export function resolveInitialTarget(editorOrigin: string | string[]): string {
  const list = (
    Array.isArray(editorOrigin) ? editorOrigin : [editorOrigin]
  ).map((origin) => normalizeOrigin(origin));
  if (list.includes("*")) return "*";
  if (list.length === 1) return list[0]!;
  const referrerOrigin =
    typeof document !== "undefined" && document.referrer
      ? normalizeOrigin(document.referrer)
      : "";
  return list.find((origin) => origin === referrerOrigin) ?? list[0]!;
}

function isOrigin(value: string): boolean {
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
}

export function recordPreviewTargets(
  editorOrigin: string | string[],
  known: string | null,
): string[] {
  const list = (Array.isArray(editorOrigin) ? editorOrigin : [editorOrigin])
    .map((origin) => normalizeOrigin(origin))
    .filter((origin) => origin === "*" || isOrigin(origin));
  if (list.includes("*")) return ["*"];
  const candidates = [
    known,
    typeof document !== "undefined" ? document.referrer : "",
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const origin = normalizeOrigin(candidate);
    if (list.includes(origin)) return [origin];
  }
  return [...new Set(list)];
}

export function postRecordPreviewReady(
  target: PostTarget,
  targetOrigins: string[],
  capabilities: string[],
): void {
  const message: RecordPreviewReadyMessage = {
    type: "cmssy:record-preview-ready",
    protocolVersion: PROTOCOL_VERSION,
    capabilities,
  };
  for (const origin of targetOrigins) target.postMessage(message, origin);
}

export function postRecordRefreshing(
  target: PostTarget,
  targetOrigin: string,
): void {
  const message: RecordRefreshingMessage = {
    type: "cmssy:record-refreshing",
    protocolVersion: PROTOCOL_VERSION,
  };
  target.postMessage(message, normalizeOrigin(targetOrigin));
}

export function parseRecordSavedMessage(
  data: unknown,
  origin: string,
  expectedOrigin: string | string[],
): RecordSavedMessage | null {
  if (!isOriginAllowed(origin, expectedOrigin)) return null;
  if (!isObject(data)) return null;
  if (data.type !== "cmssy:record-saved") return null;
  if (data.protocolVersion !== PROTOCOL_VERSION) return null;
  return {
    type: "cmssy:record-saved",
    protocolVersion: PROTOCOL_VERSION,
    ...(typeof data.credential === "string" && data.credential !== ""
      ? { credential: data.credential }
      : {}),
  };
}

export function postRecordDraftApplied(
  target: PostTarget,
  targetOrigin: string,
  applied: { digest: string | null; fields: string[]; reason?: string },
): void {
  const message: RecordDraftAppliedMessage = {
    type: "cmssy:record-draft-applied",
    protocolVersion: PROTOCOL_VERSION,
    digest: applied.digest,
    fields: [...applied.fields],
    ...(typeof applied.reason === "string" && applied.reason !== ""
      ? { reason: applied.reason }
      : {}),
  };
  target.postMessage(message, normalizeOrigin(targetOrigin));
}

export function parseRecordDraftMessage(
  data: unknown,
  origin: string,
  expectedOrigin: string | string[],
): RecordDraftMessage | null {
  if (!isOriginAllowed(origin, expectedOrigin)) return null;
  if (!isObject(data)) return null;
  if (data.type !== "cmssy:record-draft") return null;
  if (data.protocolVersion !== PROTOCOL_VERSION) return null;
  const credential =
    typeof data.credential === "string" && data.credential !== ""
      ? { credential: data.credential }
      : {};
  if (data.draft === undefined) {
    return {
      type: "cmssy:record-draft",
      protocolVersion: PROTOCOL_VERSION,
      ...credential,
    };
  }
  if (typeof data.draft !== "string" || data.draft === "") return null;
  if (typeof data.token !== "string" || data.token === "") return null;
  return {
    type: "cmssy:record-draft",
    protocolVersion: PROTOCOL_VERSION,
    draft: data.draft,
    token: data.token,
    ...credential,
  };
}

function isSize(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseEditorMessage(
  data: unknown,
  origin: string,
  expectedOrigin: string | string[],
): EditorToAppMessage | null {
  if (!isOriginAllowed(origin, expectedOrigin)) return null;
  if (!isObject(data)) return null;

  switch (data.type) {
    case "cmssy:select":
      return typeof data.blockId === "string" &&
        data.protocolVersion === PROTOCOL_VERSION
        ? {
            type: "cmssy:select",
            protocolVersion: PROTOCOL_VERSION,
            blockId: data.blockId,
          }
        : null;
    case "cmssy:patch":
      return typeof data.blockId === "string" &&
        isObject(data.content) &&
        data.protocolVersion === PROTOCOL_VERSION
        ? {
            type: "cmssy:patch",
            blockId: data.blockId,
            content: data.content,
            protocolVersion: PROTOCOL_VERSION,
            ...(isObject(data.style) ? { style: data.style } : {}),
            ...(isObject(data.advanced) ? { advanced: data.advanced } : {}),
            ...(typeof data.layoutRegion === "string"
              ? { layoutRegion: data.layoutRegion }
              : {}),
          }
        : null;
    case "cmssy:parent-ready":
      return data.protocolVersion === PROTOCOL_VERSION
        ? { type: "cmssy:parent-ready", protocolVersion: PROTOCOL_VERSION }
        : null;
    case "cmssy:insert":
      return typeof data.blockId === "string" &&
        typeof data.blockType === "string" &&
        isObject(data.content) &&
        typeof data.index === "number" &&
        data.protocolVersion === PROTOCOL_VERSION
        ? {
            type: "cmssy:insert",
            protocolVersion: PROTOCOL_VERSION,
            blockId: data.blockId,
            blockType: data.blockType,
            content: data.content,
            ...(isObject(data.style) ? { style: data.style } : {}),
            ...(isObject(data.advanced) ? { advanced: data.advanced } : {}),
            index: data.index,
          }
        : null;
    case "cmssy:reorder":
      return Array.isArray(data.blockIds) &&
        data.blockIds.every((id) => typeof id === "string") &&
        data.protocolVersion === PROTOCOL_VERSION
        ? {
            type: "cmssy:reorder",
            protocolVersion: PROTOCOL_VERSION,
            blockIds: data.blockIds as string[],
          }
        : null;
    case "cmssy:remove":
      return typeof data.blockId === "string" &&
        data.protocolVersion === PROTOCOL_VERSION
        ? {
            type: "cmssy:remove",
            protocolVersion: PROTOCOL_VERSION,
            blockId: data.blockId,
          }
        : null;
    case "cmssy:drag-over":
      return typeof data.y === "number" &&
        data.protocolVersion === PROTOCOL_VERSION
        ? {
            type: "cmssy:drag-over",
            protocolVersion: PROTOCOL_VERSION,
            y: data.y,
          }
        : null;
    case "cmssy:drag-end":
      return data.protocolVersion === PROTOCOL_VERSION
        ? { type: "cmssy:drag-end", protocolVersion: PROTOCOL_VERSION }
        : null;
    case "cmssy:viewport":
      return isSize(data.width) &&
        isSize(data.height) &&
        data.protocolVersion === PROTOCOL_VERSION
        ? {
            type: "cmssy:viewport",
            protocolVersion: PROTOCOL_VERSION,
            width: data.width,
            height: data.height,
          }
        : null;
    default:
      return null;
  }
}
