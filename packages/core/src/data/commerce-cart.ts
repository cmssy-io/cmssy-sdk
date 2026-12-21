import type { CmssyOrderState } from "@cmssy/types";
import type { CmssyPriceDisplayMode, CmssyTaxedAmount } from "./buyer-prices";
import type { DeliveryRuntime, RequestOptions } from "./delivery-runtime";
import { typedOperation } from "./document";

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
  /** Only the original checkout response can include this confirmation token. */
  accessToken: string | null;
}

interface CartScope {
  workspaceId: string;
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
>(`query CommerceCartQuote($workspaceId: ID!, $channel: String, $recordId: ID!, $quantity: Int!, $variantSelections: JSON, $currency: String) {
  cart {
    quote(workspaceId: $workspaceId, channel: $channel, recordId: $recordId, quantity: $quantity, variantSelections: $variantSelections, currency: $currency) {
      workspaceId channel recordId variantKey quantity currency unitPrice subtotal
      tierMinQty pricesIncludeTax memberPriceContext
    }
  }
}`);

export const COMMERCE_CART_QUERY = typedOperation<
  { cart: { get: CmssyCart } },
  CartScope
>(`query CommerceCart($workspaceId: ID!, $channel: String) {
  cart { get(workspaceId: $workspaceId, channel: $channel) { ${CART_FIELDS} } }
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
>(`mutation CommerceCartRemove($workspaceId: ID!, $channel: String, $itemId: ID!) {
  cart {
    removeItem(workspaceId: $workspaceId, channel: $channel, itemId: $itemId) {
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

function writeOptions(options?: RequestOptions): RequestOptions {
  return { ...options, cache: "no-store", retry: false };
}

/**
 * The active cart belongs to the shopper's session, workspace and channel.
 * Supply a per-request fetch that carries the shopper's session and forwards
 * Set-Cookie on first write. The SDK keeps no session or active cart id.
 */
export function createCart(runtime: DeliveryRuntime) {
  // GraphQL scope injection only applies to top-level variables. These three
  // mutations carry their workspace and channel inside the input object.
  async function scope(options?: RequestOptions): Promise<CartScope> {
    return {
      workspaceId: await runtime.resolveWorkspaceId(options),
      channel: runtime.config.channel?.trim() || undefined,
    };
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
      const request = runtime.bind(options);
      const result = await runtime.execute(
        COMMERCE_CART_ADD_MUTATION,
        { input: { ...input, ...(await scope(request)) } },
        writeOptions(request),
      );
      return result.cart.addItem;
    },

    async updateItem(
      itemId: string,
      patch: CmssyCartUpdateItem,
      options?: RequestOptions,
    ) {
      const request = runtime.bind(options);
      const result = await runtime.execute(
        COMMERCE_CART_UPDATE_MUTATION,
        { input: { ...patch, itemId, ...(await scope(request)) } },
        writeOptions(request),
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

    async checkout(input: CmssyCheckoutInput, options?: RequestOptions) {
      const request = runtime.bind(options);
      const result = await runtime.execute(
        COMMERCE_CHECKOUT_MUTATION,
        { input: { ...input, ...(await scope(request)) } },
        writeOptions(request),
      );
      return result.cart.checkout;
    },
  };
}
