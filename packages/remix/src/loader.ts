import {
  CMSSY_EDIT_QUERY_PARAM,
  CMSSY_SECRET_QUERY_PARAM,
  isVerifiedEditUrl,
  mintCmssyEditToken,
  resolveEditorOrigin,
  type CmssyBlockPage,
  type CmssyConfig,
  type CmssyLayoutGroup,
  type CmssyPageData,
  type LayoutRegion,
  type RetryOption,
} from "@cmssy/core";
import {
  CMSSY_LOCALE_HEADER,
  cmssyCspHeaders,
  fetchPage,
  isDevelopment,
  resolveSiteLocales,
  layoutRegionIds,
} from "@cmssy/core/internal";
import { resolveCmssyLayoutSlot, type BlockDefinition } from "@cmssy/react";

export interface CmssyRouteData {
  page: CmssyPageData | null;
  layouts: CmssyLayoutGroup[];
  pageContext: CmssyBlockPage;
  locale: string;
  defaultLocale: string;
  enabledLocales: string[];
  isEdit: boolean;
  blockDataToken?: string;
  acceptsEditToken?: boolean;
  editorOrigin: string | string[];
  diagnostics?: string;
  editorData?: Record<string, CmssyLayoutEditorData>;
  layoutRegions?: readonly LayoutRegion[];
}

export interface CmssyLayoutEditorData {
  data: Record<string, unknown>;
  resolvedContent: Record<string, Record<string, unknown>>;
}

export interface CreateCmssyLoaderOptions {
  blocks?: BlockDefinition[];
  regions?: string[];
  appContext?: Record<string, unknown>;
  retry?: RetryOption;
}

export function createCmssyLoader(
  config: CmssyConfig,
  options: CreateCmssyLoaderOptions = {},
) {
  return async function cmssyLoader({
    request,
  }: {
    request: Request;
  }): Promise<CmssyRouteData> {
    const url = new URL(request.url);
    const retry = options.retry ?? "interactive";
    const isEdit = await isVerifiedEditUrl(url, config);

    const editRequested = url.searchParams
      .getAll(CMSSY_EDIT_QUERY_PARAM)
      .includes("1");
    if (!isEdit && editRequested && isDevelopment()) {
      const { collectEditDiagnostics, renderEditDiagnostics } =
        await import("@cmssy/core/preflight");
      const diagnosed = await collectEditDiagnostics({
        config,
        providedSecret: url.searchParams.get(CMSSY_SECRET_QUERY_PARAM),
        devOrigin: url.origin,
      });
      const locales = await resolveSiteLocales(config, { retry });
      return {
        page: null,
        layouts: [],
        pageContext: { slug: "/", path: [] },
        locale: locales.defaultLocale,
        defaultLocale: locales.defaultLocale,
        enabledLocales: locales.locales,
        isEdit: false,
        editorOrigin: resolveEditorOrigin(config.editorOrigin),
        diagnostics: renderEditDiagnostics(diagnosed),
      };
    }

    const segments = url.pathname.split("/").filter(Boolean);

    const regions = options.regions ?? layoutRegionIds(config.layout);
    const blocks = options.blocks ?? [];
    const headerLocale = request.headers.get(CMSSY_LOCALE_HEADER) ?? undefined;

    const slot = await resolveCmssyLayoutSlot(config, {
      region: regions[0] ?? "header",
      blocks,
      editMode: isEdit,
      path: segments,
      locale: headerLocale,
      appContext: options.appContext,
      retry,
    });

    const page = await fetchPage(config, slot.path, {
      previewSecret: isEdit ? config.draftSecret : undefined,
      retry,
    });

    let editorData: Record<string, CmssyLayoutEditorData> | undefined;
    if (isEdit && slot.data && slot.resolvedContent) {
      editorData = {
        [regions[0] ?? "header"]: {
          data: slot.data,
          resolvedContent: slot.resolvedContent,
        },
      };
      for (const region of regions.slice(1)) {
        const extra = await resolveCmssyLayoutSlot(config, {
          region,
          blocks,
          editMode: true,
          path: segments,
          locale: headerLocale,
          appContext: options.appContext,
          retry,
        });
        if (extra.data && extra.resolvedContent) {
          editorData[region] = {
            data: extra.data,
            resolvedContent: extra.resolvedContent,
          };
        }
      }
    }

    return {
      page,
      layouts: slot.groups,
      pageContext: slot.page,
      locale: slot.locale,
      defaultLocale: slot.defaultLocale,
      enabledLocales: slot.enabledLocales,
      isEdit,
      ...(isEdit && config.draftSecret
        ? {
            blockDataToken: await mintCmssyEditToken(config.draftSecret, {
              page: slot.page.slug,
            }),
            acceptsEditToken: true,
          }
        : {}),
      editorOrigin: resolveEditorOrigin(config.editorOrigin),
      editorData,
      ...(config.layout ? { layoutRegions: config.layout.regions } : {}),
    };
  };
}

export function createCmssyHeaders(config: CmssyConfig) {
  return function cmssyHeaders(): Record<string, string> {
    return cmssyCspHeaders({ editorOrigin: config.editorOrigin });
  };
}
