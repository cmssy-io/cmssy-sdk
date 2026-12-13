import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { CMSSY_EDIT_URL_TOKEN_PAGE, mintCmssyEditToken } from "@cmssy/core";
import {
  cmssyPreviewRefreshCookie,
  cmssyPreviewResponse,
  cmssyRecordDraftHeader,
  cmssyRecordDraftRedirect,
  withoutPreviewParams,
  isCmssyDataRequest,
} from "../preview-proxy";

const SECRET = "draft-secret-1234";
const CONFIG = { draftSecret: SECRET, editorOrigin: "https://app.cmssy.io" };

interface Call {
  url: URL;
  cookie: string | null;
  headers: Headers;
  redirect: RequestRedirect | undefined;
  method: string | undefined;
  signal: AbortSignal | null | undefined;
}

function stubSite(
  options: {
    bypass?: string | null;
    page?: Response;
    pageFails?: boolean;
  } = {},
) {
  const bypass = options.bypass === undefined ? "bypass-id" : options.bypass;
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: URL | string, init: RequestInit = {}) => {
      const url = new URL(String(input));
      const headers = new Headers(init.headers);
      calls.push({
        url,
        cookie: headers.get("cookie"),
        headers,
        redirect: init.redirect,
        method: init.method,
        signal: init.signal,
      });
      if (url.pathname.endsWith("/draft")) {
        const response = new Response(null, { status: 307 });
        response.headers.append("set-cookie", "visit=other; Path=/");
        if (bypass) {
          response.headers.append(
            "set-cookie",
            `__prerender_bypass=${bypass}; Path=/; HttpOnly; Secure; SameSite=None`,
          );
        }
        return response;
      }
      if (options.pageFails) throw new TypeError("fetch failed");
      return (
        options.page ??
        new Response("<h1>Draft hub</h1>", {
          status: 200,
          headers: {
            "content-type": "text/html",
            "set-cookie": "leak=1",
            "content-length": "999",
          },
        })
      );
    }),
  );
  const draftCalls = () =>
    calls.filter((call) => call.url.pathname.endsWith("/draft"));
  const pageCalls = () =>
    calls.filter((call) => !call.url.pathname.endsWith("/draft"));
  return { calls, draftCalls, pageCalls };
}

let host = 0;
const request = (
  path: string,
  init?: ConstructorParameters<typeof NextRequest>[1],
) => new NextRequest(`https://shop${host}.test${path}`, init);
const preview = (path: string, credential = SECRET) =>
  `${path}${path.includes("?") ? "&" : "?"}cmssyPreview=1&cmssySecret=${encodeURIComponent(credential)}`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  host += 1;
});

describe("cmssyPreviewResponse", () => {
  it("renders the same path in draft mode and hands the page back", async () => {
    const site = stubSite();

    const response = await cmssyPreviewResponse(
      request(preview("/p/hub?ref=a")),
      CONFIG,
    );

    expect(response?.status).toBe(200);
    await expect(response?.text()).resolves.toBe("<h1>Draft hub</h1>");
    const [page] = site.pageCalls();
    expect(page?.url.pathname).toBe("/p/hub");
    expect(page?.cookie).toBe("__prerender_bypass=bypass-id");
    expect(page?.redirect).toBe("manual");
  });

  it("keeps the visitor query and drops the credential from the inner request", async () => {
    const site = stubSite();

    await cmssyPreviewResponse(request(preview("/p/hub?ref=a")), CONFIG);

    const [page] = site.pageCalls();
    expect(page?.url.search).toBe("?ref=a");
  });

  it("turns draft mode on with the credential it was given, never the raw secret", async () => {
    const site = stubSite();
    const token = await mintCmssyEditToken(SECRET, {
      page: CMSSY_EDIT_URL_TOKEN_PAGE,
    });

    await cmssyPreviewResponse(request(preview("/p/hub", token)), CONFIG);

    const [draft] = site.draftCalls();
    expect(draft?.url.pathname).toBe("/api/draft");
    expect(draft?.url.searchParams.get("secret")).toBe(token);
    expect(draft?.url.href).not.toContain(SECRET);
    expect(draft?.redirect).toBe("manual");
  });

  it("reads the draft route the site names", async () => {
    const site = stubSite();

    await cmssyPreviewResponse(request(preview("/p/hub")), CONFIG, {
      draftRoute: "/internal/draft",
    });

    expect(site.draftCalls()[0]?.url.pathname).toBe("/internal/draft");
  });

  it("stores nothing in the browser and lets the editor frame the page", async () => {
    stubSite();

    const response = await cmssyPreviewResponse(
      request(preview("/p/hub")),
      CONFIG,
    );

    expect(response?.headers.get("set-cookie")).toBeNull();
    expect(response?.headers.get("content-length")).toBeNull();
    expect(response?.headers.get("content-type")).toBe("text/html");
    expect(response?.headers.get("content-security-policy")).toBe(
      "frame-ancestors https://app.cmssy.io",
    );
  });

  it("replaces a bypass cookie the caller sent and keeps their other cookies", async () => {
    const site = stubSite();

    await cmssyPreviewResponse(
      request(preview("/p/hub"), {
        headers: { cookie: "session=abc; __prerender_bypass=forged" },
      }),
      CONFIG,
    );

    expect(site.pageCalls()[0]?.cookie).toBe(
      "session=abc; __prerender_bypass=bypass-id",
    );
  });

  it("forwards only the headers a page render needs", async () => {
    const site = stubSite();

    await cmssyPreviewResponse(
      request(preview("/p/hub"), {
        headers: {
          "accept-language": "pl",
          authorization: "Bearer visitor",
          "x-cmssy-edit": "1",
        },
      }),
      CONFIG,
    );

    const headers = site.pageCalls()[0]?.headers;
    expect(headers?.get("accept-language")).toBe("pl");
    expect(headers?.get("authorization")).toBeNull();
    expect(headers?.get("x-cmssy-edit")).toBeNull();
  });

  it("hands a data refresh the draft cookie instead of fetching the page", async () => {
    const site = stubSite();

    const cookie = await cmssyPreviewRefreshCookie(
      request(preview("/p/hub?ref=a"), {
        headers: {
          "sec-fetch-dest": "empty",
          cookie: "session=abc; __prerender_bypass=stale",
        },
      }),
      CONFIG,
    );

    expect(cookie).toBe("session=abc; __prerender_bypass=bypass-id");
    expect(site.pageCalls()).toEqual([]);
  });

  it("has no draft cookie for a document, a forged credential, an editor request or a write", async () => {
    const site = stubSite();
    const refresh = { "sec-fetch-dest": "empty" };

    await expect(
      cmssyPreviewRefreshCookie(
        request(preview("/p/hub"), {
          headers: { "sec-fetch-dest": "iframe" },
        }),
        CONFIG,
      ),
    ).resolves.toBeNull();
    await expect(
      cmssyPreviewRefreshCookie(request(preview("/p/hub")), CONFIG),
    ).resolves.toBeNull();
    await expect(
      cmssyPreviewRefreshCookie(
        request(preview("/p/hub", "forged-secret-000000"), {
          headers: refresh,
        }),
        CONFIG,
      ),
    ).resolves.toBeNull();
    await expect(
      cmssyPreviewRefreshCookie(
        request(preview("/p/hub?cmssyEdit=1"), { headers: refresh }),
        CONFIG,
      ),
    ).resolves.toBeNull();
    await expect(
      cmssyPreviewRefreshCookie(
        request(preview("/p/hub"), { method: "POST", headers: refresh }),
        CONFIG,
      ),
    ).resolves.toBeNull();
    expect(site.calls).toEqual([]);
  });

  it("has no draft cookie for a refresh when the draft route sets none", async () => {
    stubSite({ bypass: null });
    vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      cmssyPreviewRefreshCookie(
        request(preview("/p/hub"), {
          headers: { "sec-fetch-dest": "empty" },
        }),
        CONFIG,
      ),
    ).resolves.toBeNull();
  });

  it("does not repeat a rewrite the proxy already made for the page it fetched", async () => {
    stubSite({
      page: new Response("<h1>Draft hub</h1>", {
        status: 200,
        headers: {
          "x-middleware-rewrite": "/p/hub",
          "x-middleware-next": "1",
          "x-site": "kept",
        },
      }),
    });

    const response = await cmssyPreviewResponse(
      request(preview("/en/p/hub")),
      CONFIG,
    );

    expect(response?.headers.get("x-middleware-rewrite")).toBeNull();
    expect(response?.headers.get("x-middleware-next")).toBeNull();
    expect(response?.headers.get("x-site")).toBe("kept");
    await expect(response?.text()).resolves.toBe("<h1>Draft hub</h1>");
  });

  it("asks for the bypass value once per site", async () => {
    const site = stubSite();

    await cmssyPreviewResponse(request(preview("/p/hub")), CONFIG);
    await cmssyPreviewResponse(request(preview("/p/mat")), CONFIG);

    expect(site.draftCalls()).toHaveLength(1);
    expect(site.pageCalls()).toHaveLength(2);
  });

  it("gives up on a site that does not answer instead of hanging the editor", async () => {
    const site = stubSite();

    await cmssyPreviewResponse(request(preview("/p/hub")), CONFIG);

    expect(site.draftCalls()[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(site.pageCalls()[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("asks for the page with the method it was asked with", async () => {
    const site = stubSite({ page: new Response(null, { status: 200 }) });

    await cmssyPreviewResponse(
      request(preview("/p/hub"), { method: "HEAD" }),
      CONFIG,
    );

    expect(site.pageCalls()[0]?.method).toBe("HEAD");
  });

  it("keeps the preview on a redirect the page sends within the site", async () => {
    stubSite({
      page: new Response(null, {
        status: 308,
        headers: { location: "/p/hub-renamed?ref=a" },
      }),
    });

    const response = await cmssyPreviewResponse(
      request(preview("/p/hub")),
      CONFIG,
    );

    const location = new URL(response?.headers.get("location") ?? "");
    expect(response?.status).toBe(308);
    expect(location.pathname).toBe("/p/hub-renamed");
    expect(location.searchParams.get("ref")).toBe("a");
    expect(location.searchParams.get("cmssyPreview")).toBe("1");
    expect(location.searchParams.get("cmssySecret")).toBe(SECRET);
  });

  it("never sends the credential along on a redirect to another site", async () => {
    stubSite({
      page: new Response(null, {
        status: 307,
        headers: { location: "https://elsewhere.test/p/hub" },
      }),
    });

    const response = await cmssyPreviewResponse(
      request(preview("/p/hub")),
      CONFIG,
    );

    expect(response?.headers.get("location")).toBe(
      "https://elsewhere.test/p/hub",
    );
  });

  it("falls back to the public page when the site cannot fetch itself", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubSite({ pageFails: true });

    await expect(
      cmssyPreviewResponse(request(preview("/p/hub")), CONFIG),
    ).resolves.toBeNull();
  });

  it("looks for the draft route under the app's basePath", async () => {
    const site = stubSite();

    await cmssyPreviewResponse(
      new NextRequest(`https://shop${host}.test/docs${preview("/p/hub")}`, {
        nextConfig: { basePath: "/docs" },
      }),
      CONFIG,
    );

    expect(site.draftCalls()[0]?.url.pathname).toBe("/docs/api/draft");
    expect(site.pageCalls()[0]?.url.pathname).toBe("/docs/p/hub");
  });

  it("shares one draft-route call between previews that arrive together", async () => {
    const site = stubSite();

    await Promise.all([
      cmssyPreviewResponse(request(preview("/p/hub")), CONFIG),
      cmssyPreviewResponse(request(preview("/p/mat")), CONFIG),
    ]);

    expect(site.draftCalls()).toHaveLength(1);
  });

  it("passes a missing record through as the page answered it", async () => {
    stubSite({ page: new Response("gone", { status: 404 }) });

    const response = await cmssyPreviewResponse(
      request(preview("/p/nope")),
      CONFIG,
    );

    expect(response?.status).toBe(404);
  });

  it("leaves a forged credential to the public page, without touching the draft route", async () => {
    const site = stubSite();

    const response = await cmssyPreviewResponse(
      request(preview("/p/hub", "guessed-secret-0000")),
      CONFIG,
    );

    expect(response).toBeNull();
    expect(site.calls).toHaveLength(0);
  });

  it("leaves a visitor request alone", async () => {
    const site = stubSite();

    await expect(
      cmssyPreviewResponse(request("/p/hub"), CONFIG),
    ).resolves.toBeNull();
    expect(site.calls).toHaveLength(0);
  });

  it("leaves an editor request to the edit route", async () => {
    const site = stubSite();

    await expect(
      cmssyPreviewResponse(request(`${preview("/about")}&cmssyEdit=1`), CONFIG),
    ).resolves.toBeNull();
    expect(site.calls).toHaveLength(0);
  });

  it("never replays a write", async () => {
    const site = stubSite();

    await expect(
      cmssyPreviewResponse(
        request(preview("/p/hub"), { method: "POST" }),
        CONFIG,
      ),
    ).resolves.toBeNull();
    expect(site.calls).toHaveLength(0);
  });

  it("falls back to the public page when the draft route sets no cookie, and asks again next time", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const site = stubSite({ bypass: null });

    await expect(
      cmssyPreviewResponse(request(preview("/p/hub")), CONFIG),
    ).resolves.toBeNull();
    await cmssyPreviewResponse(request(preview("/p/hub")), CONFIG);

    expect(site.draftCalls()).toHaveLength(2);
    expect(site.pageCalls()).toHaveLength(0);
  });
});

describe("withoutPreviewParams", () => {
  it("drops the preview flag, the credential and a record draft, and nothing else", () => {
    const url = new URL(
      "https://shop.test/p/hub?a=1&cmssyPreview=1&cmssySecret=s&cmssyDraft=d&cmssyDraftToken=t&b=2",
    );

    expect(withoutPreviewParams(url).href).toBe(
      "https://shop.test/p/hub?a=1&b=2",
    );
    expect(url.searchParams.get("cmssyDraft")).toBe("d");
  });

  it("keeps a record draft out of the page the preview fetches from itself", async () => {
    const site = stubSite();

    await cmssyPreviewResponse(
      request(preview("/p/hub?ref=a&cmssyDraft=d&cmssyDraftToken=1.ab")),
      CONFIG,
    );

    expect(site.pageCalls()[0]?.url.search).toBe("?ref=a");
  });
});

describe("cmssyRecordDraftRedirect", () => {
  it("answers a document load carrying a draft with the same address without it, never cached", () => {
    const response = cmssyRecordDraftRedirect(
      request(preview("/p/hub?ref=a&cmssyDraft=d&cmssyDraftToken=1.ab")),
    );

    expect(response?.status).toBe(307);
    expect(response?.headers.get("location")).toBe(
      `https://shop${host}.test/p/hub?ref=a&cmssyPreview=1&cmssySecret=${SECRET}`,
    );
    expect(response?.headers.get("cache-control")).toBe("no-store");
  });

  it("redirects on either parameter alone, and a HEAD like a GET", () => {
    expect(
      cmssyRecordDraftRedirect(request("/p/hub?cmssyDraft=d"))?.status,
    ).toBe(307);
    expect(
      cmssyRecordDraftRedirect(
        request("/p/hub?cmssyDraftToken=1.ab", { method: "HEAD" }),
      )?.headers.get("location"),
    ).toBe(`https://shop${host}.test/p/hub`);
  });

  it("keeps the app's basePath on the address it redirects to", () => {
    const response = cmssyRecordDraftRedirect(
      new NextRequest(`https://shop${host}.test/docs/p/hub?cmssyDraft=d`, {
        nextConfig: { basePath: "/docs" },
      }),
    );

    expect(response?.headers.get("location")).toBe(
      `https://shop${host}.test/docs/p/hub`,
    );
  });

  it("leaves a data request, a write and a page without a draft alone", () => {
    expect(
      cmssyRecordDraftRedirect(
        request("/p/hub?cmssyDraft=d&cmssyDraftToken=1.ab", {
          headers: { "sec-fetch-dest": "empty" },
        }),
      ),
    ).toBeNull();
    expect(
      cmssyRecordDraftRedirect(
        request("/p/hub?cmssyDraft=d", { method: "POST" }),
      ),
    ).toBeNull();
    expect(cmssyRecordDraftRedirect(request(preview("/p/hub")))).toBeNull();
  });
});

describe("cmssyRecordDraftHeader", () => {
  it("joins the token and the payload", () => {
    expect(
      cmssyRecordDraftHeader(
        request("/p/hub?cmssyDraft=eyJ-_w&cmssyDraftToken=17.ab"),
      ),
    ).toBe("17.ab eyJ-_w");
  });

  it.each([
    ["no payload", "cmssyDraftToken=1.ab"],
    ["no token", "cmssyDraft=abc"],
    ["an empty token", "cmssyDraft=abc&cmssyDraftToken="],
    ["a payload with a space", "cmssyDraft=a+b&cmssyDraftToken=1.ab"],
    ["a payload with a line break", "cmssyDraft=a%0Ab&cmssyDraftToken=1.ab"],
    ["a token with a space", "cmssyDraft=abc&cmssyDraftToken=1.ab%20x"],
    [
      "a payload over the bound",
      `cmssyDraft=${"a".repeat(8193)}&cmssyDraftToken=1.ab`,
    ],
    [
      "a token over the bound",
      `cmssyDraft=abc&cmssyDraftToken=${"a".repeat(257)}`,
    ],
  ])("has no header for %s", (_label, query) => {
    expect(cmssyRecordDraftHeader(request(`/p/hub?${query}`))).toBeNull();
  });

  it("takes a payload and a token at the bound", () => {
    expect(
      cmssyRecordDraftHeader(
        request(
          `/p/hub?cmssyDraft=${"a".repeat(4096)}&cmssyDraftToken=${"b".repeat(256)}`,
        ),
      ),
    ).toBe(`${"b".repeat(256)} ${"a".repeat(4096)}`);
  });

  it("has no header for a payload over the one limit the editor and the SDK share", () => {
    expect(
      cmssyRecordDraftHeader(
        request(`/p/hub?cmssyDraft=${"a".repeat(4097)}&cmssyDraftToken=1.ab`),
      ),
    ).toBeNull();
  });
});

describe("isCmssyDataRequest", () => {
  const sent = (headers: Record<string, string>) =>
    isCmssyDataRequest(new NextRequest("https://shop.test/p/hub", { headers }));

  it("trusts the fetch destination when the browser's header arrived", () => {
    expect(sent({ "sec-fetch-dest": "empty", accept: "text/html" })).toBe(true);
    expect(sent({ "sec-fetch-dest": "iframe", accept: "*/*" })).toBe(false);
    expect(sent({ "sec-fetch-dest": "document" })).toBe(false);
  });

  it("falls back to what the request accepts when a proxy in front dropped that header", () => {
    expect(sent({ accept: "*/*" })).toBe(true);
    expect(sent({ accept: "text/x-component" })).toBe(true);
    expect(
      sent({ accept: "text/html,application/xhtml+xml,*/*;q=0.8" }),
    ).toBe(false);
    expect(sent({})).toBe(false);
  });
});
