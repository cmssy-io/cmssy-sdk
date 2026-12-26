import type { CmssyOrderState } from "@cmssy/types";
import type { CmssyPriceDisplayMode, CmssyTaxedAmount } from "./buyer-prices";
import type { DeliveryRuntime, RequestOptions } from "./delivery-runtime";
import { typedOperation } from "./document";
import {
  ORDER_PROGRESS_FIELDS,
  type CmssyOrderProgressState,
} from "./commerce-orders";

export interface CmssyCartItem {
  id: string;
  recordId: string;
  quantity: number;
  notes: string | null;
  variantSelections: Record<string, string>;
  unitPrice: number;
  currentPrice: number | null;
  priceMismatch: boolean;
  line: CmssyTaxedAmount;
  snapshot: {
    name: string;
    sku: string | null;
    imageUrl: string | null;
    currency: string;
  };
}

/** Monetary amounts are in minor units. An empty cart may have no currency. */
export interface CmssyCart {
  id: string;
  channel: string | null;
  currency: string | null;
  displayMode: CmssyPriceDisplayMode;
  itemCount: number;
  items: CmssyCartItem[];
  subtotal: number;
  discountedTotal: number;
  shippingTotal: number;
  tax: number;
  totalGross: number;
}

export interface CmssyCartAddItem {
  recordId: string;
  quantity: number;
  variantSelections?: Record<string, string>;
  notes?: string | null;
}

export type CmssyCartQuoteInput = Omit<CmssyCartAddItem, "notes"> & {
  /** Require this currency. The workspace or channel determines the actual currency. */
  currency?: string;
};

/** One line in minor units, before cart discounts, shipping and checkout adjustments. */
export interface CmssyCartQuote {
  workspaceId: string;
  channel: string | null;
  recordId: string;
  variantKey: string | null;
  quantity: number;
  currency: string;
  unitPrice: number;
  subtotal: number;
  tierMinQty: number | null;
  pricesIncludeTax: boolean;
  memberPriceContext: boolean;
}

export type CmssyCartUpdateItem =
  | { quantity: number; notes?: string | null }
  | { quantity?: number; notes: string | null };

export interface CmssyCheckoutInput {
  /** Generate one random UUID per purchase. Reuse it with unchanged input only after a lost response. */
  idempotencyKey?: string;
  customerEmail: string;
  customerNote?: string;
  /** Send the displayed cart.totalGross to reject a change at checkout. */
  expectedTotal?: number;
  poNumber?: string;
  customFields?: Record<string, unknown>;
  shippingAddress?: {
    name: string;
    company?: string;
    line1: string;
    line2?: string;
    city: string;
    postalCode: string;
    region?: string;
    country: string;
    phone?: string;
    vatId?: string;
  };
}

export interface CmssyCheckoutOrder {
  id: string;
  orderNumber: number | null;
  state: CmssyOrderState;
  currency: string;
  total: number;
  /** Returned at checkout and on an authorized retry while the token is valid. */
  accessToken: string | null;
}

export type CmssyPendingCheckoutInput = CmssyCheckoutInput & {
  /**
   * Your shop shows that an order can wait for its stock. Without it, checkout
   * refuses with `CONFLICT` while an external system owns the stock.
   */
  acceptsPendingReservation: true;
};

interface CartScope {
  channel?: string;
}

const CART_FIELDS = `
  id channel currency displayMode itemCount
  subtotal discountedTotal shippingTotal tax totalGross
  items {
    id recordId quantity notes variantSelections unitPrice currentPrice priceMismatch
    line { net tax gross }
    snapshot { name sku imageUrl currency }
  }
`;

export const COMMERCE_CART_QUOTE_QUERY = typedOperation<
  { cart: { quote: CmssyCartQuote } },
  CartScope & CmssyCartQuoteInput
>(`query CommerceCartQuote($channel: String, $recordId: ID!, $quantity: Int!, $variantSelections: JSON, $currency: String) {
  cart {
    quote(channel: $channel, recordId: $recordId, quantity: $quantity, variantSelections: $variantSelections, currency: $currency) {
      workspaceId channel recordId variantKey quantity currency unitPrice subtotal
      tierMinQty pricesIncludeTax memberPriceContext
    }
  }
}`);

export const COMMERCE_CART_QUERY = typedOperation<
  { cart: { get: CmssyCart } },
  CartScope
>(`query CommerceCart($channel: String) {
  cart { get(channel: $channel) { ${CART_FIELDS} } }
}`);

export const COMMERCE_CART_ADD_MUTATION = typedOperation<
  { cart: { addItem: CmssyCart } },
  { input: CartScope & CmssyCartAddItem }
>(`mutation CommerceCartAdd($input: AddToCartInput!) {
  cart { addItem(input: $input) { ${CART_FIELDS} } }
}`);

export const COMMERCE_CART_UPDATE_MUTATION = typedOperation<
  { cart: { updateItem: CmssyCart } },
  { input: CartScope & { itemId: string } & CmssyCartUpdateItem }
>(`mutation CommerceCartUpdate($input: UpdateCartItemInput!) {
  cart { updateItem(input: $input) { ${CART_FIELDS} } }
}`);

export const COMMERCE_CART_REMOVE_MUTATION = typedOperation<
  { cart: { removeItem: CmssyCart } },
  CartScope & { itemId: string }
>(`mutation CommerceCartRemove($channel: String, $itemId: ID!) {
  cart {
    removeItem(channel: $channel, itemId: $itemId) {
      ${CART_FIELDS}
    }
  }
}`);

export const COMMERCE_CHECKOUT_MUTATION = typedOperation<
  { cart: { checkout: CmssyCheckoutOrder } },
  { input: CartScope & CmssyCheckoutInput }
>(`mutation CommerceCheckout($input: CheckoutInput!) {
  cart {
    checkout(input: $input) { id orderNumber state currency total accessToken }
  }
}`);

export const COMMERCE_PENDING_CHECKOUT_MUTATION = typedOperation<
  { cart: { checkout: CmssyCheckoutOrder & CmssyOrderProgressState } },
  { input: CartScope & CmssyPendingCheckoutInput }
>(`mutation CommercePendingCheckout($input: CheckoutInput!) {
  cart {
    checkout(input: $input) {
      id orderNumber state currency total accessToken ${ORDER_PROGRESS_FIELDS}
    }
  }
}`);

/**
 * The active cart belongs to the shopper's session, workspace and channel.
 * Supply a per-request fetch that carries the shopper's session and forwards
 * Set-Cookie on first write. The SDK keeps no session or active cart id.
 */
export function createCart(runtime: DeliveryRuntime) {
  // GraphQL scope injection only applies to top-level variables. These three
  // mutations carry their channel inside the input object, and never the
  // workspace: the delivery route names it.
  function scope(): CartScope & { workspaceId: undefined } {
    return {
      channel: runtime.config.channel?.trim() || undefined,
      workspaceId: undefined,
    };
  }

  function writeOptions(options?: RequestOptions): RequestOptions {
    return { ...runtime.bind(options), cache: "no-store", retry: false };
  }

  /**
   * With `acceptsPendingReservation` the order comes back at once and may still
   * wait for its stock. Keep its id and access token, then follow it with
   * `commerce.orders`. Retry a lost response only with the original key and input.
   */
  function checkout(
    input: CmssyPendingCheckoutInput,
    options?: RequestOptions,
  ): Promise<CmssyCheckoutOrder & CmssyOrderProgressState>;
  function checkout(
    input: CmssyCheckoutInput,
    options?: RequestOptions,
  ): Promise<CmssyCheckoutOrder>;
  async function checkout(
    input: CmssyCheckoutInput | CmssyPendingCheckoutInput,
    options?: RequestOptions,
  ) {
    const variables = { input: { ...input, ...scope() } };
    const result = await ("acceptsPendingReservation" in input &&
    input.acceptsPendingReservation === true
      ? runtime.execute(
          COMMERCE_PENDING_CHECKOUT_MUTATION,
          variables as { input: CartScope & CmssyPendingCheckoutInput },
          writeOptions(options),
        )
      : runtime.execute(
          COMMERCE_CHECKOUT_MUTATION,
          variables,
          writeOptions(options),
        ));
    return result.cart.checkout;
  }

  return {
    async quote(
      { recordId, quantity, variantSelections, currency }: CmssyCartQuoteInput,
      options?: RequestOptions,
    ) {
      const result = await runtime.execute(
        COMMERCE_CART_QUOTE_QUERY,
        { recordId, quantity, variantSelections, currency },
        { ...options, cache: "no-store" },
      );
      return result.cart.quote;
    },

    async get(options?: RequestOptions) {
      const result = await runtime.execute(
        COMMERCE_CART_QUERY,
        {},
        {
          ...options,
          cache: "no-store",
        },
      );
      return result.cart.get;
    },

    async addItem(input: CmssyCartAddItem, options?: RequestOptions) {
      const result = await runtime.execute(
        COMMERCE_CART_ADD_MUTATION,
        { input: { ...input, ...scope() } },
        writeOptions(options),
      );
      return result.cart.addItem;
    },

    async updateItem(
      itemId: string,
      patch: CmssyCartUpdateItem,
      options?: RequestOptions,
    ) {
      const result = await runtime.execute(
        COMMERCE_CART_UPDATE_MUTATION,
        { input: { ...patch, itemId, ...scope() } },
        writeOptions(options),
      );
      return result.cart.updateItem;
    },

    async removeItem(itemId: string, options?: RequestOptions) {
      const result = await runtime.execute(
        COMMERCE_CART_REMOVE_MUTATION,
        { itemId },
        writeOptions(options),
      );
      return result.cart.removeItem;
    },

    checkout,
  };
}
