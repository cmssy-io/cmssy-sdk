import { getOperationAST, parse, visit } from "graphql";
import { describe, expect, it } from "vitest";
import { createClient, type Client, type FetchLike } from "../index";

interface Sent {
  name: string;
  query: string;
  variables: Record<string, unknown>;
  headers: Headers;
}

function pageRow(id: string) {
  return {
    id,
    slug: id,
    fullSlug: "/docs/" + id,
    pageType: "doc",
    displayName: { en: id },
    seoTitle: null,
    seoDescription: null,
    publishedAt: null,
    customFields: [],
  };
}

function pageRows(ids: string[]) {
  return {
    items: ids.map(pageRow),
    total: ids.length,
    hasMore: false,
    nextCursor: null,
  };
}

const record = {
  id: "r1",
  modelId: "m1",
  data: {},
  variantCount: 0,
  variants: [],
};
const page = { id: "page", slug: "/about", blocks: [], publishedBlocks: [] };
const catalog = { items: [], total: 0, hasMore: false };
const cart = { id: "cart" };

function answer(variables: Record<string, unknown>) {
  return {
    public: {
      siteConfig: {
        workspaceId: "ws",
        defaultLanguage: "en",
        enabledLanguages: ["en"],
      },
      page: {
        byType: pageRows(variables.parentSlug === "/docs" ? ["a", "b"] : []),
        branch1: pageRows([]),
        get: page,
        getById: page,
      },
      model: {
        records: { items: [record], total: 1, hasMore: false, nextCursor: null },
        recordsByIds: [record],
        definitions: [
          { id: "m1", slug: "article", productRoles: { price: "price" } },
        ],
      },
      pricing: { catalog, prices: { items: [] } },
      order: { byToken: { id: "order" } },
    },
    account: { catalog, prices: [] },
    cart: {
      quote: { recordId: "r1" },
      get: cart,
      addItem: cart,
      updateItem: cart,
      removeItem: cart,
      checkout: { id: "order" },
    },
  };
}

function recorder() {
  const sent: Sent[] = [];
  const fetch: FetchLike = async (_url, init) => {
    const { query, variables } = JSON.parse(init.body);
    sent.push({
      name: getOperationAST(parse(query))!.name!.value,
      query,
      variables,
      headers: new Headers(init.headers),
    });
    return Response.json({ data: answer(variables) });
  };
  return { sent, fetch };
}

function shop() {
  const { sent, fetch } = recorder();
  const cms = createClient({
    org: "acme",
    workspaceSlug: "shop",
    channel: "retail",
    fetch,
  });
  return { sent, cms };
}

function keysNamedWorkspaceId(value: unknown, path: string): string[] {
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, nested]) => [
    ...(key === "workspaceId" ? [`${path}.${key}`] : []),
    ...keysNamedWorkspaceId(nested, `${path}.${key}`),
  ]);
}

function workspaceIdentifiers({ name, query, variables, headers }: Sent) {
  const found = keysNamedWorkspaceId(variables, `${name} variables`);
  visit(parse(query), {
    VariableDefinition(node) {
      if (node.variable.name.value === "workspaceId")
        found.push(`${name} declares $workspaceId`);
    },
    Argument(node) {
      if (node.name.value === "workspaceId")
        found.push(`${name} passes the argument workspaceId`);
    },
  });
  if (headers.has("x-workspace-id")) found.push(`${name} sets x-workspace-id`);
  return found;
}

type Call = (cms: Client) => Promise<unknown>;
const items = [{ recordId: "r1" }];
const checkout = { customerEmail: "buyer@example.test" };

const methods: Array<[string, Call, string[]]> = [
  ["records.list", (cms) => cms.records.list("article"), ["PublicModelRecords"]],
  [
    "records.list with translations",
    (cms) => cms.records.list("article", { translations: "raw" }),
    ["TranslatedRecords"],
  ],
  [
    "records.get",
    (cms) => cms.records.get("article", "r1"),
    ["PublicRecordsByIds", "ModelIdentities"],
  ],
  [
    "records.get with translations",
    (cms) => cms.records.get("article", "r1", { translations: "raw" }),
    ["TranslatedRecordsByIds", "ModelIdentities"],
  ],
  [
    "records.findOne",
    (cms) => cms.records.findOne("article"),
    ["DeliveryFirstRecord"],
  ],
  [
    "records.findOne with translations",
    (cms) => cms.records.findOne("article", { translations: "localized" }),
    ["TranslatedRecords"],
  ],
  ["pages.get", (cms) => cms.pages.get("/about"), ["PublicPage"]],
  ["pages.getById", (cms) => cms.pages.getById("page"), ["PublicPageById"]],
  [
    "commerce.products.catalog",
    (cms) => cms.commerce.products.catalog({ modelSlug: "product" }),
    ["ProductCatalog"],
  ],
  [
    "commerce.products.catalog for a member",
    (cms) =>
      cms.commerce.products.catalog({
        modelSlug: "product",
        accessToken: "member",
      }),
    ["MemberCatalog"],
  ],
  [
    "commerce.products.get",
    (cms) => cms.commerce.products.get("r1"),
    ["CommerceProduct", "ModelIdentities"],
  ],
  [
    "commerce.products.list",
    (cms) => cms.commerce.products.list({ modelSlug: "product" }),
    ["CommerceProducts"],
  ],
  [
    "commerce.products.variants",
    (cms) => cms.commerce.products.variants("r1"),
    ["CommerceVariants"],
  ],
  [
    "commerce.prices.public",
    (cms) => cms.commerce.prices.public({ items }),
    ["PublicPrices"],
  ],
  [
    "commerce.prices.buyer",
    (cms) => cms.commerce.prices.buyer({ items, accessToken: "member" }),
    ["BuyerPrices"],
  ],
  [
    "commerce.cart.quote",
    (cms) => cms.commerce.cart.quote({ recordId: "r1", quantity: 1 }),
    ["CommerceCartQuote"],
  ],
  ["commerce.cart.get", (cms) => cms.commerce.cart.get(), ["CommerceCart"]],
  [
    "commerce.cart.addItem",
    (cms) => cms.commerce.cart.addItem({ recordId: "r1", quantity: 1 }),
    ["CommerceCartAdd"],
  ],
  [
    "commerce.cart.updateItem",
    (cms) => cms.commerce.cart.updateItem("line", { quantity: 2 }),
    ["CommerceCartUpdate"],
  ],
  [
    "commerce.cart.removeItem",
    (cms) => cms.commerce.cart.removeItem("line"),
    ["CommerceCartRemove"],
  ],
  [
    "commerce.cart.checkout",
    (cms) => cms.commerce.cart.checkout(checkout),
    ["CommerceCheckout"],
  ],
  [
    "commerce.cart.checkout that may wait for stock",
    (cms) =>
      cms.commerce.cart.checkout({
        ...checkout,
        acceptsPendingReservation: true,
      }),
    ["CommercePendingCheckout"],
  ],
  [
    "commerce.orders.get",
    (cms) => cms.commerce.orders.get({ orderId: "order", accessToken: "t" }),
    ["CommerceOrderByToken"],
  ],
];

const walks: Array<[string, Call, string[]]> = [
  [
    "pages.list",
    (cms) => cms.pages.list({ parent: "/docs" }),
    ["DeliveryPages"],
  ],
  [
    "pages.list by cursor",
    (cms) => cms.pages.list({ parent: "/docs", pagination: "cursor" }),
    ["DeliveryPagesCursor"],
  ],
  [
    "pages.iterate",
    async (cms) => {
      const ids: string[] = [];
      for await (const row of cms.pages.iterate({ parent: "/docs" }))
        ids.push(row.id);
      return ids;
    },
    ["DeliveryPages"],
  ],
  [
    "pages.tree",
    (cms) => cms.pages.tree({ parent: "/docs", depth: 2 }),
    ["DeliveryPagesCursor", "DeliveryTreeCursor"],
  ],
  [
    "pages.tree by offset",
    (cms) => cms.pages.tree({ parent: "/docs", depth: 2, pagination: "offset" }),
    ["DeliveryPages", "DeliveryTreeOffset"],
  ],
];

describe("what a v20 client sends for its own resource methods", () => {
  it.each([...methods, ...walks])(
    "%s names no workspace in a variable, an argument, an input or a header",
    async (_name, call, expected) => {
      const { cms, sent } = shop();
      await call(cms);
      expect(
        sent.map((request) => request.name).filter((name) => name !== "PublicSiteConfig"),
      ).toEqual(expected);
      expect(sent.flatMap(workspaceIdentifiers)).toEqual([]);
    },
  );

  it.each(methods)(
    "%s on a client derived for one request sends its own reads and no lookup",
    async (_name, call, expected) => {
      const parent = shop();
      const request = recorder();
      await call(parent.cms.with({ fetch: request.fetch }));
      expect(request.sent.map((sent) => sent.name)).toEqual(expected);
      expect(parent.sent).toEqual([]);
    },
  );
});
