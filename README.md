# cmssy SDK

Use [cmssy](https://cmssy.io) to manage content and edit a site visually.
Your app renders and hosts it. The same delivery client works in a server,
browser, build script or framework adapter.

## Try v20

Install `@cmssy/core@20.10.0`. Public reads need an organization and workspace slug.

```ts
import { createClient } from "@cmssy/core";

const cms = createClient({ org: "studio", workspaceSlug: "journal" });
const posts = await cms.pages.list({
  parent: "/blog",
  locale: "pl",
  limit: 9,
  sort: { publishedAt: "desc" },
});

for (const post of posts.items) console.log(post.fullSlug, post.displayName);
```

Start with the [site quickstart](docs/getting-started/quickstart.md),
[typed client examples](docs/reference/client.md) or
[v19 migration guide](docs/migrations/v19-to-v20.md).

## Packages

| Package                | Description                                                                                                                                                                      |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@cmssy/core`          | Delivery client, commerce, config, webhooks and editor protocol. Framework-independent.                                                                     |
| `@cmssy/react`         | Rendering: block registry, field controls, `CmssyServerPage`, the edit bridge.                                                                                                   |
| `@cmssy/next`          | Next.js bindings, one entry per runtime: `/server`, `/middleware`, `/client`, `/testing`.                                                                                                |
| `@cmssy/remix`         | React Router 7+ bindings: page loader, framing CSP. No edit route needed - a React Router page always sees its query string.                                                      |
| `@cmssy/astro`         | Astro bindings: middleware, page loader. Depends on `@cmssy/core`; `@cmssy/react` is a peer - blocks render as React islands.                                                    |
| `@cmssy/eslint-plugin` | Catches the crash a build cannot: a client component reaching the cmssy config.                                                                                                  |
| `@cmssy/codemod`       | `npx @cmssy/codemod@20.10.0 v20 . --dry` previews the import migration.                                                                                                                     |
| `@cmssy/cli`           | [`cmssy init`](docs/cli.md) generates the cmssy wiring; `cmssy link` connects it to a workspace; [`cmssy types`](docs/cli.md#cmssy-types-cmssycli) types the workspace's models; [`cmssy sync-manifest`](docs/cli.md#cmssy-sync-manifest-cmssycli) pushes the block and layout manifest from the build; [`cmssy template`](docs/cli.md#cmssy-template-cmssycli) lists the storefront template changes a shop has not received. |

## Docs

|                                                       |                                                                                                          |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| [**Architecture**](docs/architecture.md)              | What lives in which package, and why. The framework is an adapter, never the foundation.                 |
| [**Reference wiring**](docs/wiring.md)                | The complete, correct way to mount cmssy - copy it whole. The pieces depend on each other.               |
| [**Troubleshooting**](docs/troubleshooting.md)        | Symptom → cause. Every row cost us half a day, and none of them failed a build.                          |
| [**Testing**](docs/testing.md)                        | `checkCmssyEditMode` - the editor is the one path a build cannot check.                                  |
| [**API reference**](docs/reference/sdk-api.md)        | Every public export, with signatures: gateway, editor wiring, blocks.                                    |
| [**Versions and support**](docs/reference/support.md) | Which majors get fixes and until when, and how long a deprecated API field stays.                        |
| [**Migrating to v20**](docs/migrations/v19-to-v20.md) | Move three delivery imports to Core and adopt the client incrementally. |
| [**Migrating to v19**](docs/migrations/v18-to-v19.md) | Include the media type in fixtures. |
| [**Migrating to v18**](docs/migrations/v17-to-v18.md) | Update form submission results. |
| [**Migrating to v17**](docs/migrations/v16-to-v17.md) | The SDK stops hand-declaring what the schema owns. Run `npx @cmssy/cli@latest types` and commit it; no codemod, no import changes. |
| [**Migrating to v15**](docs/migrations/v14-to-v15.md) | One word for layout regions: `layoutRegions`, `region=`, `CmssyLayoutGroup.region`. Codemod: `npx @cmssy/codemod v15 ./`. |
| [**Migrating to v14**](docs/migrations/v13-to-v14.md) | Region settings are yours to declare. `CmssyLayoutSettings` is gone; `group.settings` is the JSON of your schema.     |
| [**Migrating to v13**](docs/migrations/v12-to-v13.md) | Layout regions are yours to declare. `layoutPositionValues` is gone; `position` is typed to your config. |
| [**Migrating to v12**](docs/migrations/v11-to-v12.md) | A media value is the asset's identity, not its address; read `url` off it.                               |
| [**Migrating to v11**](docs/migrations/v10-to-v11.md) | Public routes were never cached. `editMode` is now a prop, and you generate your static params.          |
| [**Migrating to v10**](docs/migrations/v9-to-v10.md)  | The SDK stopped mirroring the graph. Your queries, your SEO, your auth.                                  |
| [**Migrating to v9**](docs/migrations/v8-to-v9.md)    | The config locale override is gone. The workspace languages rule everywhere.                             |
| [**Migrating to v8**](docs/migrations/v7-to-v8.md)    | A block's content is typed by its schema. A renamed field is now a build error.                          |
| [**Migrating to v5**](docs/migrations/v4-to-v5.md)    | One command: `npx @cmssy/codemod v5 .`. The imports moved; the wiring did not.                           |
| [**Migrating to v4**](docs/migrations/v3-to-v4.md)    | The editor moved to its own route. Skip this and your preview goes blank.                                |
| [**Changelog**](CHANGELOG.md)                         | Every entry answers one question: do I have to do anything?                                              |

## Render a site

`cmssy init` generates the public route, preview wiring and block registry
for an existing framework project. In Next.js keep the generated proxy,
draft route and dedicated editor route. The [wiring guide](docs/wiring.md)
explains how the separate factories fit together.

For a new route with one shared site object, see
[`createSite`](docs/reference/client.md#use-a-site-adapter). It supplies
the route and passes a request-scoped client to server loaders.

## Where application code fits

Use the methods of `createClient` for records, pages, layouts, forms and settings.
Build a cart, a checkout, order pages and a member account on
[your own GraphQL operations](docs/reference/client.md#write-your-own-operations):
you choose the fields, codegen types them and `cms.graphql` sends them. The app
controls sessions, routing, cache invalidation and checkout UI.

Reverse charge and VAT exemptions are the same: cmssy decides the tax
treatment and records it on the cart and order (`taxTreatment`, with the
`legalNote` to print); the invoice wording and the VAT filings stay the
merchant's. See [Reverse charge and VAT exemptions](docs/auth/member-auth.md#reverse-charge-and-vat-exemptions).

## Examples

- [simple-blog](https://github.com/cmssy-io/examples/tree/main/simple-blog)
  uses a shared delivery client alongside typed GraphQL documents.
- [astro-storefront](https://github.com/cmssy-io/examples/tree/main/astro-storefront)
  and [remix-storefront](https://github.com/cmssy-io/examples/tree/main/remix-storefront)
  filter and page through `commerce.products.list`.
- [next-storefront](https://github.com/cmssy-io/examples/tree/main/next-storefront)
  checks channel pricing with `commerce.prices.public` and keeps member sessions
  in the app.
- The cmssy website uses `forms.submit` for contact forms and
  `pages.getById` for published blocks. Its navigation keeps translation maps
  by reading a typed `public.page.byType` document in batches of up to 50.

Keep the CLI and runtime packages on the same release. The
[migration guide](docs/migrations/v19-to-v20.md) shows the required import
changes and how to preview them with the codemod.
