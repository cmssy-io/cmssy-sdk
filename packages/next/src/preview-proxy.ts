import { NextResponse, type NextRequest } from "next/server";
import {
  CMSSY_EDIT_QUERY_PARAM,
  CMSSY_PREVIEW_QUERY_PARAM,
  CMSSY_RECORD_DRAFT_QUERY_PARAM,
  CMSSY_RECORD_DRAFT_TOKEN_QUERY_PARAM,
  CMSSY_SECRET_QUERY_PARAM,
  applyCmssyCsp,
  cmssyRecordDraftHeaders,
  CMSSY_RECORD_DRAFT_HEADER,
  isVerifiedPreviewUrl,
  type CmssyConfig,
} from "@cmssy/core";

export const CMSSY_DRAFT_ROUTE = "/api/draft";

const BYPASS_COOKIE = "__prerender_bypass";
const FORWARDED_HEADERS = ["accept", "accept-language", "user-agent"];
const DROPPED_RESPONSE_HEADERS = [
  "content-encoding",
  "content-length",
  "set-cookie",
  "transfer-encoding",
];

const FETCH_TIMEOUT_MS = 10_000;

export function isCmssyDataRequest(request: NextRequest): boolean {
  const destination = request.headers.get("sec-fetch-dest");
  if (destination) return destination === "empty";
  const accept = request.headers.get("accept");
  return accept !== null && !accept.includes("text/html");
}

const bypassValues = new Map<string, Promise<string | null>>();

function cookiesWithout(header: string | null, name: string): string[] {
  return (header ?? "")
    .split(/; */)
    .filter(Boolean)
    .filter((cookie) => cookie.split("=")[0] !== name);
}

async function readBypassValue(
  draftUrl: URL,
  credential: string,
  cookie: string | null,
): Promise<string | null> {
  const url = new URL(draftUrl);
  url.searchParams.set("secret", credential);
  const response = await fetch(url, {
    redirect: "manual",
    cache: "no-store",
    headers: cookie ? { cookie } : undefined,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  for (const written of response.headers.getSetCookie()) {
    const [pair = ""] = written.split(";");
    const separator = pair.indexOf("=");
    if (pair.slice(0, separator).trim() !== BYPASS_COOKIE) continue;
    const value = pair.slice(separator + 1).trim();
    if (value) return value;
  }
  return null;
}

async function bypassValue(
  draftUrl: URL,
  credential: string,
  cookie: string | null,
): Promise<string | null> {
  const key = draftUrl.href;
  const known = bypassValues.get(key);
  if (known) return known;
  const pending = readBypassValue(draftUrl, credential, cookie).catch(
    () => null,
  );
  bypassValues.set(key, pending);
  const value = await pending;
  if (!value) bypassValues.delete(key);
  return value;
}

async function draftCookieFor(
  request: NextRequest,
  config: Pick<CmssyConfig, "draftSecret">,
  options: { draftRoute?: string },
): Promise<string | null> {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const { searchParams } = request.nextUrl;
  if (searchParams.getAll(CMSSY_EDIT_QUERY_PARAM).includes("1")) return null;
  if (!(await isVerifiedPreviewUrl(request.nextUrl, config))) return null;

  const credential = searchParams.get(CMSSY_SECRET_QUERY_PARAM) ?? "";
  const cookie = request.headers.get("cookie");
  const draftUrl = new URL(
    `${request.nextUrl.basePath}${options.draftRoute ?? CMSSY_DRAFT_ROUTE}`,
    request.nextUrl.origin,
  );
  const value = await bypassValue(draftUrl, credential, cookie);
  if (!value) {
    warnPreviewUnavailable(
      `${draftUrl.pathname} did not turn draft mode on. It must be the route createDraftRoute(cmssy) serves ` +
        `(app/api/draft/route.ts, or the path passed as draftRoute), and CMSSY_DRAFT_SECRET must be at least 16 characters.`,
    );
    return null;
  }
  return [
    ...cookiesWithout(cookie, BYPASS_COOKIE),
    `${BYPASS_COOKIE}=${value}`,
  ].join("; ");
}

export function withoutPreviewParams(url: URL): URL {
  const target = new URL(url);
  target.searchParams.delete(CMSSY_PREVIEW_QUERY_PARAM);
  target.searchParams.delete(CMSSY_SECRET_QUERY_PARAM);
  target.searchParams.delete(CMSSY_RECORD_DRAFT_QUERY_PARAM);
  target.searchParams.delete(CMSSY_RECORD_DRAFT_TOKEN_QUERY_PARAM);
  return target;
}

export function cmssyRecordDraftRedirect(
  request: NextRequest,
): NextResponse | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (isCmssyDataRequest(request)) return null;
  const { searchParams } = request.nextUrl;
  if (
    !searchParams.has(CMSSY_RECORD_DRAFT_QUERY_PARAM) &&
    !searchParams.has(CMSSY_RECORD_DRAFT_TOKEN_QUERY_PARAM)
  ) {
    return null;
  }
  const target = new URL(request.nextUrl);
  target.searchParams.delete(CMSSY_RECORD_DRAFT_QUERY_PARAM);
  target.searchParams.delete(CMSSY_RECORD_DRAFT_TOKEN_QUERY_PARAM);
  return NextResponse.redirect(target, {
    status: 307,
    headers: { "cache-control": "no-store" },
  });
}

export function cmssyRecordDraftHeader(request: NextRequest): string | null {
  return (
    cmssyRecordDraftHeaders(request.nextUrl.searchParams)[
      CMSSY_RECORD_DRAFT_HEADER
    ] ?? null
  );
}

export async function cmssyPreviewRefreshCookie(
  request: NextRequest,
  config: Pick<CmssyConfig, "draftSecret">,
  options: { draftRoute?: string } = {},
): Promise<string | null> {
  if (!isCmssyDataRequest(request)) return null;
  return draftCookieFor(request, config, options);
}

export async function cmssyPreviewResponse(
  request: NextRequest,
  config: Pick<CmssyConfig, "draftSecret" | "editorOrigin">,
  options: { draftRoute?: string } = {},
): Promise<NextResponse | null> {
  const draftCookie = await draftCookieFor(request, config, options);
  if (!draftCookie) return null;

  const credential =
    request.nextUrl.searchParams.get(CMSSY_SECRET_QUERY_PARAM) ?? "";
  const target = withoutPreviewParams(request.nextUrl);
  const headers = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const forwarded = request.headers.get(name);
    if (forwarded) headers.set(name, forwarded);
  }
  headers.set("cookie", draftCookie);
  let page: Response;
  try {
    page = await fetch(target, {
      method: request.method,
      headers,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    warnPreviewUnavailable(
      `the site could not fetch its own page at ${target.origin}${target.pathname}.`,
    );
    return null;
  }

  const responseHeaders = new Headers(page.headers);
  for (const name of DROPPED_RESPONSE_HEADERS) responseHeaders.delete(name);
  for (const name of [...responseHeaders.keys()]) {
    if (name.startsWith("x-middleware-")) responseHeaders.delete(name);
  }
  const location = responseHeaders.get("location");
  if (location) {
    responseHeaders.set(
      "location",
      previewLocation(location, request.nextUrl, credential),
    );
  }
  const response = new NextResponse(page.body, {
    status: page.status,
    headers: responseHeaders,
  });
  applyCmssyCsp(response, { editorOrigin: config.editorOrigin });
  return response;
}

function previewLocation(
  location: string,
  requested: URL,
  credential: string,
): string {
  let next: URL;
  try {
    next = new URL(location, requested);
  } catch {
    return location;
  }
  if (next.origin !== requested.origin) return location;
  next.searchParams.set(CMSSY_PREVIEW_QUERY_PARAM, "1");
  next.searchParams.set(CMSSY_SECRET_QUERY_PARAM, credential);
  return next.href;
}

let warned = false;

function warnPreviewUnavailable(reason: string): void {
  if (process.env.NODE_ENV === "production" || warned) return;
  warned = true;
  console.error(
    `[cmssy] The editor asked for a record preview, but ${reason} ` +
      `Until that is fixed an unpublished record answers 404 in the editor.`,
  );
}
