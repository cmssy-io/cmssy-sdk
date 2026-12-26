import { getOperationAST, parse } from "graphql";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  createClient,
  isCmssyError,
  type CmssyCheckoutInput,
  type CmssyPlacedOrder,
  type FetchLike,
} from "../index";
import { COMMERCE_CHECKOUT_MUTATION } from "../data/commerce-cart";

const access = { orderId: "o1", accessToken: "secret" };
const pending = {
  reservation: { status: "PENDING_RESERVATION", expiresAt: null, pollAfterSeconds: 10 },
  payment: { allowed: false, reason: "RESERVATION_PENDING", expiresAt: null },
};
const unknown = {
  reservation: { status: "UNKNOWN", expiresAt: null, pollAfterSeconds: 60 },
  payment: { allowed: false, reason: "RESERVATION_PENDING", expiresAt: null },
};
const held = {
  reservation: { status: "HELD", expiresAt: "2027-01-01T00:00:00.000Z", pollAfterSeconds: null },
  payment: { allowed: true, reason: null, expiresAt: "2027-01-01T00:00:00.000Z" },
};
const closed = (status: string, reason: string) => ({
  reservation: { status, expiresAt: null, pollAfterSeconds: null },
  payment: { allowed: false, reason, expiresAt: null },
});
const native = { reservation: null, payment: { allowed: true, reason: null, expiresAt: null } };

function shop(...answers: (object | Response)[]) {
  const calls: { name: string; query: string; variables: Record<string, unknown>; cache?: string }[] = [];
  const fetch: FetchLike = async (_url, init) => {
    const { query, variables } = JSON.parse(init.body);
    const name = getOperationAST(parse(query))!.name!.value;
    calls.push({ name, query, variables, cache: (init as { cache?: string }).cache });
    const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
    if (answer instanceof Error) throw answer;
    if (answer instanceof Response) return answer;
    const order = { id: "o1", ...answer };
    return Response.json({
      data: name === "CommerceOrderByToken"
        ? { public: { order: { byToken: order } } }
        : { cart: { checkout: order } },
    });
  };
  const client = createClient({ org: "acme", workspaceSlug: "shop", fetch, retry: false });
  return { calls, commerce: client.commerce };
}

describe("checkout for a shop that can wait for stock", () => {
  it.each([false, true])("preserves a purchase key on explicit retry (pending=%s)", async (pendingStock) => {
    const { calls, commerce } = shop(new TypeError("response lost"), {
      ...(pendingStock ? pending : native),
      accessToken: access.accessToken,
    });
    const input: CmssyCheckoutInput = {
      customerEmail: "a@example.test",
      expectedTotal: 1250,
      idempotencyKey: "31d4d722-6294-402e-a11e-a1dbdde52001",
    };
    const submit = () => pendingStock
      ? commerce.cart.checkout({ ...input, acceptsPendingReservation: true })
      : commerce.cart.checkout(input);
    await expect(submit()).rejects.toMatchObject({ code: "NETWORK_ERROR" });
    expect(calls).toHaveLength(1);
    expect((await submit()).accessToken).toBe(access.accessToken);
    const expected = pendingStock ? { ...input, acceptsPendingReservation: true } : input;
    expect(calls.map(call => call.variables)).toEqual([{ input: expected }, { input: expected }]);
  });

  it("returns the waiting order at once and asks for its state only when the shop agreed", async () => {
    const { calls, commerce } = shop(pending);
    const order = await commerce.cart.checkout({
      customerEmail: "a@example.test",
      acceptsPendingReservation: true,
    });
    expect(order.reservation?.status).toBe("PENDING_RESERVATION");
    expect(order.payment.allowed).toBe(false);
    expect(calls.map((c) => c.name)).toEqual(["CommercePendingCheckout"]);
    expect(calls[0]!.variables).toEqual({
      input: { customerEmail: "a@example.test", acceptsPendingReservation: true },
    });
  });

  it("asks for no reservation or payment state without the choice", async () => {
    const { calls, commerce } = shop({});
    const order = await commerce.cart.checkout({ customerEmail: "a@example.test" });
    expectTypeOf(order).not.toHaveProperty("reservation");
    expect(calls[0]!.query).toBe(COMMERCE_CHECKOUT_MUTATION);
    expect(calls[0]!.query).not.toMatch(/reservation|payment/i);
    expect(calls[0]!.variables).toEqual({ input: { customerEmail: "a@example.test" } });
  });

  it("passes on the refusal of a shop that did not agree, after one attempt", async () => {
    const { calls, commerce } = shop(
      Response.json({ errors: [{ message: "stock", extensions: { code: "CONFLICT" } }] }),
    );
    const error = await commerce.cart.checkout({ customerEmail: "a@example.test" }).catch((e) => e);
    expect(isCmssyError(error, "CONFLICT")).toBe(true);
    expect(calls).toHaveLength(1);
  });
});

describe("following an order", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const run = async <T>(work: Promise<T>, ms = 120_000) => {
    const result = work.then((value) => ({ value }), (error: unknown) => ({ error }));
    await vi.advanceTimersByTimeAsync(ms);
    return result as Promise<{ value?: T; error?: unknown }>;
  };

  it("reads an order by its token and never from a cache", async () => {
    const { calls, commerce } = shop(held);
    expect((await commerce.orders.get(access)).reservation?.status).toBe("HELD");
    expect(calls[0]).toMatchObject({
      name: "CommerceOrderByToken",
      variables: { orderId: "o1", accessToken: "secret" },
      cache: "no-store",
    });
  });

  it("waits as long as the server asks between two reads", async () => {
    const { calls, commerce } = shop(pending, held);
    const seen: (string | undefined)[] = [];
    const work = commerce.orders.waitForStock(access, {
      onState: (order: CmssyPlacedOrder) => seen.push(order.reservation?.status),
    });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await work).reservation?.status).toBe("HELD");
    expect(seen).toEqual(["PENDING_RESERVATION", "HELD"]);
  });

  it("gives back a waiting order when the time is over, without a refusal", async () => {
    const { calls, commerce } = shop(pending);
    const { value } = await run(commerce.orders.waitForStock(access));
    expect(value?.reservation).toEqual(pending.reservation);
    expect(calls).toHaveLength(4);
  });

  it("does not look again when the next look falls after the time limit", async () => {
    const { calls, commerce } = shop(unknown);
    const { value } = await run(commerce.orders.waitForStock(access, { maxWaitMs: 59_999 }));
    expect(value?.reservation?.status).toBe("UNKNOWN");
    expect(calls).toHaveLength(1);
  });

  it.each([
    ["HELD", held],
    ["REJECTED", closed("REJECTED", "RESERVATION_REFUSED")],
    ["CANCELED", closed("CANCELED", "CANCELED")],
    ["EXPIRED", closed("EXPIRED", "RESERVATION_EXPIRED")],
    ["an order of a shop whose stock is in cmssy", native],
  ])("stops at once on %s", async (_name, state) => {
    const { calls, commerce } = shop(state);
    const { value } = await run(commerce.orders.waitForStock(access));
    expect(value?.reservation).toEqual(state.reservation);
    expect(calls).toHaveLength(1);
  });

  it("keeps the known state when a later look is refused by the rate limit", async () => {
    const busy = new Response("{}", { status: 429, headers: { "retry-after": "15" } });
    const { calls, commerce } = shop(pending, busy, held);
    const work = commerce.orders.waitForStock(access);
    await vi.advanceTimersByTimeAsync(24_999);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect((await work).reservation?.status).toBe("HELD");
  });

  it("fails when the first look fails or the order is unknown", async () => {
    const busy = new Response("{}", { status: 503 });
    expect(isCmssyError((await run(shop(busy).commerce.orders.waitForStock(access))).error, "UNAVAILABLE")).toBe(true);
    const missing = Response.json({ errors: [{ message: "x", extensions: { code: "NOT_FOUND" } }] });
    const { error } = await run(shop(pending, missing).commerce.orders.waitForStock(access));
    expect(isCmssyError(error, "NOT_FOUND")).toBe(true);
  });

  it("stops waiting when the page goes away", async () => {
    const { calls, commerce } = shop(pending);
    const leave = new AbortController();
    const work = commerce.orders.waitForStock(access, { signal: leave.signal }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(1_000);
    leave.abort(new Error("left"));
    expect(((await work) as Error).message).toBe("left");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(1);
  });
});

describe("payment", () => {
  it("lets a payment start only while the server allows it", async () => {
    expect((await shop(held).commerce.orders.requirePayable(access)).id).toBe("o1");
    expect((await shop(native).commerce.orders.requirePayable(access)).id).toBe("o1");
  });

  it.each([
    [pending, "RESERVATION_PENDING"],
    [unknown, "RESERVATION_PENDING"],
    [closed("REJECTED", "RESERVATION_REFUSED"), "RESERVATION_REFUSED"],
    [closed("EXPIRED", "RESERVATION_EXPIRED"), "RESERVATION_EXPIRED"],
    // A hold can be there while the payment is still blocked by something else.
    [{ ...held, payment: { allowed: false, reason: "NEEDS_REVIEW", expiresAt: null } }, "NEEDS_REVIEW"],
  ])("refuses with the reason of the server", async (state, reason) => {
    const error = await shop(state).commerce.orders.requirePayable(access).catch((e) => e);
    expect(isCmssyError(error, "PAYMENT_NOT_ALLOWED")).toBe(true);
    expect(error.reason).toBe(reason);
  });
});
