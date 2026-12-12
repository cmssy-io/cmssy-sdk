import { NextResponse, type NextRequest } from "next/server";
import {
  CMSSY_EDIT_QUERY_PARAM,
  CMSSY_PREVIEW_QUERY_PARAM,
  CMSSY_SECRET_QUERY_PARAM,
  applyCmssyCsp,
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

export async function cmssyPreviewResponse(
  request: NextRequest,
  config: Pick<CmssyConfig, "draftSecret" | "editorOrigin">,
  options: { draftRoute?: string } = {},
): Promise<NextResponse | null> {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const { searchParams } = request.nextUrl;
  if (searchParams.getAll(CMSSY_EDIT_QUERY_PARAM).includes("1")) return null;
  if (!(await isVerifiedPreviewUrl(request.nextUrl, config))) return null;

  const credential = searchParams.get(CMSSY_SECRET_QUERY_PARAM) ?? "";
  const cookie = request.headers.get("cookie");
  const draftUrl = new URL(
    options.draftRoute ?? CMSSY_DRAFT_ROUTE,
    request.nextUrl.origin,
  );
  const value = await bypassValue(draftUrl, credential, cookie);
  if (!value) {
    warnDraftRouteMissing(draftUrl);
    return null;
  }

  const target = new URL(request.nextUrl);
  target.searchParams.delete(CMSSY_PREVIEW_QUERY_PARAM);
  target.searchParams.delete(CMSSY_SECRET_QUERY_PARAM);
  const headers = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const forwarded = request.headers.get(name);
    if (forwarded) headers.set(name, forwarded);
  }
  headers.set(
    "cookie",
    [...cookiesWithout(cookie, BYPASS_COOKIE), `${BYPASS_COOKIE}=${value}`].join(
      "; ",
    ),
  );
  const page = await fetch(target, {
    method: request.method,
    headers,
    cache: "no-store",
    redirect: "manual",
  });

  const responseHeaders = new Headers(page.headers);
  for (const name of DROPPED_RESPONSE_HEADERS) responseHeaders.delete(name);
  const response = new NextResponse(page.body, {
    status: page.status,
    headers: responseHeaders,
  });
  applyCmssyCsp(response, { editorOrigin: config.editorOrigin });
  return response;
}

let warned = false;

function warnDraftRouteMissing(draftUrl: URL): void {
  if (process.env.NODE_ENV === "production" || warned) return;
  warned = true;
  console.error(
    `[cmssy] The editor asked for a record preview, but ${draftUrl.pathname} did not turn draft mode on. ` +
      `Add the draft route:\n\n` +
      `  // app/api/draft/route.ts\n` +
      `  export const GET = createDraftRoute(cmssy);\n\n` +
      `Until then an unpublished record answers 404 in the editor.`,
  );
}
