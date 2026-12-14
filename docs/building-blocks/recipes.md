---
title: Block recipes
description: Copy-paste patterns for the blocks every cmssy site needs - rendering rich text safely, listing child pages, submitting a form, and wiring SEO metadata.
---

# Block recipes

Concrete, working patterns for the things most cmssy projects need. Each recipe
uses only what the SDK actually exports; where the SDK has no helper (rich-text
sanitizing, listing child pages), the recipe gives the canonical consumer-side
pattern you implement in your own app.

## Render rich text safely

The SDK does **not** sanitize or render rich text for you - a `fields.richText`
value is just an HTML string. Rendering it with `dangerouslySetInnerHTML`
unsanitized is an XSS risk. Sanitize on the server in a [loader](./server-loaders.md)
so the dependency stays out of the client bundle, then render the clean HTML.

```ts
// blocks/prose/block.ts
import { defineBlock, fields } from "@cmssy/react";
import Prose from "./Prose";

export const proseBlock = defineBlock({
  type: "prose",
  label: "Prose",
  component: Prose,
  props: {
    body: fields.richText({ label: "Body" }),
  },
  loader: async ({ content }) => {
    const html = typeof content.body === "string" ? content.body : "";
    if (!html) return { html: "" };
    const { default: sanitizeHtml } = await import("sanitize-html");
    const clean = sanitizeHtml(html, {
      allowedTags: [
        "p",
        "strong",
        "em",
        "ul",
        "ol",
        "li",
        "a",
        "h2",
        "h3",
        "br",
      ],
      allowedAttributes: { a: ["href", "target", "rel"] },
      allowedSchemes: ["http", "https", "mailto", "tel"],
    });
    return { html: clean };
  },
});
```

```tsx
// blocks/prose/Prose.tsx
export default function Prose({ data }: { data?: { html?: string } }) {
  if (!data?.html) return null; // editor: loader did not run
  return (
    <div
      className="prose max-w-none"
      dangerouslySetInnerHTML={{ __html: data.html }}
    />
  );
}
```

Guard on `data` being absent: the editor resolves loaders only once
[the block data route](./server-loaders.md#resolving-loaders-as-the-editor-types)
is mounted, and the first render of a freshly added block still has none. Add
`sanitize-html` (and `@types/sanitize-html`) to your project.

### Text colors, highlights and code blocks

The cmssy rich text editor can color text, highlight it and tag code blocks
with a language. It stores plain HTML with inline styles, so nothing renders
until your sanitizer lets it through:

| Editor action | Stored HTML                                                                          |
| ------------- | ------------------------------------------------------------------------------------ |
| Text color    | `<span style="color: #DC2626">…</span>`                                              |
| Highlight     | `<mark data-color="#FACC1566" style="background-color: #FACC1566; color: inherit">…</mark>` |
| Code block    | `<pre><code class="language-typescript">…</code></pre>`                              |

Colors come from a fixed palette: text colors are 6-digit hex, highlight colors
8-digit hex (translucent, so the text stays readable on light and dark
backgrounds). The editor drops any other color it loads, but content written
through the API or MCP never passed through the editor - keep the regexes
below. Code languages are `typescript`, `javascript`, `json`, `bash`,
`css`, `html`, `graphql`, `python`, `sql`, `markdown`, `yaml` and `plaintext`; a
block left on auto-detect has no `class`.

A sanitizer that strips these leaves plain, unstyled text - nothing breaks. To
render them, extend the allowlist:

```ts
const clean = sanitizeHtml(html, {
  allowedTags: [
    "p", "strong", "em", "ul", "ol", "li", "a", "h2", "h3", "br",
    "span", "mark", "pre", "code",
  ],
  allowedAttributes: {
    a: ["href", "target", "rel"],
    span: ["style"],
    mark: ["data-color", "style"],
    code: ["class"],
  },
  allowedStyles: {
    span: { color: [/^#[0-9a-f]{6}$/i] },
    mark: {
      "background-color": [/^#[0-9a-f]{8}$/i],
      color: [/^inherit$/],
    },
  },
  allowedClasses: { code: [/^language-[a-z0-9]+$/] },
  allowedSchemes: ["http", "https", "mailto", "tel"],
});
```

The editor colors code only while you edit; the stored code block is plain
text. Highlight it in the same loader, **after** sanitizing, so the highlighter's
own markup is not stripped. With [shiki](https://shiki.style) (it inlines its
colors, so you need no theme CSS):

```ts
const CODE_BLOCK =
  /<pre[^>]*>\s*<code(?: class="language-([a-z0-9]+)")?[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi;

function decode(source: string): string {
  return source
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

async function highlightCode(html: string): Promise<string> {
  const blocks = [...html.matchAll(CODE_BLOCK)];
  if (blocks.length === 0) return html;
  const { codeToHtml } = await import("shiki");
  let out = "";
  let cursor = 0;
  for (const block of blocks) {
    const [full, lang = "plaintext", code] = block;
    const index = block.index ?? 0;
    const source = decode(code).replace(/\n$/, "");
    const options = {
      themes: { light: "github-light", dark: "github-dark" },
      defaultColor: "light",
    } as const;
    const highlighted = await codeToHtml(source, { ...options, lang }).catch(
      () => codeToHtml(source, { ...options, lang: "plaintext" }),
    );
    out += html.slice(cursor, index) + highlighted;
    cursor = index + full.length;
  }
  return out + html.slice(cursor);
}
```

Then return `{ html: await highlightCode(clean) }` from the loader. Add `shiki`
to your project; like `sanitize-html`, it is dynamically imported and stays out
of the client bundle. For a dark site, switch shiki's dual themes with its
[`--shiki-dark` CSS variables](https://shiki.style/guide/dual-themes).

## List child pages (a blog index)

There is no SDK helper for listing pages under a parent - you write the query and
run it through `queryScoped`, which auto-injects `workspaceId`. The delivery API
exposes `public.page.byType` for this (see [Delivery API](../reference/delivery-api.md)).

```ts
// blocks/blog-index/posts-query.ts
import { typedOperation } from "@cmssy/react";

export interface PostSummary {
  id: string;
  slug: string;
  fullSlug: string;
  publishedAt: string | null;
  displayName: unknown;
  seoTitle: unknown;
  seoDescription: unknown;
}

export const PUBLIC_PAGES_BY_TYPE = typedOperation<
  {
    public: {
      page: { byType: { items: PostSummary[]; hasMore: boolean; total: number } };
    };
  },
  {
    workspaceId: string;
    pageType?: string | null;
    parentSlug?: string | null;
    limit?: number | null;
    offset?: number | null;
  }
>(`query PublicPagesByType(
  $workspaceId: String!
  $pageType: String
  $parentSlug: String
  $limit: Int
  $offset: Int
) {
  public {
    page {
      byType(
        workspaceId: $workspaceId
        pageType: $pageType
        parentSlug: $parentSlug
        limit: $limit
        offset: $offset
      ) {
        items {
          id
          slug
          fullSlug
          publishedAt
          displayName
          seoTitle
          seoDescription
        }
        hasMore
        total
      }
    }
  }
}`);
```

A card that shows a cover image needs two more things: select `customFields`,
and pass `locale: $locale` to `byType` with `context.locale.current` from the
block loader. Custom fields are not stored per language, so without `locale` the
cover's alt text comes back in the workspace default language on every
translated page (see [Delivery API](../reference/delivery-api.md)).

`typedOperation` marks the string with what it sends and what it returns; at
runtime it is still the same string. The call below then checks the variables
and infers the result with no generic to repeat - and `queryScoped` still
injects `$workspaceId`, which is why the caller does not pass it.

```ts
// blocks/blog-index/load-posts.ts - server-only helper, imported via dynamic import()
import { createCmssyClient } from "@cmssy/react";
import { cmssy } from "@/cmssy.config";
import { PUBLIC_PAGES_BY_TYPE } from "./posts-query";

const client = createCmssyClient(cmssy);

export async function loadPosts(vars: { parentSlug: string; limit: number }) {
  if (typeof window !== "undefined") {
    throw new Error("loadPosts is server-only");
  }
  const data = await client.queryScoped(PUBLIC_PAGES_BY_TYPE, {
    ...vars,
    offset: 0,
  });
  return data.public.page.byType;
}
```

```ts
// blocks/blog-index/block.ts
import { defineBlock, fields } from "@cmssy/react";
import BlogIndex from "./BlogIndex";

export const blogIndexBlock = defineBlock({
  type: "blog-index",
  label: "Blog index",
  component: BlogIndex,
  props: {
    parentSlug: fields.text({
      label: "Parent slug",
      placeholder: "/blog",
    }),
    postsPerPage: fields.number({ label: "Posts per page", defaultValue: 9 }),
  },
  loader: async ({ content }) => {
    const parentSlug =
      typeof content.parentSlug === "string" ? content.parentSlug : "";
    if (!parentSlug) return null;
    const { loadPosts } = await import("./load-posts");
    return loadPosts({ parentSlug, limit: Number(content.postsPerPage) || 9 });
  },
});
```

`queryScoped` resolves `workspaceId` from your `workspaceSlug` and injects it as
both the variable and the `x-workspace-id` header - you never pass it yourself.

## Submit a form

The Form Builder owns validation, storage, email, and webhooks. Your block
renders the form definition (injected into `context.forms`) and submits with
your own mutation - like every other write since 10.0. The submit runs
server-side, so it is never spoofable from the client.

```ts
// blocks/contact/block.ts
import { defineBlock, fields } from "@cmssy/react";
import Contact from "./Contact";

export const contactBlock = defineBlock({
  type: "contact",
  label: "Contact",
  component: Contact,
  props: {
    formId: fields.text({ label: "Form ID" }),
  },
});
```

```ts
// blocks/contact/actions.ts
"use server";
import {
  createCmssyClient,
  typedOperation,
  type CmssyFormSubmitResponse,
} from "@cmssy/react";
import { cmssy } from "@/cmssy.config";

const SUBMIT_FORM = typedOperation<
  { public: { form: { submit: CmssyFormSubmitResponse } } },
  { formId: string; input: { data: Record<string, string> } }
>(`mutation SubmitForm($formId: ID!, $input: SubmitFormInput!) {
  public {
    form {
      submit(formId: $formId, input: $input) {
        success message submissionId redirectUrl
      }
    }
  }
}`);

const client = createCmssyClient(cmssy);

export async function submitForm(formId: string, data: Record<string, string>) {
  const res = await client.queryScoped(SUBMIT_FORM, {
    formId,
    input: { data },
  });
  return res.public.form.submit; // { success, message, submissionId, ... }
}
```

```tsx
// blocks/contact/Contact.tsx
import type { CmssyBlockContext } from "@cmssy/react";

export default function Contact({
  content,
  context,
}: {
  content: { formId?: string };
  context?: CmssyBlockContext;
}) {
  const formId = content.formId;
  const formDef = formId ? context?.forms?.[formId] : undefined;
  if (!formDef) return null;
  // render formDef.fields, then call submitForm(formId, values) from actions.ts
  return <form>{/* fields from formDef.fields */}</form>;
}
```

The form's field and settings shape (`formDef.fields`, `formDef.settings`) comes
from `FORM_QUERY` / `context.forms` - see the [Delivery API](../reference/delivery-api.md).

## SEO metadata

SEO is your app's: a query plus a transformation, both of which your app already
does. Export `generateMetadata` from the catch-all and build it from the page's
SEO fields:

```tsx
// app/[[...path]]/page.tsx
import { buildPageMetadata } from "@/services/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ path?: string[] }>;
}) {
  const { path } = await params;
  // As routed, language prefix and all: the prefix IS the language, and the
  // canonical has to be built for THAT language.
  return buildPageMetadata(path);
}
```

```ts
// services/seo.ts - the query behind it
const data = await graphqlRequest(
  cmssy,
  PAGE_META_QUERY, // public { page { get(workspaceSlug, slug) { seoTitle … } } }
  { workspaceSlug: cmssy.workspaceSlug, slug },
  { public: true, retry: {} },
);
```

Two details the delivery API forces on you: translatable fields come back
language-keyed (`{ en: "…" }`) once a workspace has more than one language, and
`fetchAllCmssyPageSummaries` includes the published 404 page. Exclude its
ID from the sitemap. Working versions of the metadata builder, the sitemap and the robots
file are in the
[simple-blog example](https://github.com/cmssy-io/examples/tree/main/simple-blog/services).
