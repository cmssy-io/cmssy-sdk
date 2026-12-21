# @cmssy/react

Define blocks, render published pages and connect the live editor for a
[cmssy](https://cmssy.com) site. Next.js App Router projects can also use
[`@cmssy/next`](https://www.npmjs.com/package/@cmssy/next).

```bash
pnpm add @cmssy/core@next @cmssy/react@next
```

The `next` tag selects the v20 beta. For stable v20, use `20.0.0` for both packages.

## Define a block and render a page

```tsx
// cmssy/blocks.tsx
import { defineBlock, fields, type BlockProps } from "@cmssy/react";

const props = {
  heading: fields.text({ label: "Heading", required: true }),
  text: fields.textarea({ label: "Text" }),
};

function Hero({ content }: BlockProps<typeof props>) {
  return <section><h1>{content.heading}</h1><p>{content.text}</p></section>;
}

export const blocks = [
  defineBlock({ type: "hero", label: "Hero", component: Hero, props }),
];
```

```tsx
// cmssy/render.tsx
import { createSite } from "@cmssy/react";
import { blocks } from "./blocks";

const site = createSite({ org: "studio", workspaceSlug: "journal", blocks });

export async function renderPage(path: string[]) {
  const route = await site.resolve({ path });
  if (!route) return null;
  return <main><route.Content /></main>;
}
```

## Fetch data and resolve routes

Use the framework-neutral client for data. On a server, `createSite` from
`@cmssy/react` also resolves a page, layout regions and block loaders.
See the [site adapters](https://github.com/cmssy-io/cmssy-sdk/blob/main/docs/reference/client.md#use-a-site-adapter).

```ts
import { createClient } from "@cmssy/core";

const cms = createClient({ org: "studio", workspaceSlug: "journal" });
const posts = await cms.pages.list({ parent: "/blog", limit: 9 });
```

Import `createCmssyClient`, `graphqlRequest` and `typedOperation` from
`@cmssy/core` in v20. The [codemod](https://github.com/cmssy-io/cmssy-sdk/blob/main/docs/migrations/v19-to-v20.md)
moves named imports.

## Live editor (client)

`@cmssy/react/client` exposes the lazy editor + layout wrappers that keep block
chunks isolated:

```tsx
"use client";
import { CmssyLazyEditor, type CmssyLazyEditorProps } from "@cmssy/react/client";

export const CmssyEditor = (props: Omit<CmssyLazyEditorProps, "load">) => (
  <CmssyLazyEditor {...props} load={() => import("./blocks")} />
);
```

The editor talks to the cmssy admin over the `cmssy:*` bridge protocol for live
preview.

## Versioning: this package, not the API

**Pinning this package does not pin the API it talks to.** The package version
covers this client - its exports and their behaviour, normal semver. The cmssy
delivery API is a hosted service whose GraphQL schema can change on any deploy,
without a release here.

There is no dated API version to pin; the delivery endpoint has no version
segment. What protects you today is that a breaking schema change cannot merge
silently - it is caught by a gate that validates the SDK's own operations, and
shipping one anyway takes a recorded approval - and that fields we intend to
remove are marked `@deprecated` first. There is no guaranteed deprecation window
and no minimum notice period. Details in
[`@cmssy/core`](https://www.npmjs.com/package/@cmssy/core).

## License

MIT
