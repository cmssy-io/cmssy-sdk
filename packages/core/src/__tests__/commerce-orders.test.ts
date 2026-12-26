import { getOperationAST, parse } from "graphql";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  createClient,
  isCmssyError,
  type CmssyCheckoutInput,
  type CmssyError,
  type CmssyOrderWaitOptions,
  type CmssyPlacedOrder,
  type FetchLike,
  type RetryOption,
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
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date", "performance", "setTimeout", "clearTimeout"] }));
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
    expect(calls, "a fourth look would start at 30 seconds, with no time left for an answer").toHaveLength(3);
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
    expect(vi.getTimerCount(), "the pause that ended early must not keep its timer").toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(1);
  });
});

describe("the time limit of a wait covers the requests (CMS-2683)", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date", "performance", "setTimeout", "clearTimeout"] }));
  afterEach(() => void vi.useRealTimers());
  type Look = [ms: number, answer: object | number];

  function slowShop(looks: Look[], { obeysSignal = true, retry = false as RetryOption } = {}) {
    const started = Date.now();
    const asked: number[] = [];
    const signals: (AbortSignal | undefined)[] = [];
    const fetch: FetchLike = (_url, init) => {
      const { signal } = init;
      const [ms, answer] = looks[Math.min(asked.length, looks.length - 1)]!;
      asked.push(Date.now() - started);
      signals.push(signal);
      return new Promise((resolve, reject) => {
        const timer = ms < Infinity && setTimeout(
          () => resolve(typeof answer === "number"
            ? new Response("{}", { status: answer })
            : Response.json({ data: { public: { order: { byToken: { id: "o1", ...answer } } } } })),
          ms,
        );
        if (obeysSignal)
          signal?.addEventListener("abort", () => {
            if (timer) clearTimeout(timer);
            reject(signal.reason);
          });
      });
    };
    const { commerce } = createClient({ org: "acme", workspaceSlug: "shop", fetch, retry });
    const wait = async (
      options: CmssyOrderWaitOptions,
      act?: { at: number; run: () => void },
      watchMs = 120_000,
    ) => {
      const result = commerce.orders.waitForStock(access, options).then(
        (order) => ({ status: order.reservation?.status, at: Date.now() - started }),
        (error: unknown) => ({ error, at: Date.now() - started }),
      );
      if (act) setTimeout(act.run, act.at);
      await vi.advanceTimersByTimeAsync(watchMs);
      expect(vi.getTimerCount(), "a timer that stays behind keeps a Node process alive").toBe(0);
      return result;
    };
    return { asked, signals, wait };
  }

  describe.each([["obeys", true], ["ignores", false]])("a transport that %s the signal", (_name, obeysSignal) => {
    it("gives back the last state when a later look has no answer in time", async () => {
      const { asked, signals, wait } = slowShop([[100, pending], [60_000, held]], { obeysSignal });
      expect(await wait({ maxWaitMs: 15_000 })).toEqual({ status: "PENDING_RESERVATION", at: 15_000 });
      expect(asked).toEqual([0, 10_100]);
      expect(signals[1]?.aborted, "the request nobody waits for must be cancelled").toBe(true);
    });

    it("fails with TIMEOUT when the first look has no answer in time", async () => {
      const { asked, signals, wait } = slowShop([[60_000, held]], { obeysSignal });
      const { error, at } = await wait({ maxWaitMs: 15_000 }) as { error: unknown; at: number };
      expect(isCmssyError(error, "TIMEOUT")).toBe(true);
      expect((error as CmssyError).retryable).toBe(true);
      expect([at, asked.length, signals[0]?.aborted]).toEqual([15_000, 1, true]);
    });

    it("throws the reason of the caller at once, also when a state is known", async () => {
      for (const [looks, at] of [[[[60_000, held]], 2_000], [[[0, pending], [60_000, held]], 12_000]] as [Look[], number][]) {
        const { asked, signals, wait } = slowShop(looks, { obeysSignal });
        const leave = new AbortController();
        const left = new Error("left");
        const result = await wait({ signal: leave.signal }, { at, run: () => leave.abort(left) });
        expect(result).toEqual({ error: left, at });
        expect(asked).toHaveLength(looks.length);
        expect(signals.at(-1)?.aborted).toBe(true);
      }
    });
  });

  it("takes an answer that arrives just before the limit", async () => {
    const { signals, wait } = slowShop([[100, pending], [4_899, held]]);
    expect(await wait({ maxWaitMs: 15_000 })).toEqual({ status: "HELD", at: 14_999 });
    expect(signals.some((signal) => signal?.aborted)).toBe(false);
  });

  it("ends at once when the caller leaves while a state is shown", async () => {
    const { asked, wait } = slowShop([[100, pending], [0, held]]);
    const caller = new AbortController();
    const left = new Error("left");
    const result = await wait({ signal: caller.signal, onState: () => caller.abort(left) });
    expect(result).toEqual({ error: left, at: 100 });
    expect(asked).toHaveLength(1);
  });

  it("does not take a timeout of the caller for its own limit", async () => {
    const { wait } = slowShop([[100, pending], [60_000, held]]);
    const caller = new AbortController();
    const { error, at } = await wait(
      { maxWaitMs: 15_000, signal: caller.signal },
      { at: 12_000, run: () => caller.abort(new DOMException("too slow", "TimeoutError")) },
    ) as { error: unknown; at: number };
    expect([isCmssyError(error, "TIMEOUT"), at]).toEqual([true, 12_000]);
  });

  it.each<[string, Look[], number, number, number]>([
    ["a look", [[100, pending], [60_000, held]], 12_000, 2, 15_000],
    // At 9 s the next allowed look is at 19 s, beyond the 15 s budget.
    ["a pause", [[9_000, pending], [100, held]], 5_000, 1, 9_000],
  ])("ends in time when the clock of the device is set back before %s that passes the limit", async (_name, looks, at, sent, elapsed) => {
    const { asked, wait } = slowShop(looks);
    const hour = 3_600_000;
    const result = await wait({ maxWaitMs: 15_000 }, { at, run: () => vi.setSystemTime(Date.now() - hour) });
    expect(result).toEqual({ status: "PENDING_RESERVATION", at: elapsed - hour });
    expect(asked).toHaveLength(sent);
  });

  it.each([0, -1])("sends nothing when there is no time at all (%s)", async (maxWaitMs) => {
    const { asked, wait } = slowShop([[0, held]]);
    const { error, at } = await wait({ maxWaitMs }) as { error: unknown; at: number };
    expect([isCmssyError(error, "TIMEOUT"), at, asked]).toEqual([true, 0, []]);
  });

  it("starts no look at the limit itself", async () => {
    const { asked, wait } = slowShop([[100, pending]]);
    expect(await wait({ maxWaitMs: 20_200 })).toEqual({ status: "PENDING_RESERVATION", at: 10_200 });
    expect(asked).toEqual([0, 10_100]);
  });

  it("stops the retries of a look at the limit", async () => {
    const retry = { maxRetries: 50, baseDelayMs: 1_000, maxDelayMs: 1_000, maxTotalWaitMs: 60_000 };
    const { asked, wait } = slowShop([[0, pending], [0, 503]], { retry });
    expect(await wait({ maxWaitMs: 15_000 })).toEqual({ status: "PENDING_RESERVATION", at: 15_000 });
    expect(asked.length).toBeGreaterThan(2);
    expect(Math.max(...asked)).toBeLessThan(15_000);
  });

  it("does not grant extra time after a late timer callback", async () => {
    const chunk = 2 ** 31 - 1;
    const { wait } = slowShop([[Infinity, held]]);
    const start = Date.now();
    let lag = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => Date.now() - start + lag);
    try {
      // The first timer wakes two seconds late, beyond the remaining second.
      const result = await wait(
        { maxWaitMs: chunk + 1_000 },
        { at: chunk - 1, run: () => { lag = 2_000; } },
        chunk + 3_000,
      ) as { error: unknown; at: number };
      expect([isCmssyError(result.error, "TIMEOUT"), result.at]).toEqual([true, chunk]);
    } finally {
      clock.mockRestore();
    }
  });

  it("keeps a limit that is longer than one timer can run", async () => {
    const day = 86_400_000;
    const { wait } = slowShop([[Infinity, held]]);
    const { error, at } = await wait({ maxWaitMs: 60 * day }, undefined, 90 * day) as { error: unknown; at: number };
    expect([isCmssyError(error, "TIMEOUT"), at]).toEqual([true, 60 * day]);
  });

  it("looks as long as it takes without a limit, also longer than one timer can run", async () => {
    const day = 86_400_000;
    const tomorrow = { ...pending, reservation: { ...pending.reservation, pollAfterSeconds: day / 1000 } };
    const { wait } = slowShop([...Array.from({ length: 26 }, (): Look => [100, tomorrow]), [100, held]]);
    expect(await wait({ maxWaitMs: Infinity }, undefined, 30 * day)).toEqual({ status: "HELD", at: 26 * day + 2_700 });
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
