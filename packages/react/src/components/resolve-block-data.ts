import type {
  BuildBlockContextExtra,
  CmssyClientConfig,
  CmssyFormDefinition,
  CmssyLayoutGroup,
  CmssyPageData,
  QueryScopedOptions,
  RawLayoutBlock,
} from "@cmssy/core";
import { buildBlockContext } from "@cmssy/core/internal";
import {
  blocksToSchemas,
  buildLoaderMap,
  type BlockDefinition,
} from "../registry";
import { markBlockError } from "./block-error";
import { resolveBlocks, type ResolvedBlock } from "./resolve-blocks";

export type LayoutBlockPage = NonNullable<BuildBlockContextExtra["page"]>;

export interface EditorBlockData {
  data: Record<string, unknown>;
  content: Record<string, Record<string, unknown>>;
}

function collectBlockData(
  blocks: { id: string }[],
  resolved: ResolvedBlock[],
  isPreview: boolean,
  markLoaderFailures?: boolean,
): EditorBlockData {
  const data: Record<string, unknown> = {};
  const content: Record<string, Record<string, unknown>> = {};
  blocks.forEach((block, index) => {
    const entry = resolved[index];
    if (!entry) return;
    content[block.id] = entry.content;
    if (entry.error && (isPreview || markLoaderFailures)) {
      // Published snapshots must suppress the component without exposing its exception.
      data[block.id] = markBlockError(
        isPreview
          ? entry.error
          : { source: "loader", message: "Block loader failed" },
      );
    } else if (entry.data !== undefined) {
      data[block.id] = entry.data;
    }
  });
  return { data, content };
}

export interface ResolveBlockDataOptions {
  page: CmssyPageData | null;
  blocks: BlockDefinition[];
  locale: string;
  defaultLocale: string;
  enabledLocales?: string[];
  forms?: Record<string, CmssyFormDefinition>;
  isPreview?: boolean;
  markLoaderFailures?: boolean;
  config?: CmssyClientConfig;
  appContext?: Record<string, unknown>;
  previewSecret?: string;
  requestOptions?: Pick<QueryScopedOptions, "fetch" | "retry">;
}

export async function resolveEditorBlockData({
  page,
  blocks,
  locale,
  defaultLocale,
  enabledLocales,
  forms,
  isPreview = false,
  markLoaderFailures,
  config,
  appContext,
  previewSecret,
  requestOptions,
}: ResolveBlockDataOptions): Promise<EditorBlockData> {
  if (!page) return { data: {}, content: {} };
  const loaderMap = buildLoaderMap(blocks);
  const context = buildBlockContext(
    locale,
    defaultLocale,
    enabledLocales,
    isPreview,
    forms,
    { page, app: appContext },
  );
  const resolved = await resolveBlocks(
    page.blocks,
    loaderMap,
    locale,
    defaultLocale,
    context,
    enabledLocales,
    { schemas: blocksToSchemas(blocks), config, previewSecret, requestOptions },
  );
  return collectBlockData(page.blocks, resolved, isPreview, markLoaderFailures);
}

export async function resolveBlockData(
  options: ResolveBlockDataOptions,
): Promise<Record<string, unknown>> {
  return (await resolveEditorBlockData(options)).data;
}

export interface ResolveLayoutBlockDataOptions {
  groups: CmssyLayoutGroup[];
  blocks: BlockDefinition[];
  region: string;
  page?: LayoutBlockPage;
  locale: string;
  defaultLocale: string;
  enabledLocales?: string[];
  forms?: Record<string, CmssyFormDefinition>;
  isPreview?: boolean;
  markLoaderFailures?: boolean;
  config?: CmssyClientConfig;
  appContext?: Record<string, unknown>;
  previewSecret?: string;
  requestOptions?: Pick<QueryScopedOptions, "fetch" | "retry">;
}

export async function resolveEditorLayoutBlockData({
  groups,
  blocks,
  region,
  page,
  locale,
  defaultLocale,
  enabledLocales,
  forms,
  isPreview = false,
  markLoaderFailures,
  config,
  appContext,
  previewSecret,
  requestOptions,
}: ResolveLayoutBlockDataOptions): Promise<EditorBlockData> {
  const group = groups.find((g) => g.region === region);
  const layoutBlocks: RawLayoutBlock[] = group
    ? group.blocks
        .filter((b) => b.isActive !== false)
        .slice()
        .sort((a, b) => a.order - b.order)
    : [];
  if (layoutBlocks.length === 0) return { data: {}, content: {} };
  const loaderMap = buildLoaderMap(blocks);
  const context = buildBlockContext(
    locale,
    defaultLocale,
    enabledLocales,
    isPreview,
    forms,
    { page, app: appContext },
  );
  const resolved = await resolveBlocks(
    layoutBlocks,
    loaderMap,
    locale,
    defaultLocale,
    context,
    enabledLocales,
    { schemas: blocksToSchemas(blocks), config, previewSecret, requestOptions },
  );
  return collectBlockData(
    layoutBlocks,
    resolved,
    isPreview,
    markLoaderFailures,
  );
}

export async function resolveLayoutBlockData(
  options: ResolveLayoutBlockDataOptions,
): Promise<Record<string, unknown>> {
  return (await resolveEditorLayoutBlockData(options)).data;
}
