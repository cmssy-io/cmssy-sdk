import { describe, expect, it } from "vitest";
import { verifyCmssyEditToken, type FetchLike } from "@cmssy/core";
import { createSite } from "../index";

describe("Astro createSite", () => {
  it("shares verified preview and stripped path across page, layouts and independent reads", async () => {
    const calls: Record<string, unknown>[] = [];
    const fetch: FetchLike = async (_url, init) => {
      const { variables } = JSON.parse(init.body);
      calls.push(variables);
      const get = {
        id: "page",
        slug: variables.slug,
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
      fetch,
    });
    const url = new URL(
      "https://site.test/pl/help?cmssyPreview=1&cmssySecret=local-only",
    );
    const context = { url, request: new Request(url) };
    const route = await site.resolve(context);
    expect(route?.locale).toBe("pl");
    expect(route?.page.slug).toBe("/help");
    const cms = await site.forRequest(context);
    await cms.pages.get("/related");
    expect(
      calls.filter((v) => v.slug || v.pageSlug).map((v) => v.previewSecret),
    ).toEqual(Array(3).fill("local-only"));
    expect(route?.edit).toBeUndefined();
    const editor = new URL(
      "https://site.test/cmssy-edit/pl/help?cmssyEdit=1&cmssySecret=local-only",
    );
    const editable = await site.resolve({
      url: editor,
      request: new Request(editor),
    });
    expect(
      await verifyCmssyEditToken(editable?.edit?.blockDataToken, "local-only", {
        page: "/help",
      }),
    ).toBe(true);
    const live = new URL(
      "https://site.test/pl/help?cmssyPreview=1&cmssySecret=wrong",
    );
    expect(
      (await site.resolve({ url: live, request: new Request(live) }))
        ?.isPreview,
    ).toBe(false);
  });
});
