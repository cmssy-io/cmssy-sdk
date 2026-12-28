import { typedOperation } from "../data/document";
import type {
  CmssyListingCategoryPage,
  CmssyListingRequirementsSchema,
} from "./listing-inputs";
import type * as T from "./operations.generated";

// `pnpm generate:commerce` derives every type here from schema.graphql and
// schema.listings.graphql. Each selection holds exactly what the scope of its
// client method may read.

const CAPABILITIES = /* GraphQL */ `
  fragment CommerceListingCapabilities on EffectiveListingCapabilities {
    contractVersion priceContractVersion stockContractVersion assignmentRevision
    declarationRevision status
    operations { operation kinds }
  }
`;

const COMMAND = /* GraphQL */ `
  fragment CommerceListingCommand on ListingCommandResult {
    commandId listingId accountId operation contractVersion assignmentRevision
    listingRevision status attempt leaseUntil retryAfter
    error { code field }
  }
`;

export const COMMERCE_LISTING_CAPABILITIES = typedOperation<
  T.CommerceListingCapabilitiesGetQuery,
  T.CommerceListingCapabilitiesGetQueryVariables
>(/* GraphQL */ `
  query CommerceListingCapabilitiesGet($accountId: ID!) {
    listing { effectiveCapabilities(accountId: $accountId) { ...CommerceListingCapabilities } }
  }
  ${CAPABILITIES}
`);

export const COMMERCE_LISTING_CAPABILITIES_ANNOUNCE = typedOperation<
  T.CommerceListingCapabilitiesAnnounceMutation,
  T.CommerceListingCapabilitiesAnnounceMutationVariables
>(/* GraphQL */ `
  mutation CommerceListingCapabilitiesAnnounce($input: AnnounceListingCapabilitiesInput!) {
    listing { announceCapabilities(input: $input) { ...CommerceListingCapabilities } }
  }
  ${CAPABILITIES}
`);

export const COMMERCE_LISTING_CONTENT = typedOperation<
  T.CommerceListingContentQuery,
  T.CommerceListingContentQueryVariables
>(/* GraphQL */ `
  query CommerceListingContent($accountId: ID!, $listingId: ID!, $expectedContentRevision: String) {
    listing {
      content(accountId: $accountId, listingId: $listingId, expectedContentRevision: $expectedContentRevision) {
        contractVersion contentRevision locale title description media
        attributes { key value }
      }
    }
  }
`);

export const COMMERCE_LISTING_SCHEMA_REQUESTS = typedOperation<
  T.CommerceListingSchemaRequestsQuery,
  T.CommerceListingSchemaRequestsQueryVariables
>(/* GraphQL */ `
  query CommerceListingSchemaRequests($accountId: ID!, $first: Int, $after: String) {
    listing {
      schemaRequests(accountId: $accountId, first: $first, after: $after) {
        nextCursor generation assignmentRevision
        items { categoryId version requestRevision }
      }
    }
  }
`);

export type CommerceListingCategoriesReportVariables = Omit<
  T.CommerceListingCategoriesReportMutationVariables,
  "page"
> & { page: CmssyListingCategoryPage };

export type CommerceListingSchemaReportVariables = Omit<
  T.CommerceListingSchemaReportMutationVariables,
  "schema"
> & { schema: CmssyListingRequirementsSchema };

export const COMMERCE_LISTING_CATEGORIES_REPORT = typedOperation<
  T.CommerceListingCategoriesReportMutation,
  CommerceListingCategoriesReportVariables
>(/* GraphQL */ `
  mutation CommerceListingCategoriesReport($accountId: ID!, $assignmentRevision: Int!, $contractVersion: Int!, $page: JSON!) {
    listing {
      reportCategories(accountId: $accountId, assignmentRevision: $assignmentRevision, contractVersion: $contractVersion, page: $page) { generation page complete }
    }
  }
`);

export const COMMERCE_LISTING_SCHEMA_REPORT = typedOperation<
  T.CommerceListingSchemaReportMutation,
  CommerceListingSchemaReportVariables
>(/* GraphQL */ `
  mutation CommerceListingSchemaReport($accountId: ID!, $assignmentRevision: Int!, $categoryId: String!, $contractVersion: Int!, $requestRevision: Int!, $schema: JSON!, $version: String!) {
    listing {
      reportSchema(accountId: $accountId, assignmentRevision: $assignmentRevision, categoryId: $categoryId, contractVersion: $contractVersion, requestRevision: $requestRevision, schema: $schema, version: $version) { version digest conflict }
    }
  }
`);

export const COMMERCE_LISTING_IMPORT_PAGE = typedOperation<
  T.CommerceListingImportPageMutation,
  T.CommerceListingImportPageMutationVariables
>(/* GraphQL */ `
  mutation CommerceListingImportPage($sessionId: ID!, $pass: Int!, $page: Int!, $final: Boolean!, $checkpoint: String!, $kinds: [String!]!, $offers: [ListingImportOfferInput!]!) {
    listing {
      submitImportPage(sessionId: $sessionId, pass: $pass, page: $page, final: $final, checkpoint: $checkpoint, kinds: $kinds, offers: $offers) { sessionId pass nextPage complete }
    }
  }
`);

export const COMMERCE_LISTING_COMMANDS_OPEN = typedOperation<
  T.CommerceListingCommandsOpenQuery,
  T.CommerceListingCommandsOpenQueryVariables
>(/* GraphQL */ `
  query CommerceListingCommandsOpen($accountId: ID!, $first: Int, $after: String) {
    listing {
      openCommands(accountId: $accountId, first: $first, after: $after) { nextCursor items { ...CommerceListingCommand } }
    }
  }
  ${COMMAND}
`);

export const COMMERCE_LISTING_COMMAND_GET = typedOperation<
  T.CommerceListingCommandGetQuery,
  T.CommerceListingCommandGetQueryVariables
>(/* GraphQL */ `
  query CommerceListingCommandGet($accountId: ID!, $commandId: ID!) {
    listing { command(accountId: $accountId, commandId: $commandId) { ...CommerceListingCommand } }
  }
  ${COMMAND}
`);

export const COMMERCE_LISTING_COMMAND_CLAIM = typedOperation<
  T.CommerceListingCommandClaimMutation,
  T.CommerceListingCommandClaimMutationVariables
>(/* GraphQL */ `
  mutation CommerceListingCommandClaim($accountId: ID!, $commandId: ID!, $assignmentRevision: Int!, $listingRevision: Int!, $contractVersion: Int!) {
    listing {
      claimCommand(accountId: $accountId, commandId: $commandId, assignmentRevision: $assignmentRevision, listingRevision: $listingRevision, contractVersion: $contractVersion) {
        leaseToken payload
        command { ...CommerceListingCommand }
      }
    }
  }
  ${COMMAND}
`);

export const COMMERCE_LISTING_COMMAND_REPORT = typedOperation<
  T.CommerceListingCommandReportMutation,
  T.CommerceListingCommandReportMutationVariables
>(/* GraphQL */ `
  mutation CommerceListingCommandReport($accountId: ID!, $commandId: ID!, $assignmentRevision: Int!, $listingRevision: Int!, $contractVersion: Int!, $leaseToken: String!, $outcome: String!, $namespace: String, $externalOfferId: String, $errorCode: String, $field: String, $retryAfterSeconds: Int, $observedPrice: ListingImportPriceInput, $observedStock: ListingStockObservationInput) {
    listing {
      reportCommand(accountId: $accountId, commandId: $commandId, assignmentRevision: $assignmentRevision, listingRevision: $listingRevision, contractVersion: $contractVersion, leaseToken: $leaseToken, outcome: $outcome, namespace: $namespace, externalOfferId: $externalOfferId, errorCode: $errorCode, field: $field, retryAfterSeconds: $retryAfterSeconds, observedPrice: $observedPrice, observedStock: $observedStock) { ...CommerceListingCommand }
    }
  }
  ${COMMAND}
`);

export const COMMERCE_LISTING_STOCK_OBSERVE = typedOperation<
  T.CommerceListingStockObserveMutation,
  T.CommerceListingStockObserveMutationVariables
>(/* GraphQL */ `
  mutation CommerceListingStockObserve($accountId: ID!, $assignmentRevision: Int!, $listingId: ID!, $namespace: String!, $externalOfferId: String!, $observedStock: ListingStockObservationInput!, $salesReconciledThrough: DateTime) {
    listing {
      observeStock(accountId: $accountId, assignmentRevision: $assignmentRevision, listingId: $listingId, namespace: $namespace, externalOfferId: $externalOfferId, observedStock: $observedStock, salesReconciledThrough: $salesReconciledThrough)
    }
  }
`);
