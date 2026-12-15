---
title: Migrate a shared repeater to localized block fields
description: Preview a Cmssy manifest change, backfill existing page drafts with MCP, check disabled languages and verify the editor before publishing.
---

# Migrate a shared repeater to localized block fields

Suppose a features block has one shared list of cards. Editors now need
different titles in English and Polish. The workspace also has older German,
French and Spanish translations. Keep those values even if those languages are
currently disabled.

## 1. Inventory the existing values

Use `get_site_config` to check the workspace, default language and enabled
languages. Use `list_block_usage` for the block type, then `get_page` for each
owning page. Save a private snapshot including the page version, publication
state, block IDs, layout blocks, settings, style, advanced fields and all
content keys. Inherited layouts belong to the page that defines them.

The enabled language list controls which locales are active. Stored content
can include other locales. Compare all stored keys. If you see both flat
fields and locale objects, check for conflicting values before normalizing.

## 2. Add the field and check the manifest

For an in-place change from `localized: false` to `true`, the manifest
migration can fan out a shared value. Inspect the result before translating.
For a rename or a change to the row shape, keep the old field while adding
the new one. Here the original field is `cards` and the new one is
`localizedCards`. Add this to the existing props and let the component read
`content.localizedCards ?? content.cards` during the transition.

```ts
import { fields } from "@cmssy/react";

export const localizedCards = fields.repeater({
  label: "Translated cards",
  localized: true,
  itemSchema: {
    title: fields.text({ label: "Title", required: true }),
    description: fields.textarea({ label: "Description" }),
  },
});
```

Include every existing row field that must survive the move. Keep technical
values shared only where the schema and the existing translations agree.

```sh
cmssy sync-manifest --config cmssy/config.ts --dry-run
```

Use the config path for your project. Confirm the target workspace and run
with a configured token so you get a stored-content impact report. Resolve
unexpected removals or lossy moves before proceeding. A clean dry run only
describes manifest impact. It does not populate a newly named field.

Deploy the compatible renderer and sync from that revision. If the build
already runs sync, check its log. Otherwise run the same command without
`--dry-run`. Confirm the field and nested schema with `list_block_types`.

## 3. Backfill the draft with MCP

Read the page again after sync. If the version changed, compare against
your snapshot and reconcile edits. For this two-row example the following
is the complete input to `update_block_content` after substituting real IDs.
Start from the actual stored rows and preserve their order and other fields.

```json
{
  "workspace": "acme/shop",
  "pageId": "<page-id>",
  "blockId": "<block-id>",
  "target": "draft",
  "mode": "merge",
  "content": {
    "en": {
      "localizedCards": [
        { "title": "Orders", "description": "Review new orders." },
        { "title": "Returns", "description": "Review returns." }
      ]
    },
    "pl": {
      "localizedCards": [
        { "title": "Zamówienia", "description": "Sprawdź nowe zamówienia." },
        { "title": "Zwroty", "description": "Sprawdź zwroty." }
      ]
    }
  }
}
```

Merge is shallow per locale. Sending one row replaces the entire array for
that field. To change only an existing string, use `patch_block_content`
with `fieldPath: "localizedCards.0.title"`, the locale, an exact old value
and `expectedVersion` from the last read. A full content replacement must
include every locale and every field you intend to retain.

## 4. Verify before publishing

- Read the page back. Compare block IDs, order, row counts, relation IDs,
  unrelated fields and inactive translations with the snapshot.
- Open a fresh editor preview of the same deployment. Check each enabled
  language, long labels on mobile and desktop, and the rendered fallback.
- If the inspector says **fields the block no longer declares**, compare
  the stored keys, active manifest and the preview host's registry. An old
  frame can propose an older schema. Review the diff under Settings >
  Headless > Block manifest before applying it. Choosing Delete in the
  inspector can discard the values you just added.
- For a draft-only task, stop here. Publishing is a separate action.
  When approved, publish only the intended pages, verify webhook delivery
  and check the rendered URLs, language switcher, hreflang and sitemap.
  A successful webhook response alone cannot establish what a cache serves.

Before retiring the old field, migrate any remaining stored locales and check
both draft and published uses. Keep the compatibility path while any page
still needs it. See [renaming or removing blocks](./renaming-and-removing-blocks.md).
