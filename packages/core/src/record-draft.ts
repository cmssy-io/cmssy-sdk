import { mintCmssyEditToken, verifyCmssyEditToken } from "./edit-token";

export const CMSSY_RECORD_DRAFT_QUERY_PARAM = "cmssyDraft";
export const CMSSY_RECORD_DRAFT_TOKEN_QUERY_PARAM = "cmssyDraftToken";
export const CMSSY_RECORD_DRAFT_HEADER = "x-cmssy-record-draft";
export const CMSSY_RECORD_DRAFT_CAPABILITY = "record-draft";
export const CMSSY_RECORD_DRAFT_TOKEN_PAGE_PREFIX = "cmssy:record-draft:";
export const CMSSY_RECORD_DRAFT_TOKEN_TTL_SECONDS = 2 * 60;
export const CMSSY_RECORD_DRAFT_PROXY_HEADER = "x-cmssy-record-draft-proxy";
export const CMSSY_RECORD_DRAFT_MAX_LENGTH = 4096;
export const CMSSY_RECORD_DRAFT_TOKEN_MAX_LENGTH = 256;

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

export type CmssyRecordDraftReason =
  | "draft-mode-off"
  | "headers-unavailable"
  | "no-proxy"
  | "not-applied"
  | "no-secret"
  | "malformed"
  | "token-expired"
  | "token-invalid"
  | "other-record"
  | "other-locale"
  | "no-data";

export interface CmssyRecordDraftResult {
  digest: string | null;
  fields: string[];
  reason?: CmssyRecordDraftReason;
}

export type CmssyRecordDraftCheck =
  | ({ ok: true } & VerifiedCmssyRecordDraft)
  | {
      ok: false;
      reason: "no-secret" | "malformed" | "token-expired" | "token-invalid";
    };

// Do not return a new amount typed as a numeric literal or branded value.
// A field must accept any number in every member of a record union.
type RejectingMembers<Data, Key extends keyof Data> = Data extends unknown
  ? number extends Data[Key]
    ? never
    : Data
  : never;
// Key remapping keeps explicit exceptions visible even under a string or
// template index. An index is safe only when it covers no narrower numbers.
type RestrictedKeys<Data> = Data extends unknown
  ? keyof {
      [
        K in keyof Data as number extends Data[K]
          ? never
          : [Data[K] & number] extends [never]
            ? never
            : K
      ]: Data[K];
    }
  : never;

type RestrictedNames<Data> = `${RestrictedKeys<Data> & (string | number)}`;

// Allow declared numeric fields without needing to infer a second type
// argument. For dictionaries with exceptions, also check each literal key.
type CompatibleKey<Data, K extends string> = K extends keyof Data
  ? [RejectingMembers<Data, K> | (RestrictedNames<Data> & K)] extends [never]
    ? K
    : never
  : never;

type KnownFields<Data> = Data extends unknown
  ? keyof {
      [
        K in keyof Data as object extends Record<K, unknown> ? never : K
      ]: Data[K];
    } &
      string
  : never;

type SafeFields<Data> =
  | CompatibleKey<Data, keyof Data & string>
  | CompatibleKey<Data, KnownFields<Data>>;

export type CmssyNumericDraftField<Data, K extends string> = K &
  (unknown extends Data
    ? string
    : SafeFields<NonNullable<Data>> | CompatibleKey<NonNullable<Data>, K>);

export interface ResolveCmssyRecordDraftInput<Key extends string = never> {
  /** Existing numeric fields that can display signed nonnegative amounts in preview. */
  numericFields?: readonly Key[];
  header: string | null | undefined;
  proxy?: string | null;
  draftSecret: string;
  locale?: string;
  now?: number;
}

export interface ResolvedCmssyRecordDraft<T> {
  record: T;
  applied: CmssyRecordDraftResult;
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

export async function checkCmssyRecordDraft(
  payload: string | null | undefined,
  token: string | null | undefined,
  draftSecret: string,
  options: CmssyRecordDraftTokenOptions = {},
): Promise<CmssyRecordDraftCheck> {
  if (!draftSecret) return { ok: false, reason: "no-secret" };
  if (!payload || !token) return { ok: false, reason: "malformed" };
  const draft = parseCmssyRecordDraft(payload);
  if (!draft) return { ok: false, reason: "malformed" };
  const now = options.now ?? Date.now();
  const expiresAt = Number(token.slice(0, token.indexOf(".")));
  if (!Number.isSafeInteger(expiresAt)) {
    return { ok: false, reason: "token-invalid" };
  }
  if (expiresAt - now > MAX_TOKEN_LIFETIME_MS) {
    return { ok: false, reason: "token-invalid" };
  }
  const digest = await cmssyRecordDraftDigest(payload);
  const page = `${CMSSY_RECORD_DRAFT_TOKEN_PAGE_PREFIX}${digest}`;
  if (await verifyCmssyEditToken(token, draftSecret, { page, now })) {
    return { ok: true, draft, digest };
  }
  const expired =
    expiresAt <= now &&
    (await verifyCmssyEditToken(token, draftSecret, {
      page,
      now: expiresAt - 1,
    }));
  return { ok: false, reason: expired ? "token-expired" : "token-invalid" };
}

export async function verifyCmssyRecordDraft(
  payload: string | null | undefined,
  token: string | null | undefined,
  draftSecret: string,
  options: CmssyRecordDraftTokenOptions = {},
): Promise<VerifiedCmssyRecordDraft | null> {
  const checked = await checkCmssyRecordDraft(
    payload,
    token,
    draftSecret,
    options,
  );
  return checked.ok ? { draft: checked.draft, digest: checked.digest } : null;
}

const HEADER_PART = /^[A-Za-z0-9._-]+$/;

export function formatCmssyRecordDraftHeader(
  payload: string | null | undefined,
  token: string | null | undefined,
): string | null {
  if (!payload || !token) return null;
  if (payload.length > CMSSY_RECORD_DRAFT_MAX_LENGTH) return null;
  if (token.length > CMSSY_RECORD_DRAFT_TOKEN_MAX_LENGTH) return null;
  if (!HEADER_PART.test(payload) || !HEADER_PART.test(token)) return null;
  return `${token} ${payload}`;
}

export function parseCmssyRecordDraftHeader(
  header: string | null | undefined,
): { token: string; payload: string } | null {
  if (!header) return null;
  const separator = header.indexOf(" ");
  if (separator === -1) return null;
  const token = header.slice(0, separator);
  const payload = header.slice(separator + 1);
  return formatCmssyRecordDraftHeader(payload, token) === header
    ? { token, payload }
    : null;
}

export function cmssyRecordDraftHeaders(
  searchParams: URLSearchParams,
): Record<string, string> {
  const payload = searchParams.get(CMSSY_RECORD_DRAFT_QUERY_PARAM);
  const token = searchParams.get(CMSSY_RECORD_DRAFT_TOKEN_QUERY_PARAM);
  if (payload === null && token === null) {
    return { [CMSSY_RECORD_DRAFT_PROXY_HEADER]: "1" };
  }
  const header = formatCmssyRecordDraftHeader(payload, token);
  if (!header) return { [CMSSY_RECORD_DRAFT_PROXY_HEADER]: "malformed" };
  return {
    [CMSSY_RECORD_DRAFT_PROXY_HEADER]: "1",
    [CMSSY_RECORD_DRAFT_HEADER]: header,
  };
}

function replaceable(data: Record<string, unknown>, key: string): boolean {
  if (key === "__proto__") return false;
  if (!Object.prototype.hasOwnProperty.call(data, key)) return true;
  const current = data[key];
  return (
    typeof current === "string" || current === null || current === undefined
  );
}

export function overlayCmssyRecordDraft<T extends { data: unknown }>(
  record: T,
  draft: Pick<CmssyRecordDraft, "values">,
  numericFields?: readonly CmssyNumericDraftField<T["data"], string>[],
): { record: T; fields: string[] } | null;
export function overlayCmssyRecordDraft<
  T extends { data: unknown },
  const K extends string = string,
>(
  record: T,
  draft: Pick<CmssyRecordDraft, "values">,
  numericFields?: readonly CmssyNumericDraftField<T["data"], K>[],
): { record: T; fields: string[] } | null;
export function overlayCmssyRecordDraft<
  T extends { data: unknown },
  const K extends string = string,
>(
  record: T,
  draft: Pick<CmssyRecordDraft, "values">,
  numericFields: readonly CmssyNumericDraftField<T["data"], K>[] = [],
): { record: T; fields: string[] } | null {
  const stored = record.data;
  if (!isObject(stored)) return null;
  const numeric = new Set<string>(
    Array.isArray(numericFields) ? numericFields : [],
  );
  const data = { ...stored };
  const fields: string[] = [];
  for (const [key, value] of Object.entries(draft.values)) {
    if (numeric.has(key)) {
      if (
        key === "__proto__" ||
        !Object.prototype.hasOwnProperty.call(stored, key) ||
        typeof stored[key] !== "number"
      )
        continue;
      // The signer emits String(amount). Reject alternate encodings and blanks.
      const amount = Number(value);
      if (!Number.isFinite(amount) || amount < 0 || String(amount) !== value)
        continue;
      data[key] = amount;
    } else {
      if (!replaceable(stored, key)) continue;
      data[key] = value;
    }
    fields.push(key);
  }
  return { record: { ...record, data }, fields };
}

export async function resolveCmssyRecordDraft<
  T extends { id: string; data: unknown },
>(
  record: T,
  input: ResolveCmssyRecordDraftInput<
    CmssyNumericDraftField<T["data"], string>
  >,
): Promise<ResolvedCmssyRecordDraft<T>>;
export async function resolveCmssyRecordDraft<
  T extends { id: string; data: unknown },
  const K extends string = string,
>(
  record: T,
  input: ResolveCmssyRecordDraftInput<CmssyNumericDraftField<T["data"], K>>,
): Promise<ResolvedCmssyRecordDraft<T>>;
export async function resolveCmssyRecordDraft<
  T extends { id: string; data: unknown },
  const K extends string = string,
>(
  record: T,
  input: ResolveCmssyRecordDraftInput<CmssyNumericDraftField<T["data"], K>>,
): Promise<ResolvedCmssyRecordDraft<T>> {
  const refused = (
    reason?: CmssyRecordDraftReason,
  ): ResolvedCmssyRecordDraft<T> => ({
    record,
    applied: { digest: null, fields: [], ...(reason ? { reason } : {}) },
  });
  if (!input.draftSecret) return refused("no-secret");
  if (!input.header) {
    if (!input.proxy) return refused("no-proxy");
    return refused(input.proxy === "malformed" ? "malformed" : undefined);
  }
  const parts = parseCmssyRecordDraftHeader(input.header);
  if (!parts) return refused("malformed");
  const checked = await checkCmssyRecordDraft(
    parts.payload,
    parts.token,
    input.draftSecret,
    input.now === undefined ? {} : { now: input.now },
  );
  if (!checked.ok) return refused(checked.reason);
  const { draft, digest } = checked;
  if (draft.recordId !== record.id) return refused("other-record");
  if (input.locale !== undefined && draft.locale !== input.locale) {
    return refused("other-locale");
  }
  const laid = overlayCmssyRecordDraft<T, K>(
    record,
    draft,
    input.numericFields,
  );
  if (!laid) return refused("no-data");
  return { record: laid.record, applied: { digest, fields: laid.fields } };
}
