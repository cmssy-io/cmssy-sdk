import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import * as staticInfo from "next/dist/build/analysis/get-page-static-info";
import { cmssyProxyMatcher, createCmssyProxy } from "../preset/proxy";
import {
  CMSSY_EDIT_HEADER,
  CMSSY_RECORD_DRAFT_HEADER,
  CMSSY_RECORD_DRAFT_PROXY_HEADER,
  encodeCmssyRecordDraft,
  mintCmssyRecordDraftToken,
  verifyCmssyRecordDraft,
} from "@cmssy/core";
import { CMSSY_LOCALE_HEADER } from "@cmssy/core/internal";

const CONFIG = {
  apiUrl: "https://api.cmssy.io/graphql",
  org: "acme",
  workspaceSlug: "shop",
  draftSecret: "draft-secret-1234",
  editorOrigin: "https://app.cmssy.io",
};

function stubSiteConfig() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          public: {
            siteConfig: {
              defaultLanguage: "no",
              enabledLanguages: ["no", "en"],
            },
          },
        },
      }),
    })),
  );
}

const request = (url: string) => new NextRequest(`https://shop.test${url}`);
const rewrittenTo = (response: Response) =>
  response.headers.get("x-middleware-rewrite");
const forwarded = (response: Response, header: string) =>
  response.headers.get(`x-middleware-request-${header}`);

afterEach(() => vi.unstubAllGlobals());

describe("createCmssyProxy", () => {
  it("sends a verified editor request to the edit route, carrying the language AND the edit flag", async () => {
    stubSiteConfig();
    const proxy = createCmssyProxy(CONFIG);

    const response = await proxy(
      request(`/en/about?cmssyEdit=1&cmssySecret=${CONFIG.draftSecret}`),
    );

    expect(rewrittenTo(response)).toContain("/cmssy-edit/en/about");
    expect(forwarded(response, CMSSY_LOCALE_HEADER)).toBe("en");
    expect(forwarded(response, CMSSY_EDIT_HEADER)).toBe("1");
  });

  it.each([
    ["/cmssy-edit/en/about","en"],
    ["/cmssy-edit-example/en/about","no"],
  ])("reads the locale of %s without granting edit mode",async (path,locale)=>{
    stubSiteConfig();
    const response=await createCmssyProxy(CONFIG,{stripLocalePrefix:true})(request(path));
    expect(forwarded(response,CMSSY_LOCALE_HEADER)).toBe(locale);
    expect(forwarded(response,CMSSY_EDIT_HEADER)).toBeNull();
    expect(rewrittenTo(response)).toBeNull();
  });

  it("frames the editor: the CSP allows the admin to embed the site", async () => {
    stubSiteConfig();
    const proxy = createCmssyProxy(CONFIG);

    const response = await proxy(
      request(`/?cmssyEdit=1&cmssySecret=${CONFIG.draftSecret}`),
    );

    expect(response.headers.get("Content-Security-Policy")).toContain(
      "https://app.cmssy.io",
    );
  });

  it("refuses a forged edit header from the client", async () => {
    stubSiteConfig();
    const proxy = createCmssyProxy(CONFIG);

    const forgedRequest = request("/about");
    forgedRequest.headers.set(CMSSY_EDIT_HEADER, "1");
    const response = await proxy(forgedRequest);

    expect(forwarded(response, CMSSY_EDIT_HEADER)).toBeNull();
  });

  it("strips a language prefix, asking the workspace which language needs none", async () => {
    stubSiteConfig();
    const proxy = createCmssyProxy(CONFIG, { stripLocalePrefix: true });

    const response = await proxy(request("/en/shop/cart"));

    expect(rewrittenTo(response)).toContain("/shop/cart");
    expect(forwarded(response, CMSSY_LOCALE_HEADER)).toBe("en");
  });

  it("leaves the default language's URLs alone", async () => {
    stubSiteConfig();
    const proxy = createCmssyProxy(CONFIG, { stripLocalePrefix: true });

    const response = await proxy(request("/shop/cart"));

    expect(rewrittenTo(response)).toBeNull();
    expect(forwarded(response, CMSSY_LOCALE_HEADER)).toBe("no");
  });
});

describe("createCmssyProxy cookies", () => {
  it("writes them on the response AND on the request this render sees", async () => {
    stubSiteConfig();
    const proxy = createCmssyProxy(CONFIG, {
      cookies: () => [{ name: "session", value: "refreshed" }],
    });

    const response = await proxy(request("/about"));

    expect(response.cookies.get("session")?.value).toBe("refreshed");
    expect(forwarded(response, "cookie")).toContain("session=refreshed");
  });

  it("replaces the inbound value rather than sending both", async () => {
    stubSiteConfig();
    const incoming = request("/about");
    incoming.headers.set("cookie", "session=stale; cart=abc");
    const proxy = createCmssyProxy(CONFIG, {
      cookies: () => [{ name: "session", value: "fresh" }],
    });

    const response = await proxy(incoming);

    const cookie = forwarded(response, "cookie") ?? "";
    expect(cookie).toContain("session=fresh");
    expect(cookie).not.toContain("session=stale");
    expect(cookie).toContain("cart=abc");
  });

  it("an empty value deletes the cookie", async () => {
    stubSiteConfig();
    const incoming = request("/about");
    incoming.headers.set("cookie", "session=stale");
    const proxy = createCmssyProxy(CONFIG, {
      cookies: () => [{ name: "session", value: "" }],
    });

    const response = await proxy(incoming);

    expect(response.cookies.get("session")?.maxAge).toBe(0);
    expect(forwarded(response, "cookie") ?? "").not.toContain("session=stale");
  });

  it("deletes even when the caller passes the options it was written with", async () => {
    stubSiteConfig();
    const incoming = request("/about");
    incoming.headers.set("cookie", "session=stale");
    const proxy = createCmssyProxy(CONFIG, {
      cookies: () => [
        { name: "session", value: "", options: { maxAge: 60 * 60 * 24 } },
      ],
    });

    const response = await proxy(incoming);

    expect(response.cookies.get("session")?.maxAge).toBe(0);
  });

  it("carries them onto the editor rewrite too", async () => {
    stubSiteConfig();
    const proxy = createCmssyProxy(CONFIG, {
      cookies: () => [{ name: "cart", value: "minted" }],
    });

    const response = await proxy(
      request(`/about?cmssyEdit=1&cmssySecret=${CONFIG.draftSecret}`),
    );

    expect(rewrittenTo(response)).toContain("/cmssy-edit");
    expect(response.cookies.get("cart")?.value).toBe("minted");
  });

  it("leaves the cookie header untouched when there is nothing to write", async () => {
    stubSiteConfig();
    const incoming = request("/about");
    incoming.headers.set("cookie", "cart=abc");
    const proxy = createCmssyProxy(CONFIG, { cookies: () => [] });

    const response = await proxy(incoming);

    expect(forwarded(response, "cookie")).toBe("cart=abc");
    expect(response.cookies.getAll()).toEqual([]);
  });

  it("answers a verified record preview itself, before any rewrite", async () => {
    const fetched: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | string) => {
        const url = new URL(String(input));
        fetched.push(url.pathname);
        if (url.pathname === "/api/draft") {
          return new Response(null, {
            status: 307,
            headers: { "set-cookie": "__prerender_bypass=id; Path=/" },
          });
        }
        return new Response("draft page", { status: 200 });
      }),
    );
    const proxy = createCmssyProxy(CONFIG);

    const response = await proxy(
      new NextRequest(
        `https://preview-shop.test/p/hub?cmssyPreview=1&cmssySecret=${CONFIG.draftSecret}`,
      ),
    );

    await expect(response.text()).resolves.toBe("draft page");
    expect(rewrittenTo(response)).toBeNull();
    expect(fetched).toEqual(["/api/draft", "/p/hub"]);
  });

  it("turns draft mode on through the draft route the site configured", async () => {
    const fetched: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | string) => {
        const url = new URL(String(input));
        fetched.push(url.pathname);
        return new Response("page", {
          status: 200,
          headers: { "set-cookie": "__prerender_bypass=id; Path=/" },
        });
      }),
    );
    const proxy = createCmssyProxy(CONFIG, { draftRoute: "/internal/draft" });

    await proxy(
      new NextRequest(
        `https://route-shop.test/p/hub?cmssyPreview=1&cmssySecret=${CONFIG.draftSecret}`,
      ),
    );

    expect(fetched).toEqual(["/internal/draft", "/p/hub"]);
  });

  describe("a data refresh from a record preview", () => {
    function stubRefreshSite() {
      const fetched: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: URL | string) => {
          const url = new URL(String(input));
          fetched.push(url.pathname);
          if (url.pathname === "/api/draft") {
            return new Response(null, {
              status: 307,
              headers: { "set-cookie": "__prerender_bypass=id; Path=/" },
            });
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: {
                public: {
                  siteConfig: {
                    defaultLanguage: "no",
                    enabledLanguages: ["no", "en"],
                  },
                },
              },
            }),
          };
        }),
      );
      return fetched;
    }
    const refresh = (host: string, path: string, headers = {}) =>
      new NextRequest(
        `https://${host}.test${path}?ref=a&cmssyPreview=1&cmssySecret=${CONFIG.draftSecret}`,
        { headers: { "sec-fetch-dest": "empty", ...headers } },
      );

    it("goes on through the proxy in draft mode instead of fetching the page", async () => {
      const fetched = stubRefreshSite();
      const proxy = createCmssyProxy(CONFIG);

      const response = await proxy(
        refresh("refresh-a", "/p/hub", { cookie: "session=abc" }),
      );

      expect(fetched).not.toContain("/p/hub");
      const rewritten = new URL(rewrittenTo(response) ?? "");
      expect(rewritten.pathname).toBe("/p/hub");
      expect(rewritten.search).toBe("?ref=a");
      expect(forwarded(response, "cookie")).toBe(
        "session=abc; __prerender_bypass=id",
      );
      expect(forwarded(response, CMSSY_LOCALE_HEADER)).toBe("no");
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("content-security-policy")).toContain(
        "frame-ancestors https://app.cmssy.io",
      );
      expect(response.headers.get("set-cookie")).toBeNull();
    });

    it("strips the language prefix and names the language, as a page load does", async () => {
      stubRefreshSite();
      const proxy = createCmssyProxy(CONFIG, { stripLocalePrefix: true });

      const response = await proxy(refresh("refresh-b", "/en/p/hub"));

      const rewritten = new URL(rewrittenTo(response) ?? "");
      expect(rewritten.pathname).toBe("/p/hub");
      expect(rewritten.search).toBe("?ref=a");
      expect(forwarded(response, CMSSY_LOCALE_HEADER)).toBe("en");
      expect(forwarded(response, "cookie")).toBe("__prerender_bypass=id");
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    });

    it("refuses an edit flag and a language the client sent", async () => {
      stubRefreshSite();
      const proxy = createCmssyProxy(CONFIG);

      const response = await proxy(
        refresh("refresh-c", "/p/hub", {
          [CMSSY_EDIT_HEADER]: "1",
          [CMSSY_LOCALE_HEADER]: "de",
        }),
      );

      expect(forwarded(response, CMSSY_EDIT_HEADER)).toBeNull();
      expect(forwarded(response, CMSSY_LOCALE_HEADER)).toBe("no");
    });

    it("keeps the cookies the site writes next to the draft cookie", async () => {
      stubRefreshSite();
      const proxy = createCmssyProxy(CONFIG, {
        cookies: () => [{ name: "session", value: "fresh" }],
      });

      const response = await proxy(
        refresh("refresh-d", "/p/hub", { cookie: "session=old" }),
      );

      expect(forwarded(response, "cookie")).toBe(
        "__prerender_bypass=id; session=fresh",
      );
    });

    it("is an ordinary visit when the credential is forged", async () => {
      stubRefreshSite();
      const proxy = createCmssyProxy(CONFIG);

      const response = await proxy(
        new NextRequest(
          "https://refresh-e.test/p/hub?cmssyPreview=1&cmssySecret=guessed-secret-0000",
          { headers: { "sec-fetch-dest": "empty" } },
        ),
      );

      expect(rewrittenTo(response)).toBeNull();
      expect(forwarded(response, "cookie")).toBeNull();
      expect(response.headers.get("cache-control")).toBeNull();
    });
  });

  it("treats an unverified record preview as an ordinary visit", async () => {
    stubSiteConfig();
    const proxy = createCmssyProxy(CONFIG);

    const response = await proxy(
      request("/p/hub?cmssyPreview=1&cmssySecret=guessed-secret-0000"),
    );

    expect(rewrittenTo(response)).toBeNull();
    expect(forwarded(response, CMSSY_LOCALE_HEADER)).toBe("no");
    expect(forwarded(response, CMSSY_EDIT_HEADER)).toBeNull();
  });
});

describe("createCmssyProxy and an unsaved record draft", () => {
  const DRAFT = { recordId: "rec_1", locale: "no", values: { title: "New" } };

  function stubDraftSite() {
    const fetched: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | string) => {
        const url = new URL(String(input));
        fetched.push(url.pathname);
        if (url.pathname === "/api/draft") {
          return new Response(null, {
            status: 307,
            headers: { "set-cookie": "__prerender_bypass=id; Path=/" },
          });
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              public: {
                siteConfig: {
                  defaultLanguage: "no",
                  enabledLanguages: ["no", "en"],
                },
              },
            },
          }),
        };
      }),
    );
    return fetched;
  }

  async function signed() {
    const payload = encodeCmssyRecordDraft(DRAFT);
    const token = await mintCmssyRecordDraftToken(CONFIG.draftSecret, payload);
    return { payload, token };
  }

  const draftQuery = (draft: { payload: string; token: string }) =>
    `cmssyDraft=${draft.payload}&cmssyDraftToken=${draft.token}`;
  const previewQuery = (credential = CONFIG.draftSecret) =>
    `cmssyPreview=1&cmssySecret=${credential}`;
  const visit = (
    host: string,
    pathAndQuery: string,
    init: ConstructorParameters<typeof NextRequest>[1] = {},
  ) => new NextRequest(`https://${host}.test${pathAndQuery}`, init);
  const refreshHeaders = { "sec-fetch-dest": "empty" };

  it("hands the draft of a verified data refresh to the render as a request header, off the address", async () => {
    const fetched = stubDraftSite();
    const draft = await signed();
    const proxy = createCmssyProxy(CONFIG);

    const response = await proxy(
      visit("draft-a", `/p/hub?ref=a&${previewQuery()}&${draftQuery(draft)}`, {
        headers: refreshHeaders,
      }),
    );

    expect(forwarded(response, CMSSY_RECORD_DRAFT_HEADER)).toBe(
      `${draft.token} ${draft.payload}`,
    );
    const rewritten = new URL(rewrittenTo(response) ?? "");
    expect(rewritten.pathname).toBe("/p/hub");
    expect(rewritten.search).toBe("?ref=a");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(fetched).not.toContain("/p/hub");
    await expect(
      verifyCmssyRecordDraft(draft.payload, draft.token, CONFIG.draftSecret),
    ).resolves.toMatchObject({ draft: DRAFT });
  });

  it("does the same on a page whose language prefix it strips", async () => {
    stubDraftSite();
    const draft = await signed();
    const proxy = createCmssyProxy(CONFIG, { stripLocalePrefix: true });

    const response = await proxy(
      visit("draft-b", `/en/p/hub?${previewQuery()}&${draftQuery(draft)}`, {
        headers: refreshHeaders,
      }),
    );

    expect(forwarded(response, CMSSY_RECORD_DRAFT_HEADER)).toBe(
      `${draft.token} ${draft.payload}`,
    );
    const rewritten = new URL(rewrittenTo(response) ?? "");
    expect(rewritten.pathname).toBe("/p/hub");
    expect(rewritten.search).toBe("");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("drops a draft header the client sent, on a visit, a verified refresh and an editor request", async () => {
    stubDraftSite();
    const draft = await signed();
    const forged = {
      [CMSSY_RECORD_DRAFT_HEADER]: `${draft.token} ${draft.payload}`,
    };
    const proxy = createCmssyProxy(CONFIG);

    const visitResponse = await proxy(
      visit("draft-c", "/p/hub", { headers: forged }),
    );
    const refreshResponse = await proxy(
      visit("draft-c", `/p/hub?${previewQuery()}`, {
        headers: { ...refreshHeaders, ...forged },
      }),
    );
    const editResponse = await proxy(
      visit("draft-c", `/about?cmssyEdit=1&cmssySecret=${CONFIG.draftSecret}`, {
        headers: forged,
      }),
    );

    expect(forwarded(visitResponse, CMSSY_RECORD_DRAFT_HEADER)).toBeNull();
    expect(rewrittenTo(refreshResponse)).toContain("/p/hub");
    expect(forwarded(refreshResponse, CMSSY_RECORD_DRAFT_HEADER)).toBeNull();
    expect(rewrittenTo(editResponse)).toContain("/cmssy-edit/about");
    expect(forwarded(editResponse, CMSSY_RECORD_DRAFT_HEADER)).toBeNull();
    for (const response of [visitResponse, refreshResponse, editResponse]) {
      expect(
        (response.headers.get("x-middleware-override-headers") ?? "").split(","),
      ).not.toContain(CMSSY_RECORD_DRAFT_HEADER);
    }
  });

  it("sets no header for a data request whose preview credential is forged", async () => {
    stubDraftSite();
    const draft = await signed();
    const proxy = createCmssyProxy(CONFIG);

    const response = await proxy(
      visit(
        "draft-d",
        `/p/hub?${previewQuery("guessed-secret-0000")}&${draftQuery(draft)}`,
        { headers: refreshHeaders },
      ),
    );

    expect(response.status).toBe(200);
    expect(forwarded(response, CMSSY_RECORD_DRAFT_HEADER)).toBeNull();
    expect(rewrittenTo(response)).toBeNull();
  });

  it("sets no header for a data request without the preview flag, an editor request or a write", async () => {
    stubDraftSite();
    const draft = await signed();
    const proxy = createCmssyProxy(CONFIG);

    const plain = await proxy(
      visit("draft-e", `/p/hub?${draftQuery(draft)}`, {
        headers: refreshHeaders,
      }),
    );
    const edit = await proxy(
      visit(
        "draft-e",
        `/about?cmssyEdit=1&${previewQuery()}&${draftQuery(draft)}`,
        { headers: refreshHeaders },
      ),
    );
    const write = await proxy(
      visit("draft-e", `/p/hub?${previewQuery()}&${draftQuery(draft)}`, {
        method: "POST",
        headers: refreshHeaders,
      }),
    );

    for (const response of [plain, edit, write]) {
      expect(response.status).toBe(200);
      expect(forwarded(response, CMSSY_RECORD_DRAFT_HEADER)).toBeNull();
    }
  });

  it("sets no header for a draft that could not be one", async () => {
    stubDraftSite();
    const proxy = createCmssyProxy(CONFIG);

    const response = await proxy(
      visit(
        "draft-f",
        `/p/hub?${previewQuery()}&cmssyDraft=a%0Ab&cmssyDraftToken=1.ab`,
        { headers: refreshHeaders },
      ),
    );

    expect(forwarded(response, CMSSY_RECORD_DRAFT_HEADER)).toBeNull();
    expect(new URL(rewrittenTo(response) ?? "").search).toBe("");
  });

  it.each([
    [
      "a verified preview",
      `ref=a&${previewQuery()}`,
      `?ref=a&${previewQuery()}`,
    ],
    [
      "a forged preview",
      previewQuery("guessed-secret-0000"),
      `?${previewQuery("guessed-secret-0000")}`,
    ],
    ["a plain visit", "ref=a", "?ref=a"],
    [
      "an editor request",
      `cmssyEdit=1&cmssySecret=${CONFIG.draftSecret}`,
      `?cmssyEdit=1&cmssySecret=${CONFIG.draftSecret}`,
    ],
  ])(
    "sends a document load of %s with a draft to the same address without it",
    async (_label, query, expected) => {
      const fetched = stubDraftSite();
      const draft = await signed();
      const cookies = vi.fn(() => [{ name: "session", value: "fresh" }]);
      const proxy = createCmssyProxy(CONFIG, { cookies });

      const response = await proxy(
        visit("draft-g", `/p/hub?${query}&${draftQuery(draft)}`, {
          headers: { "sec-fetch-dest": "iframe" },
        }),
      );

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(
        `https://draft-g.test/p/hub${expected}`,
      );
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(rewrittenTo(response)).toBeNull();
      expect(forwarded(response, CMSSY_RECORD_DRAFT_HEADER)).toBeNull();
      expect(fetched).toEqual([]);
      expect(cookies).not.toHaveBeenCalled();
    },
  );

  it("redirects a document load that names no fetch destination, a HEAD, and one carrying only the token", async () => {
    stubDraftSite();
    const proxy = createCmssyProxy(CONFIG);

    const bare = await proxy(visit("draft-h", "/p/hub?cmssyDraft=abc"));
    const head = await proxy(
      visit("draft-h", "/p/hub?cmssyDraft=abc", { method: "HEAD" }),
    );
    const tokenOnly = await proxy(
      visit("draft-h", "/p/hub?a=1&cmssyDraftToken=1.ab", {
        headers: { "sec-fetch-dest": "document" },
      }),
    );

    expect(bare.status).toBe(307);
    expect(bare.headers.get("location")).toBe("https://draft-h.test/p/hub");
    expect(head.status).toBe(307);
    expect(tokenOnly.status).toBe(307);
    expect(tokenOnly.headers.get("location")).toBe(
      "https://draft-h.test/p/hub?a=1",
    );
  });

  it("redirects to the address the browser asked for, language prefix included", async () => {
    stubDraftSite();
    const proxy = createCmssyProxy(CONFIG, { stripLocalePrefix: true });

    const response = await proxy(
      visit("draft-i", `/en/p/hub?${previewQuery()}&cmssyDraft=abc`, {
        headers: { "sec-fetch-dest": "iframe" },
      }),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      `https://draft-i.test/en/p/hub?${previewQuery()}`,
    );
  });

  it("does not redirect a document write or a page without a draft", async () => {
    stubDraftSite();
    const proxy = createCmssyProxy(CONFIG);

    const write = await proxy(
      visit("draft-j", "/p/hub?cmssyDraft=abc", { method: "POST" }),
    );
    const plain = await proxy(visit("draft-j", "/p/hub?ref=a"));

    expect(write.status).toBe(200);
    expect(forwarded(write, CMSSY_RECORD_DRAFT_HEADER)).toBeNull();
    expect(plain.status).toBe(200);
  });
});

describe("createCmssyProxy and a data refresh behind a proxy that drops sec-fetch-dest", () => {
  const DRAFT = { recordId: "rec_1", locale: "no", values: { title: "New" } };

  function stubDraftSite() {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | string) => {
        const url = new URL(String(input));
        if (url.pathname === "/api/draft") {
          return new Response(null, {
            status: 307,
            headers: { "set-cookie": "__prerender_bypass=id; Path=/" },
          });
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              public: {
                siteConfig: {
                  defaultLanguage: "no",
                  enabledLanguages: ["no", "en"],
                },
              },
            },
          }),
        };
      }),
    );
  }

  it("still hands the draft to the render instead of redirecting it away", async () => {
    stubDraftSite();
    const payload = encodeCmssyRecordDraft(DRAFT);
    const token = await mintCmssyRecordDraftToken(CONFIG.draftSecret, payload);
    const proxy = createCmssyProxy(CONFIG);

    const response = await proxy(
      new NextRequest(
        `https://accept-a.test/p/hub?cmssyPreview=1&cmssySecret=${CONFIG.draftSecret}&cmssyDraft=${payload}&cmssyDraftToken=${token}`,
        { headers: { accept: "*/*" } },
      ),
    );

    expect(response.status).toBe(200);
    expect(forwarded(response, CMSSY_RECORD_DRAFT_HEADER)).toBe(
      `${token} ${payload}`,
    );
    expect(new URL(rewrittenTo(response) ?? "").search).toBe("");
  });

  it("still redirects a document that asks for HTML", async () => {
    stubDraftSite();
    const proxy = createCmssyProxy(CONFIG);

    const response = await proxy(
      new NextRequest("https://accept-b.test/p/hub?cmssyDraft=abc", {
        headers: { accept: "text/html,application/xhtml+xml" },
      }),
    );

    expect(response.status).toBe(307);
  });
});

describe("createCmssyProxy and the proof that it handled a request", () => {
  function stubDraftSite() {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | string) => {
        const url = new URL(String(input));
        if (url.pathname === "/api/draft") {
          return new Response(null, {
            status: 307,
            headers: { "set-cookie": "__prerender_bypass=id; Path=/" },
          });
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              public: {
                siteConfig: {
                  defaultLanguage: "no",
                  enabledLanguages: ["no", "en"],
                },
              },
            },
          }),
        };
      }),
    );
  }

  it("marks every request it passes on, and never lets the client set the mark", async () => {
    stubSiteConfig();
    const proxy = createCmssyProxy(CONFIG, { stripLocalePrefix: true });

    const visit = await proxy(
      new NextRequest("https://shop.test/about", {
        headers: { [CMSSY_RECORD_DRAFT_PROXY_HEADER]: "malformed" },
      }),
    );
    const prefixed = await proxy(request("/en/about"));
    const editor = await proxy(
      request(`/en/about?cmssyEdit=1&cmssySecret=${CONFIG.draftSecret}`),
    );

    expect(forwarded(visit, CMSSY_RECORD_DRAFT_PROXY_HEADER)).toBe("1");
    expect(forwarded(prefixed, CMSSY_RECORD_DRAFT_PROXY_HEADER)).toBe("1");
    expect(forwarded(editor, CMSSY_RECORD_DRAFT_PROXY_HEADER)).toBe("1");
  });

  it("tells the render when a refresh carried a draft it could not hand on", async () => {
    stubDraftSite();
    const proxy = createCmssyProxy(CONFIG);

    const response = await proxy(
      new NextRequest(
        `https://mark-a.test/p/hub?cmssyPreview=1&cmssySecret=${CONFIG.draftSecret}&cmssyDraft=${"a".repeat(4097)}&cmssyDraftToken=1.ab`,
        { headers: { "sec-fetch-dest": "empty" } },
      ),
    );

    expect(forwarded(response, CMSSY_RECORD_DRAFT_HEADER)).toBeNull();
    expect(forwarded(response, CMSSY_RECORD_DRAFT_PROXY_HEADER)).toBe(
      "malformed",
    );
  });
});

describe("cmssyProxyMatcher", () => {
  const { getMiddlewareMatchers } = staticInfo as unknown as {
    getMiddlewareMatchers: (
      matchers: string[],
      nextConfig: { basePath: string },
    ) => { regexp: string }[];
  };
  const [matcher] = getMiddlewareMatchers(cmssyProxyMatcher, { basePath: "" });
  const runs = (path: string) => new RegExp(matcher?.regexp ?? "").test(path);

  it.each([
    "/",
    "/about",
    "/p/kettle-1.5l",
    "/pl/p/kettle-1.5l",
    "/blog/next.js-16",
    "/v2.0",
  ])("sends the page %s through the proxy", (path) => {
    expect(runs(path)).toBe(true);
  });

  it.each([
    "/_next/static/chunks/main.js",
    "/_next/image",
    "/api/draft",
    "/favicon.ico",
    "/robots.txt",
    "/sitemap.xml",
    "/images/hero.avif",
    "/fonts/inter.woff2",
    "/site.webmanifest",
    "/.well-known/security.txt",
    "/.well-known/apple-app-site-association",
  ])("leaves the file or route %s alone", (path) => {
    expect(runs(path)).toBe(false);
  });

  it("is the matcher cmssy init writes into proxy.ts", () => {
    const template = readFileSync(
      new URL("../../../cli/assets/init/next/proxy.ts", import.meta.url),
      "utf8",
    );

    expect(template).toContain(JSON.stringify(cmssyProxyMatcher[0]));
  });
});
