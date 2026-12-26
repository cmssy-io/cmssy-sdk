import {
  BUYER_PRICES_QUERY,
  CMSSY_BUYER_PRICES_MAX_ITEMS,
  type BuyerPricesResult,
  type BuyerPricesVariables,
  type CmssyPriceQueryItem,
} from "./buyer-prices";
import { createCart } from "./commerce-cart";
import { createOrders } from "./commerce-orders";
import { createProducts } from "./commerce-products";
import {
  CmssyError,
  type DeliveryRuntime,
  type RequestOptions,
} from "./delivery-runtime";
import { typedOperation, withoutWorkspaceId } from "./document";
import {
  CMSSY_PUBLIC_PRICES_MAX_ITEMS,
  PUBLIC_PRICES_QUERY,
  type PublicPricesResult,
  type PublicPricesVariables,
} from "./public-prices";

import type { DefaultModels } from "./resource-records";

export type {
  CmssyCart,
  CmssyCartItem,
  CmssyCartAddItem,
  CmssyCartQuoteInput,
  CmssyCartQuote,
  CmssyCartUpdateItem,
  CmssyCheckoutInput,
  CmssyCheckoutOrder,
  CmssyPendingCheckoutInput,
} from "./commerce-cart";
export type {
  CmssyOrderAccess,
  CmssyOrderPaymentStart,
  CmssyOrderReservation,
  CmssyOrderReservationStatus,
  CmssyOrderProgressState,
  CmssyPlacedOrder,
  CmssyPlacedOrderItem,
  CmssyOrderWaitOptions,
} from "./commerce-orders";
export type {
  CmssyProduct,
  CmssyCatalogOptions,
  CmssyCatalogPage,
  CmssyProductList,
  CmssyProductListOptions,
  CmssyProductVariant,
  CmssyVariantPage,
  CmssyVariantOptions,
} from "./commerce-products";

export interface CmssyPublicPricesOptions extends RequestOptions {
  items: readonly CmssyPriceQueryItem[];
  channel?: string;
  locale?: string;
}

export interface CmssyBuyerPricesOptions extends RequestOptions {
  items: readonly CmssyPriceQueryItem[];
  channel?: string;
  accessToken: string;
}

export const COMMERCE_PUBLIC_PRICES_QUERY = typedOperation<
  PublicPricesResult,
  Omit<PublicPricesVariables, "workspaceId">
>(withoutWorkspaceId(PUBLIC_PRICES_QUERY));

export const COMMERCE_BUYER_PRICES_QUERY = typedOperation<
  BuyerPricesResult,
  Omit<BuyerPricesVariables, "workspaceId">
>(withoutWorkspaceId(BUYER_PRICES_QUERY));

function priceItems(items: readonly CmssyPriceQueryItem[], limit: number) {
  if (items.length > limit) {
    throw new CmssyError(
      "BAD_USER_INPUT",
      `cmssy: at most ${limit} items per price query`,
    );
  }
  return items.map(({ recordId, variantKey }) => ({ recordId, variantKey }));
}

export function createCommerce<Models = DefaultModels>(
  runtime: DeliveryRuntime,
) {
  return {
    products: createProducts<Models>(runtime),
    prices: {
      /** Anonymous channel pricing. A withheld or unavailable price stays null. */
      async public({
        items,
        channel = runtime.config.channel,
        locale = runtime.locale,
        ...options
      }: CmssyPublicPricesOptions) {
        if (!channel?.trim()) {
          throw new CmssyError(
            "BAD_USER_INPUT",
            "cmssy: public prices require a sales channel",
          );
        }
        const result = await runtime.execute(
          COMMERCE_PUBLIC_PRICES_QUERY,
          {
            items: priceItems(items, CMSSY_PUBLIC_PRICES_MAX_ITEMS),
            channel: channel.trim(),
            locale,
            previewSecret: runtime.previewSecret,
          },
          options,
        );
        return result.public.pricing.prices;
      },

      /** The signed-in member's prices, before quantity breaks. */
      async buyer({
        items,
        accessToken,
        channel,
        ...options
      }: CmssyBuyerPricesOptions) {
        if (!accessToken?.trim()) {
          throw new CmssyError(
            "BAD_USER_INPUT",
            "cmssy: buyer prices require a member access token",
          );
        }
        if (!items.length) return [];
        const result = await runtime.execute(
          COMMERCE_BUYER_PRICES_QUERY,
          {
            items: priceItems(items, CMSSY_BUYER_PRICES_MAX_ITEMS),
            channel: channel?.trim(),
            previewSecret: runtime.previewSecret,
          },
          {
            ...options,
            headers: {
              ...options.headers,
              authorization: `Bearer ${accessToken.trim()}`,
            },
            cache: "no-store",
          },
        );
        return result.account.prices;
      },
    },
    cart: createCart(runtime),
    orders: createOrders(runtime),
  };
}

export type CmssyCommerce<Models = DefaultModels> = ReturnType<
  typeof createCommerce<Models>
>;
