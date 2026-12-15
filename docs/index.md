---
title: cmssy SDK
description: Build a headless site on cmssy with Next.js, Astro or React Router - render cmssy pages in your own app and edit them visually.
---

# cmssy SDK

cmssy is a headless, multi-tenant CMS. cmssy owns the backend - content, commerce,
auth, forms, data - and the visual block editor. **Your app owns rendering and
hosting.**

cmssy never renders or hosts your site. It stores content and serves it over a
GraphQL delivery API; your app fetches and renders it.

## The framework is an adapter, never the foundation

Everything that is not rendering - the delivery client, the config, the editor
protocol, webhook verification - lives in **`@cmssy/core`**, which imports **no
framework and no Node built-ins**. A test fails the build if that ever stops being
true.

So a Next app, an Astro app and a React Router app all talk to the same core. You
are not buying into React by choosing cmssy.

cmssy never scaffolds your app. Create it with your framework's own CLI, then
wire cmssy into it:

```bash
npx create-next-app@latest my-site   # or: npm create astro@latest / npx create-react-router@latest
cd my-site
npx @cmssy/cli@latest init   # generates the cmssy wiring for the detected framework
npx @cmssy/cli@latest link   # connects it to your workspace
```

## Packages

| Package                | Use it for                                                                                                                                                                                                                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@cmssy/core`          | The foundation: delivery client, config, secrets, webhooks, the editor protocol, `checkCmssyEditMode`. No framework.                                                                                                                                                                      |
| `@cmssy/react`         | Rendering: block registry (`defineBlock`, `fields`), `CmssyServerPage`, the edit bridge, hooks.                                                                                                                                                                                           |
| `@cmssy/next`          | Next.js. One entry per runtime: `/server` (RSC + route handlers), `/middleware` (edge), `/client` (browser).                                                                                                                                                                              |
| `@cmssy/astro`         | Astro: middleware, page loader, sitemap, robots. Depends on `@cmssy/core` alone - no React, no Next.                                                                                                                                                                                      |
| `@cmssy/remix`         | React Router 7+: loader, framing CSP, sitemap, robots.                                                                                                                                                                                                                                     |
| `@cmssy/eslint-plugin` | Catches what a build cannot: a client component reaching the cmssy config - written with `defineCmssyConfig` or by hand - or reading a `CMSSY_*` variable itself, and a provider mounted on the public root but not on `/cmssy-edit`. `cmssy init` wires it into the app's eslint config. |
| `@cmssy/codemod`       | `npx @cmssy/codemod v8 .` - rewrites imports across a major.                                                                                                                                                                                                                              |
| `@cmssy/cli`           | `cmssy init` generates the cmssy wiring into an existing app; `cmssy add block` scaffolds and registers a new block; `cmssy link` connects the app to a workspace; `cmssy sync-manifest` pushes the block and layout manifest from the build.                                             |

## Documentation map

- **Getting Started** - [Quickstart](./getting-started/quickstart.md): a working headless project end to end.
- **CLI** - [`cmssy init` + `cmssy add block` + `cmssy link` + `cmssy sync-manifest`](./cli.md): generate the wiring, scaffold blocks, connect a workspace without hand-copying secrets, push the manifest from the build.
- **Architecture** - [What lives where, and why](./architecture.md): the layering, and the two outages that forced it.
- **Frameworks**
  - [Next.js wiring](./wiring.md) - the complete, correct way to mount cmssy. Copy it whole.
  - [Astro](./astro.md) - the adapter that proves the core is framework-free.
  - [React Router / Remix](./remix.md) - and why it needs no `/cmssy-edit` route.
  - [React + Vite](./vite.md) - SPA and Vite SSR, with no adapter package.
- **Building Blocks**
  - [Authoring a block](./building-blocks/authoring-blocks.md) - `defineBlock`, `fields`, the component contract.
  - [Server loaders](./building-blocks/server-loaders.md) - fetch data during SSR for SEO and no loading flash.
  - [Models for data, blocks for view](./building-blocks/models-for-data.md) - workspace models + `fields.relation`, and why record collections never live in repeaters.
  - [Block recipes](./building-blocks/recipes.md) - rich text, listing child pages, forms, SEO.
  - [Migrate a shared repeater to localized fields](./building-blocks/migrating-localized-fields.md) - dry run, backfill drafts, verify translations and inspect undeclared fields.
  - [Renaming or removing blocks safely](./building-blocks/renaming-and-removing-blocks.md) - what `sync-manifest` reports before a push, and the order that keeps a live site intact.
- **Auth** - [Member auth](./auth/member-auth.md): the `siteMember` mutations and the rules that keep tokens out of the browser. App-owned since 10.0.
- **Testing** - [`checkCmssyEditMode`](./testing.md): the editor is the one path a build cannot check.
- **Troubleshooting** - [Symptom → cause](./troubleshooting.md): every row cost us more than half a day.
- **Releasing** - [How these packages reach npm](./releasing.md): trusted publishing, the publish order, and why schema drift is not a PR gate.
- **Migrating** - [v17 → v18](./migrations/v17-to-v18.md) · [v16 → v17](./migrations/v16-to-v17.md) · [v14 → v15](./migrations/v14-to-v15.md) · [v13 → v14](./migrations/v13-to-v14.md) · [v12 → v13](./migrations/v12-to-v13.md) · [v11 → v12](./migrations/v11-to-v12.md) · [v10 → v11](./migrations/v10-to-v11.md) · [v9 → v10](./migrations/v9-to-v10.md) · [v8 → v9](./migrations/v8-to-v9.md) · [v7 → v8](./migrations/v7-to-v8.md) · [v4 → v5](./migrations/v4-to-v5.md) · [v3 → v4](./migrations/v3-to-v4.md)
- **Reference**
  - [API reference](./reference/sdk-api.md) - every export.
  - [Delivery API](./reference/delivery-api.md) - the public GraphQL queries you can run.

> Each guide is backed by a real, compiling example. If something here disagrees
> with the SDK's behaviour, the SDK is right - please open an issue.
