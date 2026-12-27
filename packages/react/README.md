# @cmssy/react

Define blocks, render published pages and connect the live editor for a
[cmssy](https://cmssy.com) site. Next.js App Router projects can also use
[`@cmssy/next`](https://www.npmjs.com/package/@cmssy/next).

```bash
pnpm add @cmssy/core@20.10.0 @cmssy/react@20.10.0
```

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

## Versions and support

The latest major gets features and all fixes, and the previous one gets critical
fixes for 6 months after the new major is released. A Delivery API field stays
for at least 6 months after it is marked `@deprecated`. Dates and details:
[Versions and support](https://github.com/cmssy-io/cmssy-sdk/blob/main/docs/reference/support.md).

## License

MIT
