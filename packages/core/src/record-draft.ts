import { mintCmssyEditToken, verifyCmssyEditToken } from "./edit-token";

export const CMSSY_RECORD_DRAFT_QUERY_PARAM = "cmssyDraft";
export const CMSSY_RECORD_DRAFT_TOKEN_QUERY_PARAM = "cmssyDraftToken";
export const CMSSY_RECORD_DRAFT_HEADER = "x-cmssy-record-draft";
export const CMSSY_RECORD_DRAFT_CAPABILITY = "record-draft";
export const CMSSY_RECORD_DRAFT_TOKEN_PAGE_PREFIX = "cmssy:record-draft:";
export const CMSSY_RECORD_DRAFT_TOKEN_TTL_SECONDS = 2 * 60;
export const CMSSY_RECORD_DRAFT_MAX_LENGTH = 8192;

const MAX_TOKEN_LIFETIME_MS = 5 * 60 * 1000;

export interface CmssyRecordDraft {
  recordId: string;
  locale: string;
  values: Record<string, string>;
}

export interface VerifiedCmssyRecordDraft {
  draft: CmssyRecordDraft;
  digest: string;
}

export interface CmssyRecordDraftTokenOptions {
  now?: number;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array | null {
  if (/[^A-Za-z0-9_-]/.test(value)) return null;
  try {
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export function encodeCmssyRecordDraft(draft: CmssyRecordDraft): string {
  const json = JSON.stringify({
    recordId: draft.recordId,
    locale: draft.locale,
    values: draft.values,
  });
  return toBase64Url(new TextEncoder().encode(json));
}

export function parseCmssyRecordDraft(
  payload: string | null | undefined,
): CmssyRecordDraft | null {
  if (!payload || payload.length > CMSSY_RECORD_DRAFT_MAX_LENGTH) return null;
  const bytes = fromBase64Url(payload);
  if (!bytes) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
  } catch {
    return null;
  }
  if (!isObject(parsed)) return null;
  const { recordId, locale, values } = parsed;
  if (typeof recordId !== "string") return null;
  if (typeof locale !== "string") return null;
  if (!isObject(values)) return null;
  const entries = Object.entries(values);
  if (!entries.every(([, value]) => typeof value === "string")) return null;
  return {
    recordId,
    locale,
    values: Object.fromEntries(entries) as Record<string, string>,
  };
}

export async function cmssyRecordDraftDigest(payload: string): Promise<string> {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(payload),
  );
  return [...new Uint8Array(hash)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function mintCmssyRecordDraftToken(
  draftSecret: string,
  payload: string,
  options: CmssyRecordDraftTokenOptions = {},
): Promise<string> {
  const digest = await cmssyRecordDraftDigest(payload);
  return mintCmssyEditToken(draftSecret, {
    page: `${CMSSY_RECORD_DRAFT_TOKEN_PAGE_PREFIX}${digest}`,
    ttlSeconds: CMSSY_RECORD_DRAFT_TOKEN_TTL_SECONDS,
    ...(options.now === undefined ? {} : { now: options.now }),
  });
}

export async function verifyCmssyRecordDraft(
  payload: string | null | undefined,
  token: string | null | undefined,
  draftSecret: string,
  options: CmssyRecordDraftTokenOptions = {},
): Promise<VerifiedCmssyRecordDraft | null> {
  if (!payload || !token || !draftSecret) return null;
  const draft = parseCmssyRecordDraft(payload);
  if (!draft) return null;
  const now = options.now ?? Date.now();
  const expiresAt = Number(token.slice(0, token.indexOf(".")));
  if (!Number.isSafeInteger(expiresAt)) return null;
  if (expiresAt - now > MAX_TOKEN_LIFETIME_MS) return null;
  const digest = await cmssyRecordDraftDigest(payload);
  const valid = await verifyCmssyEditToken(token, draftSecret, {
    page: `${CMSSY_RECORD_DRAFT_TOKEN_PAGE_PREFIX}${digest}`,
    now,
  });
  return valid ? { draft, digest } : null;
}
