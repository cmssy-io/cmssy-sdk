import { resolveForms } from "../data/resolve-forms";
import { resolveSiteLocales } from "../data/site-locales";
import { parse } from "graphql";
import { beforeEach, describe, it, expect, vi } from "vitest";
import type { FetchLike } from "../content/content-client";
import type { QueryScopedOptions } from "../data/client";
import { createCmssyClient } from "../data/client";
import { graphqlRequest } from "../data/graphql-request";
import { clearWorkspaceIdCache } from "../data/settings-client";
import type { CmssyTypedDocument } from "../data/document";
import {
  FORM_QUERY,
  MODEL_RECORDS_QUERY,
  SUBMIT_FORM_MUTATION,
  type FormResult,
} from "../data/queries";

const config = {
  apiUrl: "https://api.test/graphql",
  org: "acme",
  workspaceSlug: "ws",
};

function mockFetch(payload: unknown, ok = true): FetchLike {
  return async () => ({
    ok,
    status: ok ? 200 : 500,
    json: async () => payload,
  });
}

function capturingFetch(payload: unknown): {
  fetch: FetchLike;
  calls: Array<{
    url: string;
    headers: Record<string, string>;
    query: string;
    variables: Record<string, unknown>;
  }>;
} {
  const calls: Array<{
    url: string;
    headers: Record<string, string>;
    query: string;
    variables: Record<string, unknown>;
  }> = [];
  const fetch: FetchLike = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, headers: init.headers, ...body });
    return { ok: true, status: 200, json: async () => payload };
  };
  return { fetch, calls };
}

beforeEach(() => clearWorkspaceIdCache());

describe("createCmssyClient().query (raw)", () => {
  it("types the raw result from the caller's own generic, not from a shape this package declares, and does not scope it", async () => {
    const { fetch, calls } = capturingFetch({
      data: { public: { form: { get: { id: "f1", name: "Contact" } } } },
    });
    const client = createCmssyClient(config);
    const data = await client.query(FORM_QUERY, { formId: "f1" }, { fetch });
    expect(data.public.form.get?.name).toBe("Contact");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers["x-workspace-id"]).toBeUndefined();
    expect(calls[0]?.variables).toEqual({ formId: "f1" });
  });

  it("propagates a GraphQL error", async () => {
    const fetch = mockFetch({ errors: [{ message: "boom" }] });
    const client = createCmssyClient(config);
    await expect(
      client.query(
        SUBMIT_FORM_MUTATION,
        { formId: "f1", input: { data: {} } },
        { fetch },
      ),
    ).rejects.toThrow(/boom/);
  });
});

describe("createCmssyClient().queryScoped", () => {
  it("sets the x-workspace-id header (header-scoped read, e.g. forms)", async () => {
    const { fetch, calls } = capturingFetch({
      data: { public: { form: { get: null } } },
    });
    const client = createCmssyClient(config);
    await client.queryScoped(
      FORM_QUERY,
      { formId: "f1" },
      { fetch, workspaceId: "w1" },
    );
    expect(calls[0]?.headers["x-workspace-id"]).toBe("w1");
    expect(calls[0]?.variables).toEqual({ formId: "f1" });
  });

  it("goes to the org-scoped delivery route, not the admin one", async () => {
    const { fetch, calls } = capturingFetch({
      data: { public: { form: { get: null } } },
    });
    const client = createCmssyClient(config);
    await client.queryScoped(
      FORM_QUERY,
      { formId: "f1" },
      { fetch, workspaceId: "w1" },
    );
    expect(calls[0]?.url).toBe("https://api.test/public/acme/ws/graphql");
    expect(calls[0]?.url).not.toBe("https://api.test/graphql");
  });

  it("injects $workspaceId as a variable when the document declares it (records)", async () => {
    const { fetch, calls } = capturingFetch({
      data: {
        public: {
          model: { records: { items: [], total: 0, hasMore: false } },
        },
      },
    });
    const client = createCmssyClient(config);
    await client.queryScoped(
      MODEL_RECORDS_QUERY,
      { modelSlug: "posts", filter: { status: "published" } },
      { fetch, workspaceId: "w1" },
    );
    expect(calls[0]?.headers["x-workspace-id"]).toBe("w1");
    expect(calls[0]?.variables).toMatchObject({
      workspaceId: "w1",
      modelSlug: "posts",
      filter: { status: "published" },
    });
  });

  it("does not overwrite an explicit workspaceId variable", async () => {
    const { fetch, calls } = capturingFetch({
      data: {
        public: {
          model: { records: { items: [], total: 0, hasMore: false } },
        },
      },
    });
    const client = createCmssyClient(config);
    await client.queryScoped(
      MODEL_RECORDS_QUERY,
      { workspaceId: "explicit", modelSlug: "posts" },
      { fetch, workspaceId: "w1" },
    );
    expect(calls[0]?.variables.workspaceId).toBe("explicit");
    expect(calls[0]?.headers["x-workspace-id"]).toBe("w1");
  });

  it("injects the resolved id when an existing workspaceId var is nullish", async () => {
    const { fetch, calls } = capturingFetch({
      data: {
        public: {
          model: { records: { items: [], total: 0, hasMore: false } },
        },
      },
    });
    const client = createCmssyClient(config);
    await client.queryScoped(
      MODEL_RECORDS_QUERY,
      { workspaceId: undefined, modelSlug: "posts" },
      { fetch, workspaceId: "w1" },
    );
    expect(calls[0]?.variables.workspaceId).toBe("w1");
  });

  it("resolves the workspace id via site config when not provided", async () => {
    let call = 0;
    const fetch: FetchLike = async (_url, init) => {
      call += 1;
      return {
        ok: true,
        status: 200,
        json: async () =>
          call === 1
            ? {
                data: {
                  public: { siteConfig: { id: "sc", workspaceId: "w7" } },
                },
              }
            : (expect(init.headers["x-workspace-id"]).toBe("w7"),
              { data: { public: { form: { get: null } } } }),
      };
    };
    const client = createCmssyClient(config);
    await client.queryScoped(FORM_QUERY, { formId: "f1" }, { fetch });
    expect(call).toBe(2);
  });

  it("caches the resolved workspace id across calls (single round-trip)", async () => {
    let siteConfigCalls = 0;
    const fetch: FetchLike = async (_url, init) => {
      const body = JSON.parse(init.body);
      const isSiteConfig = body.query.includes("PublicSiteConfig");
      if (isSiteConfig) siteConfigCalls += 1;
      return {
        ok: true,
        status: 200,
        json: async () =>
          isSiteConfig
            ? {
                data: {
                  public: { siteConfig: { id: "sc", workspaceId: "w7" } },
                },
              }
            : { data: { public: { form: { get: null } } } },
      };
    };
    const client = createCmssyClient(config);
    await client.queryScoped(FORM_QUERY, { formId: "f1" }, { fetch });
    await client.queryScoped(FORM_QUERY, { formId: "f2" }, { fetch });
    expect(siteConfigCalls).toBe(1);
  });
});

describe("the config's sales channel (CMS-2123)", () => {
  const onHoreca = { ...config, channel: "horeca" };
  const CART_GET = `query CartGet($workspaceId: ID!, $channel: String) {
  cart { get(workspaceId: $workspaceId, channel: $channel) { id } }
}`;
  const ADD_ITEM = `mutation CartAdd($channel: String) {
  cart { addItem(input: { recordId: "p1", quantity: 1, channel: $channel }) { id } }
}`;
  const cartPayload = { data: { cart: { get: { id: "c1" } } } };

  it("fills $channel on a cart read through queryScoped when the document declares it", async () => {
    const { fetch, calls } = capturingFetch(cartPayload);

    await createCmssyClient(onHoreca).queryScoped(
      CART_GET,
      {},
      { fetch, workspaceId: "w1" },
    );

    expect(calls[0]?.variables).toEqual({ workspaceId: "w1", channel: "horeca" });
  });

  it("fills $channel on a mutation that carries it inside an input", async () => {
    const { fetch, calls } = capturingFetch(cartPayload);

    await createCmssyClient(onHoreca).queryScoped(
      ADD_ITEM,
      {},
      { fetch, workspaceId: "w1" },
    );

    expect(calls[0]?.variables).toEqual({ channel: "horeca" });
  });

  it("fills $channel through query and graphqlRequest too", async () => {
    const { fetch, calls } = capturingFetch(cartPayload);

    await createCmssyClient(onHoreca).query(
      CART_GET,
      { workspaceId: "w1" },
      { fetch, public: true },
    );
    await graphqlRequest(
      onHoreca,
      CART_GET,
      { workspaceId: "w1" },
      { fetch, public: true },
    );

    expect(calls[0]?.variables.channel).toBe("horeca");
    expect(calls[1]?.variables.channel).toBe("horeca");
  });

  it("keeps the call's own channel, and an explicit null for the no-channel cart", async () => {
    const { fetch, calls } = capturingFetch(cartPayload);
    const client = createCmssyClient(onHoreca);

    await client.queryScoped(
      CART_GET,
      { channel: "retail" },
      { fetch, workspaceId: "w1" },
    );
    await client.queryScoped(
      CART_GET,
      { channel: null },
      { fetch, workspaceId: "w1" },
    );

    expect(calls[0]?.variables.channel).toBe("retail");
    expect(calls[1]?.variables.channel).toBeNull();
  });

  it("sends no channel to a document that does not declare one", async () => {
    const { fetch, calls } = capturingFetch({
      data: {
        public: {
          model: { records: { items: [], total: 0, hasMore: false } },
        },
      },
    });

    await createCmssyClient(onHoreca).queryScoped(
      MODEL_RECORDS_QUERY,
      { modelSlug: "posts" },
      { fetch, workspaceId: "w1" },
    );

    expect(calls[0]?.variables).not.toHaveProperty("channel");
  });

  it("sends no channel when the config has none, so today's storefronts are untouched", async () => {
    const { fetch, calls } = capturingFetch(cartPayload);

    await createCmssyClient(config).queryScoped(
      CART_GET,
      {},
      { fetch, workspaceId: "w1" },
    );

    expect(calls[0]?.variables).toEqual({ workspaceId: "w1" });
  });

  it("does not mistake a longer variable name for $channel", async () => {
    const { fetch, calls } = capturingFetch(cartPayload);

    await createCmssyClient(onHoreca).queryScoped(
      "query Q($channelKey: String) { anything(key: $channelKey) }",
      {},
      { fetch, workspaceId: "w1" },
    );

    expect(calls[0]?.variables).toEqual({});
  });
});

describe("clients built from the same config share the workspace id (CMS-1618)", () => {
  function countingFetch() {
    let siteConfigCalls = 0;
    const fetch: FetchLike = async (_url, init) => {
      const body = JSON.parse(init.body);
      const isSiteConfig = body.query.includes("PublicSiteConfig");
      if (isSiteConfig) siteConfigCalls += 1;
      return {
        ok: true,
        status: 200,
        json: async () =>
          isSiteConfig
            ? {
                data: {
                  public: { siteConfig: { id: "sc", workspaceId: "w7" } },
                },
              }
            : { data: { public: { form: { get: null } } } },
      };
    };
    return { fetch, siteConfigCalls: () => siteConfigCalls };
  }

  it("pays the site-config round trip once, however many clients a render builds", async () => {
    const { fetch, siteConfigCalls } = countingFetch();

    await createCmssyClient(config).queryScoped(
      FORM_QUERY,
      { formId: "f1" },
      { fetch },
    );
    await createCmssyClient(config).queryScoped(
      FORM_QUERY,
      { formId: "f2" },
      { fetch },
    );

    expect(
      siteConfigCalls(),
      "resolveRelationContent and resolveForms build a fresh client per call; a per-client cache starts cold every render and public delivery is metered.",
    ).toBe(1);
  });

  it("keeps workspaces apart in the shared cache", async () => {
    const { fetch, siteConfigCalls } = countingFetch();

    await createCmssyClient(config).resolveWorkspaceId({ fetch });
    await createCmssyClient({
      ...config,
      workspaceSlug: "other",
    }).resolveWorkspaceId({ fetch });
    await createCmssyClient({ ...config, org: "rival" }).resolveWorkspaceId({
      fetch,
    });

    expect(siteConfigCalls()).toBe(3);
  });

  it("does not share cancellation of a cold lookup across callers", async () => {
    const first = new AbortController();
    const second = new AbortController();
    const client = createCmssyClient(config);
    const fetch: FetchLike = async (_, { signal }) => {
      await Promise.resolve();
      signal?.throwIfAborted();
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { public: { siteConfig: { workspaceId: "w7" } } } }),
      };
    };
    const a = client.resolveWorkspaceId({ fetch, signal: first.signal });
    const b = client.resolveWorkspaceId({ fetch, signal: second.signal });
    first.abort();
    const [cancelled, live] = await Promise.allSettled([a, b]);
    expect(cancelled).toMatchObject({ status: "rejected", reason: { name: "AbortError" } });
    expect(live).toEqual({ status: "fulfilled", value: "w7" });
    await expect(client.resolveWorkspaceId({ fetch, signal: first.signal }))
      .rejects.toMatchObject({ name: "AbortError" });
  });

  it("retains a successful lookup when a later caller aborts", async () => {
    let finish!: () => void;
    const wait = new Promise<void>((resolve) => { finish = resolve; });
    const client = createCmssyClient(config);
    const site = (workspaceId: string) => mockFetch({ data: { public: { siteConfig: { workspaceId } } } });
    const first = client.resolveWorkspaceId({fetch: async (...args) => {
      await wait;
      return site("good")(...args);
    }});
    const controller = new AbortController();
    const second = client.resolveWorkspaceId({signal:controller.signal,fetch:site("aborted")});
    controller.abort();
    await expect(second).rejects.toMatchObject({name:"AbortError"});
    finish();
    expect(await first).toBe("good");
    expect(await client.resolveWorkspaceId({fetch:site("cold")})).toBe("good");
  });

  it.each([
    { order: "older", expected: "after-expiry" },
    { order: "newer", expected: "pending" },
  ])(
    "after TTL expiry, rejoins only a newer pending lookup (pending is $order)",
    async ({ order, expected }) => {
      const client = createCmssyClient(config);
      let release!: () => void;
      const wait = new Promise<void>((resolve) => {
        release = resolve;
      });
      const site = (workspaceId: string) =>
        mockFetch({ data: { public: { siteConfig: { workspaceId } } } });
      const pending = () =>
        client.resolveWorkspaceId({
          fetch: async (...args) => {
            await wait;
            return site("pending")(...args);
          },
        });
      const immediate = () =>
        client.resolveWorkspaceId({
          fetch: site("immediate"),
          signal: new AbortController().signal,
        });
      const now = vi.spyOn(Date, "now").mockReturnValue(1000);
      try {
        const earlier = order === "older" ? pending() : undefined;
        const completed = immediate();
        const inFlight = earlier ?? pending();
        expect(await completed).toBe("immediate");
        expect(await client.resolveWorkspaceId({ fetch: site("cold") })).toBe(
          "immediate",
        );
        now.mockReturnValue(61_001);
        const refreshed = client.resolveWorkspaceId({
          fetch: site("after-expiry"),
        });
        release();
        expect(await inFlight).toBe("pending");
        expect(await refreshed).toBe(expected);
        expect(await client.resolveWorkspaceId({ fetch: site("cold") })).toBe(
          expected,
        );
      } finally {
        release();
        now.mockRestore();
      }
    },
  );

  it("prevents a late locale response replacing a newer workspace lookup", async () => {
    const scope = {...config, workspaceSlug: "moving"};
    const client = createCmssyClient(scope);
    const site = (workspaceId: string) => mockFetch({ data: { public: { siteConfig: { workspaceId } } } });
    let finish!: () => void;
    const wait = new Promise<void>((resolve) => { finish = resolve; });
    const locales = resolveSiteLocales(scope, {fetch:site("previous")});
    const id = client.resolveWorkspaceId({fetch: async (...args) => {
      await wait;
      return site("current")(...args);
    }});
    await locales;
    finish();
    expect(await id).toBe("current");
    expect(await client.resolveWorkspaceId({ fetch: site("cold") })).toBe("current");
  });

  it("does not re-prime from a signalled lookup after invalidation", async () => {
    let finish!: () => void;
    const wait = new Promise<void>((resolve) => { finish = resolve; });
    const client = createCmssyClient(config);
    const site = (workspaceId: string) => mockFetch({ data: { public: { siteConfig: { workspaceId } } } });
    const late = client.resolveWorkspaceId({
      signal: new AbortController().signal,
      fetch: async (...args) => {
        await wait;
        return site("previous")(...args);
      },
    });
    clearWorkspaceIdCache();
    await client.resolveWorkspaceId({ fetch: site("current") });
    finish();
    expect(await late).toBe("previous");
    expect(await client.resolveWorkspaceId({ fetch: site("cold") })).toBe("current");
  });

  it("does not remember a failed resolution", async () => {
    let attempts = 0;
    const fetch: FetchLike = async () => {
      attempts += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            public: {
              siteConfig:
                attempts === 1 ? null : { id: "sc", workspaceId: "w9" },
            },
          },
        }),
      };
    };

    await expect(
      createCmssyClient(config).resolveWorkspaceId({ fetch }),
    ).rejects.toThrow();
    await expect(
      createCmssyClient(config).resolveWorkspaceId({ fetch }),
    ).resolves.toBe("w9");
  });
});

describe("createCmssyClient().resolveWorkspaceId", () => {
  it("resolves and caches the workspace id", async () => {
    let call = 0;
    const fetch: FetchLike = async () => {
      call += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: { public: { siteConfig: { id: "sc", workspaceId: "w1" } } },
        }),
      };
    };
    const client = createCmssyClient(config);
    expect(await client.resolveWorkspaceId({ fetch })).toBe("w1");
    expect(await client.resolveWorkspaceId({ fetch })).toBe("w1");
    expect(call).toBe(1);
  });

  it("throws when the workspace id can't be resolved", async () => {
    const fetch = mockFetch({ data: { public: { siteConfig: null } } });
    const client = createCmssyClient(config);
    await expect(client.resolveWorkspaceId({ fetch })).rejects.toThrow(
      /could not resolve workspaceId/,
    );
  });
});

describe("createCmssyClient().query (typed document)", () => {
  const PRODUCTS = JSON.parse(
    JSON.stringify(
      parse(
        `query Products($workspaceId: String!, $modelSlug: String!, $limit: Int) {
          public { model { records(workspaceId: $workspaceId, modelSlug: $modelSlug, limit: $limit) { total } } }
        }`,
      ),
    ),
  ) as CmssyTypedDocument<
    { public: { model: { records: { total: number } } } },
    { workspaceId: string; modelSlug: string; limit?: number }
  >;

  it("prints the document and returns the typed result", async () => {
    const { fetch, calls } = capturingFetch({
      data: { public: { model: { records: { total: 7 } } } },
    });
    const client = createCmssyClient(config);

    const data = await client.query(
      PRODUCTS,
      { workspaceId: "w1", modelSlug: "product", limit: 10 },
      { fetch },
    );

    expect(data.public.model.records.total).toBe(7);
    expect(calls[0]?.query).toContain("query Products(");
    expect(calls[0]?.variables).toEqual({
      workspaceId: "w1",
      modelSlug: "product",
      limit: 10,
    });
  });

  it("queryScoped injects the workspace id the caller never has to carry", async () => {
    const { fetch, calls } = capturingFetch({
      data: { public: { model: { records: { total: 0 } } } },
    });
    const client = createCmssyClient(config);

    await client.queryScoped(
      PRODUCTS,
      { modelSlug: "product" },
      { fetch, workspaceId: "w1" },
    );

    expect(calls[0]?.headers["x-workspace-id"]).toBe("w1");
    expect(calls[0]?.variables).toEqual({
      modelSlug: "product",
      workspaceId: "w1",
    });
  });

  it("queryScoped fills nothing for a document that only selects a field of that name", async () => {
    const { fetch, calls } = capturingFetch({ data: { ok: true } });

    await createCmssyClient(config).queryScoped(
      "query Order($orderId: ID!) { order(id: $orderId) { workspaceId } }",
      { orderId: "o1" },
      { fetch, workspaceId: "w1" },
    );

    expect(calls[0]?.variables).toEqual({ orderId: "o1" });
  });

  it("takes a TypedDocumentString too", async () => {
    const { fetch, calls } = capturingFetch({ data: { ok: true } });
    const client = createCmssyClient(config);
    const document = {
      toString: () => "query Ok { ok }",
    } as CmssyTypedDocument<{ ok: boolean }, Record<string, never>>;

    const data = await client.query(document, {}, { fetch });

    expect(data.ok).toBe(true);
    expect(calls[0]?.query).toBe("query Ok { ok }");
  });

  it("prints a document handed straight to graphqlRequest, without the client", async () => {
    const { fetch, calls } = capturingFetch({ data: { ok: true } });
    const document = {
      toString: () => "query Ok { ok }",
    } as CmssyTypedDocument<{ ok: boolean }, Record<string, never>>;

    const data = await graphqlRequest(config, document, {}, { fetch });

    expect(
      calls[0]?.query,
      "graphqlRequest is a root export, and a caller reaching it directly used to have to print the document itself - an object went into the `query` field and came back a 400.",
    ).toBe("query Ok { ok }");
    expect(data.ok).toBe(true);
  });
});

describe("QueryScopedOptions", () => {
  it("does not let a caller ask for the admin route", () => {
    const options: QueryScopedOptions = { workspaceId: "w1" };
    // @ts-expect-error - `public` is not part of QueryScopedOptions, so a
    // caller cannot ask queryScoped to leave the delivery route.
    options.public = false;
    expect(options.workspaceId).toBe("w1");
  });
});

describe("the document decides what a call may pass (graded by `pnpm typecheck`, not by this runner)", () => {
  const client = createCmssyClient(config);

  it("refuses a typed operation with no variables at all", () => {
    const call = () =>
      // @ts-expect-error - FORM_QUERY declares $formId: ID!, so the variables
      // argument is not optional and omitting it is a guaranteed 400.
      client.query(FORM_QUERY);
    expect(typeof call).toBe("function");
  });

  it("refuses a scoped operation with no variables at all", () => {
    const call = () =>
      // @ts-expect-error - MODEL_RECORDS_QUERY declares $modelSlug: String!,
      // which queryScoped does not inject the way it injects workspaceId.
      client.queryScoped(MODEL_RECORDS_QUERY);
    expect(typeof call).toBe("function");
  });

  it("refuses a result type pinned over a typed operation", () => {
    const call = () =>
      // @ts-expect-error - pinning Result leaves Variables at its default, which
      // is how an unchecked variables object reached the delivery API before.
      // The pin matches FormResult on purpose: a mismatched one would raise a
      // plain covariance error and this directive would absorb that instead,
      // staying green while the default widened back.
      client.query<FormResult>(FORM_QUERY, { formId: "f1" });
    expect(typeof call).toBe("function");
  });

  it("refuses a variable the document does not declare", () => {
    const call = () =>
      client.queryScoped(FORM_QUERY, {
        formId: "f1",
        // @ts-expect-error - PublicForm takes $formId only; queryScoped offers
        // workspaceId to the documents that declare it, not to every document.
        workspaceId: "w1",
      });
    expect(typeof call).toBe("function");
  });

  it("refuses a misspelled variable", () => {
    const call = () =>
      client.query(FORM_QUERY, {
        // @ts-expect-error - formIdentifier is not $formId.
        formIdentifier: "f1",
      });
    expect(typeof call).toBe("function");
  });

  it("refuses a variable of the wrong type", () => {
    const call = () =>
      client.query(FORM_QUERY, {
        // @ts-expect-error - $formId is an ID, which arrives as a string.
        formId: 7,
      });
    expect(typeof call).toBe("function");
  });

  it("refuses a field the operation does not select", () => {
    const call = async () => {
      const data = await client.query(FORM_QUERY, { formId: "f1" });
      // @ts-expect-error - PublicForm selects no `title`, so the result type
      // has none; a pinned Result type is what used to hide that.
      return data.public.form.get?.title;
    };
    expect(typeof call).toBe("function");
  });

  it("still takes a plain string with whatever variables the caller likes", () => {
    const call = () =>
      client.query("query Anything($x: String) { anything(x: $x) }", {
        x: "free-form",
      });
    expect(typeof call).toBe("function");
  });
});

it("bounds concurrent form fetches without truncating the page", async () => {
  let active = 0,
    peak = 0;
  const formIds = Array.from({ length: 52 }, (_, i) => String(i));
  const fetch: FetchLike = async (_, init) => {
    const id = JSON.parse(init.body).variables.formId;
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: { public: { form: { get: { id } } } } }),
    };
  };
  const forms = await resolveForms(config, [], {}, "en", "en", {
    workspaceId: "demo",
    formIds,
    fetch,
  });
  expect(Object.keys(forms)).toEqual(formIds);
  expect(peak).toBeGreaterThan(1);
  expect(peak).toBeLessThanOrEqual(8);
});

it("keeps the workspace pinned across form batches if its cache expires", async () => {
  clearWorkspaceIdCache();
  const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
  const formIds = Array.from({ length: 9 }, (_, i) => String(i));
  let lookups = 0;
  const seen: string[] = [];
  const fetch: FetchLike = async (url, init) => {
    const id = JSON.parse(init.body).variables.formId;
    if (id === undefined) {
      lookups++;
      return mockFetch({ data: { public: { siteConfig: { workspaceId: "ws"+lookups } } } })(url, init);
    }
    clock.mockReturnValue(62000);
    seen.push(new Headers(init.headers).get("x-workspace-id") ?? "");
    return mockFetch({ data: { public: { form: { get: { id } } } } })(url, init);
  };
  try {
    const forms = await resolveForms(config, [], {}, "en", "en", { formIds, fetch });
    expect(Object.keys(forms)).toEqual(formIds);
    expect(lookups).toBe(1);
    expect(seen).toEqual(formIds.map(() => "ws1"));
  } finally {
    clock.mockRestore();
    clearWorkspaceIdCache();
  }
});

it("can resolve later form batches after a failed workspace lookup", async () => {
  clearWorkspaceIdCache();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  let lookups = 0;
  const fetch: FetchLike = async (url, init) => {
    const id = JSON.parse(init.body).variables.formId;
    if (id === undefined) {
      if (++lookups === 1) return { ok: false, status: 503, json: async () => ({}) };
      return mockFetch({ data: { public: { siteConfig: { workspaceId: "demo" } } } })(url, init);
    }
    return mockFetch({ data: { public: { form: { get: { id } } } } })(url, init);
  };
  try {
    const formIds = Array.from({ length: 17 }, (_, i) => String(i));
    const forms = await resolveForms(config, [], {}, "en", "en", { formIds, fetch, retry: false });
    expect(Object.keys(forms)).toEqual(formIds.slice(8));
    expect(lookups).toBe(2);
    expect(warn).toHaveBeenCalledTimes(1);
  } finally {
    warn.mockRestore();
    clearWorkspaceIdCache();
  }
});
