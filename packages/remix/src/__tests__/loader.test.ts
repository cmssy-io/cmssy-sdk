import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CMSSY_EDIT_URL_TOKEN_PAGE,
  DEFAULT_CMSSY_EDITOR_ORIGINS,
  defineCmssyLayout,
  mintCmssyEditToken,
  verifyCmssyEditToken,
  type CmssyConfig,
} from "@cmssy/core";

import { createCmssyHeaders, createCmssyLoader } from "../loader";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const CONFIG = {
  apiUrl: "https://api.test/graphql",
  org: "acme",
  workspaceSlug: "ws",
  draftSecret: "draft-secret-1234",
} satisfies CmssyConfig;

function stubApi() {
  const calls: Array<Record<string, unknown>> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as {
        query: string;
        variables: Record<string, unknown>;
      };
      calls.push(body.variables);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            public: {
              siteConfig: {
                workspaceId: "6a4366000000000000000000",
                defaultLanguage: "en",
                enabledLanguages: ["en", "no"],
              },
              page: null,
              layouts: [],
            },
          },
        }),
      };
    }),
  );
  return calls;
}

beforeEach(() => {
  vi.stubEnv("CMSSY_EDITOR_ORIGIN", "");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("createCmssyLoader", () => {
  it("resolves editor data for every declared region, not the header/footer pair", async () => {
    const calls = stubApi();
    const layout = defineCmssyLayout({
      regions: [{ id: "header" }, { id: "promo" }],
    });
    const data = await createCmssyLoader({ ...CONFIG, layout })({
      request: new Request(
        "https://shop.test/about?cmssyEdit=1&cmssySecret=draft-secret-1234",
      ),
    });
    expect(Object.keys(data.editorData ?? {})).toEqual(["header", "promo"]);
    expect(calls.filter(v => v.pageSlug === "/about"), "All regions share the same draft layout read").toHaveLength(1);
  });

  it("hands the declared layout regions to the route, and nothing when undeclared", async () => {
    stubApi();
    const layout = defineCmssyLayout({ regions: [{ id: "header" }] });
    const declared = await createCmssyLoader({ ...CONFIG, layout })({
      request: new Request("https://shop.test/about"),
    });
    expect(declared.layoutRegions).toEqual([{ id: "header" }]);
    const bare = await createCmssyLoader(CONFIG)({
      request: new Request("https://shop.test/about"),
    });
    expect("layoutRegions" in bare).toBe(false);
  });

  it("reads the language off the path - the prefix IS the language", async () => {
    stubApi();
    const data = await createCmssyLoader(CONFIG)({
      request: new Request("https://shop.test/no/about"),
    });

    expect(data.locale).toBe("no");
    expect(data.isEdit).toBe(false);
  });

  it("enters edit mode for a verified editor request", async () => {
    stubApi();
    const data = await createCmssyLoader(CONFIG)({
      request: new Request(
        "https://shop.test/about?cmssyEdit=1&cmssySecret=draft-secret-1234",
      ),
    });

    expect(data.isEdit).toBe(true);
  });

  it("enters edit mode for an edit token, and still asks the API with the server's own secret (CMS-2348)", async () => {
    const calls = stubApi();
    const token = await mintCmssyEditToken(CONFIG.draftSecret, {
      page: CMSSY_EDIT_URL_TOKEN_PAGE,
    });
    const data = await createCmssyLoader(CONFIG)({
      request: new Request(
        `https://shop.test/about?cmssyEdit=1&cmssySecret=${encodeURIComponent(token)}`,
      ),
    });

    expect(data.isEdit).toBe(true);
    expect(data.acceptsEditToken).toBe(true);
    const secrets = calls
      .map((variables) => variables.previewSecret)
      .filter((value) => value !== undefined);
    expect(secrets.length).toBeGreaterThan(0);
    expect(new Set(secrets)).toEqual(new Set([CONFIG.draftSecret]));
  });

  it("does not claim edit tokens outside edit mode (CMS-2348)", async () => {
    stubApi();
    const data = await createCmssyLoader(CONFIG)({
      request: new Request("https://shop.test/about"),
    });

    expect(data.acceptsEditToken).toBeUndefined();
  });

  it("mints a block data token the route will accept for this page and no other", async () => {
    stubApi();
    const data = await createCmssyLoader(CONFIG)({
      request: new Request(
        "https://shop.test/about?cmssyEdit=1&cmssySecret=draft-secret-1234",
      ),
    });

    expect(
      await verifyCmssyEditToken(data.blockDataToken, CONFIG.draftSecret, {
        page: data.pageContext.slug,
      }),
    ).toBe(true);
    expect(
      await verifyCmssyEditToken(data.blockDataToken, CONFIG.draftSecret, {
        page: "/somewhere-else",
      }),
    ).toBe(false);
  });

  it("mints nothing for a request that is not an editor request", async () => {
    stubApi();
    const data = await createCmssyLoader(CONFIG)({
      request: new Request("https://shop.test/about"),
    });

    expect(data.blockDataToken).toBeUndefined();
  });

  it("does NOT enter edit mode for a bare cmssyEdit=1 (CMS-948)", async () => {
    stubApi();
    const data = await createCmssyLoader(CONFIG)({
      request: new Request("https://shop.test/about?cmssyEdit=1"),
    });

    expect(data.isEdit).toBe(false);
  });

  it("does not widen editorOrigin to * outside development (CMS-1092)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    stubApi();
    const data = await createCmssyLoader(CONFIG)({
      request: new Request("https://shop.test/about"),
    });

    expect(data.editorOrigin).not.toBe("*");
    expect(data.editorOrigin).toEqual(DEFAULT_CMSSY_EDITOR_ORIGINS);
  });

  it("does not widen editorOrigin on a verified edit request either (CMS-1092)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    stubApi();
    const data = await createCmssyLoader(CONFIG)({
      request: new Request(
        "https://shop.test/about?cmssyEdit=1&cmssySecret=draft-secret-1234",
      ),
    });

    expect(data.isEdit).toBe(true);
    expect(data.editorOrigin).not.toBe("*");
    expect(data.editorOrigin).toEqual(DEFAULT_CMSSY_EDITOR_ORIGINS);
  });

  it("refuses an explicit wildcard outside development (CMS-1092)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    stubApi();
    const load = createCmssyLoader({ ...CONFIG, editorOrigin: "*" });

    await expect(
      load({ request: new Request("https://shop.test/about") }),
    ).rejects.toThrow(/only allowed in development/);
  });

  it("rejects a wrong secret", async () => {
    stubApi();
    const data = await createCmssyLoader(CONFIG)({
      request: new Request(
        "https://shop.test/about?cmssyEdit=1&cmssySecret=wrong",
      ),
    });

    expect(data.isEdit).toBe(false);
  });

  it("returns diagnostics in development for a wrong cmssySecret", async () => {
    vi.stubEnv("NODE_ENV", "development");
    stubApi();
    const data = await createCmssyLoader(CONFIG)({
      request: new Request(
        "https://shop.test/about?cmssyEdit=1&cmssySecret=wrong",
      ),
    });

    expect(data.isEdit).toBe(false);
    expect(data.page).toBeNull();
    expect(data.diagnostics).toContain("cmssy editor diagnostics");
    expect(data.diagnostics).toContain("acme/ws");
    expect(data.diagnostics).toContain("frame-ancestors");
    expect(data.diagnostics).not.toContain("draft-secret-1234");
  });

  it("returns no diagnostics in production for a wrong cmssySecret", async () => {
    vi.stubEnv("NODE_ENV", "production");
    stubApi();
    const data = await createCmssyLoader(CONFIG)({
      request: new Request(
        "https://shop.test/about?cmssyEdit=1&cmssySecret=wrong",
      ),
    });

    expect(data.isEdit).toBe(false);
    expect(data.diagnostics).toBeUndefined();
  });

  it("still enters edit mode in development with the right secret", async () => {
    vi.stubEnv("NODE_ENV", "development");
    stubApi();
    const data = await createCmssyLoader(CONFIG)({
      request: new Request(
        "https://shop.test/about?cmssyEdit=1&cmssySecret=draft-secret-1234",
      ),
    });

    expect(data.isEdit).toBe(true);
    expect(data.diagnostics).toBeUndefined();
  });

  it("serves the framing CSP - without it the editor is an empty box", () => {
    const headers = createCmssyHeaders(CONFIG)();

    expect(headers["Content-Security-Policy"]).toContain("frame-ancestors");
  });
});

describe("framework boundary", () => {
  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) {
        return entry === "__tests__" ? [] : sourceFiles(path);
      }
      return path.endsWith(".ts") ? [path] : [];
    });
  }

  it("imports neither Next nor a Node built-in", () => {
    const offenders = sourceFiles(SRC).filter((file) =>
      /from\s+["'](next|astro|(node:)?(crypto|fs|path|http))(\/|["'])/.test(
        readFileSync(file, "utf8"),
      ),
    );

    expect(offenders).toEqual([]);
  });
});
