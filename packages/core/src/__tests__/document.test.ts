import { parse, print } from "graphql";
import { describe, expect, it } from "vitest";

import {
  DELIVERY_RECORDS_BY_IDS_QUERY,
  RECORDS_BY_IDS_QUERY,
} from "../data/block-content";
import {
  BUYER_CATALOG_PRICES_QUERY,
  BUYER_PRICES_QUERY,
  DELIVERY_BUYER_CATALOG_PRICES_QUERY,
  DELIVERY_BUYER_PRICES_QUERY,
} from "../data/buyer-prices";
import { documentText, withoutWorkspaceId } from "../data/document";
import {
  DELIVERY_PUBLIC_CATALOG_PRICES_QUERY,
  DELIVERY_PUBLIC_PRICES_QUERY,
  PUBLIC_CATALOG_PRICES_QUERY,
  PUBLIC_PRICES_QUERY,
} from "../data/public-prices";
import { DELIVERY_RECORDS_QUERY, MODEL_RECORDS_QUERY } from "../data/queries";

function inlined(source: string): unknown {
  return JSON.parse(JSON.stringify(parse(source)));
}

class TypedDocumentString {
  constructor(private readonly source: string) {}
  toString(): string {
    return this.source;
  }
}

const CASES: Array<[string, string]> = [
  [
    "a query with variables and arguments",
    `query PublicPageMeta($workspaceSlug: String!, $slug: String!) {
      public { page { get(workspaceSlug: $workspaceSlug, slug: $slug) { seoTitle seoKeywords } } }
    }`,
  ],
  [
    "an alias, a default value and a list type",
    `query Products($limit: Int = 24, $ids: [String!]!) {
      items: products(limit: $limit, ids: $ids) { id }
    }`,
  ],
  [
    "literal arguments of every scalar kind",
    `query Literals {
      search(text: "hi", count: 3, ratio: 1.5, on: true, missing: null, kind: DRAFT, tags: ["a", "b"], where: { slug: "x", nested: { n: 1 } }) { id }
    }`,
  ],
  [
    "a mutation with an input object variable",
    `mutation AddToCart($input: AddToCartInput!) { cart { addItem(input: $input) { id } } }`,
  ],
  [
    "fragments, spreads and inline fragments",
    `query WithFragments {
      page { ...PageFields ... on Article { body } }
    }
    fragment PageFields on Page { id slug }`,
  ],
  [
    "directives",
    `query Directed($skipIt: Boolean!) { page @include(if: $skipIt) { id @skip(if: $skipIt) } }`,
  ],
  ["an anonymous query", `{ page { id } }`],
];

describe("documentText", () => {
  it("returns a plain string untouched", () => {
    expect(documentText("query { a }")).toBe("query { a }");
  });

  it("reads a TypedDocumentString through toString()", () => {
    const document = new TypedDocumentString("query Named { a }");
    expect(documentText(document)).toBe("query Named { a }");
  });

  it("prefers the source a parsed document carries", () => {
    const source = "query Parsed { page { id } }";
    expect(documentText(parse(source))).toBe(source);
  });

  describe("printing an inlined AST (no loc, as codegen emits)", () => {
    for (const [label, source] of CASES) {
      it(`re-parses to the same document: ${label}`, () => {
        const printed = documentText(inlined(source));
        expect(print(parse(printed))).toBe(print(parse(source)));
      });
    }
  });

  it("refuses a value it cannot read a query out of", () => {
    expect(() => documentText({ not: "a document" })).toThrow(/document/i);
    expect(() => documentText(undefined)).toThrow(/document/i);
  });
});

const DERIVED: Array<[string, string, string, [string, string]]> = [
  [
    "PublicModelRecords",
    MODEL_RECORDS_QUERY,
    DELIVERY_RECORDS_QUERY,
    ["$workspaceId: String!, ", "workspaceId: $workspaceId, "],
  ],
  [
    "PublicRecordsByIds",
    RECORDS_BY_IDS_QUERY,
    DELIVERY_RECORDS_BY_IDS_QUERY,
    ["$workspaceId: String!, ", "workspaceId: $workspaceId, "],
  ],
  [
    "PublicPrices",
    PUBLIC_PRICES_QUERY,
    DELIVERY_PUBLIC_PRICES_QUERY,
    ["  $workspaceId: String!\n", "        workspaceId: $workspaceId\n"],
  ],
  [
    "BuyerPrices",
    BUYER_PRICES_QUERY,
    DELIVERY_BUYER_PRICES_QUERY,
    ["  $workspaceId: ID!\n", "      workspaceId: $workspaceId\n"],
  ],
  [
    "PublicCatalogPrices",
    PUBLIC_CATALOG_PRICES_QUERY,
    DELIVERY_PUBLIC_CATALOG_PRICES_QUERY,
    ["  $workspaceId: String!\n", "        workspaceId: $workspaceId\n"],
  ],
  [
    "BuyerCatalogPrices",
    BUYER_CATALOG_PRICES_QUERY,
    DELIVERY_BUYER_CATALOG_PRICES_QUERY,
    ["  $workspaceId: ID!\n", "      workspaceId: $workspaceId\n"],
  ],
];

describe("withoutWorkspaceId", () => {
  it("removes a declaration and an argument written on one line", () => {
    expect(
      withoutWorkspaceId(`query Records($workspaceId: String!, $slug: String!) {
  public { model { records(workspaceId: $workspaceId, modelSlug: $slug) { total } } }
}`),
    ).toBe(`query Records($slug: String!) {
  public { model { records(modelSlug: $slug) { total } } }
}`);
  });

  it("removes a declaration and an argument written on their own lines", () => {
    expect(
      withoutWorkspaceId(`query Prices(
  $workspaceId: ID!
  $items: [PriceQueryItem!]!
) {
  account {
    prices(
      workspaceId: $workspaceId
      items: $items
    ) {
      price
    }
  }
}`),
    ).toBe(`query Prices(
  $items: [PriceQueryItem!]!
) {
  account {
    prices(
      items: $items
    ) {
      price
    }
  }
}`);
  });

  it("removes the argument from every field that takes it", () => {
    expect(
      withoutWorkspaceId(`query Two($workspaceId: String!, $a: String!, $b: String!) {
  public { page { byType(workspaceId: $workspaceId, parentSlug: $a) { total } other: byType(workspaceId: $workspaceId, parentSlug: $b) { total } } }
}`),
    ).toBe(`query Two($a: String!, $b: String!) {
  public { page { byType(parentSlug: $a) { total } other: byType(parentSlug: $b) { total } } }
}`);
  });

  it("keeps a selected field of the same name", () => {
    expect(
      withoutWorkspaceId(
        "query Quote($workspaceId: ID!, $recordId: ID!) { cart { quote(workspaceId: $workspaceId, recordId: $recordId) { workspaceId channel } } }",
      ),
    ).toBe(
      "query Quote($recordId: ID!) { cart { quote(recordId: $recordId) { workspaceId channel } } }",
    );
  });

  it("returns a document that never declared it untouched", () => {
    const source = "query Form($formId: ID!) { public { form { get(formId: $formId) { id } } } }";
    expect(withoutWorkspaceId(source)).toBe(source);
  });

  it.each([
    [
      "the variable first and the argument last",
      "query A($workspaceId: String!, $a: Int) { list(a: $a, workspaceId: $workspaceId) { id } }",
    ],
    [
      "the variable last and the argument first",
      "query A($a: Int, $workspaceId: String!) { list(workspaceId: $workspaceId, a: $a) { id } }",
    ],
    [
      "the only variable, on its own line",
      "query A(\n  $workspaceId: String!\n) { list(workspaceId: $workspaceId, a: 1) { id } }",
    ],
    [
      "the only argument, on its own line",
      "query A($workspaceId: String!, $a: Int) { list(\n  workspaceId: $workspaceId\n) { id } }",
    ],
    [
      "the only variable, on one line",
      "query A($workspaceId: String!) { list(workspaceId: $workspaceId) { id } }",
    ],
  ])("refuses a document it cannot rewrite: %s", (_shape, text) => {
    expect(() => withoutWorkspaceId(text)).toThrow(
      new TypeError("cmssy: cannot take $workspaceId out of this document"),
    );
  });

  it.each(DERIVED)(
    "%s as the v20 client sends it is the exported text less the declaration and the argument",
    (_name, source, derived, [declaration, argument]) => {
      expect(source.split(declaration)).toHaveLength(2);
      expect(source.split(argument)).toHaveLength(2);
      expect(derived).toBe(source.replace(declaration, "").replace(argument, ""));
      expect(derived).not.toContain("workspaceId");
    },
  );
});
