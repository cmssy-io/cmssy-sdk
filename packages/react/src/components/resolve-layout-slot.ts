import type {
  CmssyBlockPage,
  CmssyConfig,
  CmssyFormDefinition,
  CmssyLayoutGroup,
  FetchLike,
  RetryOption,
} from "@cmssy/core";
import {
  fetchLayoutKey,
  fetchLayouts,
  fetchLayoutsByKey,
  layoutStoreKey,
  readThroughLayoutStore,
  type CmssyLayoutStore,
} from "@cmssy/core/internal";
import {
  resolveSiteLocales,
  splitLocaleFromPath,
} from "@cmssy/core/internal/locale";
import { isTransientRequestError, resolveEditorOrigin } from "@cmssy/core";
import type { BlockDefinition } from "../registry";
import { resolveEditorLayoutBlockData } from "./resolve-block-data";

interface ResolveCmssyLayoutSlotBase {
  region: string;
  blocks: BlockDefinition[];
  editMode: boolean;
  /** Additional regions to resolve from this same editor layout snapshot. */
  editorRegions?: readonly string[];
  preview?: boolean;
  page?: string;
  forms?: Record<string, CmssyFormDefinition>;
  appContext?: Record<string, unknown>;
  retry?: RetryOption;
  fetch?: FetchLike;
  layoutStore?: CmssyLayoutStore;
  readByLayoutKey?: boolean;
  onTransientLayoutFailure?: "throw" | "degrade";
}

export type CmssyLayoutSlotLocaleSource =
  { path: string[]; locale?: string } | { locale: string; path?: undefined };

export type ResolveCmssyLayoutSlotOptions = ResolveCmssyLayoutSlotBase &
  CmssyLayoutSlotLocaleSource;

export interface CmssyLayoutUnavailable {
  status: number;
  retryAfterMs?: number;
  message: string;
}

export interface CmssyLayoutSlotResolution {
  groups: CmssyLayoutGroup[];
  unavailable?: CmssyLayoutUnavailable;
  settings: Record<string, unknown> | null;
  page: CmssyBlockPage;
  locale: string;
  defaultLocale: string;
  enabledLocales: string[];
  path: string[];
  data?: Record<string, unknown>;
  resolvedContent?: Record<string, Record<string, unknown>>;
  editorOrigin?: string | string[];
  editorData?: Record<
    string,
    {
      data: Record<string, unknown>;
      resolvedContent: Record<string, Record<string, unknown>>;
    }
  >;
}

export function layoutSlotPage(slug: string): CmssyBlockPage {
  return { slug, path: slug.split("/").filter(Boolean) };
}

export async function resolveCmssyLayoutSlot(
  config: CmssyConfig,
  options: ResolveCmssyLayoutSlotOptions,
): Promise<CmssyLayoutSlotResolution> {
  const {
    region,
    blocks,
    editMode,
    preview = false,
    page: explicitPage,
    forms,
    appContext,
    path,
    locale: explicitLocale,
    retry,
    fetch: fetchImpl,
    layoutStore,
    readByLayoutKey = false,
    onTransientLayoutFailure = "throw",
  } = options;

  const requestOptions = {
    retry: retry ?? "build",
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  };

  const siteLocales = await resolveSiteLocales(config, requestOptions);
  const fromPath = path
    ? splitLocaleFromPath(path, siteLocales)
    : { locale: siteLocales.defaultLocale, path: [] };

  const locale = explicitLocale ?? fromPath.locale;
  const slugSegments = fromPath.path ?? [];
  const page = layoutSlotPage(explicitPage ?? "/" + slugSegments.join("/"));

  const previewSecret = editMode || preview ? config.draftSecret : undefined;
  let groups: CmssyLayoutGroup[] = [];
  let unavailable: CmssyLayoutUnavailable | undefined;
  try {
    groups = await readThroughLayoutStore(
      layoutStore,
      layoutStoreKey(config, { pageSlug: page.slug, previewSecret }),
      async () => {
        if (editMode || preview || !readByLayoutKey) {
          return fetchLayouts(config, page.slug, {
            previewSecret,
            ...requestOptions,
          });
        }
        const layoutKey = await fetchLayoutKey(
          config,
          page.slug,
          requestOptions,
        );
        if (!layoutKey) return [];
        return readThroughLayoutStore(
          layoutStore,
          layoutStoreKey(config, { layoutKey }),
          () => fetchLayoutsByKey(config, layoutKey, requestOptions),
        );
      },
    );
  } catch (error) {
    if (
      onTransientLayoutFailure !== "degrade" ||
      !isTransientRequestError(error)
    ) {
      throw error;
    }
    unavailable = {
      status: error.status,
      ...(error.retryAfterMs !== undefined
        ? { retryAfterMs: error.retryAfterMs }
        : {}),
      message: error.message,
    };
  }

  const base = {
    groups,
    ...(unavailable ? { unavailable } : {}),
    settings: groups.find((g) => g.region === region)?.settings ?? null,
    page,
    locale,
    defaultLocale: siteLocales.defaultLocale,
    enabledLocales: siteLocales.locales,
    path: slugSegments,
  };

  if (!editMode) return base;

  const regions = [...new Set([region, ...(options.editorRegions ?? [])])];
  const resolved = await Promise.all(
    regions.map(async (id) => {
      const { data, content } = await resolveEditorLayoutBlockData({
        groups,
        blocks,
        region: id,
        page,
        locale,
        defaultLocale: siteLocales.defaultLocale,
        enabledLocales: siteLocales.locales,
        forms,
        isPreview: true,
        config,
        appContext,
        previewSecret,
      });
      return [id, { data, resolvedContent: content }] as const;
    }),
  );
  const editorData = Object.fromEntries(resolved);

  return {
    ...base,
    ...editorData[region],
    ...(options.editorRegions ? { editorData } : {}),
    editorOrigin: resolveEditorOrigin(config.editorOrigin),
  };
}
