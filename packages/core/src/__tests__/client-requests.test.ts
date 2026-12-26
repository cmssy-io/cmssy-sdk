import { getOperationAST, parse, visit } from "graphql";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createClient,
  type Client,
  type ClientOptions,
  type FetchLike,
} from "../index";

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
const page = {
  id: "page",
  slug: "/about",
  blocks: [],
  publishedBlocks: [],
  devPreviewApplied: true,
};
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
      order: { byToken: { id: "order", payment: { allowed: true } } },
      form: {
        getBySlug: { id: "form", slug: "contact" },
        submit: { success: true, fieldErrors: [] },
      },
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

function recorder(respond: typeof answer | typeof paged = answer) {
  const sent: Sent[] = [];
  const fetch: FetchLike = async (_url, init) => {
    const { query, variables } = JSON.parse(init.body);
    sent.push({
      name: getOperationAST(parse(query))!.name!.value,
      query,
      variables,
      headers: new Headers(init.headers),
    });
    return Response.json({ data: respond(variables) });
  };
  return { sent, fetch };
}

function shop(
  options: Partial<ClientOptions> = {},
  respond: typeof answer | typeof paged = answer,
) {
  const { sent, fetch } = recorder(respond);
  const cms = createClient({
    org: "acme",
    workspaceSlug: "shop",
    channel: "retail",
    fetch,
    ...options,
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
const access = { orderId: "order", accessToken: "t" };
const items = [{ recordId: "r1" }];
const checkout = { customerEmail: "buyer@example.test" };

async function all<Row>(rows: AsyncIterable<Row>): Promise<Row[]> {
  const found: Row[] = [];
  for await (const row of rows) found.push(row);
  return found;
}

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
  [
    "records.iterate",
    (cms) => all(cms.records.iterate("article")),
    ["PublicModelRecords"],
  ],
  ["pages.get", (cms) => cms.pages.get("/about"), ["PublicPage"]],
  ["pages.getById", (cms) => cms.pages.getById("page"), ["PublicPageById"]],
  ["layouts.get", (cms) => cms.layouts.get("/about"), ["PublicPageLayouts"]],
  [
    "forms.get by slug",
    (cms) => cms.forms.get({ slug: "contact" }),
    ["PublicFormBySlug"],
  ],
  [
    "forms.submit by slug",
    (cms) => cms.forms.submit({ slug: "contact" }, { email: "a@example.test" }),
    ["PublicFormId", "SubmitForm"],
  ],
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
    "commerce.products.iterate",
    (cms) => all(cms.commerce.products.iterate({ modelSlug: "product" })),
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
    (cms) => cms.commerce.orders.get(access),
    ["CommerceOrderByToken"],
  ],
  [
    "commerce.orders.waitForStock",
    (cms) => cms.commerce.orders.waitForStock(access),
    ["CommerceOrderByToken"],
  ],
  [
    "commerce.orders.requirePayable",
    (cms) => cms.commerce.orders.requirePayable(access),
    ["CommerceOrderByToken"],
  ],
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
    (cms) => all(cms.pages.iterate({ parent: "/docs" })),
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

const overlays: Array<[string, Call, string[]]> = [
  ["pages.get", (cms) => cms.pages.get("/about"), ["PublicPage"]],
  [
    "pages.getById",
    (cms) => cms.pages.getById("page"),
    ["PublicPageByIdPreview"],
  ],
];

async function sendsNoIdentifier(
  call: Call,
  expected: string[],
  options?: Partial<ClientOptions>,
) {
  const { cms, sent } = shop(options);
  await call(cms);
  expect(sent.map((request) => request.name)).toEqual(expected);
  expect(sent.flatMap(workspaceIdentifiers)).toEqual([]);
  return sent;
}

async function sendsOnlyItsOwnReads(
  call: Call,
  expected: string[],
  options?: Partial<ClientOptions>,
) {
  const parent = shop(options);
  const request = recorder();
  await call(parent.cms.with({ fetch: request.fetch }));
  expect(request.sent.map((sent) => sent.name)).toEqual(expected);
  expect(parent.sent).toEqual([]);
  return request.sent;
}

const later: Array<[string, Call]> = [
  ["records.list", (cms) => next(cms.records.list("article", { limit: 1 }))],
  [
    "records.list with translations",
    (cms) =>
      next(cms.records.list("article", { limit: 1, translations: "raw" })),
  ],
  [
    "pages.list",
    (cms) => next(cms.pages.list({ parent: "/docs", limit: 1 })),
  ],
  [
    "pages.list by cursor",
    (cms) =>
      next(
        cms.pages.list({ parent: "/docs", limit: 1, pagination: "cursor" }),
      ),
  ],
  ["pages.published", (cms) => next(cms.pages.published({ limit: 1 }))],
  [
    "pages.tree",
    (cms) => cms.pages.tree({ parent: "/docs", limit: 60, maxNodes: 60 }),
  ],
  [
    "pages.tree by offset",
    (cms) =>
      cms.pages.tree({
        parent: "/docs",
        limit: 60,
        maxNodes: 60,
        pagination: "offset",
      }),
  ],
  [
    "commerce.products.list",
    (cms) =>
      next(cms.commerce.products.list({ modelSlug: "product", limit: 1 })),
  ],
  [
    "commerce.products.catalog",
    (cms) =>
      next(cms.commerce.products.catalog({ modelSlug: "product", limit: 1 })),
  ],
  [
    "commerce.products.catalog for a member",
    (cms) =>
      next(
        cms.commerce.products.catalog({
          modelSlug: "product",
          accessToken: "member",
          limit: 1,
        }),
      ),
  ],
  ["records.get", (cms) => cms.records.get("article", "r1")],
];

async function next(
  list: Promise<{ next(): Promise<unknown> }>,
): Promise<unknown> {
  return (await list).next();
}

function paged(variables: Record<string, unknown>) {
  const total = 60;
  const start = Number(variables.after ?? variables.offset ?? 0);
  const end = Math.min(total, start + Number(variables.limit ?? 1));
  const more = end < total;
  const window = <Row>(row: (id: string) => Row) => ({
    items: Array.from({ length: end - start }, (_, i) => row(String(start + i))),
    total,
    hasMore: more,
    nextCursor: more ? String(end) : null,
  });
  const first = answer(variables);
  const definitions = start
    ? first.public.model.definitions
    : Array.from({ length: 50 }, (_, i) => ({ id: "other" + i, slug: "other" }));
  const products = { catalog: window((id) => ({ ...record, id })) };
  return {
    ...first,
    public: {
      ...first.public,
      page: {
        byType: window(pageRow),
        listPage: window((id) => ({ id, slug: "/" + id, order: Number(id) })),
      },
      model: {
        records: window((id) => ({ ...record, id })),
        recordsByIds: [record],
        definitions,
      },
      pricing: products,
    },
    account: products,
  };
}

describe("what a v20 client sends for its own resource methods", () => {
  it.each(methods)(
    "%s sends no workspaceId variable, argument or input field and no x-workspace-id header",
    async (_name, call, expected) => {
      await sendsNoIdentifier(call, expected);
    },
  );

  it.each(methods)(
    "%s on a client derived for one request sends its own reads and no lookup",
    async (_name, call, expected) => {
      await sendsOnlyItsOwnReads(call, expected);
    },
  );

  it.each(later)(
    "%s sends no workspace id and no lookup on its later windows",
    async (_name, call) => {
      const { cms, sent } = shop({}, paged);
      await call(cms);
      expect(
        sent.filter(({ variables }) => variables.after || variables.offset),
      ).not.toEqual([]);
      expect(sent.flatMap(workspaceIdentifiers)).toEqual([]);
      expect(sent.map(({ name }) => name)).not.toContain("PublicSiteConfig");
    },
  );

  describe.each([
    ["a preview", { preview: true, draftSecret: "local" }],
    ["an API token", { apiToken: "cs_token" }],
    ["a dev token", { devToken: "cs_dev" }],
  ] as const)("with %s", (_client, options) => {
    beforeEach(() => void vi.stubEnv("NODE_ENV", "development"));
    afterEach(() => void vi.unstubAllEnvs());

    it.each(methods)(
      "%s sends no workspace id and no lookup",
      async (_name, call) => {
        const { cms, sent } = shop(options);
        await call(cms);
        expect(sent).not.toEqual([]);
        expect(sent.flatMap(workspaceIdentifiers)).toEqual([]);
        expect(sent.map(({ name }) => name)).not.toContain("PublicSiteConfig");
      },
    );
  });

  describe("with a dev token in development", () => {
    beforeEach(() => void vi.stubEnv("NODE_ENV", "development"));
    afterEach(() => void vi.unstubAllEnvs());

    it.each(overlays)(
      "%s authorizes the overlay and sends no workspace id",
      async (_name, call, expected) => {
        const [read] = await sendsNoIdentifier(call, expected, { devToken: "cs_dev" });
        expect(read?.headers.get("authorization")).toBe("Bearer cs_dev");
        expect(read?.variables.devPreview).toBe(true);
      },
    );

    it.each(overlays)(
      "%s on a client derived for one request sends its own read and no lookup",
      async (_name, call, expected) => {
        const [read] = await sendsOnlyItsOwnReads(call, expected, { devToken: "cs_dev" });
        expect(read?.headers.get("authorization")).toBe("Bearer cs_dev");
      },
    );
  });
});
