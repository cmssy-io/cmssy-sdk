import { CmssyError } from "../data/delivery-runtime";
import {
  decodeListingCommandPayload,
  type CmssyListingCommandPayload,
} from "./listing-command-payload";
import * as op from "./listing-operations";
import type {
  AnnounceListingCapabilitiesInput,
  CommerceListingCapabilitiesFragment,
  CommerceListingCommandClaimMutationVariables,
  CommerceListingCommandFragment,
  CommerceListingCommandGetQueryVariables,
  CommerceListingCommandReportMutationVariables,
  CommerceListingCommandsOpenQueryVariables,
  CommerceListingContentQuery,
  CommerceListingContentQueryVariables,
  CommerceListingImportPageMutationVariables,
  CommerceListingSchemaRequestsQueryVariables,
  CommerceListingStockObserveMutationVariables,
} from "./operations.generated";
import type { CommerceExecute, CommerceRequestOptions } from "./request";

// The API serializes UTC timestamps. Reject calendar rollover before acting.
function liveLease(value: unknown): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/.test(value)) return false;
  const time = Date.parse(value);
  return time > Date.now() && new Date(time).toISOString() === value.replace(/(\d\d:\d\d:\d\d)Z$/, "$1.000Z");
}

export type CmssyListingCapabilities = CommerceListingCapabilitiesFragment;
export type CmssyListingContent = CommerceListingContentQuery["listing"]["content"];
export type CmssyListingCommand = CommerceListingCommandFragment;

export interface CmssyListingCommandClaim {
  command: CmssyListingCommand;
  /** Returned once. Send it back with `reportCommand`. */
  leaseToken: string;
  payload: CmssyListingCommandPayload;
}

/**
 * Marketplace listings for the connector assigned to a sales account. Every
 * method takes the arguments of its GraphQL field and returns that field.
 */
export function createListingsApi(execute: CommerceExecute) {
  type Request = CommerceRequestOptions;

  return {
    /** Scope `listings:read` or `listings:schema`. */
    async effectiveCapabilities(input: { accountId: string }, request?: Request) {
      const data = await execute(op.COMMERCE_LISTING_CAPABILITIES, input, request);
      return data.listing.effectiveCapabilities;
    },
    /** Scope `listings:schema`. Replaces the whole declaration. Grants no permissions. */
    async announceCapabilities(input: AnnounceListingCapabilitiesInput, request?: Request) {
      const data = await execute(op.COMMERCE_LISTING_CAPABILITIES_ANNOUNCE, { input }, request);
      return data.listing.announceCapabilities;
    },
    /** Scope `catalog:content`. The approved content of one listing. */
    async content(input: CommerceListingContentQueryVariables, request?: Request) {
      const data = await execute(op.COMMERCE_LISTING_CONTENT, input, request);
      return data.listing.content;
    },
    /** Scope `listings:schema`. The category schemas cmssy waits for. */
    async schemaRequests(input: CommerceListingSchemaRequestsQueryVariables, request?: Request) {
      const data = await execute(op.COMMERCE_LISTING_SCHEMA_REQUESTS, input, request);
      return data.listing.schemaRequests;
    },
    /** Scope `listings:schema`. */
    async reportCategories(input: op.CommerceListingCategoriesReportVariables, request?: Request) {
      const data = await execute(op.COMMERCE_LISTING_CATEGORIES_REPORT, input, request);
      return data.listing.reportCategories;
    },
    /** Scope `listings:schema`. */
    async reportSchema(input: op.CommerceListingSchemaReportVariables, request?: Request) {
      const data = await execute(op.COMMERCE_LISTING_SCHEMA_REPORT, input, request);
      return data.listing.reportSchema;
    },
    /**
     * Scope `listings:import`. Both passes send the same ordered pages, zero
     * based, at most 200 offers each.
     */
    async submitImportPage(input: CommerceListingImportPageMutationVariables, request?: Request) {
      const data = await execute(op.COMMERCE_LISTING_IMPORT_PAGE, input, request);
      return data.listing.submitImportPage;
    },
    /** Scope `listings:commands`. Only a `PENDING` command can be claimed. */
    async openCommands(input: CommerceListingCommandsOpenQueryVariables, request?: Request) {
      const data = await execute(op.COMMERCE_LISTING_COMMANDS_OPEN, input, request);
      return data.listing.openCommands;
    },
    /** Scope `listings:commands`. */
    async command(input: CommerceListingCommandGetQueryVariables, request?: Request) {
      const data = await execute(op.COMMERCE_LISTING_COMMAND_GET, input, request);
      return data.listing.command;
    },
    /**
     * Scope `listings:commands`, and `catalog:content` for a command that
     * carries content. Leases the command. The payload is checked against the
     * operation and the contract version: act only when `payload.usable`.
     * After a lost answer read `command`, a second claim is refused.
     */
    async claimCommand(
      input: CommerceListingCommandClaimMutationVariables,
      request?: Request,
    ): Promise<CmssyListingCommandClaim> {
      const submitted = { ...input };
      const data = await execute(op.COMMERCE_LISTING_COMMAND_CLAIM, submitted, request);
      const { command, leaseToken, payload } = data?.listing?.claimCommand ?? {};
      if (
        !command ||
        command.accountId !== submitted.accountId ||
        command.commandId !== submitted.commandId ||
        command.assignmentRevision !== submitted.assignmentRevision ||
        command.listingRevision !== submitted.listingRevision ||
        command.status !== "CLAIMED" ||
        !liveLease(command.leaseUntil) ||
        typeof leaseToken !== "string" ||
        !leaseToken.trim()
      ) {
        throw new CmssyError("INVALID_RESPONSE", "Unusable listing claim. Check the command before acting.");
      }
      return {
        command,
        leaseToken,
        payload:
          command.contractVersion === submitted.contractVersion
            ? decodeListingCommandPayload(command, payload)
            : { usable: false, reason: "UNSUPPORTED_VERSION" },
      };
    },
    /**
     * Scope `listings:commands`. Settles a claimed command with its lease
     * token. `outcome` is `SUCCEEDED`, `REJECTED` or `UNKNOWN`. A success names
     * the offer, and carries `observedPrice` for version 2 or `observedStock`
     * for version 3. A rejection carries `errorCode`: `INVALID_FIELD`,
     * `UNSUPPORTED`, `RATE_LIMITED`, `REJECTED` or `UNAVAILABLE`. Repeating the
     * same report changes nothing.
     */
    async reportCommand(input: CommerceListingCommandReportMutationVariables, request?: Request) {
      const data = await execute(op.COMMERCE_LISTING_COMMAND_REPORT, input, request);
      return data.listing.reportCommand;
    },
    /**
     * Scope `listings:commands` with stock contract 3. A reading of the bound
     * offer no older than 15 minutes. Repeating the same reading changes nothing.
     */
    async observeStock(input: CommerceListingStockObserveMutationVariables, request?: Request) {
      const data = await execute(op.COMMERCE_LISTING_STOCK_OBSERVE, input, request);
      return data.listing.observeStock;
    },
  };
}
