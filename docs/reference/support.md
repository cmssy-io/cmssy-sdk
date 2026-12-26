---
title: Versions and support
description: Which SDK majors get fixes and until when, and how long a Delivery API field stays after it is deprecated.
---

# Versions and support

Two things change on their own schedule: the SDK packages in your lockfile and
the hosted Delivery API they call. Each has its own promise.

## SDK packages

| Major | Released | Gets | Until |
| --- | --- | --- | --- |
| v20 | 2026-12-21 | features and all fixes | v21 is released, then critical fixes for 6 months |
| v19 | 2026-10-01 | critical fixes | 2027-06-21 |
| v18 and older | - | no fixes | - |

- **A new major comes out at most once every 6 months.** v21 is not released
  before 2027-06-21.
- **The previous major gets critical fixes for 6 months** after the new one is
  released. From v20 on, every major is supported for at least 12 months.
- **A critical fix** is one for a security hole, for a wrong price, payment or
  order, or for lost data. It is a patch of the last minor, so move to the last
  minor of your major first.
- An export marked `@deprecated` is removed only in a major. Every major has a
  migration guide.

This covers the eight packages that share one version: `core`, `react`, `next`,
`astro`, `remix`, `cli`, `codemod` and `eslint-plugin`. `@cmssy/types` has its
own version and is supported in the version your `@cmssy/core` requires.

### Leaving in v21

Nothing has to change before v21. What you change now is one thing less to do
then.

- **The SDK stops filling `$workspaceId`** in `cms.graphql.query` and
  `queryScoped`. Remove the variable and its argument from your documents: the
  delivery route names the workspace. In development the SDK warns about each
  one.
- **`resolveWorkspaceId()`** on the client of `createCmssyClient`. Read
  `workspaceId` from `cms.site.settings()` if you need the id itself.
- **The `workspaceId` option** of `queryScoped`, `getBuyerPrices`,
  `getBuyerCatalogPrices`, `getPublicPrices`, `getPublicCatalogPrices`,
  `fetchPage` and the block data handlers. Leave it out.

## Delivery API

The API has no version to pin. A deploy reaches every site at once, so the
promise is about time.

- **A field, argument, input field or enum value stays for at least 6 months**
  after it is marked `@deprecated`. The reason in the schema names the
  replacement and ends with the date: `Removed on or after 2027-07-01.`
- **A change that would break a valid query counts as a removal.** The new shape
  is added next to the old one, and the old one is deprecated.
- **The one exception is a security hole.** It is closed at once, and the
  changelog says what stopped working.

The promise covers the schema at `/public/<org>/<workspace>/graphql`. It does not
cover the admin API, or what a `JSON` field holds: that is your own content, and
it follows your models.

## What to do in your project

- Pin the SDK packages to one exact version and upgrade them together.
- Generate types from the delivery endpoint and run codegen in your CI. A
  deprecated field shows up in your editor, and a removed one fails the build.
- Plan one SDK upgrade a year. Check this page for the date your major stops
  getting fixes.
