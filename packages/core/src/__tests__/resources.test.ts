import { describe, expect, it, vi } from "vitest";
import {
  createClient,
  isCmssyError,
  typedOperation,
  type Client,
  type FetchLike,
} from "../index";
import type { RequestOptions } from "../data/delivery-runtime";

type Cart = Client["commerce"]["cart"];

interface Models {
  article: {
    data: { title: string; author?: string };
    filter: { title?: string };
    sort: "title";
    relations: { author: "person" };
  };
  person: {
    data: { name: string };
    filter: { name?: string };
    sort: "name";
    relations: Record<never, never>;
  };
}

const config = { org: "acme", workspaceSlug: "blog" };
const scoped =
  "query Scoped($workspaceId:String!,$offset:Int){public{model{definitions(workspaceId:$workspaceId,offset:$offset){slug}}}}";
function fixture() {
  const calls: Array<{
    url: string;
    query: string;
    variables: Record<string, unknown>;
  }> = [];
  const fetch: FetchLike = async (url, init) => {
    const { query, variables } = JSON.parse(init.body);
    calls.push({ url, query, variables });
    const id = variables.after ? "2" : "1";
    const item = { id, modelId: "posts", data: { title: variables.locale } };
    const records = {
      items: [item],
      total: 2,
      hasMore: id === "1",
      nextCursor: id === "1" ? "after1" : null,
    };
    const byType = {
      items: [
        {
          id,
          displayName: { pl: "Tytuł", en: "Title" },
          customFields: [{ fieldKey: "featured", value: true }],
        },
      ],
      hasMore: false,
      total: 1,
    };
    const data = {
      public: {
        siteConfig: {
          workspaceId: "demo",
          defaultLanguage: "en",
          enabledLanguages: ["en", "pl"],
        },
        page: { byType },
        model: {
          records,
          recordsByIds: [item],
          definitions: [{ id: "posts", slug: "article" }],
        },
      },
    };
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  return {
    calls,
    cms: createClient<Models>({ ...config, fetch, locale: "en" }),
  };
}

describe("delivery client", () => {
  it("uses explicit translation modes across reads and cursor continuations only on opt-in", async () => {
    const { cms, calls } = fixture();
    await cms.records.list("article");
    const raw = await cms.records.list("article", { translations: "raw", populate: ["author"] });
    await raw.next();
    await cms.records.findOne("article", { translations: "localized", populate: ["author"] });
    await cms.records.get("article", "1", { translations: "raw" });
    const reads = calls.filter(c => /\brecords(ByIds)?\(/.test(c.query));
    expect(reads.map(c => c.variables.translations)).toEqual([undefined, "RAW", "RAW", "LOCALIZED", "RAW"]);
    expect(reads[0]?.query).not.toContain("translations:");
    for (const {query} of reads.slice(1)) expect(query).toMatch(/translations:\s*\$translations/);
  });

  it("resolves form slugs explicitly and returns field errors on the single submission", async () => {
    const slug = "a".repeat(24);
    const calls: Array<{query: string; variables: Record<string, unknown>}> = [];
    const fieldErrors = [{ fieldId: "f", name: "email", code: "REQUIRED", message: "Required" }];
    const fetch: FetchLike = async (_, init) => {
      const { query, variables } = JSON.parse(init.body);
      calls.push({ query, variables });
      const form = query.includes("getBySlug")
        ? { getBySlug: { id: "resolved", slug } }
        : { submit: { success: false, fieldErrors } };
      return Response.json({ data: { public: { form } } });
    };
    const { forms } = createClient({ ...config, fetch });
    expect((await forms.get({ slug }))?.id).toBe("resolved");
    const submitted = await forms.submit({ slug }, { email: "" });
    expect(submitted.fieldErrors).toEqual(fieldErrors);
    expect(calls.map(c => c.variables)).toEqual([
      { slug }, { slug }, { formId: "resolved", input: { data: { email: "" } } },
    ]);
    expect(calls[2]?.query).toContain("fieldErrors");
  });

  it("does not submit an unpublished or unknown form slug", async () => {
    const fetch = vi.fn(async () => Response.json({ data: { public: { form: { getBySlug: null } } } }));
    const { forms } = createClient({ ...config, fetch });
    await expect(forms.submit({ slug: "missing" }, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("shares only compatible cold public lookups and clears a failed lookup", async () => {
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      const { variables } = JSON.parse(String(init.body));
      const data = variables.workspaceId
        ? { model: { definitions: [] } }
        : { siteConfig: { workspaceId: "demo" } };
      return Response.json({ data: { public: data } });
    });
    vi.stubGlobal("fetch", fetch);
    try {
      const cms = createClient(config);
      const read = (offset: number) =>
        cms.graphql.query(scoped, { offset }, { retry: false });
      fetch.mockRejectedValueOnce(new TypeError("offline"));
      const results = await Promise.allSettled([read(0), read(1)]);
      expect(results.map((result) => result.status)).toEqual(["rejected", "rejected"]);
      expect(fetch).toHaveBeenCalledTimes(1);
      await Promise.all([read(0), read(1)]);
      expect(fetch).toHaveBeenCalledTimes(4);
      for (const options of [
        { signal: new AbortController().signal },
        { headers: { "x-locale": "pl" } },
        { retry: "build" as const },
        { cache: "no-store" as const },
      ]) {
        fetch.mockClear();
        const other = createClient(config);
        await Promise.all([
          other.graphql.query(scoped, { offset: 0 }),
          other.graphql.query(scoped, { offset: 1 }, options),
        ]);
        expect(fetch).toHaveBeenCalledTimes(4);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("isolates pending and resolved identities when global fetch changes", async () => {
    const calls: string[] = [];
    function install(id: string) {
      vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
        const { variables } = JSON.parse(String(init.body));
        if (variables.workspaceId) calls.push(id + ":" + variables.workspaceId);
        const data = {
          public: {
            siteConfig: { workspaceId: id },
            model: { definitions: [] },
          },
        };
        return Response.json({ data });
      });
    }
    try {
      install("staging");
      const cms = createClient(config);
      const first = cms.graphql.query(scoped, { offset: 0 });
      install("production");
      await Promise.all([first, cms.graphql.query(scoped, { offset: 1 })]);
      install("other");
      await cms.with({ locale: "pl" }).graphql.query(scoped, { offset: 0 });
      expect(calls.sort()).toEqual([
        "other:other",
        "production:production",
        "staging:staging",
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("resets workspace identity when reverting to global fetch", async () => {
    const requests: string[] = [];
    function transport(id: string): FetchLike {
      return async (_, init) => {
        const { variables } = JSON.parse(init.body);
        requests.push(id + ":" + (variables.workspaceId ?? "config"));
        const data = {
          public: {
            siteConfig: { workspaceId: id },
            model: { definitions: [] },
          },
        };
        return { ok: true, status: 200, json: async () => ({ data }) };
      };
    }
    vi.stubGlobal("fetch", transport("live"));
    try {
      const cms = createClient({ ...config, fetch: transport("staging") });
      await cms.site.settings();
      await cms.with({ fetch: undefined }).graphql.query(scoped);
      await cms.with({ locale: "pl" }).graphql.query(scoped);
      expect(requests).toEqual([
        "staging:config",
        "live:config",
        "live:live",
        "staging:staging",
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a cart write is one request, with no lookup before it", async () => {
    const inputs: unknown[] = [];
    const original = vi.fn(async (_url: string, init: RequestInit) => {
      inputs.push(JSON.parse(String(init.body)).variables.input);
      return Response.json({ data: { cart: { addItem: { id: "cart" } } } });
    });
    vi.stubGlobal("fetch", original);
    try {
      const cart = createClient(config).commerce.cart;
      const result = await cart.addItem({ recordId: "p", quantity: 1 });
      expect(result).toEqual({ id: "cart" });
      expect(inputs).toEqual([{ recordId: "p", quantity: 1 }]);
      expect(original).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each<[string, (cart: Cart, options: RequestOptions) => Promise<unknown>]>([
    ["addItem", (cart, o) => cart.addItem({ recordId: "p", quantity: 1 }, o)],
    ["updateItem", (cart, o) => cart.updateItem("line", { quantity: 1 }, o)],
    ["removeItem", (cart, o) => cart.removeItem("line", o)],
    [
      "checkout",
      (cart, o) => cart.checkout({ customerEmail: "buyer@example.test" }, o),
    ],
    [
      "checkout that may wait for stock",
      (cart, o) =>
        cart.checkout(
          {
            customerEmail: "buyer@example.test",
            acceptsPendingReservation: true,
          },
          o,
        ),
    ],
  ])("preserves inherited cancellation before %s", async (_name, write) => {
    const controller = new AbortController();
    controller.abort();
    class Options {
      get signal() {
        return controller.signal;
      }
    }
    const fetch = vi.fn().mockRejectedValue(new Error("unexpected request"));
    const { cart } = createClient({ ...config, fetch }).commerce;
    await expect(write(cart, new Options())).rejects.toBe(
      controller.signal.reason,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["retail", { channel: "retail" }],
    [undefined, {}],
  ])(
    "sends neither a workspace nor a channel a cart input carries (client channel %s)",
    async (channel, scope) => {
      const inputs: unknown[] = [];
      const fetch: FetchLike = async (_, init) => {
        inputs.push(JSON.parse(init.body).variables.input);
        const cart = { addItem: {}, updateItem: {}, checkout: {} };
        return Response.json({ data: { cart } });
      };
      const { cart } = createClient({ ...config, channel, fetch }).commerce;
      const carried = { workspaceId: "other", channel: "wholesale" };
      const line = { ...carried, recordId: "p", quantity: 1 };
      const patch = { ...carried, quantity: 2 };
      const order = { ...carried, customerEmail: "buyer@example.test" };
      const waiting = { ...order, acceptsPendingReservation: true as const };
      await cart.addItem(line);
      await cart.updateItem("line", patch);
      await cart.checkout(order);
      await cart.checkout(waiting);
      expect(inputs).toEqual([
        { recordId: "p", quantity: 1, ...scope },
        { itemId: "line", quantity: 2, ...scope },
        { customerEmail: "buyer@example.test", ...scope },
        {
          customerEmail: "buyer@example.test",
          acceptsPendingReservation: true,
          ...scope,
        },
      ]);
    },
  );

  it.each(["development", "production", "browser"])(
    "scopes the dev overlay to server page reads (%s)",
    async (mode) => {
      vi.stubEnv("NODE_ENV", mode === "production" ? mode : "development");
      if (mode === "browser") vi.stubGlobal("window", {});
      try {
        const calls: RequestInit[] = [];
        const fetch: FetchLike = async (_, init) => {
          calls.push(init);
          const dev = JSON.parse(init.body).variables.devPreview === true;
          const data = {
            public: {
              siteConfig: { workspaceId: "demo" },
              page: {
                get: {
                  id: "page",
                  devPreviewApplied: dev,
                  blocks: [{ id: "draft" }],
                  publishedBlocks: [{ id: "live" }],
                },
              },
            },
          };
          return { ok: true, status: 200, json: async () => ({ data }) };
        };
        const cms = createClient({ ...config, fetch, devToken: "cs_dev" });
        await cms.site.locales();
        const scoped = cms.with({ locale: "pl" });
        const page = await scoped.pages.get("/about");
        const dev = mode === "development";
        expect(page?.blocks[0]?.id).toBe(dev ? "draft" : "live");
        expect(calls).toHaveLength(2);
        expect(new Headers(calls[0]?.headers).has("authorization")).toBe(false);
        const headers = new Headers(calls[1]?.headers);
        expect(headers.get("authorization")).toBe(dev ? "Bearer cs_dev" : null);
        expect(headers.has("x-workspace-id")).toBe(false);
        if (dev) expect(calls[1]?.cache).toBe("no-store");
      } finally {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
      }
    },
  );

  it("binds a workspace and keeps locale and preview on the derived client", async () => {
    const { cms, calls } = fixture();
    const draft = cms.with({
      locale: "pl",
      preview: true,
      draftSecret: "preview",
    });
    const first = await draft.records.list("article", {
      sort: { title: "asc" },
      filter: { title: "hi" },
    });
    expect(first.items[0]?.data.title).toBe("pl");
    expect((await first.next())?.items[0]?.id).toBe("2");
    expect(
      (await cms.records.findOne("article", { filter: { title: "test" } }))
        ?.data.title,
    ).toBe("en");
    const reads = calls.filter((c) => c.query.includes("modelSlug:"));
    expect(reads.map((c) => c.variables.previewSecret)).toEqual([
      "preview",
      "preview",
      null,
    ]);
    expect(reads[1]?.variables).toMatchObject({
      after: "after1",
      sort: "title_asc",
    });
    expect(reads[2]?.query).toMatch(/limit:\s*1\b/);
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(
      Array(calls.length).fill("/public/acme/blog/graphql"),
    );
  });
  it("iterates every cursor once and checks the requested model on an id read", async () => {
    const { cms } = fixture();
    const ids = [];
    for await (const row of cms.records.iterate("article")) ids.push(row.id);
    expect(ids).toEqual(["1", "2"]);
    expect(await cms.records.get("person", "1")).toBeNull();
    expect((await cms.records.get("article", "1"))?.data.title).toBe("en");
  });
  it("looks up identities on later definition pages for both resources", async () => {
    const offsets: number[] = [];
    const cms = createClient({
      ...config,
      fetch: async (_url, init) => {
        const { query, variables } = JSON.parse(init.body);
        if (query.includes("ModelIdentities")) offsets.push(variables.offset);
        const definitions =
          variables.offset === 0
            ? Array.from({ length: 50 }, (_, i) => ({
                id: String(i),
                slug: String(i),
                productRoles: null,
              }))
            : [{ id: "m", slug: "product", productRoles: { price: "price" } }];
        return Response.json({
          data: {
            public: {
              siteConfig: { workspaceId: "demo" },
              model: { definitions, recordsByIds: [{ id: "r", modelId: "m" }] },
            },
          },
        });
      },
    });
    expect((await cms.records.get("product", "r"))?.id).toBe("r");
    expect((await cms.commerce.products.get("r"))?.id).toBe("r");
    expect(offsets).toEqual([0, 50, 0, 50]);
  });
  it("normalizes map-shaped page fields to the same entry list", async () => {
    const cms = createClient({
      ...config,
      fetch: async () =>
        Response.json({
          data: {
            public: {
              siteConfig: { workspaceId: "demo" },
              page: {
                byType: {
                  items: [{ id: "p", customFields: { featured: false } }],
                  total: 1,
                  hasMore: false,
                },
              },
            },
          },
        }),
    });
    expect((await cms.pages.list({ type: "article" })).items[0]).toMatchObject({
      fields: { featured: false },
      customFields: [{ fieldKey: "featured", value: false }],
    });
  });
  it("resolves page text and translates typed custom filters to delivery variables", async () => {
    const { cms, calls } = fixture();
    const result = await cms.pages.list({
      type: "article",
      filter: { featured: true },
      locale: "pl",
    });
    expect(result.items[0]?.displayName).toBe("Tytuł");
    expect(result.items[0]?.fields.featured).toBe(true);
    expect(
      calls.find((c) => c.query.includes("byType("))?.variables
        .customFieldFilters,
    ).toEqual([{ fieldKey: "featured", value: true }]);
    expect(await result.next()).toBeNull();
  });
  it("never retries a form write, preserving the rate limit and request id", async () => {
    let attempts = 0;
    const cms = createClient({
      ...config,
      fetch: async () => {
        attempts++;
        return new Response("busy", {
          status: 429,
          headers: { "x-request-id": "req1" },
        });
      },
    });
    const e: unknown = await cms.forms
      .submit("form", { name: "Ann" })
      .catch((error) => error);
    expect(attempts).toBe(1);
    expect(isCmssyError(e, "RATE_LIMITED")).toBe(true);
    expect(e).toMatchObject({ status: 429, requestId: "req1" });
  });
  it("supports typed GraphQL with a scoped variable", async () => {
    const { cms, calls } = fixture();
    const doc = typedOperation<
      { public: { siteConfig: { workspaceId: string } } },
      { workspaceSlug: string }
    >(
      "query Config($workspaceSlug:String!){public{siteConfig(workspaceSlug:$workspaceSlug){workspaceId}}}",
    );
    const data = await cms.graphql.query(doc, { workspaceSlug: "blog" });
    expect(data.public.siteConfig.workspaceId).toBe("demo");
    expect(calls).toHaveLength(1);
  });
  it("looks the workspace up once across a caller's scoped reads and skips count for findOne", async () => {
    const { cms, calls } = fixture();
    await cms.graphql.query(scoped, { offset: 0 });
    await cms.graphql.query(scoped, { offset: 1 });
    await cms.records.findOne("person");
    expect(calls.filter((c) => c.query.includes("siteConfig("))).toHaveLength(
      1,
    );
    expect(calls.at(-1)?.query).not.toMatch(/\btotal\b/);
  });
  it("honours cancellation even when a custom transport ignores its signal", async () => {
    const controller = new AbortController();
    const cms = createClient({
      ...config,
      fetch: async () => {
        controller.abort();
        return Response.json({
          data: { public: { siteConfig: { workspaceId: "demo" } } },
        });
      },
    });
    await expect(
      cms.site.settings({ signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
  it("does not turn a malformed payload into a retriable network error", async () => {
    const cms = createClient({
      ...config,
      fetch: async () => Response.json({ data: {} }),
    });
    await expect(cms.site.settings()).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
      retryable: false,
    });
  });
  it("preserves caller headers and binds workspace identity case insensitively", async () => {
    const received: Record<string, string>[] = [];
    const cms = createClient({
      ...config,
      headers: { "X-Trace": "one", "X-Workspace-Id": "other" },
      fetch: async (_, init) => {
        received.push(init.headers);
        return Response.json({
          data: { public: { siteConfig: { workspaceId: "demo" } } },
        });
      },
    });
    await cms
      .with({ headers: { "X-Extra": "two" } })
      .graphql.query(
        "query Q($workspaceId:String!){public{model{definitions(workspaceId:$workspaceId){slug}}}}",
      );
    expect(new Headers(received[0]).has("x-workspace-id")).toBe(false);
    const headers = new Headers(received.at(-1));
    expect(headers.get("x-workspace-id")).toBe("demo");
    expect(headers.get("x-trace")).toBe("one");
    expect(headers.get("x-extra")).toBe("two");
  });
  it("refuses a caller's workspaceId that is not the client's and sends no read", async () => {
    const { cms, calls } = fixture();
    await expect(
      cms.graphql.query(scoped, { workspaceId: "other" }),
    ).rejects.toMatchObject({
      code: "BAD_USER_INPUT",
      message: "cmssy: workspaceId does not match the client",
    });
    expect(calls.map((c) => c.variables)).toEqual([{ workspaceSlug: "blog" }]);
    await cms.graphql.query(scoped, { workspaceId: "demo" });
    expect(calls.at(-1)?.variables).toEqual({ workspaceId: "demo" });
    await cms.graphql.query(scoped, { workspaceId: null });
    expect(calls.at(-1)?.variables).toEqual({ workspaceId: "demo" });
  });
  it.each([null, { workspaceId: null }])(
    "refuses a caller's scoped document when the lookup answers %j",
    async (siteConfig) => {
      const fetch = vi.fn<FetchLike>(async () =>
        Response.json({ data: { public: { siteConfig } } }),
      );
      await expect(
        createClient({ ...config, fetch }).graphql.query(scoped),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
        message: "cmssy: workspace unavailable",
      });
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );
  it("looks the workspace up again after a minute", async () => {
    vi.useFakeTimers();
    try {
      const { cms, calls } = fixture();
      const lookups = () =>
        calls.filter((c) => c.query.includes("siteConfig(")).length;
      await cms.graphql.query(scoped);
      vi.advanceTimersByTime(59_999);
      await cms.graphql.query(scoped);
      expect(lookups()).toBe(1);
      vi.advanceTimersByTime(1);
      await cms.graphql.query(scoped);
      expect(lookups()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
  describe("headers of a client and the clients derived from it", () => {
    const carried: Record<string, { session: string | null; trace: string }> =
      {
        a: { session: "a", trace: "a" },
        b: { session: "b", trace: "b" },
        c: { session: "c", trace: "c" },
        root: { session: null, trace: "root" },
        plain: { session: null, trace: "root" },
      };
    const order = ["c", "root", "a", "plain", "b"];
    const clear =
      "mutation Clear($workspaceId: ID!, $by: String) { cart { clear(workspaceId: $workspaceId) { id } } }";

    function shop() {
      const requests: Array<{
        by: string;
        session: string | null;
        trace: string | null;
      }> = [];
      const writes: Array<{
        by: string;
        id: string | null;
        workspace: string | null;
      }> = [];
      const turn: { of?: string } = {};
      const fetch: FetchLike = async (_, init) => {
        const { variables } = JSON.parse(init.body);
        const headers = new Headers(init.headers);
        const id = variables.workspaceId ?? variables.input?.workspaceId ?? null;
        const by = variables.by ?? variables.input?.recordId ?? turn.of;
        requests.push({
          by,
          session: headers.get("x-cart-session"),
          trace: headers.get("x-trace"),
        });
        if (variables.by ?? variables.input)
          writes.push({ by, id, workspace: headers.get("x-workspace-id") });
        const data = {
          public: { siteConfig: { workspaceId: "demo" } },
          cart: { clear: { id: "cart" }, addItem: { id: "cart" } },
        };
        return { ok: true, status: 200, json: async () => ({ data }) };
      };
      const root = createClient({
        ...config,
        fetch,
        headers: { "x-trace": "root" },
      });
      const derived = (session: string) =>
        root.with({ headers: { "x-cart-session": session, "x-trace": session } });
      const clients: Record<string, typeof root> = {
        a: derived("a"),
        b: derived("b"),
        c: derived("c"),
        root,
        plain: root.with({ locale: "pl" }),
      };
      const send = (by: string) =>
        Promise.all([
          clients[by]!.graphql.mutate(clear, { by }),
          clients[by]!.commerce.cart.addItem({ recordId: by, quantity: 1 }),
        ]);
      return { requests, writes, turn, send };
    }
    const expectedWrites = (names: string[]) =>
      names.flatMap((by) => [
        { by, id: "demo", workspace: "demo" },
        { by, id: null, workspace: null },
      ]);
    const sorted = <Row>(rows: Row[]) =>
      [...rows].sort((left, right) =>
        JSON.stringify(left).localeCompare(JSON.stringify(right)),
      );

    it("go with every request of that client, one client after another", async () => {
      const { requests, writes, turn, send } = shop();
      for (const by of order) {
        turn.of = by;
        await send(by);
      }
      expect(requests).toEqual(
        requests.map(({ by }) => ({ by, ...carried[by] })),
      );
      expect(sorted(writes)).toEqual(
        sorted(expectedWrites(order)),
      );
      expect(requests.length).toBeGreaterThan(writes.length);
    });

    it("stay with their own client while the requests of all overlap", async () => {
      const { requests, writes, send } = shop();
      await Promise.all(order.map(send));
      const attributed = requests.filter(({ by }) => by !== undefined);
      expect(attributed).toEqual(
        attributed.map(({ by }) => ({ by, ...carried[by] })),
      );
      expect(sorted(writes)).toEqual(
        sorted(expectedWrites(order)),
      );
    });
  });
  it("rejects invalid offset and built-in sort before any network call", async () => {
    const { cms, calls } = fixture();
    await expect(
      cms.pages.list({ parent: "blog", offset: -1 }),
    ).rejects.toThrow(/offset/);
    await expect(
      // @ts-expect-error built-in order has one direction
      cms.pages.list({ type: "article", sort: { order: "desc" } }),
    ).rejects.toThrow(/order/);
    expect(calls).toHaveLength(0);
  });
  it("reports a missing cursor without silently replaying the first page", async () => {
    const cms = createClient({
      ...config,
      fetch: async () =>
        Response.json({
          data: {
            public: {
              siteConfig: { workspaceId: "demo" },
              model: {
                records: {
                  items: [{ id: "r" }],
                  hasMore: true,
                  nextCursor: null,
                  total: 2,
                },
              },
            },
          },
        }),
    });
    const page = await cms.records.list("articles");
    await expect(page.next()).rejects.toMatchObject({
      code: "PAGINATION_ERROR",
    });
  });
});
