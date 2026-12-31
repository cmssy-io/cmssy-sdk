import { describe, expect, expectTypeOf, it } from "vitest";
import {
  createCommerceApi,
  decodeConnectorRuntimeView,
  typedOperation,
  type CmssyConnectorCapability,
  type CmssyConnectorManifest,
  type CmssyRuntimeClaim,
  type CmssyRuntimePoll,
  type CmssyRuntimeReport,
  type CmssyRuntimeRequest,
  type CmssyRuntimeSample,
  type CmssyRuntimeStatus,
  type CmssyRuntimeView,
  type CmssyWithdrawalResult,
} from "../commerce";

const fingerprint = "b".repeat(64);
const requestId = "c0d95c26-3cca-474a-ad71-0163e1bcd628";
const session = { fingerprint, generation: 1, workerId: requestId };
const running = {
  fingerprint, generation: 1, version: 3, enabled: ["ORDERS"], unknown: false,
  desired: "RUNNING", command: { action: "SYNC_NOW", requestId, version: 3 },
} as const satisfies CmssyRuntimeView;
const expected = { fingerprint, generation: 1, minimumVersion: 3, approvedStreams: ["ORDERS"] } as const;

describe("connector contract v1", () => {
  it("supports a read-only manifest and keeps the closed vocabulary typed", () => {
    const manifest = {
      schemaVersion: 1, id: "catalog-export", version: "1.0.0",
      auth: { method: "none" },
      config: [{ key: "locale", type: "string", required: true }],
      capabilities: [{ operation: "READ_PRODUCTS", contractVersion: 1, grants: ["products:read"], webhooks: [] }],
    } as const satisfies CmssyConnectorManifest;
    expectTypeOf(manifest).toMatchTypeOf<CmssyConnectorManifest>();
    expectTypeOf<CmssyConnectorCapability["operation"]>().toEqualTypeOf<
      "READ_PRODUCTS" | "READ_LISTINGS" | "WATCH_LISTINGS" | "PUBLISH" |
      "UPDATE_CONTENT" | "UPDATE_PRICE" | "UPDATE_STOCK" | "END"
    >();
    expectTypeOf<CmssyRuntimeStatus["status"]>().toEqualTypeOf<
      "PAUSED" | "RUNNING" | "DRAINING" | "UNKNOWN" | "PENDING" | "UNCONFIRMED" | "OFFLINE"
    >();
    // @ts-expect-error Stock writes require v3.
    const _stock: CmssyConnectorCapability = { operation: "UPDATE_STOCK", contractVersion: 2, grants: ["listings:commands"], webhooks: [] };
    // @ts-expect-error A watcher needs a recipient for listing.changed.
    const _watch: CmssyConnectorCapability = { operation: "WATCH_LISTINGS", contractVersion: 1, grants: ["listings:read", "events:read"], webhooks: [] };
    // @ts-expect-error Extra authority is not a valid read-only capability.
    const _read: CmssyConnectorCapability = { operation: "READ_LISTINGS", contractVersion: 1, grants: ["listings:commands"], webhooks: [] };
    // @ts-expect-error The adapter cannot attest that a withdrawal is confirmed.
    const _forged: CmssyWithdrawalResult = { contract: 1, status: "CONFIRMED", reason: null, evidenceId: "copy" };
  });

  it("distinguishes manager requests from reports and worker leases", () => {
    const claim = { fingerprint, workerId: requestId, expectedGeneration: 0 } satisfies CmssyRuntimeClaim;
    const poll = { ...session, sequence: 1 } satisfies CmssyRuntimePoll;
    const report = {
      ...session, sequence: 2, version: 3, observed: "RUNNING", inFlight: 0, ack: true,
      streams: [{ stream: "ORDERS", result: "SUCCESS", changed: false, backlog: 0 }],
    } as const satisfies CmssyRuntimeReport;
    expectTypeOf(claim).toMatchTypeOf<CmssyRuntimeClaim>();
    expectTypeOf(poll).toMatchTypeOf<CmssyRuntimePoll>();
    expectTypeOf(report).toMatchTypeOf<CmssyRuntimeReport>();
    // @ts-expect-error Only RESUME can choose streams.
    const _pause: CmssyRuntimeRequest = { fingerprint, requestId, expectedVersion: 1, action: "PAUSE", streams: ["ORDERS"] };
    // @ts-expect-error RESUME must name at least one approved stream.
    const _resume: CmssyRuntimeRequest = { fingerprint, requestId, expectedVersion: 1, action: "RESUME", streams: [] };
    // @ts-expect-error Failed checks cannot report a change.
    const _sample: CmssyRuntimeSample = { stream: "ORDERS", result: "FAILED", changed: true, backlog: null };
    // @ts-expect-error A drain cannot acknowledge the pause.
    const _drain: CmssyRuntimeReport = { ...report, observed: "DRAINING", inFlight: 1, ack: true };
  });

  it("leaves key-only clients usable without any runtime traffic", async () => {
    const queries: string[] = [];
    const client = createCommerceApi({
      token: "ci_fixture",
      apiUrl: "https://api.example.test/graphql",
      fetch: async (_url, init) => {
        const { query } = JSON.parse(init.body);
        queries.push(query);
        return Response.json({ data: { integration: { reportSync: true } } });
      },
    });
    const legacy = typedOperation<{ integration: { reportSync: boolean } }, Record<string, never>>(
      "mutation Legacy { integration { reportSync(area: ORDERS, count: 0, result: SUCCESS) } }",
    );
    expect(await client.execute(legacy, {})).toEqual({ integration: { reportSync: true } });
    expect(queries, "An old key cannot acquire a runtime lease").toEqual([legacy]);
  });

  it("accepts every supported stream together", () => {
    const enabled = ["PRODUCTS", "LISTINGS", "ORDERS", "PAYMENTS", "INVENTORY", "REFUNDS"] as const;
    const value = { ...running, enabled };
    expect(decodeConnectorRuntimeView(value, { ...expected, approvedStreams: enabled })).toEqual(value);
  });

  it("checks the vocabulary even when paused", () => {
    const idle = { ...running, desired: "PAUSED", command: null };
    expect(decodeConnectorRuntimeView(idle, expected)).toEqual(idle);
    expect(decodeConnectorRuntimeView({ ...idle, enabled: ["CUSTOMERS"] }, expected)).toBeNull();
    const command = { ...running.command, action: "RESTART" };
    expect(decodeConnectorRuntimeView({ ...idle, command }, expected)).toBeNull();
  });

  it("requires an empty initial snapshot at version zero", () => {
    const initial = { ...running, desired: "PAUSED", command: null, version: 0, enabled: [] };
    const limits = { ...expected, minimumVersion: 0 };
    expect(decodeConnectorRuntimeView(initial, limits)).toEqual(initial);
    expect(decodeConnectorRuntimeView({ ...initial, enabled: ["ORDERS"] }, limits)).toBeNull();
    const command = { action: "PAUSE", requestId, version: 0 };
    expect(decodeConnectorRuntimeView({ ...initial, command }, limits)).toBeNull();
  });

  it("decodes the worker JSON from execute without accepting a mismatched session", async () => {
    const api = createCommerceApi({
      token: "ci_fixture", apiUrl: "https://api.example.test/graphql",
      fetch: async (_url, init) => {
        const { query, variables } = JSON.parse(init.body);
        expect(query).toBe("mutation Poll($input: JSON!) { integration { pollRuntime(input: $input) } }");
        return Response.json({ data: { integration: {
          pollRuntime: variables.input.sequence === 1 ? running : null,
        } } });
      },
    });
    const poll = typedOperation<{ integration: { pollRuntime: unknown } }, { input: CmssyRuntimePoll }>(
      "mutation Poll($input: JSON!) { integration { pollRuntime(input: $input) } }",
    );
    const { integration } = await api.execute(poll, { input: { ...session, sequence: 1 } });
    expect(decodeConnectorRuntimeView(integration.pollRuntime, expected)).toEqual(running);
    expect(decodeConnectorRuntimeView(integration.pollRuntime, { ...expected, generation: 2 })).toBeNull();
  });

  it.each([
    ["RESUME", false, "RUNNING"], ["PAUSE", false, "PAUSED"], ["RECOVER", true, "PAUSED"],
  ] as const)("accepts a coherent %s without clearing uncertainty", (action, unknown, desired) => {
    const view = { ...running, unknown, desired, command: { ...running.command, action } };
    expect(decodeConnectorRuntimeView(view, expected)).toEqual(view);
  });

  it("preserves a paused first claim with unknown effects inherited from a previous binding", () => {
    const initial = { ...running, desired: "PAUSED", version: 0, unknown: true, enabled: [], command: null };
    expect(decodeConnectorRuntimeView(initial, { ...expected, minimumVersion: 0 })).toEqual(initial);
  });

  it("checks approved streams before intake but allows a drain after access is removed", () => {
    const revoked = { ...expected, approvedStreams: [] };
    expect(decodeConnectorRuntimeView(running, revoked)).toBeNull();
    const stop = { ...running, desired: "PAUSED", command: { ...running.command, action: "PAUSE" } };
    expect(decodeConnectorRuntimeView(stop, revoked)).toEqual(stop);
  });

  it("is unaffected by later input mutation", () => {
    const input = structuredClone(running);
    const decoded = decodeConnectorRuntimeView(input, expected);
    Object.assign(input.command, { action: "PAUSE" });
    Object.assign(input.enabled, { 0: "INVENTORY" });
    expect(decoded).toEqual(running);
  });

  it.each([
    ["other approval", { fingerprint: "a".repeat(64) }],
    ["stale generation", { generation: 0 }],
    ["regressed version", { version: 2, command: null }],
    ["unapproved stream", { enabled: ["ORDERS", "PAYMENTS"] }],
    ["unknown stream", { enabled: ["CUSTOMERS"] }],
    ["duplicate stream", { enabled: ["ORDERS", "ORDERS"] }],
    ["empty intake", { enabled: [] }],
    ["unresolved effects", { unknown: true, command: null }],
    ["pause while running", { command: { ...running.command, action: "PAUSE" } }],
    ["recovery without uncertainty", { desired: "PAUSED", command: { ...running.command, action: "RECOVER" } }],
    ["mismatched command version", { command: { ...running.command, version: 4 } }],
    ["malformed request ID", { command: { ...running.command, requestId: "x" } }],
    ["future action", { command: { ...running.command, action: "RESTART" } }],
    ["extra payload", { command: { ...running.command, detail: "unexpected" } }],
    ["manager-only fields", { connected: true }],
  ])("rejects %s", (_label, patch) => {
    expect(decodeConnectorRuntimeView({ ...running, ...patch }, expected)).toBeNull();
  });
});
