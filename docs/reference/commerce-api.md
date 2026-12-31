---
title: Commerce API for connectors
description: Connect an ERP, a warehouse or a marketplace to cmssy from your server with @cmssy/core/commerce - products, stock, orders, sales import, shipments and the change feed.
---

# Commerce API for connectors

`@cmssy/core/commerce` calls the commerce API with the token of an integration.
It runs on a server only and refuses to start in a browser. For a shop, use
[`createClient`](client.md#write-your-own-operations).

```ts
import { createCommerceApi } from "@cmssy/core/commerce";

const cmssy = createCommerceApi({ token: process.env.CMSSY_INTEGRATION_TOKEN! });

await cmssy.references.bind({
  key: { externalType: "item", externalId: "SHIRT-M" },
  target: { kind: "PRODUCT", id: recordId },
});
for await (const order of cmssy.orders.all({ state: "open" })) console.log(order.id);
```

The token names its workspace. GraphQL operations use generated types.
The SDK also describes the versioned JSON contracts below. Amounts are
integers in minor units.

## What it covers

| Group | Methods | Scope |
| --- | --- | --- |
| `references` | `resolve`, `list`, `bind`, `rebind`, `unbind` | `references:read` or `references:write`, plus the read scope of the target |
| `products` | `list`, `all`, `byIds` | `products:read` |
| `stock` | `get`, `list`, `all`, `movements` | `inventory:read` |
| | `setOnHand`, `adjustOnHand` | `inventory:adjust`, while cmssy owns the stock |
| | `sync` | `inventory:sync`, while your system owns the stock |
| `reservations` | `reserve`, `commit`, `release`, `operation` | `inventory:reserve` |
| `stockCommands` | `announce`, `open`, `allOpen`, `recoveries`, `claim`, `report`, `status` | `inventory:confirm` |
| `sales` | `check`, `import`, `result` | `sales:import` |
| `listings` | `effectiveCapabilities` | `listings:read` or `listings:schema` |
| | `announceCapabilities`, `schemaRequests`, `reportCategories`, `reportSchema` | `listings:schema` |
| | `content` | `catalog:content` |
| | `submitImportPage` | `listings:import` |
| | `openCommands`, `command`, `claimCommand`, `reportCommand`, `observeStock` | `listings:commands` |
| `orders` | `get`, `list`, `all` | `orders:read` |
| | `create`, `operation` | `orders:create` |
| `shipments` | `list`, `update` | `shipments:read`, `shipments:write` |
| `changes` | `cursor`, `list`, `pages` | `events:read`, plus the scope of each type |

`list` reads one page of `first` items and returns `nextCursor`. `all` walks the
pages for you and takes `maxItems`. For anything else, pass your own
`typedOperation` to `cmssy.execute`.

## Connector runtime v1 (preview)

Check your server schema before opting in. It must expose `integration.runtimeGeneration`
and the `claimRuntime`, `pollRuntime` and `reportRuntime` mutations under `integration`.
The SDK's bundled schema currently lacks those fields. Updating the SDK alone
does not enable the server operations. Keep the existing key-only flow until
the server supports all four.

A key-only client can keep using its existing operations. For lifecycle
control, approve a [manifest](https://github.com/cmssy-io/connectors/tree/main/manifest)
and a binding with explicit streams. Grant `connector:runtime` to both the
integration and its worker key, plus the minimum scopes for each stream.
Keep operator credentials out of the worker.

Use `satisfies CmssyConnectorManifest` for literals. Validate external JSON
with the manifest validator before use. After claiming the session, decode
each **worker** reply against your own approval and session state.

```ts
import {
  decodeConnectorRuntimeView,
  type CmssyRuntimePoll,
  type CmssyConnectorStream,
} from "@cmssy/core/commerce";

function checkReply(
  reply: unknown,
  session: CmssyRuntimePoll,
  lastVersion: number,
  approvedStreams: readonly CmssyConnectorStream[],
) {
  const view = decodeConnectorRuntimeView(reply, {
    fingerprint: session.fingerprint,
    generation: session.generation,
    minimumVersion: lastVersion,
    approvedStreams,
  });
  if (!view) throw new Error("Stop this worker session");
  return view;
}
```

The decoder checks one snapshot. The [reference worker](https://github.com/cmssy-io/connectors/tree/main/runtime)
(Node 22.12+) checks transitions, lease deadlines and command acknowledgements.
Stop on a lost response. A paused worker can drain after stream access is
removed. `unknown: true` blocks new effects even after a recovery request.
Only the [server verifier](https://github.com/cmssy-io/connectors/blob/main/channel-connector/WITHDRAWAL.md)
can confirm a withdrawal. The adapter cannot release units by returning zero.

## When a write gets no answer

Reads are repeated after a 429 or a 503 that asks to wait a second at most.
In a job that can wait, pass `retry: "build"` and a longer `timeout`.
**A write is sent once.** When its answer is lost, only you can tell what to do
next:

```ts
import { isOutcomeUnknown } from "@cmssy/core/commerce";

const input = { idempotencyKey: `sale-${saleId}`, customerEmail, items };
try {
  await cmssy.orders.create(input);
} catch (error) {
  if (!isOutcomeUnknown(error)) throw error;
  await saveForRetry(input);
}
```

Repeat it later with the same key and the same input: cmssy returns the first
result. `orders.operation(key)` and `reservations.operation(...)` return what a
finished write did. Null is not a "no": the write may still be running, so
repeat it with the same key. Save the key before the first attempt. A new key
could do the write twice.

Errors are `CmssyError` with a `code`, and a more precise `reason` when the API
gives one. `isCmssyError(error, "CONFLICT")` checks the code. A
request ends after 30 seconds unless you set `timeout`.

## Run listing commands

Preview only. Check availability on your target API. A listing worker needs
`listings:commands` and also `catalog:content` to claim PUBLISH and UPDATE_CONTENT.
This example handles stock only. Page through the queue even when a page holds
only unresolved commands. Restart at the beginning on each poll.

`listings` is for the connector assigned to a sales account. Each method takes
the arguments of its GraphQL field as one object and returns that field.

```ts
let after: string | null = null;
do {
  const page = await cmssy.listings.openCommands({ accountId, after });
  after = page.nextCursor;
  for (const command of page.items) {
    if (command.status !== "PENDING" || command.operation !== "UPDATE_STOCK" ||
        command.contractVersion !== 3 ||
        (command.retryAfter && Date.parse(command.retryAfter) > Date.now())) continue;
    const fence = {
      accountId,
      commandId: command.commandId,
      assignmentRevision: command.assignmentRevision,
      listingRevision: command.listingRevision,
      contractVersion: command.contractVersion,
    };
    const { leaseToken, payload } = await cmssy.listings.claimCommand(fence);
    if (!payload.usable || payload.operation !== "UPDATE_STOCK") {
      await cmssy.listings.reportCommand({
        ...fence, leaseToken, outcome: "REJECTED", errorCode: "UNSUPPORTED",
      });
      continue;
    }
    // Your durable adapter records the intent first, checks sourceVersion
    // and returns a fresh reading. An uncertain effect needs reconciliation.
    const observedStock = await setQuantityOnce(fence, payload.offer, payload.stock);
    await cmssy.listings.reportCommand({
      ...fence, leaseToken, outcome: "SUCCEEDED", ...payload.offer, observedStock,
    });
  }
} while (after);
```

`claimCommand` checks the payload against the operation and the contract
version of the command. A payload of an operation or a version this SDK does
not know, or with a key added or missing, comes back as `usable: false` with a
`reason` and nothing to act on. The lease is still yours, so report the command.
`decodeListingCommandPayload` does the same check on a payload you stored.

On older servers omit `soldAtPrecision`, `offer` and `offerSource` entirely.
On a listings server a sale document needs accurate `soldAtPrecision` (`MILLISECOND` or `SECOND`)
for historical attribution. Use `UNKNOWN` when the timestamp is unreliable.
A sale line may name its `offer`, and `sales.import` and `sales.result` read
`lines[].offerSource.status` with `offerSource: true`. Both need a server with
listings. Without them the requests are the same as before.

## Follow changes

```ts
import { isCmssyError } from "@cmssy/core/commerce";

async function catchUp() {
  const cursor = await db.cursor();
  if (!cursor) return rebuild();
  try {
    for await (const page of cmssy.changes.pages({ after: cursor })) {
      // One transaction, so a crash never skips a page.
      await db.apply(page.items, page.nextCursor);
    }
  } catch (error) {
    if (!isCmssyError(error, "RESYNC_REQUIRED")) throw error;
    await rebuild();
  }
}
```

In `rebuild`, take `changes.cursor()` first and read your data second. What
changes in between is then read twice instead of being missed. The cursor is
null while cmssy prepares the feed: try again in a minute.

Skip a change whose `version` is not above the last one you applied to the same
`type`, `objectId` and `variantId`. The `orderId` of a stock movement is null
without `orders:read`.

Ship an order only while its `fulfillmentBlock` is null.

## Take stock commands

A system that owns the stock gets each command as a webhook. Pass the raw body:

```ts
import { verifyStockCommand } from "@cmssy/core/commerce";

const command = await verifyStockCommand({
  body: await request.text(),
  signatureHeader: request.headers.get("x-cmssy-signature"),
  secret: process.env.CMSSY_WEBHOOK_SECRET!,
});
if (command) await saveOnce(command.key, command);
```

It throws `CmssyWebhookError` for a wrong signature and returns null for another
event. Answer 200 once the command is saved, then send the result with
`stockCommands.report`. The
[connector example](https://github.com/cmssy-io/examples/tree/main/commerce-connector)
is a complete one, over plain HTTP and over this client.

### Recover a paid order after its COMMIT endpoint was deleted

Requires a server with commit recovery support. Existing open and report calls
do not request the new fields. Use an integration with `inventory:confirm`.

On the first successful RESERVE report, include the optional `holdReference`
from the ERP. Cmssy retains a fingerprint and checks it on recovery. Legacy
orders without that fingerprint require independent manual verification.
Do not use the command key or the attempt ID as the ERP reference.

1. Check the original ERP reservation and its durable command log. Ask an
   administrator to authorize the unsent COMMIT using the ERP hold reference.
   A token or a matching URL alone cannot establish continuity of the ERP data.
2. Page through `stockCommands.recoveries({ first, after })` using nextCursor.
   Select the PENDING COMMIT with a recoveryId. Check the integration, epoch,
   attempt, lines and live hold in the original ERP independently.
3. Call `stockCommands.claim({ orderId, poolId, key, recoveryId, holdReference, confirmDeduplication: true })`
   once. Only a successful claim permits execution. Under the original key,
   atomically recheck hold expiry and ownership, apply the stock change once
   and persist its result in the ERP. An existing result wins.
4. Send that result with `stockCommands.report`. If an answer was lost, look
   up the original key in the ERP and repeat only the confirmed report.
   UNKNOWN or a missing key never authorizes another stock change. If the
   original ledger cannot be verified, stop and reconcile manually.
