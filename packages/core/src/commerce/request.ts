import { resolveApiUrl, type FetchLike } from "../content/content-client";
import {
  CmssyError,
  isCmssyError,
  normalize,
  type RequestOptions,
} from "../data/delivery-runtime";
import { isGraphqlRead, type CmssyOperation } from "../data/document";
import { postGraphql } from "../data/http";

export type CommerceRequestOptions = Pick<
  RequestOptions,
  "signal" | "timeout" | "retry"
>;

export interface CommerceApiOptions extends CommerceRequestOptions {
  /** The token of an integration. Keep it on your server. */
  token: string;
  apiUrl?: string;
  fetch?: FetchLike;
}

const DEFAULT_TIMEOUT_MS = 30_000;

export type CommerceExecute = <T, V>(
  document: CmssyOperation<T, V>,
  variables: V,
  options?: CommerceRequestOptions,
) => Promise<T>;

export function createExecute(input: CommerceApiOptions): CommerceExecute {
  if (typeof window !== "undefined")
    throw new CmssyError(
      "SERVER_ONLY",
      "cmssy: the commerce API needs an integration token, so it runs on a server only. Use createClient().commerce in a browser",
    );
  const token = input.token?.trim();
  if (!token) throw new TypeError("cmssy: token is required");
  const url = resolveApiUrl(input.apiUrl);

  return async (document, variables, options = {}) => {
    const signals = [input.signal, options.signal].filter((s) => s !== undefined);
    signals.push(
      AbortSignal.timeout(options.timeout ?? input.timeout ?? DEFAULT_TIMEOUT_MS),
    );
    const signal = AbortSignal.any(signals);
    const transport = input.fetch ?? (globalThis.fetch as unknown as FetchLike);
    const fetch: FetchLike = async (address, init) => {
      try {
        return await transport(address, init);
      } catch (error) {
        if (error instanceof TypeError)
          throw new CmssyError("NETWORK_ERROR", error.message, error);
        throw error;
      }
    };
    const read = isGraphqlRead(document);
    try {
      signal.throwIfAborted();
      return await postGraphql(url, document, variables, {
        fetch,
        signal,
        headers: { authorization: `Bearer ${token}` },
        // A write is sent once. After a lost answer only you know whether to
        // repeat it, with the same key, or to read its result.
        retry: read
          ? (options.retry ?? input.retry ?? "interactive")
          : false,
        label: "commerce request",
      });
    } catch (error) {
      if (!read && signal.aborted && signal.reason?.name !== "TimeoutError")
        throw new CmssyError(
          "ABORTED",
          "cmssy: the write was canceled before its answer came",
          signal.reason,
        );
      return normalize(error, signal);
    }
  };
}

const NO_ANSWER: ReadonlySet<string> = new Set([
  "NETWORK_ERROR",
  "TIMEOUT",
  "ABORTED",
  "INVALID_RESPONSE",
  "INTERNAL_SERVER_ERROR",
]);

/**
 * True when a write failed without a clear refusal, so it may have happened.
 * Repeat it with the same idempotency key and input, or read its result. A new
 * key could do it twice.
 */
export function isOutcomeUnknown(error: unknown): boolean {
  if (isCmssyError(error))
    return NO_ANSWER.has(error.code) || (error.status ?? 0) >= 500;
  return error instanceof Error && error.name === "AbortError";
}
