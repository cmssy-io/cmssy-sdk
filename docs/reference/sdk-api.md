---
title: API reference
description: Every public export of @cmssy/core, @cmssy/react and @cmssy/next - the gateway, block authoring, the page route and the editor bridge - with signatures.
---

# API reference

For v20 delivery reads, start with
[`createClient` and `createSite`](client.md). Use `@cmssy/core` for records,
pages, layouts, forms, settings, commerce and custom GraphQL operations.
Use `@cmssy/react` for the view registry, components and editor bridge.
The [v19 migration guide](../migrations/v19-to-v20.md) lists the three
delivery imports moving from React to Core.

`@cmssy/core/internal`,
`@cmssy/react/internal` and `@cmssy/react/internal-server` exist for the
first-party adapters. They ship types and they work, but they change without a
major version - treat them as private. Nothing an app needs lives there: the
editor-data resolvers moved onto `@cmssy/react` in 10.9.0.

## @cmssy/core

### Config

| Export                        | Signature                                       | Notes                                                                                                                                                                                                                                                                                   |
| ----------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `defineCmssyConfig`           | `(config: CmssyEnvConfig<L>) => CmssyConfig<L>` | Validates env-sourced values; throws naming every missing one.                                                                                                                                                                                                                          |
| `defineCmssyLayout`           | `({ regions }) => CmssyLayout`                  | Declares the layout regions the site has and, per region, an optional `settings` schema built with `fields.*` (the same `BlockPropsSchema` a block's `props` is); throws on a bad id, a duplicate, more than 20, a label over 100 characters, or settings that are not a schema object. |
| `CmssyConfig`                 | type                                            | The validated config (see [below](#config-types)).                                                                                                                                                                                                                                      |
| `CmssyEnvConfig`              | type                                            | The same with the required fields widened to `\| undefined`.                                                                                                                                                                                                                            |
| `CmssyLayout`                 | type                                            | `{ regions: readonly LayoutRegion[] }`; `LayoutRegion` is `{ id, label?, settings? }`.                                                                                                                                                                                                  |
| `CmssyRegion<L>`              | type                                            | The union of region ids a `CmssyLayout` declares.                                                                                                                                                                                                                                       |
| `CmssyRegionSettingsOf<C, R>` | type                                            | The same from a config: `CmssyRegionSettingsOf<typeof cmssy, "sidebar">`; `Record<string, unknown>` when the config declares no layout. What `CmssyLayoutSlot`'s render prop and `resolveCmssyLayout` type `settings` as.                                                               |
| `CmssyRegionSettings<L, R>`   | type                                            | The values object of region `R`'s `settings` schema, inferred like block content from `props`; `Record<string, never>` for a region without settings.                                                                                                                                   |
| `LayoutRegionId`              | type                                            | `string` - kept as an alias; prefer `CmssyRegion`.                                                                                                                                                                                                                                      |
| `CmssyRegionOf<C>`            | type                                            | The same, read off a `CmssyConfig`; `string` when no layout is declared.                                                                                                                                                                                                                |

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

type AsideSettings = CmssyRegionSettings<typeof layout, "sidebar_left">;
// { showOnMobile?: boolean; width: number }
```

The editor renders a form from each region's `settings` schema on the Layouts
page and stores the values as JSON; `fetchLayouts` delivers them as
`settings` on the matching `CmssyLayoutGroup` (`null` when nothing was
authored). A region without `settings` has no settings section.

### Gateway

The lower-level APIs below remain available from `@cmssy/core`. The client
named `client` in this section is the result of `createCmssyClient`.

```ts
createCmssyClient(config: CmssyClientConfig): CmssyClient;
graphqlRequest<Result, Variables>(
  config,
  query: CmssyOperationInput<Result, Variables>,
  variables: Variables,
  options?,
  label?,
): Promise<Result>;
typedOperation<Result, Variables>(
  text: string,
): CmssyOperation<Result, Variables>;
```

A response that carries `errors` throws `CmssyGraphqlError`: its `message` is the
joined server messages as before, `errors` is the array as sent, and `code` is the
first error's `extensions.code` - so a storefront can answer `NOT_FOUND` with its
own not-found page and let anything else surface as the failure it is. `reason`
is the first error's `extensions.reason`, when the server names one. An HTTP
failure is a `CmssyRequestError` with `status`, as before.

**A site that renders on its own server forwards each visitor's address.** Put
`CLIENT_IP_HEADER_NAME` (`x-cmssy-client-ip`, the visitor's address) and
`API_TOKEN_HEADER_NAME` (`x-cmssy-api-token`, an API token scoped to the
workspace) in `headers` on every delivery request, and the delivery API counts
its per-IP limits - the caller gate, cart, checkout, member sign-in - per visitor
instead of per server. The address alone, an unscoped token or a token for
another workspace is ignored and the request is keyed by the connecting address.
The token header signs nobody in: `Authorization` stays free for the visitor's
member session. Both headers are for your server only: a token in a browser is a
leaked credential, and a browser can put any address in the second header, so
never spread the pair into a client-side fetch.

**A server that only reads content sends the token alone.** Set `apiToken` in
the config (`process.env.CMSSY_API_TOKEN`) and the delivery reads the SDK makes
outside a browser - pages, layouts, site config, `graphqlRequest` with
`public: true`, the edit-route diagnostics - carry it in `x-cmssy-api-token`. A
token scoped to the workspace being read, with no visitor address, spends the
workspace budget instead of the per-IP one, so a static build or an SSR region
leaving through a few egress addresses is not capped like a single visitor. A
dev-preview read authenticates with `devToken` in `Authorization`, so it stays
on the per-IP budget. The SDK never sends the token where `window` exists,
`defineCmssyRouteConfig` refuses it there, an `x-cmssy-api-token` you pass in
`headers` (any casing) replaces it, and the admin endpoint never gets it. The
token only has to be scoped to the workspace: delivery reads need no write
permission, so prefer a token of a user whose role only reads.

`CmssyOperationInput<Result, Variables>` is "a plain query string, or a document
that carries these types" - `CmssyTypedDocument` from graphql-codegen, or a
string you marked yourself with `typedOperation`. `CmssyOperation<Result,
Variables>` is what `typedOperation` returns: still a `string` at runtime, so it
goes anywhere a query string goes, and nothing has to print it.

```ts
const SUBMIT = typedOperation<
  { public: { form: { submit: CmssyFormSubmitResponse } } },
  { formId: string; input: { data: Record<string, string> } }
>(`mutation SubmitForm($formId: ID!, $input: SubmitFormInput!) { ... }`);
```

**Pass a typed document.** `query` / `queryScoped` still take a query string,
but hand them a document that carries its types - what graphql-codegen emits, in
either mode - and the variables are checked and the result inferred, with no
generic to repeat, no `print()`, no cast:

```ts
const data = await client.query(PublicPageMetaDocument, {
  workspaceSlug: cmssy.workspaceSlug,
  slug,
});
data.public.page.get?.seoTitle; // typed; a wrong variable name is a build error

await client.queryScoped(PublicModelRecordsDocument, { modelSlug: "product" });
```

A `TypedDocumentNode` (AST), a `TypedDocumentString` and a plain string all
work, so an app never needs `graphql` at runtime just to print a document it
already generated.

`CmssyClientConfig` is `{ apiUrl?: string; org: string; workspaceSlug: string;
channel?: string; apiToken?: string }` - `apiUrl` [defaults to cmssy cloud](./delivery-api.md);
`org` + `workspaceSlug` form the org-scoped delivery path
`{apiBase}/public/{org}/{workspaceSlug}/graphql`, where `apiBase` is `apiUrl`
with its trailing `/graphql` stripped (default `https://api.cmssy.io`). A
workspace slug only needs to be unique within its organization. `channel` is
the sales channel the storefront sells through: `query`, `queryScoped` and
`graphqlRequest` fill `$channel` from it on any operation that declares it and
does not pass one - an explicit value, `null` included, wins (see
[Sales channels](../auth/member-auth.md#sales-channels)). The client has exactly
three members:

```ts
interface CmssyClient {
  readonly config: CmssyClientConfig;
  query<Result = unknown, Variables = Record<string, unknown>>(
    document: CmssyOperationInput<Result, Variables>,
    ...rest: VariablesParameter<Variables, GraphqlRequestOptions>
  ): Promise<Result>;
  queryScoped<Result = unknown, Variables = Record<string, unknown>>(
    document: CmssyOperationInput<Result, Variables>,
    ...rest: VariablesParameter<ScopedVariables<Variables>, QueryScopedOptions>
  ): Promise<Result>;
  /** @deprecated Removed in v21. */
  resolveWorkspaceId(options?): Promise<string>;
}
```

One signature, not two. Both type parameters are inferred from the document, so
**do not pass an explicit type argument when the document carries its types** -
`client.query<MyShape>(TypedDoc, vars)` pins `Result` and leaves `Variables` at
its default, which is how an unchecked variables object used to reach the API.
It no longer compiles. A plain query string infers neither, so your own generic
still works there exactly as before.

`VariablesParameter` makes the variables argument required when the document
declares a variable you must supply, and optional when it does not -
`client.query(FormDocument)` on a document with `$formId: ID!` is a build error,
while a document whose only variable is `$workspaceId` needs no argument at all
because `queryScoped` looks it up and injects it. A document that does not
declare it is sent as it is, with no lookup. `ScopedVariables` lets you pass `workspaceId`
yourself on the documents that declare it; on a document that does not, passing
it is a build error rather than an undeclared variable on the wire.

`GraphqlRequestOptions`:

| Option    | Meaning                                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `public`  | Route through the org-scoped public delivery path. Set it for unauthenticated reads.                                                  |
| `retry`   | Retry reads on 429/503, honoring `Retry-After`. **Off by default**. Opt in with `{}`. Mutations always get one attempt.              |
| `headers` | Extra request headers (e.g. an `authorization` bearer for a signed-in member).                                                        |
| `fetch`   | Custom fetch. `signal` for cancellation.                                                                                              |

Errors are `CmssyRequestError`. `DEFAULT_CMSSY_API_URL` is exported for a
self-hosted endpoint check. `CMSSY_RATE_LIMIT_WINDOW_MS` (60_000) is the window
the delivery API rate-limits on, and the default `maxRetryAfterMs`: a
`Retry-After` inside that window is waited out, anything longer fails at once.

For published summaries use [`fetchCmssyPageSummaries` for one window or
`fetchAllCmssyPageSummaries` for all pages](delivery-api.md#published-pages).
Both accept the same fetch, signal and retry options.

With `createClient`, call `cms.pages.get(path)`, `cms.pages.list(options)`
or `cms.site.settings()`. The
[simple-blog services](https://github.com/cmssy-io/examples/tree/main/simple-blog/services)
also show how to keep generated documents for custom selections.

### Blocks & fields

| Export                                                                   | Signature                                            | Notes                                                                                                                     |
| ------------------------------------------------------------------------ | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `fields`                                                                 | object of field builders                             | See the list below.                                                                                                       |
| `FieldDefinition` `TypedField`                                           | types                                                | What a builder returns.                                                                                                   |
| `FieldType`                                                              | const + type                                         | A `FieldDefinition`'s `type` - `FieldType.TEXT` is `"text"`. Every `fields` builder has one, plus a few with no builder (`file`, `hidden`, ...). Compare against these rather than string literals. Re-exported by `@cmssy/react`. |
| `InferBlockContent`                                                      | type                                                 | Schema → the `content` object a component receives.                                                                       |
| `CmssyRegister`                                                          | interface                                            | Filled by the file `cmssy types` writes. Gives `fields.relation` the workspace's models: the slugs it accepts and the type of `record.data`. |
| `CmssyRecordSort`                                                        | `` `${string}_${"asc" \| "desc"}` ``              | `fields.relation`'s `sort` (and `ModelRecordsVariables.sort`): `<fieldKey>_asc` / `<fieldKey>_desc`; the API rejects anything else with `BAD_USER_INPUT`. Omit for the model's default sort, else newest first. Re-exported by `@cmssy/react`. |
| `evaluateFieldConditionGroup`                                            | `(group, values) => boolean`                         | Conditional-field (`showWhen`) evaluation, for a custom renderer.                                                         |
| `isFormFieldVisible`                                                     | `(field, values) => boolean`                         | Whether a form field's `showWhen` group matches the current values.                                                       |
| `visibleFormFields`                                                      | `(fields, values) => fields`                         | Filters a form's fields to the visible ones, keeping order and the caller's field type.                                   |
| `isFormFieldRequired`                                                    | `(field, values) => boolean`                         | A hidden field is never required; otherwise `validation.required` or a matching `requiredWhen` - the submission service's own semantics. |
| `ConditionalFormField`                                                   | type                                                 | The `showWhen`/`requiredWhen`/`validation` slice the three helpers read.                                                  |
| `currencyFractionDigits`                                                 | `(currency) => number`                               | How many decimals cmssy counts an amount of this currency with: 2 for EUR and HUF, 0 for JPY, 3 for KWD.                  |
| `fromMinorUnits` `toMinorUnits`                                          | `(amount, currency) => number`                       | An API amount (an integer in minor units) to the amount a person reads, and back.                                         |
| `buildBlockManifest`                                                     | `(blocks, { category?, regions? }) => BlockManifest` | The manifest `cmssy sync-manifest` pushes: blocks folded with their meta, sorted by type, plus the bridge-shaped regions. |
| `blocksToSchemas` `blocksToMeta` `layoutRegionsToBridge` `propsToSchema` | functions                                            | The serializers the `cmssy:ready` handshake sends with; `@cmssy/react`'s registry re-exports them.                        |
| `registryToManifestBlocks`                                               | `(schemas, blockMeta) => BlockManifestBlock[]`       | The fold from handshake shape to stored manifest shape.                                                                   |
| `BlockManifest` `BlockManifestBlock` `BlockManifestSource`               | types                                                | What `buildBlockManifest` takes and returns.                                                                              |

`fields.` builders: `text`, `textarea`, `richText`, `markdown`, `number`, `date`,
`datetime`, `boolean`, `color`, `link`, `url`, `email`, `table`, `json`, `form`,
`pageSelector`, `select`, `radio`, `multiselect`, `media`, `repeater`, `object`, `relation`.

`fields.object({ itemSchema })` holds one record, where `fields.repeater` holds rows. Its
value is `InferBlockContent` of `itemSchema`, and a key is optional unless its sub-field
is `required: true`. Every builder takes `showWhen: { field, equals | notEquals |
notEmpty | isEmpty }`, a single condition naming a sibling at the same level (inside an
object or a row, that item's own sub-fields; at the top level, a field on the same tab).
`defineBlock` logs a `console.warn` for a target it cannot reach; it never throws. Block
fields take this single condition, not the `FieldConditionGroup` forms use.

### Media

A `fields.media` value reads back as `ResolvedMedia` (or `ResolvedMedia[]` with
`multiple: true`), not as a URL string. These accessors also take the bare string an
API predating CMS-1149 still returns, so a site can upgrade its SDK and its cmssy
independently - that is what `MediaLike` is.

| Export                       | Signature                                | Notes                                                                                            |
| ---------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `mediaUrl`                   | `(value: MediaLike) => string \| null`   | `null` for a private asset, an unset field, or an empty string - all of which would render broken. |
| `mediaUrls`                  | `(value: readonly MediaLike[]) => string[]` | Drops entries with no url rather than leaving a hole.                                           |
| `mediaAlt`                   | `(value: MediaLike) => string \| undefined` | `undefined` for a bare string, which carries no alt text.                                      |
| `mediaType`                  | `(value: MediaLike) => MediaType \| undefined` | The asset's kind, for partitioning a mixed gallery without parsing urls.                     |
| `mediaDuration`              | `(value: MediaLike) => number \| undefined` | Seconds, for a clip. Absent means unknown, never zero.                                         |
| `MediaType` `mediaTypeValues` | const + type, and the array of its values | `image`, `video`, `document`, `audio`. Compare against these rather than string literals.       |
| `ResolvedMedia` `MediaTransform` `FileFieldValue` `MediaLike` | types     | What a media field reads back, and the accessors' argument.                                      |

`mediaType` returns `undefined` for anything outside the four kinds it knows. The
vocabulary is append-only and cmssy validates it only when an asset is created, so a
site pinned to this version can be served a kind added after it shipped; `undefined`
means "unknown to this version" and keeps an exhaustive `switch` from throwing. It is
also what you get from a cmssy deployed before the kind was delivered at all - so
prefer `mediaType(value)` over reading `value.type`, which the type says is always
there.

### Model records

| Export              | Signature                                                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `fetchCmssyRecords` | `(config, modelSlug, options?) => Promise<CmssyRecordList>` - `preview: true` sends the draft secret and returns unpublished records too        |
| `fetchCmssyRecord`  | `(config, modelSlug, filter, options?) => Promise<CmssyModelRecord \| null>`                                                                    |
| `getCmssyRecords`   | `(config, request, modelSlug, options?)` - previews when `request.url` carries a verified `cmssyPreview` credential; re-exported by Astro/Remix |
| `getCmssyRecord`    | `(config, request, modelSlug, filter, options?)`                                                                                                |
| `isVerifiedPreviewUrl` | `(url, config) => Promise<boolean>` - `cmssyPreview=1` plus a `cmssySecret` that matches the draft secret or an unexpired edit-url token     |

On Next use `getCmssyRecord` from `@cmssy/next/server`: it takes no request and
reads `draftMode()`.

### Editor protocol, edit mode & CSP

| Export                                                                  | Signature                                                         |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `PROTOCOL_VERSION` / `isProtocolCompatible`                             | `number` / `(version) => boolean`                                 |
| `parseEditorMessage`                                                    | `(data, origin, expectedOrigin) => EditorToAppMessage \| null`    |
| `postToEditor`                                                          | `(target, editorOrigin, message) => void`                         |
| `applyCmssyCsp`                                                         | `(response, options?) => response` - sets `frame-ancestors`       |
| `resolveEditorOrigin`                                                   | `(editorOrigin?) => string \| string[]` - defaults to cmssy admin |
| `DEFAULT_CMSSY_EDITOR_ORIGINS`                                          | `string[]`                                                        |
| `isVerifiedEditUrl`                                                     | `(url, config) => Promise<boolean>`                               |
| `CMSSY_EDIT_HEADER` `CMSSY_EDIT_QUERY_PARAM` `CMSSY_SECRET_QUERY_PARAM` | constants                                                         |
| `CMSSY_EDIT_TOKEN_CAPABILITY` `CMSSY_DRAFT_TOKEN_CAPABILITY` `CMSSY_EDIT_URL_TOKEN_PAGE` | constants - the `cmssy:ready` capabilities and the token namespace |

`cmssySecret` carries the draft secret or an edit token minted from it with
`mintCmssyEditToken(secret, { page: CMSSY_EDIT_URL_TOKEN_PAGE })`.
`isVerifiedEditUrl` and every adapter accept both. The bridge announces
`edit-token` in `cmssy:ready` only when the server adapter passed
`acceptsEditToken: true` in `edit`, and `draft-token` when it passed
`acceptsDraftToken: true` (`createCmssyEditPage` passes both; `createDraftRoute`
accepts the token as `secret`). The cmssy admin then sends tokens instead of
the secret to that site.

A model record's own page talks to the editor with three more messages:

| Export                            | Signature                                                              |
| --------------------------------- | ---------------------------------------------------------------------- |
| `postRecordPreviewReady`          | `(target, targetOrigins, capabilities) => void`                        |
| `recordPreviewTargets`            | `(editorOrigin, known) => string[]` - the origins to announce to       |
| `parseRecordSavedMessage`         | `(data, origin, expectedOrigin) => RecordSavedMessage \| null`         |
| `postRecordRefreshing`            | `(target, targetOrigin) => void`                                       |
| `CMSSY_RECORD_REFRESH_CAPABILITY` | `"record-refresh"`                                                     |
| `parseRecordDraftMessage`         | `(data, origin, expectedOrigin) => RecordDraftMessage \| null`         |
| `postRecordDraftApplied`          | `(target, targetOrigin, { digest, fields, reason? }) => void`          |
| `CMSSY_RECORD_DRAFT_CAPABILITY`   | `"record-draft"`                                                       |

The page posts `cmssy:record-preview-ready` (`RecordPreviewReadyMessage`:
`capabilities`). The editor posts `cmssy:record-saved` (`RecordSavedMessage`:
optional `credential`, a fresh value for `cmssySecret`). The page answers
`cmssy:record-refreshing` (`RecordRefreshingMessage`) and shows the saved data;
that answer is the whole acknowledgement - no message follows when the refresh
is done, and the page announces itself again only if it reloaded.

A page that announced `record-draft` also takes unsaved values. The editor
posts `cmssy:record-draft` (`RecordDraftMessage`: `draft` and `token`, or
neither to clear; optional `credential`). After every server render the page
posts `cmssy:record-draft-applied` (`RecordDraftAppliedMessage`: `digest`, the
sha256 of the payload the render used or `null`, `fields`, the keys it laid
over, and from 19.43 an optional `reason` when a draft on the request was
refused: `malformed`, `token-expired`, `token-invalid`, `other-record`,
`other-locale` or `no-data`). `PROTOCOL_VERSION` is unchanged; a page or an
editor that does not know the messages, or the `reason` field, ignores them.

| Export                                 | Signature                                                                                                                                            |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `encodeCmssyRecordDraft`               | `({ recordId, locale, values }) => string` - base64url JSON, the `cmssyDraft` parameter; `values` are strings as the delivery API returns them       |
| `parseCmssyRecordDraft`                | `(payload) => CmssyRecordDraft \| null` - `null` unless every value is a string and the payload is at most `CMSSY_RECORD_DRAFT_MAX_LENGTH` (4096)   |
| `cmssyRecordDraftDigest`               | `(payload) => Promise<string>` - sha256 hex of the payload text                                                                                      |
| `mintCmssyRecordDraftToken`            | `(draftSecret, payload, { now? }?) => Promise<string>` - an edit token bound to that payload's digest, valid for two minutes (`cmssyDraftToken`)     |
| `verifyCmssyRecordDraft`               | `(payload, token, draftSecret, { now? }?) => Promise<{ draft, digest } \| null>` - refuses the raw secret, an expired token, one that expires more than five minutes ahead, and a payload the token was not minted for |
| `checkCmssyRecordDraft`                | `(payload, token, draftSecret, { now? }?) => Promise<CmssyRecordDraftCheck>` - the same check, with the reason: `{ ok: true, draft, digest }` or `{ ok: false, reason }`, `reason` one of `no-secret`, `malformed`, `token-expired` (only for a token the secret signed), `token-invalid` |
| `formatCmssyRecordDraftHeader`         | `(payload, token) => string \| null` - `<token> <payload>`, `null` when either is missing, over its bound or not URL-safe text                      |
| `parseCmssyRecordDraftHeader`          | `(header) => { token, payload } \| null`                                                                                                             |
| `cmssyRecordDraftHeaders`              | `(searchParams) => Record<string, string>` - the request headers a proxy sets for an address: `x-cmssy-record-draft-proxy: 1`, plus `x-cmssy-record-draft` when the address carries a usable draft; the mark is `malformed` when it carries one that cannot be handed on |
| `overlayCmssyRecordDraft`              | `(record, { values }, numericFields?) => { record, fields } \| null` - a copy with each value laid over where the stored one is a string, `null` or missing by default. Keys listed in `numericFields` accept canonical nonnegative amounts only over existing numbers; `null` when `record.data` is not an object |
| `resolveCmssyRecordDraft`              | `(record, { header, proxy?, draftSecret, locale?, numericFields?, now? }) => Promise<{ record, applied }>` - the whole server step for one record, with no framework in it: reads the header, verifies, checks `recordId` and `locale`, lays the values over. `applied` is `CmssyRecordDraftResult` |
| `CMSSY_RECORD_DRAFT_QUERY_PARAM`       | `"cmssyDraft"`                                                                                                                                       |
| `CMSSY_RECORD_DRAFT_TOKEN_QUERY_PARAM` | `"cmssyDraftToken"`                                                                                                                                  |
| `CMSSY_RECORD_DRAFT_HEADER`            | `"x-cmssy-record-draft"` - `<token> <payload>`. `createCmssyProxy` sets it; `applyCmssyRecordDraft` never trusts that it is there and verifies the token in it |
| `CMSSY_RECORD_DRAFT_PROXY_HEADER`      | `"x-cmssy-record-draft-proxy"` - `1` on every request `createCmssyProxy` passed on (`malformed` when a refresh carried a draft it could not hand on). Its absence in draft mode is how the render knows the proxy did not handle the path |
| `CMSSY_RECORD_DRAFT_MAX_LENGTH`        | `4096` - the longest payload, for the editor that builds one and the site that reads it. The payload rides the address and a request header, so it is counted twice against the host's header budget |
| `CMSSY_RECORD_DRAFT_TOKEN_MAX_LENGTH`  | `256` - the longest token the header carries                                                                                                        |
| `CMSSY_RECORD_DRAFT_TOKEN_PAGE_PREFIX` | `"cmssy:record-draft:"` - the token's `page` is this plus the payload digest; the block data route refuses a page that starts with it               |
| `CMSSY_RECORD_DRAFT_TOKEN_TTL_SECONDS` | `120`                                                                                                                                                |

Types: `CmssyRecordDraft` (`{ recordId, locale, values }`),
`VerifiedCmssyRecordDraft` (`{ draft, digest }`),
`CmssyRecordDraftTokenOptions` (`{ now? }`), `CmssyRecordDraftCheck`,
`CmssyRecordDraftResult` (`{ digest, fields, reason? }`),
`CmssyRecordDraftReason`, `ResolveCmssyRecordDraftInput`,
`ResolvedCmssyRecordDraft`, `RecordDraftMessage`, `RecordDraftAppliedMessage`.

`CmssyRecordDraftReason` - why a record came back as stored:

| Reason                | Means                                                                    | Announced to the editor |
| --------------------- | ------------------------------------------------------------------------ | ----------------------- |
| `draft-mode-off`      | not a preview request                                                    | nothing is reported     |
| `no-proxy`            | draft mode is on and the request carries no proxy mark and no draft      | no `record-draft`       |
| `headers-unavailable` | the request headers could not be read (a `use cache` scope)              | no `record-draft`       |
| `no-secret`           | `draftSecret` is empty                                                   | no `record-draft`       |
| `not-applied`         | the component rendered and nothing had applied a draft in this request   | no `record-draft`       |
| `malformed`           | the draft could not be read, or was too long to hand on                  | `reason` in the report  |
| `token-expired`       | the site's secret signed the token and it has run out                    | `reason` in the report  |
| `token-invalid`       | the token does not verify for this payload and secret                    | `reason` in the report  |
| `other-record`        | the draft is for another record                                          | `reason` in the report  |
| `other-locale`        | the draft was typed in another language than `locale`                    | `reason` in the report  |
| `no-data`             | the record's `data` is not an object                                     | `reason` in the report  |

A request with the proxy mark and no draft has no reason: nothing was sent.

Message types: `AppToEditorMessage`, `EditorToAppMessage`, `ReadyMessage`,
`SelectMessage`, `PatchMessage`, `ClickMessage`, `BoundsMessage`,
`ParentReadyMessage`, `InvisibleBlocksMessage`.

`InvisibleBlocksMessage.blocks` is an `InvisibleBlock[]` (`{ blockId, blockType,
reason }`) of blocks that were in view long enough and are not seen.
`InvisibleReason` is `"empty"` (the component rendered nothing - allowed; the
editor marks it in the Layers panel without a warning) or `"transparent"` (too little of the laid-out copy or media is visible).
See [a block is mounted but paints nothing](../troubleshooting.md#a-block-is-mounted-but-paints-nothing)
for hidden sizing copies and animation providers.

### Locale

`localizeHref(href, locale)` prefixes an internal href with the active language;
`CMSSY_LOCALE_HEADER` (`"x-cmssy-locale"`) is the header the middleware sets. The
language **set** lives in the workspace site config - query it (see
[Delivery API](./delivery-api.md)).

`resolveCmssyLocale(config, path)` answers the language a route's path segments
ask for, for `<html lang>` in a root layout. It takes the segments rather than a
request on purpose: a root layout that reads a header opts every page out of
static rendering. It returns `undefined` when the workspace's languages could
not be read - React then omits the attribute, and no `lang` is honest where a
guessed one is not.

`useCmssyLocale()` (`@cmssy/remix`) is the same answer for React Router, read
off the matched route's loader data - `root.tsx` renders `<html>` and has no
loader of its own. Also `undefined` when nothing resolved a language.

### Webhooks

`await verifyCmssyWebhook({ body, signatureHeader, secret, toleranceSeconds? })`
returns the parsed `CmssyWebhookEvent` and throws `CmssyWebhookError` on any
failure - missing or malformed header, bad signature, stale timestamp, invalid
JSON. It is async: forgetting `await` means the signature is never checked.

`CmssyWebhookEvent` is a union discriminated on `event`: compare `event.event`
and `event.data` takes that event's shape - `order.*` an order payload,
`shipment.*` and `return.*` the order plus the shipment or return, `account.*`
a `CmssyWebhookAccountRequest`, `price_list.updated` / `sales_channel.updated`
the pricing change, `job.ended` the job that ended (`data.job`, discriminated
on `kind`: a `record_import` or a product bulk job, each with its own `counts`),
`content.changed` and the authoring events
(`page.published`, `record.deleted`, ...) a `subject`. Only order, shipment and
return events carry `data.order`; narrow first (`event.event === ...` or
`"order" in event.data`).

`body` must be the **raw** request text (`await req.text()`) - re-serializing
parsed JSON changes bytes and the signature will not match.

`secret` takes one secret or several (`string | readonly string[]`). Several is
for a rotation window: hold the new and the previous secret at once and either
verifies. A non-string is rejected rather than stringified into the key.

Also exported: `VerifyCmssyWebhookOptions`, `CmssyWebhookEvent`,
`CmssyWebhookEventName`, one type per member (`CmssyWebhookOrderEvent`,
`CmssyWebhookShipmentEvent`, `CmssyWebhookReturnEvent`,
`CmssyWebhookAccountEvent`, `CmssyWebhookPricingEvent`, `CmssyWebhookJobEvent`,
`CmssyWebhookContentEvent`, `CmssyWebhookAuthoringEvent`), their payloads
(`CmssyWebhookOrderPayload`, `CmssyWebhookShipmentPayload`,
`CmssyWebhookReturnPayload`, `CmssyWebhookAccountRequest`,
`CmssyWebhookContentChange`, `CmssyWebhookSubject`, `CmssyWebhookJobEnded`,
`CmssyWebhookEndedJob`) and `CmssyWebhookOrder`,
`CmssyWebhookShipment`, `CmssyWebhookReturn`, `CmssyWebhookTaxTreatment`. An order webhook
carries `tax` and `taxTreatment` (both optional - older deliveries lack them),
and `channel` is optional too. All from `@cmssy/core`. A Next app that only needs the
`content.changed` webhook to expire its cache mounts
`createCmssyRevalidateRoute` from `@cmssy/next/server` instead of calling this
by hand.

### `@cmssy/core/commerce`

The server client of a connector: `createCommerceApi`, `isOutcomeUnknown` and
`verifyStockCommand`. See [Commerce API for connectors](commerce-api.md).

### Orders

`orderProgress(order)` folds an order's axes into the one step a buyer reads:
`CmssyOrderProgress`, one of `orderProgressValues` - `placed`, `paid`,
`shipped`, `out_for_delivery`, `delivered`, `refunded`, `canceled`. Canceled
and refunded win over everything else; `out_for_delivery` comes from any parcel
in that status.

`order` is a `CmssyOrderProgressInput` - `state`, `paymentStatus`,
`fulfillmentStatus`, `deliveryStatus` and optional `shipments[].status` - which
both the delivery API's `PublicOrder` and a webhook's `CmssyWebhookOrder`
satisfy as they come. All from `@cmssy/core`.

### Buyer prices

`await getBuyerPrices(config, items, { accessToken, channel?, previewSecret?, fetch?, signal?, retry? })`
reads the signed-in member's prices - `account.prices` on the delivery route,
with the member's token. `items` is up to `CMSSY_BUYER_PRICES_MAX_ITEMS` (100)
`CmssyPriceQueryItem`s - `{ recordId, variantKey? }`; an empty list sends
nothing, a longer one or a missing token throws before the network. It returns
`CmssyBuyerPrice[]`: `recordId`, `variantKey`, `currency`, `price`, `priceMax`,
`listed`, `listSource` (`CmssyPriceListSource`, one of `priceListSourceValues`:
`MEMBER`, `COMPANY`, `CHANNEL`; `null` for the catalogue), `minQuantity`, `maxQuantity`, `increment`, `tiers`
(`CmssyPriceTier[]`), `displayMode` (`CmssyPriceDisplayMode`, one of
`priceDisplayModeValues`: `gross`, `net`), `taxRate`, `taxTreatmentKind`
(`CmssyTaxTreatmentKind`, one of `taxTreatmentKindValues`: `standard`,
`reverse_charge`, `exempt`, `export`), and `priceAmount`,
`priceMaxAmount`, `basePriceAmount` (`CmssyTaxedAmount` - `{ net, tax,
gross }`). Server-side only, and never cached for another visitor - see [Member auth](../auth/member-auth.md#buyer-prices).
`channel` prices on that sales channel; left out, the config's `channel` is
used, and `null` asks without one. `getBuyerCatalogPrices` takes it the same way.
Both leave out a product its editor unpublished; pass the workspace draft
secret as `previewSecret` to price it for the member in a preview.
`getBuyerCatalogPrices` returns `CmssyBuyerCatalogPage` with `currency`
(`string | null`, the page's currency, by the same rule as
`CmssyPublicPriceResult.currency`) and `taxTreatment`
(`CmssyTaxTreatment` - `{ kind, legalNote, buyerVatId, buyerVatCountry,
sellerCountry, shipToCountry }`), the treatment the listed prices were taxed
under. See [Reverse charge and VAT exemptions](../auth/member-auth.md#reverse-charge-and-vat-exemptions).

`await getPublicPrices(config, items, { channel?, locale?, previewSecret?, fetch?, signal?, retry? })`
reads a sales channel's prices for an anonymous visitor - `public.pricing.prices`,
no member token, cacheable. `items` is up to `CMSSY_PUBLIC_PRICES_MAX_ITEMS`
(50); the channel comes from the options, else the config, and a missing one
throws before the network. It returns `CmssyPublicPriceResult`: `items`
(`CmssyPublicPricedRecord[]` - `{ record, price }`, `price` a `CmssyBuyerPrice`
or `null` when withheld or not sold in the channel's currency), `currency` (the
channel's currency, else the workspace default - every row is in it),
`displayMode`, `priceWithheld`
(`CmssyPriceWithheldReason | null`, one of `priceWithheldReasonValues`:
`MEMBERS_ONLY`, `COMPANY_MEMBERS_ONLY`) and `nextChangeAt` (ISO string or
`null`). `getPublicCatalogPrices(config, query, options)` takes the
`getBuyerCatalogPrices` listing arguments and returns `CmssyPublicCatalogPage` -
the same plus `total` and `hasMore`. Every row is in the channel's currency, so
the listing is always the channel's page. Both leave out a product its editor
unpublished; pass the workspace draft secret as `previewSecret` to price it in a
preview. See
[Currency comes from the channel](../auth/member-auth.md#currency-comes-from-the-channel) and
[Anonymous channel prices](../auth/member-auth.md#anonymous-channel-prices).

`checkoutErrorReason(error)` returns `CmssyCheckoutErrorReason` - one of
`checkoutErrorReasonValues`: `CART_REPRICED`, `CART_CURRENCY_CHANGED`,
`NO_PRICE_IN_CURRENCY` (the product has no price in the channel's currency -
`addItem` raises it too), `BUYER_CHANGED`, `PRODUCT_NOT_SOLD`, `TAX_TREATMENT_CHANGED`,
`DISCOUNT_UNAVAILABLE` (the applied discount code can no longer be redeemed) or a
`quantityRuleReasonValues` reason
(`QUANTITY_BELOW_MIN`, `QUANTITY_ABOVE_MAX`, `QUANTITY_NOT_ON_STEP`) - when
the API refused the cart for that reason, `undefined` otherwise.
`quantityRuleViolation(error)` returns `CmssyQuantityRuleViolation` -
`{ reason, quantity, minQuantity, maxQuantity, increment, itemId }` - for a
quantity reason, from checkout or from adding or updating a line.
`checkoutErrorItemId(error)` returns the `extensions.itemId` of a checkout
refusal that names a cart line (`PRODUCT_NOT_SOLD`, `CART_CURRENCY_CHANGED`, a
quantity reason), `undefined` otherwise.
`CmssyGraphqlError.reason` carries the first error's `extensions.reason` raw.
`channelRefusal(error)` returns `CmssyChannelRefusal` - `{ reason, channel }`,
`reason` one of `channelRefusalReasonValues`: `UNKNOWN_CHANNEL` (a key the
workspace does not have), `MEMBERS_ONLY` or `COMPANY_MEMBERS_ONLY` (the
channel's price access refused the buyer) - `undefined` otherwise.

Also exported: `BUYER_PRICES_QUERY`, `BuyerPricesResult`,
`BuyerPricesVariables`, `GetBuyerPricesOptions`, `CmssyMemberPriceList`,
`PUBLIC_PRICES_QUERY`, `PUBLIC_CATALOG_PRICES_QUERY`, `PublicPricesResult`,
`PublicPricesVariables`, `PublicCatalogPricesResult`,
`PublicCatalogPricesVariables`, `GetPublicPricesOptions`,
`GetPublicCatalogPricesQuery`, `CmssyPublicPricedRecordData`. All from
`@cmssy/core`.

### Maintenance

`await getMaintenance(config, { fetch?, signal?, retry? })` reads
`public.maintenance` on the delivery route, with no token. It returns a
`CmssyMaintenance` - `{ startsAt, endsAt }`, ISO strings - for the current or
next full freeze, or `null` when none is scheduled. A notice or a read-only
window returns `null`, because neither changes anything on a site. During a
freeze, delivery keeps answering queries but refuses every mutation: carts,
checkout, member sign-ins and form posts. A site can read this ahead of time to
show its own notice.

`maintenanceRefusal(error)` returns `CmssyMaintenanceRefusal` -
`{ endsAt, retryAfter }`, ISO string and seconds, each `null` when the API did
not send it - when the error is a `CmssyGraphqlError` refused with
`extensions.code` `MAINTENANCE`, and `null` otherwise. Use it to tell the buyer
when to try again instead of showing a generic failure.

Also exported: `MAINTENANCE_QUERY`. All from `@cmssy/core`.

### `@cmssy/core/testing` and `/preflight`

`checkCmssyEditMode(options)` proves a deployed site can still be **edited** - see
[testing](../testing.md). It returns `{ ok, failures, skipped }`, and `skipped` is
the half people miss: given `baseUrl` and `secret` alone, four of its six
assertions stand down and are named there. `expectLayoutBlocks`, `localizedPath`
/ `localizedLocale` and `editRoute` are what turn them on.

`/preflight` holds the diagnostics the CLI renders: `collectEditDiagnostics`,
`checkWorkspaceReachable`, `checkDraftSecret`, `checkPreviewUrl`,
`checkFrameAncestors`, `buildEditorUrl`.

## @cmssy/react

Block authoring and the server renderers. Re-exports the core symbols above.

### Block authoring

| Export          | Signature                                 | Notes                                                                                                     |
| --------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `defineBlock`   | `(definition) => BlockDefinition`         | Declares a block; optional async server `loader`. Optional one-line `description` guides the AI composer. |
| `BlockProps`    | type: `BlockProps<typeof props, Data?>`   | Types a component **from its schema** - a renamed field becomes a compile error.                          |
| `buildBlockMap` | `(blocks: BlockDefinition[]) => BlockMap` | Maps `type` to component for rendering.                                                                   |

See [Authoring a block](../building-blocks/authoring-blocks.md). There is **no**
rich-text renderer or sanitizer - see the [rich-text recipe](../building-blocks/recipes.md).

### Server renderers & block context

| Export              | Purpose                                                           |
| ------------------- | ----------------------------------------------------------------- |
| `CmssyServerPage`   | Renders a page's blocks server-side, running each block's loader. |
| `CmssyServerLayout` | The same for layout-region blocks (header/footer).                |
| `CmssyBlock`        | Renders a single block instance.                                  |
| `UnknownBlock`      | Placeholder for a block type the registry does not know.          |
| `buildBlockContext` | Builds the `CmssyBlockContext` passed to blocks.                  |

Both renderers take `appContext`: whatever your app hands them (a member, a
feature flag, an A/B bucket) reaches every block as `context.app`, untouched.

Both take `page`, and so do `CmssyEditableLayout`, `CmssyLazyLayout` and the
editor-data resolvers below. `CmssyServerPage` fills it from the page it
fetched; for a layout renderer you pass what you know - `{ slug }` at least,
the fetched `CmssyPageData` when you have it - and every layout block sees it
as `context.page`: `{ slug, path, id?, pageType }`, `path` being the slug split
into segments without a locale prefix. `CmssyLayoutSlot` and
`resolveCmssyLayoutSlot` derive it from the routed path, so a layout block that
depends on the routed page (a docs sidebar) reads `context.page.path` and the
route passes nothing.

`resolveCmssyLayoutSlot` - the data half every adapter's layout slot runs on -
takes `retry?: RetryOption`, forwarded to every delivery call it makes (the site
locales and the layouts). It defaults to the `build` mode; every adapter passes
its own resolved mode straight through.

With `readByLayoutKey: true`, a published read (no `editMode`, no `preview`)
asks for the page's layout key first (`PublicPageLayoutKey`, 1 slot), then
reads the layouts by that key (`PublicPageLayoutsByKey`). Pages that only
inherit one layout share a key, so their by-key requests are byte-identical and
a data cache answers them once. A page with no key (missing or unpublished) gets
no groups and no second request. It pays off only where something caches that
request across pages: `@cmssy/next` turns it on when `CmssyLayoutSlot` or
`resolveCmssyLayout` has `cache`, and every other caller reads per slug, as
does every editor and preview read (`PublicPageLayouts` with the draft secret). It returns `groups`, the region's
`settings` (`null` when nothing was authored) and `page` (`CmssyBlockPage`,
what the layout blocks were given) next to the locale triple and, in edit
mode, `data`/`resolvedContent`/`editorOrigin`.

`resolveCmssyLayout(config, options)` is the whole slot as a function:
`resolveCmssyLayoutSlot` plus the element the slot would render - `{ groups,
settings, page, locale, defaultLocale, enabledLocales, element }`. `settings` is
typed `CmssyRegionSettingsOf<typeof config, typeof region> | null`; `element`
is `CmssyServerLayout` for a visitor and the `editable` component with
`data`/`resolvedContent` in edit mode, so `editable` is required there. The
adapters re-export it; `@cmssy/next/server` adds the Next retry default.

Types: `CmssyBlockContext`, `CmssyLocaleContext`, `CmssyBlockPage`,
`CmssyClientConfig`, `RawBlock`, `RawLayoutBlock`, `CmssyPageData`,
`CmssyPageSummary`, `CmssyPageMeta`, `CmssyLayoutGroup`, `CmssySiteConfig`,
`CmssyModelDefinition`, `CmssyModelRecord`, `CmssyFormDefinition`, and more.

### `@cmssy/react/client`

Client-only editor bridge: `CmssyLazyEditor`, `CmssyLazyLayout`,
`CmssyEditablePage`, `CmssyEditableLayout`, `useEditBridge`, `EditBridgeConfig`.

`CmssyRecordPreview` renders nothing. On a page framed by the editor with
`?cmssyPreview=1` it stops links and form submits from navigating, posts
`cmssy:record-preview-ready` to the editor, and on `cmssy:record-saved` answers
`cmssy:record-refreshing` and reloads the page with its scroll position kept;
anywhere else it does nothing. Put it on a model record's own route. Props
(`CmssyRecordPreviewProps`): `editorOrigin` (default `https://cmssy.io` and
`https://www.cmssy.io`; entries that are not origins are ignored) and `refresh`,
`(url) => void` - when given, a save calls it with the address to show instead
of reloading, so a router can refresh its data in place. Two more props carry
unsaved values and exist for an adapter that can navigate in place and render
on the server: `navigate`, `(url, { refresh, from }) => void`, and `applied`
(`CmssyRecordDraftApplied`: `{ id, digest, fields, reason? }`) - what the
server render used, posted to the editor once per `id`. Only with both does the component
announce `record-draft`. It then puts a draft the editor sends on the address
(or takes it off) and calls `navigate`, and after a save calls it with the
address without the draft and `refresh: true`. `from` is the address the page
is on, or the one it last asked for when that navigation has not finished, so
the adapter can tell a move from a refresh. Without both props the component
ignores `cmssy:record-draft` and handles a save as before, which is how Astro
and React Router behave. On Next import the component from
`@cmssy/next/client`, which passes `refresh` and `navigate` for you.

`EditBridgeConfig` is `{ editorOrigin, schemas?, blockMeta?, layoutRegions? }`.
`layoutRegions` is the site's `config.layout.regions`; when present it rides
along in `cmssy:ready` so the editor lists exactly those regions, each
`settings` schema serialized the way block `props` are into `schemas`. Next fills it
in from the config inside `createCmssyPage`; on Astro and React Router the
page result / loader data carries it back as `layoutRegions` for you to pass
to `CmssyEditor`. The same field picks the regions `loadCmssyPage` and
`createCmssyLoader` resolve editor data for, unless you pass `regions`.

### Editor data

| Export                         | Signature                                 |
| ------------------------------ | ----------------------------------------- |
| `resolveEditorBlockData`       | `(options) => Promise<{ data, content }>` |
| `resolveEditorLayoutBlockData` | `(options) => Promise<{ data, content }>` |

The canvas renders **stored** content: a block's loader has not run and a
relation field is still the ids it stores. These resolve both halves, and what
they return goes to `CmssyLazyEditor` / `CmssyLazyLayout` as `data` and
`resolvedContent`. See [wiring §5](../wiring.md).

`resolveBlockData` and `resolveLayoutBlockData` are the same two without the
editor's stored-content half - a server render that only needs each block's
loader result.

### `@cmssy/react/block-error-boundary`

`BlockErrorBoundary` (`{ blockType, blockId, editMode? }`) - a client component
that catches one block's render error so the rest of the page still renders.
`CmssyBlock` and the resolved-block renderer already wrap every block with it, so
you need this entry point only to wrap something yourself; it exists as its own
entry because a `"use client"` boundary cannot live in the server graph.

## @cmssy/next

The Next.js App Router adapter: the page route, the edit route, draft mode and
the middleware preset.

### `@cmssy/next/server`

| Export                                    | Signature                                                                                                                                                                                                                                                                                       | Use in                              |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `createCmssyPage`                         | `(config, blocks, options?) => PageComponent`                                                                                                                                                                                                                                                   | `app/[[...path]]/page.tsx`          |
| `createCmssyEditPage`                     | `(config, blocks, options?) => PageComponent`                                                                                                                                                                                                                                                   | `app/cmssy-edit/[[...path]]/`       |
| `createDraftRoute`                        | `(config) => (request) => Promise<Response>`                                                                                                                                                                                                                                                    | `app/api/draft/route.ts`            |
| `createCmssyRevalidateRoute`              | `({ secret, tags?, toleranceSeconds? }) => (request) => Promise<Response>` - verifies a cmssy webhook delivery and expires `cmssy-content` (plus `tags`); 500 without a secret, 401 on a bad signature                                                                                          | `app/api/revalidate/route.ts`       |
| `createCmssyBlockDataRoute`               | `(config, blocks, options?) => (request) => Promise<Response>` - runs the loaders of the blocks in the request against the content the editor is showing; 403 unless the request carries the `x-cmssy-edit-token` that `createCmssyPage` minted for that page, 500 without `config.draftSecret` | `app/api/cmssy/block-data/route.ts` |
| `CmssyLayoutSlot`                         | `(props) => Promise<JSX>` - `editMode` required, plus `path` or `locale`; `preview` fetches the draft for a `draftMode()` visitor but still renders server-side; `region` is typed to `config.layout`; optional `children({ groups, settings, page, element })` render prop                     | any route                           |
| `resolveCmssyLayout`                      | `(config, options) => Promise<CmssyLayoutResolution>` - the slot as a function: `{ groups, settings, page, element, ... }`, Next retry default applied                                                                                                                                          | any route                           |
| `resolveCmssyLayoutSlot` (`@cmssy/react`) | `(config, options) => Promise<CmssyLayoutSlotResolution>` - the framework-free half                                                                                                                                                                                                             | any adapter                         |
| `isCmssyEditMode`                         | `() => Promise<boolean>` - reads `headers()`, so it makes the route dynamic                                                                                                                                                                                                                     | `/cmssy-edit` only                  |
| `getCmssyRecord` | `(config, modelSlug, filter, options?) => Promise<CmssyModelRecord \| null>` - the first record matching `filter`; unpublished too while `draftMode()` is on, which is what `createCmssyProxy` turns on for the editor. Reads `draftMode()` only, so the route stays static. Returns the stored record: unsaved values are laid over by `applyCmssyRecordDraft`, which the page calls itself | a record route of your own |
| `getCmssyRecords` | `(config, modelSlug, options?) => Promise<CmssyRecordList>` - `filter`, `sort`, `locale`, `limit`, `offset`, `after`, `populate`, `cache` (`{ revalidate, tags? }`), `preview` (overrides draft mode). Safe in `generateStaticParams`. Never shows unsaved values | a record route of your own |
| `withCmssyRecordDraft` | `(config, record, { locale?, numericFields? }?) => Promise<{ record, applied }>` - `record` is any object with `id` and a `data` object. `record` comes back unchanged unless draft mode is on and the request header `x-cmssy-record-draft` carries a payload whose token verifies against `config.draftSecret` and whose `recordId` (and `locale`, when given) match; then it is a copy with each value laid over where the stored one is a string, `null` or missing by default. Keys listed in `numericFields` accept canonical nonnegative amounts only over existing numbers. `applied` (`CmssyRecordDraftResult`: `{ digest, fields, reason? }`) says what happened - pass it to `CmssyRecordDraftPreview`. Reads `draftMode()` first and `headers()` only in draft mode; a failure of either returns the record unchanged with the reason. Call it after the fetch, outside any cache and outside any `use cache` scope (Next refuses `headers()` there). Pass `locale` on a site with more than one language - without it a draft typed in any language is laid over. In development it prints once per reason what stops a draft from showing. Options type: `ApplyCmssyRecordDraftOptions` | a record route of your own |
| `applyCmssyRecordDraft` | `(config, record, { locale?, numericFields? }?) => Promise<typeof record>` - `withCmssyRecordDraft` returning the record alone, for a second record on the page or a page that renders `CmssyRecordDraftPreview` after the call | a record route of your own |
| `CmssyRecordDraftPreview` | `(props) => Promise<JSX>` - server component, props `editorOrigin` and `applied`. Renders `CmssyRecordPreview` from `@cmssy/next/client`, in place of it, not next to it. Pass `applied` from `withCmssyRecordDraft`: the report then does not depend on where the component renders. Without the prop it reports what `applyCmssyRecordDraft` laid over so far in this request, which is right only when it renders in or below the component that made the call. It announces `record-draft` only when the wiring is whole - the request passed `createCmssyProxy`, and a draft was applied where the request can be read; otherwise it renders the plain record preview (save, then see) and the server prints in development what is missing. Outside draft mode it passes `outsideDraftMode`, so a page framed as a preview that the proxy never handled says so in the browser console in development. Props type: `CmssyRecordDraftPreviewProps`. Outside draft mode it reads nothing request-bound, so a static or Cache Components page stays static | a record route of your own |

`createCmssyBlockDataEndpoint` (`@cmssy/astro`) and `createCmssyBlockDataAction`
(`@cmssy/remix`) are the same route for the other adapters, over the same
`createBlockDataHandler` from `@cmssy/react`. All three take the token that
`loadCmssyPage` / `createCmssyLoader` / `createCmssyPage` mint as
`blockDataToken`.

```ts
interface CreateCmssyPageOptions {
  editor?: ComponentType<CmssyEditorProps>;
  path?: string; // pin the route to one slug (e.g. "/" for a dedicated home page)
  appContext?:
    | Record<string, unknown>
    | ((args: {
        page: CmssyPageData;
        locale: string;
        path: string[];
      }) => Record<string, unknown> | Promise<Record<string, unknown>>);
  retry?: RetryOption;
  cache?: CmssyDataCacheOptions; // { revalidate: number | false; tags?: string[] }
}
```

`createCmssyPage` is statically renderable: it never reads `searchParams` or
`headers()`. Prefer the function form of `appContext` - a value fixed at module
scope cannot vary by visitor.

`retry` covers all four delivery calls a page makes - site locales, workspace id,
the page itself and its forms. It takes a **mode**, a policy object, or `false`.

```ts
type RetryOption = "build" | "interactive" | RetryPolicy | false;
```

The two modes exist because a build and a visitor want opposite things from the
same 429. A build should wait: a page that arrives 45s late is cheaper than a
failed deploy. A visitor should not: parking a request for 45s to maybe avoid an
error page is a worse outcome than the error page.

|                                | `build` | `interactive` |
| ------------------------------ | ------- | ------------- |
| `maxRetries`                   | 4       | 2             |
| `baseDelayMs` (503, transient) | 300     | 50            |
| `throttleBaseDelayMs` (429)    | 1_000   | 500           |
| `maxDelayMs`                   | 20_000  | 1_000         |
| `maxRetryAfterMs`              | 60_000  | 1_000         |
| `maxTotalWaitMs`               | 180_000 | 2_000         |
| `paceBelowRemaining`           | 6       | 0             |

A policy object does not inherit `paceBelowRemaining`; it paces only when it
sets it.

`CMSSY_RETRY_MODES` from `@cmssy/core` is that table at runtime. It is frozen -
read it, do not reconfigure it; pass a policy object at the call site instead.
Any other mode name throws on the first request that uses it, so a typo surfaces
immediately instead of silently disabling retries.

**You do not normally pick one.** `createCmssyPage` and `CmssyLayoutSlot` read
`process.env.NEXT_PHASE`: during `next build` they use `build`, and when the same
code serves a dynamic route they use `interactive`. The adapters do the same for
their own call sites - see the Astro and Remix guides.

**Your own queries get the same answer.** A Next app that calls the delivery API
itself - a `services/` gateway feeding `generateStaticParams`, `generateMetadata`
and a dynamic route from one function - would otherwise have to guess which of the
two it is in. `nextRetryMode()` from `@cmssy/next` is the check the adapters run,
exported so you do not reimplement it:

```ts
import { nextRetryMode } from "@cmssy/next";

export function publicRequest<R, V>(document, variables) {
  return graphqlRequest<R>(cmssy, print(document), variables, {
    public: true,
    retry: nextRetryMode(),
  });
}
```

It reads the env per call, never at module scope, so one module serves both
phases. `NEXT_BUILD_PHASE` is the string it compares against.

**Writes get one SDK attempt.** This includes mutations passed through
`graphqlRequest`, `query` or `queryScoped` with a custom retry policy. A 503
can arrive after the write succeeded. Reload the cart before repeating an
addition. A transient error alone cannot tell you whether it was applied.
Check that your own fetch implementation also avoids automatic write retries.

`createRetryingFetch` retries GET, HEAD and GraphQL query POSTs with a JSON
string body. Opaque bodies, batches and documents containing a mutation or
subscription pass through once. Configure retries at one layer to avoid
multiplying the number of attempts for reads.

**A fetch that is not the SDK's gets the same budget.** `createRetryingFetch`
from `@cmssy/core` wraps any `fetch`-shaped function with a retry option, so a
tool that only takes a fetch - graphql-codegen's `customFetch` loading the
delivery schema, a script of your own - waits out a 429 the way `graphqlRequest`
does, and hands back the last response untouched when the budget runs out:

```ts
import { createRetryingFetch } from "@cmssy/core";

const config: CodegenConfig = {
  schema: { [deliverySchemaUrl()]: { customFetch: createRetryingFetch("build", fetch) } },
};
```

`cmssy types` uses it internally, so a `pnpm types --check` in CI no longer
fails on the first throttled answer.

A policy object overrides field by field, on top of `build`:

```ts
interface RetryPolicy {
  maxRetries?: number;
  baseDelayMs?: number; // 503 and other transient statuses
  throttleBaseDelayMs?: number; // 429 - a throttle needs the window to roll over
  maxDelayMs?: number;
  maxRetryAfterMs?: number; // a Retry-After above this is not waited out
  maxTotalWaitMs?: number; // wall-clock budget for the waiting itself
  retryStatuses?: readonly number[]; // [429, 503]
  paceBelowRemaining?: number; // hold the endpoint once X-RateLimit-Remaining <= this; 0 (the default here) = no pacing
}
```

**A build paces itself.** With `paceBelowRemaining` above 0 (the `build` mode)
and outside a browser, every request to one delivery endpoint in a process
shares one hold. A 200 whose `X-RateLimit-Remaining` is at or below the
threshold holds new and retried requests until `X-RateLimit-Reset`; a 429 with
a `Retry-After` the policy accepts holds them for that long. Each waiter adds
its own `throttleBaseDelayMs` jitter, so they do not wake together. Requests
already in flight when the threshold is crossed can still meet a 429, and
several build workers each keep their own hold. The hold is per endpoint URL:
it does not follow a per-IP limit shared by two workspaces. A missing header, a
429 without `Retry-After` (the monthly limit) or a `Retry-After` above
`maxRetryAfterMs` holds nothing. A hold never sleeps past the call's
`maxTotalWaitMs`, and exhausted retries still throw `CmssyRequestError`.
`interactive` never waits on it.

`maxRetryAfterMs` bounds one wait; `maxTotalWaitMs` bounds all of them together,
and is what makes `interactive` a promise rather than an arithmetic accident.
When the budget runs out the call surrenders and `CmssyRequestError.waitedMs`
says how long it spent. Every scheduled retry is logged with the label, so a
build that suddenly takes minutes names its own cause.

Delays carry **full jitter** - `random(0,1) * min(maxDelayMs, base * 2 ** attempt)` -
and a honoured `Retry-After` gets a bounded random spread on top. The delivery API
answers the same window-aligned value to every caller, so without the spread N
parallel workers would wake in the same millisecond and re-throttle each other.

A build policy on `graphqlRequest` can delay the first attempt until the
endpoint's rate limit resets. That wait also applies to a mutation, which
still gets a single attempt.

**Caching the reads.** Without `cache`, the four delivery calls a page makes are
plain POST fetches: Next never caches them, so `export const revalidate` on the
route is the only cache the site has, a publish takes up to that long to show,
and on a statically generated route an uncached fetch during on-demand
generation is a `DYNAMIC_SERVER_USAGE` error rather than a slow page. `cache`
opts the SDK's own reads into the Next data cache:

```ts
// app/[[...path]]/page.tsx
export const revalidate = 3600;
const cache = { revalidate };

const CmssyPage = createCmssyPage(cmssy, blocks, {
  editor: CmssyEditor,
  cache,
});
// and on every slot: <CmssyLayoutSlot ... cache={cache} />
```

Every read then carries `next: { revalidate, tags: ["cmssy-content", ...tags] }`.
Only **published** reads are cached: draft mode, a verified editor request and
the dev preview always read live, whatever `cache` says, because a preview that
shows the cache is not a preview. `revalidate: false` keeps a read until a
webhook expires it.

`CMSSY_CONTENT_TAG` (`"cmssy-content"`) is the tag `createCmssyRevalidateRoute`
expires; mount that route and point a `content.changed` webhook at it and a
publish shows up on the next request instead of after `revalidate` seconds:

```ts
// app/api/revalidate/route.ts
import { createCmssyRevalidateRoute } from "@cmssy/next/server";

export const POST = createCmssyRevalidateRoute({
  secret: process.env.CMSSY_WEBHOOK_SECRET,
});
```

The secret is passed raw, like the draft secret: a missing variable answers 500
on the first delivery and names the variable, instead of a route that verifies
nothing. `secret` also takes an array during a rotation. `tags` adds your own
tags to the expiry (`cmssy-content` is always first), `toleranceSeconds` is the
replay window `verifyCmssyWebhook` applies (300 by default). The route expires
tags for **any** verified delivery, so subscribe it to `content.changed` and
nothing else.

Your own delivery queries join the same cache with `cmssyCachedFetch`, exported
from the root the way `nextRetryMode` is:

```ts
import { cmssyCachedFetch } from "@cmssy/next";

client.query(document, variables, {
  public: true,
  fetch: cmssyCachedFetch({ revalidate: 3600 }),
});
```

It wraps the global `fetch` and adds nothing else, so `@cmssy/core` stays
framework-neutral: the `fetch` option it already had is the whole seam.

### `@cmssy/next/client`

`CmssyRecordPreview` for Next: the component from `@cmssy/react/client`, but a
save fetches the route's data again in place (`router.refresh()`) instead of
reloading the document. When the address has to change - a new credential, a
draft set or removed - it rewrites it with `history.replaceState` and then
calls `router.refresh()` in a later task; it never navigates with
`router.replace`, because the proxy serves every preview address as the same
route and the router then skips every second navigation. One refresh runs at
a time: an address asked for while a refresh is in flight waits for it, and
only the latest one is fetched - rewriting the address under a running
refresh makes Next reload the document. Once the refresh has rendered, the
component takes `cmssyDraft`, `cmssyDraftToken` and `cmssySecret` off the
address, keeps the credential in memory and puts it back for the next refresh;
a page nobody refreshed keeps its address. A document reload of the cleaned
address is an ordinary visit, and the editor frames the page again. So is a
refresh the component did not start - Fast Refresh of a server file in
development, a `router.refresh()` of your own: it fetches the cleaned address
and renders outside draft mode until the editor's next message brings the
credential back. The prop `outsideDraftMode` is set by
`CmssyRecordDraftPreview`: framed as a preview with it and with the credential
still on the address - a load the proxy should have answered, not an address
the component cleaned itself - the component says in the browser console, in
development, that draft mode is off and why that happens. Props:
`editorOrigin`, and `applied`, which `CmssyRecordDraftPreview` from
`@cmssy/next/server` passes when the wiring is whole. Rendered directly,
without `applied`, it takes no draft. Rendered by `CmssyRecordDraftPreview` it
also shows unsaved values: on `cmssy:record-draft` the address gets
`cmssyDraft` and `cmssyDraftToken` set or removed, and after a save they are
removed.

### `@cmssy/next/middleware`

| Export                      | Signature                                                      |
| --------------------------- | -------------------------------------------------------------- |
| `createCmssyProxy`          | `(config, options?) => (request) => Promise<NextResponse>`     |
| `CmssyProxyOptions`         | `{ stripLocalePrefix?, cookies?, draftRoute? }`                |
| `cmssyProxyMatcher`         | `string[]` - copy the value into your literal `config.matcher`. Skips `_next/`, `api/`, `.well-known/` and paths ending in a file extension (`.png`, `.js`, `.xml`, ...); a page whose slug has a dot (`/products/kettle-1.5l`) runs through the proxy |
| `cmssyEditRewrite`          | `(request, config, options?) => Promise<NextResponse \| null>` |
| `createCmssyEditMiddleware` | `(config) => (request) => Promise<NextResponse>`               |
| `isCmssyEditRequest`        | `(request, config) => Promise<boolean>`                        |
| `applyCmssyCsp`             | re-exported from core                                          |
| `CMSSY_EDIT_PATH_PREFIX`    | `"/cmssy-edit"`                                                |

`createCmssyProxy` is the whole middleware, in the order it has to happen:
answer a verified record preview (`?cmssyPreview=1&cmssySecret=...`) by rendering
the same path in draft mode - it reads the bypass value from `draftRoute`
(default `/api/draft`) and sets no cookie in the browser; a data refresh from
that page is not fetched but carries the draft cookie through the rest of the
proxy, and its `cmssyDraft` + `cmssyDraftToken` parameters move onto the
request header `x-cmssy-record-draft` - then resolve the
language, rewrite verified editor traffic onto `/cmssy-edit` carrying
that language and the edit flag, apply the CSP, and strip the language prefix if
`stripLocalePrefix` is set.

A data refresh is a request with `sec-fetch-dest: empty`. When that header did
not arrive (a proxy in front of the site dropped it), it is a request that
names what it accepts and does not accept `text/html`; anything else is a
document. Next removes its own `rsc` header before the proxy runs and
`router.refresh()` takes no header, so there is nothing more explicit to read.

Before any of that, a document request (GET or HEAD) whose address carries
`cmssyDraft` or `cmssyDraftToken` is answered
with a 307 to the same address without them, `cache-control: no-store`. On
every request the proxy handles it also removes an `x-cmssy-record-draft`
header the client sent; a path outside the proxy's matcher keeps it, which is
why `applyCmssyRecordDraft` verifies the token instead of trusting the header.
It sets `x-cmssy-record-draft-proxy` on every request it passes on, which is
how `CmssyRecordDraftPreview` knows the proxy handled the path before it
announces that the page shows drafts.

#### Wiring the unsaved record preview

Four pieces, all needed; with one missing the page keeps "save, then see" and
says which, in development only:

| Piece | Where | Missing: what names it |
| ----- | ----- | ---------------------- |
| `createCmssyProxy(cmssy)` with a matcher that covers the record's path (`cmssyProxyMatcher`) | `proxy.ts` | the framed page's browser console: `createCmssyProxy` and `config.matcher`. Draft mode never turns on, so the server sees an ordinary visit and an unpublished record answers 404 |
| `createDraftRoute(cmssy)` and a `CMSSY_DRAFT_SECRET` of 16+ characters | `app/api/draft/route.ts` | the server console: the draft route (the page answers 404 for an unpublished record) |
| `withCmssyRecordDraft(cmssy, record, { locale })` after the read, outside `use cache` | the record page | the server console: `use cache`, or `CMSSY_DRAFT_SECRET` |
| `<CmssyRecordDraftPreview applied={applied} />` in place of `CmssyRecordPreview` | the record page | the server console: `withCmssyRecordDraft`, when it rendered with nothing applied |

Your app has cookies of its own to write - a refreshed session, a minted cart
id? Pass `cookies`; they are set on the response **and** merged into the cookie
header this render sees, so a refreshed session does not first render signed
out:

```ts
export const proxy = createCmssyProxy(cmssy, {
  cookies: async (request) => [...(await refreshSession(request))],
});
```

Only reach for `cmssyEditRewrite` + `applyCmssyCsp` when you need to reorder the
steps themselves.

### `@cmssy/next` (root)

`defineCmssyConfig`, `localizeHref`, `resolveEditorOrigin`,
`DEFAULT_CMSSY_EDITOR_ORIGINS`, the `CMSSY_LOCALE_HEADER` / `CMSSY_EDIT_*`
constants, `nextRetryMode`, `cmssyCachedFetch` with `CMSSY_CONTENT_TAG`, and
the `CmssyEditorProps` / `CreateCmssyPageOptions` / `CmssyDataCacheOptions`
types. This
module reads server env - never import a **value** from it into a `"use client"`
component (types are erased, values are not).

### `@cmssy/next/testing`

`checkCmssyEditMode`, re-exported from core. `@cmssy/astro/testing` does the
same; `@cmssy/remix/testing` wraps it with `editRoute: false`, because that
adapter serves the editor from the page and mounts no `/cmssy-edit` route.

## Config types

```ts
interface CmssyConfig {
  org: string; // organization slug (org-scoped delivery path)
  workspaceSlug: string;
  draftSecret: string; // generated per workspace: Settings → Headless (copy exact value)
  apiUrl?: string; // default https://api.cmssy.io/graphql
  editorOrigin?: string | string[]; // one origin, a list, or a comma-separated string; default https://cmssy.io + https://www.cmssy.io
  devToken?: string; // cs_… API token; opts into editor-controlled dev preview (development only)
  apiToken?: string; // cs_… API token scoped to the workspace; sent on server-side delivery reads so they spend the workspace budget, not the per-IP one
  siteUrl?: string; // canonical origin, for your own SEO code
  resolveLocale?: () => string | Promise<string>; // fallback for URLs that carry no language; the workspace owns the locale set
  layout?: CmssyLayout; // defineCmssyLayout({ regions }) - the regions a layout block can live in; absent = header + footer
}
```
