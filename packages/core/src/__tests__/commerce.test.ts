import { getOperationAST, parse } from "graphql";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  channelRefusal,
  checkoutErrorItemId,
  checkoutErrorReason,
  createClient,
  isCmssyError,
  quantityRuleViolation,
  type FetchLike,
  type CmssyCatalogOptions,
} from "../index";

interface Models {
  coffee: {
    data: { name: string; price: number };
    filter: { name?: string };
    sort: "price";
    relations: { category: "category"; brand: "brand" };
  };
}

interface Call {
  name: string;
  query: string;
  variables: Record<string, unknown>;
  headers: Record<string, string>;
  cache?: string;
}

function shop(respond: (call: Call) => unknown) {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    expect(new URL(url).pathname).toBe("/public/acme/shop/graphql");
    const { query, variables } = JSON.parse(init.body);
    const name = getOperationAST(parse(query))!.name!.value;
    if (name === "PublicSiteConfig") {
      return Response.json({
        data: { public: { siteConfig: { workspaceId: "w1" } } },
      });
    }
    const call: Call = { ...init, name, query, variables };
    calls.push(call);
    const payload = respond(call);
    return payload instanceof Response
      ? payload
      : Response.json({ data: payload });
  };
  return {
    calls,
    client: createClient<Models>({
      org: "acme",
      workspaceSlug: "shop",
      locale: "pl",
      channel: "retail",
      fetch,
    }),
  };
}

describe("commerce.products.catalog", () => {
  it("uses generated relation keys for scope and facets", () => {
    type Options = CmssyCatalogOptions<Models, "coffee">;
    expectTypeOf<NonNullable<Options["scope"]>["field"]>().toEqualTypeOf<
      "category" | "brand"
    >();
    expectTypeOf<NonNullable<Options["facet"]>["field"]>().toEqualTypeOf<
      "category" | "brand"
    >();
  });

  it("stops a numbered listing at the offset boundary without another request", async () => {
    const { client, calls } = shop(() => ({
      public: {
        pricing: {
          catalog: {
            items: [{ record: { id: "last" } }],
            total: 10002,
            hasMore: true,
          },
        },
      },
    }));
    const last = await client.commerce.products.catalog({
      modelSlug: "coffee",
      offset: 10000,
    });
    await expect(last.next()).rejects.toMatchObject({
      code: "PAGINATION_ERROR",
    });
    expect(calls).toHaveLength(1);
  });

  it.each([true, false])(
    "reads one ranked page and forwards its scope on next (member %s)",
    async (member) => {
      const { client, calls } = shop(({ variables }) => {
        const offset = Number(variables.offset);
        const catalog = {
          items: [
            {
              record: { id: "p" + offset, data: { name: "Latte" } },
              price: { price: 99 },
            },
          ],
          total: 2,
          hasMore: !offset,
          nextChangeAt: "2030-01-01T00:00:00Z",
          serverTime: 123,
          facets: {
            values: { b: 2 },
            stock: { in: 2 },
            ceiling: 100,
            bins: Array(30).fill(0),
          },
        };
        return member
          ? { account: { catalog } }
          : { public: { pricing: { catalog } } };
      });
      const first = await client.commerce.products.catalog({
        modelSlug: "coffee",
        filter: { name: "Latte" },
        sort: "-price",
        scope: { field: "category", values: ["x"] },
        facet: { field: "brand", values: ["b"], labels: { b: "Brand" } },
        accessToken: member ? "member" : undefined,
        limit: 1,
      });
      expectTypeOf(first.items[0]!.record.data.name).toEqualTypeOf<string>();
      const second = await first.next();
      expect(second?.items[0]?.record.id).toBe("p1");
      expect(second?.items[0]?.price?.price).toBe(99);
      expect(second?.serverTime).toBe(123);
      expect(await second?.next()).toBeNull();
      expect(calls).toHaveLength(2);
      for (const [offset, call] of calls.entries()) {
        expect(call.variables).toMatchObject({
          offset,
          limit: 1,
          workspaceId: "w1",
          modelSlug: "coffee",
          locale: "pl",
          filter: { name: "Latte" },
          channel: "retail",
          sort: "-price",
          scopeField: "category",
          scopeValues: ["x"],
          facetField: "brand",
          facetValues: ["b"],
        });
        expect(call.headers.authorization).toBe(
          member ? "Bearer member" : undefined,
        );
        if (member) expect(call.cache).toBe("no-store");
        expect(call.query).not.toContain("recordsByIds");
      }
    },
  );

  it("retains the original buyer and facet when the caller edits the options", async () => {
    const { client, calls } = shop(() => ({
      account: {
        catalog: { items: [{ record: { id: "p" } }], total: 2, hasMore: true },
      },
    }));
    const mutable: CmssyCatalogOptions<Models> & {
      facet: { field: "brand"; values: string[] };
    } = {
      modelSlug: "coffee",
      accessToken: "one",
      facet: { field: "brand", values: ["a"] },
    };
    const page = await client.commerce.products.catalog(mutable);
    mutable.accessToken = "two";
    mutable.facet.values[0] = "b";
    await page.next();
    expect(calls[1]?.headers.authorization).toBe("Bearer one");
    expect(calls[1]?.variables.facetValues).toEqual(["a"]);
  });

  it("copies relation inputs by field before serializing", async () => {
    class Scope {
      get field() {
        return "category" as const;
      }
      values = ["one"];
      toJSON() {
        return { categoryIds: this.values };
      }
    }
    const scope = new Scope();
    const { calls, client } = shop(() => ({
      public: {
        pricing: {
          catalog: {
            items: [{ record: { id: "p" } }],
            total: 2,
            hasMore: true,
          },
        },
      },
    }));
    const page = await client.commerce.products.catalog({
      modelSlug: "coffee",
      scope,
    });
    scope.values[0] = "two";
    await page.next();
    expect(
      calls.map((c) => [c.variables.scopeField, c.variables.scopeValues]),
    ).toEqual([
      ["category", ["one"]],
      ["category", ["one"]],
    ]);
  });

  it("keeps key-dependent filters and flattened facet variables across pages", async () => {
    const { client, calls } = shop(() => ({
      public: {
        pricing: {
          catalog: {
            items: [{ record: { id: "p" } }],
            total: 2,
            hasMore: true,
          },
        },
      },
    }));
    const filter = {
      name: "Latte",
      toJSON(key: string) {
        return key === "filter" ? { name: this.name } : undefined;
      },
    };
    const values = Object.assign(["brand-id"], {
      toJSON(this: string[], key: string): string[] | undefined {
        return key === "facetValues" ? [...this] : undefined;
      },
    });
    const page = await client.commerce.products.catalog({
      modelSlug: "coffee",
      filter,
      facet: { field: "brand", values },
    });
    filter.name = "Tea";
    values[0] = "changed";
    await page.next();
    expect(
      calls.map((c) => [c.variables.filter, c.variables.facetValues]),
    ).toEqual([
      [{ name: "Latte" }, ["brand-id"]],
      [{ name: "Latte" }, ["brand-id"]],
    ]);
  });

  it("copies selectors into the population snapshot before JSON encoding", async () => {
    const { client, calls } = shop(() => ({
      public: {
        model: {
          records: {
            items: [{ id: "p" }],
            total: 2,
            hasMore: true,
            nextCursor: "c1",
          },
        },
      },
    }));
    const populate = Object.assign(["category" as const], {
      toJSON: () => undefined,
    });
    const page = await client.records.list("coffee", { populate });
    populate.pop();
    await page.next();
    expect(calls.map((c) => c.variables.populate)).toEqual([
      ["category"],
      ["category"],
    ]);
  });

  it("never retains a mutable filter after undefined JSON", async () => {
    const filter = {
      name: "",
      toJSON() {
        return this.name ? { name: this.name } : undefined;
      },
    };
    const { calls, client } = shop(() => ({
      public: {
        model: {
          records: {
            items: [{ id: "p" }],
            total: 2,
            hasMore: true,
            nextCursor: "c1",
          },
        },
      },
    }));
    const page = await client.records.list("coffee", { filter });
    filter.name = "Latte";
    await page.next();
    expect(calls.map((c) => Object.hasOwn(c.variables, "filter"))).toEqual([
      false,
      false,
    ]);
  });

  it("keeps an empty preview local to the request", async () => {
    const { calls, client } = shop(() => ({
      public: { pricing: { catalog: { items: [], total: 0, hasMore: false } } },
    }));
    const result = await client
      .with({ draftSecret: "draft", preview: true })
      .commerce.products.catalog({ modelSlug: "coffee" });
    expect(await result.next()).toBeNull();
    expect(calls[0]?.variables).toMatchObject({
      previewSecret: "draft",
      limit: 20,
    });
    expect(calls[0]?.cache).toBe("no-store");
  });
});

describe("commerce.products", () => {
  it.each(["getter", "proxy"])(
    "preserves %s filters across record pages",
    async (kind) => {
      class Query {
        get filter() {
          return { name: "Latte" };
        }
        get limit() {
          return 1;
        }
      }
      const query =
        kind === "getter"
          ? new Query()
          : { filter: new Proxy({ name: "Latte" }, {}), limit: 1 };
      const { client, calls } = shop(() => ({
        public: {
          model: {
            records: {
              items: [{ id: "one" }],
              total: 2,
              hasMore: true,
              nextCursor: "c1",
            },
          },
        },
      }));
      const page = await client.records.list("coffee", query);
      await page.next();
      expect(calls.map((c) => [c.variables.filter, c.variables.limit])).toEqual(
        [
          [{ name: "Latte" }, 1],
          [{ name: "Latte" }, 1],
        ],
      );
    },
  );

  it.each(["products", "records"])(
    "limits %s after short batches and stops on break",
    async (resource) => {
      const { calls, client } = shop(({ variables }) => {
        const start = Number(variables.after ?? 0);
        if (start > 4) throw new Error("exceeded budget");
        const size = Math.min(2, Number(variables.limit));
        const items = Array.from({ length: size }, (_, i) => ({
          id: String(start + i),
        }));
        return {
          public: {
            model: {
              records: {
                items,
                total: 0,
                hasMore: true,
                nextCursor: String(start + size),
              },
            },
          },
        };
      });
      const walk = (maxItems: number) =>
        resource === "products"
          ? client.commerce.products.iterate({
              modelSlug: "coffee",
              limit: 3,
              maxItems,
            })
          : client.records.iterate("coffee", { limit: 3, maxItems });
      const ids: string[] = [];
      for await (const item of walk(5)) ids.push(item.id);
      expect(ids).toEqual(["0", "1", "2", "3", "4"]);
      for await (const item of walk(4)) ids.push(item.id);
      for await (const item of walk(1)) ids.push(item.id);
      for await (const item of walk(50)) {
        ids.push(item.id);
        break;
      }
      expect(calls.map((c) => c.variables.limit)).toEqual([
        3, 3, 1, 3, 2, 1, 3,
      ]);
    },
  );

  it("detects non-adjacent record cursor cycles", async () => {
    const { client, calls } = shop(({ variables }) => ({
      public: {
        model: {
          records: {
            items: [{ id: "x" }],
            total: 77,
            hasMore: true,
            nextCursor: variables.after === "a" ? "b" : "a",
          },
        },
      },
    }));
    const rows = client.records.iterate("coffee", { after: "a" });
    await rows.next();
    await expect(rows.next()).rejects.toMatchObject({
      code: "PAGINATION_ERROR",
    });
    expect(calls).toHaveLength(2);
  });

  it("uses the model's filter, sort and cursor without fetching variants on catalogue pages", async () => {
    const { calls, client } = shop(({ variables }) => {
      const first = !variables.after;
      const item = {
        id: first ? "p1" : "p2",
        data: { name: "Latte", price: 8 },
      };
      return {
        public: {
          model: {
            records: {
              items: [item],
              total: 2,
              hasMore: first,
              nextCursor: first ? "cursor" : null,
            },
          },
        },
      };
    });
    const products = client.commerce.products;
    const first = await products.list({
      modelSlug: "coffee",
      filter: { name: "Latte" },
      stockState: "in",
      sort: { price: "desc" },
      limit: 1,
      offset: 0,
    });
    expectTypeOf(first.items[0]!.data.price).toEqualTypeOf<number>();
    expect(first.items[0]?.id).toBe("p1");
    const second = await first.next();
    expect(second?.items[0]?.id).toBe("p2");
    expect(await second!.next()).toBeNull();
    expect(calls.map((c) => c.variables)).toEqual(
      [{ offset: 0 }, { after: "cursor" }].map((window) => ({
        workspaceId: "w1",
        modelSlug: "coffee",
        filter: { name: "Latte" },
        stockState: "in",
        sort: "price_desc",
        limit: 1,
        locale: "pl",
        ...window,
      })),
    );
    expect(
      calls[0]?.query,
      "Fetching variants under each card exceeds delivery cost",
    ).not.toMatch(/\bvariants\b/);
    expect(calls[0]?.query).toContain("variantPriceRange");
    const ids = [];
    for await (const row of products.iterate({ modelSlug: "coffee", limit: 1 }))
      ids.push(row.id);
    expect(ids).toEqual(["p1", "p2"]);
  });

  it("does not interpret a non-product record as a product by id", async () => {
    const { client } = shop(() => ({
      public: {
        model: {
          recordsByIds: [{ id: "p", modelId: "people" }],
          definitions: [{ id: "people", slug: "people", productRoles: null }],
        },
      },
    }));
    expect(await client.commerce.products.get("p")).toBeNull();
  });

  it("keeps product reads separate from the bounded variant page, including preview", async () => {
    const { calls, client } = shop(({ name, variables }) => {
      if (name === "ModelIdentities")
        return {
          public: {
            model: {
              definitions: [
                {
                  id: "coffee",
                  slug: "coffee",
                  productRoles: { price: "price" },
                },
              ],
            },
          },
        };
      const product = {
        modelId: "coffee",
        id: "p1",
        available: 0,
        variantCount: 6,
        variantPriceRange: { min: 500, max: 800 },
      };
      const row =
        name === "CommerceProduct"
          ? product
          : {
              variantCount: 6,
              variants: [{ id: "v6", price: 800, inventory: null }],
            };
      return {
        public: {
          model: {
            recordsByIds: variables.ids?.toString() === "p1" ? [row] : [],
          },
        },
      };
    });
    const products = client.with({ draftSecret: "preview", preview: true })
      .commerce.products;
    expect((await products.get("p1"))?.available).toBe(0);
    expect(calls[0]?.variables).toEqual({
      workspaceId: "w1",
      ids: ["p1"],
      locale: "pl",
      previewSecret: "preview",
    });
    expect(calls[0]?.query).not.toMatch(/\bvariants\b/);
    expect(await products.get("missing")).toBeNull();
    const page = await products.variants("p1", { offset: 5 });
    expect(page).toEqual({
      items: [{ id: "v6", price: 800, inventory: null }],
      total: 6,
      hasMore: false,
    });
    expect(
      calls[3]?.variables,
      "A 50-row recordsByIds multiplier makes unbounded detail pages too expensive",
    ).toEqual({
      workspaceId: "w1",
      ids: ["p1"],
      offset: 5,
      limit: 5,
      previewSecret: "preview",
    });
    expect(calls[3]?.query).toContain("selectedOptions");
    expect(calls[3]?.query).toContain("tiers");
    await expect(products.variants("p1", { limit: 6 })).rejects.toThrow(
      RangeError,
    );
    await expect(products.variants("p1", { offset: -1 })).rejects.toThrow(
      RangeError,
    );
    expect(calls).toHaveLength(4);
  });
});

describe("commerce.prices", () => {
  it("keeps buyer prices private and preserves withheld prices on the public channel", async () => {
    const { client, calls } = shop(({ name }) =>
      name === "BuyerPrices"
        ? {
            account: {
              prices: [
                {
                  recordId: "p1",
                  variantKey: "v1",
                  price: 199,
                  currency: "EUR",
                },
              ],
            },
          }
        : {
            public: {
              pricing: {
                prices: {
                  priceWithheld: "MEMBERS_ONLY",
                  items: [{ record: { id: "p1" }, price: null }],
                },
              },
            },
          },
    );
    const items = [{ recordId: "p1", variantKey: "v1" }];
    const prices = client.commerce.prices;
    const buyer = await prices.buyer({ items, accessToken: "member" });
    expect(buyer[0]?.price).toBe(199);
    expect(calls[0]?.headers.authorization).toBe("Bearer member");
    expect(calls[0]?.cache).toBe("no-store");
    expect(calls[0]?.variables).toEqual({
      workspaceId: "w1",
      channel: "retail",
      items,
    });
    const result = await prices.public({ items, channel: "wholesale" });
    expect(result.priceWithheld).toBe("MEMBERS_ONLY");
    expect(result.items[0]?.price).toBeNull();
    expect(
      calls[1]?.headers.authorization,
      "A member request must not change the next public request",
    ).toBeUndefined();
    expect(calls[1]?.variables).toEqual({
      workspaceId: "w1",
      channel: "wholesale",
      locale: "pl",
      items,
    });
  });

  it("refuses a missing channel or member and over-limit price batches before transport", async () => {
    const { client, calls } = shop(() => {
      throw new Error("unexpected call");
    });
    const prices = client.with({ channel: undefined }).commerce.prices;
    const items = Array.from({ length: 101 }, (_, index) => ({
      recordId: String(index),
    }));
    await expect(prices.public({ items: items.slice(0, 1) })).rejects.toThrow(
      /channel/,
    );
    await expect(
      prices.buyer({ items: items.slice(0, 1), accessToken: " " }),
    ).rejects.toThrow(/access token/);
    await expect(
      prices.public({ items: items.slice(0, 51), channel: "retail" }),
    ).rejects.toThrow(/50/);
    await expect(
      prices.buyer({ items, accessToken: "member" }),
    ).rejects.toThrow(/100/);
    expect(calls).toEqual([]);
  });
});

describe("commerce.cart", () => {
  it("quotes the shopper's quantity and currency without a cart write or a cached price", async () => {
    const quote = {
      workspaceId: "w1", channel: "retail", recordId: "p1",
      variantKey: "size=L", quantity: 5, currency: "PLN", unitPrice: 350,
      subtotal: 1750, tierMinQty: 5, pricesIncludeTax: true, memberPriceContext: true,
    };
    const { client, calls } = shop(() => ({ cart: { quote } }));
    const input = { recordId: "p1", quantity: 5, currency: "PLN", variantSelections: { size: "L" } };
    const result = await client.commerce.cart.quote(input, { headers: { "x-shopper": "guest-1" } });
    expect(result).toEqual(quote);
    expectTypeOf(result.tierMinQty).toEqualTypeOf<number | null>();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      name: "CommerceCartQuote", cache: "no-store",
      headers: { "x-shopper": "guest-1" },
      variables: { ...input, workspaceId: "w1", channel: "retail" },
    });
    expect(getOperationAST(parse(calls[0]!.query))?.operation).toBe("query");
  });

  it("uses the session, injects scope into input and top-level variables, and keeps checkout confirmation", async () => {
    const { client, calls } = shop(({ name }) => {
      const key: Record<string, string> = {
        CommerceCart: "get",
        CommerceCartAdd: "addItem",
        CommerceCartUpdate: "updateItem",
        CommerceCartRemove: "removeItem",
        CommerceCheckout: "checkout",
      };
      return {
        cart: {
          [key[name]!]:
            name === "CommerceCheckout"
              ? { id: "order", accessToken: "confirmation" }
              : { id: name },
        },
      };
    });
    const cart = client.with({ headers: { "x-session-test": "session1" } })
      .commerce.cart;
    const add = {
      recordId: "p1",
      quantity: 2,
      variantSelections: { size: "L" },
    };
    const checkout = {
      customerEmail: "buyer@example.test",
      expectedTotal: 1250,
    };
    expect((await cart.get()).id).toBe("CommerceCart");
    expect((await cart.addItem(add)).id).toBe("CommerceCartAdd");
    expect((await cart.updateItem("line", { quantity: 3 })).id).toBe(
      "CommerceCartUpdate",
    );
    expect((await cart.removeItem("line")).id).toBe("CommerceCartRemove");
    expect((await cart.checkout(checkout)).accessToken).toBe("confirmation");
    const scope = { channel: "retail", workspaceId: "w1" };
    expect(
      calls.map((c) => c.variables),
      "Cart mutations must stay in the same shopper's workspace and channel",
    ).toEqual([
      scope,
      { input: { ...scope, ...add } },
      { input: { ...scope, itemId: "line", quantity: 3 } },
      { ...scope, itemId: "line" },
      { input: { ...scope, ...checkout } },
    ]);
    for (const call of calls) {
      expect(call.headers["x-session-test"]).toBe("session1");
      expect(call.cache).toBe("no-store");
    }
  });

  it("does not cache an anonymous cart or retry a mutation after a 503", async () => {
    const { client, calls } = shop(({ name }) =>
      name === "CommerceCart"
        ? { cart: { get: { id: "empty", currency: null, itemCount: 0 } } }
        : new Response("busy", { status: 503 }),
    );
    const cart = client.commerce.cart;
    expect((await cart.get()).currency).toBeNull();
    expect(calls[0]?.cache).toBe("no-store");
    await expect(
      cart.addItem({ recordId: "p1", quantity: 1 }, { retry: "interactive" }),
    ).rejects.toMatchObject({ status: 503 });
    expect(
      calls.map((c) => c.name),
      "Retrying addItem can double a basket quantity",
    ).toEqual(["CommerceCart", "CommerceCartAdd"]);
  });

  it("retains quantity, line and channel diagnostics through CmssyError", async () => {
    const rule = {
      reason: "QUANTITY_NOT_ON_STEP",
      quantity: 5,
      minQuantity: 2,
      maxQuantity: 10,
      increment: 2,
      itemId: "line",
    };
    const { client } = shop(({ name }) =>
      Response.json({
        errors: [
          {
            message: "rejected",
            extensions:
              name === "CommerceCheckout"
                ? { code: "CONFLICT", ...rule }
                : {
                    code: "NOT_APPLICABLE",
                    reason: "MEMBERS_ONLY",
                    channel: "retail",
                  },
          },
        ],
      }),
    );
    const cart = client.commerce.cart;
    const error: unknown = await cart
      .checkout({ customerEmail: "buyer@example.test" })
      .catch((e) => e);
    expect(isCmssyError(error, "CONFLICT")).toBe(true);
    expect(checkoutErrorReason(error)).toBe("QUANTITY_NOT_ON_STEP");
    expect(checkoutErrorItemId(error)).toBe("line");
    expect(quantityRuleViolation(error)).toEqual(rule);
    const refusal: unknown = await cart.get().catch((e) => e);
    expect(channelRefusal(refusal)).toEqual({
      channel: "retail",
      reason: "MEMBERS_ONLY",
    });
  });
});
