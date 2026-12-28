import { CmssyError } from "../data/delivery-runtime";
import type { CmssyOperation } from "../data/document";
import type { IterationOptions } from "../data/pagination";
import { createListingsApi } from "./listings";
import * as op from "./operations";
import type {
  ChangeType,
  ClaimExternalOperationInput,
  CommerceChangesListQuery,
  CommerceOrderCreateMutation,
  CommerceOrderFragment,
  CommerceOrderListQueryVariables,
  CommerceProductFragment,
  CommerceReferenceFragment,
  CommerceReservationFragment,
  CommerceSaleFragment,
  CommerceSaleWithOfferSourceFragment,
  CommerceShipmentsGetQuery,
  CommerceStockAdjustMutationVariables,
  CommerceStockCommandFragment,
  CommerceStockCommandsOpenQuery,
  CommerceStockFragment,
  CommerceStockMovementsQuery,
  CommerceStockSetMutationVariables,
  CommerceStockSyncMutationVariables,
  ExternalKeyInput,
  IntegrationOrderInput,
  InventoryReservationAction,
  ReferenceTargetInput,
  ReportExternalOperationInput,
  ReserveInventoryInput,
  SaleDocumentInput,
  SaleSourceInput,
  SaleStockInput,
  StockTargetInput,
  UpdateShipmentInput,
} from "./operations.generated";
import {
  createExecute,
  type CommerceApiOptions,
  type CommerceRequestOptions,
} from "./request";
import { walk } from "./walk";

export type CmssyReference = CommerceReferenceFragment;
export type CmssyCommerceProduct = CommerceProductFragment;
export type CmssyStock = CommerceStockFragment;
export type CmssyStockMovement =
  CommerceStockMovementsQuery["inventory"]["movements"]["items"][number];
export type CmssyStockReservation = CommerceReservationFragment;
export type CmssyStockCommandState = CommerceStockCommandFragment;
export type CmssyOpenStockCommands =
  CommerceStockCommandsOpenQuery["order"]["openExternalOperations"]["items"][number];
export type CmssySale = CommerceSaleFragment;
export type CmssySaleWithOfferSource = CommerceSaleWithOfferSourceFragment;
export type CmssyCommerceOrder = CommerceOrderFragment;
export type CmssyOrderReceipt =
  CommerceOrderCreateMutation["order"]["createForIntegration"];
export type CmssyShipment = NonNullable<
  CommerceShipmentsGetQuery["order"]["get"]
>["shipments"][number];
export type CmssyChangePage = CommerceChangesListQuery["changes"]["list"];
export type CmssyChange = CmssyChangePage["items"][number];

interface PageOptions {
  /** Items per request. */
  first?: number;
  after?: string;
}
type OrderFilter = Omit<CommerceOrderListQueryVariables, "limit" | "after">;
interface SaleImportInput {
  document: SaleDocumentInput;
  stock: SaleStockInput;
}
interface SaleResultInput {
  source: SaleSourceInput;
  saleId: string;
}
interface WithOfferSource {
  /** Read `offerSource.status` of every line. Needs a server with listings. */
  offerSource: true;
}
interface WithoutOfferSource {
  offerSource?: false;
}

/**
 * The commerce API for a connector that runs on your server with the token of
 * an integration. Amounts are integers in minor units. Every write is sent
 * once: see `isOutcomeUnknown` for what to do when its answer is lost.
 */
export function createCommerceApi(options: CommerceApiOptions) {
  const execute = createExecute(options);
  type Request = CommerceRequestOptions;

  /**
   * Your IDs for things in cmssy. A target also needs its own read scope, such
   * as `products:read` for a product.
   */
  const references = {
    /** Scope `references:read`. Results keep the order of the keys. */
    async resolve(keys: ExternalKeyInput[], request?: Request) {
      const data = await execute(op.COMMERCE_REFERENCE_RESOLVE, { keys }, request);
      return data.reference.resolveMany;
    },
    /** Scope `references:read`. */
    async list({ target, ...page }: PageOptions & { target: ReferenceTargetInput }, request?: Request) {
      const data = await execute(op.COMMERCE_REFERENCE_LIST, { target, ...page }, request);
      return data.reference.list;
    },
    /** Scope `references:write`. Repeating the same pair changes nothing. */
    async bind(input: { key: ExternalKeyInput; target: ReferenceTargetInput }, request?: Request) {
      const data = await execute(op.COMMERCE_REFERENCE_BIND, input, request);
      return data.reference.bind;
    },
    /** Scope `references:write`. */
    async rebind(
      input: { key: ExternalKeyInput; target: ReferenceTargetInput; expectedVersion: string },
      request?: Request,
    ) {
      const data = await execute(op.COMMERCE_REFERENCE_REBIND, input, request);
      return data.reference.rebind;
    },
    /** Scope `references:write`. */
    async unbind(input: { key: ExternalKeyInput; expectedVersion: string }, request?: Request) {
      const data = await execute(op.COMMERCE_REFERENCE_UNBIND, input, request);
      return data.reference.unbind;
    },
  };

  const products = {
    /** Scope `products:read`. */
    async list({ modelId, first, after }: PageOptions & { modelId: string }, request?: Request) {
      const data = await execute(op.COMMERCE_PRODUCT_LIST, { modelId, limit: first, after }, request);
      return data.product.list;
    },
    /** Every product of the model, page by page. */
    all(query: PageOptions & IterationOptions & { modelId: string }, request?: Request) {
      return walk(query, (page) => products.list(page, request));
    },
    /** Scope `products:read`. */
    async byIds(ids: string[], request?: Request) {
      const data = await execute(op.COMMERCE_PRODUCT_BY_IDS, { ids }, request);
      return data.product.byIds;
    },
  };

  const stock = {
    /** Scope `inventory:read`. */
    async get(target: StockTargetInput, request?: Request) {
      const data = await execute(op.COMMERCE_STOCK_GET, { target }, request);
      return data.inventory.get;
    },
    /** Scope `inventory:read`. */
    async list(query: PageOptions & { modelId: string }, request?: Request) {
      const data = await execute(op.COMMERCE_STOCK_LIST, query, request);
      return data.inventory.list;
    },
    /** The stock of every product and variant of the model, page by page. */
    all(query: PageOptions & IterationOptions & { modelId: string }, request?: Request) {
      return walk(query, (page) => stock.list(page, request));
    },
    /** Scope `inventory:read`. */
    async movements(query: PageOptions & { target: StockTargetInput }, request?: Request) {
      const data = await execute(op.COMMERCE_STOCK_MOVEMENTS, query, request);
      return data.inventory.movements;
    },
    /** Scope `inventory:adjust`. Only while cmssy owns the stock. */
    async setOnHand(input: CommerceStockSetMutationVariables, request?: Request) {
      const data = await execute(op.COMMERCE_STOCK_SET, input, request);
      return data.inventory.setOnHand;
    },
    /** Scope `inventory:adjust`. Only while cmssy owns the stock. */
    async adjustOnHand(input: CommerceStockAdjustMutationVariables, request?: Request) {
      const data = await execute(op.COMMERCE_STOCK_ADJUST, input, request);
      return data.inventory.adjustOnHand;
    },
    /**
     * Scope `inventory:sync`. Only while your system owns the stock. The number
     * is absolute. Give every reading of your stock its own `sourceVersion`.
     */
    async sync(input: CommerceStockSyncMutationVariables, request?: Request) {
      const data = await execute(op.COMMERCE_STOCK_SYNC, input, request);
      return data.inventory.syncAvailability;
    },
  };

  /** Holds that your system asks cmssy for. Scope `inventory:reserve`. */
  const reservations = {
    async reserve(input: ReserveInventoryInput, request?: Request) {
      const data = await execute(op.COMMERCE_RESERVE, { input }, request);
      return data.inventory.reserve;
    },
    async commit(input: { id: string; idempotencyKey: string; clientOperationId?: string }, request?: Request) {
      const data = await execute(op.COMMERCE_RESERVATION_COMMIT, input, request);
      return data.inventory.commitReservation;
    },
    async release(input: { id: string; idempotencyKey: string; clientOperationId?: string }, request?: Request) {
      const data = await execute(op.COMMERCE_RESERVATION_RELEASE, input, request);
      return data.inventory.releaseReservation;
    },
    /**
     * What a write with this key did. Null means that none has finished: one may
     * still be running, so repeat it with the same key, never with a new one.
     */
    async operation(input: { action: InventoryReservationAction; idempotencyKey: string }, request?: Request) {
      const data = await execute(op.COMMERCE_RESERVATION_OPERATION, input, request);
      return data.inventory.reservationOperation;
    },
  };

  /** Commands cmssy sends to the system that owns the stock. Scope `inventory:confirm`. */
  const stockCommands = {
    async announce(input: { version: string; contract: number }, request?: Request) {
      const data = await execute(op.COMMERCE_CONNECTOR_ANNOUNCE, input, request);
      return data.inventory.announceConnector;
    },
    /** What cmssy still waits for, by order. */
    async open(page: PageOptions = {}, request?: Request) {
      const data = await execute(op.COMMERCE_STOCK_COMMANDS_OPEN, page, request);
      return data.order.openExternalOperations;
    },
    allOpen(query: PageOptions & IterationOptions = {}, request?: Request) {
      return walk(query, (page) => stockCommands.open(page, request));
    },
    /** Open operations including single-use recovery IDs. A read never authorizes execution. */
    async recoveries(page: PageOptions = {}, request?: Request) {
      const data = await execute(op.COMMERCE_STOCK_RECOVERIES, page, request);
      return data.order.openExternalOperations;
    },
    /** Claim once after checking the original ERP hold. Reconcile a lost response by key. */
    async claim(input: ClaimExternalOperationInput, request?: Request) {
      const data = await execute(op.COMMERCE_STOCK_COMMAND_CLAIM, { input }, request);
      return data.order.claimExternalOperation;
    },
    /** Report only what your system has recorded. Repeating a report changes nothing. */
    async report(input: ReportExternalOperationInput, request?: Request) {
      const data = await execute(op.COMMERCE_STOCK_COMMAND_REPORT, { input }, request);
      return data.order.reportExternalOperation;
    },
    async status(input: { orderId: string; poolId: string; key: string }, request?: Request) {
      const data = await execute(op.COMMERCE_STOCK_COMMAND_STATUS, input, request);
      return data.order.externalOperationStatus;
    },
  };

  async function importSale(input: SaleImportInput & WithOfferSource, request?: Request): Promise<CmssySaleWithOfferSource>;
  async function importSale(input: SaleImportInput & WithoutOfferSource, request?: Request): Promise<CmssySale>;
  async function importSale(
    { offerSource, ...input }: SaleImportInput & { offerSource?: boolean },
    request?: Request,
  ) {
    const document = offerSource ? op.COMMERCE_SALE_IMPORT_WITH_OFFER_SOURCE : op.COMMERCE_SALE_IMPORT;
    const data = await execute(document, input, request);
    return data.salesImport.import;
  }

  async function saleResult(input: SaleResultInput & WithOfferSource, request?: Request): Promise<CmssySaleWithOfferSource | null>;
  async function saleResult(input: SaleResultInput & WithoutOfferSource, request?: Request): Promise<CmssySale | null>;
  async function saleResult(
    { offerSource, ...input }: SaleResultInput & { offerSource?: boolean },
    request?: Request,
  ) {
    const document = offerSource ? op.COMMERCE_SALE_RESULT_WITH_OFFER_SOURCE : op.COMMERCE_SALE_RESULT;
    const data = await execute(document, input, request);
    return data.salesImport.result;
  }

  /**
   * Sales made on a marketplace. Scope `sales:import`. A line may name its
   * `offer`, and `offerSource: true` reads how each line was matched to a
   * listing. Both need a server with listings: leave them out for an older one.
   */
  const sales = {
    /** A dry run: what would stop this document from being imported. */
    async check(document: SaleDocumentInput, request?: Request) {
      const data = await execute(op.COMMERCE_SALE_CHECK, { document }, request);
      return data.salesImport.check;
    },
    /** The sale ID makes a repeat safe: it returns the first import. */
    import: importSale,
    result: saleResult,
  };

  const orders = {
    /** Scope `orders:read`. */
    async get(id: string, request?: Request) {
      const data = await execute(op.COMMERCE_ORDER_GET, { id }, request);
      return data.order.get;
    },
    /** Scope `orders:read`. */
    async list({ first, ...query }: PageOptions & OrderFilter = {}, request?: Request) {
      const data = await execute(op.COMMERCE_ORDER_LIST, { ...query, limit: first }, request);
      return data.order.list;
    },
    all(query: PageOptions & IterationOptions & OrderFilter = {}, request?: Request) {
      return walk(query, (page) => orders.list(page, request));
    },
    /** Scope `orders:create`. */
    async create(input: IntegrationOrderInput, request?: Request) {
      const data = await execute(op.COMMERCE_ORDER_CREATE, { input }, request);
      return data.order.createForIntegration;
    },
    /**
     * Scope `orders:create`. The receipt of `create`. Null means that none has
     * finished: one may still be running, so repeat it with the same key.
     */
    async operation(idempotencyKey: string, request?: Request) {
      const data = await execute(op.COMMERCE_ORDER_OPERATION, { idempotencyKey }, request);
      return data.order.integrationOperation;
    },
  };

  const shipments = {
    /** Scope `shipments:read`. Null when there is no such order. */
    async list(orderId: string, request?: Request) {
      const data = await execute(op.COMMERCE_SHIPMENTS_GET, { orderId }, request);
      return data.order.get?.shipments ?? null;
    },
    /** Scope `shipments:write`. `expectedUpdatedAt` refuses to overwrite a newer state. */
    async update(input: UpdateShipmentInput, request?: Request): Promise<void> {
      await execute(op.COMMERCE_SHIPMENT_UPDATE, { input }, request);
    },
  };

  /** What changed since a cursor. Scope `events:read`, plus the scope of each type. */
  const changes = {
    /**
     * Take the cursor before you read the data it will follow. Null while
     * cmssy prepares the feed: ask again in a minute.
     */
    async cursor(types?: ChangeType[], request?: Request) {
      const data = await execute(op.COMMERCE_CHANGES_CURSOR, { types }, request);
      return data.changes.cursor;
    },
    async list({ after, first }: PageOptions & { after: string }, request?: Request) {
      const data = await execute(op.COMMERCE_CHANGES_LIST, { after, first }, request);
      return data.changes.list;
    },
    /**
     * Every page up to now. Save what a page changed and its `nextCursor`
     * together. The code `RESYNC_REQUIRED` means the cursor is gone: take a new
     * one and read your data again.
     */
    async *pages({ after, first }: PageOptions & { after: string }, request?: Request) {
      for (let cursor = after; ; ) {
        const page = await changes.list({ after: cursor, first }, request);
        yield page;
        if (!page.hasMore) return;
        if (page.nextCursor === cursor)
          throw new CmssyError("PAGINATION_ERROR", "cmssy: repeated page cursor");
        cursor = page.nextCursor;
      }
    },
  };

  return {
    references,
    products,
    stock,
    reservations,
    stockCommands,
    sales,
    listings: createListingsApi(execute),
    orders,
    shipments,
    changes,
    /** Your own operation, with the same token, errors and single write. */
    execute: <T, V>(document: CmssyOperation<T, V>, variables: V, request?: Request) =>
      execute(document, variables, request),
  };
}

export type CommerceApi = ReturnType<typeof createCommerceApi>;
