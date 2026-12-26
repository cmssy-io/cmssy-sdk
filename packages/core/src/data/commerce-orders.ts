import type { CmssyOrderState } from "@cmssy/types";
import {
  CmssyError,
  isCmssyError,
  normalize,
  type DeliveryRuntime,
  type RequestOptions,
} from "./delivery-runtime";
import { typedOperation } from "./document";

/** What checkout returned. The token opens the order, so keep it private. */
export interface CmssyOrderAccess {
  orderId: string;
  accessToken: string;
}

/** Treat a status you do not know as one that still waits. */
export type CmssyOrderReservationStatus =
  | "PENDING_RESERVATION"
  | "HELD"
  | "REJECTED"
  | "UNKNOWN"
  | "CANCELED"
  | "EXPIRED";

export interface CmssyOrderReservation {
  status: CmssyOrderReservationStatus;
  /** When the hold ends. Null once the units are taken for this order. */
  expiresAt: string | null;
  /** Read the order again after it. Null when the status is final for now. */
  pollAfterSeconds: number | null;
}

export interface CmssyOrderPaymentStart {
  /** Start a payment only while it is true. */
  allowed: boolean;
  reason: string | null;
  expiresAt: string | null;
}

export interface CmssyOrderProgressState {
  /** Null when cmssy owns the stock: the order had its units from the start. */
  reservation: CmssyOrderReservation | null;
  payment: CmssyOrderPaymentStart;
}

export interface CmssyPlacedOrderItem {
  id: string;
  name: string;
  sku: string | null;
  quantity: number;
  /** For one unit, in minor units. */
  price: number;
}

export interface CmssyPlacedOrder extends CmssyOrderProgressState {
  id: string;
  orderNumber: number | null;
  state: CmssyOrderState;
  paymentStatus: string;
  currency: string;
  /** In minor units. */
  total: number;
  items: CmssyPlacedOrderItem[];
}

export interface CmssyOrderWaitOptions extends RequestOptions {
  /**
   * How long to look, requests included, 30 seconds by default. The order may
   * wait longer.
   */
  maxWaitMs?: number;
  /** Called with every state that was read. */
  onState?: (order: CmssyPlacedOrder) => void;
}

export const ORDER_PROGRESS_FIELDS = `
  reservation { status expiresAt pollAfterSeconds }
  payment { allowed reason expiresAt }
`;

export const COMMERCE_ORDER_BY_TOKEN_QUERY = typedOperation<
  { public: { order: { byToken: CmssyPlacedOrder } } },
  { orderId: string; accessToken: string }
>(`query CommerceOrderByToken($orderId: ID!, $accessToken: String!) {
  public {
    order {
      byToken(orderId: $orderId, accessToken: $accessToken) {
        id orderNumber state paymentStatus currency total ${ORDER_PROGRESS_FIELDS}
        items { id name sku quantity price }
      }
    }
  }
}`);

const DEFAULT_WAIT_MS = 30_000;
// setTimeout fires at once when the delay is longer than this, 24.8 days.
const MAX_TIMER_MS = 2 ** 31 - 1;

// An abort ends it early. The next look sends nothing then and settles the wait.
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
    if (signal.aborted) done();
  });
}

// Ends with the signal also when the transport does not listen to it.
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      try {
        normalize(signal.reason, signal);
      } catch (error) {
        reject(error);
      }
    };
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    void work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", stop));
  });
}

/** Follows an order after checkout, from the id and token checkout returned. */
export function createOrders(runtime: DeliveryRuntime) {
  async function get(
    { orderId, accessToken }: CmssyOrderAccess,
    options?: RequestOptions,
  ) {
    const result = await runtime.execute(
      COMMERCE_ORDER_BY_TOKEN_QUERY,
      { orderId, accessToken },
      { ...options, cache: "no-store" },
    );
    return result.public.order.byToken;
  }

  return {
    /** The current state. Call it after a refresh instead of checkout. */
    get,

    /**
     * Look at the order for a short time, no more often than the server asks.
     * Returns the last state: `reservation.pollAfterSeconds` is still set when
     * the order waits on. That is not a refusal, so keep the page open and look
     * again later. `maxWaitMs` covers the requests too: a look without an answer
     * by then is cancelled. When it was the first one there is no state to
     * return, so it throws `TIMEOUT`. The order still exists: read it with `get`.
     */
    async waitForStock(
      access: CmssyOrderAccess,
      { maxWaitMs = DEFAULT_WAIT_MS, onState, ...options }: CmssyOrderWaitOptions = {},
    ) {
      const until = performance.now() + maxWaitMs;
      const limit = new AbortController();
      const stop = () =>
        limit.abort(new DOMException("maxWaitMs is over", "TimeoutError"));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const arm = (left: number) => {
        if (!(left > 0)) return stop();
        if (left === Infinity) return;
        // A delayed callback must not extend the next chunk of the same budget.
        timer = left > MAX_TIMER_MS
          ? setTimeout(() => arm(until - performance.now()), MAX_TIMER_MS)
          : setTimeout(stop, left);
      };
      arm(maxWaitMs);
      const signal = options.signal
        ? AbortSignal.any([options.signal, limit.signal])
        : limit.signal;
      let order: CmssyPlacedOrder | undefined;
      try {
        for (;;) {
          let waitMs: number;
          try {
            order = await untilAborted(get(access, { ...options, signal }), signal);
            onState?.(order);
            const seconds = order.reservation?.pollAfterSeconds;
            if (seconds == null) return order;
            waitMs = seconds * 1000;
          } catch (error) {
            // One failed look says nothing about the order that is already known.
            if (!order || options.signal?.aborted) throw error;
            if (limit.signal.aborted) return order;
            if (!isCmssyError(error) || !error.retryable) throw error;
            waitMs = Math.max(
              error.retryAfterMs ?? 0,
              (order.reservation?.pollAfterSeconds ?? 0) * 1000,
            );
          }
          if (performance.now() + waitMs >= until) return order;
          await pause(waitMs, signal);
        }
      } finally {
        clearTimeout(timer);
      }
    },

    /**
     * Read the order right before you open a payment. Throws
     * `PAYMENT_NOT_ALLOWED`, with the server's reason, unless the server allows
     * it at this moment.
     */
    async requirePayable(access: CmssyOrderAccess, options?: RequestOptions) {
      const order = await get(access, options);
      if (order.payment.allowed !== true)
        throw new CmssyError(
          "PAYMENT_NOT_ALLOWED",
          "cmssy: this order cannot be paid now",
          undefined,
          order.payment.reason ?? undefined,
        );
      return order;
    },
  };
}
