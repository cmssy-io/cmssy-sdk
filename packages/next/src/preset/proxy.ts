import { NextResponse, type NextRequest } from "next/server";
import { resolveSiteLocales } from "@cmssy/core/internal/locale";
import type { CmssyConfig } from "@cmssy/core";
import { applyCmssyCsp } from "@cmssy/core";
import {
  CMSSY_EDIT_HEADER,
  CMSSY_RECORD_DRAFT_HEADER,
  CMSSY_RECORD_DRAFT_PROXY_HEADER,
  cmssyRecordDraftHeaders,
} from "@cmssy/core";
import { CMSSY_EDIT_PATH_PREFIX, cmssyEditRewrite } from "../edit-middleware";
import {
  cmssyPreviewRefreshCookie,
  cmssyPreviewResponse,
  cmssyRecordDraftRedirect,
  withoutPreviewParams,
} from "../preview-proxy";
import { CMSSY_LOCALE_HEADER, localeForPathname } from "@cmssy/core/internal/locale";

export interface CmssyProxyCookie {
  name: string;
  value: string;
  options?: Omit<Parameters<NextResponse["cookies"]["set"]>[2], "name" | "value">;
}

export interface CmssyProxyOptions {
  stripLocalePrefix?: boolean;
  draftRoute?: string;
  cookies?: (
    request: NextRequest,
  ) => Promise<CmssyProxyCookie[]> | CmssyProxyCookie[];
}

const DEFAULT_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
} as const;

function mergeCookieHeader(
  header: string | null,
  writes: CmssyProxyCookie[],
): string {
  const written = new Set(writes.map((write) => write.name));
  const kept = (header ?? "")
    .split(/; */)
    .filter(Boolean)
    .filter((cookie) => !written.has(cookie.split("=")[0] ?? ""));
  const added = writes
    .filter((write) => write.value)
    .map((write) => `${write.name}=${write.value}`);
  return [...kept, ...added].join("; ");
}

export function createCmssyProxy(
  config: CmssyConfig,
  options: CmssyProxyOptions = {},
) {
  return async function cmssyProxy(request: NextRequest): Promise<NextResponse> {
    const draftRedirect = cmssyRecordDraftRedirect(request);
    if (draftRedirect) return draftRedirect;

    const { pathname } = request.nextUrl;

    const refreshCookie = await cmssyPreviewRefreshCookie(request, config, {
      draftRoute: options.draftRoute,
    });
    if (!refreshCookie) {
      const preview = await cmssyPreviewResponse(request, config, {
        draftRoute: options.draftRoute,
      });
      if (preview) return preview;
    }

    const requestHeaders = new Headers(request.headers);
    requestHeaders.delete(CMSSY_EDIT_HEADER);
    requestHeaders.delete(CMSSY_LOCALE_HEADER);
    requestHeaders.delete(CMSSY_RECORD_DRAFT_HEADER);
    requestHeaders.set(CMSSY_RECORD_DRAFT_PROXY_HEADER, "1");
    if (refreshCookie) {
      requestHeaders.set("cookie", refreshCookie);
      const recordDraft = cmssyRecordDraftHeaders(request.nextUrl.searchParams);
      for (const [name, value] of Object.entries(recordDraft)) {
        requestHeaders.set(name, value);
      }
    }

    const writes = (await options.cookies?.(request)) ?? [];
    if (writes.length > 0) {
      requestHeaders.set(
        "cookie",
        mergeCookieHeader(requestHeaders.get("cookie"), writes),
      );
    }
    const persist = <T extends NextResponse>(response: T): T => {
      if (refreshCookie) {
        response.headers.set("cache-control", "private, no-store");
        applyCmssyCsp(response, { editorOrigin: config.editorOrigin });
      }
      for (const write of writes) {
        response.cookies.set(write.name, write.value, {
          ...DEFAULT_COOKIE_OPTIONS,
          ...write.options,
          ...(write.value ? {} : { maxAge: 0 }),
        });
      }
      return response;
    };

    const contentPath = pathname.startsWith(`${CMSSY_EDIT_PATH_PREFIX}/`)
      ? pathname.slice(CMSSY_EDIT_PATH_PREFIX.length)
      : pathname;
    const locale = await localeForPathname(config, contentPath);
    requestHeaders.set(CMSSY_LOCALE_HEADER, locale);

    const editHeaders = new Headers(requestHeaders);
    editHeaders.set(CMSSY_EDIT_HEADER, "1");
    const editRewrite = await cmssyEditRewrite(request, config, {
      requestHeaders: editHeaders,
    });
    if (editRewrite) {
      applyCmssyCsp(editRewrite, { editorOrigin: config.editorOrigin });
      return persist(editRewrite);
    }

    if (options.stripLocalePrefix && pathname.startsWith(`/${locale}`)) {
      const { defaultLocale } = await resolveSiteLocales(config);
      if (locale !== defaultLocale) {
        const url = request.nextUrl.clone();
        url.pathname = pathname.slice(locale.length + 1) || "/";
        return persist(
          NextResponse.rewrite(refreshCookie ? withoutPreviewParams(url) : url, {
            request: { headers: requestHeaders },
          }),
        );
      }
    }

    if (refreshCookie) {
      return persist(
        NextResponse.rewrite(withoutPreviewParams(request.nextUrl), {
          request: { headers: requestHeaders },
        }),
      );
    }
    return persist(NextResponse.next({ request: { headers: requestHeaders } }));
  };
}

export const cmssyProxyMatcher = [
  "/((?!_next/|api/|\\.well-known/|.*\\.(?:avif|bmp|css|csv|eot|gif|gz|ico|jpeg|jpg|js|json|map|mjs|mp3|mp4|ogg|otf|pdf|png|svg|ttf|txt|wasm|wav|webm|webmanifest|webp|woff|woff2|xml|zip)$).*)",
];
