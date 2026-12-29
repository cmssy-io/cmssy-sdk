# Changelog

Every entry answers one question: **do I have to do anything?**

A breaking change without a migration note is not a release - it is a trap. Two
consumers shipped a dead editor because 4.0.0 moved the edit path and said so
nowhere.

## 20.11.0

No migration required. Connectors can use `createCommerceApi({ token }).listings` from
`@cmssy/core/commerce` to handle listing commands and report results.
Set `offerSource: true` on sale imports or lookups to see how each line
matched a listing. See [Run listing commands](docs/reference/commerce-api.md#run-listing-commands).

## 20.10.0

No migration required. Next.js sites can opt into `@cmssy/next/image-loader`
to serve responsive images directly from the cmssy CDN. See the
[Next.js setup](packages/next/README.md#responsive-images).

## 20.9.0

Nothing to do. Records, relations and forms you read outside a page take one
request on a cold start instead of two.

- **The SDK no longer looks the workspace id up for its own reads.** Records,
  relations, forms, prices, a page and `cmssy types` send no `workspaceId`: the
  delivery route names the workspace. `context.workspace` in a block loader is
  what it was.
- `workspaceId` is optional in `getBuyerPrices`, `getBuyerCatalogPrices`,
  `getPublicPrices` and `getPublicCatalogPrices`. Leave it out, and drop the
  lookup you did only to pass it.
- `resolveWorkspaceId()` and the `workspaceId` options are deprecated and leave
  in v21, no earlier than 2027-06-21. A document of yours that declares
  `$workspaceId` still gets it until then. The list is in
  [Leaving in v21](docs/reference/support.md#leaving-in-v21).

## 20.8.1

Nothing to do, unless you call `orders.waitForStock` with a short `maxWaitMs`.

- `maxWaitMs` of `orders.waitForStock` now covers the requests, not only the
  pauses between them. A slow answer could hold the call long after the limit.
  At the limit the open request is cancelled and you get the last state, as
  before.
- When even the first request has no answer by then, there is no state to return
  and the call throws `TIMEOUT`. **Check a `maxWaitMs` shorter than one request**,
  such as `0`: use `orders.get(access)` for a single look.
- Aborting your own `signal` ends the call at once, also when a custom `fetch`
  does not listen to it.

## 20.8.0

Nothing to do, unless your shop sells in a currency without two decimals.

- `@cmssy/core` exports `currencyFractionDigits`, `fromMinorUnits` and
  `toMinorUnits`: how many decimals cmssy counts a currency with, and the
  conversion both ways. **Check how your shop formats an amount.** Dividing by 100
  prints ¥1,000 as ¥10. Taking the decimals from `Intl.NumberFormat` prints
  HUF 4,900 as HUF 490,000.
- `cmssy template` says which missing template changes fix code that handles
  money, and what was wrong. See
  [Fixes in code that handles money](docs/cli.md#fixes-in-code-that-handles-money).

## 20.7.0

Nothing to do. `cmssy link` does one more step for a deployed Next.js site.

- `cmssy link --preview-url <deployed origin>` creates the `content.changed`
  webhook for the site's `/api/revalidate` route and writes its signing secret to
  `CMSSY_WEBHOOK_SECRET` in `.env.local`. Set the same value on your host and
  redeploy, and a publish shows up on the next request. See
  [The publish webhook](docs/cli.md#the-publish-webhook).
- A webhook that already exists for that URL is never changed. The token's user
  needs the `WEBHOOKS_MANAGE` permission; without it the link still succeeds.

## 20.6.0

Nothing to do. Blocks see the new types after the next `cmssy types`.

- The file `cmssy types` writes now registers the workspace's models, so
  `fields.relation({ model: "faq-item" })` gives a block records with the model's
  own fields instead of `Record<string, unknown>`. The `typeof` checks on
  `record.data` can go. See
  [Models for data](docs/building-blocks/models-for-data.md#what-the-component-receives).
- After that run, TypeScript reports a relation to a model the workspace does not
  have and a field the model does not have. Such a block was already broken at
  runtime.
- An app that reads two workspaces turns the registration off with
  `cmssy types --no-register`. See [the CLI guide](docs/cli.md#cmssy-types-cmssycli).

## 20.5.1

Nothing to do. No code change: the packages now say how long they are supported.

- A new major comes out at most once every 6 months, and the previous one gets
  critical fixes for 6 months after it. v19 gets them until 2027-06-21, and v21
  is not released before that date.
- A field, argument, input field or enum value of the Delivery API stays for at
  least 6 months after it is marked `@deprecated`. The only exception is a
  security hole.
- Dates, and what counts as a critical fix:
  [Versions and support](docs/reference/support.md).
- `@cmssy/astro` and `@cmssy/remix` now have a README on npm.

## 20.5.0

Nothing to do. Existing calls and commands behave as in 20.4.0.

- New command: `cmssy template` lists the fixes and changes of the storefront
  templates (`next-storefront`, `astro-storefront`, `remix-storefront`) that a
  shop started from one of them does not have, and the files it can take
  without a merge. It works for shops that already exist, changes nothing in
  the project and needs git, but no token. With `--check` it exits with `1` when
  a change is missing, for the shop's CI. See
  [the CLI guide](docs/cli.md#cmssy-template-cmssycli).
- Optional `cart.checkout({ customerEmail, idempotencyKey })` lets you retry a
  lost response with the same input on servers supporting the new field. On
  2026-12-26 `api.cmssy.io` did not serve it yet and refuses a call that sends it.
  Existing calls are unchanged. The SDK never retries checkout automatically.

## 20.4.0

Nothing to do on `api.cmssy.io`. The exported documents and their types,
`createCmssyClient`, the price functions and the CLI behave as in 20.3.1.

- Needs the cmssy API as deployed on 2026-12-25 or later. An older API behind
  your own `apiUrl` still requires `workspaceId` and rejects these requests:
  update it first.
- `createClient` no longer sends the workspace id in the requests of its own
  resource methods: no `workspaceId` variable or cart input field, no
  `x-workspace-id` header, and no site config request to learn the id. The
  delivery route already names the workspace.
- A document of yours that declares `$workspaceId` keeps working through
  `cms.graphql` and `queryScoped`: the client still looks the id up and fills
  it. In `cms.graphql`, remove the variable and its argument to save that
  request. It matters most for clients derived per request with `cms.with(...)`:
  the reads of `cms` no longer look the id up, so each derived client looks it up
  for its own documents. In development the client warns once per operation,
  except for the operations the SDK exports or `cmssy types` writes for you.
- `cms.pages.list`, `cms.pages.iterate` and `cms.pages.tree` read the site's
  default language in the same request as the pages. A changed default language
  shows on the next call. One list with its `next()` windows, one iteration or
  one tree keeps the language of its first response.
- A workspace with no site config is now served by the resource methods of
  `createClient`, with `en` as the fallback language of page titles. 20.3.1
  refused page lists and trees, records, products, prices, the cart, checkout,
  orders and page reads with a dev token with `NOT_FOUND`. A document of yours
  that declares `$workspaceId` is still refused there.

## 20.3.1

Nothing to do.

- When an API token lacks the permissions a CLI command needs, the command says
  so and tells you to create a token with Full access. `cmssy link` used to blame
  the role of the token's user.
- `cmssy link --preview-url` names the permission it really needs,
  `SITE_CONFIG_EDIT`, when the token's user may not change the preview URL.

## 20.3.0

Nothing to do. Existing calls, including `cart.checkout`, send the same requests.
The new calls need the cmssy release that serves the commerce API.

- Connect an ERP, a warehouse or a marketplace from your server with
  [`@cmssy/core/commerce`](docs/reference/commerce-api.md).
- Sell stock that another system owns: opt in with
  `acceptsPendingReservation: true` and follow the order with
  [`commerce.orders`](docs/reference/client.md#sell-stock-that-another-system-owns).
- `CmssyError` has a `reason` when the API gives one.

## 20.2.0

Upgrade the runtime packages and CLI together. Existing v20 calls keep their
defaults. Deploy the delivery schema first if you use `commerce.products.catalog`.
Run `cmssy types --check` to verify your workspace model keys.

- Set `maxItems` on page, record and product iterators to stop at a total budget.
  `limit` still controls each request.
- Set `maxItems` on `fetchAllCmssyPageSummaries` to reject incomplete sitemaps
  with `PAGINATION_LIMIT_EXCEEDED`.
- Use [catalog](docs/reference/client.md#show-one-shop-page) for one page
  ordered by the buyer's price, with filters, facets and the next price change.
  Keep `products.list` for direct record reads.

## 20.1.1

Update the SDK packages together. No schema or generated type changes are required.
GraphQL mutations now get one SDK attempt even with retries enabled on a legacy
client or a wrapped fetch. After an uncertain cart write, reload the cart before
deciding whether to submit again.

If you use `createRetryingFetch` directly, it retries GET, HEAD and recognizable
GraphQL query POSTs with a JSON string body. Other requests pass through once.

## 20.1.0

Update the SDK packages together and rerun `cmssy types`. Existing IDs,
offsets and default translation behavior still work. Deploy the new delivery
schema before upgrading clients that submit forms or use the new reads.

- Use [page trees, localized relations and raw translations](docs/reference/client.md)
  without hand-written pagination or language fallback.
- Preview a page by ID, look up forms by slug and render field errors.
- Quote a quantity in the shopper's channel without changing the cart.
- Run [routes and doctor](docs/cli.md) on an existing app. Assign a stable
  `--integration` key to each app sharing a workspace when syncing manifests.

## 20.0.1

Update the SDK packages together. No code changes are required. The editor
and live block loaders now use the same enabled locales as server form lookups, so
regional translations such as `es-419` survive a refresh.

## 20.0.0

**Move three imports from React to Core.** React no longer re-exports
`createCmssyClient`, `graphqlRequest` or `typedOperation`. Run
`npx @cmssy/codemod@20.0.0 v20 . --dry`, review the report and run again
without `--dry`. Pin all SDK packages you use to the same release.

Existing Next root files require explicit `init --move-root`, including
starter files. Applications already wired to cmssy can skip init.
The [migration guide](docs/migrations/v19-to-v20.md) covers typed resources,
site adapters and compatibility with existing routes.

## 20.0.0-beta.1

Pin the SDK packages you use to the same beta. Follow the
[v20 migration guide](docs/migrations/v19-to-v20.md) to move delivery imports
to Core before updating to stable. The v20 codemod supports a dry run.

- Use `createClient` for scoped pages, layouts, records, forms, site settings,
  products, prices and carts. Typed GraphQL remains available.
- Use `createSite` for routing, preview and server loaders. Next reads the
  locale from inside a direct edit path.
- Regenerate model types to check filters, sorts and populated relations.
  Page types are opt-in. Use `types --check` and `doctor` in CI.
- Review your existing Next roots before passing `init --move-root`.

## 19.46.3

- Layouts can degrade on a 429 or 503 across built core entries. Cancelling
  a cold workspace lookup no longer cancels other readers.
- React uses one preview secret for page, layouts and block data. Existing Astro
  SSR routes should pass `prerendered: false` to `loadCmssyPage` for interactive
  retries. Newly generated routes already do this.
- Next init stops before replacing a backup and flags metadata that needs
  manual porting. Regenerate types for models with zero visible fields.

## 19.46.2

**No migration required.** The editor preview now ignores intentionally
hidden text and media such as inactive tabs marked `aria-hidden="true"`
and visually hidden with CSS. Visible content still counts.

## 19.46.1

**No migration required.** The CLI now refuses non-file operation targets.
When your router preserves all slashes, including repeated and trailing
slashes, pass `literalSlugs: true`
to `fetchAllCmssyPageSummaries`. Identical slugs and IDs still fail the read.

## 19.46.0

Use `fetchAllCmssyPageSummaries(config, { verifyRoutes: true })` for a
consistency check across multiple batches. This costs a second scan.

New Next apps use paginated page summaries. New operations files include
`PublicPageSummaries`. Existing `PublicPages` documents stay compatible.
For a self-hosted installation, deploy `public.page.listPage` before creating
a new project. See the [migration steps](docs/cli.md#the-delivery-operations).

## 19.45.1

**No migration required.** If the API reports more pages but the next
batch is empty, `fetchAllCmssyPageSummaries` fails the read. Retry from
the beginning to avoid publishing a partial sitemap. An empty first batch
still returns an empty list.

## 19.45.0

**No migration required.** Existing `PublicPages` documents still return an
array. For new code, `@cmssy/core` exports `fetchCmssyPageSummaries` for one
window and `fetchAllCmssyPageSummaries` for sitemaps and static paths.
The latter reads in batches of 100. A failed batch or duplicate route
fails the read. The CLI keeps the existing Next template and generated
operations compatible with pinned clients and older delivery schemas.
On a self-hosted backend, deploy `public.page.listPage` before using these reads.

## 19.44.0

**No migration required.** To preview a signed base price, pass
`{ locale, numericFields: ["price"] }` to `withCmssyRecordDraft` or
`applyCmssyRecordDraft` in Next.js. The core resolver accepts the same
option. Only existing numeric fields you name accept a signed nonnegative
amount. The preview reports applied keys through the existing record draft
protocol. Keep cart and checkout prices on the live record.

## 19.43.0

**One edit for a Next site whose record slugs can contain a dot; otherwise
nothing to do.** The unsaved record preview of 19.42 now says why it shows
nothing, and a page wired half-way is no longer sent drafts it cannot show.

- **Copy the new matcher into `proxy.ts`.** The old one,
  `"/((?!_next/|api/|.*\\..*).*)"`, skipped every path with a dot, so a record
  at `/products/kettle-1.5l` got no draft mode, no preview and no language
  strip. `cmssyProxyMatcher` now skips `_next/`, `api/`, `.well-known/` and
  paths that end in a file extension:

  ```ts
  export const config = {
    matcher: [
      "/((?!_next/|api/|\\.well-known/|.*\\.(?:avif|bmp|css|csv|eot|gif|gz|ico|jpeg|jpg|js|json|map|mjs|mp3|mp4|ogg|otf|pdf|png|svg|ttf|txt|wasm|wav|webm|webmanifest|webp|woff|woff2|xml|zip)$).*)",
    ],
  };
  ```

  `cmssy init` writes this one. A site that keeps the old literal behaves as
  before.
- **Pass what was applied to the component.** `CmssyRecordDraftPreview` used to
  read what `applyCmssyRecordDraft` did at its own render time; rendered
  earlier (a layout, a sibling Suspense boundary) it reported nothing applied.
  New: `withCmssyRecordDraft(cmssy, record, { locale })` returns
  `{ record, applied }`; hand `applied` to
  `<CmssyRecordDraftPreview applied={applied} />`. The 19.42 wiring keeps
  working where the component renders after the call; where it renders before
  it, the page now announces no drafts and says so on the dev console instead
  of reporting an empty render.
- **A page wired half-way announces nothing.** The `record-draft` capability
  is announced only when the request passed `createCmssyProxy` (it marks every
  request it handles with `x-cmssy-record-draft-proxy`) and the draft was
  applied in a place that can read the request. An apply call inside
  `use cache`, an empty draft secret, no apply call, draft mode turned on
  without the proxy: the page behaves as on 19.41 (save, then see) and the
  server prints once in development what is missing. With no proxy at all, or
  a matcher that skips the path, draft mode never turns on, so the server has
  nothing to notice: the framed page says it in the browser console in
  development instead (`CmssyRecordDraftPreview` only), and an unpublished
  record answers 404 as before.
- **A refused draft carries its reason.** `cmssy:record-draft-applied` gains an
  optional `reason` (`malformed`, `token-expired`, `token-invalid`,
  `other-record`, `other-locale`, `no-data`); an editor that does not read it
  ignores it. `checkCmssyRecordDraft` returns the same reasons;
  `verifyCmssyRecordDraft` is unchanged.
- **The address is cleaned once the refresh settled.** `cmssyDraft`,
  `cmssyDraftToken` and `cmssySecret` are taken off the framed page's address
  when its data refresh has rendered; the credential is kept in memory and put
  back for the next refresh. A refresh the component did not start - Fast
  Refresh of a server file in development, a `router.refresh()` of your own -
  fetches the cleaned address, so it renders outside draft mode until the
  editor's next message; a remount forgets the credential the same way. A
  draft that arrives while a refresh is in flight
  waits for it and then shows the latest one - two overlapping refreshes made
  Next reload the document, which dropped the draft.
- **A data refresh is recognised without `sec-fetch-dest`.** When a proxy in
  front of the site drops that header, the request counts as a data refresh if
  it does not accept `text/html`. Next strips its own `rsc` header before the
  proxy runs and `router.refresh()` takes no header, so the SDK cannot mark
  the request itself.
- **One length limit.** `CMSSY_RECORD_DRAFT_MAX_LENGTH` is now `4096` (was
  `8192`), the bound the editor already capped a draft at; the payload rides
  the address and a request header, and 8192 twice does not fit a 16 KB header
  budget. `CMSSY_RECORD_DRAFT_TOKEN_MAX_LENGTH` (`256`) is exported too.
- **Framework-neutral pieces moved to `@cmssy/core`** for the Astro and React
  Router adapters: `resolveCmssyRecordDraft`, `overlayCmssyRecordDraft`,
  `checkCmssyRecordDraft`, `formatCmssyRecordDraftHeader`,
  `parseCmssyRecordDraftHeader`, `cmssyRecordDraftHeaders`,
  `CMSSY_RECORD_DRAFT_PROXY_HEADER` and the types `CmssyRecordDraftReason`,
  `CmssyRecordDraftResult`, `CmssyRecordDraftCheck`,
  `ResolveCmssyRecordDraftInput`, `ResolvedCmssyRecordDraft`. Those adapters
  still show a change after the save.

## 19.42.0

**Nothing to do for an existing app.** New: a record page framed by the cmssy
editor can show what the editor typed before it is saved. A site that changes
nothing behaves as on 19.41: its page does not announce the new capability, is
sent no draft and shows a change after the save. One difference at the proxy:
a document request whose address carries `cmssyDraft` or `cmssyDraftToken` is
redirected to the address without them.

- **What the editor shows**, on a site that opts in. Top-level `text`,
  `textarea`, `richText` and `markdown` values, in the framed page, while
  typing, with no save and no document reload. Everything else appears after a
  save. The values are never stored and never cached, and a visitor who opens
  the page gets the stored record.
- **What a Next site needs.** `createCmssyProxy`, and on the record page
  `CmssyRecordDraftPreview` from `@cmssy/next/server` in place of
  `CmssyRecordPreview` (render one, not both, in or below the component that
  read the record), and one call after the read:
  `applyCmssyRecordDraft(cmssy, record, { locale })`, with the record from
  `getCmssyRecord` or from a query of your own. Call it outside any `use cache`
  scope and outside any cache of your own, and pass `locale` - without it a
  draft typed in any language is laid over. `getCmssyRecord` and
  `getCmssyRecords` are unchanged and return the stored record.
- **How it is guarded.** The values ride the address of the page's own in-place
  data request (`cmssyDraft`, `cmssyDraftToken`), signed but not encrypted: they
  reach that host's access log and sit in the framed page's URL, readable by
  the scripts on that page. The token is bound to exactly those values, lives
  two minutes, and is verified by the helper against `CMSSY_DRAFT_SECRET` in
  draft mode only; the raw secret is not a token, and the block data route
  refuses a draft token. The proxy hands the values to the render on a
  verified preview refresh only and answers a document load of an address
  carrying them with a 307 to the address without them. The helper never
  trusts the `x-cmssy-record-draft` header for being there; it verifies the
  token in it.
- **Site rule: never navigate in place to an address taken from input**
  (`router.push(searchParams.get("next"))`). An in-place navigation to an
  address with a signed draft and a valid preview credential is the one way it
  is applied.
- **Astro and React Router are unchanged**: `CmssyRecordPreview` from
  `@cmssy/react/client` ignores the new message and the page shows a change
  after the save. So does `CmssyRecordPreview` from `@cmssy/next/client` on a
  page that renders it directly.
- New in `@cmssy/core`: `encodeCmssyRecordDraft`, `parseCmssyRecordDraft`,
  `cmssyRecordDraftDigest`, `mintCmssyRecordDraftToken`,
  `verifyCmssyRecordDraft`, `parseRecordDraftMessage`,
  `postRecordDraftApplied`, the `CMSSY_RECORD_DRAFT_*` constants and the
  message types. `CmssyRecordPreview` (`@cmssy/react/client`) gains the
  optional `navigate` and `applied` props; it takes a draft only when given
  both.

## 19.41.0

**Nothing to do for an existing app.** New: a record page framed by the cmssy
editor shows a saved change without the editor reloading the frame.

- **`CmssyRecordPreview` talks to the editor.** Framed with `?cmssyPreview=1`
  it announces itself (`cmssy:record-preview-ready`, with what it can do), and
  when the editor says a record was saved (`cmssy:record-saved`) it answers
  `cmssy:record-refreshing` and shows the saved data itself. Messages from any
  origin but the editor's are ignored.
- **On Next, import it from the new `@cmssy/next/client`.** That one refreshes
  the route's data in place (`router.refresh()`): no document reload, scroll
  position kept. `createCmssyProxy` answers that refresh in draft mode, with
  the language, the prefix strip and your `cookies` applied as on a page load.
  A browser that sends no `Sec-Fetch-Dest` (Safari before 16.4) loads the
  whole page instead. The `@cmssy/react/client` export keeps working and
  reloads the page, restoring the scroll position; Astro and React Router use
  it, and a `refresh` prop lets a router refresh in place instead.
- `cmssy:record-refreshing` is the whole acknowledgement: nothing follows when
  the refresh is done.
- **`editorOrigin` prop.** The component trusts `https://cmssy.io` and
  `https://www.cmssy.io` by default. A site that sets `CMSSY_EDITOR_ORIGIN`
  passes the same value: `<CmssyRecordPreview
  editorOrigin={resolveEditorOrigin(cmssy.editorOrigin)} />`. The config is
  server-only: resolve it in the server component, the Astro frontmatter or the
  loader and pass the result down. `resolveEditorOrigin` is now exported from
  `@cmssy/remix` too.
- New in `@cmssy/core`: `CMSSY_RECORD_REFRESH_CAPABILITY`,
  `postRecordPreviewReady`, `postRecordRefreshing`, `parseRecordSavedMessage`,
  `recordPreviewTargets`, and the message types. `CmssyRecordPreviewProps` is
  exported from `@cmssy/react/client` and `@cmssy/next/client`.

## 19.40.0

**Nothing to do for an existing app.** New: a model record opens in the cmssy
editor on its own page of your site, unpublished records included.

- **`getCmssyRecord` / `getCmssyRecords`** read model records for a route of
  your own (`/products/[slug]`) and return the unpublished one when the cmssy
  editor is the one asking. On Next they come from `@cmssy/next/server` and
  read `draftMode()`, so the route stays static for visitors. On Astro and
  React Router they come from the adapter root and take the request.
- **`createCmssyProxy` answers the editor's record preview.** A request with
  `?cmssyPreview=1&cmssySecret=...` is verified, then rendered in draft mode on
  the same path. No cookie reaches the browser, so it works in the editor frame
  on Safari too. It needs the draft route `cmssy init` already writes
  (`app/api/draft/route.ts`); if yours lives elsewhere, pass
  `createCmssyProxy(cmssy, { draftRoute: "/your/draft" })`.
- **`CmssyRecordPreview`** (`@cmssy/react/client`) keeps links and forms on a
  record page from navigating while it is framed by the editor. Render it once
  on the record route.
- `fetchCmssyRecord` / `fetchCmssyRecords` (`@cmssy/core`) are the same reads
  with an explicit `preview` flag, for a runtime with no adapter.

See [a page per record](docs/building-blocks/models-for-data.md#a-page-per-record-opened-in-the-editor).

## 19.39.2

**Nothing to do for an existing app, unless one of these is yours.** `cmssy init`
fixes, found by scaffolding fresh apps end to end:

- **Next with `cacheComponents`.** `create-next-app` now enables it, and Next
  rejects the catch-all's `revalidate` and `dynamicParams` - every route
  answered 500. `cmssy init` now reads `next.config` and, when the flag is on,
  writes a request-time catch-all (no segment config, `await connection()`,
  `instant = false`, plus `unstable_instant`, its name before Next 16.3). Pages render per request with the delivery reads cached
  for an hour; an unknown path answers 200 with `noindex`, because Next sends the
  shell before the page decides. For ISR and a real 404, set
  `cacheComponents: false`, delete the four catch-all files and rerun
  `cmssy init` (not `--force`, which also overwrites your registry). See
  [wiring](docs/wiring.md#with-cachecomponents).
- **React Router: a missing page answered 200 with "Not found".** The scaffolded
  loader now returns it with `data(payload, { status: 404 })`. To fix an existing
  app, do the same in `app/routes/page.tsx` when
  `!page && !isEdit && !diagnostics`.
- **React Router: the editor's lazy import did nothing.** The registry is
  statically imported for hydration, so `import("./blocks")` only produced an
  `INEFFECTIVE_DYNAMIC_IMPORT` warning. The scaffold now lazy-loads
  `app/cmssy/editor.tsx` itself, so the edit bridge stays out of a visitor's
  bundle. The block registry is in the client bundle on React Router by design -
  [remix](docs/remix.md#what-reaches-the-browser).
- **Astro: `tsc --noEmit` failed on a fresh scaffold.** `init` adds
  `@types/node` (the config reads `process.env`) and the editor types its props
  instead of spreading `props as never`.
- The CLI says "React Router / Remix", not "React Router 7 / Remix", on React
  Router 8.

On Astro, `"use client"` in a block does not hydrate it - Astro ignores the
directive, and `Blocks.tsx` renders server HTML only. Mount an interactive
component as its own island ([astro](docs/astro.md#rendering-blocks)).

## 19.39.1

**Nothing to do, unless your app was scaffolded by `cmssy init` and has blocks
with a loader.** The init templates now mount the block data route the editor
posts to as you edit (`/api/cmssy/block-data`), for Next, Astro and React
Router, and the Astro and React Router edit routes hand the editor its page
blocks' loader data, as Next's `createCmssyEditPage` already did. Before, a
block with a loader opened empty in the Astro and React Router editor and kept
stale data in all three.

To fix an existing app, add the route from
[server loaders](docs/building-blocks/server-loaders.md#resolving-loaders-as-the-editor-types)
and, on Astro or React Router, pass `data` and `resolvedContent` from
`resolveEditorBlockData({ ..., isPreview: isEdit, previewSecret: isEdit ? cmssy.draftSecret : undefined })`
to `CmssyEditor` - the draft secret only on a verified edit request, or a
visitor opening `/cmssy-edit/*` without one gets unpublished records.

## 19.39.0

**Next: nothing to do, unless your proxy checks `cmssySecret` itself. Astro and
React Router: pass one more prop.** The cmssy editor puts a credential in
`cmssySecret` when it frames your site, and in `secret` when it opens
`/api/draft`. Every check of them (`cmssyEditRewrite`, `createCmssyEditPage`,
`createDraftRoute`, `isVerifiedEditUrl`, the Astro and Remix adapters) now also
accepts a short-lived token minted from `CMSSY_DRAFT_SECRET` (the cmssy admin
mints two-hour ones; a token claiming more than a day is refused). The bridge announces this in `cmssy:ready` only when the
server adapter says it verifies tokens. The cmssy admin then sends the token
instead of the raw secret, so the secret stops landing in access logs, browser
history and analytics.

- Next: `createCmssyEditPage` announces it for you, for both the edit route and
  `/api/draft`. If your proxy compares `cmssySecret` itself instead of calling
  `cmssyEditRewrite` or `isVerifiedEditUrl`, switch to `isVerifiedEditUrl`; if
  your `/api/draft` route compares `secret` itself instead of using
  `createDraftRoute`, switch to `createDraftRoute`.
- Astro and React Router: `loadCmssyPage` / `createCmssyLoader` now return
  `acceptsEditToken` next to `blockDataToken`. Hand both to the bridge:
  `edit={{ editorOrigin, layoutRegions, blockDataToken, acceptsEditToken }}`.
  `cmssy init` templates do this.

Without the prop the editor keeps sending the raw secret, which is still
accepted, so nothing breaks. The block data route refuses the URL token.
`checkCmssyEditMode` now also checks that the edit route accepts a token, and
the dev diagnostics say when a token expired.

## 19.38.1

**Only if you call `isCmssyEditRequest` yourself.** It no longer returns true
for a request that merely carries a `__prerender_bypass` cookie: anyone can set
that cookie, and only Next's `draftMode()` checks its value. Edit mode now needs
the verified `cmssyEdit` + `cmssySecret` pair, as `cmssyEditRewrite` already
did. For draft preview behind the cookie, read `(await draftMode()).isEnabled`.

## 19.38.0

**Nothing to do, one case worth handling.** `checkoutErrorReason(error)` names
`DISCOUNT_UNAVAILABLE`: cmssy now counts a discount use at checkout, not when
the code is applied, so checkout refuses (`NOT_APPLICABLE`) when the applied
code was used up, switched off, expired, deleted or changed since it was
applied. No order is written and the cart stays active with the code on it -
call `cart.removeDiscount`, read the cart again and let the buyer check out.
Until cmssy ships this, the reason never appears. A `switch` over
`CmssyCheckoutErrorReason` marked exhaustive needs the new case.

## 19.37.0

**Nothing to do.** `CmssyWebhookEvent` gains the `job.ended` member: cmssy sends
it once each time a record import or a product bulk job ends (completed, failed
or cancelled). Compare `event.event === "job.ended"` and `event.data.job` is
typed, discriminated on `kind` - `record_import` counts
`created/updated/unchanged/invalid/failed`, `product_delete` and
`product_update` count `deleted/updated/skipped`. `CmssyWebhookJobEvent`,
`CmssyWebhookJobEnded` and `CmssyWebhookEndedJob` are exported from
`@cmssy/core`. A handler with an exhaustive `switch` over `event.event` needs a
`job.ended` case. `@cmssy/types` 0.78.0.

## 19.36.1

**Nothing to do.** The editor no longer reports a block as "mounted but draws
nothing" because many of its small labels wait at opacity 0 while its main copy
shows. A block's copy is now weighed by the screen area its text itself takes, so
a large visible headline outweighs staged scene labels, and a short footnote
still cannot vouch for a section whose copy is gone. Without layout (no area at
all) the check falls back to counting text nodes, as before.

## 19.36.0

**Nothing to do, one line recommended.** Set `apiToken` in your server config
(`apiToken: process.env.CMSSY_API_TOKEN`, a `cs_…` token scoped to the
workspace) and the delivery reads the SDK makes outside a browser send it in
`x-cmssy-api-token`: pages, layouts, site config, `graphqlRequest` with
`public: true` and the edit-route diagnostics. Dev-preview reads keep the
per-IP budget: they authenticate with `devToken`. The delivery API then budgets those reads
per workspace instead of per egress IP, so a static build or SSR region that
leaves through a few addresses stops hitting 429s. The token never leaves a
browser build: the SDK drops it when `window` exists and
`defineCmssyRouteConfig` throws on it there. An `x-cmssy-api-token` you pass in
`headers` still wins, in any casing, and the admin endpoint never gets it.
Delivery reads need no write permission, so a token of a read-only user is
enough. `cmssy init` templates now carry the line. Until the cmssy delivery API with
token-only budgeting (CMS-2272) is live, the header changes nothing.

## 19.35.1

**Nothing to do.** The editor's "block is mounted but draws nothing" notice no
longer flashes for a block whose entry animation is still playing. A block is
reported only when it stays unpainted on two checks 3s apart, and not while a
finite animation is running inside it; endless decorative loops do not hold the
check. A block whose entry animation never runs is still reported, about 3s
later than before.

## 19.35.0

**Nothing to do.** On Next, a `CmssyLayoutSlot` or `resolveCmssyLayout` with
`cache` reads each distinct layout once per build instead of once per page: a
published read asks for the page's layout key (`PublicPageLayoutKey`, 1 slot)
and reads the layouts by that key (`PublicPageLayoutsByKey`), so pages that
inherit the same layout send one identical request the data cache serves once.
Without `cache`, and on every other adapter, the slot reads per slug as before;
`resolveCmssyLayoutSlot` takes `readByLayoutKey` to opt in. Editor and preview
reads keep `PublicPageLayouts`. Needs the cmssy delivery API with `layoutKey`
(live since 2026-11-18).

`build` mode paces itself outside the browser: requests to one delivery
endpoint share a hold after a 200 whose `X-RateLimit-Remaining` is at or below
the new `RetryPolicy.paceBelowRemaining` (6 in `build`, 0 in `interactive`)
until `X-RateLimit-Reset`, and after a 429 with an accepted `Retry-After`. Each
waiter gets its own jitter, and a hold never sleeps past `maxTotalWaitMs`. A
retry policy object paces only when it sets `paceBelowRemaining`.
`interactive` is never held, and an exhausted budget still throws
`CmssyRequestError`.

`cmssy types` vendors two more operations into `cmssy/operations.graphql`;
re-run it and your codegen.

## 19.34.1

**Nothing to do.** `import { FieldType } from "@cmssy/core"` (or
`@cmssy/react`) typechecked but threw at load - the typings named `FieldType`
as a value, the bundles did not ship it. Both entries now export the
`FieldType` constant, like `MediaType`. Type-only imports are unchanged.

## 19.34.0

**Nothing to do.** Model records page by cursor. `MODEL_RECORDS_QUERY` takes
`after` and selects `nextCursor`, and `CmssyRecordList` (also the one
`cmssy types` generates) carries `nextCursor: string | null` - `null` on the
last page. Pass the previous page's `nextCursor` as `after` with the same
`filter` and `sort`. The delivery API refuses an offset above 10,000, so walk
a large model by cursor; offset paging keeps working below that. A file
generated by `cmssy types` gains `nextCursor` on the next run. A
`CmssyRecordList` you build by hand, such as a test fixture, now needs
`nextCursor: null` to typecheck. `@cmssy/types` 0.77.0.

## 19.33.0

**Nothing to do.** `fields.object({ itemSchema })` groups fields into one
record - an image with its own size and full-width settings - and `content`
types it as that record. Every `fields.*` helper accepts `showWhen`
(`{ field, equals | notEquals | notEmpty | isEmpty }`), which hides the field
in the editor until a sibling at the same level holds a value.

`defineBlock` logs a `console.warn` when a `showWhen.field` names no sibling at
the same level (inside an object or repeater row, a key of that object or row),
names the field itself, or names a top-level field on another tab - the editor
reads a condition only from the field's own level and tab. It never throws.

Relations, page selectors and forms inside an object field are resolved like
top-level ones. Media inside an object, and `showWhen` inside objects and
repeater rows in the editor, need cmssy from the CMS-2226 release on (cmssy-io/cmssy#3493); older
cmssy delivers the stored media reference and shows every sub-field.
`@cmssy/types` 0.76.0.

## 19.32.0

**Nothing to do.** Each entry in `cmssy:invisible-blocks` now says why the
block is unseen: `reason: "empty"` when the component rendered nothing (it
returned `null`, so the block takes up no space) and `"transparent"` when its
copy or media is laid out but fully transparent (usually an entry animation
that never ran in the editor). The editor marks an empty block in the Layers
panel without a warning, and keeps the animation notice for transparent blocks
only. `InvisibleReason` is exported from `@cmssy/core`.

## 19.31.1

**Nothing to do.** `@cmssy/types` 0.75.1: a whitespace-only value is now
checked by `minLength`, `maxLength` and `pattern`; `required` still reads it as
empty. The SDK pins the version the cmssy backend builds against.

## 19.31.0

**Nothing to do.** `@cmssy/types` 0.75.0: every `fields.*` helper accepts
`validation` (`minLength`, `maxLength`, `min`, `max`, `maxDecimals`, `pattern`,
`message`), and `fields.multiselect`, `fields.relation` and
`fields.media({ multiple: true })` accept `minItems` / `maxItems`, as
`fields.repeater` already did. Declared rules go out in the block manifest as
written. A count on a single media field, or on a field holding one value,
does not compile.

**Nothing to do.** Vendored SDL synced with production: media trash
(`media.trash`, `restore`, `purge`), `MEDIA_*` webhook events and usage next
steps. The SDK reads none of them.

## 19.30.0

**Only if a webhook handler reads `event.data` without checking
`event.event`.** `@cmssy/types` 0.73.0: `CmssyWebhookEvent`, which
`verifyCmssyWebhook` returns, is now a union discriminated on `event` instead of
one order-shaped type, so account, pricing, content and authoring deliveries
are no longer typed as orders. After `if (event.event ===
"account.password_reset_requested")`, `event.data.token` compiles with no cast -
drop any `event.data as unknown as CmssyWebhookAccountRequest`. What stops
compiling:

- `event.data.order` (or `.shipment`, `.return`, `.previous`) on an
  unnarrowed event. Narrow first: compare `event.event`, or `"order" in
  event.data`.
- `CmssyWebhookEvent["data"]["shipment"]` and similar indexed types. Use
  `CmssyWebhookShipment`, `CmssyWebhookReturn`, or the member types
  `CmssyWebhookOrderEvent` / `CmssyWebhookShipmentEvent` /
  `CmssyWebhookReturnEvent`.
- A function typed `(event: CmssyWebhookEvent)` that reads order fields: type it
  with the member it handles, e.g. `CmssyWebhookOrderEvent |
  CmssyWebhookShipmentEvent`.

Runtime is unchanged, and so is `createCmssyRevalidateRoute`.

**Nothing to do on Node 20 or newer.** Every package now declares
`"engines": { "node": ">=20" }`. The floor is not new: `@cmssy/core` uses the
global `crypto.subtle`, which older Node versions do not expose by default.
npm and pnpm now warn at install time on an older Node; the warning is
advisory and the SDK still fails there at runtime, so Node 20 or newer is
required. CI tests on Node 22.

**Nothing to do.** Vendored SDL synced with cmssy#3401 (CMS-2201): AI provider
keys moved from workspaces to organizations. Removed `ai.clearProviderKey`,
`ai.testProviderConnection`, `AiProvider.configuredProviders`, the per-provider
`*Model` fields and the key/model fields of `UpdateAiProviderInput`; added
`organization.ai`, `AiProvider.activeConfigId` / `modelOverride` /
`availableConfigs` and `AiStatus.activeConfigName`. The SDK never read any of
the removed fields.

**Nothing to do.** Vendored SDL synced with cmssy#3406 (CMS-2201 follow-up):
adds `OrgAiProvider.activeWorkspaceIds`; `AiStatus.canUseAi` is deprecated in
favour of `isConfigured`. The SDK reads neither field.

**Nothing to do.** Vendored SDL synced with cmssy#3408: `AiStatus.canUseAi`
removed (use `isConfigured`). The SDK never read it.

## 19.29.0

**Fix any relation `sort` outside `<fieldKey>_asc` / `<fieldKey>_desc`.** The
records list API now rejects every other sort - `-createdAt`, `createdAt DESC`,
or an unknown field key - with `BAD_USER_INPUT`, and the SDK resolves every
relation on a page in one batch, so one bad block blanks all of them. `fields.relation({ sort })` and `ModelRecordsVariables.sort` are now
typed `CmssyRecordSort` (`` `${string}_${"asc" | "desc"}` ``, exported from
`@cmssy/core`), so the old grammar fails to compile instead of at runtime:
`sort: "-createdAt"` becomes `sort: "createdAt_desc"`. Omit `sort` for the
model's default sort, else newest first.

## 19.28.1

**No.** Every `npx @cmssy/cli` hint the CLI prints, the `.env.example` it
writes, the header of generated `models.ts` and the edit-diagnostics fix hint
now say `npx @cmssy/cli@latest`: a stale npx cache otherwise runs an old
release that fails with `Cannot query field "myWorkspaces"`. Docs now also
name the pnpm 10+ build approval the CLI needs (`allowBuilds: esbuild: true`,
or `pnpm.onlyBuiltDependencies`) - without it `pnpm exec cmssy` fails with
`ERR_PNPM_IGNORED_BUILDS`.

## 19.28.0

**No - unless your local site was blank.** In development with `devToken`
set, a token whose user is not the workspace owner and does not hold
`site:preview_dev` used to render every page empty: the API refused the dev
preview, answered with the draft stripped to nothing, and `fetchPage` read that
as the overlay. The API now says whether it honoured the request
(`PublicPage.devPreviewApplied`); when it did not, `@cmssy/core` renders the
published page and warns once per workspace in the server console, naming the
permission the token's user needs. Needs a cmssy API that serves
`devPreviewApplied` - older APIs reject the query, so update after your
workspace is on the current platform (hosted cmssy already is).

## 19.26.2

**No.** The CLI's "no API token" hint (`cmssy link`, `cmssy sync-manifest`, the
admin client) now points at **API Tokens** in the cmssy dashboard sidebar - the
"Settings → API Tokens" path it named does not exist.

## 19.26.1

**Astro apps wired by `cmssy init` - yes, two edits.** The Astro templates still
passed the slot a `position` prop that 15.0.0 renamed to `region`, so the header
and footer rendered nothing and said nothing. In `src/pages/[...path].astro` and
`src/pages/cmssy-edit/[...path].astro` rename `position="header"` /
`position="footer"` to `region=`, and `position:` to `region:` in the two
`resolveEditorLayoutBlockData` calls. And `src/cmssy.config.ts` now loads
`.env.local` (where `cmssy link` writes) itself in `astro dev`, because Astro does
not put it in `process.env` there. Copy the `loadLocalEnv` block from a fresh
`cmssy init`, or keep loading it your own way. It only runs under
`import.meta.env.DEV`, so production builds carry no `node:` import and stay
valid for edge middleware; in production set the variables in your host, or start
with `node --env-file-if-exists=.env.local dist/server/entry.mjs`.
Next.js and React Router apps: nothing to do.

## 19.26.0

**Nothing to do.** `@cmssy/types` 0.72.0: the order webhook events gain
`order.invoiced` and `order.invoice_corrected`, and `CmssyWebhookOrder` gains
`invoices` - the invoice and its corrections recorded on the order. A handler
typed with `CmssyOrderWebhookEvent` can switch on the two new events.

## 19.25.0

**Maybe.** `cmssy sync-manifest` now stops with exit code 1 when the push
removes a block type, a field or a layout region the workspace's manifest has.
Pass `--allow-removals` when the removal is intended - a `postbuild` step that
deliberately drops blocks needs the flag. The flag sends `allowRemovals: true`
on `blockManifest.save`; without the flag the request is unchanged. The cmssy
API now refuses an API token push that removes something without
`allowRemovals: true` (`MANIFEST_REMOVALS_REFUSED`), so an older CLI is refused
the same way and needs this release to push a removal.

## 19.24.0

**Nothing to do.** `getBuyerPrices` and `getBuyerCatalogPrices` take
`previewSecret`, like the public price helpers: with the workspace draft secret
a signed-in member is priced for an unpublished product too, so a draft product
in a storefront preview shows the member's price. Needs the cmssy API that
accepts `previewSecret` on `account.prices` / `account.catalogPrices`; without
the secret nothing changes.

`checkoutErrorItemId(error)` (new) returns the cart line a checkout refusal
names, from `extensions.itemId`. cmssy now refuses checkout and a quantity
change with `PRODUCT_NOT_SOLD` and the line's `itemId` when a line's product was
unpublished, and serves that line's `CartItem.currentPrice` as `null`; quantity
0 still removes it.

## 19.23.0

**Nothing to do.** cmssy can now unpublish a record: an unpublished record is
left out of every public read until it is published again. A preview still
shows it:

- the editor preview, `loadCmssyRoute({ isPreview })` and a previewed layout
  resolve block relations with the draft secret, so a block that picks an
  unpublished product shows that product in the preview;
- `getPublicPrices` and `getPublicCatalogPrices` take `previewSecret`;
- the relation reads (`RECORDS_BY_IDS_QUERY`, `MODEL_RECORDS_QUERY`) accept
  `previewSecret`.

Published sites are unchanged: without the secret, unpublished records stay out.

## 19.22.0

**Remove `currency` if you pass it.** `getPublicCatalogPrices` /
`getBuyerCatalogPrices` no longer take the `currency` argument deprecated in
19.21.0 - cmssy removed it from the API. TypeScript now flags a call that still
passes it; drop it, the listing is the channel's page in the channel's currency.

## 19.21.0

**Nothing to do.** The `currency` argument of `getPublicCatalogPrices` /
`getBuyerCatalogPrices` is deprecated: cmssy retired per-product currency, so
every catalogue row is in the sales channel's currency and the API now only
uses the argument to filter to that currency. The SDK still accepts it but no
longer sends it, so a call that passed it gets the channel's page rather than
the empty page the API returns for any other currency. Pick the currency by picking the channel.
`CmssyPublicCatalogPage.currency` / `CmssyBuyerCatalogPage.currency` name the
channel's currency, else the workspace default. `@cmssy/types` 0.71.0 drops
`CURRENCY_USED_BY_RECORDS` from `currencyConflictReasonValues` - the API no
longer raises it.

## 19.20.0

**Act if you format prices yourself.** cmssy sells in several currencies: a
workspace keeps one default currency and may enable additional ones, and each
sales channel sells in one of them - nothing is converted. Format every amount
with the `currency` the API returns next to it, never a hard-coded or default
currency, and divide by that currency's own decimals rather than 100. New:
`CmssyPublicPriceResult.currency`, `CmssyPublicCatalogPage.currency` and
`CmssyBuyerCatalogPage.currency` (`string | null` - the channel's currency on a
channel in an additional currency; on a default-currency channel, where a row
may carry its own currency, the rows' single currency, null when mixed or
none). Format each amount with its row's `currency`. `checkoutErrorReason` names
`NO_PRICE_IN_CURRENCY` - the product has no price in the channel's currency,
raised by `addItem` too; `checkoutErrorReasonValues` takes the cart currency
reasons from `@cmssy/types` 0.70.0 (`cartCurrencyReasonValues`). On a channel
in an additional currency, `public.pricing` leaves `price` null for a product
not sold in it and the catalogue pages leave it out. The `currency` argument of
`getPublicCatalogPrices` / `getBuyerCatalogPrices` keeps filtering rows by
currency. The vendored SDL adds `additionalCurrencies` on cart config,
`currency` on sales channels and pricing pages, and `currencyPrices` on
shipping methods. See
[Currency comes from the channel](docs/auth/member-auth.md#currency-comes-from-the-channel).
Needs a cmssy API that serves multi-currency.

## 19.19.0

**Send `expectedTotal`.** cmssy re-prices cart lines to the live price on
every cart read (a catalogue or price-list price changed after the line was
added), where it used to keep the price from the moment of adding. Checkout
refuses with `CART_REPRICED` when its own read changed a price. Pass the
`totalGross` you showed as `CheckoutInput.expectedTotal`: checkout then also
refuses when another read re-priced the cart silently before checkout. A line
whose product changed currency now refuses with `CART_CURRENCY_CHANGED`. The
vendored SDL adds `expectedTotal`. Needs a cmssy API that serves it.

## 19.18.0

**Act if you sell from outside the EU.** `taxTreatmentKindValues` and
`CmssyTaxTreatmentKind` gain `export` (`@cmssy/types` 0.69.0): a workspace whose
seller country is outside the EU zero-rates every order shipped to another
country, for any buyer, with the merchant's export note as `legalNote`. A
`switch` over the kind that lists every value needs an `export` case. Export is
decided from the shipping address: set it on the cart before checkout, or a
foreign address given only to `checkout` is refused with
`TAX_TREATMENT_CHANGED`. Buyer price rows never report `export` - they are read
before any address. The vendored SDL adds `exportNote` on cart config,
`assigneePreview` on price lists and `channel` on `PublicOrder`. Needs a cmssy
API that serves exports.

## 19.17.0

**Nothing to change.** Reverse charge and VAT exemptions: buyer and public
price rows carry `taxTreatmentKind` (`CmssyTaxTreatmentKind`,
`taxTreatmentKindValues`: `standard`, `reverse_charge`, `exempt`), and
`getBuyerCatalogPrices` returns the page's `taxTreatment` (`CmssyTaxTreatment`:
kind, `legalNote`, buyer VAT id and country, seller and ship-to country).
`checkoutErrorReason` names `TAX_TREATMENT_CHANGED` - the checkout address
taxes the order unlike the cart; set the address on the cart and read it again.
The vendored SDL adds `TaxTreatment` on `Cart`, `BuyerPricePage` and
`PublicOrder`, and `treatment` on tax summary lines. cmssy records the decision;
invoice wording and VAT filings stay the merchant's. `@cmssy/types` 0.68.0:
`CmssyWebhookOrder` gains optional `tax` and `taxTreatment`
(`CmssyWebhookTaxTreatment`, re-exported from `@cmssy/core`), and `channel` is
now optional - a handler that read it as `string | null` reads `undefined` on
older deliveries. Needs a cmssy API that serves tax treatments.

## 19.16.0

**Nothing to change.** Sales channels: a `channel` in the config
(`CmssyClientConfig`, `CmssyConfig`) fills `$channel` on every operation that
declares it and does not pass one - cart reads and writes, checkout,
`getBuyerPrices` / `getBuyerCatalogPrices` (which now declare it, and take a
per-call `channel`). No channel in the config sends nothing new.
`getPublicPrices` / `getPublicCatalogPrices` read a channel's prices for an
anonymous visitor from `public.pricing`, with `priceWithheld`
(`priceWithheldReasonValues`) and `nextChangeAt`. Buyer price rows carry
`listSource` (`priceListSourceValues`: `MEMBER`, `COMPANY`, `CHANNEL`).
`channelRefusal(error)` names an unknown channel and the price-access refusals
(`MEMBERS_ONLY`, `COMPANY_MEMBERS_ONLY`). The vendored SDL adds `Cart.channel`,
the cart and checkout `channel` arguments, `public.pricing` and the order's
channel and pricing chain. `@cmssy/types` 0.67.0. Needs a cmssy API that serves
sales channels.

## 19.15.0

**Nothing to change.** `getBuyerPrices` and `getBuyerCatalogPrices` rows carry
how the buyer reads prices: `displayMode` (`net` for a company buyer, `gross`
for a consumer, a company can override it), `taxRate`, and `priceAmount`,
`priceMaxAmount` and `basePriceAmount` split into `{ net, tax, gross }`
(`CmssyTaxedAmount`). The catalogue page carries `displayMode` too. New
`priceDisplayModeValues` / `CmssyPriceDisplayMode`. `checkoutErrorReason` also
names `BUYER_CHANGED`: the cart was restamped for another buyer (a company
switch, or a guest cart bound at sign-in) - read the cart again and let the
buyer check out. The vendored SDL adds the net/gross amounts on carts, cart
lines, shipping methods and orders (`amounts`, `unit`, `line`, `amount`,
`displayMode`, `taxRoundingMethod`), for operations you vendor with
`cmssy types`. Needs a cmssy API that serves them.

## 19.14.0

**Nothing to change.** `getBuyerPrices` and `getBuyerCatalogPrices` rows carry
the buyer's quantity rule: `minQuantity`, `maxQuantity` and `increment` (order
in multiples of it, `1` when any quantity goes). `checkoutErrorReason` also
names `PRODUCT_NOT_SOLD`, `QUANTITY_BELOW_MIN`, `QUANTITY_ABOVE_MAX` and
`QUANTITY_NOT_ON_STEP`; new `quantityRuleViolation(error)` reads the broken
rule from checkout or from adding or updating a line. The vendored SDL drops
`productSources` / `CartProductSource`, which the SDK never read. Needs a cmssy
API that serves the quantity rules.

## 19.13.0

**Nothing to change.** New `getBuyerCatalogPrices(config, query, options)`:
a page of the signed-in member's prices for a product listing, sorted
(`PRICE_ASC` / `PRICE_DESC`), filtered by `priceMin` / `priceMax` and the
catalogue's own `filter`, with `total` and `hasMore`. Read the records
themselves from the cached catalogue. Needs a cmssy API that serves
`account.catalogPrices`.

## 19.12.0

**Nothing to change.** `getBuyerPrices` rows carry `basePrice` - the catalogue
price before the buyer's list, for a struck-through "was" price - and
`source` (`CmssyPriceSource`): `catalogue`, `price_list_entry` or
`price_list_percent`. On a variant product asked without `variantKey`, both
describe the cheapest variant. Needs a cmssy API that serves them (released
22 October 2026).

## 19.11.2

**Nothing to change.** `@cmssy/types` 0.66.0 adds `priceSourceValues` /
`CmssyPriceSource`: where a buyer's unit price came from (`catalogue`,
`price_list_entry`, `price_list_percent`).

## 19.11.1

**Nothing to change.** `@cmssy/types` 0.65.0: the order, cart, shipment and
return vocabularies the server uses are exported from one place
(`orderPaymentStatusValues`, `orderQueueValues`, `cartStatusValues` and
friends), and a webhook order's `paymentStatus` is typed as that vocabulary
instead of `string`.

## 19.11.0

**Nothing to change.** Buyer prices from `@cmssy/core`:
`getBuyerPrices(config, items, { workspaceId, accessToken })` reads the
signed-in member's prices (`account.prices`, up to 100 items) - call it once
after sign-in, server-side, over a catalogue that stays anonymous and cached,
and never cache its response for another visitor.
`checkoutErrorReason(error)` names `CART_REPRICED` and `CART_CURRENCY_CHANGED`
when checkout refuses a cart the buyer's price list moved, and
`CmssyGraphqlError` gains `reason`. `cmssy types` vendors an eleventh
operation, `BuyerPrices` - an app that already declares an operation of that
name gets the collision refusal, not a broken build. See
[Member auth](docs/auth/member-auth.md#buyer-prices).

## 19.10.0

**Nothing to change.** `@cmssy/types` 0.64.0 adds `companyId` and `companyName`
to `CmssyWebhookOrder`: the company the ordering member belongs to, `null` for
an order placed without one.

## 19.9.0

**Nothing to change.** `@cmssy/types` 0.63.0 adds the account events cmssy
sends instead of emailing a workspace's members itself:
`account.verification_requested`, `account.password_reset_requested` and
`account.login_change_requested`. Each carries a single-use `token` your app
mails to the member and later passes to the matching `siteMember` mutation.
`verifyCmssyWebhook` returns the order-shaped `CmssyWebhookEvent`; narrow an
account event to `CmssyWebhookAccountEvent` by its `event` name. Both types are
re-exported from `@cmssy/core`.

## 19.8.0

**Nothing to change.** `@cmssy/types` 0.62.0 adds order returns to the webhook
contract: the `return.*` events (`requested`, `approved`, `rejected`,
`canceled`, `received`, `refunded`, `completed`) carry `data.return`, typed as
`CmssyWebhookReturn` and re-exported from `@cmssy/core` next to
`CmssyWebhookOrder`.

## 19.7.0

**One new helper; a webhook handler reading `displayStatus` moves to the axes.**
`@cmssy/types` 0.61.0 types the webhook order as cmssy sends it now:
`CmssyWebhookOrder` carries `deliveryStatus`, `state`, `fulfilledAt`,
`deliveredAt`, `closedAt` and its `shipments` with their `items`, and drops
`displayStatus`, which cmssy stops sending.

`orderProgress(order)` from `@cmssy/core`
turns an order into the one step a buyer reads: `placed`, `paid`, `shipped`,
`out_for_delivery`, `delivered`, `refunded` or `canceled`. It reads the axes
cmssy now derives from an order's parcels (`state`, `paymentStatus`,
`fulfillmentStatus`, `deliveryStatus`, and each parcel's `status`), so a
storefront stops mapping a collapsed `status` into its own labels. It takes the
delivery API's order and a webhook's order as they come.

## 19.6.0

**Upgrade `@cmssy/cli`; nothing else to change.** Model and page-type fields on
cmssy now carry `label` and `description` as text per language
(`{ en: "Size", pl: "Rozmiar" }`) and `options` as `{ value, label }`. An older
`cmssy types` asks for `options` as a list of strings, which the API now refuses,
so it fails until upgraded. The generated types are the same as before: a select
field is still the union of its option values, and the doc comment takes the
label in the workspace's default language.

`cmssy types` reads the models four at a time (`definitions(limit, offset)`):
every field with its options for every model in one request costs more than the
delivery API lets one request spend.

## 19.5.0

**Nothing to do.** `cmssy types` waits out a throttled delivery answer with the
`build` retry budget instead of failing on the first 429 - five example apps
building against one demo workspace at once was enough to hit it. The budget is
the one `graphqlRequest` already uses. `createRetryingFetch(retry, fetch?,
label?)` from `@cmssy/core` is the same wrapper for any fetch-shaped function,
such as graphql-codegen's `customFetch`.

A GraphQL `errors` response now throws `CmssyGraphqlError` instead of a plain
`Error` - same message, plus `code` (the first error's `extensions.code`) and
`errors`. A `catch` that reads `.message` keeps working; one that needs to tell
`NOT_FOUND` from an outage finally can.

`CLIENT_IP_HEADER_NAME` and `API_TOKEN_HEADER_NAME` are re-exported from
`@cmssy/types` 0.60.0. A site that renders on its own server sends each
visitor's address in the first and a workspace-scoped API token in the second,
and the delivery API then counts its per-IP limits per visitor instead of per
server (CMS-2079). Either header alone, an unscoped token or a token for another
workspace is ignored and the request is keyed by the connecting address as
before. Server-side only - the pair never belongs in a browser fetch.

## 19.3.0

**Nothing to do** - but a block whose locale bucket does not carry every field
now renders the default locale's value for the missing ones instead of nothing.

`getBlockContentForLanguage` used to pick one bucket whole: the active locale's,
else the default's, else the first stored. A bucket that carried `title` but not
`lead` therefore rendered `lead` as `undefined`, even with the default locale's
`lead` sitting next to it. It now merges the default bucket under the active one
per field, so only a field the active bucket actually stores overrides the
default - including a `null`, which stays a deliberate "cleared here".

Content whose buckets all carry the same fields - everything the admin wrote
until now - resolves to exactly the same object as before. This release is what
makes the admin's upcoming sparse write (CMS-1894: a locale bucket holding only
the fields someone translated) readable, and **the admin will start writing that
shape, so a site on 19.2.0 or older will render those fields empty**. Upgrade
before the editor saves in a non-default language.

## 19.2.0

**Delete the type argument** from any `client.query<...>(...)` or
`client.queryScoped<...>(...)` call whose document carries its own types - what
graphql-codegen emits, the file `cmssy types` vendors, or a string you marked
with the new `typedOperation`. Plain query strings behave exactly as before.

**If you wrap the client behind your own generic function**, forward the
arguments instead of re-declaring them. The variables parameter is now a tuple
whose shape depends on the document, and TypeScript cannot resolve that against
a type parameter it has not seen yet:

```ts
// stops compiling - TS2345
function load<R, V>(doc: CmssyTypedDocument<R, V>, vars: Omit<V, "workspaceId">) {
  return client.queryScoped(doc, vars);
}

// either forward the tuple...
function load<R, V>(
  doc: CmssyTypedDocument<R, V>,
  ...rest: VariablesParameter<ScopedVariables<V>, QueryScopedOptions>
) {
  return client.queryScoped(doc, ...rest);
}

// ...or take the client's own parameters
function load(...args: Parameters<typeof client.queryScoped>) {
  return client.queryScoped(...args);
}
```

`VariablesParameter`, `ScopedVariables`, `CmssyOperation` and
`CmssyOperationInput` are exported for this.

```ts
// before - the type argument looked like typing and was the opposite of it
const data = await client.queryScoped<{
  public: { model: { records: CmssyRecordList<"product"> } };
}>(PRODUCTS_QUERY, { modelSlug: "product", limit: 24 });

// after - both halves come from the document
const data = await client.queryScoped(PRODUCTS_QUERY, {
  modelSlug: "product",
  limit: 24,
});
```

`query` and `queryScoped` had two overloads: a typed one taking `(Result,
Variables)` and a string one taking `(T)`. Supplying one type argument failed
the typed overload on arity and fell through to the string one, which accepts
any variables object at all - so a renamed variable, a wrong type and a missing
required variable all compiled, and the delivery API answered 400. The two
overloads are now one signature that infers both parameters from the document.

A call that pins a result over a typed document no longer compiles, which is the
whole point: it pinned `Result` and silently unpinned `Variables`. A call with a
codegen document and a type argument never compiled anyway - a
`TypedDocumentNode` is not a `string` - so the example in `docs/cli.md` was
wrong from the day it was written, and is now correct.

The variables argument is also required when the document declares a variable
you must supply. `client.query(FormDocument)` with no variables is a build
error; a document whose only variable is `$workspaceId` still needs none,
because `queryScoped` injects it.

Two runtime changes, both additive: `typedOperation` is a new export from
`@cmssy/core`, `/react`, `/astro` and `/remix`, and `graphqlRequest` and
`postGraphql` now print a document object you hand them directly, where before
only the client did that and a raw object went into the `query` field.

## 19.1.1

**Nothing to do**, unless `cmssy types` has ever told you to check your slugs.
In that case the slugs were probably fine and the message was wrong.

The command talks to the **delivery** endpoint, which refuses a document before
anything else runs and says why in the response body. The CLI threw that body
away and printed a fixed line naming `CMSSY_ORG_SLUG` and `CMSSY_WORKSPACE_SLUG`
instead. A reader with correct slugs was sent to an environment that was already
correct:

```
$ cmssy types --out graphql/models.ts --check
cmssy: the delivery API answered 400
  check CMSSY_ORG_SLUG and CMSSY_WORKSPACE_SLUG - they form the delivery path
```

What the server had actually said was `Query is too expensive: 35253 exceeds the
delivery budget of 20000 per request.` - a number, a cause, and nothing to do
with slugs. The CLI now repeats the refusal when the body carries one, and keeps
the slug hint only when the body says nothing a reader can use.

A refusal body that is valid JSON but not an object - a bare `null` from a proxy
or a CDN - used to throw a `TypeError` out of the error path, so a failed request
ended in a stack trace rather than the fix line. It is handled.

## 19.1.0

**Nothing to do.** Upgrade and a Next site stops making three identical layout
requests per render, and stops serving a 500 when the delivery API throttles one.

A page that mounts header, sidebar and footer used to issue **three** identical
`PublicPageLayouts` requests per render - the query returns every region and each
slot kept one. They now share a single request per render. Nothing could absorb
that before: these are POSTs, which Next treats as uncacheable, and
`force-dynamic` disables the data cache outright. On a workspace near its
delivery budget this was the difference between a preview that renders and one
that does not.

When the layouts query is throttled (429) or the API is briefly unavailable
(503), `resolveCmssyLayout` now renders the region as empty instead of letting
the error take the whole route down with it. In edit mode the region shows what
happened and how long to wait, so an editor sees a reason rather than a blank
canvas. A visitor sees nothing, which is how a failed block already behaves.
Anything else - a 401, a 404, a network error - still throws.

Calling `resolveCmssyLayoutSlot` yourself is **unchanged**: it still throws on a
throttle unless you pass `onTransientLayoutFailure: "degrade"`. That default is
deliberate. `@cmssy/astro`, `@cmssy/remix` and `loadCmssyRoute` build their own
result and would have swallowed the refusal into an empty region with nothing
said, which is the failure this release exists to remove.

New: `isTransientRequestError` from `@cmssy/core`, and the `CmssyLayoutUnavailable`
type from `@cmssy/react`.

On a React that predates `cache()` - the peer range still allows 18.2 - the
per-render sharing is skipped rather than failing at import, so behaviour there
is exactly what it was.

## 19.0.0

**Add `type` to every `ResolvedMedia` you construct by hand**, then read
[docs/migrations/v18-to-v19.md](docs/migrations/v18-to-v19.md). No codemod -
nothing moved, nothing was renamed.

`ResolvedMedia.type` is now required and `ResolvedMedia.duration` is new. Both
have been on the delivery API since CMS-1970 and CMS-1969; the SDK pinned
`@cmssy/types` below the version that declares them, so **no site could see
either field** no matter how current its SDK was. Reading them does not break -
a required field is a stronger promise than an optional one. Building one does:
every test fixture, mock and seed value now needs a kind.

New alongside it: the `mediaType` and `mediaDuration` helpers, the `MediaType`
union and the `mediaTypeValues` vector, all exported from `@cmssy/core` and
`@cmssy/react`.

If you self-host, **upgrade cmssy before the SDK**. A cmssy older than
2026-10-01 does not send `type`, and this release types it as always present.

The case it unblocks is a mixed gallery. Before this, a resolved media value
told you a URL and alt text and nothing that separated a photo from a clip, so
galleries sniffed the file extension - which fails on a CDN URL that has none.

## 18.0.0

**Delete any branch that reads `accessToken` or `customer` off a form-submit
response**, then read
[docs/migrations/v17-to-v18.md](docs/migrations/v17-to-v18.md). No codemod, no
regeneration, nothing else changed.

Both fields are gone from `CmssyFormSubmitResponse`, and the submit mutation stops
selecting them. Neither has ever carried a value: every return site in the
delivery API's form-submission service sets them to `null`, and the form action
that was supposed to fill them - a form that signs a site member in on submit -
does not exist. Your branch compiled and never ran.

If you wanted the behaviour rather than the field, the site-member auth mutations
return a real token; the form submission never did.

## 17.0.1

**Nothing to do unless you ran `npx @cmssy/codemod v5`.** If you did, re-run it.
It was rewriting imports for 49 of the 85 symbols in its tables to places that do
not export them: 21 to `@cmssy/next/server`, 6 to `@cmssy/next/middleware`, 17 to
`@cmssy/core`, and 5 to `@cmssy/next/client`, an entry point that stopped existing
in 10.0. A run left you with `TS2305: Module '"@cmssy/core"' has no exported
member 'fetchOrderByToken'` and the like. It now leaves those imports where they
are and prints what replaced each one, which is
[v9-to-v10](docs/migrations/v9-to-v10.md) for most of them.

The tables are now resolved against the packages' real exports, so the next
removal turns a test red here instead of turning up in your repo.

## 17.0.0

**Run `npx @cmssy/cli types` and commit the result**, then read
[docs/migrations/v16-to-v17.md](docs/migrations/v16-to-v17.md). Nothing moved and
nothing was renamed, so no import changes and no codemod.

Two hand-written copies of the delivery schema are gone. The generated models
file no longer declares `CmssyLocalized`, `CmssyMedia`, `CmssyFile` and
`CmssyRecordOf` itself - it imports them from `@cmssy/core` and re-exports them,
so your imports are unchanged. Three of the four copies were narrower than the
real shape: `CmssyMedia` was missing `altText` and `transform`, both of which the
delivery API serves, and `CmssyLocalized` omitted `null`. Those two fields are
now readable without a cast.

**Expect new null checks in two places.** `CmssyRecordOf` gained `| null` on
`status`, `createdAt` and `updatedAt`. And `CmssyLocalized` is
`Record<string, string> | string | null` rather than
`string | Record<string, string>`, so **every localized field in every generated
interface** gained `| null` too - that is the bulk of the work, not the three
record members. Anything already passing these to a localizer that takes
`unknown` keeps compiling unchanged.

The form shapes stopped contradicting the schema. Five fields the delivery API
never returns as null were declared nullable and are not any more -
`CmssyFormDefinition.slug` and `.settings`, `CmssyFormSettings.actionType` (now
`"contact" | "custom"`) and `.requireLogin`, `CmssyFormSubmitResponse.message`.
Delete the guards you wrote for them; if you construct a form definition in a
fixture, supply a slug and a settings object. Six localized fields are
`Record<string, string> | string` rather than `string | null` or `unknown`, and
four that were `unknown` have shapes - `options`, `validation`, `defaultValue`
and `fieldType`. If you were casting to read a select field's options, the cast
can go.

`@cmssy/types` also dropped 26 exports no repo imported and the SDK never
re-exported. If you only import from the SDK, that does not reach you.

Two CLI fixes worth knowing. `cmssy types` now names the installed `@cmssy/core`
and the shapes it lacks, on every run including `--check`, instead of leaving
`tsc` to blame `@cmssy/core`. And `cmssy types --check` used to report the
preamble's own members as fields your workspace had deleted - eleven of them, on
an unchanged workspace; it now compares only the model interfaces.

## 16.11.1

**Nothing to do.** `cmssy add block` now says the editor picks the new type up
on the next hot reload. It used to tell you to restart the dev server, which
was never needed - the manifest is read from the running site on every editor
handshake.

## 16.11.0

**Nothing to do** unless a client-side module imports a value from a
`defineCmssyConfig` file. That call now throws in the browser whatever the
config holds - it used to throw only when the config was incomplete, so a
complete one built a draft secret into the bundle in silence. If the throw is
new for you, the import is the bug: import types only, or move the value into a
module a browser build does not touch. A client-side app builds its config with
`defineCmssyRouteConfig` instead.

### A Vite SPA has a config helper of its own

`defineCmssyConfig` requires a draft secret, so it throws in a browser bundle -
which made the SPA recipe in [docs/vite.md](docs/vite.md) fail at its first
step, with an error that blamed the import. `defineCmssyRouteConfig`, exported
from `@cmssy/react` and `@cmssy/react/spa`, takes the two public fields, refuses
a draft secret or a devToken once it is running in a browser, and keeps both on
the server so Vite SSR can still preview drafts. `defineCmssyConfig` now refuses
a browser before it looks at the config at all, and its error names the helper
to use instead. The doc shows the config file, and warns that `apiUrl` wants the
base endpoint, not the delivery URL the dashboard prints.

### `cmssy sync-manifest` prints the endpoint it talked to

The output named the workspace but not the API, so a `.env.local` pointing at
another environment looked like a workspace whose content had vanished. Every
run that talks to the API now opens with `cmssy: <org>/<workspace> at <url>`,
printed before the first request - so a run that fails on the first call still
says where it went.

## 16.10.0

**Nothing to do** unless a pipeline runs `cmssy sync-manifest --dry-run` and
parses its output: it now prints what the push would change, not the manifest
as JSON. Everything else here is additive.

### `cmssy sync-manifest` says what a push does to stored content

`cmssy sync-manifest` compares your build's manifest with the workspace's
before it pushes, and says what the push does to stored content. It lists
removed block types with the pages that still use them, removed fields,
reshaped types and region settings, added types, and the stored values the
relocation would move. A move that would drop a stored value (a translation
or a differing copy) stops the push with exit code 1. `--allow-lossy` accepts
it. Removed types and fields only warn. The push is guarded by the hash it
compared against, so a manifest that changed meanwhile is never overwritten.
`cmssy link` creates a manifest only when the workspace has none, even if one
appears between its check and its push.

Needs the cmssy admin API with `blockManifest.impact` (CMS-1879). New page:
[Renaming or removing blocks safely](docs/building-blocks/renaming-and-removing-blocks.md).

### React + Vite renders cmssy content

A plain React + Vite app - an SPA from `npm create vite`, or Vite SSR - had no
supported path. Whole-page rendering was `CmssyServerPage` / `CmssyServerLayout`,
which are async Server Components: a client-only app cannot render them, and
classic SSR cannot either. Meanwhile the Remix and Astro scaffolds each carried
their own copy of the same synchronous block loop, which is the shape that was
missing from the package.

- `loadCmssyRoute(config, options)` - one await that returns the page, the
  layout groups, the language and the resolved content and loader data of every
  block, for every configured region. Framework-free: it runs in a browser, in
  `entry-server`, or in a test.
- `CmssyBlocks` and `CmssyLayoutRegion` - synchronous components that render
  that data. The scaffolds now use them instead of their own copies.
- `@cmssy/react/spa` - `useCmssyRoute` and `CmssyRoute` for a client-only app.
  Both keep the newest answer: a load already in flight when the path changed
  cannot overwrite the new one.

Checked against a live workspace: the SPA renders a published page in the
browser with no proxy, the same route data server-rendered and hydrated produces
no hydration warning, and the delivery API answers a cross-origin preflight with
`Access-Control-Allow-Origin: *`. See [docs/vite.md](docs/vite.md), which also
names what an SPA gives up - SEO, sitemap, and draft preview.

## 16.9.1

**Nothing to do.** Documentation only - no code changed in any package.

`@cmssy/core` had no README on npm at all, so the page for the package most
consumers install was empty. It has one now, and it answers the question the
empty page could not: **pinning the package does not pin the API.**

The package version covers this client. The cmssy delivery API is a hosted
service whose GraphQL schema can change on any deploy, without a release here,
and there is no dated API version to pin - the delivery endpoint has no version
segment. What protects you is named on the page, and so is what does not exist
yet: no guaranteed deprecation window, no minimum notice period.

The short form of that section is also on `@cmssy/next` and `@cmssy/react`.

## 16.9.0

**Astro and React Router get the block data route** (CMS-1803). 16.7.0 shipped
it for Next only, on the reading that the other adapters had no edit signal a
POST could carry. 16.8.0 removed that premise - the signal is a token minted by
the verified page, and nothing about it is framework-specific.

```ts
// src/pages/api/cmssy/block-data.ts  (astro)
export const POST = createCmssyBlockDataEndpoint(cmssy, blocks);

// app/routes/api.cmssy.block-data.ts  (react router)
export const action = createCmssyBlockDataAction(cmssy, blocks);
```

`loadCmssyPage` and `createCmssyLoader` now return `blockDataToken` on a
verified editor request; pass it to the bridge as
`edit={{ editorOrigin, blockDataToken }}` and a block with a `loader` re-runs
while you configure it, instead of staying frozen until the page is saved.

The verification itself - the `draftSecret` guard, the token check bound to the
page slug - moved into `@cmssy/react` as `createBlockDataHandler`, and all three
adapters wrap that one function. Nothing to change if you are on Next:
`createCmssyBlockDataRoute` keeps its name and behaviour.

**An unknown field option now names the mistake** (CMS-1805). Writing an option
a field does not have used to fail with the mechanism rather than the error:

```
Type 'false' is not assignable to type 'never'.
```

It now says which field and which key:

```
Type 'false' is not assignable to type '"fields.number has no option: test"'.
```

Same code refused, same code accepted - only the message changed.

## 16.8.0

**Security: the block data route in 16.7.0/16.7.1 does not authenticate. Upgrade,
or unmount it** (CMS-1804).

`createCmssyBlockDataRoute` gated on `isCmssyEditMode()`, which reads the
`x-cmssy-edit` request header. That header is trustworthy only on routes the
proxy covers - `createCmssyProxy` strips any inbound value and re-sets it after
verifying the request - and the matcher every example ships excludes `/api/*`:

```
matcher: ["/((?!_next/|api/|.*\\..*).*)"]
```

So on an API route the header was whatever the caller sent:

```
POST /api/cmssy/block-data                       -> 403
POST /api/cmssy/block-data -H 'x-cmssy-edit: 1'  -> 200 and your catalogue
```

Anyone could run your block loaders with their own content. The context is built
with `isPreview: true`, so a loader that branches on preview to read drafts
served them, and loader arguments arrived unvalidated. **If you mounted the route
on 16.7.0 or 16.7.1, take this release or delete the route file.** Nothing else
in the SDK is affected: every other caller of `isCmssyEditMode()` is a page
route, which the proxy does cover.

**What replaces it.** The signal is now minted by the page that was verified
rather than read from the environment. `createCmssyPage` mints a short-lived
HMAC over your `draftSecret`, bound to that page's slug, and passes it to the
editor through `edit.blockDataToken`; the client sends it as
`x-cmssy-edit-token`; the route verifies signature and expiry. Nobody without
the secret can produce one, and a leaked token is good for one page until it
expires (12h by default).

Nothing to change in your app beyond the upgrade - `createCmssyPage` mints and
the SDK carries it. The route now answers 500 rather than running if
`config.draftSecret` is unset, because without it there is nothing to verify.

This also unblocks astro and remix (CMS-1803). `mintCmssyEditToken` and
`verifyCmssyEditToken` are exported from `@cmssy/core`, so any adapter can mint
on its verified edit page and verify in its own route - the Next-only limitation
in 16.7.0 was a consequence of picking an ambient signal, not a property of
those adapters.

## 16.7.1

**Fixes a relation field losing its value on the block data route** (CMS-1800).

Nothing to do beyond taking the patch. 16.7.0's route worked for every block
whose loader reads plain fields, and silently ignored a `fields.relation` the
loader filters on - a product grid pinned to a category returned the whole
catalogue.

`resolveRelationContent` assumed it only ever sees raw stored ids, which is true
on the SSR path. Anything else - including content that has already been through
it once - fell to a `delete`, so the loader saw no category at all. It now keeps
a value that already carries an `id`, and re-reads the record for it. The editor
also sends the route the same raw content SSR gets, rather than the resolved
view, so the two paths take the same input.

Caught by running the route against the live demo catalogue: a bare id filtered
to 8 bearings, the resolved object returned 8 pneumatics.

## 16.7.0

**The editor can resolve a block's loader while you edit it** (CMS-1800).

Mount one route. Without it nothing breaks - a loader block keeps behaving
exactly as it did in 16.6.0 - but with it the editor stops lying to you.

```ts
// app/api/cmssy/block-data/route.ts
import { createCmssyBlockDataRoute } from "@cmssy/next/server";
import { cmssy } from "@/cmssy.config";
import { blocks } from "@/cmssy/blocks";

export const POST = createCmssyBlockDataRoute(cmssy, blocks);
```

What it fixes. A block with a `loader` was resolved once, server-side, over the
blocks the server had fetched. The editor patches **content** over the bridge and
cannot run server code, so:

- a block you had just added had no `data` at all - a product grid keyed off
  `data.items` rendered nothing, and there was no way to tell that from a
  category that happens to be empty;
- changing the field the loader reads - a category, a limit, a sort - changed
  nothing until you saved the page and the frame reloaded.

The route answers **only a verified editor request**, the same signal
`createCmssyPage` uses to decide it is being framed; anything else gets a 403. It
never runs for a public visitor. Requests are debounced, so a burst of keystrokes
costs one loader run, and a page may carry at most 50 blocks per request.

Mount it somewhere else and tell the bridge where:
`edit={{ ...edit, blockDataUrl: "/your/path" }}`.

Outside Next, `handleBlockDataRequest` from `@cmssy/react` is the
framework-agnostic half - it takes the parsed body and your blocks and returns
the `Response`. It does not authenticate, and on astro and remix you cannot yet
write that check: the Next adapter's proxy turns a verified edit request into a
request header that survives to every route, while those two carry the edit
signal in the page URL and re-verify it per request, so a POST from the framed
page arrives with nothing to check (CMS-1803). Only the Next route ships ready
to mount.

**A block that renders nothing is reported as invisible.**

Nothing to do. The editor already had an invisible-blocks notice, and the
detector already walked each block for painted copy and media - but a block whose
component returned `null` has neither, and the final `return true` was reading
that as "decorative, therefore fine". An empty wrapper vouched for itself. It is
now judged on whether it occupies any space, so the block you cannot see is the
block the editor names.

## 16.6.0

**A field's options are scoped to the field** (CMS-1797).

Nothing to do. Every existing block compiles unchanged - 1824 `fields.*` calls
across the cmssy repos were checked, and none of them passes an option its
field does not read.

16.5.0 stopped a key that no field has. This stops a key that _this_ field does
not have. Every builder took the same flat `FieldOptions`, which spans every
field type, so a text field accepted a media field's crop and a repeater's
bounds:

```ts
// compiled clean before, and pushed two keys nothing reads
heading: fields.text({ label: "Heading", aspectRatio: "16:9", minItems: 3 }),
```

Each builder now takes only the options its own field reads - `options` on
select/radio/multiselect, the crop and upload constraints on media, bounds and
`itemSchema` on repeater, `maxColumns` on table, `pageType` on pageSelector -
and a key outside that set is a compile error rather than a manifest key the
editor drops on the floor. `fields.table` gets its own builder; it had been
sharing the plain one.

If one of your fields does stop compiling, the key was never doing anything:
delete it, or move it to the field that reads it.

## 16.5.0

**A typo in a field option no longer compiles** (CMS-1797).

Nothing to do unless your build starts failing - in which case it just found
a bug that had been silently live. Until now this typechecked:

```ts
logo: fields.media({ label: "Logo", localised: false }),
```

The key rode along into the pushed manifest, cmssy ignored it, and the field
stayed per-language with nothing to say so. Every `fields.*` builder took
`<const O extends FieldOptions>`, and TypeScript does not excess-property-check
an object literal it infers into a bare type parameter: `O` widened to include
the misspelt key and still satisfied the constraint. A wrong _value_ was caught;
a wrong _key_ was not.

The exactness now lives in the constraint, so an unknown key fails at the call
site and points at the line:

```
error TS2322: Type 'false' is not assignable to type
'not an option this field accepts'.
```

This covers every builder, `fields.relation` included, which additionally
accepts `model`, `mode`, `multiple`, `sort` and `limit`. Correctly spelled
schemas infer exactly as before - the literal inference the builders exist for
(a select's own values, a repeater's row shape, `required` narrowing content) is
untouched.

If a build breaks, read the key it names: it was never doing anything.

## 16.4.0

**A field can declare itself the same in every language** (CMS-1789; the
platform side is CMS-1784).

Nothing to do unless you want it. A block field that carries no language -
a logo, an icon, an external URL, a brand colour picked as content rather
than style - can now say so:

```ts
logo: fields.media({ label: "Logo", localized: false }),
```

cmssy then stores that value once instead of once per locale, and folds it
into every locale before delivery, so **your component is unchanged**: it
still reads `content.logo` and never learns the field is shared. The editor
draws it in the content tab with a padlock, once.

The flag is independent of `tab`. A `style` or `advanced` field is already
one value per block, so it is ignored there.

Flipping the flag on a field that already has content is handled by the
platform: values are collapsed into one on the way in and fanned back out
into every locale if you flip it back, on the manifest push that changes it.

`@cmssy/types` moves 0.43.0 → 0.49.0, which is what carries the flag.

## 16.3.0

**The first ten minutes on a fresh app no longer end in a dead end** (CMS-1769,
part of the onboarding epic CMS-1764).

- `cmssy init` on a `create-next-app` scaffold used to refuse to write the
  cmssy root layouts because `app/layout.tsx` outranked them, and left
  `app/page.tsx` shadowing `/`. It now moves both to `.cmssy-backup/` and
  carries the old layout's global CSS imports and `metadata` export into BOTH
  cmssy root layouts. Fonts and providers are printed as yours to port.
- `cmssy link` pushes the block manifest right after writing `.env.local` when
  the app has a `cmssy/blocks.ts`, so the editor palette is populated before
  the first deploy. A `--preview-url` on localhost no longer aborts the whole
  link: the shared preview URL is left alone and the note points at the
  editor's dev-mode switch.
- The edit diagnostics page tells a localhost dev server to toggle dev mode in
  the editor instead of pasting `http://localhost:3000` into the shared
  preview URL that every editor in the workspace uses.
- `@cmssy/next` in development renders "Nothing published yet at /path" with
  a link to the editor where the site used to 404 with no clue; production
  still returns a 404.
- Every delivery request now carries `user-agent: @cmssy/core/<version>`, so
  the dashboard's setup card can tick "connect" the moment your app makes its
  first real request. Browsers ignore the header; server renders send it.

**Do I have to do anything?** No. Bump all `@cmssy/*` packages together.
Apps that already worked around the old `init` notes keep working.

## 16.2.1

**Every render on Astro, Remix and the React server paths paid one extra
metered request.** `@cmssy/core` built a fresh client for each relation and
form resolution, and each client resolved the workspace id on its own - a
site-config round trip per render on top of the reads that actually fetch
content (CMS-1618). The Next adapter hid it behind its own site-config read
and passed the id down; everything else did not.

The workspace id is now cached once per `apiUrl`, `org` and `workspaceSlug`
inside `@cmssy/core`, shared by every client built from that config. The
site-config read `resolveSiteLocales` already makes primes it, so a render that
reads locales never asks again. A failed resolution is not remembered - the
next caller retries.

**Do I have to do anything?** No. Bump the adapter you use and the extra
request disappears from your usage gauge.

## 16.2.0

**Nothing to do.** `fields.media()` takes `aspectRatio` and `aspectRatios`
(CMS-1701).

- `aspectRatio` is the ratio the block renders at: a preset such as `"16:9"`,
  any `"W:H"` string or `{ w, h }`, integer sides up to 9999. cmssy reads it
  off the pushed manifest and, when a reference carries no crop of its own,
  resolves the image to `fit: cover` at that ratio - width from the asset,
  height derived - so the block gets the shape it declared before an editor
  touches the crop.
- `aspectRatios` is the list an editor may choose from in the crop tool. Its
  first entry is the delivery default when `aspectRatio` is absent.

Both ride on `@cmssy/types` 0.43.0, which every package now pins. A block that
declares neither behaves exactly as before, and a manifest that carries the
option is accepted by every cmssy release; the resolver side lands with the
same ticket.

## 16.1.1

**The editor's "mounted but painting nothing" notice fired on phones for any
header that hides its desktop navigation.** `@cmssy/react` judged a block by
the share of its text that paints, and counted copy under `display:none` as
unpainted - so a header with seven `md:flex` links and a hamburger crossed the
line the moment the canvas got narrow (CMS-1747). The notice blamed the
animation provider; nothing was wrong with it, the edit route or the data
cache.

Copy and media that the current viewport does not lay out are no longer
candidates. The detector judges what is laid out by its effective opacity, as
before, and a block whose copy is entirely hidden on this viewport is left
alone. `visibility:hidden` still reads as unpainted, since that is what an
unrun `autoAlpha` tween leaves behind.

**Do I have to do anything?** No. Bump `@cmssy/react` (or the adapter that
carries it) and the notice stops appearing.

## 16.1.0

**Nothing to do.** Three additions to `@cmssy/next`, all opt-in (CMS-952).

- `createCmssyPage(..., { cache: { revalidate, tags? } })` and
  `<CmssyLayoutSlot cache={...} />` put the SDK's own delivery reads into the
  Next data cache, tagged `cmssy-content`. Published reads only: draft mode, a
  verified editor request and the dev preview keep reading live. This is what
  the 2026-07-13 `DYNAMIC_SERVER_USAGE` incident was missing - a statically
  declared catch-all whose fetches were not cacheable.
- `createCmssyRevalidateRoute({ secret })` from `@cmssy/next/server` mounts the
  `content.changed` webhook endpoint: it verifies the delivery and expires
  `cmssy-content`, so a publish shows on the next request instead of after
  `revalidate` seconds. `cmssy init` now writes it as
  `app/api/revalidate/route.ts` next to the draft route, and `.env.example`
  lists `CMSSY_WEBHOOK_SECRET`.
- `cmssyCachedFetch({ revalidate })` from the root for your own delivery
  queries, and `CMSSY_CONTENT_TAG` if you expire the tag yourself.

`@cmssy/react`'s `resolveCmssyLayoutSlot` accepts `fetch`, the same option the
core client already had, so the adapter needs nothing framework-specific from
core.

## 16.0.0

**`form.settings.enableCaptcha` is gone.** cmssy stored it, defaulted it, put a
toggle in the admin editor - and no submit path ever read it (CMS-1600). A form
with the toggle on was not protected by anything, so the field told you
something that was not true.

You have to act only if you read it. Two shapes to look for:

```ts
// gone - the field is no longer selected, and no longer on the type
if (form.settings?.enableCaptcha) renderCaptcha();

// gone - CmssyFormSettings no longer declares it (@cmssy/types 0.41.0)
const enabled: boolean | null = settings.enableCaptcha;
```

There is no replacement flag to switch to, because there was never an
enforcement behind it. If you want a captcha on a cmssy form, it is a real
feature and not a flag: it needs a provider, a secret, a token argument on
`SubmitFormInput` - which today is `{ data: JSON!, website: String }`, with
nothing to verify - and a verification call on the backend.

`requireLogin`, the other half of that ticket, **is** enforced and stays.

Deploy against a backend that still serves the field or one that has removed
it - a query that selects fewer fields is valid against both, so this release
is safe to ship ahead of the backend.

## 15.0.0

**One word for layout regions: `position` is now `region`, everywhere.** The
SDK, the GraphQL API, the admin editor and the MCP tools renamed in lockstep
(CMS-1709). Nothing else changed - this is a pure vocabulary release.

You have to act. Run the codemod, then sweep the renames it cannot reach:

```bash
npx @cmssy/codemod v15 ./
```

- `defineBlock({ layoutPositions })` -> `defineBlock({ layoutRegions })`
- `CmssyLayoutSlot` / `CmssyServerLayout` / `CmssyEditableLayout` /
  `CmssyLazyLayout` take `region=` instead of `position=`
- `resolveCmssyLayout(cmssy, { region })`, `resolveEditorLayoutBlockData({ region })`
- `CmssyLayoutGroup.region`; astro/remix loaders take `regions` instead of `positions`
- `@cmssy/types`: `LayoutRegionId` replaces `LayoutPosition`,
  `TemplateLayoutRegion` replaces `TemplateLayoutPosition` (0.40.0)
- bridge + manifest keys: `layoutRegion` / `layoutRegions`, DOM attribute
  `data-layout-region`

Deploy against a backend serving the renamed schema - the delivery query now
selects `region`, and the manifest push sends `layoutRegions`. Full guide:
[docs/migrations/v14-to-v15.md](docs/migrations/v14-to-v15.md).

## 14.2.0

**The block and layout manifest is pushed at deploy time, not only from the
editor.** Until now the manifest - block types, their schemas, the layout
regions and their settings schemas - reached cmssy only when someone opened the
editor canvas: a deploy that added a region or a setting was invisible in
`/layouts` until then. `cmssy sync-manifest` pushes it from the build:

```json
{
  "scripts": {
    "build": "next build",
    "postbuild": "cmssy sync-manifest"
  }
}
```

It loads the same `cmssy/blocks.ts` and `cmssy.config.ts` the app renders from,
serializes them with the very functions the `cmssy:ready` handshake uses - now
exported from `@cmssy/core` as `blocksToSchemas`, `blocksToMeta`,
`layoutRegionsToBridge` and the folded `buildBlockManifest` - and calls
`blockManifest.save` with `CMSSY_API_TOKEN`. The token's user needs
`PAGES_EDIT` in the workspace; a missing token, a missing permission, a
workspace the token cannot reach and a manifest the backend refuses are each
reported as exactly that, with a non-zero exit. The push is idempotent: the
backend hashes the manifest and skips the write when nothing changed.
`--dry-run` prints the manifest and touches nothing. Docs:
[the CLI](docs/cli.md#cmssy-sync-manifest-cmssycli), [wiring](docs/wiring.md#9-push-the-manifest-from-the-build).

Nothing to do for an app that does not add the step - the editor handshake
keeps pushing the manifest as before. `@cmssy/react` still exports the
serializers from its registry; they are re-exports of `@cmssy/core` now.

## 14.1.0

**Layout blocks know which page they are on.** `context.page` is no longer
"absent for layout blocks": a layout block's loader and component get the page
the layout was resolved for - `{ slug, path }`, plus `id`/`pageType` when the
caller had the page fetched. `path` is the slug split into segments without a
locale prefix, so a docs sidebar reads `context.page.path` instead of the app
threading `appContext={{ path }}` through both routes by hand.
`CmssyServerLayout`, `CmssyEditableLayout`, `CmssyLazyLayout`,
`resolveEditorLayoutBlockData` and `resolveLayoutBlockData` take an optional
`page`; `CmssyLayoutSlot` and `resolveCmssyLayoutSlot` fill it in from the
routed path (or the explicit `page` slug), and `loadCmssyPage` /
`createCmssyLoader` return it as `pageContext` for the Astro and React Router
slots to pass on. Nothing to do unless a layout block reads `context.app.path`
for this - switch it to `context.page.path` and drop the prop.

**`CmssyLayoutSlot` shows you what it fetched.** The slot takes a render prop:

```tsx
<CmssyLayoutSlot
  config={cmssy}
  blocks={blocks}
  position="sidebar"
  path={path}
  editMode={false}
  editable={EditableLayout}
>
  {({ groups, settings, element }) =>
    groups.some(
      (g) => g.position === "sidebar" && g.blocks.some((b) => b.isActive),
    ) ? (
      <aside style={{ width: settings?.width }}>{element}</aside>
    ) : null
  }
</CmssyLayoutSlot>
```

`groups` are the page's layouts, `settings` the region's authored values (typed
through `CmssyRegionSettingsOf<typeof cmssy, "sidebar">` when `config.layout`
is declared, `null` when nothing was authored) and `element` is exactly what
the plain form renders - public or editable, editor data already resolved. One
fetch serves gating, settings and rendering, in both modes; the second
`layouts` request a route used to make just for `settings` goes away. The
plain form is unchanged.

`resolveCmssyLayout(config, { position, path | locale, blocks, editMode,
editable?, appContext?, retry? })` is the same as a function -
`{ groups, settings, page, locale, defaultLocale, enabledLocales, element }` - for a route that needs
the data before it can decide on its shell. Exported from `@cmssy/next/server`
(with the Next retry default), `@cmssy/astro`, `@cmssy/remix` and
`@cmssy/react`. In edit mode it needs `editable` and refuses without it.

**Migration - `context.page.id` is now optional.** `@cmssy/types` 0.39.0 makes
`CmssyBlockPage.id` optional: a page block still always has it, a layout block
receives `page` without `id` unless the caller had the page fetched. Code that
reads `context.page?.id` as a `string` no longer type-checks - guard it
(`if (!context.page?.id) return null`). `path: string[]` is new;
`BuildBlockContextExtra.page` accepts a partial page.

**`preview` on the layout slot.** A `draftMode()` visitor wants the draft
chrome rendered server-side, which is neither `editMode` (client-side editable,
no chrome in the HTML) nor the published layouts. `CmssyLayoutSlot`,
`resolveCmssyLayout`, `resolveCmssyLayoutSlot` and `CmssyServerLayout` take
`preview?: boolean`: the layouts are fetched with the draft secret, rendered
with `CmssyServerLayout`, and the loaders run with `context.isPreview`.

## 14.0.0

**A region's settings are yours to declare, exactly like a block's props.** A
region in `defineCmssyLayout({ regions })` takes an optional `settings` schema
built from the same `fields.*` builders a block uses for `props`:

```ts
export const layout = defineCmssyLayout({
  regions: [
    { id: "header", label: "Header" },
    {
      id: "sidebar_left",
      label: "Aside",
      settings: {
        showOnMobile: fields.boolean({ label: "Show on mobile" }),
        width: fields.number({ label: "Width (px)", required: true }),
      },
    },
  ],
});
```

The editor's Layouts page renders a form from that schema per region, stores
the values as JSON and delivers them as `settings` on each layout group -
`CmssyRegionSettings<typeof layout, "sidebar_left">` is the typed value
object (`{ showOnMobile?: boolean; width: number }` above), inferred the same
way block content is inferred from `props`. A region without `settings` has
no settings at all. The edit page announces the schema in `cmssy:ready`
alongside the region ids, serialized the way block props are. Needs the
admin side, live on cmssy.io: the `PublicPageLayouts` query a 14 site sends
selects `settings` as a scalar, and a backend without CMS-1704 answers it
with a 400 on every page that mounts a layout slot.

**Breaking:** cmssy no longer invents region settings. `CmssyLayoutSettings`
(`{ desktopWidth, mobileBehavior }`) is gone from `@cmssy/core`, `@cmssy/react`
and `@cmssy/types`; `CmssyLayoutGroup.settings` is now
`Record<string, unknown> | null` - the values of the schema you declared, or
`null` when nothing was authored. The public `layouts` query selects
`settings` as a bare JSON scalar. `@cmssy/types` moves to 0.38.0.

**Do I have to do anything?** Only if your own code read
`group.settings.desktopWidth` / `mobileBehavior` - nothing in the SDK ever
did, and cmssy never rendered them. Declare the settings your regions need,
read them back typed with `CmssyRegionSettings`, and if you wrote your own
`PublicPageLayouts` operation drop the `{ desktopWidth mobileBehavior }`
sub-selection. [Migration guide](docs/migrations/v13-to-v14.md).

## 13.0.1

**`CmssyLayoutSlot` in `@cmssy/next` fetched the root page's layouts for every
route.** The slot defaulted `page` to `/` before handing off to
`resolveCmssyLayoutSlot`, so the resolver's own fallback - the slug it derives
from the routed `path` - never ran. A header set on a section, or a sidebar a
page inherits from its parent, rendered only if the root page carried the same
blocks; with an unpublished root the slot rendered nothing at all. Astro and
Remix were not affected: they call the resolver directly.

The slot now passes `page` only when you set it. With `path`, leave it out and
the routed path decides, which is what the docs described all along. With the
`locale` form there is no path to derive a slug from, so the resolver still
falls back to `/` - pass `page` there to name the page.

**Do I have to do anything?** No. If you had worked around this by passing
`page` next to `path`, you can drop it.

## 13.0.0

**Layout regions are yours to declare.** `defineCmssyLayout({ regions })` in
`cmssy.config.ts` names the places a layout block can live on your site - a
header, a footer, a sidebar, a cookie bar - and the editor's Layouts page shows
exactly those, nothing else. `CmssyLayoutSlot`'s `position` is typed to the
ids you declared (`CmssyRegion<typeof layout>` is that union for your own
code), so a slot for a region you never declared does not compile. The edit
page announces the declaration to the editor in `cmssy:ready`; Next does it
inside `createCmssyPage`, Astro and React Router hand it back as
`layoutRegions` for you to pass to `CmssyEditor`.

**Breaking:** `layoutPositionValues` is gone from `@cmssy/core` and
`@cmssy/react`, and `LayoutPosition` is `string` instead of the six-name
union - cmssy no longer knows a fixed list of positions. `@cmssy/types` moves
to 0.37.0. The declaration files now use a `const` type parameter, so the
consumer needs TypeScript 5.0 or newer.

**Do I have to do anything?** Add `layout` to your config (a site without it
keeps the old `header` + `footer` pair), replace `LayoutPosition` /
`layoutPositionValues` in your own code with `CmssyRegion<typeof layout>` /
`layout.regions`, and on Astro or React Router pass `layoutRegions` through to
`CmssyEditor`. [Migration guide](docs/migrations/v12-to-v13.md). `cmssy init`
scaffolds all of this from 13.0.0 on.

## 12.14.2

**The same fix as 12.14.1, one level up: `cmssy init`'s Astro and Remix
scaffolds rendered _layout_ blocks with neither `data` nor `resolvedContent`.**
A header or footer block with a loader or a relation field looked right in the
editor and wrong on the live site - the edit branch of the generated
`cmssy/layout-slot.tsx` passed both halves, the public branch passed neither.
Next apps were never affected: `CmssyServerLayout` resolves per block itself.

Both scaffolds now resolve the layout positions where `await` is already
available - the Astro frontmatter and the Remix loader - with
`resolveEditorLayoutBlockData`, which has been public API of `@cmssy/react` all
along. Nothing in `@cmssy/react`, `@cmssy/astro`, `@cmssy/remix` or
`@cmssy/next` changed.

**Do I have to do anything?** Nothing if you scaffold with 12.14.2 or later,
nothing for a Next app, and nothing if your header and footer blocks read only
plain fields. A site scaffolded earlier that puts a loader or a relation in a
layout block keeps rendering it unresolved until you copy the fix in:

- `cmssy/layout-slot.tsx`: the public branch passes
  `data={data?.[block.id]}` and `resolvedContent={resolvedContent?.[block.id]}`
  to `CmssyBlock`.
- Astro `src/pages/[...path].astro`: call `resolveEditorLayoutBlockData` for
  each position and pass the result into that position's `LayoutSlot`.
- Remix `app/routes/page.tsx`: resolve both positions in the loader on the
  public path, keep using the adapter's `editorData` on the edit path, and read
  one map in the component.

Scaffold a throwaway app with the new CLI and diff those files against yours.

## 12.14.1

**`cmssy init` scaffolded an Astro or Remix site whose blocks never got their
resolved content.** The generated page rendered `<CmssyBlock>` with neither
`data` nor `resolvedContent`, so every block fell back to the raw stored
bucket. Three things silently did not happen: no block loader ran, so `data`
was always `undefined`; `resolveRelationContent` never ran, so a
`fields.relation` or `fields.pageSelector` reached the component as the bare id
string it is stored as, not the record its type promises; and
`normalizeBlockContent` was skipped, because `CmssyBlock` only normalizes when
it was handed a schema. Nothing threw. The page rendered, with the wrong
content.

The Next scaffold was never affected - `CmssyServerLayout` resolves for it.

Both scaffolds now call `resolveEditorBlockData` and pass **both** halves of
what it returns. `{ data, content }` are different things: `data` is the
loaders' output, `content` is the resolved content. Taking only `.data` is the
same bug wearing a different shape.

**Do I have to do anything?** Nothing if you scaffold with 12.14.1 or later,
and nothing for a Next app. A site scaffolded with 12.14.0 or earlier keeps
rendering unresolved content until you copy the fix in - `cmssy init` writes
these files once and never touches them again:

- Astro: `src/pages/[...path].astro` destructures `const { data: blockData,
content: blockContent } = await resolveEditorBlockData({...})` and passes
  `blockContent` into `src/components/Blocks.tsx`, which sets both
  `data={blockData[block.id]}` and `resolvedContent={blockContent[block.id]}`.
- Remix: `app/routes/page.tsx` wraps `createCmssyLoader` so the loader returns
  `blockData` and `blockContent`, and the component passes both down.

Scaffold a throwaway app with the new CLI and diff those files against yours.

## 12.14.0

**`no-server-config-in-client` no longer needs you to have called
`defineCmssyConfig`.** The rule decided a module was "the config" by finding
that call or an import of `@cmssy/next/server`. An app that builds the object
itself - importing the type, calling nothing - matched neither, so the rule
walked its imports, found nothing, and reported nothing. Measured on a live
consumer: a `"use client"` component importing `{ cmssy }` from its config
linted clean, with every value in that object `""` in the browser.

A `CMSSY_*` variable is server-only by construction, because the bundler inlines
`NEXT_PUBLIC_*` and nothing else. Reading one is now what marks a module as the
config, whatever the module calls:

```ts
// reported from a client component from 12.14.0 - it was silent before
export const cmssy: CmssyConfig = {
  org: process.env.CMSSY_ORG_SLUG ?? "",
  draftSecret: process.env.CMSSY_DRAFT_SECRET ?? "",
};
```

The same read **inside** a client component is reported too, on the read itself:
it evaluates to `undefined` in the browser, and a draft secret must never be a
`NEXT_PUBLIC_` name to make it work.

**Do I have to do anything?** Lint may now fail where it passed, and every hit is
a value that is empty or `undefined` in the browser today. Import the type
instead of the value, or move the read into a server component and pass the
result down as a prop. `NEXT_PUBLIC_CMSSY_*` reads are untouched.

## 12.13.0

**`cmssy init` wires the lint rules into your eslint config.** The two rules
that catch what a build cannot - server config pulled into a client bundle, and
a provider mounted on the public root but not on `/cmssy-edit` - were opt-in.
`init` wrote no eslint config and added no plugin, so the only static detector
for a blank editor preview reached you if you read `wiring.md`.

`init` now adds `@cmssy/eslint-plugin` to `devDependencies` and appends
`...cmssy.configs.recommended` to the default export of your flat config - an
array literal, a named const, `defineConfig([...])`, or a variadic builder like
`tseslint.config(...)`. An app that lints but has no config of its own gets an
`eslint.config.mjs`. Your config is never overwritten, not even with `--force`,
and a second run changes nothing. What it cannot edit - a legacy `.eslintrc`, a
CommonJS config, a config with no default export - is printed with the lines to
paste.

**New: `cmssy.configs.standalone`.** `configs.recommended` declares no `files`
and no parser, so it inherits whatever your config already lints. In a config
that is _only_ cmssy rules that means it fires nowhere: eslint lints `.js` by
default and skips every `.tsx` layout the parity rule is about. `standalone` is
that preset plus the TypeScript parser, the ts/tsx patterns, and the build
directories eslint does not ignore on its own. It is what `init` writes.

Nothing to do on an existing app. Rerun `npx @cmssy/cli init` in one to have
the rules wired for you - it skips every file it already wrote and only
touches the eslint config. `@typescript-eslint/parser` is now a dependency of
`@cmssy/eslint-plugin` rather than a dev one, because a preset that ships a
parser has to bring it.

## 12.12.0

**`nextRetryMode()` is exported.** 12.11.0 taught the Next adapter to tell a
build from a visitor, but kept the check to itself. An app that queries the
delivery API through its own gateway - one `publicRequest` feeding
`generateStaticParams`, `generateMetadata` and a dynamic route - had no way to
ask the same question, so it had to hardcode a mode that is wrong half the time
or reimplement the env check by hand.

```ts
import { nextRetryMode } from "@cmssy/next";

graphqlRequest(cmssy, query, variables, {
  public: true,
  retry: nextRetryMode(),
});
```

Nothing to do if you only use `createCmssyPage` / `CmssyLayoutSlot` - they
already called it internally. `NEXT_BUILD_PHASE` is exported alongside it.

## 12.11.0

**Retry now knows whether a build or a visitor is waiting.** Until now there was
one default for two opposite situations. A build should wait out a
`Retry-After: 45` - a page arriving 45s late is cheaper than a failed deploy. A
visitor should not: holding their request open for 45s to maybe avoid an error
page is the worse outcome. Both got the build's answer.

`retry` now takes a mode as well as a policy:

```ts
retry?: "build" | "interactive" | RetryPolicy | false;
```

|                             | `build` | `interactive` |
| --------------------------- | ------- | ------------- |
| retries                     | 4       | 2             |
| honours `Retry-After` up to | 60s     | 1s            |
| total waiting               | 180s    | 2s            |

**You should not have to pick.** Each adapter defaults to the mode that matches
its call site:

- `createCmssyPage` and `CmssyLayoutSlot` read `process.env.NEXT_PHASE` - `build`
  during `next build`, `interactive` when the same code serves a dynamic route.
  Nothing to configure.
- `createCmssyLoader` (Remix) defaults to `interactive`, because a loader runs per
  request. Prerendering with React Router 7? Pass `retry: "build"`.
- `loadCmssyPage` (Astro) reads a new `prerendered` option. Pass
  `prerendered: Astro.isPrerendered` and it picks correctly; omit it and you get
  `build`, which is Astro's own default output.

**What to check:** if you render on demand, a sustained 429 now surfaces as an
error in seconds instead of a request that hangs for a minute. That is the point
of the change, but it is a behaviour change - if you would rather keep waiting,
pass `retry: "build"` explicitly.

Three things the modes needed in order to mean anything, all available on a
`RetryPolicy` of your own:

- **`maxTotalWaitMs`** - a wall-clock budget across all attempts, not just per
  attempt. When it runs out the call surrenders and `CmssyRequestError.waitedMs`
  tells you how long it spent.
- **`throttleBaseDelayMs`** - a 429 is not a 503. A transient error resolves in
  milliseconds; a throttle needs the rate-limit window to roll over. They now get
  different base delays.
- **Full jitter** on the backoff, plus a bounded spread on a honoured
  `Retry-After`. The delivery API answers the same window-aligned value to every
  caller, so without it parallel workers wake in the same millisecond and
  re-throttle each other.

Every scheduled retry is now logged with its label and attempt number. A build
that suddenly takes minutes instead of seconds says why in its own log.

## 12.10.0

**Retry is no longer a Next-only option.** 12.9.0 gave `createCmssyPage` a
`retry` policy and left the other adapters without one - so an Astro or Remix
site had no way to raise the ceiling, cap the wait, or turn retries off. It also
missed the layout fetch, which every adapter makes on every page, Next included.

`loadCmssyPage` (Astro), `createCmssyLoader` (Remix), `CmssyLayoutSlot` (Next)
and `resolveCmssyLayoutSlot` (React) all take the same option now, with the same
default:

```ts
export const loader = createCmssyLoader(cmssy, {
  blocks,
  retry: { maxRetries: 5, maxRetryAfterMs: 120_000 },
});
```

Nothing to do - the default is what these calls already did. Pass `retry: false`
to fail on the first 429 instead, which is usually what you want in a
request-time loader: a visitor waiting a minute is worse than an error page.

One number to budget: `maxRetries * maxRetryAfterMs` bounds how long a **single**
call sleeps between attempts. The requests themselves land on top, and a page
makes several calls - so a static build's per-page timeout has to sit above the
sum, not equal to the sleep budget.

## 12.9.0

**A 429 during a build no longer fails the page.** The delivery API rate-limits
per minute and answers `Retry-After` in seconds - typically 20-60 during a cold
build that renders many pages at once. The SDK gave up on anything above 10s, so
every one of those became `cmssy: page fetch failed (429)` and took the build
down. The ceiling is now 60s, the window the backend actually enforces, exported
as `CMSSY_RATE_LIMIT_WINDOW_MS` for anyone who wants to reason about it. Nothing
to do - rebuild on 12.9.0.

**`createCmssyPage` now retries its own queries.** The page renderer makes four
delivery calls (site locales, workspace id, the page, its forms) and only the
page one had a retry policy; the other three surrendered on the first 429. All
four now share one policy, and you can set it:

```ts
export default createCmssyPage(config, blocks, {
  retry: { maxRetries: 5, maxRetryAfterMs: 90_000 },
});
```

Pass `retry: false` to turn retries off entirely. This covers the page's own reads
and nothing else. Mutations are unchanged: `graphqlRequest` still defaults to no
retry, because retrying a write on a 429 can duplicate it. If you hand a mutation
call a policy of your own it will retry - do that only for a write you know is
idempotent.

## 12.8.0

**A provider the editor never gets is now a lint error.**
`edit-route-provider-parity` ships in `@cmssy/eslint-plugin`'s `recommended`
config as an error. It fires when `app/[[...path]]/layout.tsx` wraps `{children}`
in something that looks like a provider and `app/cmssy-edit/[[...path]]/layout.tsx`
does not - the state that renders an editor preview without whatever that provider
gave the page. A missing animation provider is the loudest case: `whileInView`
never attaches and every reveal sits at `opacity: 0`, so the preview looks blank
with no error anywhere.

**The scaffold now writes `cmssy/site-providers.tsx`** and renders it from both
roots, so there is one place a provider can go and reach both. Existing apps keep
whatever they have; `cmssy init` skips files that already exist.

**The preview learns it was resized.** The editor's device toggle resizes the
iframe with CSS, which changes the child's `innerWidth` and fires no `resize`
event. The bridge now replays the editor's `cmssy:viewport` report as a real
`window` resize, so responsive hooks, `matchMedia` re-reads and animation setups
run on a device switch like they do in a browser. Needs the admin side, live on
cmssy.io.

**Do I have to do anything?** If you use the `recommended` eslint config and a
provider lives only in the public root layout, lint now fails - move it into
`cmssy/site-providers.tsx` and render that from both roots
([wiring §4](docs/wiring.md)), or repeat the provider in the edit layout.
Nothing else needs a change.

## 11.7.0

**The docs said things the code does not.** A file-by-file pass found eighteen,
and the two that would have cost you an afternoon are both in
[the delivery API reference](docs/reference/delivery-api.md): the "list child
pages" example called a flat root field `publicPagesByType`, which the schema does
not have (it is `public.page.byType`), and the wrapped-operations table named five
more flat fields that were namespaced away. Also corrected: `MODEL_RECORDS_QUERY`
and `MODEL_DEFINITIONS_QUERY` come from `@cmssy/core/internal`, not
`@cmssy/react`; the README no longer says `CmssyLayoutSlot` was removed in 10.0,
because it is exported from `@cmssy/next/server` and `cmssy init` mounts it; and
`@cmssy/astro` needs `@cmssy/react` as a peer, so "no React" was half true at
best. The full list is in the pull request.

**`@cmssy/core/internal` lost eight symbols** nothing imported and no doc
mentioned: `normalizeSlug`, `resolvePublicUrl`, `cachedWorkspaceId`,
`localesFromSiteConfig`, `buildLocaleSwitchHref`, `localizeHtmlLinks`,
`RECORDS_BY_IDS_QUERY`, `CmssyDeliveryOperation`. If you imported one from
`/internal`, it moved nowhere - that entry point is the adapters' and never
promised a shape. Say so and it can come back to the public surface with a name.

**`checkCmssyEditMode` talks to your app and nothing else.** The `workspace`
option queried a workspace's delivery API to find out whether the site has
layout blocks, so the check's coverage depended on content the caller had
already told it about by other means. 11.5.1 removed the same pattern for
language and left this one. It is now `expectLayoutBlocks: boolean` - the caller
states the fact, the check needs no API token, no org and no workspace slug, and
it cannot go red because someone deactivated a header.

**Do I have to do anything?** Replace `workspace: { org, workspaceSlug }` with
`expectLayoutBlocks: true`. Nothing else in the check changed. Callers that never
passed `workspace` are unaffected.

**`EditSmokeResult` gained `skipped: string[]`.** An empty `failures` answered
"did anything fail", never "was anything checked" - and four of the six
assertions only run when the call gives them something to run against. They now
say so by name, so a run that checks half of what you think it checks cannot
report an unqualified green. Print it in CI.

**Comments are gone from the SDK's source.** ~1270 lines of them across 103
files, some of them wrong: `edit-smoke.ts` claimed `data-cmssy-unknown-block`
counted toward the server-rendered layout assertion, which was true for 38
minutes on 27 July and never again. The behaviour is unchanged - the rationale
belongs in `docs/` and in commit messages, where it cannot silently contradict
the code beside it.

**`cmssy init` explains itself as it writes.** The scaffolded files carried their
explanations as comments; those print now - one line per file, plus the handful of
things whose absence breaks the editor silently - and the files land clean in your
repo.

**CommonJS consumers were getting the wrong types.** Every package shipped one
`types` condition per subpath, pointing at the ESM declarations, so a
`require("@cmssy/core")` from TypeScript resolved types that describe an ES module

- what `@arethetypeswrong/cli` calls masquerading. `tsup` was already emitting the
  `.d.cts` files; the exports map never pointed at them. All 19 subpaths across the
  eight packages now declare `types` per condition. `import` users see no change.

**Do I have to do anything?** No - unless you `require()` the SDK from
TypeScript, in which case this is the fix. `publint --strict` and `attw` run in CI
from now on, and each package's published subpaths are snapshotted, so one cannot
disappear quietly either.

**The Fakturownia invoicing example is gone** - deleted, not moved. It was a
README and one webhook route that nothing here built, typechecked or tested, and
an example living in this repo can only ever demonstrate an unreleased `main`.
Examples that run against published packages live in `cmssy-io/examples`.

## 11.6.0

**`verifyCmssyWebhook` now accepts several secrets.** `secret` takes
`string | readonly string[]`, and the verifier reads **every** `v1=` part of the
signature header instead of only the last one. A delivery verifies when any
signature matches any secret. Nothing to do: a single secret behaves exactly as
before, and cmssy still sends one signature today.

This exists for secret rotation. Rotating is a hard cutover right now - the old
secret stops verifying the instant the new one is issued, so deliveries fail
until you redeploy. Once cmssy signs with the previous secret as well, holding
both across a deploy will make rotation seamless. Upgrade before that ships.

**A non-string secret is now rejected.** Passing `[{ id, value }]` where
`[value]` was meant used to stringify the object into the HMAC key - so the
endpoint's effective key became the guessable literal `"[object Object]"` and a
forged delivery verified. It throws `CmssyWebhookError` instead. Untyped
callers should check what they pass.

**A missing secret throws `CmssyWebhookError`, not `TypeError`.** `undefined`
or `null` now fails as a webhook error like every other failure, so a handler
that maps `CmssyWebhookError` to 401 keeps doing so when an env var is unset.

## 11.5.1

**`checkCmssyEditMode` no longer asks a workspace which language to assert.**
11.5.0 derived `localizedPath` by querying the delivery API for a workspace's
enabled languages. That traded a hardcoded locale for a worse coupling: the
check's coverage came to depend on content nobody in this repo owns.
`localizedPath` is caller-supplied again, as before 11.5.0 - only the caller
knows how its site spells a language.

**The starter-smoke and examples workflows are gone.** Both built real apps
against a real workspace, so the SDK's own CI depended on someone's content: it
could break because a page was edited, stop covering what it claimed because a
language was turned off, and a contributor with a fork could not run it at all.
That is a product integration test, not a test of this library. An SDK is a tool
for other people's developers, and its suite has to prove the SDK works and run
offline in any checkout.

Nothing was traded for a hand-written fake of the delivery API - a second
implementation of a contract this repo does not own drifts the moment the graph
moves, which is what `check-schema-drift` exists to prevent.

What replaces them is smaller and honest about its reach: the scaffold assets
are copied verbatim and were never compiled or read by any test here, which is
how a hardcoded `<html lang="en">` shipped for several releases. They are now
parsed, and every file that renders `<html>` must bind `lang` to a resolver and
name no language itself.

**Do I have to do anything?** Only if you upgraded to 11.5.0 and relied on the
derivation - pass `localizedPath` explicitly. Callers that already passed it are
unaffected. `checkCmssyEditMode` itself is unchanged for consumers: running it
against your own app and your own workspace is exactly what it is for.

## 11.5.0

**The Next and Remix scaffolds served every page as `<html lang="en">`.** A page
at `/no` declared English while rendering Norwegian - wrong for screen readers,
for translation, and for search engines. Only the Astro scaffold set it from the
page's language. `cmssy init` now owns the layouts that render `<html>`:
`app/[[...path]]/layout.tsx` and `app/cmssy-edit/[[...path]]/layout.tsx` for
Next, `app/root.tsx` for Remix.

**Do I have to do anything?** Yes - rerun `cmssy init`. Bumping the version
alone changes nothing here, because the fix is in the files `init` writes.

On an existing app `init` skips what is already there and prints what to do with
it. For Next, delete `app/layout.tsx` and move your global CSS import and
metadata into **both** `app/[[...path]]/layout.tsx` and
`app/cmssy-edit/[[...path]]/layout.tsx` - they are separate root layouts, and an
editor preview with no CSS is the usual way to find out you only did one. If you
have routes outside the cmssy catch-alls, give them a root layout of their own
under a route group (`app/(site)/layout.tsx`); without one the build fails with
"doesn't have a root layout". For Remix, set `<html lang={useCmssyLocale()}>` in
your root `Layout`.

`createCmssyProxy(..., { stripLocalePrefix: true })` is the one configuration
this does not reach: the proxy removes the language from the path before the
route sees it, so the layout has nothing to read. Those sites keep the default
language in `<html lang>`.

The language is taken from the route, not from a request header: a root layout
that reads a header opts every page out of static rendering, and these pages are
prerendered.

**New: `resolveCmssyLocale` (`@cmssy/core`) and `useCmssyLocale`
(`@cmssy/remix`).** Both answer `undefined` rather than guessing when no
language could be resolved, and React then omits the attribute. No `lang` is
honest; a wrong one is the bug above. This is about the attribute only - the
rendered content still falls back to the default language, as it always has,
because a page has to render in something.

**`checkCmssyEditMode` now checks the preview's language, and works out which
language to ask for by itself.** Pass `workspace` - which the scaffolded smoke
test already does - and it asks the delivery API which languages the workspace
enables, picks one that is not the default, and proves the editor renders a
prefixed URL in it. A workspace with one language is asked nothing about
language; a workspace that cannot be reached is reported rather than skipped.

Pass `localizedPath` only for a site that routes languages some other way than a
first path segment; it overrides the derivation entirely. Pass `editRoute:
false` if your app serves the editor from the page rather than a `/cmssy-edit`
route - `@cmssy/remix/testing` already does.

This is the check that would have caught 11.3.1 and 11.4.2 before release rather
than after. It was in the SDK all along and never ran: the language assertions
were reachable only by passing `localizedPath`, and no caller did. It also opens
the edit route directly now, not only through the rewrite, and reads
`frame-ancestors` rather than the mere presence of a CSP - an absent one
restricts nothing.

The alternative was writing a language into the CI workflow. A locale hardcoded
in a smoke test is one workspace's content: it goes stale the day that workspace
turns the language off, and it is wrong for anyone pointing the job at their own
workspace.

## 11.4.2

**`@cmssy/astro`: a request that reached `/cmssy-edit/...` directly rendered the
wrong language.** The locale was resolved from the whole pathname, and
`cmssy-edit` is its first segment - not a language - so `/cmssy-edit/no/blog`
answered with the default one. The same page reached the way the editor reaches
it, through the rewrite, answered correctly. Measured on a built Astro app: `no`
through the rewrite, `en` directly.

11.4.0 is what made this noticeable, not what broke it - the bug dates to
whenever the edit route first served a language-prefixed path. Nor was the path
unreachable before: no `frame-ancestors` header permits framing by everyone
rather than preventing it, and the wrong language was visible by opening the URL
in a tab, without any iframe.

Also fixed: `loadCmssyPage` stripped the edit prefix as a string rather than a
path segment, so a page slugged `cmssy-editorial` was fetched at the slug
`orial`. That one needs no editor at all - a plain visitor hits it.

The edit flag is set there too now. It was only ever set on the pass that
rewrites, so a direct hit relied on `loadCmssyPage` recognising edit mode from
the verified URL - which it does, making this consistency rather than a second
bug.

Nothing to do: update.

## 11.4.1

**`@cmssy/core`: a comma-separated `editorOrigin` locked every editor out.**
`CMSSY_EDITOR_ORIGIN` carries a list as one comma-separated string, and
`resolveEditorOrigin` split it - but only on the branch that reads the env var
itself. A config that passes `process.env.CMSSY_EDITOR_ORIGIN` in explicitly -
what the quickstart shows - takes the other branch, so the whole string was
treated as a single origin: `new URL()` parsed
`https://cmssy.io,https://cmssy.dev` down to the origin `https://cmssy.io,https`,
the CSP shipped that as `frame-ancestors`, and no editor could frame the app -
not even the one that worked before the second origin was added. Nothing threw
and nothing was logged. An explicit value is now split the same way the env var
always was, including per entry inside an array.

Configs written by `cmssy init` were never affected: they leave `editorOrigin`
unset, so they always took the env branch.

A wildcard hiding in such a string is caught now too. The check compared the
unsplit string against `"*"`, so `" * "` slipped past it and went out as
`frame-ancestors *` in production - any page could frame the app and the bridge
accepted messages from anywhere. `"*,https://…"` was never framed that way: it
failed the URL parse instead, with an "invalid editorOrigin" error that named
the wrong problem. Outside development both throw the wildcard error, as a bare
`"*"` always did.

**Do I have to do anything?** No, unless you worked around this by splitting the
value yourself before handing it to `defineCmssyConfig` - that still works and
can now go. Passing the raw env var through is the documented shape again. A
deploy that is throwing on start after the update was serving `frame-ancestors *`
to the public internet; set a concrete origin.

Precedence is unchanged: an explicit `editorOrigin` still decides on its own,
and one that is blank or empty still falls back to the cmssy defaults rather
than to the env var.

## 11.4.0

**`@cmssy/next`: the site-wide header and footer could not be edited on the
default configuration.** `CmssyLayoutSlot` declared its own prop type for the
`editable` component - `edit: { editorOrigin: string }` - and collapsed the
configured value to `editorOrigin[0]` to fit it. The default is two origins,
`https://cmssy.io` and `https://www.cmssy.io`, and the apex redirects to `www`,
so the admin answers on the entry that was being thrown away. With a single
value the bridge skips the referrer match entirely, posts at an origin nothing
listens on, and `isOriginAllowed` rejects every message the admin sends. Page
blocks were unaffected - `createCmssyPage` passes the list through.

**Do I have to do anything?** Only if you wrote your own editable-layout wrapper
and typed its prop as `edit: { editorOrigin: string }`. That prop is now
`string | string[]`, so a narrower type no longer satisfies it and the app stops
compiling. Widen it, or use `EditBridgeConfig` from `@cmssy/react`, which has
accepted both since the bridge was written. Apps passing `CmssyEditableLayout`
or `CmssyLazyLayout` need no change.

**`@cmssy/astro`: `/cmssy-edit/...` was served without framing headers when hit
directly.** The CSP was applied only on the branch that rewrites into the edit
route, so a request that already pointed at it mounted the bridge with no
`frame-ancestors` and no `X-Frame-Options`. The headers now go out for the edit
route however it was reached. If `editorOrigin` is too malformed to build a CSP
from, the route denies framing outright rather than throwing - a misconfigured
origin should not turn the whole route into a 500, and it must not leave the
page frameable either.

## 11.3.2

**`@cmssy/astro`: a language-prefixed URL rendered in the default language.**
`context.rewrite` re-runs the entire middleware chain on the rewritten URL -
Astro builds a fresh `AstroMiddleware` for it. The second pass saw `/shop`
rather than `/no/shop`, resolved the language from that, and overwrote what the
first pass had set. Measured on a built Astro 7 app: one request to `/no/blog`
entered the middleware twice and the page received `en`.

There is no second pass any more. The rewrite payload goes to `next`, which
Astro applies and renders without building a new middleware chain, rather than
to `context.rewrite`, which runs the chain again from the top. Measured on the
same app: one middleware entry per request, for the editor rewrite as well.

**The `astro` peer range is now `>=4.16`.** `next(payload)` is accepted from
4.13, but until 4.16 it swapped the route without swapping the request: the
`/shop` component rendered while `Astro.url` still said `/no/shop`, so the page
fetched the wrong slug. The old `>=4` was untrue anyway - `context.rewrite` does
not exist before 4.12 - but it failed loudly. Narrowing it keeps a version that
would silently render the wrong page from installing.

Both prefixes match a path segment now rather than a string: a page slugged
`november` under `/no` cannot become `/vember`, and `/cmssy-editorial` is a page
rather than the edit route. A stripped path also has its duplicate slashes
collapsed - `/no//evil.com/x` is protocol-relative, and resolving it would have
put the render on that origin. Astro does this itself only from 6.1.

The editor diagnostics page carries the framing CSP too, and renders rather than
throwing when the configured `editorOrigin` is too malformed to build one from -
which is among the things it exists to report.

This retires a blind spot too. The tests drove a mock whose `rewrite` merely
returned a response, so none could observe a second pass - which is how two
releases shipped locale fixes that a second pass undid. That mock now throws:
reaching for `context.rewrite` is the mistake, and a test says so.

Unchanged, and still unsupported: a site with `base` set. The strip reads the
full pathname, so the prefix is not found under a base - as in every release
before this one.

## 11.3.1

**`@cmssy/next`: a site with `resolveLocale` could only edit its default
language.** The language prefix was split off the slug only when `resolveLocale`
was absent. With it set, `/no/about` was looked up as the slug `"/no/about"` -
which no workspace has - so the page fell through to `notFound()`, and an editor
sees a 404 in an iframe as a blank preview rather than an error. Such a site was
fetching its layouts for `/about` and its page for `/no/about` in one render.
The public route was hit by the same rule wherever it keeps the prefix in its
URLs.

`resolveLocale` decides which language renders, as before; it no longer decides
what the slug is. A first segment that is not an enabled language stays part of
the slug, so `/de/about` is untouched on a site with no German.

Two things to check before updating, both only if you set `resolveLocale`:

- **Pages slugged with a language prefix now 404.** If your workspace really has
  a page at `no/about`, it was reachable at `/no/about` and stops being. One
  cmssy page is one slug carrying every translation, so this should not exist -
  but it is the one way this release can take a working URL away.
- **`appContext` receives the stripped path.** `path` no longer carries the
  prefix, so `"/" + path.join("/")` yields `/about`, not `/no/about`. An
  `appContext` that builds a canonical URL from it needs the language put back,
  or every language canonicalises to the default one. Apps without
  `resolveLocale` always got the stripped path; this makes the two agree.

Only a **non-default** language prefix is split. A site that prefixes every
language, its default included, still looks `/en/about` up as the slug
`en/about` - unchanged here, and the proxy declines to strip it too.

Prefixed URLs whose 404 was cached stay 404 until that entry revalidates.

`@cmssy/astro` and `@cmssy/remix` are unaffected: both resolve through
`resolveCmssyLayoutSlot`, which has always split the prefix off itself.

## 11.3.0

**`cmssy types` now vendors the delivery operations too.** Every cmssy app
hand-wrote the same reads, so `cmssy/operations.graphql` is written next to the
model types - ten documents, as `.graphql` your own codegen consumes:

```bash
npx @cmssy/cli types                  # models + operations
npx @cmssy/cli types --operations-out graphql/cmssy.graphql
npx @cmssy/cli types --no-operations
```

They are the constants `@cmssy/core` queries with, referenced rather than
restated, so the vendored file cannot drift from what the client sends.

- **Point `documents` in your `codegen.ts` at `cmssy/**/*.graphql`**, or the
  file is written and never read.
- **An app that already declares these names gets a refusal, not a broken
  build.** Two documents cannot share an operation name in graphql-codegen's
  client preset, so the CLI checks your `.graphql` files first and names the
  conflicting file. Delete your copies, or keep them with `--no-operations`.
- Vendored, not owned: every run rewrites the file. An app needing a different
  selection set writes its own query under its own name.
- No workspace, no network: written before the model half, so it lands in a
  repo that is not linked yet - though the command still exits non-zero there,
  because the models half failed.
- `--check` covers it as it covers the models.
- `PublicPagesByType` is deliberately not generated: every app's version differs
  and the SDK has none, so generating one would mean inventing it. The dev-only
  second `PublicPage` document is excluded for the same reason it would break a
  build - it reuses the name.

## 11.2.0

**The editor smoke check can now tell a real editor from one that only looks
alive.** It asserted that a layout slot was mounted - which every scaffold
renders whether or not the request was verified. That is how the Astro adapter
ran with edit mode permanently off for months, and how 11.1.0 shipped a fix that
was inert on the framework it was written for, both with this check green.

- `CmssyLazyLayout`'s server-rendered marker now also reports how many blocks it
  resolved content for (`data-cmssy-editor-content`).
- `checkCmssyEditMode` fails when every slot reports zero, with the diagnosis
  spelled out: not in edit mode, no preview secret, editing the published page.
  Only when `workspace` is passed - an empty position legally resolves to zero.
- A consumer on an older `@cmssy/react` gets a distinct failure naming the
  version, rather than a confusing zero.

Also: a relation field in a layout block is now covered end to end - ids in,
records out - which was the acceptance criterion for 11.1.0 that no live
workspace could demonstrate, and every package snapshots its public exports, so
"the surface grows by one function" is a diff rather than a sentence in a pull
request.

## 11.1.1

**The Astro editor was never in edit mode.** The middleware set the edit header
and then rewrote onto `/cmssy-edit` with a path string, so Astro built a fresh
request for the rewritten route and the header never arrived. `loadCmssyPage`
therefore ran with `isEdit: false`, which means it fetched **without the preview
secret** - the editor showed the published page while claiming to edit the
draft - and, since 11.1.0, resolved no editor data either.

Nothing reported it: the edit page passes `edit={{ editorOrigin }}` regardless,
so the bridge mounted and the smoke test's markup marker appeared either way.

- the middleware rewrites with a `Request`, so the headers it sets survive;
- `loadCmssyPage` also accepts a verified edit URL as the signal, which is what
  the React Router loader has always done and what survives any rewrite.

Verified on a scaffolded app: `isEdit` true, and the canvas receives
`resolvedContent` for the header and the footer separately.

## 11.1.0

**Astro and React Router get the layout guarantees Next already had.** Both
adapters carried their own copy of the layout logic, and both were missing the
third of its three rules: they never passed `resolvedContent` to the canvas, so
a relation field in a header block showed the raw ids it stores. The site looked
right; the editor could select the header and not fill it.

- New `resolveCmssyLayoutSlot` in `@cmssy/react` - the framework-free half:
  preview secret in edit mode, language, editor data. `CmssyLayoutSlot`,
  `loadCmssyPage` and `createCmssyLoader` are now three renderers over one
  function instead of three implementations.
- `loadCmssyPage(config, request, url, { blocks })` and
  `createCmssyLoader(config, { blocks })` take an options argument and return
  `editorData`, **keyed by position** - the header and the footer resolve to
  different data.
- Fixed: a layout block with `isActive` unset was hidden by the SDK renderers
  and shown by the scaffolds. `isActive` is nullable in the schema, so unset now
  means active everywhere.

Nothing is removed and no signature is broken. `cmssy init` writes the new
wiring; an existing Astro or React Router app adds `{ blocks }` and forwards
`editorData` to get its editor fixed.

## 11.0.0

**Public routes were never cached. Now they are.** Every v10 release served
`Cache-Control: private, no-cache, no-store` from routes declaring
`export const revalidate` - measured on a fresh `cmssy init` app, on
cmssy-next-starter, and on cmssy-demo in production. Two independent causes: the
scaffold generated no static params, and `CmssyLayoutSlot` read `headers()`.

**You have to do something** - see [v10 → v11](docs/migrations/v10-to-v11.md):

- `CmssyLayoutSlot` takes a required `editMode` prop: `false` on the public
  route, `true` on `/cmssy-edit`. Required rather than defaulted because the
  wrong value is invisible - an edit route that says `false` wraps draft content
  in published chrome.
- The slot's locale fallback to the request header is gone. Pass `path`
  (preferred) or an explicit `locale`; the type takes one, never neither. A
  cached route never sees the header the proxy set, so that fallback rendered the
  wrong language while looking correct.
- `cmssy init` writes `services/pages.ts` and a `generateStaticParams` in the
  catch-all. Existing apps add their own - without it the other two changes
  achieve nothing.

`draftMode()` was never a cause; reading it does not mark a route dynamic in
Next 16. The draft route and the proxy are unchanged.

`starter-smoke` now asserts cache headers on Next. This survived ten minor
versions because every check read markup, and markup looks identical either way.

## 10.10.0

**`CmssyLayoutSlot` is back.** 10.0 removed it as a helper doing the app's work.
The evidence since says otherwise: every consumer wrote nearly the same file -
cmssy-demo, the starter, and all three `cmssy init` templates - and two of them
shipped an editor that could select the header and not fill it. Rendering layout
blocks through the edit bridge is editor wiring, which the slim rule keeps in
the SDK; removing it misapplied that rule.

```tsx
<CmssyLayoutSlot
  config={cmssy}
  blocks={blocks}
  position="header"
  path={path}
  editable={EditableLayout}
/>
```

It is not the old one. The version removed in 10.0 read `headers()` to find the
language, which forced every page dynamic and gave up ISR; this one takes the
routed `path`, and only falls back to the header when a root layout leaves it no
params. `editable` is required rather than optional - omitting it is exactly the
bug - and the editor gets `resolvedContent` as well as loader data.

`LayoutPosition` and `layoutPositionValues` are exported now, so the other four
positions (`top`, `sidebar_left`, `sidebar_right`, `bottom`) are discoverable
instead of folklore.

`cmssy init` no longer scaffolds a hand-written slot for Next; Astro and React
Router keep theirs, since neither renders through this component.

## 10.9.2

**Nothing to do unless you delete cookies through the proxy.** A
`CmssyProxyCookie` with an empty value is a deletion, but the caller's `options`
were applied last - and those are the options the cookie was written with,
`maxAge` included. The cookie came back emptied and alive instead of removed.
Deletion wins now.

## 10.9.1

**Nothing to do.** The `cmssy init` template still imported
`resolveEditorLayoutBlockData` from `@cmssy/react/internal-server`, which 10.9.0
had just made unnecessary.

## 10.9.0

**Nothing to do.** Two things an app had to work around are now supported.

**The editor-data resolvers are public.** `resolveEditorBlockData` and
`resolveEditorLayoutBlockData` moved from `@cmssy/react/internal-server` onto
`@cmssy/react`. Every app that wanted an editable header had to import from a
subpath with no semver promise - while the types (`EditorBlockData`,
`ResolveLayoutBlockDataOptions`) were public all along. The old path still
works.

```diff
- import { resolveEditorLayoutBlockData } from "@cmssy/react/internal-server";
+ import { resolveEditorLayoutBlockData } from "@cmssy/react";
```

**`createCmssyProxy` takes cookies.** An app with a session to refresh or a
cart id to mint used to re-implement the entire preset - locale, edit rewrite
and CSP - to add one cookie:

```ts
export const proxy = createCmssyProxy(cmssy, {
  cookies: async (request) => [...(await refreshSession(request))],
});
```

They are set on the response **and** merged into the cookie header the app is
rendered with, so a refreshed session does not first render signed out. An
empty value deletes the cookie.

## 10.8.0

**Nothing to do, but re-run `cmssy init` (or copy one file) if your Astro or
React Router app has no header.**

`cmssy init` scaffolded no layout slot on Astro and React Router: both loaders
already returned the layout groups, and neither template rendered them - so a
freshly initialised app had no header or footer, publicly or in the editor.
Both now scaffold `cmssy/layout-slot.tsx`. Next got the same fix in 10.6.0.

Found by the starter smoke test, which - it turns out - had never run: every
meaningful step was gated on a repo secret that was never set, so it scaffolded
an app and stopped while the check went green. It never needed a secret. Edit
mode is verified by comparing the URL's `cmssySecret` to the app's own
`draftSecret` (a local string comparison), and the content comes from a public
workspace.

`CmssyLazyLayout` now server-renders a hidden `data-cmssy-layout-slot` marker.
Its blocks mount on the client, so nothing in the edit route's HTML used to say
whether a slot was mounted at all - which is exactly what "the editor lets me
select the header but shows no fields" means. `checkCmssyEditMode` reads it.

## 10.7.0

**Nothing to do.** Two guards, both opt-in, both closing a hole that let a real
regression ship with green CI.

`cmssy types --check` fails when the generated model types differ from the
workspace, naming what moved:

```
cmssy: graphql/models.ts is out of date with the "shop" workspace
  + models: Review
  + fields: sku
  run `cmssy types` and commit the result
```

Put it in CI and a model edited in the CMS stops being a runtime `undefined`.
It writes nothing in check mode.

`checkCmssyEditMode` takes a `workspace` now:

```ts
await checkCmssyEditMode({
  baseUrl,
  secret,
  workspace: { org, workspaceSlug },
});
```

Given it, the check asks the delivery API whether the workspace HAS layout
blocks - so an app that renders no header stops looking like a workspace that
has none. That ambiguity is why the smoke test stayed green while `cmssy init`
scaffolded an editable-layout wrapper with nothing mounting it. An unreachable
API degrades to "unknown" and is never reported as a fault of the app.

## 10.6.1

**Nothing to do.** `cmssy types --out /abs/path.ts` wrote to
`<cwd>/abs/path.ts` while reporting the absolute one - the path was joined onto
the working directory instead of resolved against it. Relative paths were
unaffected.

## 10.6.0

**Nothing to do.** Two additions, both opt-in.

`client.query` / `client.queryScoped` now accept a **typed document** - what
graphql-codegen emits, in either mode - alongside the query string they always
took:

```ts
const data = await client.query(PublicPageMetaDocument, {
  workspaceSlug,
  slug,
});
```

The variables are checked and the result inferred, so the repeated generic, the
`.toString()` and the `print()` all go away. A query string behaves exactly as
before. The client still has three members; the public surface grows by one type
(`CmssyTypedDocument`). Apps no longer need `graphql` at runtime just to print a
document they generated.

**`cmssy types`** writes TypeScript for the workspace's models, so a record's
`data` is a typed object instead of `unknown`:

```bash
npx @cmssy/cli types            # writes cmssy/models.ts
```

Required → non-optional, localized → `CmssyLocalized`, select → the union of the
configured options, relation → the ids it stores, object and repeater inlined.
It reads the public delivery path with the slugs the app already has, so no API
token and it runs in CI.

**Fixed:** `cmssy init` scaffolded `cmssy/editable-layout.tsx` with nothing
mounting it, so a freshly initialised app had a header the editor could select
and not fill. It now writes `cmssy/layout-slot.tsx` and mounts it in both page
templates. Existing apps: copy that file from the starter.

## 10.0.0 - 10.5.2

**Breaking, and you have to do something.** The SDK stopped mirroring the graph:
anything expressible as a GraphQL query is now your app's query. Removed:
`buildCmssyMetadata`, `createCmssySitemap` / `createCmssyRobots`,
`createCmssyNotFound`, `CmssyLayoutSlot`, `CmssyLink`, `getCmssyLocale`, member
auth (routes, session helpers, `config.auth`), commerce (cart/orders routes,
`fetchProducts`, the product/cart/checkout blocks), the provider hooks, and the
`fetchPage` / `fetchLayouts` / `fetchSiteConfig` family. ~110 public symbols
became ~22.

10.3.0 replaced the growing typed block context with one open channel:
`appContext` on `createCmssyPage` and the renderers reaches every block as
`context.app`. `blockPageOf` is gone.

[The v9 → v10 guide](docs/migrations/v9-to-v10.md) lists every removed symbol
next to its replacement, plus the three things that break silently once you
write that replacement yourself (language-keyed fields, the routed path, one
`<url>` per language).

## 9.0.0

**The config locale override is gone.** `CmssyConfig.defaultLocale` and
`CmssyConfig.enabledLocales` duplicated the workspace site config and were
honored inconsistently: the sitemap, `buildCmssyMetadata` and the Next locale
middleware read them, the page router never did. Set `defaultLocale: "en"` in
a `pl`-default workspace and the sitemap disagreed with the routing - silently.
The workspace (Settings → Languages) is the only source of truth now.

```bash
npx @cmssy/codemod v9 .
```

The codemod strips the two keys from your config literal and reports each
removal. If the removed value disagreed with the workspace, fix the workspace
languages - everything follows them now. `resolveLocale` is unchanged. See
[the migration guide](docs/migrations/v8-to-v9.md).

New in `@cmssy/core`: `localesFromSiteConfig(siteConfig)` - the one mapper
from a workspace site config to `{ defaultLocale, locales }`; the router and
the SEO helpers both go through it, so they can no longer disagree.
`resolveSeoLocales` (config-aware) is removed.

## 8.0.0

**A block's `content` is typed by its field schema.** Until now the schema and
the component's content type were two independent sources of truth, kept in sync
by hand. Rename a field in one and forget the other, and TypeScript said nothing:
the block rendered **empty**, in the editor and in production.

```ts
props: {
  headline: fields.text({ required: true });
} // schema
interface HeroContent {
  heading?: string;
} // component - drifted
// tsc --noEmit → exit 0. The block renders nothing.
```

Fields now carry the type of the value they hold, and `defineBlock` derives the
component's content from `props`. The schema is the only place a field is named.

```bash
npx @cmssy/codemod v8 .
```

The codemod removes the type arguments `defineBlock` no longer needs and **names
every block you must retype by hand** - it will not rewrite a hand-written
content type, because that type is the thing that drifted, and copying it forward
would launder the bug.

```tsx
export const heroProps = { heading: fields.text({ required: true }) };

export default function Hero({ content }: BlockProps<typeof heroProps>) {
  return <h1>{content.heading}</h1>; // string, not string | undefined
}
```

Also: a `select` narrows to its own options, `media` to `string` or `string[]` by
`multiple`, a `repeater` to the shape of one row. Phantom types only - the
emitted JavaScript is unchanged. Full guide:
[v7 → v8](docs/migrations/v7-to-v8.md).

## 7.0.0

**`CmssyChrome` → `CmssyLayoutSlot`.** "Chrome" is UI jargon for the frame around
the content. In a CMS SDK it reads as the browser, and the thing it actually
renders is a **layout slot**: the header or footer blocks at a named position.

```bash
npx @cmssy/codemod v7 .
```

**The localized editor check no longer needs a word from your copy.**

```diff
- localizedMarker: "Handlekurv",   // breaks the day an editor rewrites the copy
+ // nothing: the check reads <html lang>, which is a contract
```

`checkCmssyEditMode` now proves the localized preview renders in the right
language by reading `<html lang>` rather than searching for a word only that
language says. A word in the page's copy is content - an editor can change it at
any time, and then the test lies. `localizedMarker` is gone; pass
`localizedLocale` if the language is not the first path segment.

## 6.2.0

**`@cmssy/remix` - React Router 7.** And a smoke test that stops lying.

The Remix adapter needs **no `/cmssy-edit` route**: that route exists because a
Next page can be static, and a static page never sees the query string. React
Router renders on every request, so the editor is served from the page itself -
verified the same way, on the same protocol.

**The editor smoke test was passing for the wrong reason.** It looked for
`CmssyEditor` or `cmssy-edit` in the HTML - a chunk name and a route path. Those
are bundler artifacts, not a contract: they happened to appear in Next and Astro
output, and appeared nowhere in React Router's, so a working editor reported as
broken.

The edit bridge now renders an explicit `data-cmssy-editor` marker, and the smoke
test looks for **that**. All three starters (next, astro, remix) pass against it -
on a real production build, against a real workspace.

**Do I have to do anything?** No, unless you wrote your own editor bridge without
`CmssyLazyEditor` / `CmssyEditablePage` - then render the marker yourself.

## 6.1.0

**`create-cmssy-app --framework next|astro`.**

An adapter with no starter rots: nobody runs it, so nobody notices the day it
stops working. Both frameworks now generate a complete, wired app - the edit
route, the middleware carrying the locale and the edit flag, the chrome on the
edit bridge, sitemap, robots, and `pnpm smoke:edit`.

And CI generates **both** starters on every push, builds them, starts them, and
asks the running site whether its editor works. We shipped a dead editor twice
with every build green (CMS-969, CMS-970); this is the check that would have
caught it.

Without the workspace secrets the smoke step **says so** rather than passing
quietly - a green check that verifies nothing is worse than no check.

## 6.0.0

**`@cmssy/core` no longer imports Node.**

It said it ran anywhere. It did not: webhook verification used node's `crypto`,
so the moment an Astro island pulled `@cmssy/core` into a browser bundle, the
build died on `"timingSafeEqual" is not exported by __vite-browser-external`.

Nobody hit it before because every consumer was Next, where core never reached
the client. The first non-Next adapter found it on day one - which is exactly why
the adapter exists.

Webhook verification now uses **Web Crypto**, like the secret comparison already
did. It works in Node, on the edge, in a browser and in a Vue app.

**Do I have to do anything?** Only if you verify webhooks - it is async now:

```diff
- const event = verifyCmssyWebhook({ body, signatureHeader, secret });
+ const event = await verifyCmssyWebhook({ body, signatureHeader, secret });
```

The boundary test in core now fails the build on **any** Node built-in, not just
on React and Next. A built-in is a framework too - the framework of one runtime.

## 5.1.0

**`@cmssy/astro` - the first adapter that is not Next.**

`@cmssy/core` was extracted so that any framework could talk to cmssy. Until a
second adapter existed, that was a claim. Now it is a test: `@cmssy/astro`
depends on `@cmssy/core` alone, and its suite **fails the build if any file in it
imports React or Next**.

```ts
// src/middleware.ts - the whole adapter
import { cmssyMiddleware } from "@cmssy/astro";
import { cmssy } from "./cmssy.config";

export const onRequest = cmssyMiddleware(cmssy);
```

It resolves the language, routes a verified editor request to `/cmssy-edit`, and
applies the CSP that lets the admin frame the site - the same sequence the Next
proxy uses, because it is the same protocol, not a Next protocol.

Also: `loadCmssyPage`, `createCmssySitemap`, `createCmssyRobots`, and
`@cmssy/astro/testing` re-exporting the same editor smoke test. See
[docs/astro.md](docs/astro.md).

**Do I have to do anything?** No - nothing in 5.0 changed.

## 5.0.0

**`@cmssy/core` - cmssy stops requiring React.**

The data layer never needed React, and the config, CSP, session, cart, webhook
and smoke-test code never needed Next. They just happened to be written there.
The cost was not cosmetic: **a Vue, Svelte or Astro app had to install React to
fetch a page.**

They now live in `@cmssy/core`, which imports no framework at all - and a test
fails the build if that ever stops being true.

```
@cmssy/core     transport, queries, config, editor protocol, secrets, webhooks
@cmssy/react    rendering: blocks, components, edit bridge, hooks
@cmssy/next     Next only: middleware, route handlers, Metadata, sitemap/robots
```

**`@cmssy/next` now says which runtime each export belongs to.**

The package spans three worlds that cannot share code: middleware runs on the
edge, pages and route handlers run on the server, components run in the browser.
They used to share one entry, which is why `server-only` could not be placed
anywhere without breaking someone (and did - reverted in 4.6.2).

```ts
import { defineCmssyConfig } from "@cmssy/next"; // safe everywhere
import { createCmssyProxy } from "@cmssy/next/middleware"; // edge
import { createCmssyPage, CmssyChrome } from "@cmssy/next/server"; // RSC + routes
import { CmssyLink } from "@cmssy/next/client"; // browser
```

`@cmssy/next/server` now carries `server-only`, for real: the bundles are
checked, and a test walks the import graph of every entry so middleware can
never reach `next/headers` again. **`@cmssy/next/preset` is gone** -
`createCmssyProxy` moved to `/middleware`, `CmssyChrome` to `/server`.

**New: `@cmssy/eslint-plugin`.** `server-only` cannot catch the crash we
actually shipped (CMS-968), because the chain ran through the consumer's own
files: a client component imported `lib/locale.ts`, which imported
`cmssy.config`. The rule follows that chain and names it:

```
editor.tsx -> lib/locale.ts -> cmssy.config.ts
```

It is on by default in `create-cmssy-app`.

**Do I have to do anything?** Yes - the import paths moved. If you import only
from `@cmssy/next` and `@cmssy/react`, the data helpers still re-export from
there; what changed is which entry the Next bindings live behind. See
[docs/architecture.md](docs/architecture.md).

Two renames, because the names had become lies:

- `CmssyNextConfig` → `CmssyConfig` (nothing about it is Next's).
- `clearCartWorkspaceIdCache` → `clearWorkspaceIdCache` - there were **three**
  copies of the same workspace-id cache, two sharing a name. There is now one.

`fetchProducts` / `fetchProduct` behave exactly as before **when imported from
`@cmssy/next`** (they still pick up the request's language). Imported from
`@cmssy/core` they take the locale you pass and nothing else - core does not
know what a request is.

## 4.7.0

**`@cmssy/next/preset` - the whole wiring, in three lines.**

```ts
// proxy.ts
export const proxy = createCmssyProxy(cmssy, { stripLocalePrefix: true });
export const config = { matcher: cmssyProxyMatcher };
```

```tsx
// layout.tsx
<CmssyChrome
  config={cmssy}
  blocks={blocks}
  position="header"
  editable={EditableLayout}
/>
```

`CmssyChrome` renders the site chrome server-side for visitors and through the
edit bridge (with the draft, behind the preview secret) in the editor. Nothing is
removed - the pieces are still exported for apps that need something unusual.

## 4.6.2

The config, when it ends up in the browser, now says what actually happened: a
client component imported a **value** from a module that reads it. The old
message ("set these env vars") sent you to fix something that was already right.

## 4.6.0

In dev, the middleware probes the edit route once and tells you when nothing is
mounted at `/cmssy-edit` - the mistake that killed two editors while every build
stayed green.

## 4.5.0

**The SDK stopped guessing at English.** `CmssyServerLayout`, `CmssyServerPage`
and `createCmssyPage` fell back to `"en"`; they now ask the workspace for its
default language (cached). A Norwegian-first workspace was getting an English
header under a Norwegian page - and `createCmssyPage` would have treated `no` as
a non-default language and prefixed every URL with it.

**Do I have to do anything?** No. Pass `config` to `CmssyServerLayout` /
`CmssyServerPage` if you render them directly and do not pass `locale`.

## 4.4.0

`@cmssy/next/testing` → `checkCmssyEditMode`, a smoke test for the path a build
cannot check: a site whose editor is dead still compiles and serves. Run it
against a started production build; see `docs/testing.md`.

## 4.3.0

`cmssyEditRewrite` forwards request headers (`{ requestHeaders }`), so a site that
resolves the language in middleware does not lose it on the way to the editor.

## 4.2.0

`createCmssySitemap`'s `extra` accepts a resolver, so URLs that come from model
records (a shop's products) can join the sitemap with the same base URL and
locales the page entries use.

## 4.1.0

**SEO: the page language is read from the URL.** `buildCmssyMetadata` took the
language from `config.resolveLocale` and its docs told you to strip the locale
prefix first. A consumer that never set `resolveLocale` served **every translated
page the default language's title - and a canonical pointing at the default
language's URL**, which tells Google the translation is a duplicate.

**Do I have to do anything?** **Yes.** Pass the path **as routed**, prefix and
all:

```diff
- const { path: stripped } = await splitCmssyLocale(cmssy, path);
- return buildCmssyMetadata(cmssy, stripped);
+ return buildCmssyMetadata(cmssy, path);
```

The sitemap now also emits one entry per language version (not just the default
one) and declares `x-default`.

## 4.0.0 - BREAKING

**The editor renders on its own route.** A verified `cmssyEdit=1` + `cmssySecret`
request is rewritten to `/cmssy-edit/...`, so the public pages can stay static -
a static page never sees the query string that would put it in edit mode.

**Do I have to do anything?** **Yes, or your editor preview goes blank.** See
[docs/migrations/v3-to-v4.md](docs/migrations/v3-to-v4.md).

## 3.0.0 - BREAKING

`isCmssyEditRequest` became async and takes the config:

```diff
- const editMode = isCmssyEditRequest(request);
+ const editMode = await isCmssyEditRequest(request, cmssy);
```

Miss the `await` and the Promise is truthy - **the whole site renders in edit
mode**.
