import type { CmssyPageData } from "@cmssy/core";
import { resolveForms } from "@cmssy/core/internal";
import { blocksToSchemas } from "../registry";
import type {
  CmssyRouteConfig,
  LoadCmssyRouteOptions,
  CmssyRouteData,
} from "./load-cmssy-route";
import type { CmssyLayoutSlotResolution } from "./resolve-layout-slot";
import {
  resolveEditorBlockData,
  resolveEditorLayoutBlockData,
} from "./resolve-block-data";

export type SiteContext =
  | Record<string, unknown>
  | ((route: {
      page: CmssyPageData;
      locale: string;
      path: string[];
    }) => Record<string, unknown> | Promise<Record<string, unknown>>);

export async function resolveRouteSnapshot(
  routeConfig: CmssyRouteConfig,
  options: Omit<LoadCmssyRouteOptions, "appContext"> & {
    appContext?: SiteContext;
    autoForms?: boolean;
    regions: string[];
    isPreview: boolean;
  },
  slot: Pick<
    CmssyLayoutSlotResolution,
    "groups" | "locale" | "defaultLocale" | "enabledLocales" | "path" | "page"
  >,
  page: CmssyPageData | null,
): Promise<CmssyRouteData> {
  const {
    blocks,
    previewSecret: secret,
    isPreview,
    retry,
    fetch: fetchImpl,
    regions,
  } = options;
  const [forms, appContext] = await Promise.all([
    options.forms ??
      (options.autoForms
        ? resolveForms(
            routeConfig,
            [
              ...(page?.blocks ?? []),
              ...slot.groups.flatMap((group) =>
                group.blocks.filter((block) => block.isActive !== false),
              ),
            ],
            blocksToSchemas(blocks),
            slot.locale,
            slot.defaultLocale,
            { retry, fetch: fetchImpl, enabledLocales: slot.enabledLocales },
          )
        : undefined),
    typeof options.appContext === "function"
      ? page
        ? options.appContext({ page, locale: slot.locale, path: slot.path })
        : undefined
      : options.appContext,
  ]);

  const shared = {
    blocks,
    locale: slot.locale,
    defaultLocale: slot.defaultLocale,
    enabledLocales: slot.enabledLocales,
    forms,
    isPreview,
    markLoaderFailures: true,
    config: routeConfig,
    appContext,
    previewSecret: secret,
    requestOptions: { retry, fetch: fetchImpl },
  };

  const [pageBlocks, ...layoutBlocks] = await Promise.all([
    resolveEditorBlockData({ ...shared, page }),
    ...regions.map((region) =>
      resolveEditorLayoutBlockData({
        ...shared,
        groups: slot.groups,
        page: slot.page,
        region,
      }),
    ),
  ]);

  return {
    page,
    layouts: slot.groups,
    pageContext: slot.page,
    locale: slot.locale,
    defaultLocale: slot.defaultLocale,
    enabledLocales: slot.enabledLocales,
    path: slot.path,
    blockData: pageBlocks.data,
    blockContent: pageBlocks.content,
    layoutData: Object.fromEntries(
      regions.map((region, index) => [region, layoutBlocks[index]!]),
    ),
    regions,
    isPreview,
    ...(options.autoForms ? { forms, appContext } : {}),
  };
}
