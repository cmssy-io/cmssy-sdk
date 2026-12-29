---
title: Models for data, blocks for view
description: Structured content lives in workspace models and reaches a block through fields.relation - never as a repeater of records in block props. The full pattern, the relation field reference, and an end-to-end testimonials example.
---

# Models for data, blocks for view

cmssy splits a page's content into two layers with two different owners:

- **Data is CMS-first.** Structured, reusable content - testimonials, FAQ
  items, team members, offices - lives in workspace **models** and their
  **records**. Editors (or AI over MCP) create the model, add records, reorder
  and translate them, without a deploy.
- **View is code-first.** A **block** is a typed React component in your repo.
  Its `props` schema holds what belongs to the view: copy, variants, layout
  switches - and **references** to data via `fields.relation`.

The bridge is `fields.relation`: the block's schema declares _which model it
renders_, and the SDK hands the component fully-resolved records at render
time. The block ships on deploy; the records change whenever an editor saves.

**The anti-pattern: a collection of records inside a repeater.** A
`fields.repeater` holding `{ quote, author, role }` items looks quicker, but
it traps the data inside one block instance on one page. It cannot be reused
on another page, queried, sorted, or referenced - and every copy drifts on its
own. Reach for a repeater only for view-local structure (a list of feature
bullets that exists nowhere else); the moment items are _content with an
identity_ - things you would add, translate, or reuse independently of this
page - they are records of a model.

## `fields.relation`

```ts
fields.relation({
  label: "Testimonials",
  model: "testimonial", // the model's slug (required)
  mode: "all", // bind every record of the model; omit for editor-picked
  sort: "order_asc", // <fieldKey>_asc or <fieldKey>_desc - see "Sorting" below
  limit: 12, // collection cap (default 50)
  multiple: true, // picked mode: pick many instead of one
});
```

Two modes:

- **`mode: "all"`** - the field is bound to the model's record list. Nothing
  to pick in the editor; `sort` and `limit` shape the list. Use it for "render
  all of them" sections (FAQ, logos, testimonials).
- **picked** (the default) - the editor picks one record, or several with
  `multiple: true`. Use it when the page chooses (a featured case study, the
  three plans on a pricing page).

### Sorting

`sort` takes `<fieldKey>_asc` or `<fieldKey>_desc` - `order_asc`,
`createdAt_desc`. The API rejects any other value with `BAD_USER_INPUT`, as it
does an unknown field key - `-createdAt` and `createdAt DESC` included. The
type (`CmssyRecordSort`) stops them at compile time. Omit `sort` to get the
model's default sort, else newest first.

### What the component receives

The stored content value is a record id (or id array) - but the SDK resolves
relations **server-side, before the component renders**. The component never
sees ids:

| Schema                      | `content` type                  |
| --------------------------- | ------------------------------- |
| `mode: "all"` or `multiple` | `CmssyModelRecord<Data>[]`            |
| picked single               | `CmssyModelRecord<Data>` or `undefined` |

A record's fields live under `record.data`. `Data` is the model's own type once
the project has the file [`cmssy types`](../cli.md#cmssy-types-cmssycli) writes:

- `item.data.quote` is a `string`, with no `typeof` in the component.
- A model slug the workspace does not have is a compile error.
- So is a field the model no longer has, after you run `cmssy types` again.

The file registers the models for the whole project, so the block has nothing to
import. Without it, any slug is accepted and `data` is `Record<string, unknown>`:
narrow each value before rendering.

The type describes the model, not every stored value. Two cases need a save in
cmssy before the page matches the type:

- A record saved before a field became required still misses that field.
- After you change `model` on a picked relation, pages keep the records of the old
  model until an editor picks new ones.

Use `record.id` as the React key. A picked single is `undefined` when the
reference dangles (the record was deleted); no `required` flag can rule that
out, so the component must render sensibly without it.

Resolution is one batched pass per page: picked ids go through
`public.model.recordsByIds`, `mode: "all"` fields through
`public.model.records` (deduped per model + sort + limit), both with the
page's locale, before any [server loader](./server-loaders.md) runs. **A
relation never breaks a render**: a fetch failure or dangling id degrades to
an empty list or an absent value and logs `[cmssy] relation resolution
failed` on the server. The editor canvas renders without the server resolve,
so there the value is also the degraded shape - another reason the component
must not assume data is present.

## End to end: testimonials

One model, one block, no loader. The live reference implementation ships in
the [simple-blog example](https://github.com/cmssy-io/examples/tree/main/simple-blog) under
`blocks/testimonials/`.

**1. The model (CMS-first).** In the admin - or over MCP with `create_model` -
create `testimonial` with fields `quote` (textarea), `author` (text), `role`
(text), `order` (number). Make `quote` required. Add records. This is data
entry, not a deploy. Then generate the types:

```bash
npx @cmssy/cli@20.11.0 types
```

**2. The block (code-first).**

```ts
// blocks/testimonials/block.ts
import { defineBlock } from "@cmssy/react";
import Testimonials, { testimonialsProps } from "./Testimonials";

export const testimonialsBlock = defineBlock({
  type: "testimonials",
  label: "Testimonials",
  component: Testimonials,
  props: testimonialsProps,
});
```

```tsx
// blocks/testimonials/Testimonials.tsx
import { fields, type BlockProps } from "@cmssy/react";

export const testimonialsProps = {
  heading: fields.text({ label: "Heading", required: true }),
  testimonials: fields.relation({
    label: "Testimonials",
    model: "testimonial",
    mode: "all",
    sort: "order_asc",
  }),
};

export default function Testimonials({
  content,
}: BlockProps<typeof testimonialsProps>) {
  const testimonials = content.testimonials ?? [];
  return (
    <section>
      {content.heading ? <h2>{content.heading}</h2> : null}
      {testimonials.length ? (
        <ul>
          {testimonials.map(({ id, data }) => (
            <li key={id}>
              <blockquote>{data.quote}</blockquote>
              {data.author ? <cite>{data.author}</cite> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
```

The split in one glance: `heading` is view copy and belongs to the block;
the testimonials are content with identity and belong to the model. After you
rename a model field, run `cmssy types`: TypeScript names every block that still
reads the old key.

**3. Register it** in `cmssy/blocks.ts` - or scaffold steps 2-3 with
`cmssy add block testimonials` and swap the generated fields for the relation.

## A page per record, opened in the editor

A model with a URL pattern (`/products/{slug}`, set on the model in cmssy) has a
page per record on your site. That page is a route of your own - cmssy does not
render it. Read the record with `getCmssyRecord` and the cmssy editor can open
the record on that page, the form beside it, before the record is published.

```tsx
// app/products/[slug]/page.tsx
import { notFound } from "next/navigation";
import { resolveEditorOrigin } from "@cmssy/next";
import {
  CmssyRecordDraftPreview,
  getCmssyRecord,
  getCmssyRecords,
  withCmssyRecordDraft,
} from "@cmssy/next/server";
import { cmssy } from "@/cmssy.config";

export const revalidate = 3600;
const cache = { revalidate };

export async function generateStaticParams() {
  const products = await getCmssyRecords(cmssy, "product", {
    limit: 100,
    cache,
  });
  return products.items.map((product) => ({ slug: String(product.data.slug) }));
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const stored = await getCmssyRecord(cmssy, "product", { slug }, { cache });
  if (!stored) notFound();
  const { record: product, applied } = await withCmssyRecordDraft(
    cmssy,
    stored,
  );

  return (
    <main>
      <CmssyRecordDraftPreview
        editorOrigin={resolveEditorOrigin(cmssy.editorOrigin)}
        applied={applied}
      />
      <h1>{String(product.data.name)}</h1>
    </main>
  );
}
```

What happens when an editor opens the record:

1. The editor frames `<your site>/products/<slug>?cmssyPreview=1&cmssySecret=...`.
2. `createCmssyProxy` verifies the credential against `CMSSY_DRAFT_SECRET` and
   renders the same path in Next draft mode. Nothing is stored in the browser.
3. `getCmssyRecord` sees draft mode and asks the delivery API for the
   unpublished record as well.
4. `CmssyRecordDraftPreview` renders the client `CmssyRecordPreview`, which
   stops links and forms on the page from navigating while it is framed, and
   tells the editor it is there.
5. While the editor types, the page shows the unsaved text (next section).
6. When the editor saves the record it tells the page. The page refreshes its
   data in place - same document, same scroll position - and the proxy answers
   that refresh in draft mode too.

`editorOrigin` is the origin the component answers to. Leave the prop out when
the site uses the default editor (`https://cmssy.io`); pass it when
`CMSSY_EDITOR_ORIGIN` is set, as above. If the site serves a language under a
prefix (`stripLocalePrefix`), the refresh goes through the same prefix strip as
the page load.

### Unsaved changes in the frame

From 19.42 the framed page shows what the editor typed before it is saved. It
covers top-level `text`, `textarea`, `richText` and `markdown` fields.
From 19.44, pass `{ locale, numericFields: ["price"] }` to
`withCmssyRecordDraft` or `applyCmssyRecordDraft` to show a signed base price.
The stored field must already be a number. For a separately typed options
variable use `ApplyCmssyRecordDraftOptions<"price">`. Declare the keys you want to preview as `number`
or nullable numbers. Literal unions such as `0 | 1` cannot accept an arbitrary
price. If a dictionary mixes unrestricted prices and restricted numbers,
pass concrete keys such as `"price_usd"`. TypeScript may reject a template
pattern when it cannot prove that the sets of names are disjoint.
The signer sends canonical,
nonnegative amounts, including zero. Keep cart and checkout on live prices.
Nested fields appear after a save.
The editor says which of the two the page is showing. Nothing is stored, and a
visitor who opens the page gets the stored record.

How it travels: the editor signs the changed values with the draft secret (a
token bound to exactly those values, valid for two minutes) and the page
navigates in place to its own address with `cmssyDraft` and `cmssyDraftToken`
added. `createCmssyProxy` moves the two onto a request header for that verified
data refresh only, `withCmssyRecordDraft` verifies the token again and lays
the values over the record the page fetched, and `CmssyRecordDraftPreview`
tells the editor what the render used. The response is `private, no-store`,
and the overlay is applied after the read, so it never enters the data cache.
Once the refresh has rendered, the page takes the draft, its token and the
preview credential off its address again.

What a site needs:

- **`@cmssy/*` 19.43 and `createCmssyProxy`.** A site that composes its own
  middleware gets no draft: the header is set by the proxy alone. The helper
  does not trust the header for being there - it verifies the token in it.
  Copy `cmssyProxyMatcher` into `config.matcher`: the matcher before 19.43
  skipped every path with a dot, so a record at `/products/kettle-1.5l` never
  reached the proxy.
- **One call to `withCmssyRecordDraft` after the read.** Nothing applies a
  draft for you: `getCmssyRecord` and `getCmssyRecords` return the stored
  record, as before. Pass the record the page fetched - from `getCmssyRecord`
  as above, or from a query of your own - through the helper:

  ```ts
  import { withCmssyRecordDraft } from "@cmssy/next/server";

  const row = await loadProductRow(slug, locale);
  const { record: product, applied } = await withCmssyRecordDraft(cmssy, row, {
    locale,
  });
  ```

  `row` is any object with the record's `id` and a `data` object. The helper
  returns it unchanged unless draft mode is on and the request carries a draft
  signed for that record. By default it overlays text, empty or missing values.
  Use `numericFields` to opt individual numeric keys into preview. It reads
  `draftMode()` first and `headers()` only in draft mode, so a public page
  stays static.
- **`CmssyRecordDraftPreview` from `@cmssy/next/server` in place of
  `CmssyRecordPreview`, with `applied`.** Render one of them, not both. With
  the `applied` prop the component can sit anywhere on the page - a layout, a
  sibling Suspense boundary. Without it (the 19.42 wiring, with
  `applyCmssyRecordDraft`) it has to render in the component that made the
  call or below it; rendered earlier it announces no drafts. A page that keeps
  `CmssyRecordPreview` is not sent a draft and shows a change after the save,
  as on 19.41.
- **Call the helper outside any `use cache` scope**, and outside any cache
  of your own. In draft mode it reads `headers()`, which Next refuses inside
  `use cache`; and a cached function would keep the unsaved text. Read in the
  cached function, apply in the component that called it.
- **Pass `locale` on a site with more than one language**: the language the
  page read the record in, in the code the workspace uses. With it, a draft
  typed in another language is left out. Without it, a draft typed in any
  language is laid over the record.

When a piece is missing the page does not announce that it shows drafts, the
editor falls back to "save, then see", and in development the site says what
to fix. The server console names a helper that could not read the request (it
ran inside `use cache`), an empty draft secret, and a component that rendered
with nothing applied. The framed page's browser console names a request the
proxy did not handle (no `proxy.ts`, or a matcher that skips the path): draft
mode never turns on there, so the server sees an ordinary visit and an
unpublished record answers 404. When the wiring is whole and one draft is
refused - an expired or foreign token, another language, another record - the
page tells the editor the reason.

Three things to know:

- **The unsaved text is in the address.** It rides the site's own data
  request, so it reaches that host's access log, and it sits in the framed
  page's own URL until that refresh has rendered, where every script on that
  page can read it. It is signed, not encrypted.
- **Never navigate in place to an address taken from input.** A page loaded as
  a document with `cmssyDraft` in its address is redirected to the address
  without it. An in-place navigation (`router.push(value)`, a `<Link>`) to an
  address carrying a signed draft and a valid preview credential is the one
  way a draft is applied, so do not build one from a query parameter or a
  form value.
- **The clocks must agree.** The token is minted in the editor's browser and
  checked on the site; a clock more than about two minutes off shows the saved
  record and the editor says so.

On Astro and React Router import `CmssyRecordPreview` from
`@cmssy/react/client`: there it reloads the page on a save and puts the scroll
position back. It does not show unsaved changes - the page shows a change after
the save, as before. The config is server-only, so resolve the origin on the server
and pass it down - in Astro from the frontmatter, on an island that hydrates:

```astro
---
import { resolveEditorOrigin } from "@cmssy/astro";
import { CmssyRecordPreview } from "@cmssy/react/client";
import { cmssy } from "../cmssy.config";
---
<CmssyRecordPreview client:load editorOrigin={resolveEditorOrigin(cmssy.editorOrigin)} />
```

On React Router return `resolveEditorOrigin(cmssy.editorOrigin)` (from
`@cmssy/remix`) in the route's loader data and pass it as the prop.

Visitors get the static page: `getCmssyRecord` reads `draftMode()`, which does
not make a route dynamic, and a draft render is never written to the page cache.

Five things to know:

- **Pass `cache`.** It tags the read with the tag `/api/revalidate` clears, so
  a record that is saved, published or unpublished reaches this page when the
  `content.changed` webhook fires. Without it the page waits out `revalidate`,
  and an unpublished record stays public until then.
- **The draft route must exist.** The proxy turns draft mode on through
  `app/api/draft/route.ts` (`createDraftRoute`, written by `cmssy init`). With
  the route somewhere else, pass `createCmssyProxy(cmssy, { draftRoute })`.
- **`dynamicParams = false` hides unpublished records.** An unpublished slug is
  not in `generateStaticParams`, so Next answers 404 before your page runs.
  Leave `dynamicParams` at its default on a record route.
- **The site must be able to fetch itself.** The proxy requests the page from
  the site's own origin (under `basePath`, if you set one). Where a server
  cannot resolve its public host from inside, the preview falls back to the
  published page.
- **Vercel Deployment Protection blocks the preview** on a protected
  deployment: the proxy fetches the page from the deployment itself. Preview
  records on a deployment the editor can reach without signing in to Vercel.

On Astro and React Router the same read takes the request, and there is no
draft mode involved - the page renders per request already:

```ts
// Astro: src/pages/products/[slug].astro (server-rendered)
import { getCmssyRecord } from "@cmssy/astro";
const product = await getCmssyRecord(cmssy, Astro.request, "product", {
  slug: Astro.params.slug,
});

// React Router: app/routes/products.$slug.tsx
import { getCmssyRecord } from "@cmssy/remix";
export async function loader({ request, params }: LoaderFunctionArgs) {
  return getCmssyRecord(cmssy, request, "product", { slug: params.slug });
}
```

A prerendered Astro page has no request to verify, so it shows published
records only. `cmssyMiddleware` lets the editor frame a verified preview and
marks it `Cache-Control: private, no-store`. React Router has no middleware:
export `createCmssyHeaders(cmssy)` as the record route's `headers`, and keep a
shared cache from storing a response whose URL carries `cmssyPreview`.

## The development flow

Developing a block against real content never requires cloning pages
(`test-home` copies are the smell that this flow replaces):

1. **Code on localhost.** Run your app locally; the block and its schema hot
   reload.
2. **Dev draft in the editor.** Toggle dev mode in the cmssy editor and point
   it at your local host (`cmssy link` prints the editor deep link). Your
   edits land on a per-user dev draft - the shared draft and the published
   page stay untouched. AI can work the same surface over MCP
   (`target: "devDraft"` on the page write tools).
3. **Promote, then publish.** When the block looks right, promote the dev
   draft to the shared draft and publish. Content validation runs against the
   block manifest on promote, so a schema/content mismatch surfaces as
   warnings instead of a broken page.
