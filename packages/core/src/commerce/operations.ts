import { typedOperation } from "../data/document";
import type * as T from "./operations.generated";

// `pnpm generate:commerce` derives every type here from schema.graphql.
// An integration token may read a field only with the scope that covers it, so
// each selection stays within the scope its client method documents.

const REFERENCE = /* GraphQL */ `
  fragment CommerceReference on ReferenceResult {
    externalType externalId index status version
    target { kind id variantId shipmentId }
  }
`;

const STOCK = /* GraphQL */ `
  fragment CommerceStock on StockLevel {
    recordId variantId owner epoch tracked onHand reserved available
    withdrawn revision version asOf sourceVersion stale
  }
`;

const PRODUCT = /* GraphQL */ `
  fragment CommerceProduct on CatalogItem {
    id createdAt updatedAt published status version sku priceMinor
    quantityIncrement hasVariants
    currencies { defaultCurrency additionalCurrencies }
    currencyPrices { currency enabled price tiers { minQty price } }
    tiers { minQty price }
    variants {
      key variantId withdrawn sku price
      currencyPrices { currency enabled price tiers { minQty price } }
      tiers { minQty price }
      selectedOptions { name value }
    }
  }
`;

const ORDER = /* GraphQL */ `
  fragment CommerceOrder on Order {
    id orderNumber createdAt updatedAt state paymentStatus fulfillmentStatus
    deliveryStatus fulfillmentBlock total currency
    items { id sku quantity recordId variantKey price currency }
    returns {
      id number status origin carrier trackingNumber refundedAmount
      requestedAt receivedAt completedAt createdAt updatedAt
      lines { itemId quantity reason receivedQuantity restockQuantity }
      refunds { amount at }
    }
  }
`;

const SALE = /* GraphQL */ `
  fragment CommerceSale on SaleImport {
    id marketplace account saleId status revision channelId orderId blocked
    poolEpoch createdAt updatedAt
    stock { mode epoch reference }
    lines {
      lineId sku name quantity recordId variantId mappedBy problem
      stock { itemId owner epoch mode reference }
    }
  }
`;

// CommerceSale plus the offer attribution. A server from before listings does
// not know offerSource, so only a caller that asks for it sends this selection.
const SALE_WITH_OFFER_SOURCE = /* GraphQL */ `
  fragment CommerceSaleWithOfferSource on SaleImport {
    id marketplace account saleId status revision channelId orderId blocked
    poolEpoch createdAt updatedAt
    stock { mode epoch reference }
    lines {
      lineId sku name quantity recordId variantId mappedBy problem
      stock { itemId owner epoch mode reference }
      offerSource { status }
    }
  }
`;

const STOCK_COMMAND = /* GraphQL */ `
  fragment CommerceStockCommand on ExternalOperation {
    key action status integrationId attemptId epoch returnId createdAt sentAt
    expiresAt resolvedAt abandonedAt disputedStatus
    lines { itemId quantity }
  }
`;

const RESERVATION = /* GraphQL */ `
  fragment CommerceReservation on InventoryReservationOperation {
    operationId reservationId status completedAt
    reservation {
      id integrationId status epoch expiresAt createdAt updatedAt
      lines { recordId variantId quantity }
    }
  }
`;

export const COMMERCE_REFERENCE_RESOLVE = typedOperation<
  T.CommerceReferenceResolveQuery,
  T.CommerceReferenceResolveQueryVariables
>(/* GraphQL */ `
  query CommerceReferenceResolve($keys: [ExternalKeyInput!]!) {
    reference { resolveMany(keys: $keys) { ...CommerceReference } }
  }
  ${REFERENCE}
`);

export const COMMERCE_REFERENCE_LIST = typedOperation<
  T.CommerceReferenceListQuery,
  T.CommerceReferenceListQueryVariables
>(/* GraphQL */ `
  query CommerceReferenceList($target: ReferenceTargetInput!, $first: Int, $after: String) {
    reference { list(target: $target, first: $first, after: $after) { nextCursor items { ...CommerceReference } } }
  }
  ${REFERENCE}
`);

export const COMMERCE_REFERENCE_BIND = typedOperation<
  T.CommerceReferenceBindMutation,
  T.CommerceReferenceBindMutationVariables
>(/* GraphQL */ `
  mutation CommerceReferenceBind($key: ExternalKeyInput!, $target: ReferenceTargetInput!) {
    reference { bind(key: $key, target: $target) { ...CommerceReference } }
  }
  ${REFERENCE}
`);

export const COMMERCE_REFERENCE_REBIND = typedOperation<
  T.CommerceReferenceRebindMutation,
  T.CommerceReferenceRebindMutationVariables
>(/* GraphQL */ `
  mutation CommerceReferenceRebind($key: ExternalKeyInput!, $target: ReferenceTargetInput!, $expectedVersion: String!) {
    reference { rebind(key: $key, target: $target, expectedVersion: $expectedVersion) { ...CommerceReference } }
  }
  ${REFERENCE}
`);

export const COMMERCE_REFERENCE_UNBIND = typedOperation<
  T.CommerceReferenceUnbindMutation,
  T.CommerceReferenceUnbindMutationVariables
>(/* GraphQL */ `
  mutation CommerceReferenceUnbind($key: ExternalKeyInput!, $expectedVersion: String!) {
    reference { unbind(key: $key, expectedVersion: $expectedVersion) { ...CommerceReference } }
  }
  ${REFERENCE}
`);

export const COMMERCE_PRODUCT_LIST = typedOperation<
  T.CommerceProductListQuery,
  T.CommerceProductListQueryVariables
>(/* GraphQL */ `
  query CommerceProductList($modelId: ID!, $limit: Int, $after: String) {
    product { list(modelId: $modelId, limit: $limit, after: $after) { nextCursor items { ...CommerceProduct } } }
  }
  ${PRODUCT}
`);

export const COMMERCE_PRODUCT_BY_IDS = typedOperation<
  T.CommerceProductByIdsQuery,
  T.CommerceProductByIdsQueryVariables
>(/* GraphQL */ `
  query CommerceProductByIds($ids: [ID!]!) {
    product { byIds(ids: $ids) { ...CommerceProduct } }
  }
  ${PRODUCT}
`);

export const COMMERCE_STOCK_GET = typedOperation<
  T.CommerceStockGetQuery,
  T.CommerceStockGetQueryVariables
>(/* GraphQL */ `
  query CommerceStockGet($target: StockTargetInput!) {
    inventory { get(target: $target) { ...CommerceStock } }
  }
  ${STOCK}
`);

export const COMMERCE_STOCK_LIST = typedOperation<
  T.CommerceStockListQuery,
  T.CommerceStockListQueryVariables
>(/* GraphQL */ `
  query CommerceStockList($modelId: ID!, $first: Int, $after: String) {
    inventory { list(modelId: $modelId, first: $first, after: $after) { nextCursor items { ...CommerceStock } } }
  }
  ${STOCK}
`);

export const COMMERCE_STOCK_MOVEMENTS = typedOperation<
  T.CommerceStockMovementsQuery,
  T.CommerceStockMovementsQueryVariables
>(/* GraphQL */ `
  query CommerceStockMovements($target: StockTargetInput!, $first: Int, $after: String) {
    inventory {
      movements(target: $target, first: $first, after: $after) {
        nextCursor
        items {
          recordId variantId revision source reason operationId clientOperationId
          orderId reservationId createdAt
          before { ...CommerceStock }
          after { ...CommerceStock }
        }
      }
    }
  }
  ${STOCK}
`);

export const COMMERCE_STOCK_SET = typedOperation<
  T.CommerceStockSetMutation,
  T.CommerceStockSetMutationVariables
>(/* GraphQL */ `
  mutation CommerceStockSet($target: StockTargetInput!, $onHand: Int!, $expectedVersion: String!, $idempotencyKey: String!, $reason: String!, $clientOperationId: String) {
    inventory {
      setOnHand(target: $target, onHand: $onHand, expectedVersion: $expectedVersion, idempotencyKey: $idempotencyKey, reason: $reason, clientOperationId: $clientOperationId) { ...CommerceStock }
    }
  }
  ${STOCK}
`);

export const COMMERCE_STOCK_ADJUST = typedOperation<
  T.CommerceStockAdjustMutation,
  T.CommerceStockAdjustMutationVariables
>(/* GraphQL */ `
  mutation CommerceStockAdjust($target: StockTargetInput!, $delta: Int!, $expectedVersion: String!, $idempotencyKey: String!, $reason: String!, $clientOperationId: String) {
    inventory {
      adjustOnHand(target: $target, delta: $delta, expectedVersion: $expectedVersion, idempotencyKey: $idempotencyKey, reason: $reason, clientOperationId: $clientOperationId) { ...CommerceStock }
    }
  }
  ${STOCK}
`);

export const COMMERCE_STOCK_SYNC = typedOperation<
  T.CommerceStockSyncMutation,
  T.CommerceStockSyncMutationVariables
>(/* GraphQL */ `
  mutation CommerceStockSync($target: StockTargetInput!, $available: Int!, $sourceVersion: String!, $asOf: DateTime!, $epoch: Int!, $clientOperationId: String) {
    inventory {
      syncAvailability(target: $target, available: $available, sourceVersion: $sourceVersion, asOf: $asOf, epoch: $epoch, clientOperationId: $clientOperationId) { ...CommerceStock }
    }
  }
  ${STOCK}
`);

export const COMMERCE_RESERVATION_OPERATION = typedOperation<
  T.CommerceReservationOperationQuery,
  T.CommerceReservationOperationQueryVariables
>(/* GraphQL */ `
  query CommerceReservationOperation($action: InventoryReservationAction!, $idempotencyKey: String!) {
    inventory { reservationOperation(action: $action, idempotencyKey: $idempotencyKey) { ...CommerceReservation } }
  }
  ${RESERVATION}
`);

export const COMMERCE_RESERVE = typedOperation<
  T.CommerceReserveMutation,
  T.CommerceReserveMutationVariables
>(/* GraphQL */ `
  mutation CommerceReserve($input: ReserveInventoryInput!) {
    inventory { reserve(input: $input) { ...CommerceReservation } }
  }
  ${RESERVATION}
`);

export const COMMERCE_RESERVATION_COMMIT = typedOperation<
  T.CommerceReservationCommitMutation,
  T.CommerceReservationCommitMutationVariables
>(/* GraphQL */ `
  mutation CommerceReservationCommit($id: ID!, $idempotencyKey: String!, $clientOperationId: String) {
    inventory { commitReservation(id: $id, idempotencyKey: $idempotencyKey, clientOperationId: $clientOperationId) { ...CommerceReservation } }
  }
  ${RESERVATION}
`);

export const COMMERCE_RESERVATION_RELEASE = typedOperation<
  T.CommerceReservationReleaseMutation,
  T.CommerceReservationReleaseMutationVariables
>(/* GraphQL */ `
  mutation CommerceReservationRelease($id: ID!, $idempotencyKey: String!, $clientOperationId: String) {
    inventory { releaseReservation(id: $id, idempotencyKey: $idempotencyKey, clientOperationId: $clientOperationId) { ...CommerceReservation } }
  }
  ${RESERVATION}
`);

export const COMMERCE_CONNECTOR_ANNOUNCE = typedOperation<
  T.CommerceConnectorAnnounceMutation,
  T.CommerceConnectorAnnounceMutationVariables
>(/* GraphQL */ `
  mutation CommerceConnectorAnnounce($version: String!, $contract: Int!) {
    inventory { announceConnector(version: $version, contract: $contract) { version contract supportedContract announcedAt } }
  }
`);

export const COMMERCE_STOCK_COMMANDS_OPEN = typedOperation<
  T.CommerceStockCommandsOpenQuery,
  T.CommerceStockCommandsOpenQueryVariables
>(/* GraphQL */ `
  query CommerceStockCommandsOpen($first: Int, $after: String) {
    order {
      openExternalOperations(first: $first, after: $after) {
        nextCursor
        items { orderId poolId qualification commands { ...CommerceStockCommand } }
      }
    }
  }
  ${STOCK_COMMAND}
`);

export const COMMERCE_STOCK_RECOVERIES = typedOperation<
  T.CommerceStockRecoveriesQuery,
  T.CommerceStockRecoveriesQueryVariables
>(/* GraphQL */ `
  query CommerceStockRecoveries($first: Int, $after: String) {
    order {
      openExternalOperations(first: $first, after: $after) {
        nextCursor
        items { orderId poolId qualification commands { ...CommerceStockCommand recoveryId } }
      }
    }
  }
  ${STOCK_COMMAND}
`);

export const COMMERCE_STOCK_COMMAND_CLAIM = typedOperation<
  T.CommerceStockCommandClaimMutation,
  T.CommerceStockCommandClaimMutationVariables
>(/* GraphQL */ `
  mutation CommerceStockCommandClaim($input: ClaimExternalOperationInput!) {
    order { claimExternalOperation(input: $input) { ...CommerceStockCommand } }
  }
  ${STOCK_COMMAND}
`);

export const COMMERCE_STOCK_COMMAND_STATUS = typedOperation<
  T.CommerceStockCommandStatusQuery,
  T.CommerceStockCommandStatusQueryVariables
>(/* GraphQL */ `
  query CommerceStockCommandStatus($orderId: ID!, $poolId: ID!, $key: String!) {
    order { externalOperationStatus(orderId: $orderId, poolId: $poolId, key: $key) }
  }
`);

export const COMMERCE_STOCK_COMMAND_REPORT = typedOperation<
  T.CommerceStockCommandReportMutation,
  T.CommerceStockCommandReportMutationVariables
>(/* GraphQL */ `
  mutation CommerceStockCommandReport($input: ReportExternalOperationInput!) {
    order { reportExternalOperation(input: $input) { ...CommerceStockCommand } }
  }
  ${STOCK_COMMAND}
`);

export const COMMERCE_SALE_CHECK = typedOperation<
  T.CommerceSaleCheckQuery,
  T.CommerceSaleCheckQueryVariables
>(/* GraphQL */ `
  query CommerceSaleCheck($document: SaleDocumentInput!) {
    salesImport { check(document: $document) { hash accountId channelId imported status problems { lineId code } } }
  }
`);

export const COMMERCE_SALE_RESULT = typedOperation<
  T.CommerceSaleResultQuery,
  T.CommerceSaleResultQueryVariables
>(/* GraphQL */ `
  query CommerceSaleResult($source: SaleSourceInput!, $saleId: String!) {
    salesImport { result(source: $source, saleId: $saleId) { ...CommerceSale } }
  }
  ${SALE}
`);

export const COMMERCE_SALE_IMPORT = typedOperation<
  T.CommerceSaleImportMutation,
  T.CommerceSaleImportMutationVariables
>(/* GraphQL */ `
  mutation CommerceSaleImport($document: SaleDocumentInput!, $stock: SaleStockInput!) {
    salesImport { import(document: $document, stock: $stock) { ...CommerceSale } }
  }
  ${SALE}
`);

export const COMMERCE_SALE_RESULT_WITH_OFFER_SOURCE = typedOperation<
  T.CommerceSaleResultWithOfferSourceQuery,
  T.CommerceSaleResultWithOfferSourceQueryVariables
>(/* GraphQL */ `
  query CommerceSaleResultWithOfferSource($source: SaleSourceInput!, $saleId: String!) {
    salesImport { result(source: $source, saleId: $saleId) { ...CommerceSaleWithOfferSource } }
  }
  ${SALE_WITH_OFFER_SOURCE}
`);

export const COMMERCE_SALE_IMPORT_WITH_OFFER_SOURCE = typedOperation<
  T.CommerceSaleImportWithOfferSourceMutation,
  T.CommerceSaleImportWithOfferSourceMutationVariables
>(/* GraphQL */ `
  mutation CommerceSaleImportWithOfferSource($document: SaleDocumentInput!, $stock: SaleStockInput!) {
    salesImport { import(document: $document, stock: $stock) { ...CommerceSaleWithOfferSource } }
  }
  ${SALE_WITH_OFFER_SOURCE}
`);

export const COMMERCE_ORDER_GET = typedOperation<
  T.CommerceOrderGetQuery,
  T.CommerceOrderGetQueryVariables
>(/* GraphQL */ `
  query CommerceOrderGet($id: ID!) {
    order { get(id: $id) { ...CommerceOrder } }
  }
  ${ORDER}
`);

export const COMMERCE_ORDER_LIST = typedOperation<
  T.CommerceOrderListQuery,
  T.CommerceOrderListQueryVariables
>(/* GraphQL */ `
  query CommerceOrderList($limit: Int, $after: String, $state: OrderState, $paymentStatus: String, $fulfillmentStatus: String, $dateFrom: DateTime, $dateTo: DateTime) {
    order {
      list(limit: $limit, after: $after, state: $state, paymentStatus: $paymentStatus, fulfillmentStatus: $fulfillmentStatus, dateFrom: $dateFrom, dateTo: $dateTo) {
        nextCursor
        items { ...CommerceOrder }
      }
    }
  }
  ${ORDER}
`);

export const COMMERCE_ORDER_CREATE = typedOperation<
  T.CommerceOrderCreateMutation,
  T.CommerceOrderCreateMutationVariables
>(/* GraphQL */ `
  mutation CommerceOrderCreate($input: IntegrationOrderInput!) {
    order { createForIntegration(input: $input) { operationId orderId status completedAt } }
  }
`);

export const COMMERCE_ORDER_OPERATION = typedOperation<
  T.CommerceOrderOperationQuery,
  T.CommerceOrderOperationQueryVariables
>(/* GraphQL */ `
  query CommerceOrderOperation($idempotencyKey: String!) {
    order { integrationOperation(idempotencyKey: $idempotencyKey) { operationId orderId status completedAt } }
  }
`);

export const COMMERCE_SHIPMENTS_GET = typedOperation<
  T.CommerceShipmentsGetQuery,
  T.CommerceShipmentsGetQueryVariables
>(/* GraphQL */ `
  query CommerceShipmentsGet($orderId: ID!) {
    order {
      get(id: $orderId) {
        id
        shipments {
          id carrier trackingNumber trackingUrl status updatedAt shippedAt deliveredAt
          items { itemId quantity }
        }
      }
    }
  }
`);

export const COMMERCE_SHIPMENT_UPDATE = typedOperation<
  T.CommerceShipmentUpdateMutation,
  T.CommerceShipmentUpdateMutationVariables
>(/* GraphQL */ `
  mutation CommerceShipmentUpdate($input: UpdateShipmentInput!) {
    order { updateShipment(input: $input) { id } }
  }
`);

export const COMMERCE_CHANGES_CURSOR = typedOperation<
  T.CommerceChangesCursorQuery,
  T.CommerceChangesCursorQueryVariables
>(/* GraphQL */ `
  query CommerceChangesCursor($types: [ChangeType!]) {
    changes { cursor(types: $types) }
  }
`);

export const COMMERCE_CHANGES_LIST = typedOperation<
  T.CommerceChangesListQuery,
  T.CommerceChangesListQueryVariables
>(/* GraphQL */ `
  query CommerceChangesList($after: String!, $first: Int) {
    changes {
      list(after: $after, first: $first) {
        nextCursor
        hasMore
        items {
          id eventIds version type objectId parentId productId variantId action
          changed revision source correlationId occurredAt
        }
      }
    }
  }
`);
