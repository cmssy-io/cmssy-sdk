import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createCmssyProxy } from "../preset/proxy";
import { CMSSY_EDIT_HEADER } from "@cmssy/core";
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
