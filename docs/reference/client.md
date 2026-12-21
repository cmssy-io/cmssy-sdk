---
title: Delivery client and site adapters
description: Query a workspace, generate model types and render routes with cmssy SDK v20.
---

# Delivery client and site adapters

Use `createClient` for data in any JavaScript runtime. Use `createSite` when the
framework also needs to resolve routes, render blocks and handle preview.
Existing [page factories](../wiring.md) still work.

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

## Generate types for a catalog

Run [`cmssy types`](../cli.md#cmssy-types-cmssycli) with `CMSSY_ORG_SLUG` and
`CMSSY_WORKSPACE_SLUG` set. Add `--include-pages` for page schemas. This needs
a server-side `CMSSY_API_TOKEN` with `PAGE_TYPES_VIEW` in the same workspace.

```bash
npx @cmssy/cli@20.0.0 types --include-pages
npx @cmssy/cli@20.0.0 types --include-pages --check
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

- Record filters use field equality. Select values are checked against the
  configured options. Sort by one field. Localized text, media, objects and
  relations are excluded from generated sort keys. The public schema omits
  the inventory role, so numeric product fields other than the declared price
  are conservatively excluded from generated filters and sorts.
- Record text is resolved for the requested locale. Relations hold IDs unless
  populated. A populated single relation can be `null` and translated fields
  on related records can still be language maps. Page custom fields can also
  contain language maps.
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
parent or type advance by offset, so `nextCursor` can be `null` while
`hasMore` is true. Use at most 50 items for page, model or product lists and
100 for published summaries. For route-set verification while prerendering,
keep [`fetchAllCmssyPageSummaries`](delivery-api.md#published-pages) with
`verifyRoutes: true`.

## Load a product and add it to a cart

```ts
import { createClient, type FetchLike } from "@cmssy/core";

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

export function addToCart(fetchForShopper: FetchLike, recordId: string) {
  const buyer = shop.with({ fetch: fetchForShopper, channel: "retail" });
  return buyer.commerce.cart.addItem({ recordId, quantity: 1 });
}
```

Create the shopper transport per request. Your app supplies the session cookie
and returns upstream `Set-Cookie` headers to that shopper. The SDK keeps no
cart session. Read the current cart with `cart.get()`, change a line with
`cart.updateItem(itemId, { quantity })` or remove it with `cart.removeItem(itemId)`.
Call `cart.checkout({ customerEmail, expectedTotal })` on explicit confirmation,
using the displayed `totalGross` as `expectedTotal`.

Use `products.variants(id)` for up to five detailed variants per request.
`commerce.prices.public({ channel, items })` accepts up to 50 items.
`commerce.prices.buyer({ accessToken, items })` accepts up to 100 and needs the
[member's token](../auth/member-auth.md). Each item has `recordId` and an
optional `variantKey`. Keep withheld prices distinct from zero.

## Preview, failures and custom operations

On the server, after validating preview access, derive a client with
`cms.with({ preview: true, draftSecret, locale })`. Draft page reads require
a path. `pages.getById` and `pages.published` reject preview. Keep secrets
out of browser code and never share preview responses with public requests.

```ts
import { createClient, isCmssyError, typedOperation } from "@cmssy/core";

const cms = createClient({ org: "studio", workspaceSlug: "journal" });
const idQuery = typedOperation<
  { public: { page: { get: { id: string } | null } } },
  { workspaceSlug: string; slug: string }
>(`query PageId($workspaceSlug: String!, $slug: String!) {
  public { page { get(workspaceSlug: $workspaceSlug, slug: $slug) { id } } }
}`);

export async function pageId(slug: string) {
  try {
    const result = await cms.graphql.query(idQuery, { workspaceSlug: "journal", slug });
    return result.public.page.get?.id ?? null;
  } catch (error) {
    if (isCmssyError(error, "RATE_LIMITED")) console.warn(error.retryAfterMs);
    throw error;
  }
}
```

`graphql.query` and `graphql.mutate` accept generated typed documents too.
The client fills a declared `$workspaceId`. Supply other operation variables
such as `workspaceSlug`, `locale` and `previewSecret` explicitly. Reads default
to interactive retries. Use `retry: "build"` for prerendering, `retry: false`
for a single attempt, or pass `signal` and `timeout` in milliseconds. Use
`mutate` for writes. Mutations are sent once. A failed request rejects, so a
missing record and an unavailable backend can have different UI.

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
