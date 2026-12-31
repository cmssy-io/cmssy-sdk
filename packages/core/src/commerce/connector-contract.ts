// The manifest is a closed JSON contract. Its operations are independent
// of ListingOperation and the worker's approved runtime streams.
type EitherOrder<A, B> = readonly [A, B] | readonly [B, A];
type Recipient<T> = { topic: T; recipient: string };
type ContentGrants = EitherOrder<"listings:commands", "catalog:content">;
type ListingCommand = { webhooks: readonly Recipient<"listing.command">[] };

export type CmssyConnectorCapability =
  | { operation: "READ_PRODUCTS"; contractVersion: 1; grants: readonly ["products:read"]; webhooks: readonly [] }
  | { operation: "READ_LISTINGS"; contractVersion: 1; grants: readonly ["listings:read"]; webhooks: readonly [] }
  | {
      operation: "WATCH_LISTINGS";
      contractVersion: 1;
      grants: EitherOrder<"listings:read", "events:read">;
      webhooks: readonly [Recipient<"listing.changed">, ...Recipient<"listing.changed">[]];
    }
  | (ListingCommand & (
      | { operation: "PUBLISH"; contractVersion: 1 | 2; grants: ContentGrants }
      | { operation: "UPDATE_CONTENT"; contractVersion: 1; grants: ContentGrants }
      | { operation: "UPDATE_PRICE"; contractVersion: 2; grants: readonly ["listings:commands"] }
      | { operation: "UPDATE_STOCK"; contractVersion: 3; grants: readonly ["listings:commands"] }
      | { operation: "END"; contractVersion: 1; grants: readonly ["listings:commands"] }
    ));

/** Validate external JSON against cmssy-io/connectors manifest/schema.json before use. */
export interface CmssyConnectorManifest {
  schemaVersion: 1;
  id: string;
  version: string;
  auth:
    | { method: "none"; secretRef?: never }
    | { method: "oauth2-device" | "oauth2-code" | "api-key"; secretRef: string };
  config: readonly { key: string; type: "string" | "integer" | "boolean"; required: boolean }[];
  capabilities: readonly [CmssyConnectorCapability, ...CmssyConnectorCapability[]];
}

export type CmssyConnectorStream =
  | "PRODUCTS" | "LISTINGS" | "ORDERS" | "PAYMENTS" | "INVENTORY" | "REFUNDS";

type SelectedStreams = readonly [CmssyConnectorStream, ...CmssyConnectorStream[]];

export interface CmssyConnectorTarget {
  connectorId: string;
  version: string;
  hostingMode: "MANAGED" | "SELF_HOSTED";
  environment: "SANDBOX" | "PRODUCTION";
  accountId: string;
  runtimeStreams?: SelectedStreams;
  salesRevision?: number;
  listingsRevision?: number;
}

/** Manager input only. Worker keys cannot request lifecycle changes. */
export type CmssyRuntimeRequest = {
  fingerprint: string;
  expectedVersion: number;
  requestId: string;
} & (
  | { action: "RESUME"; streams: SelectedStreams }
  | { action: "PAUSE" | "SYNC_NOW" | "RECOVER"; streams?: never }
);

export interface CmssyRuntimeCommand {
  action: CmssyRuntimeRequest["action"];
  version: number;
  requestId: string;
}

export interface CmssyRuntimeClaim {
  fingerprint: string;
  workerId: string;
  expectedGeneration: number;
}

export interface CmssyRuntimePoll {
  fingerprint: string;
  workerId: string;
  generation: number;
  sequence: number;
}

type Failure = "AUTH_FAILED" | "RATE_LIMITED" | "UNAVAILABLE" | "INVALID_DATA" | "FAILED";

export type CmssyRuntimeSample = {
  stream: CmssyConnectorStream;
  backlog: number | null;
} & (
  | { result: "SUCCESS"; changed: boolean }
  | { result: Failure; changed: false }
);

export interface CmssyRuntimeUsage {
  operationId: string;
  attempt: number;
  stream: CmssyConnectorStream;
  cpuMs?: number;
  dbReads?: number;
  dbWrites?: number;
  bytes?: number;
  workerMs?: number;
  manualSeconds?: number;
}

export type CmssyRuntimeReport = CmssyRuntimePoll & {
  version: number;
  streams: readonly CmssyRuntimeSample[];
  usage?: readonly CmssyRuntimeUsage[];
} & (
  | { observed: "PAUSED"; inFlight: 0; ack: boolean }
  | { observed: "RUNNING" | "UNKNOWN"; inFlight: 0; ack: true }
  | { observed: "DRAINING" | "RUNNING" | "UNKNOWN"; inFlight: number; ack: false }
);

/** The JSON reply to claimRuntime, pollRuntime and reportRuntime. */
export interface CmssyRuntimeView {
  readonly fingerprint: string;
  readonly generation: number;
  readonly version: number;
  readonly desired: "RUNNING" | "PAUSED";
  readonly enabled: readonly CmssyConnectorStream[];
  readonly command: Readonly<CmssyRuntimeCommand> | null;
  readonly unknown: boolean;
}

/** Operator view from integration.runtime or integration.requestRuntime. */
export interface CmssyRuntimeStatus extends CmssyRuntimeView {
  workerVersion?: string;
  connected: boolean;
  heartbeat: string | null;
  observed: CmssyRuntimeReport["observed"] | null;
  inFlight: number;
  status: CmssyRuntimeReport["observed"] | "PENDING" | "UNCONFIRMED" | "OFFLINE";
  streams: readonly {
    stream: CmssyConnectorStream;
    freshness: "MISSING" | "FRESH" | "STALE" | "FAILED";
    lastCheckAt: string | null;
    lastSuccessAt: string | null;
    lastChangeAt: string | null;
    backlog: number | null;
    failure: Failure | null;
    consecutiveFailures: number | null;
  }[];
}

/** Host policy only. Absence keeps legacy clients unqualified for transfers. */
export type CmssyWithdrawalGuarantee = "NONE" | "SOURCE_RECEIPT" | "READBACK";

declare const verifiedWithdrawal: unique symbol;

/** Server verifier output. The verifier also checks identity at runtime with confirmedEvidence. */
export type CmssyWithdrawalResult =
  | { readonly contract: 1; readonly status: "UNKNOWN" | "REJECTED"; readonly reason: string; readonly evidenceId: null }
  | {
      readonly contract: 1;
      readonly status: "CONFIRMED";
      readonly reason: null;
      readonly evidenceId: string;
      readonly [verifiedWithdrawal]: true;
    };
