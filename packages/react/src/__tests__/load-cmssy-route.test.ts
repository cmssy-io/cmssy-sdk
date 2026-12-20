import { afterEach, describe, expect, it, vi } from "vitest";
import { CmssyRequestError } from "@cmssy/core";
import {
  defineCmssyRouteConfig,
  loadCmssyRoute,
} from "../components/load-cmssy-route";

const CONFIG = {
  apiUrl: "https://api.cmssy.io/graphql",
  org: "acme",
  workspaceSlug: "shop",
  draftSecret: "draft-secret-1234",
  layout: {
    regions: [{ id: "header" }, { id: "footer" }],
  },
};

const PUBLIC_CONFIG = {
  apiUrl: "https://api.cmssy.io/graphql",
  org: "acme",
  workspaceSlug: "shop",
  layout: { regions: [{ id: "header" }] },
};

const GROUPS = [
  {
    region: "header",
    blocks: [{ id: "h1", type: "nav", order: 0, isActive: true, content: {} }],
  },
  {
    region: "footer",
    blocks: [{ id: "f1", type: "nav", order: 0, isActive: true, content: {} }],
  },
];

const PAGE = {
  id: "p1",
  slug: "/pricing",
  blocks: [{ id: "b1", type: "hero", content: {} }],
};

const fetchLayouts = vi.hoisted(() => vi.fn());
const fetchPage = vi.hoisted(() => vi.fn());
vi.mock("@cmssy/core/internal", async (importActual) => {
  const actual = await importActual<typeof import("@cmssy/core/internal")>();
  return { ...actual, fetchLayouts, fetchPage };
});

const resolveSiteLocales = vi.hoisted(() => vi.fn());
vi.mock("@cmssy/core/internal/locale", async (importActual) => {
  const actual =
    await importActual<typeof import("@cmssy/core/internal/locale")>();
  return { ...actual, resolveSiteLocales };
});

const resolveEditorBlockData = vi.hoisted(() => vi.fn());
const resolveEditorLayoutBlockData = vi.hoisted(() => vi.fn());
vi.mock("../components/resolve-block-data", async (importActual) => {
  const actual =
    await importActual<typeof import("../components/resolve-block-data")>();
  return { ...actual, resolveEditorBlockData, resolveEditorLayoutBlockData };
});

function setup() {
  fetchLayouts.mockResolvedValue(GROUPS);
  fetchPage.mockResolvedValue(PAGE);
  resolveSiteLocales.mockResolvedValue({
    defaultLocale: "en",
    locales: ["en", "no"],
  });
  resolveEditorBlockData.mockResolvedValue({
    data: { b1: { deals: [] } },
    content: { b1: { heading: "Pricing" } },
  });
  resolveEditorLayoutBlockData.mockImplementation(
    ({ region }: { region: string }) =>
      Promise.resolve({
        data: { [`${region}-block`]: region },
        content: { [`${region}-block`]: { label: region } },
      }),
  );
}

afterEach(() => vi.clearAllMocks());

describe("loadCmssyRoute (CMS-1874)", () => {
  it("returns everything a synchronous render needs, for every configured region", async () => {
    setup();

    const route = await loadCmssyRoute(CONFIG, {
      blocks: [],
      path: ["pricing"],
    });

    expect(route.page).toBe(PAGE);
    expect(route.layouts).toBe(GROUPS);
    expect(route.locale).toBe("en");
    expect(route.defaultLocale).toBe("en");
    expect(route.enabledLocales).toStrictEqual(["en", "no"]);
    expect(route.regions).toStrictEqual(["header", "footer"]);
    expect(route.blockContent).toStrictEqual({ b1: { heading: "Pricing" } });
    expect(route.blockData).toStrictEqual({ b1: { deals: [] } });
    expect(Object.keys(route.layoutData).sort()).toStrictEqual([
      "footer",
      "header",
    ]);
    expect(route.layoutData.footer?.content).toStrictEqual({
      "footer-block": { label: "footer" },
    });
  });

  it("fetches the page without a preview secret unless one is given", async () => {
    setup();

    await loadCmssyRoute(CONFIG, { blocks: [], path: ["pricing"] });
    expect(fetchPage.mock.calls[0]?.[2]).not.toHaveProperty("previewSecret");

    await loadCmssyRoute(CONFIG, {
      blocks: [],
      path: ["pricing"],
      previewSecret: "draft-secret-1234",
    });
    expect(fetchPage.mock.calls[1]?.[2]).toMatchObject({
      previewSecret: "draft-secret-1234",
    });
  });

  it("asks only for the regions the caller named", async () => {
    setup();

    const route = await loadCmssyRoute(CONFIG, {
      blocks: [],
      path: [],
      regions: ["footer"],
    });

    expect(route.regions).toStrictEqual(["footer"]);
    expect(
      resolveEditorLayoutBlockData.mock.calls.map(([args]) => args.region),
    ).toStrictEqual(["footer"]);
  });

  it("renders in the workspace's language when the caller names none", async () => {
    setup();

    const route = await loadCmssyRoute(CONFIG, { blocks: [] });

    expect(route.locale).toBe("en");
    expect(route.path).toStrictEqual([]);
  });

  it("previews the page with the configured secret, not only the layout", async () => {
    setup();

    await loadCmssyRoute(CONFIG, { blocks: [], path: [], isPreview: true });

    expect(fetchPage.mock.calls[0]?.[2]).toMatchObject({
      previewSecret: "draft-secret-1234",
    });
    expect(fetchLayouts.mock.calls[0]?.[2]).toMatchObject({
      previewSecret: "draft-secret-1234",
    });
  });

  it.each([
    { options: { previewSecret: "override" }, expected: "override" },
    {
      options: { previewSecret: " override ", isPreview: true },
      expected: "override",
    },
    { options: { previewSecret: "  ", isPreview: true }, expected: undefined },
  ])(
    "shares one preview mode across the entire route for $options",
    async ({ options, expected }) => {
      setup();

      const route = await loadCmssyRoute(CONFIG, { blocks: [], ...options });
      expect(route.isPreview).toBe(Boolean(expected));

      expect(
        fetchPage.mock.calls[0]?.[2].previewSecret,
        "The page must use the normalized override",
      ).toBe(expected);
      expect(
        fetchLayouts.mock.calls[0]?.[2].previewSecret,
        "The layouts must use the same draft as the page",
      ).toBe(expected);
      const context = { previewSecret: expected, isPreview: Boolean(expected) };
      expect(
        resolveEditorBlockData.mock.calls[0]?.[0],
        "Page loaders must see the same preview state",
      ).toMatchObject(context);
      expect(
        resolveEditorLayoutBlockData.mock.calls.map(([args]) => args),
        "Every layout region must use the same preview context",
      ).toMatchObject([context, context]);
    },
  );

  it("resolves block relations with the preview secret, so unpublished records show in a preview", async () => {
    setup();

    await loadCmssyRoute(CONFIG, { blocks: [], path: [], isPreview: true });
    expect(
      resolveEditorBlockData.mock.calls[0]?.[0].previewSecret,
      "The page is previewed as a draft; a block relation to a record not yet published must preview with it.",
    ).toBe("draft-secret-1234");
    expect(resolveEditorLayoutBlockData.mock.calls[0]?.[0].previewSecret).toBe(
      "draft-secret-1234",
    );

    resolveEditorBlockData.mockClear();
    await loadCmssyRoute(CONFIG, { blocks: [], path: [] });
    expect(
      resolveEditorBlockData.mock.calls[0]?.[0].previewSecret,
    ).toBeUndefined();
  });

  it("forwards a caller who asked for no retries at all", async () => {
    setup();

    await loadCmssyRoute(CONFIG, { blocks: [], path: [], retry: false });

    expect(fetchPage.mock.calls[0]?.[2]).toMatchObject({ retry: false });
  });

  it("takes a config with no draft secret, which is all a browser may hold", async () => {
    setup();

    const route = await loadCmssyRoute(PUBLIC_CONFIG, { blocks: [] });

    expect(route.page).toBe(PAGE);
    expect(fetchPage.mock.calls[0]?.[2]).not.toHaveProperty("previewSecret");
  });

  it("still fails loudly when the layout is throttled, rather than returning a region that is quietly empty (CMS-2049)", async () => {
    setup();
    fetchLayouts.mockRejectedValue(
      new CmssyRequestError("cmssy: layouts fetch failed (429)", 429, 45_000),
    );

    await expect(
      loadCmssyRoute(CONFIG, { blocks: [], path: ["pricing"] }),
    ).rejects.toThrow("(429)");
  });

  it("keeps a missing page from failing the route", async () => {
    setup();
    fetchPage.mockResolvedValue(null);
    resolveEditorBlockData.mockResolvedValue({ data: {}, content: {} });

    const route = await loadCmssyRoute(CONFIG, { blocks: [], path: ["gone"] });

    expect(route.page).toBeNull();
    expect(route.layoutData.header?.data).toStrictEqual({
      "header-block": "header",
    });
  });
});

describe("defineCmssyRouteConfig", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("trims the two public fields and keeps the rest", () => {
    const config = defineCmssyRouteConfig({
      org: "  acme  ",
      workspaceSlug: " shop ",
      apiUrl: "https://api.cmssy.io/graphql",
      layout: { regions: [{ id: "header" }] },
    });

    expect(config.org).toBe("acme");
    expect(config.workspaceSlug).toBe("shop");
    expect(config.apiUrl).toBe("https://api.cmssy.io/graphql");
    expect(config.layout?.regions[0]?.id).toBe("header");
  });

  it("names every public field it is missing", () => {
    expect(() =>
      defineCmssyRouteConfig({ org: "  ", workspaceSlug: "" }),
    ).toThrow(/org and workspaceSlug/);
    expect(() =>
      defineCmssyRouteConfig({ org: "acme", workspaceSlug: " " }),
    ).toThrow(/missing workspaceSlug/);
  });

  it("refuses a draft secret once it is running in a browser", () => {
    vi.stubGlobal("window", {});

    expect(() =>
      defineCmssyRouteConfig({
        org: "acme",
        workspaceSlug: "shop",
        draftSecret: "draft-secret-1234",
      }),
    ).toThrow(/draftSecret reached the browser/);
  });

  it("refuses a devToken in a browser too - it writes to the workspace", () => {
    vi.stubGlobal("window", {});

    expect(() =>
      defineCmssyRouteConfig({
        org: "acme",
        workspaceSlug: "shop",
        devToken: "cs_dev_token",
      }),
    ).toThrow(/devToken reached the browser/);
  });

  it("names both when a browser config carries both", () => {
    vi.stubGlobal("window", {});

    expect(() =>
      defineCmssyRouteConfig({
        org: "acme",
        workspaceSlug: "shop",
        draftSecret: "draft-secret-1234",
        devToken: "cs_dev_token",
      }),
    ).toThrow(/draftSecret and devToken reached the browser/);
  });

  it("refuses an apiToken in a browser (CMS-2272)", () => {
    vi.stubGlobal("window", {});

    expect(() =>
      defineCmssyRouteConfig({
        org: "acme",
        workspaceSlug: "shop",
        apiToken: "cs_server",
      }),
    ).toThrow(/^cmssy: apiToken reached the browser/);
  });

  it("lists all three when a browser config carries all three", () => {
    vi.stubGlobal("window", {});

    expect(() =>
      defineCmssyRouteConfig({
        org: "acme",
        workspaceSlug: "shop",
        draftSecret: "draft-secret-1234",
        devToken: "cs_dev_token",
        apiToken: "cs_server",
      }),
    ).toThrow(/draftSecret, devToken and apiToken reached the browser/);
  });

  it("keeps a draft secret on the server, where Vite SSR previews drafts", () => {
    expect(
      defineCmssyRouteConfig({
        org: "acme",
        workspaceSlug: "shop",
        draftSecret: "draft-secret-1234",
      }).draftSecret,
    ).toBe("draft-secret-1234");
  });
});
