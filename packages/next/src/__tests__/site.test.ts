import { afterEach, describe, expect, it, vi } from "vitest";
import type { FetchLike } from "@cmssy/core";
import { createSite } from "../server";

const draftMode = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ draftMode }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
afterEach(() => vi.clearAllMocks());

function arrange(enabled: boolean) {
  draftMode.mockResolvedValue({ isEnabled: enabled });
  const calls: {
    variables: Record<string, unknown>;
    query: string;
    cache?: string;
  }[] = [];
  const fetch: FetchLike = async (_url, init) => {
    const { query, variables } = JSON.parse(init.body);
    calls.push({ query, variables, cache: (init as RequestInit).cache });
    const get =
      variables.slug === "/gone"
        ? null
        : {
            id: "page",
            slug: variables.slug,
            seoTitle: { pl: "Cennik", en: "Pricing" },
            seoDescription: { en: "Details" },
            blocks: [{ id: "draft", type: "hero", content: {} }],
            publishedBlocks: [{ id: "live", type: "hero", content: {} }],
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
  return {
    site: createSite({
      org: "acme",
      workspaceSlug: "marketing",
      draftSecret: "preview",
      blocks: [],
      editor: () => null,
      fetch,
    }),
    calls,
  };
}

describe("Next createSite", () => {
  it("uses one request mode for layout, page and independent reads and skips published metadata in preview", async () => {
    const { site, calls } = arrange(true);
    const params = { path: ["pl", "pricing"] };
    const route = await site.resolve(params);
    expect(route?.page.blocks[0]?.id).toBe("draft");
    expect(route?.locale).toBe("pl");
    const client = await site.forRequest(params);
    await client.pages.get("/other");
    expect(
      await site.generateMetadata({ params: Promise.resolve(params) }),
    ).toEqual({});
    expect(
      calls
        .filter((c) => c.variables.pageSlug || c.variables.slug)
        .map((c) => [c.variables.previewSecret, c.cache]),
    ).toEqual(Array(3).fill(["preview", "no-store"]));
  });
  it("rejects unverified edit requests and loads draft content without a draft cookie for a verified editor", async () => {
    const { site, calls } = arrange(false);
    const params = Promise.resolve({ path: ["pl", "pricing"] });
    const edit = (secret: string) =>
      site.EditPage({
        params,
        searchParams: Promise.resolve({ cmssyEdit: "1", cmssySecret: secret }),
      });
    await expect(edit("incorrect")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(calls).toHaveLength(0);
    await edit("preview");
    expect(
      await site.generateMetadata({
        params,
        searchParams: Promise.resolve({
          cmssyEdit: "1",
          cmssySecret: "preview",
        }),
      }),
    ).toEqual({});
    expect(
      calls
        .filter((c) => c.variables.pageSlug || c.variables.slug)
        .map((c) => [c.variables.previewSecret, c.cache]),
    ).toEqual(Array(2).fill(["preview", "no-store"]));
  });
  it("localizes published metadata and preserves the framework's 404", async () => {
    const { site } = arrange(false);
    expect(
      await site.generateMetadata({
        params: Promise.resolve({ path: ["pl", "pricing"] }),
      }),
    ).toMatchObject({ title: "Cennik", description: "Details" });
    await expect(
      site.Page({ params: Promise.resolve({ path: ["gone"] }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
