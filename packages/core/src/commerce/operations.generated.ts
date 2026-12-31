/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
export type AnnounceListingCapabilitiesInput = {
  accountId: string;
  assignmentRevision: number;
  /** Declare FULL or TITLE_ONLY with UPDATE_CONTENT. Omit to disable bulk content changes. */
  bulkContentMode?: string | null | undefined;
  /** Version 1. */
  contractVersion: number;
  /** Current declarationRevision, zero before the first announcement. */
  expectedRevision: number;
  /** Replace the complete declaration. Empty withdraws every operation. PUBLISH requires END for each kind. */
  operations: Array<ListingCapabilityInput>;
  /** Opt in to version 2 for publishing with a gross unit price or changing an offer price. */
  priceContractVersion?: number | null | undefined;
  /** Opt in to version 3 for changing an offer quantity. Requires UPDATE_STOCK and a conditional write on the channel. */
  stockContractVersion?: number | null | undefined;
};

export type ChangeAction =
  | 'CREATED'
  | 'DELETED'
  | 'UPDATED';

/** What changed, and the scope that shows it: PRODUCT, PRICE_LIST, PRICE products:read; CUSTOMER, COMPANY customers:read; STOCK inventory:read; ORDER, RETURN orders:read; SHIPMENT shipments:read; STOCK_OPERATION inventory:confirm; RESERVATION inventory:reserve. Shipments, stock operations and reservations are shown only to the integration they belong to. */
export type ChangeType =
  | 'COMPANY'
  | 'CUSTOMER'
  | 'ORDER'
  | 'PRICE'
  | 'PRICE_LIST'
  | 'PRODUCT'
  | 'RESERVATION'
  | 'RETURN'
  | 'SHIPMENT'
  | 'STOCK'
  | 'STOCK_OPERATION';

export type ClaimExternalOperationInput = {
  /** Only true when the original ERP can atomically check the hold, apply the original key once and persist the outcome. */
  confirmDeduplication: boolean;
  /** Read the original live reservation reference independently from your ERP. */
  holdReference: string;
  key: string;
  orderId: string;
  poolId: string;
  recoveryId: string;
};

export type CommerceOperationStatus =
  | 'EXPIRED'
  | 'SUCCEEDED';

/** An opaque case-sensitive key in the authenticated integration. Surrounding whitespace is invalid. */
export type ExternalKeyInput = {
  /** Up to 256 characters. Preserve leading zeros. */
  externalId: string;
  /** Up to 64 characters. */
  externalType: string;
};

export type ExternalOperationAction =
  | 'COMMIT'
  | 'RELEASE'
  | 'RESERVE'
  | 'RESTOCK';

export type ExternalOperationResult =
  | 'REJECTED'
  | 'SUCCEEDED';

export type ExternalOperationStatus =
  | 'CONFLICT'
  | 'PENDING'
  | 'REJECTED'
  | 'SUCCEEDED'
  | 'UNKNOWN';

export type IntegrationOrderInput = {
  /** The order's currency: the default currency (when omitted) or one of the workspace's additional currencies. Product lines are priced in it - a product with no price in it is refused with NO_PRICE_IN_CURRENCY - and custom line prices are minor units of it. */
  currency?: string | null | undefined;
  customerEmail: string;
  customerId?: string | null | undefined;
  /** Unique within this integration and operation. Repeat with identical input to recover the original receipt. */
  idempotencyKey: string;
  items: Array<ManualOrderItemInput>;
  /** Delivery address. Its country decides reverse charge for a verified company buyer. */
  shippingAddress?: ShippingAddressInput | null | undefined;
};

export type InventoryReservationAction =
  | 'COMMIT'
  | 'RELEASE'
  | 'RESERVE';

export type InventoryReservationLineInput = {
  quantity: number;
  recordId: string;
  /** Persistent variant UUID. Required when the product has variants. */
  variantId?: string | null | undefined;
};

export type InventoryReservationStatus =
  | 'COMMITTED'
  | 'EXPIRED'
  | 'HELD'
  | 'RELEASED';

export type ListingCapabilityInput = {
  /** SIMPLE, VARIANT */
  kinds: Array<string>;
  /** PUBLISH, UPDATE_CONTENT, UPDATE_PRICE, UPDATE_STOCK, PAUSE, RESUME, END, IMPORT */
  operation: string;
};

export type ListingCapabilityStatus =
  | 'DISABLED'
  | 'MISSING'
  | 'READY'
  | 'WITHDRAWN';

export type ListingImportOfferInput = {
  externalOfferId: string;
  /** Opaque version that changes when the offer changes. */
  fingerprint: string;
  namespace: string;
  price?: ListingImportPriceInput | null | undefined;
  sku?: string | null | undefined;
  /** ACTIVE or PAUSED. */
  state: string;
};

/** Anonymous gross price of one unit as the marketplace shows it. An observation, never a request to change a price. */
export type ListingImportPriceInput = {
  /** Positive integer in minor units. */
  amountMinor: number;
  /** Uppercase code. */
  currency: string;
  /** Time of the readback. For a command this must be at or after claim. */
  observedAt: string;
};

export type ListingKind =
  | 'SIMPLE'
  | 'VARIANT';

export type ListingOperation =
  | 'END'
  | 'IMPORT'
  | 'PAUSE'
  | 'PUBLISH'
  | 'RESUME'
  | 'UPDATE_CONTENT'
  | 'UPDATE_PRICE'
  | 'UPDATE_STOCK';

/** Quantity of one offer as the marketplace shows it. An observation, never a request to change a quantity. */
export type ListingStockObservationInput = {
  /** Time of the read. For a command this must be at or after claim. */
  observedAt: string;
  /** Whole units, 0 or more. */
  quantity: number;
  /** Opaque version of the offer quantity on the channel. Changes whenever the quantity does. The next write is conditional on it. */
  sourceVersion: string;
};

export type ManualOrderItemInput = {
  name?: string | null | undefined;
  price?: number | null | undefined;
  quantity: number;
  recordId?: string | null | undefined;
  variantSelections?: unknown;
};

export type OrderDeliveryStatus =
  | 'delivered'
  | 'exception'
  | 'in_transit'
  | 'none'
  | 'partially_delivered';

export type OrderFulfillmentBlock =
  | 'STOCK_SHORTAGE';

export type OrderReturnStatus =
  | 'approved'
  | 'canceled'
  | 'completed'
  | 'received'
  | 'rejected'
  | 'requested';

export type OrderState =
  | 'canceled'
  | 'closed'
  | 'open';

export type ReferenceKind =
  | 'CUSTOMER'
  | 'ORDER'
  | 'PRODUCT'
  | 'SHIPMENT'
  | 'VARIANT';

export type ReferenceStatus =
  | 'ACTIVE'
  | 'NOT_FOUND'
  | 'TARGET_MISSING'
  | 'UNBOUND'
  | 'WITHDRAWN';

export type ReferenceTargetInput = {
  /** Record ID for products, variants and customers. Order ID for orders and shipments. */
  id: string;
  kind: ReferenceKind;
  /** UUID of a shipment owned by this integration, required only for SHIPMENT. */
  shipmentId?: string | null | undefined;
  /** Persistent variant UUID, required only for VARIANT. */
  variantId?: string | null | undefined;
};

export type ReportExternalOperationInput = {
  /** On the first successful RESERVE report, bind a stable reservation reference from the original ERP for future recovery. */
  holdReference?: string | null | undefined;
  /** The key of the command, exactly as it was delivered. */
  key: string;
  orderId: string;
  poolId: string;
  /** Report only what the ERP has recorded. While it is unsure, report nothing and look the key up again. */
  result: ExternalOperationResult;
};

export type ReserveInventoryInput = {
  /** Your own name for this write, 1 to 200 characters, so you can recognise it in the stock history. Unlike idempotencyKey it does not have to be unique. It is part of the input: a repeat has to send the same value. */
  clientOperationId?: string | null | undefined;
  /** Lifetime from the moment the units are held, by the server's clock: 60 to 604800 seconds. */
  expiresInSeconds: number;
  /** Up to 200 characters, unique within this integration and operation. Repeat it with identical input to recover the original receipt. Different input gives IDEMPOTENCY_CONFLICT. */
  idempotencyKey: string;
  /** 1 to 100 lines. A record or variant can appear once: a repeat gives BAD_USER_INPUT. */
  lines: Array<InventoryReservationLineInput>;
};

export type ReturnOrigin =
  | 'buyer'
  | 'merchant';

export type ReturnReason =
  | 'damaged'
  | 'defective'
  | 'no_longer_needed'
  | 'not_as_described'
  | 'other'
  | 'wrong_item';

/** A sale exactly as the marketplace recorded it. Every amount is an integer in minor units of the currency, from 0 to 2147483647. cmssy never recalculates it from the current catalog. */
export type SaleDocumentInput = {
  currency: string;
  customerEmail?: string | null | undefined;
  lines: Array<SaleLineInput>;
  /** Applies to unitPrice, discount, total and the shipping price. */
  pricesIncludeTax: boolean;
  saleId: string;
  shipping?: SaleShippingInput | null | undefined;
  shippingAddress?: ShippingAddressInput | null | undefined;
  soldAt: string;
  /** Omission or UNKNOWN leaves historical attribution uncertain. */
  soldAtPrecision?: SaleSoldAtPrecision | null | undefined;
  source: SaleSourceInput;
  taxRounding: SaleTaxRounding;
  totals: SaleTotalsInput;
};

export type SaleLineInput = {
  /** The discount of the whole line, not of one unit. */
  discount: number;
  /** The line ID on the marketplace, unique in the sale. */
  id: string;
  name: string;
  offer?: SaleOfferInput | null | undefined;
  quantity: number;
  /** Omit it when the marketplace has none. */
  sku?: string | null | undefined;
  /** The tax of the whole line. */
  tax: number;
  /** Percent from 0 to 100, at most 4 decimal places. */
  taxRate: number;
  /** unitPrice * quantity - discount. */
  total: number;
  unitPrice: number;
};

export type SaleLineMapping =
  | 'OPERATOR'
  | 'SKU';

/** MISSING_SKU: the marketplace sent none. UNKNOWN_SKU: no product on sale has it. A withdrawn variant can still be chosen in the mapping. AMBIGUOUS_SKU: several do. VARIANT_REQUIRED: it names a product that is sold in variants. VARIANT_ID_MISSING: the variant has no lasting ID yet. INVALID_MAPPING: the product or variant of this line is gone. A line that was mapped once never moves to another product by itself. */
export type SaleLineProblem =
  | 'AMBIGUOUS_SKU'
  | 'INVALID_MAPPING'
  | 'MISSING_SKU'
  | 'UNKNOWN_SKU'
  | 'VARIANT_ID_MISSING'
  | 'VARIANT_REQUIRED';

/** The seller account's case-sensitive offer key. A listing ID is only a hint and must match its history. */
export type SaleOfferInput = {
  externalOfferId: string;
  listingId?: string | null | undefined;
  namespace: string;
};

export type SaleOfferStatus =
  | 'AMBIGUOUS'
  | 'CONFLICT'
  | 'LEGACY'
  | 'MATCHED'
  | 'MISSING_ID'
  | 'PENDING_MAPPING'
  | 'UNBOUND'
  | 'UNCERTAIN_TIME';

export type SaleShippingInput = {
  label: string;
  price: number;
  tax: number;
  /** Percent from 0 to 100, at most 4 decimal places. */
  taxRate: number;
};

export type SaleSoldAtPrecision =
  | 'MILLISECOND'
  | 'SECOND'
  | 'UNKNOWN';

export type SaleSourceInput = {
  account: string;
  marketplace: string;
};

/** NEEDS_MAPPING waits until an operator maps every line to a product. READY has every line mapped and is only an answer of check. IMPORTED has an order. */
export type SaleStatus =
  | 'IMPORTED'
  | 'NEEDS_MAPPING'
  | 'READY';

/** How the stock of the sale is settled. cmssy never switches to another way by itself. A field that the mode does not use is refused. */
export type SaleStockInput = {
  /** ERP only. The epoch of the stock pool in which the ERP took the units. */
  epoch?: number | null | undefined;
  mode: SaleStockMode;
  /** ERP only. The document of the ERP that proves it. One document settles one sale. */
  reference?: string | null | undefined;
  /** RESERVATION only. It must still be held, with exactly the tracked lines of the sale. One reservation settles one sale. */
  reservationId?: string | null | undefined;
};

/** LOCAL: cmssy takes the units now. RESERVATION: cmssy commits units that the same integration held with inventory.reserve. ERP: the external owner of the stock already took them, and cmssy sends it no command. */
export type SaleStockMode =
  | 'ERP'
  | 'LOCAL'
  | 'RESERVATION';

/** How the marketplace rounded the tax: once per unit, once per line, or once for all lines at the same rate, with or without the shipping at that rate. */
export type SaleTaxRounding =
  | 'PER_LINE'
  | 'PER_RATE'
  | 'PER_UNIT';

export type SaleTotalsInput = {
  /** The sum of line discounts. */
  discount: number;
  /** The shipping price, 0 without shipping. */
  shipping: number;
  /** The sum of unitPrice * quantity. */
  subtotal: number;
  /** The tax of all lines and of shipping. */
  tax: number;
  /** subtotal - discount + shipping, plus tax when prices do not include it. */
  total: number;
};

export type ShipmentStatus =
  | 'canceled'
  | 'delivered'
  | 'exception'
  | 'in_transit'
  | 'label_purchased'
  | 'out_for_delivery'
  | 'pending'
  | 'returned_to_sender';

/** Postal address for the order, frozen on the order at checkout (CMS-913). */
export type ShippingAddressInput = {
  city: string;
  company?: string | null | undefined;
  /** ISO 3166-1 alpha-2 country code */
  country: string;
  line1: string;
  line2?: string | null | undefined;
  name: string;
  phone?: string | null | undefined;
  postalCode: string;
  region?: string | null | undefined;
  vatId?: string | null | undefined;
};

export type StockOwner =
  | 'EXTERNAL'
  | 'NATIVE';

export type StockTargetInput = {
  recordId: string;
  /** Persistent variant UUID. Required when the product has variants. */
  variantId?: string | null | undefined;
};

export type UpdateShipmentInput = {
  /** Omitted leaves it unchanged; null clears it. */
  carrier?: string | null | undefined;
  /** When the parcel was delivered, applied on the write that moves it into delivered; not earlier than shippedAt. Given while the parcel is already delivered, it changes nothing; a parcel that leaves delivered loses its deliveredAt and takes a new one when it is delivered again. Omitted or null means the write time. Must not be more than 5 minutes in the future (a value within that is stored as now) nor earlier than the workspace's creation. */
  deliveredAt?: string | null | undefined;
  /** Optimistic-concurrency precondition: the parcel's updatedAt as the caller last read it. When given and the parcel changed since, the update fails with VERSION_CONFLICT and nothing is written. */
  expectedUpdatedAt?: string | null | undefined;
  /** Omitted leaves it unchanged; null clears it. */
  labelUrl?: string | null | undefined;
  /** Recorded in the status history with the new status. */
  note?: string | null | undefined;
  orderId: string;
  shipmentId: string;
  /** When the parcel was handed to the carrier, applied on the write that moves it into a shipped status (in_transit, out_for_delivery, delivered). A stored shippedAt is never overwritten; given for a status the parcel already holds, it changes nothing. Omitted or null means deliveredAt, else the write time. Must not be more than 5 minutes in the future (a value within that is stored as now) nor earlier than the workspace's creation. */
  shippedAt?: string | null | undefined;
  status?: ShipmentStatus | null | undefined;
  /** Omitted leaves it unchanged; null clears it. */
  trackingNumber?: string | null | undefined;
  /** Omitted leaves it unchanged; null clears it. */
  trackingUrl?: string | null | undefined;
};

export type CommerceListingCapabilitiesFragment = { contractVersion: number, priceContractVersion: number | null, stockContractVersion: number | null, assignmentRevision: number, declarationRevision: number, status: ListingCapabilityStatus, operations: Array<{ operation: ListingOperation, kinds: Array<ListingKind> }> };

export type CommerceListingCommandFragment = { commandId: string, listingId: string, accountId: string, operation: string, contractVersion: number, assignmentRevision: number, listingRevision: number, status: string, attempt: number, leaseUntil: string | null, retryAfter: string | null, error: { code: string, field: string | null } | null };

export type CommerceListingCapabilitiesGetQueryVariables = Exact<{
  accountId: string;
}>;


export type CommerceListingCapabilitiesGetQuery = { listing: { effectiveCapabilities: { contractVersion: number, priceContractVersion: number | null, stockContractVersion: number | null, assignmentRevision: number, declarationRevision: number, status: ListingCapabilityStatus, operations: Array<{ operation: ListingOperation, kinds: Array<ListingKind> }> } } };

export type CommerceListingCapabilitiesAnnounceMutationVariables = Exact<{
  input: AnnounceListingCapabilitiesInput;
}>;


export type CommerceListingCapabilitiesAnnounceMutation = { listing: { announceCapabilities: { contractVersion: number, priceContractVersion: number | null, stockContractVersion: number | null, assignmentRevision: number, declarationRevision: number, status: ListingCapabilityStatus, operations: Array<{ operation: ListingOperation, kinds: Array<ListingKind> }> } } };

export type CommerceListingContentQueryVariables = Exact<{
  accountId: string;
  listingId: string;
  expectedContentRevision?: string | null | undefined;
}>;


export type CommerceListingContentQuery = { listing: { content: { contractVersion: number, contentRevision: string, locale: string, title: string, description: string | null, media: Array<string>, attributes: Array<{ key: string, value: string }> } } };

export type CommerceListingSchemaRequestsQueryVariables = Exact<{
  accountId: string;
  first?: number | null | undefined;
  after?: string | null | undefined;
}>;


export type CommerceListingSchemaRequestsQuery = { listing: { schemaRequests: { nextCursor: string | null, generation: number, assignmentRevision: number, items: Array<{ categoryId: string, version: string, requestRevision: number }> } } };

export type CommerceListingCategoriesReportMutationVariables = Exact<{
  accountId: string;
  assignmentRevision: number;
  contractVersion: number;
  page: unknown;
}>;


export type CommerceListingCategoriesReportMutation = { listing: { reportCategories: { generation: number, page: number, complete: boolean } } };

export type CommerceListingSchemaReportMutationVariables = Exact<{
  accountId: string;
  assignmentRevision: number;
  categoryId: string;
  contractVersion: number;
  requestRevision: number;
  schema: unknown;
  version: string;
}>;


export type CommerceListingSchemaReportMutation = { listing: { reportSchema: { version: string, digest: string | null, conflict: boolean } } };

export type CommerceListingImportPageMutationVariables = Exact<{
  sessionId: string;
  pass: number;
  page: number;
  final: boolean;
  checkpoint: string;
  kinds: Array<string>;
  offers: Array<ListingImportOfferInput>;
}>;


export type CommerceListingImportPageMutation = { listing: { submitImportPage: { sessionId: string, pass: number, nextPage: number, complete: boolean } } };

export type CommerceListingCommandsOpenQueryVariables = Exact<{
  accountId: string;
  first?: number | null | undefined;
  after?: string | null | undefined;
}>;


export type CommerceListingCommandsOpenQuery = { listing: { openCommands: { nextCursor: string | null, items: Array<{ commandId: string, listingId: string, accountId: string, operation: string, contractVersion: number, assignmentRevision: number, listingRevision: number, status: string, attempt: number, leaseUntil: string | null, retryAfter: string | null, error: { code: string, field: string | null } | null }> } } };

export type CommerceListingCommandGetQueryVariables = Exact<{
  accountId: string;
  commandId: string;
}>;


export type CommerceListingCommandGetQuery = { listing: { command: { commandId: string, listingId: string, accountId: string, operation: string, contractVersion: number, assignmentRevision: number, listingRevision: number, status: string, attempt: number, leaseUntil: string | null, retryAfter: string | null, error: { code: string, field: string | null } | null } } };

export type CommerceListingCommandClaimMutationVariables = Exact<{
  accountId: string;
  commandId: string;
  assignmentRevision: number;
  listingRevision: number;
  contractVersion: number;
}>;


export type CommerceListingCommandClaimMutation = { listing: { claimCommand: { leaseToken: string, payload: unknown, command: { commandId: string, listingId: string, accountId: string, operation: string, contractVersion: number, assignmentRevision: number, listingRevision: number, status: string, attempt: number, leaseUntil: string | null, retryAfter: string | null, error: { code: string, field: string | null } | null } } } };

export type CommerceListingCommandReportMutationVariables = Exact<{
  accountId: string;
  commandId: string;
  assignmentRevision: number;
  listingRevision: number;
  contractVersion: number;
  leaseToken: string;
  outcome: string;
  namespace?: string | null | undefined;
  externalOfferId?: string | null | undefined;
  errorCode?: string | null | undefined;
  field?: string | null | undefined;
  retryAfterSeconds?: number | null | undefined;
  observedPrice?: ListingImportPriceInput | null | undefined;
  observedStock?: ListingStockObservationInput | null | undefined;
}>;


export type CommerceListingCommandReportMutation = { listing: { reportCommand: { commandId: string, listingId: string, accountId: string, operation: string, contractVersion: number, assignmentRevision: number, listingRevision: number, status: string, attempt: number, leaseUntil: string | null, retryAfter: string | null, error: { code: string, field: string | null } | null } } };

export type CommerceListingStockObserveMutationVariables = Exact<{
  accountId: string;
  assignmentRevision: number;
  listingId: string;
  namespace: string;
  externalOfferId: string;
  observedStock: ListingStockObservationInput;
  salesReconciledThrough?: string | null | undefined;
}>;


export type CommerceListingStockObserveMutation = { listing: { observeStock: boolean } };

export type CommerceReferenceFragment = { externalType: string, externalId: string, index: number, status: ReferenceStatus, version: string | null, target: { kind: ReferenceKind, id: string, variantId: string | null, shipmentId: string | null } | null };

export type CommerceStockFragment = { recordId: string, variantId: string | null, owner: StockOwner, epoch: number, tracked: boolean, onHand: number | null, reserved: number | null, available: number | null, withdrawn: boolean, revision: number, version: string, asOf: string | null, sourceVersion: string | null, stale: boolean };

export type CommerceProductFragment = { id: string, createdAt: string, updatedAt: string, published: boolean, status: string | null, version: string, sku: string | null, priceMinor: number | null, quantityIncrement: number, hasVariants: boolean, currencies: { defaultCurrency: string, additionalCurrencies: Array<string> }, currencyPrices: Array<{ currency: string, enabled: boolean, price: number | null, tiers: Array<{ minQty: number, price: number }> }>, tiers: Array<{ minQty: number, price: number }>, variants: Array<{ key: string, variantId: string | null, withdrawn: boolean, sku: string | null, price: number, currencyPrices: Array<{ currency: string, enabled: boolean, price: number | null, tiers: Array<{ minQty: number, price: number }> }>, tiers: Array<{ minQty: number, price: number }>, selectedOptions: Array<{ name: string, value: string }> }> };

export type CommerceOrderFragment = { id: string, orderNumber: number | null, createdAt: string, updatedAt: string, state: OrderState, paymentStatus: string, fulfillmentStatus: string, deliveryStatus: OrderDeliveryStatus, fulfillmentBlock: OrderFulfillmentBlock | null, total: number, currency: string, items: Array<{ id: string, sku: string | null, quantity: number, recordId: string | null, variantKey: string | null, price: number, currency: string }>, returns: Array<{ id: string, number: number, status: OrderReturnStatus, origin: ReturnOrigin, carrier: string | null, trackingNumber: string | null, refundedAmount: number, requestedAt: string, receivedAt: string | null, completedAt: string | null, createdAt: string, updatedAt: string, lines: Array<{ itemId: string, quantity: number, reason: ReturnReason, receivedQuantity: number | null, restockQuantity: number | null }>, refunds: Array<{ amount: number, at: string }> }> };

export type CommerceSaleFragment = { id: string, marketplace: string, account: string, saleId: string, status: SaleStatus, revision: number, channelId: string, orderId: string | null, blocked: boolean, poolEpoch: number, createdAt: string, updatedAt: string, stock: { mode: SaleStockMode, epoch: number | null, reference: string | null }, lines: Array<{ lineId: string, sku: string | null, name: string, quantity: number, recordId: string | null, variantId: string | null, mappedBy: SaleLineMapping, problem: SaleLineProblem | null, stock: { itemId: string, owner: StockOwner, epoch: number, mode: SaleStockMode, reference: string | null } | null }> };

export type CommerceSaleWithOfferSourceFragment = { id: string, marketplace: string, account: string, saleId: string, status: SaleStatus, revision: number, channelId: string, orderId: string | null, blocked: boolean, poolEpoch: number, createdAt: string, updatedAt: string, stock: { mode: SaleStockMode, epoch: number | null, reference: string | null }, lines: Array<{ lineId: string, sku: string | null, name: string, quantity: number, recordId: string | null, variantId: string | null, mappedBy: SaleLineMapping, problem: SaleLineProblem | null, stock: { itemId: string, owner: StockOwner, epoch: number, mode: SaleStockMode, reference: string | null } | null, offerSource: { status: SaleOfferStatus } }> };

export type CommerceStockCommandFragment = { key: string, action: ExternalOperationAction, status: ExternalOperationStatus, integrationId: string, attemptId: string, epoch: number, returnId: string | null, createdAt: string, sentAt: string | null, expiresAt: string | null, resolvedAt: string | null, abandonedAt: string | null, disputedStatus: ExternalOperationStatus | null, lines: Array<{ itemId: string, quantity: number }> };

export type CommerceReservationFragment = { operationId: string, reservationId: string, status: CommerceOperationStatus, completedAt: string | null, reservation: { id: string, integrationId: string, status: InventoryReservationStatus, epoch: number, expiresAt: string, createdAt: string, updatedAt: string, lines: Array<{ recordId: string, variantId: string | null, quantity: number }> } };

export type CommerceReferenceResolveQueryVariables = Exact<{
  keys: Array<ExternalKeyInput>;
}>;


export type CommerceReferenceResolveQuery = { reference: { resolveMany: Array<{ externalType: string, externalId: string, index: number, status: ReferenceStatus, version: string | null, target: { kind: ReferenceKind, id: string, variantId: string | null, shipmentId: string | null } | null }> } };

export type CommerceReferenceListQueryVariables = Exact<{
  target: ReferenceTargetInput;
  first?: number | null | undefined;
  after?: string | null | undefined;
}>;


export type CommerceReferenceListQuery = { reference: { list: { nextCursor: string | null, items: Array<{ externalType: string, externalId: string, index: number, status: ReferenceStatus, version: string | null, target: { kind: ReferenceKind, id: string, variantId: string | null, shipmentId: string | null } | null }> } } };

export type CommerceReferenceBindMutationVariables = Exact<{
  key: ExternalKeyInput;
  target: ReferenceTargetInput;
}>;


export type CommerceReferenceBindMutation = { reference: { bind: { externalType: string, externalId: string, index: number, status: ReferenceStatus, version: string | null, target: { kind: ReferenceKind, id: string, variantId: string | null, shipmentId: string | null } | null } } };

export type CommerceReferenceRebindMutationVariables = Exact<{
  key: ExternalKeyInput;
  target: ReferenceTargetInput;
  expectedVersion: string;
}>;


export type CommerceReferenceRebindMutation = { reference: { rebind: { externalType: string, externalId: string, index: number, status: ReferenceStatus, version: string | null, target: { kind: ReferenceKind, id: string, variantId: string | null, shipmentId: string | null } | null } } };

export type CommerceReferenceUnbindMutationVariables = Exact<{
  key: ExternalKeyInput;
  expectedVersion: string;
}>;


export type CommerceReferenceUnbindMutation = { reference: { unbind: { externalType: string, externalId: string, index: number, status: ReferenceStatus, version: string | null, target: { kind: ReferenceKind, id: string, variantId: string | null, shipmentId: string | null } | null } } };

export type CommerceProductListQueryVariables = Exact<{
  modelId: string;
  limit?: number | null | undefined;
  after?: string | null | undefined;
}>;


export type CommerceProductListQuery = { product: { list: { nextCursor: string | null, items: Array<{ id: string, createdAt: string, updatedAt: string, published: boolean, status: string | null, version: string, sku: string | null, priceMinor: number | null, quantityIncrement: number, hasVariants: boolean, currencies: { defaultCurrency: string, additionalCurrencies: Array<string> }, currencyPrices: Array<{ currency: string, enabled: boolean, price: number | null, tiers: Array<{ minQty: number, price: number }> }>, tiers: Array<{ minQty: number, price: number }>, variants: Array<{ key: string, variantId: string | null, withdrawn: boolean, sku: string | null, price: number, currencyPrices: Array<{ currency: string, enabled: boolean, price: number | null, tiers: Array<{ minQty: number, price: number }> }>, tiers: Array<{ minQty: number, price: number }>, selectedOptions: Array<{ name: string, value: string }> }> }> } } };

export type CommerceProductByIdsQueryVariables = Exact<{
  ids: Array<string>;
}>;


export type CommerceProductByIdsQuery = { product: { byIds: Array<{ id: string, createdAt: string, updatedAt: string, published: boolean, status: string | null, version: string, sku: string | null, priceMinor: number | null, quantityIncrement: number, hasVariants: boolean, currencies: { defaultCurrency: string, additionalCurrencies: Array<string> }, currencyPrices: Array<{ currency: string, enabled: boolean, price: number | null, tiers: Array<{ minQty: number, price: number }> }>, tiers: Array<{ minQty: number, price: number }>, variants: Array<{ key: string, variantId: string | null, withdrawn: boolean, sku: string | null, price: number, currencyPrices: Array<{ currency: string, enabled: boolean, price: number | null, tiers: Array<{ minQty: number, price: number }> }>, tiers: Array<{ minQty: number, price: number }>, selectedOptions: Array<{ name: string, value: string }> }> }> } };

export type CommerceStockGetQueryVariables = Exact<{
  target: StockTargetInput;
}>;


export type CommerceStockGetQuery = { inventory: { get: { recordId: string, variantId: string | null, owner: StockOwner, epoch: number, tracked: boolean, onHand: number | null, reserved: number | null, available: number | null, withdrawn: boolean, revision: number, version: string, asOf: string | null, sourceVersion: string | null, stale: boolean } } };

export type CommerceStockListQueryVariables = Exact<{
  modelId: string;
  first?: number | null | undefined;
  after?: string | null | undefined;
}>;


export type CommerceStockListQuery = { inventory: { list: { nextCursor: string | null, items: Array<{ recordId: string, variantId: string | null, owner: StockOwner, epoch: number, tracked: boolean, onHand: number | null, reserved: number | null, available: number | null, withdrawn: boolean, revision: number, version: string, asOf: string | null, sourceVersion: string | null, stale: boolean }> } } };

export type CommerceStockMovementsQueryVariables = Exact<{
  target: StockTargetInput;
  first?: number | null | undefined;
  after?: string | null | undefined;
}>;


export type CommerceStockMovementsQuery = { inventory: { movements: { nextCursor: string | null, items: Array<{ recordId: string, variantId: string | null, revision: number, source: string, reason: string, operationId: string, clientOperationId: string | null, orderId: string | null, reservationId: string | null, createdAt: string, before: { recordId: string, variantId: string | null, owner: StockOwner, epoch: number, tracked: boolean, onHand: number | null, reserved: number | null, available: number | null, withdrawn: boolean, revision: number, version: string, asOf: string | null, sourceVersion: string | null, stale: boolean }, after: { recordId: string, variantId: string | null, owner: StockOwner, epoch: number, tracked: boolean, onHand: number | null, reserved: number | null, available: number | null, withdrawn: boolean, revision: number, version: string, asOf: string | null, sourceVersion: string | null, stale: boolean } }> } } };

export type CommerceStockSetMutationVariables = Exact<{
  target: StockTargetInput;
  onHand: number;
  expectedVersion: string;
  idempotencyKey: string;
  reason: string;
  clientOperationId?: string | null | undefined;
}>;


export type CommerceStockSetMutation = { inventory: { setOnHand: { recordId: string, variantId: string | null, owner: StockOwner, epoch: number, tracked: boolean, onHand: number | null, reserved: number | null, available: number | null, withdrawn: boolean, revision: number, version: string, asOf: string | null, sourceVersion: string | null, stale: boolean } } };

export type CommerceStockAdjustMutationVariables = Exact<{
  target: StockTargetInput;
  delta: number;
  expectedVersion: string;
  idempotencyKey: string;
  reason: string;
  clientOperationId?: string | null | undefined;
}>;


export type CommerceStockAdjustMutation = { inventory: { adjustOnHand: { recordId: string, variantId: string | null, owner: StockOwner, epoch: number, tracked: boolean, onHand: number | null, reserved: number | null, available: number | null, withdrawn: boolean, revision: number, version: string, asOf: string | null, sourceVersion: string | null, stale: boolean } } };

export type CommerceStockSyncMutationVariables = Exact<{
  target: StockTargetInput;
  available: number;
  sourceVersion: string;
  asOf: string;
  epoch: number;
  clientOperationId?: string | null | undefined;
}>;


export type CommerceStockSyncMutation = { inventory: { syncAvailability: { recordId: string, variantId: string | null, owner: StockOwner, epoch: number, tracked: boolean, onHand: number | null, reserved: number | null, available: number | null, withdrawn: boolean, revision: number, version: string, asOf: string | null, sourceVersion: string | null, stale: boolean } } };

export type CommerceReservationOperationQueryVariables = Exact<{
  action: InventoryReservationAction;
  idempotencyKey: string;
}>;


export type CommerceReservationOperationQuery = { inventory: { reservationOperation: { operationId: string, reservationId: string, status: CommerceOperationStatus, completedAt: string | null, reservation: { id: string, integrationId: string, status: InventoryReservationStatus, epoch: number, expiresAt: string, createdAt: string, updatedAt: string, lines: Array<{ recordId: string, variantId: string | null, quantity: number }> } } | null } };

export type CommerceReserveMutationVariables = Exact<{
  input: ReserveInventoryInput;
}>;


export type CommerceReserveMutation = { inventory: { reserve: { operationId: string, reservationId: string, status: CommerceOperationStatus, completedAt: string | null, reservation: { id: string, integrationId: string, status: InventoryReservationStatus, epoch: number, expiresAt: string, createdAt: string, updatedAt: string, lines: Array<{ recordId: string, variantId: string | null, quantity: number }> } } } };

export type CommerceReservationCommitMutationVariables = Exact<{
  id: string;
  idempotencyKey: string;
  clientOperationId?: string | null | undefined;
}>;


export type CommerceReservationCommitMutation = { inventory: { commitReservation: { operationId: string, reservationId: string, status: CommerceOperationStatus, completedAt: string | null, reservation: { id: string, integrationId: string, status: InventoryReservationStatus, epoch: number, expiresAt: string, createdAt: string, updatedAt: string, lines: Array<{ recordId: string, variantId: string | null, quantity: number }> } } } };

export type CommerceReservationReleaseMutationVariables = Exact<{
  id: string;
  idempotencyKey: string;
  clientOperationId?: string | null | undefined;
}>;


export type CommerceReservationReleaseMutation = { inventory: { releaseReservation: { operationId: string, reservationId: string, status: CommerceOperationStatus, completedAt: string | null, reservation: { id: string, integrationId: string, status: InventoryReservationStatus, epoch: number, expiresAt: string, createdAt: string, updatedAt: string, lines: Array<{ recordId: string, variantId: string | null, quantity: number }> } } } };

export type CommerceConnectorAnnounceMutationVariables = Exact<{
  version: string;
  contract: number;
}>;


export type CommerceConnectorAnnounceMutation = { inventory: { announceConnector: { version: string, contract: number, supportedContract: number, announcedAt: string } } };

export type CommerceStockCommandsOpenQueryVariables = Exact<{
  first?: number | null | undefined;
  after?: string | null | undefined;
}>;


export type CommerceStockCommandsOpenQuery = { order: { openExternalOperations: { nextCursor: string | null, items: Array<{ orderId: string, poolId: string, qualification: boolean, commands: Array<{ key: string, action: ExternalOperationAction, status: ExternalOperationStatus, integrationId: string, attemptId: string, epoch: number, returnId: string | null, createdAt: string, sentAt: string | null, expiresAt: string | null, resolvedAt: string | null, abandonedAt: string | null, disputedStatus: ExternalOperationStatus | null, lines: Array<{ itemId: string, quantity: number }> }> }> } } };

export type CommerceStockRecoveriesQueryVariables = Exact<{
  first?: number | null | undefined;
  after?: string | null | undefined;
}>;


export type CommerceStockRecoveriesQuery = { order: { openExternalOperations: { nextCursor: string | null, items: Array<{ orderId: string, poolId: string, qualification: boolean, commands: Array<{ recoveryId: string | null, key: string, action: ExternalOperationAction, status: ExternalOperationStatus, integrationId: string, attemptId: string, epoch: number, returnId: string | null, createdAt: string, sentAt: string | null, expiresAt: string | null, resolvedAt: string | null, abandonedAt: string | null, disputedStatus: ExternalOperationStatus | null, lines: Array<{ itemId: string, quantity: number }> }> }> } } };

export type CommerceStockCommandClaimMutationVariables = Exact<{
  input: ClaimExternalOperationInput;
}>;


export type CommerceStockCommandClaimMutation = { order: { claimExternalOperation: { key: string, action: ExternalOperationAction, status: ExternalOperationStatus, integrationId: string, attemptId: string, epoch: number, returnId: string | null, createdAt: string, sentAt: string | null, expiresAt: string | null, resolvedAt: string | null, abandonedAt: string | null, disputedStatus: ExternalOperationStatus | null, lines: Array<{ itemId: string, quantity: number }> } } };

export type CommerceStockCommandStatusQueryVariables = Exact<{
  orderId: string;
  poolId: string;
  key: string;
}>;


export type CommerceStockCommandStatusQuery = { order: { externalOperationStatus: ExternalOperationStatus | null } };

export type CommerceStockCommandReportMutationVariables = Exact<{
  input: ReportExternalOperationInput;
}>;


export type CommerceStockCommandReportMutation = { order: { reportExternalOperation: { key: string, action: ExternalOperationAction, status: ExternalOperationStatus, integrationId: string, attemptId: string, epoch: number, returnId: string | null, createdAt: string, sentAt: string | null, expiresAt: string | null, resolvedAt: string | null, abandonedAt: string | null, disputedStatus: ExternalOperationStatus | null, lines: Array<{ itemId: string, quantity: number }> } } };

export type CommerceSaleCheckQueryVariables = Exact<{
  document: SaleDocumentInput;
}>;


export type CommerceSaleCheckQuery = { salesImport: { check: { hash: string, accountId: string, channelId: string, imported: boolean, status: SaleStatus, problems: Array<{ lineId: string, code: SaleLineProblem }> } } };

export type CommerceSaleResultQueryVariables = Exact<{
  source: SaleSourceInput;
  saleId: string;
}>;


export type CommerceSaleResultQuery = { salesImport: { result: { id: string, marketplace: string, account: string, saleId: string, status: SaleStatus, revision: number, channelId: string, orderId: string | null, blocked: boolean, poolEpoch: number, createdAt: string, updatedAt: string, stock: { mode: SaleStockMode, epoch: number | null, reference: string | null }, lines: Array<{ lineId: string, sku: string | null, name: string, quantity: number, recordId: string | null, variantId: string | null, mappedBy: SaleLineMapping, problem: SaleLineProblem | null, stock: { itemId: string, owner: StockOwner, epoch: number, mode: SaleStockMode, reference: string | null } | null }> } | null } };

export type CommerceSaleImportMutationVariables = Exact<{
  document: SaleDocumentInput;
  stock: SaleStockInput;
}>;


export type CommerceSaleImportMutation = { salesImport: { import: { id: string, marketplace: string, account: string, saleId: string, status: SaleStatus, revision: number, channelId: string, orderId: string | null, blocked: boolean, poolEpoch: number, createdAt: string, updatedAt: string, stock: { mode: SaleStockMode, epoch: number | null, reference: string | null }, lines: Array<{ lineId: string, sku: string | null, name: string, quantity: number, recordId: string | null, variantId: string | null, mappedBy: SaleLineMapping, problem: SaleLineProblem | null, stock: { itemId: string, owner: StockOwner, epoch: number, mode: SaleStockMode, reference: string | null } | null }> } } };

export type CommerceSaleResultWithOfferSourceQueryVariables = Exact<{
  source: SaleSourceInput;
  saleId: string;
}>;


export type CommerceSaleResultWithOfferSourceQuery = { salesImport: { result: { id: string, marketplace: string, account: string, saleId: string, status: SaleStatus, revision: number, channelId: string, orderId: string | null, blocked: boolean, poolEpoch: number, createdAt: string, updatedAt: string, stock: { mode: SaleStockMode, epoch: number | null, reference: string | null }, lines: Array<{ lineId: string, sku: string | null, name: string, quantity: number, recordId: string | null, variantId: string | null, mappedBy: SaleLineMapping, problem: SaleLineProblem | null, stock: { itemId: string, owner: StockOwner, epoch: number, mode: SaleStockMode, reference: string | null } | null, offerSource: { status: SaleOfferStatus } }> } | null } };

export type CommerceSaleImportWithOfferSourceMutationVariables = Exact<{
  document: SaleDocumentInput;
  stock: SaleStockInput;
}>;


export type CommerceSaleImportWithOfferSourceMutation = { salesImport: { import: { id: string, marketplace: string, account: string, saleId: string, status: SaleStatus, revision: number, channelId: string, orderId: string | null, blocked: boolean, poolEpoch: number, createdAt: string, updatedAt: string, stock: { mode: SaleStockMode, epoch: number | null, reference: string | null }, lines: Array<{ lineId: string, sku: string | null, name: string, quantity: number, recordId: string | null, variantId: string | null, mappedBy: SaleLineMapping, problem: SaleLineProblem | null, stock: { itemId: string, owner: StockOwner, epoch: number, mode: SaleStockMode, reference: string | null } | null, offerSource: { status: SaleOfferStatus } }> } } };

export type CommerceOrderGetQueryVariables = Exact<{
  id: string;
}>;


export type CommerceOrderGetQuery = { order: { get: { id: string, orderNumber: number | null, createdAt: string, updatedAt: string, state: OrderState, paymentStatus: string, fulfillmentStatus: string, deliveryStatus: OrderDeliveryStatus, fulfillmentBlock: OrderFulfillmentBlock | null, total: number, currency: string, items: Array<{ id: string, sku: string | null, quantity: number, recordId: string | null, variantKey: string | null, price: number, currency: string }>, returns: Array<{ id: string, number: number, status: OrderReturnStatus, origin: ReturnOrigin, carrier: string | null, trackingNumber: string | null, refundedAmount: number, requestedAt: string, receivedAt: string | null, completedAt: string | null, createdAt: string, updatedAt: string, lines: Array<{ itemId: string, quantity: number, reason: ReturnReason, receivedQuantity: number | null, restockQuantity: number | null }>, refunds: Array<{ amount: number, at: string }> }> } | null } };

export type CommerceOrderListQueryVariables = Exact<{
  limit?: number | null | undefined;
  after?: string | null | undefined;
  state?: OrderState | null | undefined;
  paymentStatus?: string | null | undefined;
  fulfillmentStatus?: string | null | undefined;
  dateFrom?: string | null | undefined;
  dateTo?: string | null | undefined;
}>;


export type CommerceOrderListQuery = { order: { list: { nextCursor: string | null, items: Array<{ id: string, orderNumber: number | null, createdAt: string, updatedAt: string, state: OrderState, paymentStatus: string, fulfillmentStatus: string, deliveryStatus: OrderDeliveryStatus, fulfillmentBlock: OrderFulfillmentBlock | null, total: number, currency: string, items: Array<{ id: string, sku: string | null, quantity: number, recordId: string | null, variantKey: string | null, price: number, currency: string }>, returns: Array<{ id: string, number: number, status: OrderReturnStatus, origin: ReturnOrigin, carrier: string | null, trackingNumber: string | null, refundedAmount: number, requestedAt: string, receivedAt: string | null, completedAt: string | null, createdAt: string, updatedAt: string, lines: Array<{ itemId: string, quantity: number, reason: ReturnReason, receivedQuantity: number | null, restockQuantity: number | null }>, refunds: Array<{ amount: number, at: string }> }> }> } } };

export type CommerceOrderCreateMutationVariables = Exact<{
  input: IntegrationOrderInput;
}>;


export type CommerceOrderCreateMutation = { order: { createForIntegration: { operationId: string, orderId: string, status: CommerceOperationStatus, completedAt: string | null } } };

export type CommerceOrderOperationQueryVariables = Exact<{
  idempotencyKey: string;
}>;


export type CommerceOrderOperationQuery = { order: { integrationOperation: { operationId: string, orderId: string, status: CommerceOperationStatus, completedAt: string | null } | null } };

export type CommerceShipmentsGetQueryVariables = Exact<{
  orderId: string;
}>;


export type CommerceShipmentsGetQuery = { order: { get: { id: string, shipments: Array<{ id: string, carrier: string | null, trackingNumber: string | null, trackingUrl: string | null, status: ShipmentStatus, updatedAt: string, shippedAt: string | null, deliveredAt: string | null, items: Array<{ itemId: string, quantity: number }> }> } | null } };

export type CommerceShipmentUpdateMutationVariables = Exact<{
  input: UpdateShipmentInput;
}>;


export type CommerceShipmentUpdateMutation = { order: { updateShipment: { id: string } } };

export type CommerceChangesCursorQueryVariables = Exact<{
  types?: Array<ChangeType> | null | undefined;
}>;


export type CommerceChangesCursorQuery = { changes: { cursor: string | null } };

export type CommerceChangesListQueryVariables = Exact<{
  after: string;
  first?: number | null | undefined;
}>;


export type CommerceChangesListQuery = { changes: { list: { nextCursor: string, hasMore: boolean, items: Array<{ id: string, eventIds: Array<string>, version: number, type: ChangeType, objectId: string, parentId: string | null, productId: string | null, variantId: string | null, action: ChangeAction, changed: Array<string>, revision: number | null, source: string, correlationId: string | null, occurredAt: string }> } } };
