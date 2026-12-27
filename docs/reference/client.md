---
title: Delivery client and site adapters
description: Query a workspace, generate model types and render routes with cmssy SDK v20.
---

# Delivery client and site adapters

Use `createClient` for data in any JavaScript runtime. Use `createSite` when the
framework also needs to resolve routes, render blocks and handle preview.
Existing [page factories](../wiring.md) still work.

## A method or your own operation

The SDK is a small toolset. It has no method for every field of the API.

| You want to | Use |
| --- | --- |
| Read pages, layouts, settings, records or a form | a method, such as `cms.pages.get` or `cms.records.list` |
| Follow a protocol: walk a list, wait for stock, check that an order can be paid | a method, such as `iterate`, `orders.waitForStock` or `orders.requirePayable` |
| Build a cart, a checkout, order pages or a member account | [your own operation](#write-your-own-operations) |
| Read other fields than a method returns | your own operation |

A method exists where it gives you something that a query with generated types
cannot: rules to follow between requests, or types that the schema does not
have, such as your models from `cmssy types`.

## Read a blog

The organization and workspace slugs identify the delivery endpoint. Public
reads only need these two values. Replace the example slugs with your own.

```ts
import { createClient } from "@cmssy/core";

export const cms = createClient({ org: "studio", workspaceSlug: "journal" });

export async function latestPosts(locale: string) {
  const page = await cms.with({ locale }).pages.list({
    parent: "/blog",
    sort: { publishedAt: "desc" },
    limit: 9,
  });

  return page.items.map(({ fullSlug, displayName, seoDescription }) => ({
    href: fullSlug,
    title: displayName,
    description: seoDescription,
  }));
}
```

`with` creates a new client. A French request cannot change the base client's
locale. Page lists return localized titles and descriptions, the original
`customFields` entries and a `fields` object keyed by field name.

- `pages.get("/blog/post")` reads the page and its blocks. `pages.getById(id)`
  reads a published page, for example the site's configured 404 page.
- `layouts.get("/")` returns the layout regions for the root page.
- `site.settings()` reads workspace settings. `site.locales()` falls back to
  English if the workspace supplies no default. Use settings directly when
  missing configuration must stop a build.
- `forms.get(formId)` reads a definition. `forms.submit(formId, values)`
  returns the submission result, including `success` and `message`.

## Write your own operations

You select the fields, codegen types them, and the client sends them. This is
the main path for a cart, orders and a member account.

Keep each operation in a file:

```graphql
# graphql/mutation/add-to-cart.graphql
mutation AddToCart($channel: String, $recordId: ID!, $quantity: Int!) {
  cart {
    addItem(
      input: { channel: $channel, recordId: $recordId, quantity: $quantity }
    ) {
      id
      itemCount
      totalGross
      currency
    }
  }
}
```

```graphql
# graphql/query/cart.graphql
query Cart($channel: String) {
  cart {
    get(channel: $channel) {
      id
      itemCount
      totalGross
      currency
    }
  }
}
```

Generate types from the schema of your workspace's delivery route. It holds only
what a storefront may call, so an admin operation fails here and not in
production.

```ts
// codegen.ts
import type { CodegenConfig } from "@graphql-codegen/cli";

const { CMSSY_ORG_SLUG, CMSSY_WORKSPACE_SLUG } = process.env;

const config: CodegenConfig = {
  schema: `https://api.cmssy.io/public/${CMSSY_ORG_SLUG}/${CMSSY_WORKSPACE_SLUG}/graphql`,
  documents: ["graphql/**/*.graphql"],
  generates: {
    "graphql/generated/": {
      preset: "client",
      config: { documentMode: "string" },
    },
  },
};

export default config;
```

Derive a client for the shopper and run the documents on it:

```ts
// services/cart.ts
import { createClient } from "@cmssy/core";
import { AddToCartDocument, CartDocument } from "../graphql/generated/graphql";

const shop = createClient({
  org: "studio",
  workspaceSlug: "shop",
  channel: "retail",
});

export interface Shopper {
  cartToken: string;
  accessToken?: string;
}

function clientFor({ cartToken, accessToken }: Shopper) {
  return shop.with({
    headers: {
      "x-cart-session": cartToken,
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
    },
  });
}

export async function readCart(shopper: Shopper) {
  const data = await clientFor(shopper).graphql.query(CartDocument);
  return data.cart.get;
}

export async function addToCart(
  shopper: Shopper,
  recordId: string,
  quantity: number,
) {
  const data = await clientFor(shopper).graphql.mutate(AddToCartDocument, {
    recordId,
    quantity,
  });
  return data.cart.addItem;
}
```

- **`with()` returns a new client and sends nothing.** Call it once per request.
  The headers of one shopper never reach another. For a single call, pass
  `{ headers }` after the variables instead.
- **The cart token is yours.** Make one per browser from 32 random bytes in
  base64url and keep it in an `HttpOnly` cookie. The API accepts 40 to 128
  characters from `A-Z`, `a-z`, `0-9`, `_` and `-`.
- **`$channel` comes from the client** when the document declares it and the
  call does not pass one. See
  [sales channels](../auth/member-auth.md#sales-channels).
- **A document needs no `$workspaceId`.** The route names the workspace. The
  client still fills a declared one, at the cost of a request that looks the id
  up. In development it warns once per operation that the variable can be
  removed, except for the operations the SDK ships. v21 stops filling it. See
  [Leaving in v21](./support.md#leaving-in-v21).
- **`query` is retried, `mutate` is sent once.** Use `retry: "build"` for
  prerendering, `retry: false` for a single attempt, or pass `signal` and
  `timeout` in milliseconds.
- **On a server, forward the visitor's address.** Otherwise all your visitors
  share one rate limit. See [the gateway](sdk-api.md#gateway).

[next-storefront](https://github.com/cmssy-io/examples/tree/main/next-storefront)
runs its whole cart, checkout and member account this way: the documents are in
`graphql/`, the calls in `services/`.

### Without codegen

`typedOperation` marks a string with what it sends and what it returns:

```ts
import { createClient, typedOperation } from "@cmssy/core";

const cms = createClient({ org: "studio", workspaceSlug: "journal" });
const idQuery = typedOperation<
  { public: { page: { get: { id: string } | null } } },
  { workspaceSlug: string; slug: string }
>(`query PageId($workspaceSlug: String!, $slug: String!) {
  public { page { get(workspaceSlug: $workspaceSlug, slug: $slug) { id } } }
}`);

export async function pageId(slug: string) {
  const result = await cms.graphql.query(idQuery, { workspaceSlug: "journal", slug });
  return result.public.page.get?.id ?? null;
}
```

Nothing checks these types against the schema. Pass variables such as
`workspaceSlug`, `locale` and `previewSecret` yourself.

### When a request fails

A failed request rejects with a `CmssyError`, so a missing record and an API that
does not answer can look different on your page.

```ts
import { CmssyGraphqlError, isCmssyError } from "@cmssy/core";

const WRITTEN_FOR_CUSTOMERS = [
  "BAD_USER_INPUT",
  "CONFLICT",
  "NOT_FOUND",
  "NOT_APPLICABLE",
  "LIMIT_EXCEEDED",
  "SHIPPING_METHOD_UNAVAILABLE",
  "NO_SHIPPING_TO_ADDRESS",
];

export function refusalText(error: unknown): string | null {
  if (!isCmssyError(error) || error.retryable) return null;
  const refusal = error.cause;
  if (!(refusal instanceof CmssyGraphqlError)) return null;
  const readable = refusal.errors.every(({ extensions }) =>
    WRITTEN_FOR_CUSTOMERS.includes(extensions?.code ?? ""),
  );
  if (!readable) return null;
  return refusal.errors.map(({ message }) => message).join(" ");
}
```

- **Never show `error.message` to a customer.** It is written for your log:
  `cmssy: request error - Product not found`. `refusalText` returns the API's own
  sentence, or `null` when your page needs a text of its own. One response can
  carry several errors and `error.code` is the code of the first, so check them
  all, and against the codes you want to show rather than the ones you do not.
- **`RATE_LIMITED` is also the answer to too many sign-in attempts.** Catch it in
  the sign-in form. `error.retryAfterMs` is set when the API says how long to wait.
- **After a `TIMEOUT` or a `NETWORK_ERROR`, a mutation may still have run.** Read
  the cart again before you repeat it. Only retry checkout with the original purchase key.

## Generate types for a catalog

Run [`cmssy types`](../cli.md#cmssy-types-cmssycli) with `CMSSY_ORG_SLUG` and
`CMSSY_WORKSPACE_SLUG` set. Add `--include-pages` for page schemas. This needs
a server-side `CMSSY_API_TOKEN` with `PAGE_TYPES_VIEW` in the same workspace.

```bash
npx @cmssy/cli@20.10.0 types --include-pages
npx @cmssy/cli@20.10.0 types --include-pages --check
```

This example assumes a `product` model with a `slug`, translated `title`,
numeric `price` and a single `category` relation. The `case-study` page type
has a boolean `featured` field. Substitute your workspace's names.

```ts
import { createClient } from "@cmssy/core";
import type { Models, PageTypes } from "./cmssy/models";

const shop = createClient<Models, PageTypes>({
  org: "studio",
  workspaceSlug: "shop",
});

export async function productCard(slug: string, locale: string) {
  const product = await shop.records.findOne("product", {
    locale,
    filter: { slug },
    populate: ["category"],
  });
  if (!product) return null;
  return { title: product.data.title, category: product.data.category?.id };
}

export async function featuredWork() {
  const result = await shop.pages.list({
    type: "case-study",
    filter: { featured: true },
    sort: { publishedAt: "desc" },
  });
  return result.items.map(page => page.fullSlug);
}
```

`createClient<Models>` is enough for records. Without a schema, slugs are
strings and individual data fields are `unknown`. Type generation checks calls
at compile time. It does not validate JSON at runtime.

- Run `cmssy types` after changing delivery permissions. Generated filters
  and single-field sorts use the public schema's independent `filterable`
  and `sortable` flags. An older backend gets conservative types and a CLI
  warning. A product's inventory field can differ from other numeric fields.
- Without `populate`, relations are IDs. A populated single relation may be
  `null`. By default, the root record uses the requested locale and related
  records keep their stored translations. For a product card use
  `{ locale: "pl", translations: "localized", populate: ["category"] }` to
  resolve both levels with the workspace fallback. For a translation audit,
  `shop.records.get("product", id, { translations: "raw" })` preserves
  language maps with missing and empty entries. Older scalar values may
  still be strings or null. Page custom fields keep their own format.
- `records.get(model, id)` checks that the returned ID belongs to that model.
  Use `findOne` for a field lookup. Both return `null` for a missing match.

## Page through results

```ts
import { createClient } from "@cmssy/core";

const cms = createClient({ org: "studio", workspaceSlug: "journal" });
const first = await cms.pages.published({ limit: 100 });
const second = await first.next(); // null at the end

for await (const post of cms.pages.iterate({ parent: "/blog", limit: 25 })) {
  console.log(post.fullSlug);
}
```

Use `next()` in memory. Return serializable items and paging data across a
server boundary. Published summaries and records support cursors. Lists by
parent or type accept `pagination: "cursor"` and resume with `after`.
They default to offset for existing apps, so `nextCursor` can be `null` while
`hasMore` is true. Use at most 50 items for page, model or product lists and
100 for published summaries. For route-set verification while prerendering,
keep [`fetchAllCmssyPageSummaries`](delivery-api.md#published-pages) with
`verifyRoutes: true`.

### Bound an iteration

`limit` is the maximum size of a single response. `maxItems` is an optional
positive safe integer for the whole iteration. With full batches the following
read requests 50, 50 and 20 items. An early `break` avoids further requests.
An empty result ends the loop. The server's `total` can change during the read.

```ts
for await (const product of shop.records.iterate("product", {
  limit: 50,
  maxItems: 120,
  sort: { createdAt: "asc" },
})) {
  console.log(product.id);
}
```

The same budget works on `shop.commerce.products.iterate({ modelSlug: "product",
maxItems: 120 })` and `shop.pages.iterate({ parent: "/blog", pagination: "cursor",
maxItems: 120 })`. Leaving it out follows the list to its end. For a complete
export, stage the output until the read finishes. If you impose a hard cap on
an export, use `list()` and `next()` and reject remaining `hasMore` before
publishing. For [sitemaps](delivery-api.md#published-pages) use the complete
read helper. A capped iterator can end successfully with more items available.

### Show one shop page

On a product model configured for the cart, request the visible page once.
Keep the page and filters in the URL. Reset the page to 1 after a filter,
language, channel or sort change.

```ts
export async function categoryPage(categoryId: string, page: number, q: string) {
  const size = 20;
  const result = await shop.commerce.products.catalog({
    modelSlug: "product",
    locale: "pl",
    scope: { field: "category", values: [categoryId] },
    search: q,
    sort: "price",
    limit: size,
    offset: (page - 1) * size,
  });
  return {
    items: result.items.map(({ record, price }) => ({
      id: record.id,
      title: record.data.title,
      amount: price?.price ?? null,
    })),
    currency: result.currency,
    total: result.total,
    hasMore: result.hasMore,
    nextChangeAt: result.nextChangeAt,
    serverTime: result.serverTime,
  };
}
```

This example uses anonymous catalogue prices in minor units. For a configured
`channel` or a signed-in buyer (`accessToken`), display
`price?.priceAmount[result.displayMode]`. A withheld price is `null`.
Keep member and preview results private. A scheduled price change sets an
upper bound on cache lifetime. Subtract `serverTime` from
`Date.parse(nextChangeAt)` and account for time spent fetching the result.

The default order is `title`. Use `price` or `-price` for ascending or descending
prices. Search matches title, SKU and supplied labels. A `scope` restricts the
whole listing. A `facet` such as `{ field: "brand", values: [brandId],
labels: { [brandId]: "SKF" } }` also returns counts for alternative values.
Both fields must be readable single relations, with at most 250 IDs or labels.
Use `stockStates` with `in`, `low` or `out` and inclusive `priceMin` /
`priceMax` in minor units. Each group in `facets` excludes its own filter.

`catalog()` returns 20 items by default, at most 50. Its `next()` uses
offsets. A request past offset 10,000 fails with `PAGINATION_ERROR`. Ask the
shopper to narrow the results. For a background job walking records in a
stable order, use a [scalar cursor](delivery-api.md#custom-selections).

## Navigation and form errors

```ts
const sections = await cms.pages.tree({
  parent: "/docs", locale: "pl", depth: 2, maxNodes: 200,
});
const links = sections.map(section => ({
  href: section.fullSlug,
  label: section.displayName,
  children: section.children,
}));

const form = await cms.forms.get({ slug: "contact" });
if (form) {
  const result = await cms.forms.submit(form.id, { email: "" });
  if (!result.success) {
    for (const error of result.fieldErrors) {
      console.log(error.fieldId, error.name, error.code, error.message);
    }
    // Keep result.message for failures that belong to the form as a whole.
  }
}
```

`tree` follows cursors in editorial order. Depth defaults to one level
(maximum eight). `limit` caps each parent's children. The overall bound
defaults to 200 nodes and cannot exceed 1000. Exceeding it raises
`PAGINATION_ERROR`. For an older backend, select `pagination: "offset"`.
Use `section.translations` for the stored title and SEO translations.

A string always identifies a form by ID. Passing `{ slug: "contact" }` to
`submit` resolves the published ID first and throws `NOT_FOUND` if missing.
Pass the ID directly when rendering already loaded the form. Submissions
are never retried automatically.

## Load a product and add it to a cart

```ts
import { createClient } from "@cmssy/core";

const shop = createClient({ org: "studio", workspaceSlug: "shop" });

export async function productBySlug(slug: string, locale: string) {
  const result = await shop.commerce.products.list({
    modelSlug: "product",
    filter: { slug },
    locale,
    limit: 1,
    retry: false,
    timeout: 3000,
  });
  return result.items[0] ?? null;
}

export function addToCart(cartToken: string, recordId: string) {
  const buyer = shop.with({
    channel: "retail",
    headers: { "x-cart-session": cartToken },
  });
  return buyer.commerce.cart.addItem({ recordId, quantity: 1 });
}
```

`commerce.cart` covers a small cart with a fixed set of fields. Discount codes,
shipping, the merge at sign-in and any other field need
[your own operations](#write-your-own-operations). With the same cart token and
channel both work on one cart, so you can mix them.

Read the current cart with `cart.get()`, change a line with
`cart.updateItem(itemId, { quantity })` or remove it with `cart.removeItem(itemId)`.
For a quantity selector, call
`cart.quote({ recordId, quantity: 5, variantSelections, currency: "PLN" })`
on the same per-request client. Currency is an optional assertion. This
read uses the active channel and shopper without opening a cart or reserving
stock. `unitPrice` and `subtotal` are in minor units. `tierMinQty` identifies
the quantity break. Check `pricesIncludeTax` before labeling the estimate.
Cart discounts, shipping and checkout adjustments are separate.

Call `cart.checkout({ customerEmail, expectedTotal })` on explicit confirmation,
using the displayed `totalGross` as `expectedTotal`.

### Recover a lost checkout response

On servers that support `CheckoutInput.idempotencyKey`, generate a random UUID
once when the buyer confirms. Keep it with the original input across retries.

```ts
const purchase = { customerEmail, expectedTotal, idempotencyKey: crypto.randomUUID() };
const submit = () => shopper.commerce.cart.checkout(purchase);
const order = await submit();
```

If the response is lost, call `submit()` with the saved purchase in the same
workspace, channel and active guest session or member account. The SDK sends
one request per call. If checkout succeeded, the same order and its valid
token come back even after a new cart is opened. Otherwise the request can
place an order. Preserve `acceptsPendingReservation: true` if originally set.
A changed input or expired access can return `CONFLICT`. Check the original
purchase before issuing another key. Never retry an unkeyed checkout blindly.

Use `products.variants(id)` for up to five detailed variants per request.
`commerce.prices.public({ channel, items })` accepts up to 50 items.
`commerce.prices.buyer({ accessToken, items })` accepts up to 100 and needs the
[member's token](../auth/member-auth.md). Each item has `recordId` and an
optional `variantKey`. Keep withheld prices distinct from zero.

### Sell stock that another system owns

When an ERP owns the stock, an order can exist before its units are confirmed.
Checkout refuses with `CONFLICT` until your shop says that it can show this:

```ts
const order = await shopper.commerce.cart.checkout({
  customerEmail,
  expectedTotal,
  acceptsPendingReservation: true,
});
const access = { orderId: order.id, accessToken: order.accessToken! };
```

The order comes back at once. Keep `access` in an `HttpOnly` cookie, so a
refresh reads the order. Use the order id and token to check stock after checkout.

```ts
const current = await shopper.commerce.orders.waitForStock(access, { signal });
```

`waitForStock` looks for up to 30 seconds, as often as the server asks, and
returns the last state. The limit, `maxWaitMs`, covers the requests too. When not
even the first one has an answer by then, it throws `TIMEOUT`. That says nothing
about the order, so do not check out again: read it later. After a refresh,
`orders.get(access)` does the same with one read.

| `reservation.status` | Show |
| --- | --- |
| null | The order as usual. cmssy owns this stock |
| `PENDING_RESERVATION` | "We are confirming your order" |
| `UNKNOWN` | The same, and that it takes longer than usual. This is not a refusal |
| `HELD` | The payment while `payment.allowed` is true, otherwise "We have your order". Read the order again at `reservation.expiresAt` |
| `REJECTED` | Sold out. The order will not be delivered |
| `EXPIRED`, `CANCELED` | The order ended |

Look again after `reservation.pollAfterSeconds`. Null means that the status is
final for now. Treat a status you do not know as one that waits.

Open a payment only after a fresh yes from the server:

```ts
const payable = await shopper.commerce.orders.requirePayable(access);
await startPayment(payable.id, payable.total, payable.currency);
```

It throws `PAYMENT_NOT_ALLOWED` with the server's `reason` otherwise. Do not
decide it from `HELD` or from a state you read earlier. Shops whose stock is in
cmssy need none of this, and their checkout does not change.

## Preview

On the server, after validating preview access, derive a client with
`cms.with({ preview: true, draftSecret, locale })`. Use `pages.get(path)` or
`pages.getById(id)` for a draft. `pages.published` rejects preview. Keep secrets
out of browser code and never share preview responses with public requests.

## Use a site adapter

In a Next.js project initialized with `cmssy init`, the generated config,
view registry and lazy editor components can also drive `createSite`.

```ts
// cmssy/site.ts
import { createSite } from "@cmssy/next/server";
import { cmssy } from "../cmssy.config";
import { blocks } from "./blocks";
import { CmssyEditor } from "./editor";
import { EditableLayout } from "./editable-layout";

export const site = createSite({
  ...cmssy,
  blocks,
  editor: CmssyEditor,
  layoutEditor: EditableLayout,
  loaders: {
    async latestPosts({ cms }) {
      const result = await cms.pages.list({ parent: "/blog", limit: 3 });
      return result.items;
    },
  },
});
```

Loader keys match registered block types. The `cms` passed to a loader carries
the current locale and preview state. Return serializable data. Wire
`site.blockData` to POST at `/api/cmssy/block-data` for editor refreshes.

| Adapter | Entry points |
| --- | --- |
| `@cmssy/next/server` | `site.Page` renders the header, main content and footer. `site.EditPage` handles the editor route. `site.generateMetadata` supplies published metadata. `site.forRequest(params)` reads Draft Mode. |
| `@cmssy/react` | `site.resolve({ path, locale })` returns a route or `null`. Render `<route.Region name="header" />` and `<route.Content />`. `site.load` returns the underlying data. |
| `@cmssy/astro` | `site.resolve(Astro)` accepts the Astro context. `site.forRequest(Astro)` returns the scoped client. Keep edit routes server-rendered. |
| `@cmssy/remix` | Export `site.loader` and `site.headers` from the route. Create the view with `createSitePage({ blocks })`. Keep configuration and loaders in a server module. |

Check your existing layout before switching to `site.Page`. A layout that
already renders the header and footer would display them twice. Keep
[manual wiring](../wiring.md) for a custom shell, static params or custom SEO.
`site.client` is the base client. Request-specific reads use `site.forRequest`.
