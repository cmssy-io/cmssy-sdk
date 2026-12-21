import type { CmssyClientConfig, RawBlock } from "../content/content-client";
import {
  asBucket,
  getBlockContentForLanguage,
} from "../content/get-block-content";
import {
  BLOCK_BUCKETS,
  walkBlockFields,
  type BlockBucket,
  type BlockSchemaMap,
} from "./block-content";
import { createCmssyClient, type QueryScopedOptions } from "./client";
import { FORM_QUERY, type CmssyFormDefinition } from "./queries";

/**
 * Finds the forms a page needs by reading the blocks' schemas, so a form field
 * is found under whatever key it was declared with. Reading a fixed `formId`
 * key instead meant `fields.form()` under any other name silently resolved to
 * nothing, and a form field on the style or advanced tab was invisible either
 * way: the editor writes those into their own bucket, not into content.
 */
export function collectFormIds(
  blocks: RawBlock[],
  schemas: BlockSchemaMap,
  locale: string,
  defaultLocale: string,
  folded = false,
  enabledLocales?: string[],
): string[] {
  const ids = new Set<string>();
  for (const block of blocks) {
    const schema = schemas[block.type];
    if (!schema) continue;
    const values: Record<BlockBucket, Record<string, unknown>> = {
      content: folded
        ? asBucket(block.content)
        : getBlockContentForLanguage(
            block.content,
            locale,
            defaultLocale,
            enabledLocales?.length ? enabledLocales : undefined,
          ),
      style: asBucket(block.style),
      advanced: asBucket(block.advanced),
    };
    for (const bucket of BLOCK_BUCKETS) {
      walkBlockFields(
        values[bucket],
        schema,
        (holder, key, field) => {
          if (field.type !== "form") return;
          const id = holder[key];
          if (typeof id === "string" && id.trim()) ids.add(id);
        },
        { bucket },
      );
    }
  }
  return [...ids];
}

// A single block can reference many forms. Limit concurrent reads per page.
const FORM_BATCH_SIZE = 8;

export async function resolveForms(
  config: CmssyClientConfig,
  blocks: RawBlock[],
  schemas: BlockSchemaMap,
  locale: string,
  defaultLocale: string,
  options: QueryScopedOptions & {
    folded?: boolean;
    enabledLocales?: string[];
    formIds?: readonly string[];
  } = {},
): Promise<Record<string, CmssyFormDefinition>> {
  const { folded, enabledLocales, formIds = [], ...request } = options;
  const ids = [
    ...new Set([
      ...collectFormIds(blocks, schemas, locale, defaultLocale, folded, enabledLocales),
      ...formIds,
    ]),
  ];
  if (ids.length === 0) return {};

  const client = createCmssyClient(config);
  const forms: Record<string, CmssyFormDefinition> = {};
  for (let start = 0; start < ids.length; start += FORM_BATCH_SIZE) {
    if (request.signal?.aborted) break;
    // Keep successful lookups for the page. A failed batch must not
    // prevent independent batches from resolving their own forms.
    try {
      request.workspaceId ??= await client.resolveWorkspaceId(request);
    } catch (error) {
      if (!request.signal?.aborted && typeof console !== "undefined") {
        console.warn("[cmssy] failed to resolve workspace for forms", error);
      }
      continue;
    }
    if (request.signal?.aborted) break;
    const batch = ids.slice(start, start + FORM_BATCH_SIZE);
    const entries = await Promise.all(
      batch.map(async (id) => {
        try {
          const data = await client.queryScoped(
            FORM_QUERY,
            { formId: id },
            request,
          );
          return [id, data.public.form.get] as const;
        } catch (err) {
          if (!request.signal?.aborted && typeof console !== "undefined") {
            console.warn(`[cmssy] failed to resolve form ${id}`, err);
          }
          return [id, null] as const;
        }
      }),
    );

    for (const [id, def] of entries) {
      if (def) forms[id] = def;
    }
  }
  return forms;
}
