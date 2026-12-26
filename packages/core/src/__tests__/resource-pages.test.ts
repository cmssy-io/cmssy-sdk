import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient, type FetchLike } from "../index";

const asksLanguage = (query: string) =>
  /siteConfig \{ defaultLanguage \}/.test(query);

interface Call {
  query: string;
  variables: Record<string, unknown>;
  headers: Record<string, string>;
  cache?: RequestCache;
}

function row(id: string) {
  return {
    id,
    pageType: "doc",
    slug: "/" + id,
    fullSlug: "/" + id,
    displayName: { en: "Page " + id, pl: "Strona " + id },
    seoTitle: null,
    seoDescription: { en: "Description " + id },
    publishedAt: null,
    customFields: [{ fieldKey: "featured", value: true }],
  };
}

function batch(
  ids: string[],
  total = ids.length,
  nextCursor: string | null = null,
) {
  return { items: ids.map(row), total, hasMore: !!nextCursor, nextCursor };
}

function client(
  page: (call: Call) => unknown,
  options: { devToken?: string } = {},
) {
  const calls: Call[] = [];
  const fetch: FetchLike = async (_url, init) => {
    const call: Call = {
      ...JSON.parse(init.body),
      headers: init.headers,
      cache: (init as RequestInit).cache,
    };
    calls.push(call);
    const data = {
      ...(asksLanguage(call.query)
        ? { siteConfig: { defaultLanguage: "en" } }
        : {}),
      page: page(call),
    };
    return Response.json({ data: { public: data } });
  };
  return {
    calls,
    cms: createClient<Record<string, never>, { doc: { featured: boolean } }>({
      org: "acme",
      workspaceSlug: "knowledge",
      draftSecret: "local",
      fetch,
      ...options,
    }),
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("page windows", () => {
  it("keeps the transport that started the walk on a shorter final read", async () => {
    const calls: string[] = [];
    const transport =
      (id: string): FetchLike =>
      async (_url, init) => {
        const { query, variables } = JSON.parse(init.body);
        if (!query.includes("byType("))
          return Response.json({
            data: {
              public: {
                siteConfig: { workspaceId: id, defaultLanguage: "en" },
              },
            },
          });
        calls.push([id, variables.limit].join("/"));
        return Response.json({
          data: {
            public: {
              page: {
                byType: variables.offset
                  ? batch(["c"])
                  : batch(["a", "b"], 3, "next"),
              },
            },
          },
        });
      };
    vi.stubGlobal("fetch", transport("a"));
    const cms = createClient({ org: "acme", workspaceSlug: "knowledge" });
    const ids = [];
    for await (const row of cms.pages.iterate({
      type: "doc",
      limit: 2,
      maxItems: 3,
    })) {
      ids.push(row.id);
      if (ids.length === 2) {
        vi.stubGlobal("fetch", transport("b"));
        await cms.site.settings();
      }
    }
    expect(ids).toEqual(["a", "b", "c"]);
    expect(calls).toEqual(["a/2", "a/1"]);
  });

  it.each(["cursor", "offset"] as const)(
    "caps a %s walk independently of total",
    async (pagination) => {
      const limits: number[] = [];
      const { cms } = client(({ variables }) => {
        const start = Number(variables.after ?? variables.offset ?? 0);
        const size = Number(variables.limit);
        limits.push(size);
        if (limits.length > 3) throw new Error("unexpected fourth request");
        return {
          byType: batch(
            Array.from({ length: size }, (_, i) => String(start + i)),
            1,
            String(start + size),
          ),
        };
      });
      const ids: string[] = [];
      for await (const item of cms.pages.iterate({
        type: "doc",
        pagination,
        limit: 50,
        maxItems: 120,
      }))
        ids.push(item.id);
      expect(limits).toEqual([50, 50, 20]);
      expect(ids).toEqual(Array.from({ length: 120 }, (_, i) => String(i)));
    },
  );

  it("preserves scalar validation in both page entry points", async () => {
    const { cms, calls } = client(() => ({ byType: batch([]) }));
    const options = { type: "doc" as const, filter: { featured: undefined } };
    await expect(cms.pages.list(options)).rejects.toThrow(/scalar page filter/);
    await expect(cms.pages.iterate(options).next()).rejects.toThrow(
      /scalar page filter/,
    );
    expect(calls).toHaveLength(0);
  });

  it.each([0, -1, 0.1, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1])(
    "rejects maxItems %s before I/O",
    async (maxItems) => {
      const { cms, calls } = client(() => ({ byType: batch([]) }));
      await expect(
        cms.pages.iterate({ parent: "/", maxItems }).next(),
      ).rejects.toThrow(/maxItems/);
      expect(calls).toHaveLength(0);
    },
  );

  it("uses the opaque cursor for typed, localized lists and reuses the query on next", async () => {
    const { cms, calls } = client(({ variables }) => ({
      byType:
        variables.after === "opaque"
          ? batch(["b"], 2)
          : batch(["a"], 2, "opaque"),
    }));
    const first = await cms.pages.list({
      type: "doc",
      pagination: "cursor",
      locale: "pl",
      filter: { featured: true },
      limit: 1,
    });
    expect(first.nextCursor).toBe("opaque");
    const second = await first.next();
    expect(second?.items[0]?.displayName).toBe("Strona b");
    expect(await second?.next()).toBeNull();
    const reads = calls.filter((c) => c.query.includes("byType("));
    expect(reads).toHaveLength(2);
    expect(reads[1]?.query).toContain("nextCursor");
    expect(reads[1]?.variables).toMatchObject({
      locale: "pl",
      pageType: "doc",
      after: "opaque",
      limit: 1,
      customFieldFilters: [{ fieldKey: "featured", value: true }],
    });
    expect(reads[1]?.variables).not.toHaveProperty("offset");
  });

  it("reads by offset without cursor fields and opts into cursors with after", async () => {
    const { cms, calls } = client(({ variables }) => ({
      byType:
        variables.offset === 0
          ? { items: [row("a")], total: 2, hasMore: true }
          : batch(["b"], 2),
    }));
    const first = await cms.pages.list({ parent: "/docs", limit: 1 });
    expect((await first.next())?.items[0]?.id).toBe("b");
    const legacy = calls.filter((c) => c.query.includes("byType("));
    expect(legacy.map((c) => c.variables.offset)).toEqual([0, 1]);
    expect(legacy.some((c) => /nextCursor|\$after/.test(c.query))).toBe(false);
    const current = await cms.pages.list({ parent: "/docs", after: "resume" });
    expect(current.items[0]?.id).toBe("b");
    expect(calls.at(-1)?.variables.after).toBe("resume");
  });

  it("refuses ambiguous windows and missing or cyclic continuations", async () => {
    const { cms } = client(({ variables }) => ({
      byType: batch(["a"], 3, variables.after === "one" ? "two" : "one"),
    }));
    await expect(
      // @ts-expect-error a window has a single starting point
      cms.pages.list({
        parent: "/docs",
        offset: 1,
        after: "one",
      }),
    ).rejects.toThrow(/offset/);
    const read = async () => {
      const ids: string[] = [];
      for await (const item of cms.pages.iterate({
        parent: "/docs",
        pagination: "cursor",
      })) {
        ids.push(item.id);
        if (ids.length > 4) throw new Error("pagination never ended");
      }
    };
    await expect(read()).rejects.toMatchObject({ code: "PAGINATION_ERROR" });
    const broken = client(() => ({
      byType: { items: [row("a")], total: 2, hasMore: true },
    }));
    await expect(
      broken.cms.pages.list({ parent: "/", pagination: "cursor" }),
    ).rejects.toMatchObject({ code: "PAGINATION_ERROR" });
  });
});

describe("navigation", () => {
  it("batches sibling reads, follows cursors, and preserves editorial order, locale and raw translations", async () => {
    const { cms, calls } = client(({ variables }) => {
      if (variables.parentSlug === "/docs")
        return {
          byType: variables.after ? batch(["b"], 2) : batch(["z"], 2, "second"),
        };
      return { byType: batch(["z/leaf"]), branch1: batch(["b/leaf"]) };
    });
    const nodes = await cms
      .with({ preview: true, locale: "pl" })
      .pages.tree({ parent: "/docs", type: "doc", depth: 2 });
    const featured: boolean | undefined = nodes[0]?.fields.featured;
    expect(featured).toBe(true);
    expect(nodes.map((n) => [n.id, n.children.map((c) => c.id)])).toEqual([
      ["z", ["z/leaf"]],
      ["b", ["b/leaf"]],
    ]);
    expect(nodes[1]?.children[0]).toMatchObject({
      displayName: "Strona b/leaf",
      seoDescription: "Description b/leaf",
      translations: { displayName: { en: "Page b/leaf", pl: "Strona b/leaf" } },
      children: [],
    });
    const reads = calls.filter((c) => c.query.includes("byType("));
    expect(reads).toHaveLength(3);
    expect(reads.at(-1)?.variables).toMatchObject({
      parentSlug: "/z",
      parentSlug1: "/b",
    });
    for (const read of reads) {
      expect(read.variables).toMatchObject({
        locale: "pl",
        pageType: "doc",
        includeDrafts: true,
        previewSecret: "local",
        sortBy: "order_asc",
      });
      expect(read.cache).toBe("no-store");
    }
    expect(calls).toHaveLength(reads.length);
  });

  it("checks a paginated legacy prefix twice, caps each request and omits cursor fields", async () => {
    const { cms, calls } = client(({ variables }) => {
      const offset = Number(variables.offset);
      const n = Number(variables.limit);
      return {
        byType: {
          items: Array.from({ length: n }, (_, i) => row(String(offset + i))),
          total: 100,
          hasMore: true,
        },
      };
    });
    const nodes = await cms.pages.tree({
      parent: "/",
      limit: 75,
      pagination: "offset",
    });
    expect(nodes.at(-1)?.id).toBe("74");
    const reads = calls.filter((c) => c.query.includes("byType("));
    expect(reads.map((c) => [c.variables.offset, c.variables.limit])).toEqual([
      [0, 50],
      [50, 25],
      [0, 50],
      [50, 25],
    ]);
    expect(reads.some((c) => c.query.includes("nextCursor"))).toBe(false);
  });

  it("rejects a shifted offset scan even if totals and individual IDs are valid", async () => {
    let n = 0;
    const { cms } = client(({ variables }) => {
      const first = variables.offset === 0;
      if (first) n++;
      return {
        byType: first
          ? batch([n === 1 ? "a" : "b"], 2, "more")
          : batch(["c"], 2),
      };
    });
    await expect(
      cms.pages.tree({ parent: "/docs", pagination: "offset" }),
    ).rejects.toMatchObject({ code: "PAGINATION_ERROR" });
  });

  it.each([
    ["repeated ID", { ...row("a"), fullSlug: "/other" }, 2],
    ["repeated route", { ...row("b"), fullSlug: "/a" }, 2],
    ["parent cycle", row("docs"), 2],
    ["changed total", row("b"), 3],
  ] as const)("refuses a partial tree on %s", async (_reason, item, total) => {
    const { cms } = client(({ variables }) => ({
      byType: variables.after
        ? { ...batch([], total), items: [item] }
        : batch(["a"], 2, "next"),
    }));
    await expect(cms.pages.tree({ parent: "/docs" })).rejects.toMatchObject({
      code: "PAGINATION_ERROR",
    });
  });

  it("enforces depth and node limits before issuing unbounded reads", async () => {
    const { cms, calls } = client(() => ({
      byType: batch(["a"], 500, "next"),
    }));
    await expect(cms.pages.tree({ parent: "/docs", depth: 9 })).rejects.toThrow(
      /depth/,
    );
    await expect(
      cms.pages.tree({ parent: "/docs", maxNodes: 0 }),
    ).rejects.toThrow(/maxNodes/);
    expect(calls).toEqual([]);
    await expect(
      cms.pages.tree({ parent: "/docs", maxNodes: 2 }),
    ).rejects.toMatchObject({ code: "PAGINATION_ERROR" });
    expect(calls.filter((c) => c.query.includes("byType("))).toHaveLength(1);
  });
});

describe.each(["offset", "cursor"] as const)(
  "the site's default language in a walk by %s",
  (pagination) => {
    const texts = {
      displayName: { de: "Titel", pl: "Tytuł" },
      seoTitle: { pl: "Tytuł SEO", de: "SEO-Titel" },
      seoDescription: { pl: "Opis", en: "Description" },
    };
    const polish = { displayName: "Tytuł", seoTitle: "Tytuł SEO" };
    const german = { displayName: "Titel", seoTitle: "SEO-Titel" };
    const english = { seoDescription: "Description" };
    const window = {
      parent: "/docs",
      locale: "fr",
      ...(pagination === "cursor" ? { pagination } : { pagination }),
    };

    function site(page: (variables: Record<string, unknown>) => unknown) {
      const answers: { languages: (string | null)[] } = { languages: ["pl"] };
      const fetch: FetchLike = async (_url, init) => {
        const { query, variables } = JSON.parse(init.body);
        const { languages } = answers;
        const language = languages.length > 1 ? languages.shift() : languages[0];
        const siteConfig = language ? { defaultLanguage: language } : null;
        return Response.json({
          data: {
            public: {
              ...(asksLanguage(query) ? { siteConfig } : {}),
              page: page(variables),
            },
          },
        });
      };
      const cms = createClient({
        org: "acme",
        workspaceSlug: "knowledge",
        fetch,
      });
      return { cms, answers };
    }
    const titled = (ids: string[], total = ids.length, more = false) => ({
      items: ids.map((id) => ({ ...row(id), ...texts })),
      total,
      hasMore: more,
      nextCursor: more ? String(Number(ids.at(-1)) + 1) : null,
    });
    const numbered = (total: number) => (variables: Record<string, unknown>) => {
      const start = Number(variables.after ?? variables.offset ?? 0);
      const end = Math.min(total, start + Number(variables.limit));
      const ids = Array.from({ length: end - start }, (_, i) =>
        String(start + i),
      );
      return { byType: titled(ids, total, end < total) };
    };

    it("titles a list through the language its response names, else English", async () => {
      const { cms, answers } = site(() => ({ byType: titled(["a"]) }));
      const first = async () => (await cms.pages.list(window)).items[0];
      expect(await first()).toMatchObject(polish);
      answers.languages = ["de"];
      expect(await first()).toMatchObject(german);
      answers.languages = [null];
      expect(await first()).toMatchObject(english);
    });

    it.each([
      ["names one", ["pl", "de", "de"], polish],
      ["names none", [null, "pl", "pl"], english],
    ] as const)(
      "keeps the language of the first window on next when it %s",
      async (_case, languages, expected) => {
        const { cms, answers } = site(numbered(3));
        answers.languages = [...languages];
        const first = await cms.pages.list({ ...window, limit: 1 });
        const second = await first.next();
        const third = await second?.next();
        expect(first.items[0]).toMatchObject({ id: "0", ...expected });
        expect(second?.items[0]).toMatchObject({ id: "1", ...expected });
        expect(third?.items[0]).toMatchObject({ id: "2", ...expected });
      },
    );

    it("keeps one language through an iteration and its shorter final read, and reads it again for the next one", async () => {
      const { cms, answers } = site(numbered(9));
      const names = async () => {
        const found: string[] = [];
        for await (const item of cms.pages.iterate({
          ...window,
          limit: 2,
          maxItems: 5,
        }))
          found.push(item.displayName);
        return found;
      };
      answers.languages = ["pl", "de", "de", "de"];
      expect(await names()).toEqual(Array(5).fill("Tytuł"));
      expect(await names()).toEqual(Array(5).fill("Titel"));
    });

    it("titles a tree through the language its response names, else English", async () => {
      const { cms, answers } = site(() => ({ byType: titled(["a"]) }));
      const first = async () => (await cms.pages.tree(window))[0];
      expect(await first()).toMatchObject(polish);
      answers.languages = ["de"];
      expect(await first()).toMatchObject(german);
      answers.languages = [null];
      expect(await first()).toMatchObject(english);
    });

    it.each([
      ["one child", ["a"], ["pl", "de"], polish],
      ["siblings read in a batch", ["a", "b"], ["pl", "de"], polish],
      ["no site config at first", ["a", "b"], [null, "pl"], english],
    ] as const)(
      "titles a whole tree through its first response: %s",
      async (_case, roots, languages, expected) => {
        const { cms, answers } = site(({ parentSlug, parentSlug1 }) =>
          parentSlug === "/docs"
            ? { byType: titled([...roots]) }
            : {
                byType: titled([String(parentSlug).slice(1) + "/leaf"]),
                ...(parentSlug1
                  ? { branch1: titled([String(parentSlug1).slice(1) + "/leaf"]) }
                  : {}),
              },
        );
        answers.languages = [...languages];
        const nodes = await cms.pages.tree({ ...window, depth: 2 });
        expect(nodes.map((node) => node.id)).toEqual(roots);
        for (const node of nodes) {
          expect(node).toMatchObject(expected);
          expect(node.children[0]).toMatchObject({
            id: node.id + "/leaf",
            ...expected,
          });
        }
      },
    );
  },
);

describe("preview by ID", () => {
  const page = {
    id: "p",
    slug: "/home",
    publishedBlocks: [{ id: "live" }],
    blocks: [{ id: "draft" }],
  };
  it("uses draft blocks without caching or changing the published document", async () => {
    const { cms, calls } = client(() => ({ getById: page }));
    const draft = cms.with({ preview: true });
    const results = await Promise.all([
      draft.pages.getById("p"),
      draft.pages.getById("p"),
      cms.pages.getById("p"),
    ]);
    expect(results.map((r) => r?.blocks[0]?.id)).toEqual([
      "draft",
      "draft",
      "live",
    ]);
    expect(calls).toHaveLength(3);
    expect(
      calls
        .filter((c) => c.cache === "no-store")
        .map((c) => c.variables.previewSecret),
    ).toEqual(["local", "local"]);
    expect(calls.at(-1)?.query).not.toMatch(/previewSecret|devPreview/);
  });
  it("authenticates development overlays by ID and honors the server's fallback", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { cms, calls } = client(
      ({ variables }) => ({
        getById: { ...page, devPreviewApplied: variables.pageId === "p" },
      }),
      { devToken: "cs_dev" },
    );
    expect((await cms.pages.getById("p"))?.blocks[0]?.id).toBe("draft");
    expect((await cms.pages.getById("refused"))?.blocks[0]?.id).toBe("live");
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.query).toContain("getById(");
      expect(call.variables.devPreview).toBe(true);
      expect(call.headers).toMatchObject({ authorization: "Bearer cs_dev" });
      expect(call.headers).not.toHaveProperty("x-workspace-id");
      expect(call.cache).toBe("no-store");
    }
  });
});
