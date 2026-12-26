import { createHmac } from "node:crypto";
import { buildSchema, getOperationAST, parse } from "graphql";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CmssyWebhookError,
  createCommerceApi,
  isCmssyError,
  isOutcomeUnknown,
  verifyStockCommand,
  type CommerceApi,
} from "../commerce";
import type { FetchLike } from "../index";

interface Call {
  url: string;
  name: string;
  variables: Record<string, unknown>;
  headers: Record<string, string>;
}

function api(respond: (call: Call, index: number) => unknown, options: object = {}) {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    const { query, variables } = JSON.parse(init.body);
    const call = {
      url,
      name: getOperationAST(parse(query))!.name!.value,
      variables,
      headers: init.headers as Record<string, string>,
    };
    calls.push(call);
    const answer = await respond(call, calls.length - 1);
    return answer instanceof Response ? answer : Response.json({ data: answer });
  };
  const commerce = createCommerceApi({
    token: "ci_test",
    apiUrl: "https://api.example.test/graphql",
    fetch,
    ...options,
  });
  return { calls, commerce };
}
const refuse = (extensions: object) => Response.json({ errors: [{ message: "no", extensions }] });
const target = { recordId: "r1", variantId: "v1" };
const key = { externalType: "item", externalId: "A" };
const place = { kind: "PRODUCT" as const, id: "r1" };
const stockWrite = { target, expectedVersion: "1", idempotencyKey: "k", reason: "count" };
const source = { marketplace: "market", account: "a" };
const document = { source, saleId: "1" } as never;

const METHODS: [string, (c: CommerceApi) => Promise<unknown>, object, unknown][] = [
  ["CommerceReferenceResolve", (c) => c.references.resolve([key]), { keys: [key] }, { reference: { resolveMany: "x" } }],
  ["CommerceReferenceList", (c) => c.references.list({ target: place, first: 2 }), { target: place, first: 2 }, { reference: { list: "x" } }],
  ["CommerceReferenceBind", (c) => c.references.bind({ key, target: place }), { key, target: place }, { reference: { bind: "x" } }],
  ["CommerceReferenceRebind", (c) => c.references.rebind({ key, target: place, expectedVersion: "1" }), { key, target: place, expectedVersion: "1" }, { reference: { rebind: "x" } }],
  ["CommerceReferenceUnbind", (c) => c.references.unbind({ key, expectedVersion: "1" }), { key, expectedVersion: "1" }, { reference: { unbind: "x" } }],
  ["CommerceProductList", (c) => c.products.list({ modelId: "m", first: 5, after: "c" }), { modelId: "m", limit: 5, after: "c" }, { product: { list: "x" } }],
  ["CommerceProductByIds", (c) => c.products.byIds(["r1"]), { ids: ["r1"] }, { product: { byIds: "x" } }],
  ["CommerceStockGet", (c) => c.stock.get(target), { target }, { inventory: { get: "x" } }],
  ["CommerceStockList", (c) => c.stock.list({ modelId: "m" }), { modelId: "m" }, { inventory: { list: "x" } }],
  ["CommerceStockMovements", (c) => c.stock.movements({ target }), { target }, { inventory: { movements: "x" } }],
  ["CommerceStockSet", (c) => c.stock.setOnHand({ ...stockWrite, onHand: 3 }), { ...stockWrite, onHand: 3 }, { inventory: { setOnHand: "x" } }],
  ["CommerceStockAdjust", (c) => c.stock.adjustOnHand({ ...stockWrite, delta: -1 }), { ...stockWrite, delta: -1 }, { inventory: { adjustOnHand: "x" } }],
  ["CommerceStockSync", (c) => c.stock.sync({ target, available: 1, sourceVersion: "2", asOf: "t", epoch: 1 }), { target, available: 1, sourceVersion: "2", asOf: "t", epoch: 1 }, { inventory: { syncAvailability: "x" } }],
  ["CommerceReserve", (c) => c.reservations.reserve({ idempotencyKey: "k", expiresInSeconds: 60, lines: [] }), { input: { idempotencyKey: "k", expiresInSeconds: 60, lines: [] } }, { inventory: { reserve: "x" } }],
  ["CommerceReservationCommit", (c) => c.reservations.commit({ id: "i", idempotencyKey: "k" }), { id: "i", idempotencyKey: "k" }, { inventory: { commitReservation: "x" } }],
  ["CommerceReservationRelease", (c) => c.reservations.release({ id: "i", idempotencyKey: "k" }), { id: "i", idempotencyKey: "k" }, { inventory: { releaseReservation: "x" } }],
  ["CommerceReservationOperation", (c) => c.reservations.operation({ action: "RESERVE", idempotencyKey: "k" }), { action: "RESERVE", idempotencyKey: "k" }, { inventory: { reservationOperation: "x" } }],
  ["CommerceConnectorAnnounce", (c) => c.stockCommands.announce({ version: "1", contract: 1 }), { version: "1", contract: 1 }, { inventory: { announceConnector: "x" } }],
  ["CommerceStockCommandsOpen", (c) => c.stockCommands.open({ first: 9 }), { first: 9 }, { order: { openExternalOperations: "x" } }],
  ["CommerceStockRecoveries", (c) => c.stockCommands.recoveries({ first: 3 }), { first: 3 }, { order: { openExternalOperations: "x" } }],
  ["CommerceStockCommandClaim", (c) => c.stockCommands.claim({ orderId: "o", poolId: "p", key: "k", recoveryId: "grant", holdReference: "erp-hold", confirmDeduplication: true }), { input: { orderId: "o", poolId: "p", key: "k", recoveryId: "grant", holdReference: "erp-hold", confirmDeduplication: true } }, { order: { claimExternalOperation: "x" } }],
  ["CommerceStockCommandReport", (c) => c.stockCommands.report({ key: "k", orderId: "o", poolId: "p", result: "SUCCEEDED" }), { input: { key: "k", orderId: "o", poolId: "p", result: "SUCCEEDED" } }, { order: { reportExternalOperation: "x" } }],
  ["CommerceStockCommandStatus", (c) => c.stockCommands.status({ key: "k", orderId: "o", poolId: "p" }), { key: "k", orderId: "o", poolId: "p" }, { order: { externalOperationStatus: "x" } }],
  ["CommerceSaleCheck", (c) => c.sales.check(document), { document }, { salesImport: { check: "x" } }],
  ["CommerceSaleImport", (c) => c.sales.import({ document, stock: { mode: "CMSSY" } as never }), { document, stock: { mode: "CMSSY" } }, { salesImport: { import: "x" } }],
  ["CommerceSaleResult", (c) => c.sales.result({ source, saleId: "1" }), { source, saleId: "1" }, { salesImport: { result: "x" } }],
  ["CommerceOrderGet", (c) => c.orders.get("o"), { id: "o" }, { order: { get: "x" } }],
  ["CommerceOrderList", (c) => c.orders.list({ first: 7, state: "open" }), { limit: 7, state: "open" }, { order: { list: "x" } }],
  ["CommerceOrderCreate", (c) => c.orders.create({ idempotencyKey: "k", customerEmail: "a@example.test", items: [] }), { input: { idempotencyKey: "k", customerEmail: "a@example.test", items: [] } }, { order: { createForIntegration: "x" } }],
  ["CommerceOrderOperation", (c) => c.orders.operation("k"), { idempotencyKey: "k" }, { order: { integrationOperation: "x" } }],
  ["CommerceShipmentsGet", (c) => c.shipments.list("o"), { orderId: "o" }, { order: { get: { shipments: "x" } } }],
  ["CommerceChangesCursor", (c) => c.changes.cursor(["ORDER"]), { types: ["ORDER"] }, { changes: { cursor: "x" } }],
  ["CommerceChangesList", (c) => c.changes.list({ after: "c", first: 3 }), { after: "c", first: 3 }, { changes: { list: "x" } }],
];

const WRITES = [
  "CommerceReferenceBind", "CommerceReferenceRebind", "CommerceReferenceUnbind",
  "CommerceStockSet", "CommerceStockAdjust", "CommerceStockSync",
  "CommerceReserve", "CommerceReservationCommit", "CommerceReservationRelease",
  "CommerceConnectorAnnounce", "CommerceStockCommandReport", "CommerceStockCommandClaim",
  "CommerceSaleImport", "CommerceOrderCreate",
];

describe("commerce API operations", () => {
  it.each(METHODS)("%s sends its input and unwraps the answer", async (name, run, variables, answer) => {
    const { calls, commerce } = api(() => answer);
    expect(await run(commerce)).toBe("x");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ name, url: "https://api.example.test/graphql" });
    expect(calls[0]!.variables).toEqual(variables);
    expect(calls[0]!.headers.authorization).toBe("Bearer ci_test");
  });

  it("updates a shipment and reads a missing order as null", async () => {
    const input = { orderId: "o", shipmentId: "s", expectedUpdatedAt: "t" };
    const update = api(() => ({ order: { updateShipment: { id: "o" } } }));
    await update.commerce.shipments.update(input);
    expect(update.calls[0]).toMatchObject({ name: "CommerceShipmentUpdate", variables: { input } });
    expect(await api(() => ({ order: { get: null } })).commerce.shipments.list("o")).toBeNull();
  });

  it("sends every write once and repeats a read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const counts = await Promise.all(
      METHODS.map(async ([name, run]) => {
        const { calls, commerce } = api(() => new Response("{}", { status: 503 }), {
          retry: { maxRetries: 1, baseDelayMs: 1 },
        });
        expect(isCmssyError(await run(commerce).catch((e) => e), "UNAVAILABLE")).toBe(true);
        return [name, calls.length] as const;
      }),
    );
    expect(counts.filter(([, count]) => count === 1).map(([name]) => name).sort()).toEqual([...WRITES].sort());
    expect(counts.filter(([, count]) => count === 2)).toHaveLength(METHODS.length - WRITES.length);
  });
});

describe("commerce API lists", () => {
  it("walks every page, stops at the budget and refuses a cursor that repeats", async () => {
    const pages: Record<string, object> = {
      "": { items: [{ id: "1" }, { id: "2" }], nextCursor: "a" },
      a: { items: [{ id: "3" }], nextCursor: null },
      loop: { items: [], nextCursor: "loop" },
    };
    const { calls, commerce } = api(({ variables }) => ({ order: { list: pages[String(variables.after ?? "")] } }));
    const read = async (query: object) => {
      const ids: string[] = [];
      for await (const order of commerce.orders.all(query)) ids.push(order.id);
      return ids;
    };
    expect(await read({ state: "open" })).toEqual(["1", "2", "3"]);
    expect(calls[1]!.variables).toEqual({ state: "open", after: "a" });
    calls.length = 0;
    expect(await read({ maxItems: 2 })).toEqual(["1", "2"]);
    expect(calls).toHaveLength(1);
    await expect(read({ after: "loop" })).rejects.toMatchObject({ code: "PAGINATION_ERROR" });
  });

  it("hands over a page of changes with its cursor, up to now", async () => {
    const answers = [
      { items: [{ id: "1" }], nextCursor: "b", hasMore: true },
      { items: [], nextCursor: "c", hasMore: false },
    ];
    const { calls, commerce } = api((_call, index) => ({ changes: { list: answers[index] } }));
    const cursors: string[] = [];
    for await (const page of commerce.changes.pages({ after: "a", first: 10 })) cursors.push(page.nextCursor);
    expect(cursors).toEqual(["b", "c"]);
    expect(calls.map((c) => c.variables)).toEqual([{ after: "a", first: 10 }, { after: "b", first: 10 }]);
    const stuck = api(() => ({ changes: { list: { items: [], nextCursor: "a", hasMore: true } } }));
    await expect(async () => {
      for await (const _page of stuck.commerce.changes.pages({ after: "a" }));
    }).rejects.toMatchObject({ code: "PAGINATION_ERROR" });
  });
});

describe("commerce API errors", () => {
  const bind = (c: CommerceApi) => c.references.bind({ key, target: place });

  it("keeps the code and the reason of a refusal", async () => {
    const { commerce } = api(() => refuse({ code: "RESYNC_REQUIRED", reason: "EXPIRED" }));
    const error = await commerce.changes.list({ after: "old" }).catch((e) => e);
    expect(isCmssyError(error, "RESYNC_REQUIRED")).toBe(true);
    expect(error.reason).toBe("EXPIRED");
    expect(isOutcomeUnknown(error)).toBe(false);
  });

  it.each([
    ["a broken connection", () => { throw new TypeError("fetch failed"); }, true],
    ["an answer cut in half", () => new Response("{", { status: 200 }), true],
    ["an empty answer", () => new Response("{}", { status: 200 }), true],
    ["a gateway error", () => new Response("", { status: 502 }), true],
    ["an unexpected server error", () => refuse({ code: "INTERNAL_SERVER_ERROR" }), true],
    ["a conflict", () => refuse({ code: "IDEMPOTENCY_CONFLICT" }), false],
    ["a rate limit", () => new Response("", { status: 429 }), false],
    ["a missing scope", () => refuse({ code: "FORBIDDEN" }), false],
  ])("tells whether a write may have happened after %s", async (_name, respond, unknown) => {
    const { calls, commerce } = api(respond);
    const error = await bind(commerce).catch((e) => e);
    expect(isOutcomeUnknown(error)).toBe(unknown);
    expect(calls).toHaveLength(1);
  });

  it("treats a timeout and a canceled write as unknown", async () => {
    const hang: FetchLike = (_url, init) =>
      new Promise((_done, fail) => init.signal!.addEventListener("abort", () => fail(init.signal!.reason)));
    const slow = createCommerceApi({ token: "t", fetch: hang, timeout: 5 });
    const late = await bind(slow).catch((e) => e);
    expect(isCmssyError(late, "TIMEOUT")).toBe(true);
    expect(isOutcomeUnknown(late)).toBe(true);
    const stop = new AbortController();
    const work = createCommerceApi({ token: "t", fetch: hang })
      .references.bind({ key, target: place }, { signal: stop.signal })
      .catch((e) => e);
    const reason = new Error("shutdown");
    stop.abort(reason);
    const canceled = await work;
    expect(isCmssyError(canceled, "ABORTED"), "The reason of the caller says nothing about the write.").toBe(true);
    expect(canceled.cause).toBe(reason);
    expect(isOutcomeUnknown(canceled)).toBe(true);
    const read = createCommerceApi({ token: "t", fetch: hang }).orders.get("o", { signal: stop.signal });
    expect(await read.catch((e) => e), "A canceled read ends as the caller asked.").toBe(reason);
    expect(isOutcomeUnknown(new Error("mine"))).toBe(false);
  });
});

describe("commerce API token", () => {
  afterEach(() => void vi.unstubAllGlobals());

  it("refuses to start in a browser or without a token", () => {
    expect(() => createCommerceApi({ token: " " })).toThrow("token is required");
    vi.stubGlobal("window", {});
    const refused = (() => {
      try {
        createCommerceApi({ token: "ci_secret" });
      } catch (error) {
        return error as Error;
      }
    })();
    expect(isCmssyError(refused, "SERVER_ONLY")).toBe(true);
    expect(refused!.message).not.toContain("ci_secret");
  });

  it("does not expose the token on the client or in an error", async () => {
    const commerce = createCommerceApi({
      token: "ci_secret",
      fetch: async () => { throw new TypeError("fetch failed"); },
      retry: false,
    });
    const error = await commerce.orders.get("o").catch((e) => e);
    expect(isCmssyError(error, "NETWORK_ERROR")).toBe(true);
    const seen = [commerce, error, error.cause].map((v) => `${JSON.stringify(v)}${String(v)}${v.stack ?? ""}`);
    expect(seen.join()).not.toContain("ci_secret");
  });
});

describe("stock command", () => {
  const now = 1_800_000_000_000;
  const signed = (value: object, secret = "s") => {
    const body = JSON.stringify(value);
    const mac = createHmac("sha256", secret).update(`${now}.${body}`).digest("hex");
    return { body, signatureHeader: `t=${now},v1=${mac}`, secret: "s", now };
  };
  const command = { key: "k", action: "reserve", lines: [{ itemId: "l", quantity: 1, recordId: "r" }] };

  it("reads a signed command, skips another event and refuses a wrong signature", async () => {
    expect(await verifyStockCommand(signed({ event: "inventory.command", data: { command } }))).toEqual(command);
    expect(await verifyStockCommand(signed({ event: "order.created", data: {} }))).toBeNull();
    await expect(
      verifyStockCommand(signed({ event: "inventory.command", data: { command } }, "other")),
    ).rejects.toBeInstanceOf(CmssyWebhookError);
  });
});

it("covers every integration write the schema offers to a connector", () => {
  const schema = buildSchema(readFileSync(new URL("../../../../schema.graphql", import.meta.url), "utf8"));
  const fields = (type: string) => Object.keys((schema.getType(type) as { getFields(): object }).getFields()).sort();
  // A new entry here is a decision: add a method, or leave it to the panel.
  expect(fields("ReferenceMutations")).toEqual(["bind", "rebind", "unbind"]);
  expect(fields("InventoryMutations")).toEqual([
    "adjustOnHand", "announceConnector", "commitReservation", "configurePool", "releaseReservation",
    "reserve", "setExternalCheckout", "setOnHand", "startQualification", "syncAvailability",
  ]);
  expect(fields("ChangesQueries")).toEqual(["cursor", "list"]);
});
