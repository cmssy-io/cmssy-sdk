import { describe, expect, it } from "vitest";
import { verifyCmssyEditToken, type FetchLike } from "@cmssy/core";
import { createSite, createSitePage } from "../index";

describe("Remix createSite", () => {
  it("passes rendered data and a page token across the loader, never the site client", async () => {
    const fetch: FetchLike = async (_url, init) => {
      const { variables } = JSON.parse(init.body);
      const get = {
        id: "page",
        slug: variables.slug === "/contact" ? "/contact-us" : variables.slug,
        blocks: [],
        publishedBlocks: [],
      };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            public: {
              siteConfig: {
                workspaceId: "demo",
                defaultLanguage: "en",
                enabledLanguages: ["en", "pl"],
              },
              page: { get, layouts: [] },
            },
          },
        }),
      };
    };
    const site = createSite({
      org: "acme",
      workspaceSlug: "docs",
      draftSecret: "local-only",
      blocks: [],
      loaders: { contact: () => ({}) },
      fetch,
    });
    const request = new Request(
      "https://site.test/pl/contact?cmssyEdit=1&cmssySecret=local-only",
    );
    const data = await site.loader({ request });
    expect(data.edit?.loaderTypes).toEqual(["contact"]);
    expect(data.locale).toBe("pl");
    expect(data.isPreview).toBe(true);
    expect(
      await verifyCmssyEditToken(data.edit?.blockDataToken, "local-only", {
        page: "/contact-us",
      }),
    ).toBe(true);
    expect(JSON.stringify(data)).not.toContain("local-only");
    expect(structuredClone(data)).toEqual(data);
    const live = await site.loader({
      request: new Request("https://site.test/pl/contact"),
    });
    expect(live.edit).toBeUndefined();
    const Page = createSitePage({ blocks: [] });
    expect(Page({ loaderData: live })).not.toBeNull();
  });
});
