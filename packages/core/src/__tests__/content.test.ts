import { describe, it, expect, vi } from "vitest";
import { fetchCmssyPageSummaries, fetchAllCmssyPageSummaries as fetchPages } from "../index";
import { getBlockContentForLanguage } from "../content/get-block-content";
import {
  normalizeSlug,
  fetchPage,
  resetDevPreviewRefusalWarnings,
  fetchPageById,
  fetchLayouts,
  fetchLayoutKey,
  fetchLayoutsByKey,
  PUBLIC_PAGE_LAYOUTS_QUERY,
  PUBLIC_PAGE_LAYOUTS_BY_KEY_QUERY,
  type FetchLike,
} from "../content/content-client";

describe("getBlockContentForLanguage", () => {
  it("returns flat legacy content unchanged", () => {
    expect(getBlockContentForLanguage({ title: "Hi" }, "en")).toEqual({
      title: "Hi",
    });
  });

  it("selects the requested locale", () => {
    expect(
      getBlockContentForLanguage(
        { en: { title: "Hi" }, no: { title: "Hei" } },
        "no",
      ),
    ).toEqual({ title: "Hei" });
  });

  it("falls back to default then first available", () => {
    expect(
      getBlockContentForLanguage({ en: { title: "Hi" } }, "de", "en"),
    ).toEqual({ title: "Hi" });
    expect(
      getBlockContentForLanguage({ fr: { title: "Bonjour" } }, "de", "en"),
    ).toEqual({ title: "Bonjour" });
  });

  it("merges non-translatable top-level fields (mixed)", () => {
    expect(
      getBlockContentForLanguage(
        { en: { title: "Hi" }, showSwitcher: true },
        "en",
      ),
    ).toEqual({ showSwitcher: true, title: "Hi" });
  });

  it("preserves non-translatable object fields (detects locale by key)", () => {
    expect(
      getBlockContentForLanguage(
        { en: { title: "Hi" }, seo: { description: "d" } },
        "en",
      ),
    ).toEqual({ seo: { description: "d" }, title: "Hi" });
  });

  it("preserves a 2-letter-named object field when availableLocales is given", () => {
    expect(
      getBlockContentForLanguage(
        { id: { x: 1 }, en: { title: "Hi" } },
        "en",
        "en",
        ["en", "no"],
      ),
    ).toEqual({ id: { x: 1 }, title: "Hi" });
  });

  it("falls back per field when the active bucket is sparse", () => {
    expect(
      getBlockContentForLanguage(
        { en: { title: "Hi", lead: "Lead" }, pl: { title: "Czesc" } },
        "pl",
        "en",
      ),
    ).toEqual({ title: "Czesc", lead: "Lead" });
  });

  it("serves the default bucket when the active one is empty", () => {
    expect(
      getBlockContentForLanguage(
        { en: { title: "Hi", lead: "Lead" }, pl: {} },
        "pl",
        "en",
      ),
    ).toEqual({ title: "Hi", lead: "Lead" });
  });

  it("keeps a field the active bucket cleared", () => {
    expect(
      getBlockContentForLanguage(
        { en: { title: "Hi", lead: "Lead" }, pl: { title: "Czesc", lead: null } },
        "pl",
        "en",
      ),
    ).toEqual({ title: "Czesc", lead: null });
  });

  it("falls back to the first bucket per field when neither the active nor the default locale is stored", () => {
    expect(
      getBlockContentForLanguage(
        { fr: { title: "Bonjour", lead: "Intro" }, pl: { title: "Czesc" } },
        "pl",
        "en",
      ),
    ).toEqual({ title: "Czesc", lead: "Intro" });
  });

  it("returns {} for a non-object value", () => {
    expect(getBlockContentForLanguage(null, "en")).toEqual({});
    expect(getBlockContentForLanguage("x", "en")).toEqual({});
  });
});

describe("normalizeSlug", () => {
  it("handles catch-all arrays and strings", () => {
    expect(normalizeSlug(["uslugi", "restrukturyzacja"])).toBe(
      "/uslugi/restrukturyzacja",
    );
    expect(normalizeSlug([])).toBe("/");
    expect(normalizeSlug(undefined)).toBe("/");
    expect(normalizeSlug("about")).toBe("/about");
    expect(normalizeSlug("/about")).toBe("/about");
  });
});

describe("fetchPage", () => {
  const config = {
    apiUrl: "https://api.test/graphql",
    org: "acme",
    workspaceSlug: "ws",
  };

  function mockFetch(payload: unknown, ok = true): FetchLike {
    return async () => ({
      ok,
      status: ok ? 200 : 500,
      json: async () => payload,
    });
  }

  it("returns publishedBlocks on an open read", async () => {
    const fetch = mockFetch({
      data: {
        public: {
          page: {
            get: {
              id: "p1",
              blocks: [],
              publishedBlocks: [{ id: "b1", type: "hero", content: {} }],
            },
          },
        },
      },
    });
    const page = await fetchPage(config, ["home"], { fetch });
    expect(page?.blocks).toHaveLength(1);
    expect(page?.blocks[0]?.type).toBe("hero");
  });

  it("returns the page's own identity, so a block knows where it stands", async () => {
    const fetch = mockFetch({
      data: {
        public: {
          page: {
            get: {
              id: "p1",
              slug: "/docs/blocks/define",
              pageType: "page",
              blocks: [],
              publishedBlocks: [],
            },
          },
        },
      },
    });
    const page = await fetchPage(config, ["docs", "blocks", "define"], {
      fetch,
    });
    expect(page?.slug).toBe("/docs/blocks/define");
    expect(page?.pageType).toBe("page");
  });

  it("falls back to the requested path when the API returns no slug", async () => {
    const fetch = mockFetch({
      data: {
        public: {
          page: { get: { id: "p1", blocks: [], publishedBlocks: [] } },
        },
      },
    });
    const page = await fetchPage(config, ["home"], { fetch });
    expect(page?.slug).toBe("/home");
    expect(page?.pageType).toBeNull();
  });

  it("posts to the org-scoped public delivery path", async () => {
    let sentUrl: string | undefined;
    const fetch: FetchLike = async (url) => {
      sentUrl = url;
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { public: { page: { get: null } } } }),
      };
    };
    await fetchPage(config, ["home"], { fetch });
    expect(sentUrl).toBe("https://api.test/public/acme/ws/graphql");
  });

  it("returns draft blocks when previewSecret is set", async () => {
    const fetch = mockFetch({
      data: {
        public: {
          page: {
            get: {
              id: "p1",
              blocks: [{ id: "d1", type: "hero", content: {} }],
              publishedBlocks: [],
            },
          },
        },
      },
    });
    const page = await fetchPage(config, "/", { fetch, previewSecret: "s" });
    expect(page?.blocks[0]?.id).toBe("d1");
  });

  it("sends dev auth headers + devPreview and selects dev blocks", async () => {
    let sentHeaders: Record<string, string> | undefined;
    let sentBody:
      | {
          query: string;
          variables: { devPreview: unknown; previewSecret: unknown };
        }
      | undefined;
    const fetchImpl: FetchLike = async (_url, init) => {
      sentHeaders = init.headers;
      sentBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            public: {
              page: {
                get: {
                  id: "p1",
                  devPreviewApplied: true,
                  blocks: [{ id: "dev1", type: "hero", content: {} }],
                  publishedBlocks: [{ id: "b1", type: "hero", content: {} }],
                },
              },
            },
          },
        }),
      };
    };
    const page = await fetchPage(config, "/", {
      fetch: fetchImpl,
      devPreview: true,
      devToken: "cs_devtoken",
      workspaceId: "ws-object-id",
    });
    expect(page?.blocks[0]?.id).toBe("dev1");
    expect(sentHeaders?.authorization).toBe("Bearer cs_devtoken");
    expect(sentHeaders?.["x-workspace-id"]).toBe("ws-object-id");
    expect(sentBody?.variables.devPreview).toBe(true);
    expect(sentBody?.query).toContain("$devPreview");
    expect(sentBody?.query).toContain("devPreviewApplied");
  });

  it("falls back to publishedBlocks and warns once when the API did not honour devPreview", async () => {
    resetDevPreviewRefusalWarnings();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetch = mockFetch({
      data: {
        public: {
          page: {
            get: {
              id: "p1",
              devPreviewApplied: false,
              blocks: [],
              publishedBlocks: [{ id: "b1", type: "hero", content: {} }],
            },
          },
        },
      },
    });
    const options = { fetch, devPreview: true, devToken: "cs_devtoken" };

    const first = await fetchPage(config, "/", options);
    const second = await fetchPage(config, "/about", options);

    expect(first?.blocks.map((b) => b.id)).toEqual(["b1"]);
    expect(second?.blocks.map((b) => b.id)).toEqual(["b1"]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("acme/ws");
    expect(warn.mock.calls[0]?.[0]).toContain("site:preview_dev");
    warn.mockRestore();
  });

  it("does not warn when devPreview was honoured without an overlay", async () => {
    resetDevPreviewRefusalWarnings();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetch = mockFetch({
      data: {
        public: {
          page: {
            get: {
              id: "p1",
              devPreviewApplied: true,
              blocks: [{ id: "b1", type: "hero", content: {} }],
              publishedBlocks: [{ id: "b1", type: "hero", content: {} }],
            },
          },
        },
      },
    });

    const page = await fetchPage(config, "/", {
      fetch,
      devPreview: true,
      devToken: "cs_devtoken",
    });

    expect(page?.blocks.map((b) => b.id)).toEqual(["b1"]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("ignores devPreview without a devToken (no auth header, published read)", async () => {
    let sentHeaders: Record<string, string> | undefined;
    let sentBody:
      { query: string; variables: { devPreview: unknown } } | undefined;
    const fetchImpl: FetchLike = async (_url, init) => {
      sentHeaders = init.headers;
      sentBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            public: {
              page: {
                get: {
                  id: "p1",
                  devPreviewApplied: true,
                  blocks: [{ id: "dev1", type: "hero", content: {} }],
                  publishedBlocks: [{ id: "b1", type: "hero", content: {} }],
                },
              },
            },
          },
        }),
      };
    };
    const page = await fetchPage(config, "/", {
      fetch: fetchImpl,
      devPreview: true,
    });
    expect(page?.blocks[0]?.id).toBe("b1");
    expect(sentHeaders?.authorization).toBeUndefined();
    expect(sentBody?.variables.devPreview).toBeUndefined();
    expect(sentBody?.query).not.toContain("$devPreview");
  });

  it("omits the devPreview argument from the default page query", async () => {
    let sentBody:
      { query: string; variables: Record<string, unknown> } | undefined;
    const fetchImpl: FetchLike = async (_url, init) => {
      sentBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            public: {
              page: {
                get: {
                  id: "p1",
                  blocks: [{ id: "b1", type: "hero", content: {} }],
                  publishedBlocks: [{ id: "b1", type: "hero", content: {} }],
                },
              },
            },
          },
        }),
      };
    };
    await fetchPage(config, "/", { fetch: fetchImpl });
    expect(sentBody?.query).not.toContain("$devPreview");
    expect(sentBody?.query).not.toContain("devPreview:");
    expect("devPreview" in (sentBody?.variables ?? {})).toBe(false);
  });

  it("treats an empty previewSecret as published (sends null, no draft)", async () => {
    let sentBody: { variables: { previewSecret: unknown } } | undefined;
    const fetchImpl: FetchLike = async (_url, init) => {
      sentBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            public: {
              page: {
                get: {
                  id: "p1",
                  blocks: [{ id: "d1", type: "hero", content: {} }],
                  publishedBlocks: [{ id: "b1", type: "hero", content: {} }],
                },
              },
            },
          },
        }),
      };
    };
    const page = await fetchPage(config, "/", {
      fetch: fetchImpl,
      previewSecret: "",
    });
    expect(sentBody?.variables.previewSecret).toBeNull();
    expect(page?.blocks[0]?.id).toBe("b1");
  });

  it("returns null for a genuinely missing page", async () => {
    const fetch = mockFetch({ data: { public: { page: { get: null } } } });
    expect(await fetchPage(config, "/missing", { fetch })).toBeNull();
  });

  it("throws on GraphQL errors (not a 404)", async () => {
    const fetch = mockFetch({
      data: null,
      errors: [{ message: "Workspace not found" }],
    });
    await expect(fetchPage(config, "/", { fetch })).rejects.toThrow(
      /Workspace not found/,
    );
  });

  it("throws a clear error on a non-JSON response", async () => {
    const fetch: FetchLike = async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    });
    await expect(fetchPage(config, "/", { fetch })).rejects.toThrow(
      /invalid JSON/,
    );
  });

  it("includes GraphQL error messages on a non-ok response", async () => {
    const fetch: FetchLike = async () => ({
      ok: false,
      status: 400,
      json: async () => ({ errors: [{ message: "Bad query" }] }),
    });
    await expect(fetchPage(config, "/", { fetch })).rejects.toThrow(
      /Bad query/,
    );
  });

  it("treats a whitespace-only previewSecret as published", async () => {
    let sentBody: { variables: { previewSecret: unknown } } | undefined;
    const fetch: FetchLike = async (_url, init) => {
      sentBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            public: {
              page: {
                get: {
                  id: "p",
                  blocks: [{ id: "d", type: "h", content: {} }],
                  publishedBlocks: [{ id: "b", type: "h", content: {} }],
                },
              },
            },
          },
        }),
      };
    };
    const result = await fetchPage(config, "/", {
      fetch,
      previewSecret: "   ",
    });
    expect(sentBody?.variables.previewSecret).toBeNull();
    expect(result?.blocks[0]?.id).toBe("b");
  });

  it("throws on a non-ok response", async () => {
    const fetch = mockFetch({}, false);
    await expect(fetchPage(config, "/", { fetch })).rejects.toThrow(
      /page fetch failed/,
    );
  });
});

describe("fetchPageById", () => {
  const config = {
    apiUrl: "https://api.test/graphql",
    org: "acme",
    workspaceSlug: "ws",
  };

  function mockFetch(payload: unknown, ok = true): FetchLike {
    return async () => ({
      ok,
      status: ok ? 200 : 500,
      json: async () => payload,
    });
  }

  it("returns publishedBlocks for the requested page id", async () => {
    const fetch = mockFetch({
      data: {
        public: {
          page: {
            getById: {
              id: "nf1",
              publishedBlocks: [{ id: "b1", type: "hero", content: {} }],
            },
          },
        },
      },
    });
    const page = await fetchPageById(config, "nf1", { fetch });
    expect(page?.id).toBe("nf1");
    expect(page?.blocks).toHaveLength(1);
    expect(page?.blocks[0]?.type).toBe("hero");
  });

  it("sends workspaceSlug + pageId in the query variables", async () => {
    let sent: { variables: Record<string, unknown> } | undefined;
    const fetch: FetchLike = async (_url, init) => {
      sent = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { public: { page: { getById: null } } } }),
      };
    };
    await fetchPageById(config, "nf1", { fetch });
    expect(sent?.variables.workspaceSlug).toBe("ws");
    expect(sent?.variables.pageId).toBe("nf1");
  });

  it("returns null when the page is missing or unpublished", async () => {
    const fetch = mockFetch({ data: { public: { page: { getById: null } } } });
    expect(await fetchPageById(config, "missing", { fetch })).toBeNull();
  });

  it("defaults blocks to [] when publishedBlocks is null", async () => {
    const fetch = mockFetch({
      data: {
        public: { page: { getById: { id: "nf1", publishedBlocks: null } } },
      },
    });
    const page = await fetchPageById(config, "nf1", { fetch });
    expect(page?.blocks).toEqual([]);
  });

  it("throws on GraphQL errors", async () => {
    const fetch = mockFetch({
      data: null,
      errors: [{ message: "boom" }],
    });
    await expect(fetchPageById(config, "nf1", { fetch })).rejects.toThrow(
      /boom/,
    );
  });

  it("throws on a non-ok response", async () => {
    const fetch = mockFetch({}, false);
    await expect(fetchPageById(config, "nf1", { fetch })).rejects.toThrow(
      /page-by-id fetch failed/,
    );
  });

  it("includes GraphQL error detail on a non-ok response", async () => {
    const fetch: FetchLike = async () => ({
      ok: false,
      status: 400,
      json: async () => ({ errors: [{ message: "Bad query" }] }),
    });
    await expect(fetchPageById(config, "nf1", { fetch })).rejects.toThrow(
      /Bad query/,
    );
  });
});

describe("fetchLayouts", () => {
  const config = {
    apiUrl: "https://api.test/graphql",
    org: "acme",
    workspaceSlug: "ws",
  };

  function mockFetch(payload: unknown, ok = true): FetchLike {
    return async () => ({
      ok,
      status: ok ? 200 : 500,
      json: async () => payload,
    });
  }

  it("returns the resolved layout groups", async () => {
    const fetch = mockFetch({
      data: {
        public: {
          page: {
            layouts: [
              {
                region: "header",
                blocks: [
                  {
                    id: "h1",
                    type: "header",
                    content: {},
                    order: 0,
                    isActive: true,
                  },
                ],
              },
              { region: "footer", blocks: [] },
            ],
          },
        },
      },
    });
    const groups = await fetchLayouts(config, "/", { fetch });
    expect(groups).toHaveLength(2);
    expect(groups[0]?.region).toBe("header");
    expect(groups[0]?.blocks[0]?.id).toBe("h1");
  });

  it("sends pageSlug + null previewSecret on an open read", async () => {
    let sent: { variables: Record<string, unknown> } | undefined;
    const fetch: FetchLike = async (_url, init) => {
      sent = JSON.parse(init.body);
      return { ok: true, status: 200, json: async () => ({ data: {} }) };
    };
    await fetchLayouts(config, ["about"], { fetch });
    expect(sent?.variables.pageSlug).toBe("/about");
    expect(sent?.variables.previewSecret).toBeNull();
  });

  it("forwards previewSecret for a draft read", async () => {
    let sent: { variables: Record<string, unknown> } | undefined;
    const fetch: FetchLike = async (_url, init) => {
      sent = JSON.parse(init.body);
      return { ok: true, status: 200, json: async () => ({ data: {} }) };
    };
    await fetchLayouts(config, "/", { fetch, previewSecret: "secret" });
    expect(sent?.variables.previewSecret).toBe("secret");
  });

  it("returns [] when the query yields nothing", async () => {
    const fetch = mockFetch({ data: { public: { page: { layouts: null } } } });
    expect(await fetchLayouts(config, "/", { fetch })).toEqual([]);
  });

  it("carries the region settings values authored in the admin as JSON", async () => {
    const fetch = mockFetch({
      data: {
        public: {
          page: {
            layouts: [
              {
                region: "sidebar_left",
                blocks: [],
                settings: { showOnMobile: false, width: 320 },
              },
              { region: "header", blocks: [], settings: null },
            ],
          },
        },
      },
    });
    const groups = await fetchLayouts(config, "/", { fetch });
    expect(groups[0]?.settings).toStrictEqual({
      showOnMobile: false,
      width: 320,
    });
    expect(groups[1]?.settings).toBeNull();
  });

  it("selects settings as a bare JSON scalar", () => {
    expect(PUBLIC_PAGE_LAYOUTS_QUERY).toMatch(/\n\s*settings\n/);
    expect(PUBLIC_PAGE_LAYOUTS_QUERY).not.toMatch(/settings\s*\{/);
  });
});

describe("layout keys (CMS-2268)", () => {
  const config = {
    apiUrl: "https://api.test/graphql",
    org: "acme",
    workspaceSlug: "ws",
  };

  function capture(payload: unknown) {
    const bodies: string[] = [];
    const fetch: FetchLike = async (_url, init) => {
      bodies.push(init.body);
      return { ok: true, status: 200, json: async () => payload };
    };
    return { fetch, bodies };
  }

  it("asks for the key of the normalized page slug", async () => {
    const { fetch, bodies } = capture({
      data: { public: { page: { layoutKey: "k1" } } },
    });
    expect(await fetchLayoutKey(config, ["docs", "intro"], { fetch })).toBe("k1");
    expect(JSON.parse(bodies[0]!).variables).toEqual({
      workspaceSlug: "ws",
      pageSlug: "/docs/intro",
    });
  });

  it("passes a null key through", async () => {
    const { fetch } = capture({ data: { public: { page: { layoutKey: null } } } });
    expect(await fetchLayoutKey(config, "/missing", { fetch })).toBeNull();
  });

  it("sends only the workspace and the key, so every page with that key sends the same body", async () => {
    const groups = [{ region: "header", blocks: [], settings: null }];
    const { fetch, bodies } = capture({
      data: { public: { page: { layoutsByKey: groups } } },
    });
    expect(await fetchLayoutsByKey(config, "k1", { fetch })).toEqual(groups);
    await fetchLayoutsByKey(config, "k1", { fetch });
    expect(JSON.parse(bodies[0]!).variables).toEqual({
      workspaceSlug: "ws",
      layoutKey: "k1",
    });
    expect(bodies[0]).not.toContain("pageSlug");
    expect(bodies[1]).toBe(bodies[0]);
  });

  it("returns [] when the key reads nothing", async () => {
    const { fetch } = capture({ data: { public: { page: { layoutsByKey: null } } } });
    expect(await fetchLayoutsByKey(config, "k1", { fetch })).toEqual([]);
  });

  it("selects the same layout fields as the per-slug read", () => {
    const selection = (query: string) =>
      query.slice(query.indexOf(") {", query.indexOf("layouts")) + 3).trim();
    expect(selection(PUBLIC_PAGE_LAYOUTS_BY_KEY_QUERY)).toBe(
      selection(PUBLIC_PAGE_LAYOUTS_QUERY),
    );
  });
});

describe("fetchPages", () => {
  const config = {
    apiUrl: "https://api.test/graphql",
    org: "acme",
    workspaceSlug: "ws",
  };

  function mockFetch(payload: unknown, ok = true): FetchLike {
    return async () => ({
      ok,
      status: ok ? 200 : 500,
      json: async () => payload,
    });
  }

  it("reads a bounded window with total and forwards the cursor", async () => {
    const window = { items: [], total: 14, hasMore: false, nextCursor: null };
    const fetch = vi.fn(
      mockFetch({ data: { public: { page: { listPage: window } } } }),
    );
    const result = await fetchCmssyPageSummaries(config, {
      fetch,
      limit: 3,
      after: "last",
    });
    expect(result).toEqual(window);
    const [, init] = fetch.mock.calls[0]!;
    expect(JSON.parse(init.body)).toMatchObject({
      query: expect.stringContaining("listPage("),
      variables: {
        workspaceSlug: "ws",
        limit: 3,
        after: "last",
        includeTotal: true,
      },
    });
  });

  it("always starts from the beginning with a reused window options object", async () => {
    const fetch = vi.fn(mockFetch({
      data: { public: { page: { listPage: { items: [], hasMore: false, nextCursor: null } } } },
    }));
    const options = { fetch, limit: 1, offset: 1, after: "old" };
    await fetchPages(config, options);
    expect(JSON.parse(fetch.mock.calls[0]![1].body).variables).toEqual({
      workspaceSlug: "ws",
      limit: 100,
      includeTotal: false,
    });
  });

  it("fails the build if a path is reused between windows", async () => {
    const fetch = vi.fn<FetchLike>(async (_, init) => {
      const first = !JSON.parse(init.body).variables.after;
      const listPage = {
        items: [{ id: first ? "1" : "2", slug: "/sale", order: 0 }],
        hasMore: first,
        nextCursor: first ? "second" : null,
      };
      return { ok: true, status: 200, json: async () => ({ data: { public: { page: { listPage } } } }) };
    });
    await expect(fetchPages(config, { fetch })).rejects.toThrow(/duplicate.*path/i);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("collects all 101 paths with the same token and signal, without requesting counts", async () => {
    const rows = Array.from({ length: 101 }, (_, i) => ({
      order: i === 100 ? 0 : 1,
      id: String(i),
      slug: "/" + i,
      updatedAt: null,
      publishedAt: null,
    }));
    const signal = new AbortController().signal;
    const fetch = vi.fn<FetchLike>(async (_url, init) => {
      const { variables } = JSON.parse(init.body);
      const page =
        variables.after === "second"
          ? { items: rows.slice(100), hasMore: false, nextCursor: null }
          : { items: rows.slice(0, 100), hasMore: true, nextCursor: "second" };
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { public: { page: { listPage: page } } } }),
      };
    });
    const result = await fetchPages(
      { ...config, apiToken: "cs_test" },
      { fetch, signal },
    );
    expect(result.map((page) => page.id)).toEqual([
      "100",
      ...rows.slice(0, 100).map((page) => page.id),
    ]);
    expect(result[0]).not.toHaveProperty("order");
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetch.mock.calls) {
      expect(url).toBe("https://api.test/public/acme/ws/graphql");
      expect(init.signal).toBe(signal);
      expect(init.headers["x-cmssy-api-token"]).toBe("cs_test");
      expect(JSON.parse(init.body).variables).toMatchObject({
        limit: 100,
        includeTotal: false,
        workspaceSlug: "ws",
      });
    }
  });

  it.each([null, "loop"])(
    "refuses a missing or repeated continuation (%s)",
    async (nextCursor) => {
      const fetch = vi.fn(
        mockFetch({
          data: {
            public: {
              page: {
                listPage: {
                  items: [{ id: "p1" }],
                  hasMore: true,
                  nextCursor,
                },
              },
            },
          },
        }),
      );
      await expect(fetchPages(config, { fetch })).rejects.toThrow(/cursor/i);
      expect(fetch).toHaveBeenCalledTimes(nextCursor ? 2 : 1);
    },
  );

  it("refuses a partial window instead of returning a truncated sitemap", async () => {
    const fetch = mockFetch({
      data: {
        public: {
          page: {
            listPage: {
              items: [],
              hasMore: false,
              nextCursor: "unread",
            },
          },
        },
      },
    });
    await expect(fetchPages(config, { fetch })).rejects.toThrow(/cursor/i);
  });

  describe("verified sitemap reads", () => {
    const row = (slug: string) => ({
      slug, id: slug, order: 0, updatedAt: null, publishedAt: null,
    });
    const batch = (slugs: string[], nextCursor: string | null = null) =>
      mockFetch({ data: { public: { page: { listPage: {
        items: slugs.map(row), nextCursor, hasMore: nextCursor !== null,
      } } } } });

    it("verifies exactly at the budget, with a reduced request on both passes", async () => {
      const fetch = vi
        .fn<FetchLike>()
        .mockImplementationOnce(batch(["/a"], "one"))
        .mockImplementationOnce(batch(["/b"]))
        .mockImplementationOnce(batch(["/a"], "two"))
        .mockImplementationOnce(batch(["/b"]));
      const pages = await fetchPages(config, {
        fetch,
        maxItems: 2,
        verifyRoutes: true,
      });
      expect(pages.map((page) => page.slug)).toEqual(["/a", "/b"]);
      expect(
        fetch.mock.calls.map(
          ([, init]) => JSON.parse(init.body).variables.limit,
        ),
      ).toEqual([2, 1, 2, 1]);
    });

    it("never returns partial routes when the budget runs out", async () => {
      const fetch = vi
        .fn<FetchLike>()
        .mockImplementationOnce(batch(["/a"], "more"))
        .mockImplementationOnce(batch(["/b"]));
      await expect(
        fetchPages(config, { fetch, maxItems: 1 }),
      ).rejects.toMatchObject({ code: "PAGINATION_LIMIT_EXCEEDED" });
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("allows literal slugs only for consumers that distinguish trailing slashes", async () => {
      const slugs = ["/team", "/team/", "/contact"];
      const pages = await fetchPages(config, {
        fetch: vi.fn<FetchLike>()
          .mockImplementationOnce(batch(slugs.slice(0, 1), "one"))
          .mockImplementationOnce(batch(slugs.slice(1)))
          .mockImplementationOnce(batch(slugs.slice(0, 1), "two"))
          .mockImplementationOnce(batch(slugs.slice(1))),
        verifyRoutes: true,
        literalSlugs: true,
      });
      expect(pages.map((page) => page.slug)).toEqual(slugs);
      await expect(fetchPages(config, { fetch: batch(slugs) })).rejects.toThrow(/duplicate.*path/i);
    });

    it("confirms stable routes across independent uncached scans", async () => {
      const fetch = vi.fn<FetchLike>()
        .mockImplementationOnce(batch(["/first"], "one"))
        .mockImplementationOnce(batch(["/second"]))
        .mockImplementationOnce(batch(["/first"], "two"))
        .mockImplementationOnce(batch(["/second"]));
      const pages = await fetchPages(config, { fetch, verifyRoutes: true });
      expect(pages.map((page) => page.slug)).toEqual(["/first", "/second"]);
      expect(fetch).toHaveBeenCalledTimes(4);
      for (const [, init] of fetch.mock.calls) {
        expect(init).toMatchObject({ cache: "no-store" });
      }
    });

    it("restarts once after a vanished continuation", async () => {
      const fetch = vi.fn<FetchLike>()
        .mockImplementationOnce(batch(["/first"], "next"))
        .mockImplementationOnce(batch([]))
        .mockImplementationOnce(batch(["/now"]));
      const pages = await fetchPages(config, { fetch, verifyRoutes: true });
      expect(pages.map((page) => page.slug)).toEqual(["/now"]);
      expect(JSON.parse(fetch.mock.calls[2]![1].body).variables.after).toBeUndefined();
    });

    it("rejects two different sets of routes across complete scans", async () => {
      const fetch = vi.fn<FetchLike>()
        .mockImplementationOnce(batch(["/old"], "one"))
        .mockImplementationOnce(batch(["/new/child"]))
        .mockImplementationOnce(batch(["/new"], "two"))
        .mockImplementationOnce(batch(["/new/child"]));
      await expect(fetchPages(config, { fetch, verifyRoutes: true })).rejects.toThrow(/changed/i);
      expect(fetch).toHaveBeenCalledTimes(4);
    });

    it.each([200, 400])("halves an explicitly rejected delivery window (HTTP %i)", async (status) => {
      const fetch = vi.fn<FetchLike>()
        .mockResolvedValueOnce({
          ok: status === 200, status, json: async () => ({
            errors: [{ message: "Query is too expensive: 903 exceeds the delivery budget of 500 per request." }],
          }),
        })
        .mockImplementationOnce(batch(["/only"]));
      const pages = await fetchPages(config, { fetch, verifyRoutes: true });
      expect(pages[0]?.slug).toBe("/only");
      expect(fetch.mock.calls.map(([, init]) => JSON.parse(init.body).variables.limit)).toEqual([100, 50]);
    });
  });

  it("rejects a vanished continuation after a full batch", async () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({
      id: String(i), slug: "/" + i, order: i,
    }));
    const fetch = vi.fn<FetchLike>(async (_, init) => {
      const first = !JSON.parse(init.body).variables.after;
      const listPage = {
        items: first ? rows : [],
        hasMore: first,
        nextCursor: first ? "second" : null,
      };
      return { ok: true, status: 200, json: async () => ({ data: { public: { page: { listPage } } } }) };
    });
    await expect(fetchPages(config, { fetch })).rejects.toThrow(/empty continuation/i);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("fails the entire read on a second-window error", async () => {
    const fetch = vi
      .fn<FetchLike>()
      .mockImplementationOnce(
        mockFetch({
          data: {
            public: {
              page: {
                listPage: {
                  items: [{ id: "p1" }],
                  hasMore: true,
                  nextCursor: "more",
                },
              },
            },
          },
        }),
      )
      .mockImplementationOnce(
        mockFetch({ errors: [{ message: "window failed" }] }),
      );
    await expect(fetchPages(config, { fetch })).rejects.toThrow(
      "window failed",
    );
  });

  it("returns the published page summaries", async () => {
    const fetch = mockFetch({
      data: {
        public: {
          page: {
            listPage: {
              hasMore: false,
              nextCursor: null,
              items: [
                {
                  id: "home",
                  slug: "/",
                  updatedAt: "2026-01-01T00:00:00Z",
                  publishedAt: null,
                },
                {
                  id: "about",
                  slug: "/about",
                  updatedAt: null,
                  publishedAt: "2026-02-02T00:00:00Z",
                },
              ],
            },
          },
        },
      },
    });
    const pages = await fetchPages(config, { fetch });
    expect(pages).toHaveLength(2);
    expect(pages[0]?.slug).toBe("/");
    expect(pages[1]?.publishedAt).toBe("2026-02-02T00:00:00Z");
  });

  it("returns [] when the query yields nothing", async () => {
    const fetch = mockFetch({
      data: {
        public: {
          page: { listPage: { items: [], hasMore: false, nextCursor: null } },
        },
      },
    });
    expect(await fetchPages(config, { fetch })).toEqual([]);
  });

  it("throws on a non-ok response", async () => {
    const fetch = mockFetch({}, false);
    await expect(fetchPages(config, { fetch })).rejects.toThrow(
      /pages fetch failed/,
    );
  });

  it("throws on GraphQL errors", async () => {
    const fetch = mockFetch({ errors: [{ message: "Boom" }] });
    await expect(fetchPages(config, { fetch })).rejects.toThrow(/Boom/);
  });
});
