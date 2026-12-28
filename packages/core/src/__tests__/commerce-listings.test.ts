import { readFileSync } from "node:fs";
import { buildSchema, getOperationAST, parse, validate } from "graphql";
import { describe, expect, it, vi } from "vitest";
import {
  createCommerceApi,
  decodeListingCommandPayload,
  isCmssyError,
  type CommerceApi,
} from "../commerce";
import type { FetchLike } from "../index";
import { withListings } from "./listing-schema";

interface Call {
  name: string;
  query: string;
  variables: Record<string, unknown>;
}

function api(respond: (call: Call) => unknown, options: object = {}) {
  const calls: Call[] = [];
  const fetch: FetchLike = async (_url, init) => {
    const { query, variables } = JSON.parse(init.body);
    const call = { name: getOperationAST(parse(query))!.name!.value, query, variables };
    calls.push(call);
    const answer = respond(call);
    return answer instanceof Response ? answer : Response.json({ data: answer });
  };
  return { calls, commerce: createCommerceApi({ token: "ci_test", fetch, ...options }) };
}

const released = buildSchema(readFileSync(new URL("../../../../schema.graphql", import.meta.url), "utf8"));
const upcoming = withListings(released);
const problems = (schema: typeof released, query: string) =>
  validate(schema, parse(query)).map((error) => error.message);

const account = { accountId: "a1" };
const fence = { ...account, commandId: "c1", assignmentRevision: 2, listingRevision: 5, contractVersion: 1 };
const announcement = { ...account, assignmentRevision: 2, contractVersion: 1, expectedRevision: 0, operations: [{ operation: "PUBLISH", kinds: ["SIMPLE"] }] };
const categoryPage = { snapshotId: "s1", baseGeneration: 0, mode: "FULL" as const, page: 0, last: true, items: [{ id: "shoes", name: "Shoes", parentId: null, schemaVersion: "v7" }], removedIds: [] };
const categories = { ...account, assignmentRevision: 2, contractVersion: 1, page: categoryPage };
const requirements = { fields: [{ id: "color", label: "Color", type: "ENUM" as const, required: true, options: [{ id: "red", label: "Red" }] }] };
const schemaReport = { ...account, assignmentRevision: 2, categoryId: "shoes", contractVersion: 1, requestRevision: 3, schema: requirements, version: "v7" };
const importPage = { sessionId: "s1", pass: 1, page: 0, final: true, checkpoint: "cp", kinds: ["SIMPLE"], offers: [{ externalOfferId: "O-1", namespace: "offers", fingerprint: "f", state: "ACTIVE" }] };
const report = { ...fence, leaseToken: "lease", outcome: "SUCCEEDED", namespace: "offers", externalOfferId: "O-1" };
const reading = { observedAt: "2026-12-28T10:00:00.000Z", quantity: 4, sourceVersion: "v2" };
const observation = { ...account, assignmentRevision: 2, listingId: "l1", namespace: "offers", externalOfferId: "O-1", observedStock: reading };

type Listings = CommerceApi["listings"];
const METHODS: [string, keyof Listings, (l: Listings) => Promise<unknown>, object][] = [
  ["CommerceListingCapabilitiesGet", "effectiveCapabilities", (l) => l.effectiveCapabilities(account), account],
  ["CommerceListingCapabilitiesAnnounce", "announceCapabilities", (l) => l.announceCapabilities(announcement), { input: announcement }],
  ["CommerceListingContent", "content", (l) => l.content({ ...account, listingId: "l1", expectedContentRevision: "r" }), { ...account, listingId: "l1", expectedContentRevision: "r" }],
  ["CommerceListingSchemaRequests", "schemaRequests", (l) => l.schemaRequests({ ...account, first: 5, after: "c" }), { ...account, first: 5, after: "c" }],
  ["CommerceListingCategoriesReport", "reportCategories", (l) => l.reportCategories(categories), categories],
  ["CommerceListingSchemaReport", "reportSchema", (l) => l.reportSchema(schemaReport), schemaReport],
  ["CommerceListingImportPage", "submitImportPage", (l) => l.submitImportPage(importPage), importPage],
  ["CommerceListingCommandsOpen", "openCommands", (l) => l.openCommands({ ...account, first: 9 }), { ...account, first: 9 }],
  ["CommerceListingCommandGet", "command", (l) => l.command({ ...account, commandId: "c1" }), { ...account, commandId: "c1" }],
  ["CommerceListingCommandReport", "reportCommand", (l) => l.reportCommand(report), report],
  ["CommerceListingStockObserve", "observeStock", (l) => l.observeStock(observation), observation],
];
const CLAIM = "CommerceListingCommandClaim";
const READS = ["CommerceListingCapabilitiesGet", "CommerceListingCommandGet", "CommerceListingCommandsOpen", "CommerceListingContent", "CommerceListingSchemaRequests"];

describe("listings API operations", () => {
  it.each(METHODS)("%s sends its arguments and returns listing.%s", async (name, field, run, variables) => {
    const { calls, commerce } = api(() => ({ listing: { [field]: "x" } }));
    expect(await run(commerce.listings), `The method must hand back data.listing.${field} itself, with no wrapper.`).toBe("x");
    expect(calls.map((call) => call.name)).toEqual([name]);
    expect(calls[0]!.variables, "The variables are the named arguments of the GraphQL field, nothing renamed or dropped.").toEqual(variables);
  });

  it("offers exactly the listing fields an integration token may call", () => {
    const fields = (type: string) => Object.keys((upcoming.getType(type) as { getFields(): object }).getFields());
    // Pinned from integration-scopes.ts. A new entry is a decision: add a method or leave it to the panel.
    const queries = ["command", "content", "effectiveCapabilities", "openCommands", "schemaRequests"];
    const mutations = ["announceCapabilities", "claimCommand", "observeStock", "reportCategories", "reportCommand", "reportSchema", "submitImportPage"];
    expect(fields("ListingQueries")).toEqual(expect.arrayContaining(queries));
    expect(fields("ListingMutations")).toEqual(expect.arrayContaining(mutations));
    expect(
      Object.keys(api(() => ({})).commerce.listings).sort(),
      "A method without a field, or a field without a method, means the client and the scope allowlist drifted apart.",
    ).toEqual([...queries, ...mutations].sort());
  });

  it("sends every listing write once and repeats only a read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const claim: (typeof METHODS)[number] = [CLAIM, "claimCommand", (l) => l.claimCommand(fence), fence];
    const counts = await Promise.all(
      [...METHODS, claim].map(async ([name, , run]) => {
        const { calls, commerce } = api(() => new Response("{}", { status: 503 }), { retry: { maxRetries: 1, baseDelayMs: 1 } });
        expect(isCmssyError(await run(commerce.listings).catch((e) => e), "UNAVAILABLE")).toBe(true);
        return [name, calls.length] as const;
      }),
    );
    expect(
      counts.filter(([, count]) => count === 2).map(([name]) => name).sort(),
      "Only a query may be retried. A repeated claim or report could lease or settle a command twice.",
    ).toEqual(READS);
    expect(counts.filter(([, count]) => count === 1)).toHaveLength(METHODS.length + 1 - READS.length);
  });
});

const offer = { namespace: "offers", externalOfferId: "Exact-case" };
const revision = "ab".repeat(32);
const price = { amountMinor: 1230, currency: "PLN", priceRevision: revision, taxRate: 23, observed: null };
const stock = { quantity: 4, stockRevision: revision, epoch: 1, expectedQuantity: 7, sourceVersion: "v1" };
const fields = {
  categoryId: "shoes",
  schemaDigest: "d1",
  schemaVersion: "v7",
  values: [{ fieldId: "color", type: "ENUM", values: ["red"], unit: null, source: "SET" }],
  clearFields: ["size"],
  content: { contractVersion: 1, contentRevision: "rev", locale: "pl", title: "Szalik", description: null, media: ["https://cdn.example.test/a.jpg"], attributes: [{ key: "Weight", value: "120" }] },
};

// What the server sends for each pair it can queue, and what the SDK makes of it.
const CONTRACTS: [string, number, Record<string, unknown>, object][] = [
  ["PUBLISH", 1, fields, { fields }],
  ["PUBLISH", 2, { ...fields, price }, { fields, price }],
  ["UPDATE_CONTENT", 1, { ...fields, ...offer }, { offer, fields }],
  ["UPDATE_PRICE", 2, { ...offer, price }, { offer, price }],
  ["UPDATE_STOCK", 3, { ...offer, stock }, { offer, stock }],
  ["PAUSE", 1, offer, { offer }],
  ["RESUME", 1, offer, { offer }],
  ["END", 1, offer, { offer }],
];
const decode = (operation: string, contractVersion: number, payload: unknown) =>
  decodeListingCommandPayload({ operation, contractVersion }, payload);
const unusable = (reason: string) => ({ usable: false, reason });

describe("listing command payload", () => {
  it.each(CONTRACTS)("reads %s of contract %i", (operation, contractVersion, payload, parts) => {
    expect(decode(operation, contractVersion, payload)).toEqual({ usable: true, operation, contractVersion, ...parts });
  });

  it("knows exactly the pairs of operation and contract the server queues", () => {
    const operations = ["PUBLISH", "UPDATE_CONTENT", "UPDATE_PRICE", "UPDATE_STOCK", "PAUSE", "RESUME", "END", "IMPORT", "DELETE", "publish", "constructor", "toString", "__proto__"];
    const known = operations.flatMap((operation) =>
      [0, 1, 2, 3, 4, 1.5, -1].flatMap((contractVersion) => {
        const { usable, ...rest } = decode(operation, contractVersion, {});
        return !usable && "reason" in rest && rest.reason === "INVALID_PAYLOAD" ? [`${operation} v${contractVersion}`] : [];
      }),
    );
    expect(
      known,
      "A pair the backend never queues reached a decoder. A v1 connector would then read a priced or stock payload it never agreed to.",
    ).toEqual(["PUBLISH v1", "PUBLISH v2", "UPDATE_CONTENT v1", "UPDATE_PRICE v2", "UPDATE_STOCK v3", "PAUSE v1", "RESUME v1", "END v1"]);
    expect(decode("IMPORT", 1, offer)).toEqual(unusable("UNSUPPORTED_OPERATION"));
    expect(decode("constructor", 1, offer)).toEqual(unusable("UNSUPPORTED_OPERATION"));
    expect(decode("PAUSE", 2, offer)).toEqual(unusable("UNSUPPORTED_VERSION"));
    expect(decode("UPDATE_PRICE", 1, { ...offer, price })).toEqual(unusable("UNSUPPORTED_VERSION"));
    expect(decode("UPDATE_STOCK", 4, { ...offer, stock })).toEqual(unusable("UNSUPPORTED_VERSION"));
  });

  it.each(CONTRACTS)("refuses %s of contract %i with a key added, missing or of another contract", (operation, contractVersion, payload) => {
    const refused = (changed: unknown) => expect(decode(operation, contractVersion, changed)).toEqual(unusable("INVALID_PAYLOAD"));
    refused({ ...payload, margin: "40%" });
    for (const key of Object.keys(payload)) {
      const { [key]: _dropped, ...rest } = payload;
      refused(rest);
      refused({ ...rest, [key]: undefined });
    }
    for (const other of [null, undefined, [], [payload], "{}", 1, true]) refused(other);
    for (const [, , foreign] of CONTRACTS.filter(([, , foreign]) => Object.keys(foreign).sort().join() !== Object.keys(payload).sort().join()))
      refused(foreign);
  });

  const INVALID: [string, string, number, unknown][] = [
    ["a fractional amount", "UPDATE_PRICE", 2, { ...offer, price: { ...price, amountMinor: 12.5 } }],
    ["a zero amount", "UPDATE_PRICE", 2, { ...offer, price: { ...price, amountMinor: 0 } }],
    ["a negative amount", "UPDATE_PRICE", 2, { ...offer, price: { ...price, amountMinor: -1230 } }],
    ["an amount as text", "UPDATE_PRICE", 2, { ...offer, price: { ...price, amountMinor: "1230" } }],
    ["an amount past the safe integers", "UPDATE_PRICE", 2, { ...offer, price: { ...price, amountMinor: 2 ** 53 } }],
    ["a lowercase currency", "UPDATE_PRICE", 2, { ...offer, price: { ...price, currency: "pln" } }],
    ["a currency of four letters", "UPDATE_PRICE", 2, { ...offer, price: { ...price, currency: "PLNX" } }],
    ["a price revision that is no digest", "UPDATE_PRICE", 2, { ...offer, price: { ...price, priceRevision: "latest" } }],
    ["a negative tax rate", "UPDATE_PRICE", 2, { ...offer, price: { ...price, taxRate: -1 } }],
    ["a tax rate as text", "UPDATE_PRICE", 2, { ...offer, price: { ...price, taxRate: "23" } }],
    ["an observed price with its time", "UPDATE_PRICE", 2, { ...offer, price: { ...price, observed: { amountMinor: 1, currency: "PLN", observedAt: "t" } } }],
    ["an observed price without a currency", "UPDATE_PRICE", 2, { ...offer, price: { ...price, observed: { amountMinor: 1 } } }],
    ["an unknown key in the price", "UPDATE_PRICE", 2, { ...offer, price: { ...price, discount: 5 } }],
    ["a null price", "PUBLISH", 2, { ...fields, price: null }],
    ["a negative quantity", "UPDATE_STOCK", 3, { ...offer, stock: { ...stock, quantity: -1 } }],
    ["a fractional quantity", "UPDATE_STOCK", 3, { ...offer, stock: { ...stock, quantity: 1.5 } }],
    ["a quantity as text", "UPDATE_STOCK", 3, { ...offer, stock: { ...stock, quantity: "4" } }],
    ["a null quantity", "UPDATE_STOCK", 3, { ...offer, stock: { ...stock, quantity: null } }],
    ["a negative expected quantity", "UPDATE_STOCK", 3, { ...offer, stock: { ...stock, expectedQuantity: -7 } }],
    ["a negative epoch", "UPDATE_STOCK", 3, { ...offer, stock: { ...stock, epoch: -1 } }],
    ["an empty source version", "UPDATE_STOCK", 3, { ...offer, stock: { ...stock, sourceVersion: "" } }],
    ["a stock revision that is no digest", "UPDATE_STOCK", 3, { ...offer, stock: { ...stock, stockRevision: "AB".repeat(32) } }],
    ["an unknown key in the stock", "UPDATE_STOCK", 3, { ...offer, stock: { ...stock, buffer: 1 } }],
    ["an empty namespace", "PAUSE", 1, { ...offer, namespace: "" }],
    ["a namespace past 64 characters", "PAUSE", 1, { ...offer, namespace: "n".repeat(65) }],
    ["an offer ID with a space around it", "END", 1, { ...offer, externalOfferId: " Exact-case" }],
    ["an offer ID past 256 characters", "END", 1, { ...offer, externalOfferId: "o".repeat(257) }],
    ["an offer ID with a null character", "END", 1, { ...offer, externalOfferId: "a\0b" }],
    ["a numeric offer ID", "RESUME", 1, { ...offer, externalOfferId: 42 }],
    ["content of another contract", "PUBLISH", 1, { ...fields, content: { ...fields.content, contractVersion: 2 } }],
    ["content with an unknown key", "PUBLISH", 1, { ...fields, content: { ...fields.content, secret: "margin" } }],
    ["a title that is no text", "PUBLISH", 1, { ...fields, content: { ...fields.content, title: null } }],
    ["media that is no list", "PUBLISH", 1, { ...fields, content: { ...fields.content, media: "a.jpg" } }],
    ["an attribute without a value", "PUBLISH", 1, { ...fields, content: { ...fields.content, attributes: [{ key: "Weight" }] } }],
    ["an empty category", "PUBLISH", 1, { ...fields, categoryId: "" }],
    ["a value of an unknown type", "PUBLISH", 1, { ...fields, values: [{ ...fields.values[0], type: "DATE" }] }],
    ["a value of an unknown source", "PUBLISH", 1, { ...fields, values: [{ ...fields.values[0], source: "CLEAR" }] }],
    ["a value without entries", "PUBLISH", 1, { ...fields, values: [{ ...fields.values[0], values: [] }] }],
    ["a numeric value entry", "PUBLISH", 1, { ...fields, values: [{ ...fields.values[0], values: [1] }] }],
    ["a value with a missing unit", "PUBLISH", 1, { ...fields, values: [{ fieldId: "color", type: "ENUM", values: ["red"], source: "SET" }] }],
    ["a field to clear that is no text", "UPDATE_CONTENT", 1, { ...fields, ...offer, clearFields: [null] }],
    ["values that are no list", "UPDATE_CONTENT", 1, { ...fields, ...offer, values: {} }],
  ];

  it.each(INVALID)("refuses %s", (_name, operation, contractVersion, payload) => {
    expect(decode(operation, contractVersion, payload)).toEqual(unusable("INVALID_PAYLOAD"));
  });

  it("keeps the valid edges: zero stock, no tax rate, an observed price, empty lists", () => {
    expect(decode("UPDATE_STOCK", 3, { ...offer, stock: { ...stock, quantity: 0, expectedQuantity: 0, epoch: 0 } })).toMatchObject({
      usable: true,
      stock: { quantity: 0, expectedQuantity: 0, epoch: 0 },
    });
    const seen = { amountMinor: 1100, currency: "PLN" };
    expect(decode("UPDATE_PRICE", 2, { ...offer, price: { ...price, taxRate: null, observed: seen } })).toMatchObject({
      usable: true,
      price: { taxRate: null, observed: seen },
    });
    const bare = { ...fields, values: [], clearFields: [], content: { ...fields.content, title: "Coat", description: "Ciepły", media: [], attributes: [] } };
    expect(decode("PUBLISH", 1, bare)).toEqual({ usable: true, operation: "PUBLISH", contractVersion: 1, fields: bare });
  });

  it.each([
    { operation: ["END"], contractVersion: 1 },
    { operation: "END", contractVersion: "1" },
    { operation: "END", contractVersion: [1] },
  ])("rejects malformed command metadata %j", (stored) => {
    expect(decodeListingCommandPayload(JSON.parse(JSON.stringify(stored)), offer).usable).toBe(false);
  });

  it.each([{ quantity: 2147483648 }, { expectedQuantity: 2147483648 }, { sourceVersion: " " }])(
    "refuses unreportable stock %j", (patch) => {
      expect(decode("UPDATE_STOCK", 3, { ...offer, stock: { ...stock, ...patch } }).usable).toBe(false);
    },
  );

  it.each([
    { content: { ...fields.content, title: " " } },
    { clearFields: ["color"] },
    ...[["INTEGER", "2.5"], ["DECIMAL", "NaN"], ["TEXT", " "], ["ENUM", ""], ["MULTI_ENUM", " "]].map(([type, value]) => ({
      values: [{ ...fields.values[0], type, values: [value] }],
    })),
    { values: [{ ...fields.values[0], type: "MULTI_ENUM", values: ["x", "x"] }] },
    { values: [...fields.values, ...fields.values] },
    { values: [{ ...fields.values[0], type: "BOOLEAN", values: ["true", "false"] }] },
    { values: [{ ...fields.values[0], type: "BOOLEAN", values: ["yes"] }] },
  ])("refuses incompatible listing fields %j", (patch) => {
    expect(decode("PUBLISH", 1, { ...fields, ...patch }).usable).toBe(false);
  });

  it("refuses an identifier that would change on UTF-8 encoding", () => {
    expect(decode("END", 1, { ...offer, externalOfferId: "x\ud800" }).usable).toBe(false);
  });

  it("ignores inherited keys and returns a copy of its own", () => {
    const inherited = (own: object) => Object.assign(Object.create({ externalOfferId: "Exact-case" }), own);
    for (const own of [{ namespace: "offers" }, { namespace: "offers", margin: "40%" }])
      expect(decode("PAUSE", 1, inherited(own)), "A key of the prototype is not part of the JSON the server sent.").toEqual(unusable("INVALID_PAYLOAD"));
    const polluted = JSON.parse(`{"namespace":"offers","externalOfferId":"Exact-case","__proto__":{"usable":true}}`);
    expect(decode("PAUSE", 1, polluted)).toEqual(unusable("INVALID_PAYLOAD"));
    const sent = { ...offer };
    const read = decode("PAUSE", 1, sent);
    expect(read).toEqual({ usable: true, operation: "PAUSE", contractVersion: 1, offer });
    expect("offer" in read && read.offer, "The decoder must build its result, not pass the untyped object through.").not.toBe(sent);
  });
});

describe("listing command claim", () => {
  const command = { commandId: "c1", listingId: "l1", accountId: "a1", operation: "PAUSE", contractVersion: 1, assignmentRevision: 2, listingRevision: 5, status: "CLAIMED", attempt: 1, leaseUntil: new Date(Date.now() + 120000).toISOString(), retryAfter: null, error: null };
  const claimed = (patch: object, payload: unknown) =>
    api(() => ({ listing: { claimCommand: { command: { ...command, ...patch }, leaseToken: "lease", payload } } }));

  it.each([
    { status: "UNKNOWN" }, { accountId: "a2" }, { commandId: "c2" },
    { assignmentRevision: 3 }, { listingRevision: 6 }, { leaseUntil: null },
    { leaseUntil: ["2099-12-01"] }, { leaseUntil: "bad" }, { leaseUntil: "2099-02-29T12:00:00Z" }, { leaseUntil: "2001-01-01T00:00:00Z" },
  ])("rejects an unusable claim %j", async (patch) => {
    await expect(claimed(patch, offer).commerce.listings.claimCommand(fence)).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
  });

  it("treats a missing command as an unknown claim result", async () => {
    const { commerce } = api(() => ({ listing: { claimCommand: { command: null } } }));
    await expect(commerce.listings.claimCommand(fence)).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });

  it("checks the submitted revision even if the caller reuses the input", async () => {
    const input = { ...fence };
    const pending = claimed({}, offer).commerce.listings.claimCommand(input);
    input.contractVersion++;
    expect((await pending).payload.usable).toBe(true);
  });

  it("sends the fence once and returns the lease with the decoded payload", async () => {
    const { calls, commerce } = claimed({}, offer);
    expect(await commerce.listings.claimCommand(fence)).toEqual({
      command,
      leaseToken: "lease",
      payload: { usable: true, operation: "PAUSE", contractVersion: 1, offer },
    });
    expect(calls.map((call) => [call.name, call.variables])).toEqual([[CLAIM, fence]]);
  });

  it.each([
    ["an unknown operation", { operation: "ARCHIVE" }, offer, "UNSUPPORTED_OPERATION"],
    ["a contract this SDK does not know", { contractVersion: 4 }, offer, "UNSUPPORTED_VERSION"],
    ["a command of another contract than the one claimed", { operation: "UPDATE_PRICE", contractVersion: 2 }, { ...offer, price }, "UNSUPPORTED_VERSION"],
    ["a payload with a key the contract does not have", {}, { ...offer, price }, "INVALID_PAYLOAD"],
    ["no payload", {}, null, "INVALID_PAYLOAD"],
  ])("keeps the lease but hands over nothing to act on for %s", async (_name, patch, payload, reason) => {
    const result = await claimed(patch, payload).commerce.listings.claimCommand(fence);
    expect(result.leaseToken, "Without the lease token the connector cannot report the command as rejected.").toBe("lease");
    expect(result.payload).toEqual(unusable(reason));
    expect(JSON.stringify(result), "The raw payload must not travel next to the refusal.").not.toContain("Exact-case");
  });
});

describe("sale offers on an older server", () => {
  const source = { marketplace: "market", account: "a" };
  const line = { id: "1", name: "Mug", quantity: 1, unitPrice: 100, discount: 0, total: 100, tax: 0, taxRate: 0 };
  const document = { source, saleId: "1", currency: "PLN", pricesIncludeTax: true, soldAt: "2026-01-05T10:00:00.001Z", taxRounding: "PER_LINE" as const, totals: { discount: 0, shipping: 0, subtotal: 100, tax: 0, total: 100 }, lines: [line] };
  const stockInput = { mode: "LOCAL" } as const;
  const answer = { salesImport: { import: "x", result: "x" } };

  it("sends the documents of the released schema unless the offer source is asked for", async () => {
    const { calls, commerce } = api(() => answer);
    expect(await commerce.sales.import({ document, stock: stockInput })).toBe("x");
    expect(await commerce.sales.result({ source, saleId: "1" })).toBe("x");
    expect(await commerce.sales.import({ document, stock: stockInput, offerSource: false })).toBe("x");
    for (const call of calls) expect(call.query).not.toContain("offerSource");
    expect(calls.map((call) => call.name)).toEqual(["CommerceSaleImport", "CommerceSaleResult", "CommerceSaleImport"]);
    expect(
      calls.map((call) => problems(released, call.query)),
      "A sale import without the opt-in must stay valid on a server that has no listings, or every existing connector breaks on upgrade.",
    ).toEqual([[], [], []]);
    expect(calls[2]!.variables, "The opt-in is a choice of document, not a variable the server knows.").toEqual({ document, stock: stockInput });
  });

  it("selects offerSource.status only when asked and passes the offer of a line through", async () => {
    const { calls, commerce } = api(() => answer);
    const offered: import("../commerce").SaleDocumentInput = { ...document, soldAtPrecision: "MILLISECOND", lines: [{ ...line, offer: { namespace: "offers", externalOfferId: "O-1", listingId: "l1" } }] };
    expect(await commerce.sales.import({ document: offered, stock: stockInput, offerSource: true })).toBe("x");
    expect(await commerce.sales.result({ source, saleId: "1", offerSource: true })).toBe("x");
    expect(calls.map((call) => [call.name, call.variables])).toEqual([
      ["CommerceSaleImportWithOfferSource", { document: offered, stock: stockInput }],
      ["CommerceSaleResultWithOfferSource", { source, saleId: "1" }],
    ]);
    for (const call of calls) {
      expect(problems(upcoming, call.query)).toEqual([]);
      expect(call.query).toMatch(/offerSource\s*\{\s*status\s*\}/);
    }
  });

  it("accepts precise historical offer timestamps", () => {
    const fields = (upcoming.getType("SaleDocumentInput") as { getFields(): object }).getFields();
    expect(fields).toHaveProperty("soldAtPrecision");
  });
});
