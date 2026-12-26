---
title: Server loaders
description: Fetch a block's data during server-side rendering so it is crawlable, renders without a loading flash, and keeps server-only dependencies out of the client bundle.
---

# Server loaders

A block's `loader` runs **on the server during SSR** and passes its result to the
block component as the `data` prop. Use it to fetch content, run heavy
transforms, or call the delivery API before the page is sent to the browser -
instead of fetching client-side in a `useEffect`.

Why it matters:

- **SEO** - the content is in the server-rendered HTML, so crawlers see it.
- **No flash** - the block renders populated on first paint; no skeleton.
- **Smaller client bundle** - server-only dependencies (a syntax highlighter, an
  HTML sanitizer) never reach the browser.

## The contract

```ts
import { defineBlock } from "@cmssy/react";

defineBlock({
  type: "my-block",
  loader: async ({ content, context }) => {
    // runs on the server, during SSR only; returns RSC-serializable data
    return { html: "" };
  },
  component: MyBlock, // receives { content, context, data }
});
```

Rules:

- The loader runs in `CmssyServerPage` during SSR, and in the editor whenever
  the app mounts the block data route below. Mount it: without it a loader block
  is frozen in the editor - it keeps whatever the page was rendered with, and a
  block the editor has just added has nothing at all.
- The return value crosses the server→client boundary, so it must be
  **RSC-serializable**: plain objects, arrays, and primitives. No functions or
  class instances.
- `content` is the block's resolved content; `context` is the
  `CmssyBlockContext` (`locale`, `isPreview`, `forms`).

The component types `data` as optional and degrades when it is missing:

```tsx
function MyBlock({
  content,
  data,
}: {
  content: Record<string, unknown>;
  data?: { html?: string };
}) {
  if (!data?.html) return <pre>{String(content.code ?? "")}</pre>;
  return <div dangerouslySetInnerHTML={{ __html: data.html }} />;
}
```

Returning `null` when the data is empty is a legitimate answer for the public
site - an empty product grid should not leave a heading over nothing. Know what
it costs in the editor: a block that renders nothing occupies no space, so there
is nothing to click. The editor marks it in the Layers panel as rendering
nothing on this page, and selecting it there opens its properties as usual. It
raises no warning: rendering nothing is allowed.

## Resolving loaders as the editor types

The editor patches a block's **content** over the bridge; it cannot run your
loader, which is server code holding your API credentials. Mount one route and
the editor gets a way to ask the server for it:

```ts
// app/api/cmssy/block-data/route.ts
import { createCmssyBlockDataRoute } from "@cmssy/next/server";
import { cmssy } from "@/cmssy.config";
import { blocks } from "@/cmssy/blocks";

export const POST = createCmssyBlockDataRoute(cmssy, blocks);
```

The route answers **only a request carrying an edit token**. `createCmssyPage`
mints one from your `draftSecret` on a page it has already verified as framed,
binds it to that page's slug, and gives it to the editor; the client sends it
back on every block data request. Anything else - including a hand-set
`x-cmssy-edit` header - gets a 403. It needs `config.draftSecret`, and answers
500 without it rather than running your loaders unverified.

With it mounted, changing a category or a limit in the inspector re-runs the
loader and the block updates in place. Without it, the SDK logs one warning and
leaves the block with the data the page was rendered with.

The default path is `/api/cmssy/block-data`. If you mount it elsewhere, tell the
bridge: `edit={{ ...edit, blockDataUrl: "/your/path" }}`.

### Astro and React Router

The same route, one helper each:

```ts
// astro: src/pages/api/cmssy/block-data.ts
import { createCmssyBlockDataEndpoint } from "@cmssy/astro";
export const prerender = false;
export const POST = createCmssyBlockDataEndpoint(cmssy, blocks);
```

```ts
// react router: app/routes/block-data.ts
import { createCmssyBlockDataAction } from "@cmssy/remix";
export const action = createCmssyBlockDataAction(cmssy, blocks);

// app/routes.ts - before the catch-all
route("api/cmssy/block-data", "routes/block-data.ts"),
```

`loadCmssyPage` (astro) and `createCmssyLoader` (react router) return
`blockDataToken` and `acceptsEditToken` on a verified editor request. Hand them
to the bridge alongside the origin:

```tsx
<CmssyEditablePage edit={{ editorOrigin, blockDataToken, acceptsEditToken }} ... />
```

`acceptsEditToken` tells the cmssy editor that this server verifies edit tokens
in `cmssySecret`, so it stops sending the raw draft secret in the URL.

The route only reruns loaders after an edit. For the editor to open with loader
data, resolve the page blocks yourself (Next's `createCmssyEditPage` does this
for you) and pass both halves. Use the draft secret only on a verified edit
request (`isEdit`): `/cmssy-edit/*` is reachable without one, and the secret
would put unpublished records into the props the page serializes.

```ts
const pageBlocks = await resolveEditorBlockData({
  page, blocks, locale, defaultLocale, enabledLocales, config: cmssy,
  isPreview: isEdit,
  previewSecret: isEdit ? cmssy.draftSecret : undefined,
});
// <CmssyEditor ... data={pageBlocks.data} resolvedContent={pageBlocks.content} />
```

`cmssy init` scaffolds the route for all three frameworks and this resolution
for Astro and React Router.

For a route you write yourself, `mintCmssyEditToken`, `verifyCmssyEditToken` and
`CMSSY_EDIT_TOKEN_HEADER` are exported from `@cmssy/core`, and
`handleBlockDataRequest` from `@cmssy/react` runs the loaders once you have
decided the caller is the editor. It deliberately does not authenticate - it
runs your loaders, so the check belongs where you can see it.

## Keep server-only code out of the client bundle

A block module is also reachable from the editor's client bundle. If your loader
statically imports a server-only or heavy dependency, it gets bundled for the
browser too. Two guards prevent that:

1. **Dynamic `import()` inside the loader** - the dependency is only pulled in
   when the loader actually runs (on the server).
2. **A runtime `window` guard** in any shared server helper - a hard failure if
   it is ever reached on the client.

```ts
// block.ts
loader: async ({ content }) => {
  const code = typeof content.code === "string" ? content.code : "";
  if (!code) return { html: "" };
  const { codeToHtml } = await import("shiki"); // server-only, lazy
  return { html: await codeToHtml(code, { lang: "ts", theme: "github-light" }) };
},
```

```ts
// load-posts.ts (a server-only helper imported via dynamic import())
import { createClient } from "@cmssy/core";
import { cmssy } from "@/cmssy.config";

const client = createClient(cmssy);

export async function loadPosts(vars: { parentSlug: string; limit: number }) {
  if (typeof window !== "undefined") {
    throw new Error("loadPosts must only run on the server");
  }
  const data = await client.graphql.query(PUBLIC_PAGES_QUERY, vars);
  return data.public.page.byType;
}
```

`PUBLIC_PAGES_QUERY` is your document, so give it the types it sends and
returns - `typedOperation<Result, Variables>` from `@cmssy/core` marks a query
string with them and leaves it a string at runtime:

```ts
import { typedOperation } from "@cmssy/core";

export const PUBLIC_PAGES_QUERY = typedOperation<
  { public: { page: { byType: { items: unknown[]; hasMore: boolean } } } },
  { workspaceId: string; parentSlug?: string | null; limit?: number | null }
>(`query PublicPagesByType(
  $workspaceId: String!
  $parentSlug: String
  $limit: Int
) {
  public {
    page {
      byType(workspaceId: $workspaceId, parentSlug: $parentSlug, limit: $limit) {
        items { id slug fullSlug publishedAt }
        hasMore
      }
    }
  }
}`);
```

`$workspaceId` is no longer needed: the delivery route names the workspace, so
a new document can leave out the variable and the `workspaceId` argument. A
document that still declares it keeps working - the client fills it, you never
pass it - and in development the client warns once per operation.

Without `typedOperation` the call still works - a plain string infers nothing, so you supply
your own generic as before - but a renamed variable is then a 400 at runtime
instead of a build error.

```ts
// block.ts - the loader stays tiny; the helper is only imported on the server
loader: async ({ content }) => {
  const parentSlug = resolveParentSlug(content);
  if (!parentSlug) return null;
  const { loadPosts } = await import("./load-posts");
  return loadPosts({ parentSlug, limit: Number(content.postsPerPage) || 9 });
},
```

## Calling the delivery API

For a simple list, a site loader can use the request-scoped client directly.
See [`createSite`](../reference/client.md#use-a-site-adapter). A custom
document needs no workspace variable. `client.graphql.query` still resolves a
declared `$workspaceId` from the client workspace and fills in the
`x-workspace-id` header, and warns about it once per operation in development.

## Hybrid: SSR first page, client interactivity after

A loader does not have to own all data forever. A common pattern: load the first
page server-side via the loader, seed the client hook's initial state from
`data`, and keep search / pagination / filtering on the client.

```tsx
function BlogPosts({ content, context, data }) {
  // seed initial state from the SSR `data`; client effects handle the rest
  const state = useBlogPosts(content, context, data);
  // ...
}
```

When `data` is present the client skips its initial fetch entirely; only
user-driven actions (typing a search, scrolling for more) hit the network.

## Worked examples in this repo

| Block             | Loader does                                    | Server-only dep |
| ----------------- | ---------------------------------------------- | --------------- |
| `docs-code-block` | Server-side syntax highlighting → `data.html`  | `shiki`         |
| `legal`           | Sanitizes CMS-authored HTML → `data.sections`  | `sanitize-html` |
| `blog-posts`      | Fetches the first page of posts → `data.items` | delivery API    |

## Checklist

- [ ] Loader returns RSC-serializable data (plain objects/arrays/primitives).
- [ ] `createCmssyBlockDataRoute` is mounted, so the editor can resolve loaders.
- [ ] Component renders a fallback when `data` is `undefined`.
- [ ] Server-only deps are behind dynamic `import()`.
- [ ] Shared server helpers guard on `typeof window !== "undefined"`.
- [ ] Delivery calls use the client for the selected organization and workspace.
