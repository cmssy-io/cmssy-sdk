---
title: Commerce API for connectors
description: Connect an ERP, a warehouse or a marketplace to cmssy from your server with @cmssy/core/commerce - products, stock, orders, sales import, shipments and the change feed.
---

# Commerce API for connectors

`@cmssy/core/commerce` calls the commerce API with the token of an integration.
It runs on a server only and refuses to start in a browser. For a shop, use
[`createClient().commerce`](client.md#load-a-product-and-add-it-to-a-cart).

```ts
import { createCommerceApi } from "@cmssy/core/commerce";

const cmssy = createCommerceApi({ token: process.env.CMSSY_INTEGRATION_TOKEN! });

await cmssy.references.bind({
  key: { externalType: "item", externalId: "SHIRT-M" },
  target: { kind: "PRODUCT", id: recordId },
});
for await (const order of cmssy.orders.all({ state: "open" })) console.log(order.id);
```

The token names its workspace, so there is nothing else to configure. Every
type comes from the cmssy schema. Amounts are integers in minor units.

## What it covers

| Group | Methods | Scope |
| --- | --- | --- |
| `references` | `resolve`, `list`, `bind`, `rebind`, `unbind` | `references:read` or `references:write`, plus the read scope of the target |
| `products` | `list`, `all`, `byIds` | `products:read` |
| `stock` | `get`, `list`, `all`, `movements` | `inventory:read` |
| | `setOnHand`, `adjustOnHand` | `inventory:adjust`, while cmssy owns the stock |
| | `sync` | `inventory:sync`, while your system owns the stock |
| `reservations` | `reserve`, `commit`, `release`, `operation` | `inventory:reserve` |
| `stockCommands` | `announce`, `open`, `allOpen`, `report`, `status` | `inventory:confirm` |
| `sales` | `check`, `import`, `result` | `sales:import` |
| `orders` | `get`, `list`, `all` | `orders:read` |
| | `create`, `operation` | `orders:create` |
| `shipments` | `list`, `update` | `shipments:read`, `shipments:write` |
| `changes` | `cursor`, `list`, `pages` | `events:read`, plus the scope of each type |

`list` reads one page of `first` items and returns `nextCursor`. `all` walks the
pages for you and takes `maxItems`. For anything else, pass your own
`typedOperation` to `cmssy.execute`.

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
