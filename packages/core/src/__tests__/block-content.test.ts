import { describe, it, expect } from "vitest";
import type { FetchLike } from "../content/content-client";
import { fields } from "../fields";
import {
  DELIVERY_RECORDS_BY_IDS_QUERY,
  normalizeBlockContent,
  resolveRelationContent,
  type BlockSchemaMap,
} from "../data/block-content";
import { DELIVERY_RECORDS_QUERY } from "../data/queries";

const config = {
  apiUrl: "https://api.test/graphql",
  org: "acme",
  workspaceSlug: "ws",
};

function record(id: string, data: Record<string, unknown>) {
  return {
    id,
    modelId: "m1",
    data,
    status: null,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  };
}

function routerFetch(handlers: {
  byIds?: (variables: Record<string, unknown>) => unknown[];
  records?: (variables: Record<string, unknown>) => unknown[];
}): {
  fetch: FetchLike;
  calls: Array<{ query: string; variables: Record<string, unknown> }>;
} {
  const calls: Array<{ query: string; variables: Record<string, unknown> }> =
    [];
  const fetch: FetchLike = async (_url, init) => {
    const body = JSON.parse(init.body) as {
      query: string;
      variables: Record<string, unknown>;
    };
    calls.push(body);
    let data: unknown;
    if (body.query.includes("PublicSiteConfig")) {
      data = {
        public: { siteConfig: { id: "sc", workspaceId: "w-relations" } },
      };
    } else if (body.query.includes("recordsByIds")) {
      data = {
        public: {
          model: { recordsByIds: handlers.byIds?.(body.variables) ?? [] },
        },
      };
    } else {
      data = {
        public: {
          model: {
            records: {
              items: handlers.records?.(body.variables) ?? [],
              total: 0,
              hasMore: false,
            },
          },
        },
      };
    }
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  return { fetch, calls };
}

describe("fields.relation builder", () => {
  it("emits the canonical wire shape for a collection binding", () => {
    const field = fields.relation({
      model: "testimonial",
      mode: "all",
      sort: "createdAt_desc",
      limit: 6,
    });
    expect(field).toMatchObject({
      type: "relation",
      relationTo: "model:testimonial",
      relationType: "hasMany",
      relationMode: "all",
      sort: "createdAt_desc",
      limit: 6,
    });
    expect(field).not.toHaveProperty("model");
    expect(field).not.toHaveProperty("mode");
  });

  it("emits picked mode with cardinality from multiple", () => {
    expect(fields.relation({ model: "author" })).toMatchObject({
      relationTo: "model:author",
      relationType: "hasOne",
      relationMode: "picked",
    });
    expect(fields.relation({ model: "author", multiple: true })).toMatchObject({
      relationType: "hasMany",
      relationMode: "picked",
    });
  });
});

describe("resolveRelationContent", () => {
  const schemas: BlockSchemaMap = {
    testimonials: {
      heading: fields.text(),
      items: fields.relation({ model: "testimonial", mode: "all" }),
    },
    featured: {
      pick: fields.relation({ model: "testimonial", multiple: true }),
      author: fields.relation({ model: "author" }),
    },
  };

  it("replaces picked ids with records in stored order, dropping dangling ids", async () => {
    const { fetch, calls } = routerFetch({
      byIds: () => [record("b", { name: "B" }), record("a", { name: "A" })],
    });
    const content: Record<string, unknown> = { pick: ["a", "gone", "b"] };
    await resolveRelationContent(
      config,
      [{ type: "featured", content }],
      schemas,
      "en",
      { fetch, workspaceId: "ws1" },
    );
    expect(
      (content.pick as Array<{ data: { name: string } }>).map(
        (r) => r.data.name,
      ),
    ).toEqual(["A", "B"]);
    expect(content).not.toHaveProperty("author");
    const byIdsCall = calls.find((c) => c.query === DELIVERY_RECORDS_BY_IDS_QUERY);
    expect(byIdsCall?.variables.ids).toEqual(["a", "gone", "b"]);
  });

  it("previews unpublished records through both relation reads when given the draft secret", async () => {
    const { fetch, calls } = routerFetch({
      byIds: () => [record("a", { name: "A" })],
    });
    await resolveRelationContent(
      config,
      [
        { type: "featured", content: { pick: ["a"] } },
        { type: "testimonials", content: {} },
      ],
      schemas,
      "en",
      { fetch, workspaceId: "ws1" },
      "draft-1",
    );

    const byIds = calls.find((c) => c.query === DELIVERY_RECORDS_BY_IDS_QUERY);
    const collection = calls.find((c) => c.query === DELIVERY_RECORDS_QUERY);
    expect(
      byIds?.variables.previewSecret,
      "Without the secret the API drops an unpublished record, so the editor preview of a block picking it shows nothing.",
    ).toBe("draft-1");
    expect(collection?.variables.previewSecret).toBe("draft-1");
  });

  it("asks for published records only when no secret is given", async () => {
    const { fetch, calls } = routerFetch({ byIds: () => [] });
    await resolveRelationContent(
      config,
      [{ type: "featured", content: { pick: ["a"] } }],
      schemas,
      "en",
      { fetch, workspaceId: "ws1" },
    );

    expect(
      calls.find((c) => c.query === DELIVERY_RECORDS_BY_IDS_QUERY)?.variables
        .previewSecret,
    ).toBeNull();
  });

  it("keeps a relation that arrives already resolved instead of deleting it", async () => {
    const { fetch, calls } = routerFetch({
      byIds: () => [record("a1", { name: "Ann" })],
    });
    const content: Record<string, unknown> = { author: { id: "a1" } };
    await resolveRelationContent(
      config,
      [{ type: "featured", content }],
      schemas,
      "en",
      { fetch, workspaceId: "ws1" },
    );

    expect(
      content.author,
      "the block data route hands back content that has already been through here once",
    ).toEqual(record("a1", { name: "Ann" }));
    const byIdsCall = calls.find((c) => c.query === DELIVERY_RECORDS_BY_IDS_QUERY);
    expect(byIdsCall?.variables.ids).toEqual(["a1"]);
  });

  it("leaves a resolved relation alone when its record can no longer be read", async () => {
    const { fetch } = routerFetch({ byIds: () => [] });
    const content: Record<string, unknown> = { author: { id: "a1" } };
    await resolveRelationContent(
      config,
      [{ type: "featured", content }],
      schemas,
      "en",
      { fetch, workspaceId: "ws1" },
    );

    expect(content.author).toEqual({ id: "a1" });
  });

  it("resolves a single picked id to one record, removing it when dangling", async () => {
    const { fetch } = routerFetch({
      byIds: () => [record("a1", { name: "Ann" })],
    });
    const found: Record<string, unknown> = { author: "a1" };
    const dangling: Record<string, unknown> = { author: "gone" };
    await resolveRelationContent(
      config,
      [
        { type: "featured", content: found },
        { type: "featured", content: dangling },
      ],
      schemas,
      "en",
      { fetch, workspaceId: "ws1" },
    );
    expect(found.author).toMatchObject({ id: "a1", data: { name: "Ann" } });
    expect(dangling).not.toHaveProperty("author");
  });

  it("binds a mode:all field to the model's records with one fetch per distinct source", async () => {
    const { fetch, calls } = routerFetch({
      records: () => [record("t1", { quote: "Great" })],
    });
    const first: Record<string, unknown> = { heading: "Hi" };
    const second: Record<string, unknown> = {};
    await resolveRelationContent(
      config,
      [
        { type: "testimonials", content: first },
        { type: "testimonials", content: second },
      ],
      schemas,
      "en",
      { fetch, workspaceId: "ws1" },
    );
    expect(first.items).toHaveLength(1);
    expect(second.items).toHaveLength(1);
    expect(
      calls.filter((c) => c.query.includes("PublicModelRecords")),
    ).toHaveLength(1);
  });

  it("degrades on fetch failure: lists become empty, singles disappear", async () => {
    const fetch: FetchLike = async () => {
      throw new Error("network down");
    };
    const content: Record<string, unknown> = { pick: ["a"], author: "a1" };
    const collection: Record<string, unknown> = {};
    await resolveRelationContent(
      config,
      [
        { type: "featured", content },
        { type: "testimonials", content: collection },
      ],
      schemas,
      "en",
      { fetch, workspaceId: "ws1" },
    );
    expect(content.pick).toEqual([]);
    expect(content).not.toHaveProperty("author");
    expect(collection.items).toEqual([]);
  });

  it("normalizeBlockContent coerces raw editor values to safe shapes", () => {
    const schema = {
      items: fields.relation({ model: "faq-item", mode: "all" }),
      pick: fields.relation({ model: "testimonial", multiple: true }),
      author: fields.relation({ model: "author" }),
    };
    const resolved = record("a1", { name: "Ann" });
    const content: Record<string, unknown> = {
      items: "",
      pick: ["raw-id", resolved],
      author: "raw-id",
      heading: "Untouched",
    };
    normalizeBlockContent(content, schema);
    expect(content.items).toEqual([]);
    expect(content.pick).toEqual([resolved]);
    expect(content).not.toHaveProperty("author");
    expect(content.heading).toBe("Untouched");

    const kept: Record<string, unknown> = { author: resolved };
    normalizeBlockContent(kept, schema);
    expect(kept.author).toBe(resolved);
  });

  it("normalizeBlockContent falls back to server-resolved values when raw content clobbers them", () => {
    const schema = {
      items: fields.relation({ model: "faq-item", mode: "all" }),
      author: fields.relation({ model: "author" }),
    };
    const faq = record("f1", { question: "Q" });
    const ann = record("a1", { name: "Ann" });
    const resolved = { items: [faq], author: ann };

    const clobbered: Record<string, unknown> = {
      items: [{ question: "stale repeater row" }],
      author: "raw-id",
    };
    normalizeBlockContent(clobbered, schema, resolved);
    expect(clobbered.items).toEqual([faq]);
    expect(clobbered.author).toBe(ann);

    const cleared: Record<string, unknown> = { items: [], author: null };
    normalizeBlockContent(cleared, schema, resolved);
    expect(cleared.items).toEqual([]);
    expect(cleared).not.toHaveProperty("author");
  });

  it("reads both kinds of relation without asking for the workspace id", async () => {
    const { fetch, calls } = routerFetch({
      byIds: () => [record("a1", { name: "Ada" })],
      records: () => [record("p1", { title: "Post" })],
    });

    await resolveRelationContent(
      { ...config, workspaceSlug: "ws-per-render" },
      [
        { type: "hero", content: { author: "a1" } },
        { type: "list", content: {} },
      ],
      {
        hero: { author: fields.relation({ model: "author" }) },
        list: { posts: fields.relation({ model: "post", mode: "all" }) },
      },
      "en",
      { fetch },
    );

    expect(calls.map(({ query }) => query.match(/query (\w+)/)?.[1]).sort()).toEqual(
      ["PublicModelRecords", "PublicRecordsByIds"],
    );
    for (const { query, variables } of calls) {
      expect(query).not.toContain("workspaceId");
      expect(variables).not.toHaveProperty("workspaceId");
    }
  });

  it("does not touch the network when no block declares a relation", async () => {
    const { fetch, calls } = routerFetch({});
    await resolveRelationContent(
      config,
      [{ type: "plain", content: { heading: "Hi" } }],
      { plain: { heading: fields.text() } },
      "en",
      { fetch, workspaceId: "ws1" },
    );
    expect(calls).toHaveLength(0);
  });
});

describe("fields nested in a repeater", () => {
  const schemas: BlockSchemaMap = {
    "site-header": {
      navCategories: fields.repeater({
        label: "Nav",
        itemSchema: {
          label: fields.text(),
          category: fields.relation({ model: "category" }),
        },
      }),
    },
  };

  it("resolves a relation declared inside a repeater row", async () => {
    const { fetch, calls } = routerFetch({
      byIds: () => [record("c1", { name: "Pumps" })],
    });
    const content: Record<string, unknown> = {
      navCategories: [{ label: "Pumps", category: "c1" }],
    };

    await resolveRelationContent(
      config,
      [{ type: "site-header", content }],
      schemas,
      "en",
      { fetch, workspaceId: "ws1" },
    );

    expect(calls).toHaveLength(1);
    expect(content.navCategories).toEqual([
      { label: "Pumps", category: record("c1", { name: "Pumps" }) },
    ]);
  });

  it("resolves a relation declared two repeater levels down", async () => {
    const { fetch, calls } = routerFetch({
      byIds: () => [record("c1", { name: "Pumps" })],
    });
    const nested: BlockSchemaMap = {
      "mega-menu": {
        columns: fields.repeater({
          label: "Columns",
          itemSchema: {
            heading: fields.text(),
            links: fields.repeater({
              label: "Links",
              itemSchema: {
                label: fields.text(),
                category: fields.relation({ model: "category" }),
              },
            }),
          },
        }),
      },
    };
    const content: Record<string, unknown> = {
      columns: [
        { heading: "Shop", links: [{ label: "Pumps", category: "c1" }] },
      ],
    };

    await resolveRelationContent(
      config,
      [{ type: "mega-menu", content }],
      nested,
      "en",
      { fetch, workspaceId: "ws1" },
    );

    expect(calls).toHaveLength(1);
    expect(content.columns).toEqual([
      {
        heading: "Shop",
        links: [{ label: "Pumps", category: record("c1", { name: "Pumps" }) }],
      },
    ]);
  });

  it("copies rows instead of writing through to the stored content", async () => {
    const { fetch } = routerFetch({
      byIds: () => [record("c1", { name: "Pumps" })],
    });
    const storedRow = { label: "Pumps", category: "c1" };
    const content: Record<string, unknown> = { navCategories: [storedRow] };

    await resolveRelationContent(
      config,
      [{ type: "site-header", content }],
      schemas,
      "en",
      { fetch, workspaceId: "ws1" },
    );

    expect(storedRow.category).toBe("c1");
  });

  it("normalizes a repeater-nested relation against the resolved fallback", () => {
    const cat = record("c1", { name: "Pumps" });
    const content: Record<string, unknown> = {
      navCategories: [{ category: "c1" }],
    };
    normalizeBlockContent(content, schemas["site-header"]!, {
      navCategories: [{ category: cat }],
    });
    expect(content.navCategories).toEqual([{ category: cat }]);
  });

  it("drops an unresolvable repeater-nested relation rather than leaving an id", () => {
    const content: Record<string, unknown> = {
      navCategories: [{ label: "Pumps", category: "c1" }],
    };
    normalizeBlockContent(content, schemas["site-header"]!);
    expect(content.navCategories).toEqual([{ label: "Pumps" }]);
  });
});

describe("fields nested in an object", () => {
  const schemas: BlockSchemaMap = {
    feature: {
      media: fields.object({
        label: "Media",
        itemSchema: {
          caption: fields.text(),
          category: fields.relation({ model: "category" }),
        },
      }),
    },
  };

  it("resolves a relation declared inside an object field", async () => {
    const { fetch, calls } = routerFetch({
      byIds: () => [record("c1", { name: "Pumps" })],
    });
    const content: Record<string, unknown> = {
      media: { caption: "Pumps", category: "c1" },
    };

    await resolveRelationContent(
      config,
      [{ type: "feature", content }],
      schemas,
      "en",
      { fetch, workspaceId: "ws1" },
    );

    expect(calls).toHaveLength(1);
    expect(content.media).toEqual({
      caption: "Pumps",
      category: record("c1", { name: "Pumps" }),
    });
  });

  it("resolves a relation in an object inside a repeater row", async () => {
    const { fetch } = routerFetch({
      byIds: () => [record("c1", { name: "Pumps" })],
    });
    const nested: BlockSchemaMap = {
      cards: {
        items: fields.repeater({
          label: "Items",
          itemSchema: {
            link: fields.object({
              itemSchema: { category: fields.relation({ model: "category" }) },
            }),
          },
        }),
      },
    };
    const content: Record<string, unknown> = {
      items: [{ link: { category: "c1" } }],
    };

    await resolveRelationContent(
      config,
      [{ type: "cards", content }],
      nested,
      "en",
      { fetch, workspaceId: "ws1" },
    );

    expect(content.items).toEqual([
      { link: { category: record("c1", { name: "Pumps" }) } },
    ]);
  });

  it("copies the object instead of writing through to the stored content", async () => {
    const { fetch } = routerFetch({
      byIds: () => [record("c1", { name: "Pumps" })],
    });
    const stored = { caption: "Pumps", category: "c1" };
    const content: Record<string, unknown> = { media: stored };

    await resolveRelationContent(
      config,
      [{ type: "feature", content }],
      schemas,
      "en",
      { fetch, workspaceId: "ws1" },
    );

    expect(stored.category).toBe("c1");
  });

  it("leaves an object value that is not a record untouched", () => {
    const content: Record<string, unknown> = { media: "legacy" };
    normalizeBlockContent(content, schemas.feature!);
    expect(content.media).toBe("legacy");
  });

  it("reaches a page selector declared inside an object field", () => {
    const schema = {
      cta: fields.object({
        itemSchema: { target: fields.pageSelector({ multiple: false }) },
      }),
    };
    const content: Record<string, unknown> = {
      cta: { target: [{ slug: "about", displayName: {} }] },
    };
    normalizeBlockContent(content, schema);
    expect(content.cta).toEqual({
      target: { slug: "about", displayName: {} },
    });
  });
});

describe("pageSelector normalization", () => {
  const single = { parentPage: fields.pageSelector({ multiple: false }) };
  const many = { pages: fields.pageSelector() };

  it("unwraps the stored one-element list when the field is single", () => {
    const content: Record<string, unknown> = {
      parentPage: [{ slug: "blog", displayName: { en: "Blog" } }],
    };
    normalizeBlockContent(content, single);
    expect(content.parentPage).toEqual({
      slug: "blog",
      displayName: { en: "Blog" },
    });
  });

  it("drops a single page selector that holds nothing", () => {
    const content: Record<string, unknown> = { parentPage: [] };
    normalizeBlockContent(content, single);
    expect(content).not.toHaveProperty("parentPage");
  });

  it("keeps a list for the default multiple selector, mixed shapes and all", () => {
    const content: Record<string, unknown> = {
      pages: ["a", { slug: "b", displayName: { en: "B" } }, "", null],
    };
    normalizeBlockContent(content, many);
    expect(content.pages).toEqual([
      { slug: "a", displayName: {} },
      { slug: "b", displayName: { en: "B" } },
    ]);
  });

  it("reads the legacy bare-slug shape as a page reference", () => {
    const content: Record<string, unknown> = { parentPage: ["blog"] };
    normalizeBlockContent(content, single);
    expect(content.parentPage).toEqual({ slug: "blog", displayName: {} });
  });

  it("is idempotent, so a second render does not re-wrap", () => {
    const content: Record<string, unknown> = { parentPage: ["blog"] };
    normalizeBlockContent(content, single);
    normalizeBlockContent(content, single);
    expect(content.parentPage).toEqual({ slug: "blog", displayName: {} });
  });

  it("leaves an untouched selector absent rather than inventing a value", () => {
    const content: Record<string, unknown> = {};
    normalizeBlockContent(content, single);
    normalizeBlockContent(content, many);
    expect(content).toEqual({});
  });

  it("reaches a page selector declared inside a repeater row", () => {
    const schema = {
      links: fields.repeater({
        label: "Links",
        itemSchema: { target: fields.pageSelector({ multiple: false }) },
      }),
    };
    const content: Record<string, unknown> = {
      links: [{ target: [{ slug: "about", displayName: {} }] }],
    };
    normalizeBlockContent(content, schema);
    expect(content.links).toEqual([
      { target: { slug: "about", displayName: {} } },
    ]);
  });
});

describe("fields the editor stores outside content", () => {
  const schema = {
    heading: fields.text(),
    picks: fields.pageSelector({ tab: "style" }),
    target: fields.pageSelector({ multiple: false, tab: "advanced" }),
  };

  it("leaves a style-tab selector in the content bucket alone", () => {
    const content: Record<string, unknown> = { picks: "stale" };
    normalizeBlockContent(content, schema);
    expect(content.picks).toBe("stale");
  });

  it("does not coerce an advanced-tab selector inside content", () => {
    const content: Record<string, unknown> = { target: ["stale"] };
    normalizeBlockContent(content, schema);
    expect(content.target).toEqual(["stale"]);
  });

  it("does not fetch for a relation declared on the advanced tab", async () => {
    const { fetch, calls } = routerFetch({ records: () => [] });
    const content: Record<string, unknown> = {};
    await resolveRelationContent(
      config,
      [{ type: "promo", content }],
      {
        promo: {
          items: fields.relation({
            model: "testimonial",
            mode: "all",
            tab: "advanced",
          }),
        },
      },
      "en",
      { fetch, workspaceId: "ws1" },
    );
    expect(calls).toHaveLength(0);
    expect(content).toEqual({});
  });
});

describe("a cleared multiple page selector", () => {
  it("normalizes null to an empty list rather than leaving it raw", () => {
    const content: Record<string, unknown> = { pages: null };
    normalizeBlockContent(content, { pages: fields.pageSelector() });
    expect(content.pages).toEqual([]);
  });
});
