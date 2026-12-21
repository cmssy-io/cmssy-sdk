import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CMSSY_EDIT_TOKEN_HEADER,
  mintCmssyEditToken,
  type FetchLike,
} from "@cmssy/core";
import { createSite, defineBlock } from "../index";

function fixture() {
  const calls: { query: string; variables: Record<string, unknown> }[] = [];
  const fetch: FetchLike = async (_url, init) => {
    const { query, variables } = JSON.parse(init.body);
    calls.push({ query, variables });
    const label = variables.previewSecret ? "draft" : "published";
    const block = {
      id: "b1",
      type: "label",
      content: {},
      isActive: true,
      order: 0,
    };
    const get =
      variables.slug === "/missing"
        ? null
        : {
            id: "p1",
            slug: variables.slug,
            blocks: [block],
            publishedBlocks: [block],
          };
    const layouts = ["header", "footer"].map((region) => ({
      region,
      blocks: [{ ...block, id: region }],
    }));
    const data = {
      public: {
        siteConfig: {
          workspaceId: "demo",
          defaultLanguage: "en",
          enabledLanguages: ["en", "pl"],
        },
        page: { get, layouts },
        model: {
          records: {
            items: [
              { id: "1", data: { title: label + "-" + variables.locale } },
            ],
            total: 1,
            hasMore: false,
            nextCursor: null,
          },
        },
      },
    };
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  const blocks = [
    defineBlock({
      type: "label",
      props: {},
      component: ({ data, context }) => (
        <strong>
          {String(data)}-{context?.isPreview ? "preview" : "live"}
        </strong>
      ),
    }),
  ];
  const site = createSite<{ article: { title: string } }>({
    org: "acme",
    workspaceSlug: "article-site",
    draftSecret: "local-only",
    blocks,
    fetch,
    layout: { regions: ["header", "footer", "sidebar"] },
    loaders: {
      label: async ({ cms }) =>
        (await cms.records.list("article")).items[0]?.data.title,
    },
  });
  return { calls, site };
}

describe("createSite", () => {
  it("refreshes server loaders with draft locale only after verifying the page token", async () => {
    const { site, calls } = fixture();
    const refresh = (token: string) =>
      site.blockData(
        new Request("https://site.test/api/cmssy/block-data", {
          method: "POST",
          body: JSON.stringify({
            page: { slug: "/about" },
            blocks: [{ id: "b1", type: "label", content: {} }],
            locale: "pl",
            defaultLocale: "en",
          }),
          headers: { [CMSSY_EDIT_TOKEN_HEADER]: token },
        }),
      );
    expect(
      (
        await refresh(
          await mintCmssyEditToken("local-only", { page: "/other" }),
        )
      ).status,
    ).toBe(403);
    expect(calls).toHaveLength(0);
    const response = await refresh(
      await mintCmssyEditToken("local-only", { page: "/about" }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: { b1: "draft-pl" },
      errors: {},
    });
  });
  it("uses one layout read and the same locale and preview for page, regions and loaders", async () => {
    const { calls, site } = fixture();
    const route = await site.resolve({ path: ["pl", "about"], preview: true });
    if (!route) throw new Error("Missing draft");
    expect(route.hasRegion("header")).toBe(true);
    expect(route.hasRegion("sidebar")).toBe(false);
    const html = renderToStaticMarkup(
      <>
        <route.Content />
        <route.Region name="footer" />
      </>,
    );
    expect(html.match(/<strong>draft-pl-preview<\/strong>/g)).toHaveLength(2);
    expect(calls.filter((c) => c.variables.pageSlug)).toHaveLength(1);
    expect(calls.filter((c) => c.query.includes("siteConfig("))).toHaveLength(1);
    expect(
      calls
        .filter(
          (c) =>
            c.variables.modelSlug || c.variables.pageSlug || c.variables.slug,
        )
        .map((c) => c.variables.previewSecret),
    ).toEqual(Array(5).fill("local-only"));
    expect(calls.find((c) => c.variables.slug)?.variables.slug).toBe("/about");
    expect(JSON.stringify(route)).not.toContain("local-only");
  });
  it("keeps live data separate and returns null for a missing route", async () => {
    const { site } = fixture();
    const [live, draft] = await Promise.all([
      site.load({ path: ["about"] }),
      site.load({ path: ["pl", "about"], preview: true }),
    ]);
    expect(live.blockData.b1).toBe("published-en");
    expect(draft.layoutData.header?.data.header).toBe("draft-pl");
    expect(await site.resolve({ path: ["missing"] })).toBeNull();
  });
});
