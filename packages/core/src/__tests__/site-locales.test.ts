import { describe, it, expect, vi } from "vitest";
import {
  localesFromSiteConfig,
  resolveSiteLocales,
  resolveSiteSettings,
  resolveCmssyLocale,
  splitLocaleFromPath,
  type CmssySiteLocales,
} from "../data/site-locales";
import type { FetchLike } from "../content/content-client";
import { createCmssyClient } from "../data/client";
import { MODEL_RECORDS_QUERY } from "../data/queries";

describe("localesFromSiteConfig", () => {
  it("maps the workspace languages", () => {
    expect(
      localesFromSiteConfig({
        defaultLanguage: "pl",
        enabledLanguages: ["pl", "en"],
      }),
    ).toEqual({ defaultLocale: "pl", locales: ["pl", "en"] });
  });

  it("falls back to [default] when no languages are enabled", () => {
    expect(localesFromSiteConfig({ defaultLanguage: "no" })).toEqual({
      defaultLocale: "no",
      locales: ["no"],
    });
  });

  it("degrades to en for a missing site config", () => {
    expect(localesFromSiteConfig(null)).toEqual({
      defaultLocale: "en",
      locales: ["en"],
    });
  });
});

describe("splitLocaleFromPath", () => {
  const site: CmssySiteLocales = { defaultLocale: "pl", locales: ["pl", "en"] };

  it("strips a non-default locale prefix", () => {
    expect(splitLocaleFromPath(["en", "about"], site)).toEqual({
      locale: "en",
      path: ["about"],
    });
  });

  it("keeps the path for the default locale (no prefix)", () => {
    expect(splitLocaleFromPath(["about"], site)).toEqual({
      locale: "pl",
      path: ["about"],
    });
  });

  it("does not strip a segment equal to the default locale", () => {
    expect(splitLocaleFromPath(["pl", "x"], site)).toEqual({
      locale: "pl",
      path: ["pl", "x"],
    });
  });

  it("ignores unknown locale segments", () => {
    expect(splitLocaleFromPath(["de", "x"], site)).toEqual({
      locale: "pl",
      path: ["de", "x"],
    });
  });

  it("handles an empty path", () => {
    expect(splitLocaleFromPath(undefined, site)).toEqual({
      locale: "pl",
      path: undefined,
    });
  });
});

describe("resolveSiteLocales", () => {
  it("reads defaultLanguage + enabledLanguages from public.siteConfig", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: {
          public: {
            siteConfig: {
              defaultLanguage: "pl",
              enabledLanguages: ["pl", "en"],
            },
          },
        },
      }),
    }));
    const res = await resolveSiteLocales(
      {
        apiUrl: "https://api.test/graphql",
        org: "acme",
        workspaceSlug: "ws-a",
      },
      { fetch: fetchMock as never },
    );
    expect(res).toEqual({ defaultLocale: "pl", locales: ["pl", "en"] });
  });

  it("falls back to en on error", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("boom");
    });
    const res = await resolveSiteLocales(
      {
        apiUrl: "https://api.test/graphql",
        org: "acme",
        workspaceSlug: "ws-b",
      },
      { fetch: fetchMock as never },
    );
    expect(res).toEqual({ defaultLocale: "en", locales: ["en"] });
  });
});

describe("resolveCmssyLocale", () => {
  const serving = (defaultLanguage: string, enabledLanguages: string[]) =>
    vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: { public: { siteConfig: { defaultLanguage, enabledLanguages } } },
      }),
    }));

  const config = (workspaceSlug: string) => ({
    apiUrl: "https://api.test/graphql",
    org: "acme",
    workspaceSlug,
  });

  it("reads the language off the first path segment", async () => {
    const locale = await resolveCmssyLocale(config("ws-c"), ["no", "blog"], {
      fetch: serving("en", ["en", "no"]) as never,
    });

    expect(locale).toBe("no");
  });

  it("answers the default for an unprefixed path", async () => {
    const locale = await resolveCmssyLocale(config("ws-d"), ["about"], {
      fetch: serving("en", ["en", "no"]) as never,
    });

    expect(locale).toBe("en");
  });

  it("answers the default for the home page, which has no segments at all", async () => {
    const locale = await resolveCmssyLocale(config("ws-e"), undefined, {
      fetch: serving("pl", ["pl", "en"]) as never,
    });

    expect(locale).toBe("pl");
  });

  it("names no language when the workspace's languages cannot be read", async () => {
    const locale = await resolveCmssyLocale(config("ws-g"), ["no", "blog"], {
      fetch: vi.fn(async () => {
        throw new Error("upstream is down");
      }) as never,
    });

    expect(locale).toBeUndefined();
  });

  it("asks once while the API is failing, not once per caller", async () => {
    const down = vi.fn(async () => {
      throw new Error("upstream is down");
    });

    await resolveCmssyLocale(config("ws-h"), undefined, {
      fetch: down as never,
    });
    const second = await resolveCmssyLocale(config("ws-h"), ["no"], {
      fetch: down as never,
    });

    expect(second).toBeUndefined();
    expect(down).toHaveBeenCalledTimes(1);
  });

  it("does not treat the default language's own prefix as a language", async () => {
    const locale = await resolveCmssyLocale(config("ws-f"), ["en", "about"], {
      fetch: serving("en", ["en", "no"]) as never,
    });

    expect(locale).toBe("en");
  });
});

describe("the site-config read a render already pays for (CMS-1618)", () => {
  it("primes the workspace id, so the first scoped query needs no second round trip", async () => {
    const config = {
      apiUrl: "https://api.test/graphql",
      org: "acme",
      workspaceSlug: "ws-primed",
    };
    let siteConfigCalls = 0;
    const fetch = vi.fn(async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as { query: string };
      const isSiteConfig = body.query.includes("PublicSiteConfig");
      if (isSiteConfig) siteConfigCalls += 1;
      return {
        ok: true,
        status: 200,
        json: async () =>
          isSiteConfig
            ? {
                data: {
                  public: {
                    siteConfig: {
                      id: "sc",
                      workspaceId: "w-primed",
                      defaultLanguage: "en",
                      enabledLanguages: ["en"],
                    },
                  },
                },
              }
            : { data: { public: { form: { get: null } } } },
      };
    });

    await resolveSiteLocales(config, { fetch });
    await createCmssyClient(config).queryScoped(
      MODEL_RECORDS_QUERY,
      { modelSlug: "posts" },
      { fetch },
    );

    expect(
      siteConfigCalls,
      "Astro and Remix already fetch the site config for the locales; the workspace id in that answer is what queryScoped would otherwise fetch again.",
    ).toBe(1);
  });
});

describe("resolveSiteSettings", () => {
  const settings = (siteConfig: unknown) =>
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: { public: { siteConfig } } }),
    }));

  it("answers the languages and the workspace id from one read", async () => {
    const config = { apiUrl: "https://api.test", org: "acme", workspaceSlug: "one-read" };
    const fetch = settings({
      id: "sc",
      workspaceId: "w-one",
      defaultLanguage: "pl",
      enabledLanguages: ["pl", "en"],
    });
    const expected = {
      siteLocales: { defaultLocale: "pl", locales: ["pl", "en"] },
      workspaceId: "w-one",
    };

    expect(await resolveSiteSettings(config, { fetch })).toEqual(expected);
    expect(await resolveSiteSettings(config, { fetch })).toEqual(expected);
    expect(await resolveSiteLocales(config, { fetch })).toEqual(expected.siteLocales);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  function answers(workspaceSlug: string) {
    const pending: Array<(workspaceId: string | null) => void> = [];
    const fetch = vi.fn(
      () =>
        new Promise<Awaited<ReturnType<FetchLike>>>((resolve, reject) =>
          pending.push((workspaceId) =>
            workspaceId === null
              ? reject(new Error("network down"))
              : resolve({
                  ok: true,
                  status: 200,
                  json: async () => ({
                    data: {
                      public: {
                        siteConfig: { workspaceId, defaultLanguage: "pl" },
                      },
                    },
                  }),
                }),
          ),
        ),
    );
    const config = { apiUrl: "https://api.test", org: "acme", workspaceSlug };
    const read = () => resolveSiteSettings(config, { fetch, retry: false });
    return { config, fetch, read, pending };
  }

  const found = (workspaceId: string) => ({
    siteLocales: { defaultLocale: "pl", locales: ["pl"] },
    workspaceId,
  });

  it.each([
    ["an older answer", "before-move"],
    ["an older failure", null],
  ])("keeps the newer settings when %s arrives late", async (_name, late) => {
    const { fetch, read, pending } = answers(`late-${late}`);
    const older = read();
    const newer = read();
    pending[1]!("after-move");
    expect(await newer).toEqual(found("after-move"));
    pending[0]!(late);

    expect(await older).toEqual(found("after-move"));
    expect(await read()).toEqual(found("after-move"));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("takes an answer that arrives after a newer read failed", async () => {
    const { fetch, read, pending } = answers("failed-first");
    const older = read();
    const newer = read();
    pending[1]!(null);
    expect((await newer).workspaceId).toBeUndefined();
    pending[0]!("w-alive");

    expect(await older).toEqual(found("w-alive"));
    expect(await read()).toEqual(found("w-alive"));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("keeps an answer when a read started after it fails", async () => {
    const { fetch, read, pending } = answers("failed-last");
    const older = read();
    const newer = read();
    pending[0]!("w-alive");
    expect(await older).toEqual(found("w-alive"));
    pending[1]!(null);

    expect(await newer).toEqual(found("w-alive"));
    expect(await read()).toEqual(found("w-alive"));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not store a late answer over a workspace a query found since", async () => {
    const { config, fetch, read, pending } = answers("moved");
    const older = read();
    await createCmssyClient(config).resolveWorkspaceId({
      fetch: settings({ workspaceId: "after-move" }),
    });
    pending[0]!("before-move");
    expect((await older).workspaceId).toBe("after-move");

    const next = read();
    pending[1]!("after-move");
    expect(await next).toEqual(found("after-move"));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  async function evictAll(prefix: string) {
    for (let i = 0; i < 64; i++)
      await resolveSiteSettings(
        { apiUrl: "https://api.test", org: "acme", workspaceSlug: `${prefix}-${i}` },
        { fetch: settings({ workspaceId: `w-${i}` }) },
      );
  }

  it("does not store a late answer after the newer one was evicted", async () => {
    const { fetch, read, pending } = answers("evicted");
    const older = read();
    const newer = read();
    pending[1]!("after-move");
    await newer;
    await evictAll("after-newer");
    pending[0]!("before-move");
    await older;

    const next = read();
    pending[2]!("after-move");
    expect(await next).toEqual(found("after-move"));
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("does not store a late answer whose own turn was evicted", async () => {
    const { fetch, read, pending } = answers("evicted-first");
    const older = read();
    await evictAll("before-newer");
    const newer = read();
    pending[1]!("after-move");
    await newer;
    pending[0]!("before-move");

    expect(await older).toEqual(found("after-move"));
    expect(await read()).toEqual(found("after-move"));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("keeps the workspace a lookup already found when the read fails", async () => {
    const config = { apiUrl: "https://api.test", org: "acme", workspaceSlug: "warm" };
    await createCmssyClient(config).resolveWorkspaceId({
      fetch: settings({ workspaceId: "w-warm" }),
    });
    const fetch = vi.fn(async () => {
      throw new Error("network down");
    });

    expect(
      (await resolveSiteSettings(config, { fetch, retry: false })).workspaceId,
    ).toBe("w-warm");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("names no workspace when the read fails", async () => {
    const config = { apiUrl: "https://api.test", org: "acme", workspaceSlug: "down" };
    const fetch = vi.fn(async () => {
      throw new Error("network down");
    });

    expect(await resolveSiteSettings(config, { fetch, retry: false })).toEqual({
      siteLocales: { defaultLocale: "en", locales: ["en"] },
      workspaceId: undefined,
    });
  });
});
