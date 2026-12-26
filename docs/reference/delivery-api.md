---
title: Delivery API
description: The public GraphQL delivery API - which queries exist, how workspace scoping works (workspaceSlug vs workspaceId), and which the SDK wraps vs which you write yourself.
---

# Delivery API

The [v20 delivery client](./client.md) covers pages, layouts, site config,
forms, records and commerce lists. For a cart, orders, a member account or other
fields, [write your own operations](./client.md#write-your-own-operations) and run
them with `cms.graphql.query` or `cms.graphql.mutate`.

## Endpoint & scoping

Public content reads are delivered over the **org-scoped path**
`{apiBase}/public/{orgSlug}/{workspaceSlug}/graphql`, where `apiBase` is your
`apiUrl` with its trailing `/graphql` stripped (default `https://api.cmssy.io`,
so requests go to `https://api.cmssy.io/public/{org}/{ws}/graphql`; override
`apiUrl` only for self-host). `org` and `workspaceSlug` come from your config.
Because the org is in the path, a workspace slug only needs to be unique **within
its organization**.

> **Breaking change (SDK 0.15.0).** Delivery moved from a single `/graphql`
> endpoint (with `workspaceSlug` as a global lookup) to the org-scoped path above.
> Add a required **`org`** (org slug) to your config / set `CMSSY_ORG_SLUG`. No
> other code changes are needed - the fetch helpers build the path for you.

The org-scoped route identifies the workspace, so a request needs no
`workspaceId`. Since 20.9.0 no read of the SDK sends one or looks it up, and a
custom document can leave the variable and its argument out. Resource
methods supply the variables they need. For custom documents, pass
`workspaceSlug` when the query declares it. `cms.graphql.query` still resolves a
declared `$workspaceId`, at the cost of one more request, and sets the matching
`x-workspace-id` header. In development it warns once per operation that
declares it, except for the operations the SDK exports or `cmssy types` writes.
The lower-level `createCmssyClient` does the same through `queryScoped`. Both
stop filling it in [v21](./support.md#leaving-in-v21).

A storefront can set `channel` on the client for operations that declare
`$channel`. See [sales channels](../auth/member-auth.md#sales-channels).

## Wrapped by the SDK

You normally never write these - the listed helper calls them for you.

Content reads live under `public`. Commerce also uses `cart` and `account`.

| Operation | Client method | Result |
| --- | --- | --- |
| `public.page.get` | `cms.pages.get(path)` | Page with resolved blocks, or `null` |
| `public.page.getById` | `cms.pages.getById(id)` | Published page with blocks, or `null` |
| `public.page.listPage` | `cms.pages.published()` | Published summaries and cursor |
| `public.page.byType` | `cms.pages.list({ parent })` | Child pages and paging data |
| `public.model.records` | `cms.records.list(model)` | Model records and cursor |
| `public.page.layouts` | `cms.layouts.get(path)` | Layout groups |
| `public.siteConfig` | `cms.site.settings()` | Site name, languages, features and branding |
| `public.form.get` | `cms.forms.get(id)` | Form fields and settings |
| `public.form.submit` | `cms.forms.submit(id, values)` | Submission result |

### Published pages

```ts
import { CmssyError, fetchCmssyPageSummaries, fetchAllCmssyPageSummaries } from "@cmssy/core";

const first = await fetchCmssyPageSummaries(cmssy, { limit: 25 });
if (first.hasMore) {
  const next = await fetchCmssyPageSummaries(cmssy, { limit: 25, after: first.nextCursor });
}

// For a sitemap or static paths, get every summary or fail the read.
async function sitemapRoutes() {
  try {
    const pages = await fetchAllCmssyPageSummaries(cmssy, {
      verifyRoutes: true,
      maxItems: 5000,
    });
    return pages.map(page => page.slug);
  } catch (error) {
    if (error instanceof CmssyError && error.code === "PAGINATION_LIMIT_EXCEEDED") {
      console.error("Sitemap exceeds 5000 pages. Keep the last successful file.");
    }
    throw error;
  }
}
```

The default limit is 50. Values outside 1-100 are rejected. Use either
`offset` (0-10,000) or `after`. Cursors belong to one workspace. Each window
uses creation time and ID so that dragging a page in the editor cannot move
it past the cursor. The all-pages helper restores editor order after the last
batch. Publishing and unpublishing can still change the set between requests. Each batch is a metered delivery request.
The all-pages helper follows cursors in batches of 100 and skips the count.
With `maxItems`, the last request shrinks to the remaining budget. Exactly
5,000 pages fit. If another page exists, the call throws before returning any
routes. The cap applies to each scan. At 100 per request, verifying 5,000
pages costs 100 requests in the absence of retries. A single batch needs no
second scan. Omit the cap to keep the previous complete read behavior.

A duplicate route or page ID fails the all-pages read. With Core 19.46.1 or
later, use `literalSlugs: true` only if your router preserves distinct paths
such as `/team` and `/team/`. Retry from the beginning
once edits have settled. Core 19.45.1 also rejects an empty continuation.
With Core 19.46 or later, `verifyRoutes: true` reads multi-batch lists twice
and rejects a changed route set. It restarts once on an empty continuation
and halves the batch size if the deployment explicitly rejects the query cost.
Cache only the final result. Each scan is metered and separate requests do
not share a snapshot. Deploy `public.page.listPage` before using the helpers. See the [CLI
migration steps](../cli.md#the-delivery-operations) for older generated documents.

## Custom selections

For ordinary reads use `cms.records.list` and `cms.pages.list`. The documents
below illustrate the underlying GraphQL when you need different fields or
raw translation maps.

### Custom model records

```graphql
query PublicModelRecords(
  $modelSlug: String!
  $filter: JSON
  $sort: String
  $limit: Int
  $after: String
  $populate: [String!]
) {
  public {
    model {
      records(
        modelSlug: $modelSlug
        filter: $filter
        sort: $sort
        limit: $limit
        after: $after
        populate: $populate
      ) {
        items {
          id
          modelId
          data
          status
          createdAt
          updatedAt
        }
        total
        hasMore
        nextCursor
      }
    }
  }
}
```

Continue with `after` and the previous `nextCursor`. Keep workspace, locale,
filters and order fixed. A cursor resumes after the last key and ID. Changes
to a sort key can still move a record across the boundary.

- Published summaries use creation time and ID. Page lists by type or parent
  support editorial order ascending, publication time descending and custom
  fields in either direction. Choose cursor pagination for long walks.
- Record and product lists support `createdAt`, `updatedAt`, `status` and
  scalar model fields in either direction. Text sorting compares up to 256
  code points and uses ID to break ties.
- Structured and list-valued sorts may encode an offset. If `hasMore` is true
  and `nextCursor` is null, narrow the filter or restart with `createdAt_asc`.
  SDK cursor continuation raises `PAGINATION_ERROR` in this case.
- Numbered pages accept offsets from 0 to 10,000. This is the number of rows
  skipped. Standard page, record, product and ranked catalogue requests
  default to 20 results and accept at most 50. Detailed product variants
  accept up to 5. Never mix a nonzero offset with a cursor.

`$sort` is `<fieldKey>_asc` or `<fieldKey>_desc` (`CmssyRecordSort`); any other
value, or an unknown field key, is rejected with `BAD_USER_INPUT`. Omit it for
the model's default sort, else newest first.

`MODEL_RECORDS_QUERY` and `MODEL_DEFINITIONS_QUERY` are exported from
`@cmssy/core/internal` if you prefer the SDK's strings over your own. That entry
point is unstable by name: it is where the adapters read from, and nothing
promises the shape across a minor.

### List child pages (blog index, docs tree)

```graphql
query PublicPagesByType(
  $parentSlug: String
  $search: String
  $limit: Int
  $offset: Int
  $locale: String
) {
  public {
    page {
      byType(
        parentSlug: $parentSlug
        search: $search
        limit: $limit
        offset: $offset
        locale: $locale
      ) {
        items {
          id
          slug
          fullSlug
          publishedAt
          displayName
          seoTitle
          seoDescription
          customFields
          pageType
        }
        total
        hasMore
      }
    }
  }
}
```

`byType` also takes `pageType`, `sortBy`, `includeDrafts`, `previewSecret` and
`customFieldFilters`; `limit` defaults to 9, not to unbounded.

`locale` picks the language of media alt text in `customFields`. A page's custom
fields are not stored per language, so without it a media value (a post's cover
image, say) carries the alt of the workspace default language only. Pass the
language the page renders in - `context.locale.current` in a block loader - and
each media value carries the asset's alt in that language, falling back to the
default language, then to any language that has one. A language the workspace
has not enabled reads as the default language.

This powers a blog or docs index - see the [listing recipe](../building-blocks/recipes.md).

### Submit a form

```graphql
mutation SubmitForm($formId: ID!, $input: SubmitFormInput!) {
  public {
    form {
      submit(formId: $formId, input: $input) {
        success
        message
        submissionId
        redirectUrl
      }
    }
  }
}
```

Exported as `SUBMIT_FORM_MUTATION`; pass `{ formId, input: { data } }`.

## Member auth operations

The `siteMember { ... }` mutations (`siteMember.login`, `siteMember.register`,
`siteMember.refresh`, `siteMember.logout`, `siteMember.forgotPassword`,
`siteMember.resetPassword`, `siteMember.verifyEmail`) back the auth flow.
`account.profile`, `account.prices` and `siteMember.updateProfile`, `changePassword`,
`requestLoginChange`, `confirmLoginChange` and `deleteAccount` let a signed-in
member manage their own account. Since
10.0 you call them yourself - **server-side only**, sealing the returned tokens
into an httpOnly cookie. Never from the browser: the response carries a refresh
token. See [Member auth](../auth/member-auth.md).

## Notes

- `data` and `filter` use the `JSON` scalar - pass plain objects.
- `customFields` on pages is a `JSON` map of the page type's custom fields.
- Reads return only **published** content unless a valid `previewSecret` is
  supplied (the SDK does this in edit mode via your `draftSecret`).
