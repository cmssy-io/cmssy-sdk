# Troubleshooting: symptom → cause

Every row here cost us more than half a day. None of them failed a build.

| Symptom                                                                                                               | Cause                                                                                                                                                                    | Fix                                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The editor preview is blank.** The site works.                                                                      | A verified editor request is rewritten to `/cmssy-edit/...` and nothing is mounted there.                                                                                | Add `app/cmssy-edit/[[...path]]/page.tsx` with `createCmssyEditPage`. See [v3→v4](migrations/v3-to-v4.md). In dev the SDK now prints this.                                                        |
| **The editor preview renders nothing, or every animated section stays invisible.** The live site is fine.                | A provider mounted only in `app/[[...path]]/layout.tsx`. `/cmssy-edit` is a separate root: whatever is missing there simply never wraps the page, and a reveal animation that never gets its provider stays at `opacity: 0` forever - no error, no failed request. | Put your providers in `cmssy/site-providers.tsx` and render it from **both** roots ([wiring §4](wiring.md)). `@cmssy/eslint-plugin`'s `edit-route-provider-parity` fails the build when one root has a provider the other does not - `cmssy init` wires that rule into your eslint config, so a freshly scaffolded app already has it. |
| **I click the header in the editor and the fields panel is empty.**                                                   | The header is a layout **block**, but it was rendered server-side - the editor can select markup it cannot fill.                                                         | Render the layout blocks through the edit bridge in edit mode (`CmssyLazyLayout`, via your layout slot - [wiring §5](wiring.md)). Your middleware must also set the edit header on the rewrite (the preset does). |
| **A relation field in a header block shows nothing in the editor, and records on the live site.**                     | The canvas renders stored content, and a relation field there is raw ids.                                                                                                | Pass `resolvedContent` from `resolveEditorLayoutBlockData` (`@cmssy/react`) alongside `data`.                                                                                     |
| **The editor shows the published page, not the draft I am editing.**                                                  | The layout / page fetch ran without `previewSecret`.                                                                                                                     | Pass `previewSecret: cmssy.draftSecret` in edit mode - in your layout slot as well as the page. Read the mode on the `/cmssy-edit` route, never on a public one: `isCmssyEditMode()` is `headers()`, and one read makes the route uncacheable.                                                                               |
| **Google is not indexing my translations.** Search Console says "duplicate, submitted URL not selected as canonical". | The metadata builder got a path with the language prefix **stripped**, so it built the canonical for the default language. Every translation pointed at the English URL. | Pass the catch-all segments **as routed**, prefix and all, and localize the canonical yourself. See [migrating to v10](migrations/v9-to-v10.md).                                                  |
| **A page title renders as `[object Object]`.**                                                                        | Translatable fields (`seoTitle`, `displayName`, …) come back language-keyed once a workspace has more than one language.                                                 | Pick the active language, then the default, then anything - see the simple-blog example's `pickLocalized`.                                                                                                    |
| **`cmssy: missing required configuration: CMSSY_ORG_SLUG…` in the browser console**, and the page is blank.           | Not a config problem. A client component imported a **value** from a module that reads the cmssy config, dragging `process.env` into the browser bundle.                 | Import **types only** (they are erased), or move the value into a module that does not touch the config. Types are free; values are not.                                                          |
| **No error anywhere, but a client component sees empty strings for the org, workspace or API URL** - requests go to `/public//` and 404. | The same import problem as the row above, in an app whose config is a hand-written object with `?? ""` fallbacks. Nothing throws, because every missing variable already has a value: `""`.                | Same fix - import the type, not the value. `no-server-config-in-client` reports this chain from 12.14.0; before that it only knew configs built with `defineCmssyConfig`.                          |
| **The site renders in English although the workspace is Norwegian.**                                                  | `CmssyServerLayout` / `CmssyServerPage` were rendered without a `locale` **and** without a `config` to look one up.                                                      | Pass `config` (the SDK then asks the workspace) or `locale`. (SDK ≥ 4.5.0 warns in dev.)                                                                                                          |
| **My products are not in the sitemap.**                                                                               | Products are model **records**, not pages - a sitemap built from `public.page.listPage` cannot know about them.                                                              | Query the model too and append their URLs, using the same `baseUrl` and locales the page entries use.                                                                                             |
| **The whole site is stuck in edit mode.**                                                                             | `isCmssyEditRequest` is async since 3.0.0 and the `await` is missing - the Promise is truthy.                                                                            | `await isCmssyEditRequest(request, cmssy)`, or use the preset.                                                                                                                                    |
| **The editor preview renders in the wrong language.**                                                                 | The middleware resolved the locale into a header, and the edit rewrite dropped it.                                                                                       | `cmssyEditRewrite(request, cmssy, { requestHeaders })` (SDK ≥ 4.3.0), or use the preset.                                                                                                          |
| **The editor iframe shows "cmssy editor diagnostics" instead of the page.**                                           | Dev only: the edit request failed verification - wrong or missing `cmssySecret`, missing env vars, or wrong slugs. Production serves a 404 here.                         | Follow the `FAIL` lines on the page - each names the broken element and the fix. See [cmssy link](cli.md).                                                                                        |

## Testing the wiring

Wiring mistakes can pass a build:
the site compiles, serves, and looks right. That is why the SDK ships
[`checkCmssyEditMode`](testing.md) - a smoke test for the one path a build can
never check.

## A block is mounted but paints nothing

The editor may say **the entrance animation never ran** even when a hero is
visible. The React bridge reports `cmssy:invisible-blocks`. Its reason is a
rendering diagnostic. It cannot identify a missing provider on its own.

- `empty` means an empty wrapper with no text, children or box. Check the
  block's early returns and required content. The Layers panel can mark this
  without an animation warning.
- `transparent` can mean **less than half of the laid-out text area is
  visible**. In the React bridge, text is weighted by its rendered
  rectangles. With no measurable text area it counts text-bearing elements.
  With no laid-out text it checks media instead.

### Check the preview frame

1. Use **Show** to locate the block. Inspect its text and ancestors inside
   the editor frame after the entrance animation settles. Compare with the
   public page at the same width and locale.
2. If all animated blocks stay hidden, check that the public route and
   `/cmssy-edit` both mount the same motion provider. Check the final
   styles with reduced motion enabled too.
3. If only a visible typing hero triggers the warning, inspect hidden copies
   of its headings and code samples. A headline plus two equally large
   hidden copies can leave only one third of the measured text visible.
   `visibility: hidden` and effective opacity at or below 0.01 count as
   transparent. Starting in 19.46.2, the bridge skips text and media under
   an element with `aria-hidden="true"` when that element also has
   `visibility: hidden` or opacity at or below 0.01. This lets inactive
   panels reserve space. Update the ARIA state and CSS together when the
   active tab changes. Keep focusable controls outside the hidden subtree
   or make that panel inert. Only use `aria-hidden` when the panel should
   also be unavailable to assistive technology. `display: none` removes
   content from layout entirely.
4. In a local preview, temporarily remove only the sizing copies. If the
   warning disappears, reserve space with CSS such as a responsive
   `min-block-size` on the heading container. Keep a single accessible
   heading. Retest both the longest and shortest animation frames and check
   that the content below stays in place. If the warning persists, inspect
   other hidden text and the installed SDK version.
