import { readFileSync } from "node:fs";
import { buildSchema, isEnumType } from "graphql";
import { describe, expect, it } from "vitest";
import type { FetchLike } from "../content/content-client";
import {
  CMSSY_BUYER_PRICES_MAX_ITEMS,
  getBuyerCatalogPrices,
  getBuyerPrices,
  priceDisplayModeValues,
  priceListSourceValues,
  taxTreatmentKindValues,
  type CmssyBuyerCatalogPage,
  type CmssyBuyerPrice,
} from "../data/buyer-prices";
import {
  channelRefusal,
  channelRefusalReasonValues,
  checkoutErrorItemId,
  checkoutErrorReason,
  checkoutErrorReasonValues,
  quantityRuleReasonValues,
  quantityRuleViolation,
} from "../data/checkout-errors";
import { graphqlRequest } from "../data/graphql-request";
import { CmssyGraphqlError, CmssyRequestError } from "../data/http";

const config = {
  apiUrl: "https://api.test/graphql",
  org: "acme",
  workspaceSlug: "ws",
};

interface Call {
  url: string;
  headers: Record<string, string>;
  query: string;
  variables: Record<string, unknown>;
}

function capturingFetch(payload: unknown): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, headers: init.headers, ...JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => payload };
  };
  return { fetch, calls };
}

const RANGE: CmssyBuyerPrice = {
  recordId: "p1",
  variantKey: null,
  currency: "EUR",
  price: 900,
  priceMax: 1200,
  listed: true,
  basePrice: 1000,
  source: "price_list_percent",
  listSource: "COMPANY",
  minQuantity: 6,
  maxQuantity: 120,
  increment: 6,
  tiers: [],
  displayMode: "net",
  taxRate: 23,
  taxTreatmentKind: "standard",
  priceAmount: { net: 900, tax: 207, gross: 1107 },
  priceMaxAmount: { net: 1200, tax: 276, gross: 1476 },
  basePriceAmount: { net: 1000, tax: 230, gross: 1230 },
};

const VARIANT: CmssyBuyerPrice = {
  recordId: "p2",
  variantKey: "v1",
  currency: "EUR",
  price: 500,
  priceMax: null,
  listed: false,
  basePrice: 500,
  source: "catalogue",
  listSource: null,
  minQuantity: 1,
  maxQuantity: 99,
  increment: 1,
  tiers: [{ minQty: 10, price: 450 }],
  displayMode: "gross",
  taxRate: 0,
  taxTreatmentKind: "reverse_charge",
  priceAmount: { net: 500, tax: 0, gross: 500 },
  priceMaxAmount: null,
  basePriceAmount: { net: 500, tax: 0, gross: 500 },
};

describe("getBuyerPrices", () => {
  it("asks the org-scoped delivery route with the member's token and returns the rows", async () => {
    const { fetch, calls } = capturingFetch({
      data: { account: { prices: [RANGE, VARIANT] } },
    });

    const prices = await getBuyerPrices(
      config,
      [{ recordId: "p1" }, { recordId: "p2", variantKey: "v1" }],
      { workspaceId: "w1", accessToken: "tok", fetch },
    );

    expect(prices).toEqual([RANGE, VARIANT]);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.test/public/acme/ws/graphql");
    expect(calls[0]?.headers.authorization).toBe("Bearer tok");
    expect(calls[0]?.headers["x-workspace-id"]).toBe("w1");
    expect(calls[0]?.query).toContain("query BuyerPrices");
    expect(calls[0]?.query).toMatch(/minQuantity\s+maxQuantity\s+increment/);
    expect(calls[0]?.query).toMatch(/displayMode\s+taxRate\s+taxTreatmentKind\s+priceAmount/);
    expect(calls[0]?.query).toMatch(/priceAmount\s*\{\s*net\s+tax\s+gross\s*\}/);
    expect(calls[0]?.query).toMatch(/priceMaxAmount\s*\{\s*net\s+tax\s+gross\s*\}/);
    expect(calls[0]?.query).toMatch(/basePriceAmount\s*\{\s*net\s+tax\s+gross\s*\}/);
    expect(calls[0]?.variables).toEqual({
      workspaceId: "w1",
      items: [{ recordId: "p1" }, { recordId: "p2", variantKey: "v1" }],
    });
  });

  it("names no workspace when the call gives none", async () => {
    const { fetch, calls } = capturingFetch({
      data: { account: { prices: [RANGE] } },
    });

    await getBuyerPrices(config, [{ recordId: "p1" }], {
      accessToken: "tok",
      fetch,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers.authorization).toBe("Bearer tok");
    expect(calls[0]?.headers).not.toHaveProperty("x-workspace-id");
    expect(calls[0]?.query).not.toContain("workspaceId");
    expect(calls[0]?.variables).toEqual({ items: [{ recordId: "p1" }] });
  });

  it("prices on the config's channel, declared and passed through to account.prices", async () => {
    const { fetch, calls } = capturingFetch({
      data: { account: { prices: [RANGE] } },
    });

    await getBuyerPrices(
      { ...config, channel: "horeca" },
      [{ recordId: "p1" }],
      { workspaceId: "w1", accessToken: "tok", fetch },
    );

    expect(calls[0]?.query).toMatch(/\$channel: String\b/);
    expect(calls[0]?.query).toMatch(/prices\([^)]*channel: \$channel/);
    expect(calls[0]?.query).toMatch(/source\s+listSource\s+minQuantity/);
    expect(calls[0]?.variables).toEqual({
      workspaceId: "w1",
      items: [{ recordId: "p1" }],
      channel: "horeca",
    });
  });

  it("lets the call pick another channel, or none with null, over the config's", async () => {
    const { fetch, calls } = capturingFetch({
      data: { account: { prices: [] } },
    });
    const onHoreca = { ...config, channel: "horeca" };

    await getBuyerPrices(onHoreca, [{ recordId: "p1" }], {
      workspaceId: "w1",
      accessToken: "tok",
      channel: "retail",
      fetch,
    });
    await getBuyerPrices(onHoreca, [{ recordId: "p1" }], {
      workspaceId: "w1",
      accessToken: "tok",
      channel: null,
      fetch,
    });

    expect(calls[0]?.variables.channel).toBe("retail");
    expect(calls[1]?.variables.channel).toBeNull();
  });

  it("passes previewSecret to account.prices only when it is set", async () => {
    const { fetch, calls } = capturingFetch({
      data: { account: { prices: [] } },
    });
    const options = { workspaceId: "w1", accessToken: "tok", fetch };

    await getBuyerPrices(config, [{ recordId: "p1" }], {
      ...options,
      previewSecret: "draft-1",
    });
    await getBuyerPrices(config, [{ recordId: "p1" }], options);
    await getBuyerPrices(config, [{ recordId: "p1" }], {
      ...options,
      previewSecret: "",
    });

    expect(calls[0]?.query).toMatch(/\$previewSecret: String\b/);
    expect(calls[0]?.query).toMatch(/prices\([^)]*previewSecret: \$previewSecret/);
    expect(calls[0]?.variables.previewSecret).toBe("draft-1");
    expect(calls[1]?.variables).not.toHaveProperty("previewSecret");
    expect(calls[2]?.variables).not.toHaveProperty("previewSecret");
  });

  it("drops an empty or null variantKey rather than sending it", async () => {
    const { fetch, calls } = capturingFetch({
      data: { account: { prices: [] } },
    });

    await getBuyerPrices(
      config,
      [
        { recordId: "p1", variantKey: null },
        { recordId: "p2", variantKey: "" },
      ],
      { workspaceId: "w1", accessToken: "tok", fetch },
    );

    expect(calls[0]?.variables.items).toEqual([
      { recordId: "p1" },
      { recordId: "p2" },
    ]);
  });

  it("sends nothing for an empty list", async () => {
    const { fetch, calls } = capturingFetch({});

    const prices = await getBuyerPrices(config, [], {
      workspaceId: "w1",
      accessToken: "tok",
      fetch,
    });

    expect(prices).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("refuses more items than one request carries, before the network", async () => {
    const { fetch, calls } = capturingFetch({});
    const items = Array.from(
      { length: CMSSY_BUYER_PRICES_MAX_ITEMS + 1 },
      (_, i) => ({ recordId: `p${i}` }),
    );

    await expect(
      getBuyerPrices(config, items, {
        workspaceId: "w1",
        accessToken: "tok",
        fetch,
      }),
    ).rejects.toThrow(/at most 100 items, got 101/);
    expect(calls).toHaveLength(0);
  });

  it("accepts exactly the limit", async () => {
    const { fetch, calls } = capturingFetch({
      data: { account: { prices: [] } },
    });
    const items = Array.from(
      { length: CMSSY_BUYER_PRICES_MAX_ITEMS },
      (_, i) => ({
        recordId: `p${i}`,
      }),
    );

    await getBuyerPrices(config, items, {
      workspaceId: "w1",
      accessToken: "tok",
      fetch,
    });

    expect(calls).toHaveLength(1);
  });

  it("refuses an anonymous call instead of sending a request with no member", async () => {
    const { fetch, calls } = capturingFetch({});

    await expect(
      getBuyerPrices(config, [{ recordId: "p1" }], {
        workspaceId: "w1",
        accessToken: "",
        fetch,
      }),
    ).rejects.toThrow(/accessToken/);
    expect(calls).toHaveLength(0);
  });

  it("surfaces a refused session as a GraphQL error", async () => {
    const { fetch } = capturingFetch({
      errors: [
        { message: "Not signed in", extensions: { code: "UNAUTHENTICATED" } },
      ],
    });

    const error = await getBuyerPrices(config, [{ recordId: "p1" }], {
      workspaceId: "w1",
      accessToken: "stale",
      fetch,
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CmssyGraphqlError);
    expect((error as CmssyGraphqlError).code).toBe("UNAUTHENTICATED");
  });
});

async function checkoutFailure(
  extensions: Record<string, unknown>,
): Promise<unknown> {
  const { fetch } = capturingFetch({
    errors: [{ message: "checkout refused", extensions }],
  });
  return graphqlRequest(
    config,
    "mutation Checkout { cart { checkout { id } } }",
    {},
    { public: true, fetch },
  ).catch((e: unknown) => e);
}

describe("checkoutErrorReason", () => {
  it.each(checkoutErrorReasonValues)(
    "names %s from the error's extensions",
    async (reason) => {
      const error = await checkoutFailure({ code: "CONFLICT", reason });

      expect(checkoutErrorReason(error)).toBe(reason);
      expect((error as CmssyGraphqlError).reason).toBe(reason);
    },
  );

  it("keeps the rest of the extensions readable, like the stale line's itemId", async () => {
    const error = (await checkoutFailure({
      code: "CONFLICT",
      reason: "CART_CURRENCY_CHANGED",
      itemId: "line-1",
    })) as CmssyGraphqlError;

    expect(error.errors[0]?.extensions?.itemId).toBe("line-1");
  });

  it("names BUYER_CHANGED, the cart restamped for another buyer at checkout", async () => {
    const error = await checkoutFailure({
      code: "CONFLICT",
      reason: "BUYER_CHANGED",
    });

    expect(checkoutErrorReason(error)).toBe("BUYER_CHANGED");
  });

  it("names TAX_TREATMENT_CHANGED, the checkout address taxing the order unlike the cart", async () => {
    const error = await checkoutFailure({
      code: "CONFLICT",
      reason: "TAX_TREATMENT_CHANGED",
    });

    expect(checkoutErrorReason(error)).toBe("TAX_TREATMENT_CHANGED");
  });

  it("names DISCOUNT_UNAVAILABLE, the applied code no longer redeemable at checkout", async () => {
    const error = await checkoutFailure({
      code: "NOT_APPLICABLE",
      reason: "DISCOUNT_UNAVAILABLE",
    });

    expect(checkoutErrorReason(error)).toBe("DISCOUNT_UNAVAILABLE");
    expect((error as CmssyGraphqlError).code).toBe("NOT_APPLICABLE");
  });

  it("names NO_PRICE_IN_CURRENCY, a product with no price in the channel's currency, and keeps what it names", async () => {
    const error = (await checkoutFailure({
      code: "NOT_APPLICABLE",
      reason: "NO_PRICE_IN_CURRENCY",
      currency: "EUR",
      recordId: "p1",
      variantKey: null,
    })) as CmssyGraphqlError;

    expect(checkoutErrorReason(error)).toBe("NO_PRICE_IN_CURRENCY");
    expect(error.errors[0]?.extensions).toMatchObject({
      currency: "EUR",
      recordId: "p1",
    });
  });

  it("lists every cart currency reason @cmssy/types names", () => {
    expect(checkoutErrorReasonValues).toEqual(
      expect.arrayContaining(["CART_CURRENCY_CHANGED", "NO_PRICE_IN_CURRENCY"]),
    );
  });

  it("returns undefined for a reason that is not a checkout reason", async () => {
    const error = await checkoutFailure({
      code: "FORBIDDEN",
      reason: "COMPANY_PERMISSION_REQUIRED",
    });

    expect(checkoutErrorReason(error)).toBeUndefined();
  });

  it("returns undefined for an error without a reason, and for non-GraphQL errors", async () => {
    expect(
      checkoutErrorReason(await checkoutFailure({ code: "BAD_USER_INPUT" })),
    ).toBeUndefined();
    expect(
      checkoutErrorReason(new CmssyRequestError("down", 503)),
    ).toBeUndefined();
    expect(checkoutErrorReason(new Error("CART_REPRICED"))).toBeUndefined();
    expect(checkoutErrorReason(undefined)).toBeUndefined();
    expect(
      checkoutErrorReason({
        errors: [{ extensions: { reason: "CART_REPRICED" } }],
      }),
    ).toBeUndefined();
  });
});

describe("checkoutErrorItemId", () => {
  it("names the unpublished line a PRODUCT_NOT_SOLD refusal points at", async () => {
    const error = await checkoutFailure({
      code: "CONFLICT",
      reason: "PRODUCT_NOT_SOLD",
      itemId: "line-7",
    });

    expect(checkoutErrorReason(error)).toBe("PRODUCT_NOT_SOLD");
    expect(checkoutErrorItemId(error)).toBe("line-7");
  });

  it("returns undefined when the refusal names no line", async () => {
    expect(
      checkoutErrorItemId(
        await checkoutFailure({ code: "CONFLICT", reason: "CART_REPRICED" }),
      ),
    ).toBeUndefined();
    expect(
      checkoutErrorItemId(
        await checkoutFailure({
          code: "CONFLICT",
          reason: "PRODUCT_NOT_SOLD",
          itemId: 7,
        }),
      ),
    ).toBeUndefined();
  });

  it("ignores an itemId on an error that is not a checkout refusal", async () => {
    expect(
      checkoutErrorItemId(
        await checkoutFailure({ code: "NOT_FOUND", itemId: "line-7" }),
      ),
    ).toBeUndefined();
    expect(checkoutErrorItemId(new Error("PRODUCT_NOT_SOLD"))).toBeUndefined();
    expect(
      checkoutErrorItemId({
        errors: [{ extensions: { reason: "PRODUCT_NOT_SOLD", itemId: "x" } }],
      }),
    ).toBeUndefined();
  });
});

describe("quantityRuleViolation", () => {
  it.each(quantityRuleReasonValues)(
    "reads %s with the rule the quantity broke",
    async (reason) => {
      const error = await checkoutFailure({
        code: "CONFLICT",
        reason,
        quantity: 7,
        minQuantity: 6,
        maxQuantity: 120,
        increment: 6,
        itemId: "line-1",
      });

      expect(checkoutErrorReason(error)).toBe(reason);
      expect(quantityRuleViolation(error)).toEqual({
        reason,
        quantity: 7,
        minQuantity: 6,
        maxQuantity: 120,
        increment: 6,
        itemId: "line-1",
      });
    },
  );

  it("gives a null itemId when an add or update refused the quantity", async () => {
    const error = await checkoutFailure({
      code: "LIMIT_EXCEEDED",
      reason: "QUANTITY_ABOVE_MAX",
      quantity: 200,
      minQuantity: 1,
      maxQuantity: 120,
      increment: 1,
    });

    expect(quantityRuleViolation(error)?.itemId).toBeNull();
  });

  it("returns undefined for another reason, a missing bound, or a non-GraphQL error", async () => {
    expect(
      quantityRuleViolation(
        await checkoutFailure({ code: "CONFLICT", reason: "CART_REPRICED" }),
      ),
    ).toBeUndefined();
    expect(
      quantityRuleViolation(
        await checkoutFailure({
          code: "BAD_USER_INPUT",
          reason: "QUANTITY_NOT_ON_STEP",
          quantity: 7,
          minQuantity: 1,
          maxQuantity: 99,
        }),
      ),
    ).toBeUndefined();
    expect(quantityRuleViolation(new Error("QUANTITY_BELOW_MIN"))).toBeUndefined();
  });
});

describe("channelRefusal", () => {
  it("names a channel the workspace does not have (BAD_USER_INPUT with extensions.channel)", async () => {
    const error = await checkoutFailure({
      code: "BAD_USER_INPUT",
      channel: "horeka",
    });

    expect(channelRefusal(error)).toEqual({
      reason: "UNKNOWN_CHANNEL",
      channel: "horeka",
    });
  });

  it.each([
    ["MEMBERS_ONLY", "UNAUTHORIZED"],
    ["COMPANY_MEMBERS_ONLY", "FORBIDDEN"],
  ])(
    "names the %s price-access refusal (%s) and its channel",
    async (reason, code) => {
      const error = await checkoutFailure({ code, reason, channel: "horeca" });

      expect(channelRefusal(error)).toEqual({ reason, channel: "horeca" });
      expect(checkoutErrorReason(error)).toBeUndefined();
    },
  );

  it("lists the unknown channel and every price-access refusal", () => {
    expect([...channelRefusalReasonValues].sort()).toEqual(
      ["COMPANY_MEMBERS_ONLY", "MEMBERS_ONLY", "UNKNOWN_CHANNEL"].sort(),
    );
  });

  it("returns undefined for a BAD_USER_INPUT that names no channel", async () => {
    const error = await checkoutFailure({ code: "BAD_USER_INPUT" });

    expect(channelRefusal(error)).toBeUndefined();
  });

  it("returns undefined for an admin publishing conflict that names a channel", async () => {
    const error = await checkoutFailure({
      code: "CONFLICT",
      reason: "CHANNEL_BASE_TAKEN",
      channel: "horeca",
    });

    expect(channelRefusal(error)).toBeUndefined();
  });

  it("returns undefined for an error that is not a GraphQL refusal", () => {
    expect(channelRefusal(new Error("MEMBERS_ONLY"))).toBeUndefined();
  });
});

describe("getBuyerCatalogPrices", () => {
  const PAGE: CmssyBuyerCatalogPage = {
    total: 2,
    hasMore: true,
    currency: "EUR",
    displayMode: "net",
    taxTreatment: {
      kind: "reverse_charge",
      legalNote:
        "Reverse charge - VAT to be accounted for by the customer (Article 196, Directive 2006/112/EC)",
      buyerVatId: "DE123456789",
      buyerVatCountry: "DE",
      sellerCountry: "PL",
      shipToCountry: null,
    },
    items: [
      {
        recordId: "p2",
        currency: "EUR",
        price: 500,
        priceMax: null,
        listed: true,
        basePrice: 3000,
        source: "price_list_entry",
        listSource: "CHANNEL",
        minQuantity: 12,
        maxQuantity: 96,
        increment: 12,
        displayMode: "net",
        taxRate: 0,
        taxTreatmentKind: "reverse_charge",
        priceAmount: { net: 500, tax: 0, gross: 500 },
        priceMaxAmount: null,
        basePriceAmount: { net: 3000, tax: 0, gross: 3000 },
      },
    ],
  };

  it("asks the delivery route with the member's token and the listing's arguments", async () => {
    const { fetch, calls } = capturingFetch({
      data: { account: { catalogPrices: PAGE } },
    });

    const page = await getBuyerCatalogPrices(
      config,
      {
        modelSlug: "products",
        filter: { category: "tools" },
        priceMax: 5000,
        sort: "PRICE_ASC",
        limit: 1,
      },
      { workspaceId: "w1", accessToken: "tok", fetch },
    );

    expect(page).toEqual(PAGE);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://api.test/public/acme/ws/graphql");
    expect(calls[0]?.headers.authorization).toBe("Bearer tok");
    expect(calls[0]?.query).toContain("query BuyerCatalogPrices");
    expect(calls[0]?.query).toMatch(/minQuantity\s+maxQuantity\s+increment/);
    expect(calls[0]?.query).toMatch(
      /hasMore\s+currency\s+displayMode\s+taxTreatment\s*\{\s*kind\s+legalNote\s+buyerVatId\s+buyerVatCountry\s+sellerCountry\s+shipToCountry\s*\}\s*items/,
    );
    expect(calls[0]?.query).toMatch(/displayMode\s+taxRate\s+taxTreatmentKind\s+priceAmount/);
    expect(calls[0]?.variables).toEqual({
      workspaceId: "w1",
      modelSlug: "products",
      filter: { category: "tools" },
      priceMax: 5000,
      sort: "PRICE_ASC",
      limit: 1,
    });
  });

  it("names no workspace when the call gives none", async () => {
    const { fetch, calls } = capturingFetch({
      data: { account: { catalogPrices: PAGE } },
    });

    await getBuyerCatalogPrices(
      config,
      { modelSlug: "products" },
      { accessToken: "tok", fetch },
    );

    expect(calls[0]?.headers.authorization).toBe("Bearer tok");
    expect(calls[0]?.headers).not.toHaveProperty("x-workspace-id");
    expect(calls[0]?.query).not.toContain("workspaceId");
    expect(calls[0]?.variables).toEqual({ modelSlug: "products" });
  });

  it("lists on the config's channel", async () => {
    const { fetch, calls } = capturingFetch({
      data: { account: { catalogPrices: PAGE } },
    });

    await getBuyerCatalogPrices(
      { ...config, channel: "horeca" },
      { modelSlug: "products" },
      { workspaceId: "w1", accessToken: "tok", fetch },
    );

    expect(calls[0]?.query).toMatch(/\$channel: String\b/);
    expect(calls[0]?.query).toMatch(/channel: \$channel\s*\)/);
    expect(calls[0]?.variables).toEqual({
      workspaceId: "w1",
      modelSlug: "products",
      channel: "horeca",
    });
  });


  it("passes previewSecret to account.catalogPrices only when it is set", async () => {
    const { fetch, calls } = capturingFetch({
      data: { account: { catalogPrices: PAGE } },
    });
    const options = { workspaceId: "w1", accessToken: "tok", fetch };

    await getBuyerCatalogPrices(
      config,
      { modelSlug: "products" },
      { ...options, previewSecret: "draft-1" },
    );
    await getBuyerCatalogPrices(config, { modelSlug: "products" }, options);

    expect(calls[0]?.query).toMatch(/\$previewSecret: String\b/);
    expect(calls[0]?.query).toMatch(/catalogPrices\([^)]*previewSecret: \$previewSecret/);
    expect(calls[0]?.variables).toEqual({
      workspaceId: "w1",
      modelSlug: "products",
      previewSecret: "draft-1",
    });
    expect(calls[1]?.variables).not.toHaveProperty("previewSecret");
  });

  it("refuses without a member token, before the network", async () => {
    const { fetch, calls } = capturingFetch({});

    await expect(
      getBuyerCatalogPrices(
        config,
        { modelSlug: "products" },
        { workspaceId: "w1", accessToken: "", fetch },
      ),
    ).rejects.toThrow(/accessToken/);
    expect(calls).toHaveLength(0);
  });
});

describe("priceDisplayModeValues", () => {
  it("lists exactly the PriceDisplayMode values the API serves", () => {
    const schema = buildSchema(
      readFileSync(new URL("../../../../schema.graphql", import.meta.url), "utf8"),
    );
    const mode = schema.getType("PriceDisplayMode");

    expect(isEnumType(mode)).toBe(true);
    expect(
      isEnumType(mode) ? mode.getValues().map((v) => v.name).sort() : [],
    ).toEqual([...priceDisplayModeValues].sort());
  });
});

describe("priceListSourceValues", () => {
  it("lists exactly the PriceListSource values the API serves, CHANNEL included", () => {
    const schema = buildSchema(
      readFileSync(new URL("../../../../schema.graphql", import.meta.url), "utf8"),
    );
    const source = schema.getType("PriceListSource");

    expect(isEnumType(source)).toBe(true);
    expect(
      isEnumType(source) ? source.getValues().map((v) => v.name).sort() : [],
    ).toEqual([...priceListSourceValues].sort());
    expect(priceListSourceValues).toContain("CHANNEL");
  });
});

describe("taxTreatmentKindValues", () => {
  it("lists exactly the TaxTreatmentKind values the API serves", () => {
    const schema = buildSchema(
      readFileSync(new URL("../../../../schema.graphql", import.meta.url), "utf8"),
    );
    const kind = schema.getType("TaxTreatmentKind");

    expect(isEnumType(kind)).toBe(true);
    expect(
      isEnumType(kind) ? kind.getValues().map((v) => v.name).sort() : [],
    ).toEqual([...taxTreatmentKindValues].sort());
  });
});
